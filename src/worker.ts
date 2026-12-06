import type { Ai, D1Database, RateLimit } from "@cloudflare/workers-types";
import { handleChat } from "./chatWorker";

export interface Env {
  ASSETS: { fetch: typeof fetch };
  AZURE_SPEECH_KEY: string;
  AZURE_SPEECH_REGION: string;
  APPLE_WEB_CLIENT_ID?: string;
  GOOGLE_CLIENT_ID?: string;
  DB: D1Database;
  ASSESS_LIMITER: RateLimit;
  AI: Ai;
  TTS_CACHE: R2Bucket;
}

const maxRequestBytes = 520_000;
const monthlySecondsLimit = 16_200;
const anonymousDailySecondsLimit = 300;
const freeUserDailySecondsLimit = 900;
const proUserDailySecondsLimit = 3_600;
const sessionLifetimeMs = 30 * 24 * 60 * 60 * 1000;
const apiPaths = new Set([
  "/api/assess",
  "/api/auth/config",
  "/api/auth/apple",
  "/api/auth/google",
  "/api/auth/logout",
  "/api/me",
  "/api/progress",
]);
interface AppleJsonWebKey extends JsonWebKey {
  kid: string;
  kty: string;
  crv: string;
  x: string;
  y: string;
}

let appleJwksCache: { expiresAt: number; keys: AppleJsonWebKey[] } | null = null;

function isTrustedRequest(request: Request): boolean {
  const origin = request.headers.get("Origin");
  const source = origin ?? request.headers.get("Referer");
  if (!source) return false;
  try {
    const url = new URL(source);
    if (url.username || url.password) return false;
    const trusted = (url.protocol === "https:" && url.host === "littlebylittle.jillekuipers.com")
      || (url.protocol === "https:" && url.hostname === "localhost")
      || (url.protocol === "capacitor:" && url.host === "localhost")
      || (url.protocol === "http:" && url.hostname === "localhost");
    if (!trusted) return false;
    if (!origin) return true;
    const expectedOrigin = `${url.protocol}//${url.host}`;
    return origin === expectedOrigin;
  } catch {
    return false;
  }
}

function assessmentResponse(request: Request, body: unknown, status = 200): Response {
  const headers = new Headers({ Vary: "Origin" });
  const origin = request.headers.get("Origin");
  if (origin && isTrustedRequest(request)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return Response.json(body, { status, headers });
}

async function readLimitedBody(request: Request, maxBytes = maxRequestBytes): Promise<Uint8Array | null> {
  const length = request.headers.get("Content-Length");
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function isSupportedWav(bytes: ArrayBuffer): boolean {
  const view = new DataView(bytes);
  const fourCC = (offset: number) => String.fromCharCode(...new Uint8Array(bytes, offset, 4));
  return fourCC(0) === "RIFF" && view.getUint32(4, true) === bytes.byteLength - 8
    && fourCC(8) === "WAVE" && fourCC(12) === "fmt "
    && view.getUint32(16, true) === 16 && view.getUint16(20, true) === 1
    && view.getUint16(22, true) === 1 && view.getUint32(24, true) === 16_000
    && view.getUint32(28, true) === 32_000 && view.getUint16(32, true) === 2
    && view.getUint16(34, true) === 16 && fourCC(36) === "data"
    && view.getUint32(40, true) === bytes.byteLength - 44 && bytes.byteLength % 2 === 0;
}

async function hashClientIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  return `ip:${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function reserveSpeechUsage(
  db: D1Database,
  clientKey: string,
  seconds: number,
  dailyLimit: number,
): Promise<"ok" | "monthly" | "daily"> {
  const now = new Date().toISOString();
  const month = now.slice(0, 7);
  const day = now.slice(0, 10);
  await ensureSpeechUsageTable(db);
  // The conditional insert reserves quota in one serialized SQLite statement.
  const reservation = await db.prepare(`
    INSERT INTO speech_usage (month_key, day_key, client_key, seconds_used)
    SELECT ?, ?, ?, ?
    WHERE (SELECT COALESCE(SUM(seconds_used), 0) FROM speech_usage WHERE month_key = ?) + ? <= ?
      AND (SELECT COALESCE(SUM(seconds_used), 0) FROM speech_usage WHERE day_key = ? AND client_key = ?) + ? <= ?
  `).bind(month, day, clientKey, seconds, month, seconds, monthlySecondsLimit,
    day, clientKey, seconds, dailyLimit).run();
  if (reservation.meta.changes === 1) return "ok";
  const usage = await db.prepare(
    "SELECT COALESCE(SUM(seconds_used), 0) AS total FROM speech_usage WHERE month_key = ?",
  ).bind(month).first<{ total: number }>();
  if (!usage) throw new Error("Could not read speech usage");
  return usage.total + seconds > monthlySecondsLimit ? "monthly" : "daily";
}

async function ensureSpeechUsageTable(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS speech_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, month_key TEXT NOT NULL, day_key TEXT NOT NULL, client_key TEXT NOT NULL, seconds_used REAL NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)"),
    db.prepare("CREATE INDEX IF NOT EXISTS speech_usage_month_key_idx ON speech_usage (month_key)"),
    db.prepare("CREATE INDEX IF NOT EXISTS speech_usage_day_client_idx ON speech_usage (day_key, client_key)"),
  ]);
}

interface AzureAssessmentWord {
  word: string;
  accuracyScore: number;
  errorType: string;
  syllables: { syllable: string; accuracyScore: number; errorType: string }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/gu, "+").replace(/_/gu, "/")
    + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

function decodeJwtJson(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function jwtParts(token: string): {
  header: Record<string, unknown>;
  claims: Record<string, unknown>;
  signingInput: Uint8Array;
  signature: Uint8Array;
} | null {
  if (token.length > 12_000) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const header = decodeJwtJson(parts[0] ?? "");
  const claims = decodeJwtJson(parts[1] ?? "");
  if (!header || !claims) return null;
  try {
    return {
      header,
      claims,
      signingInput: new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
      signature: decodeBase64Url(parts[2] ?? ""),
    };
  } catch {
    return null;
  }
}

async function appleJwks(): Promise<AppleJsonWebKey[]> {
  if (appleJwksCache && appleJwksCache.expiresAt > Date.now()) return appleJwksCache.keys;
  const response = await fetch("https://appleid.apple.com/auth/keys");
  if (!response.ok) throw new Error("Apple signing keys are unavailable.");
  const data: unknown = await response.json();
  if (!isRecord(data) || !Array.isArray(data.keys)) throw new Error("Apple signing keys are invalid.");
  const keys = data.keys.filter((key): key is AppleJsonWebKey =>
    isRecord(key) && typeof key.kid === "string" && key.kty === "EC"
      && key.crv === "P-256" && typeof key.x === "string" && typeof key.y === "string",
  );
  appleJwksCache = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

function numericClaim(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/u.test(value)) return Number(value);
  return null;
}

function validJwtTimes(claims: Record<string, unknown>): boolean {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = numericClaim(claims.exp);
  const issuedAt = numericClaim(claims.iat);
  const notBefore = claims.nbf === undefined ? null : numericClaim(claims.nbf);
  return expiresAt !== null && expiresAt > now
    && issuedAt !== null && issuedAt <= now + 60
    && (claims.nbf === undefined || (notBefore !== null && notBefore <= now + 60));
}

function audienceMatches(value: unknown, allowed: string[]): boolean {
  return typeof value === "string"
    ? allowed.includes(value)
    : Array.isArray(value) && value.some((entry) => typeof entry === "string" && allowed.includes(entry));
}

interface ProviderIdentity {
  provider: "apple" | "google";
  providerSub: string;
  email: string | null;
  displayName: string | null;
}

async function verifyAppleIdentityToken(
  token: string,
  nonce: string,
  env: Env,
): Promise<ProviderIdentity | null> {
  const parsed = jwtParts(token);
  if (!parsed || parsed.header.alg !== "ES256" || typeof parsed.header.kid !== "string") return null;
  const allowedAudiences = ["com.jillekuipers.littlebylittle"];
  if (env.APPLE_WEB_CLIENT_ID) allowedAudiences.push(env.APPLE_WEB_CLIENT_ID);
  const claims = parsed.claims;
  if (claims.iss !== "https://appleid.apple.com" || !audienceMatches(claims.aud, allowedAudiences)
    || !validJwtTimes(claims) || claims.nonce !== nonce || typeof claims.sub !== "string"
    || claims.sub.length === 0) return null;
  const jwk = (await appleJwks()).find((key) => key.kid === parsed.header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const signature = new ArrayBuffer(parsed.signature.byteLength);
  new Uint8Array(signature).set(parsed.signature);
  const signingInput = new ArrayBuffer(parsed.signingInput.byteLength);
  new Uint8Array(signingInput).set(parsed.signingInput);
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    signature,
    signingInput,
  );
  if (!valid) return null;
  return {
    provider: "apple",
    providerSub: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    displayName: null,
  };
}

async function verifyGoogleIdentityToken(
  token: string,
  nonce: string | null,
  env: Env,
): Promise<ProviderIdentity | null> {
  if (!env.GOOGLE_CLIENT_ID) throw new Error("Google sign-in is not configured.");
  if (token.length > 12_000) return null;
  const verificationUrl = new URL("https://oauth2.googleapis.com/tokeninfo");
  verificationUrl.searchParams.set("id_token", token);
  const response = await fetch(verificationUrl);
  if (!response.ok) return null;
  const claims: unknown = await response.json();
  const allowedAudiences = env.GOOGLE_CLIENT_ID.split(",").map((id) => id.trim()).filter(Boolean);
  if (!isRecord(claims) || !audienceMatches(claims.aud, allowedAudiences)
    || !["accounts.google.com", "https://accounts.google.com"].includes(String(claims.iss))
    || !validJwtTimes(claims) || typeof claims.sub !== "string" || claims.sub.length === 0
    || (claims.email_verified !== true && claims.email_verified !== "true")
    || (nonce !== null && claims.nonce !== nonce)) return null;
  return {
    provider: "google",
    providerSub: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    displayName: typeof claims.name === "string" ? claims.name : null,
  };
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  const bytes = await readLimitedBody(request, 16_384);
  if (!bytes) return null;
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

interface UserRecord {
  id: string;
  email: string | null;
  displayName: string | null;
  plan: "free" | "pro";
}

async function upsertUser(db: D1Database, identity: ProviderIdentity): Promise<UserRecord> {
  const displayName = identity.displayName?.trim().slice(0, 120)
    || identity.email?.split("@")[0]?.slice(0, 120)
    || null;
  const user = await db.prepare(`
    INSERT INTO users (id, email, display_name, provider, provider_sub)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(provider, provider_sub) DO UPDATE SET
      email = COALESCE(excluded.email, users.email),
      display_name = COALESCE(excluded.display_name, users.display_name)
    RETURNING id, email, display_name AS displayName, plan
  `).bind(crypto.randomUUID(), identity.email, displayName, identity.provider, identity.providerSub)
    .first<UserRecord>();
  if (!user) throw new Error("Could not save user profile.");
  return user;
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function createSession(db: D1Database, userId: string): Promise<string> {
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/gu, "");
  const expiresAt = new Date(Date.now() + sessionLifetimeMs).toISOString();
  await db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await hashToken(token), userId, expiresAt).run();
  return token;
}

async function authenticatedUser(request: Request, db: D1Database): Promise<UserRecord | null> {
  const authorization = request.headers.get("Authorization");
  if (!authorization) return null;
  const match = /^Bearer ([A-Za-z0-9_-]{40,128})$/u.exec(authorization);
  if (!match) return null;
  return db.prepare(`
    SELECT users.id, users.email, users.display_name AS displayName, users.plan
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).bind(await hashToken(match[1]!), new Date().toISOString()).first<UserRecord>();
}

function isValidCardReference(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 160;
}

export default {
  async fetch(request: Request, env: Env, ctx?: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(request.url);

    if ((apiPaths.has(url.pathname) || url.pathname.startsWith("/api/chat/")) && request.method === "OPTIONS") {
      if (!isTrustedRequest(request)) {
        return Response.json({ error: "Origin not allowed." }, { status: 403 });
      }
      const headers = new Headers({
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      });
      const origin = request.headers.get("Origin");
      if (origin) headers.set("Access-Control-Allow-Origin", origin);
      return new Response(null, { status: 204, headers });
    }

    if (url.pathname.startsWith("/api/chat/")) {
      return handleChat(request, env, ctx, {
        trusted: isTrustedRequest,
        response: assessmentResponse,
        authenticate: (req) => authenticatedUser(req, env.DB),
        readBody: readLimitedBody,
        validWav: isSupportedWav,
        hashIp: hashClientIp,
        reserveSpeech: (clientKey, seconds, dailyLimit) => reserveSpeechUsage(env.DB, clientKey, seconds, dailyLimit),
      });
    }

    if (url.pathname === "/api/auth/config" && request.method === "GET") {
      return assessmentResponse(request, {
        googleClientId: env.GOOGLE_CLIENT_ID?.split(",")[0]?.trim() || null,
        appleClientId: env.APPLE_WEB_CLIENT_ID || "com.jillekuipers.littlebylittle",
      });
    }

    if ((url.pathname === "/api/auth/apple" || url.pathname === "/api/auth/google")
      && request.method === "POST") {
      if (!isTrustedRequest(request)) {
        return assessmentResponse(request, { error: "Origin not allowed." }, 403);
      }
      try {
        const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
        const limited = await env.ASSESS_LIMITER.limit({ key: `auth:${clientIp}` });
        if (!limited.success) {
          return assessmentResponse(request, { error: "Too many sign-in attempts. Please wait and try again." }, 429);
        }
        const payload = await parseJsonBody(request);
        const idToken = payload?.id_token;
        if (typeof idToken !== "string" || idToken.length < 20) {
          return assessmentResponse(request, { error: "A valid identity token is required." }, 400);
        }
        const provider = url.pathname.endsWith("/apple") ? "apple" : "google";
        const nonce = typeof payload?.nonce === "string" ? payload.nonce : null;
        if (provider === "apple" && !nonce) {
          return assessmentResponse(request, { error: "A sign-in nonce is required." }, 400);
        }
        const identity = provider === "apple"
          ? await verifyAppleIdentityToken(idToken, nonce!, env)
          : await verifyGoogleIdentityToken(idToken, nonce, env);
        if (!identity) {
          return assessmentResponse(request, { error: "Sign-in could not be verified. Please try again." }, 401);
        }
        if (provider === "apple" && typeof payload?.displayName === "string") {
          identity.displayName = payload.displayName.trim().slice(0, 120) || null;
        }
        if (provider === "google" && !identity.displayName && typeof payload?.displayName === "string") {
          identity.displayName = payload.displayName.trim().slice(0, 120) || null;
        }
        const user = await upsertUser(env.DB, identity);
        const token = await createSession(env.DB, user.id);
        return assessmentResponse(request, { token, user }, 200);
      } catch (error) {
        console.error("Authentication request failed:", error);
        const message = error instanceof Error && error.message === "Google sign-in is not configured."
          ? error.message
          : "Sign-in is temporarily unavailable.";
        return assessmentResponse(request, { error: message }, 503);
      }
    }

    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      if (!isTrustedRequest(request)) {
        return assessmentResponse(request, { error: "Origin not allowed." }, 403);
      }
      try {
        const authorization = request.headers.get("Authorization");
        const match = authorization ? /^Bearer ([A-Za-z0-9_-]{40,128})$/u.exec(authorization) : null;
        if (match) {
          await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
            .bind(await hashToken(match[1]!)).run();
        }
        return assessmentResponse(request, { success: true });
      } catch (error) {
        console.error("Could not revoke session:", error);
        return assessmentResponse(request, { error: "Sign-out is temporarily unavailable." }, 500);
      }
    }

    if (url.pathname === "/api/me" && request.method === "GET") {
      if (!isTrustedRequest(request)) {
        return assessmentResponse(request, { error: "Origin not allowed." }, 403);
      }
      try {
        const user = await authenticatedUser(request, env.DB);
        if (!user) return assessmentResponse(request, { error: "Sign in to view your account." }, 401);
        await ensureSpeechUsageTable(env.DB);
        const usage = await env.DB.prepare(`
          SELECT COALESCE(SUM(seconds_used), 0) AS seconds
          FROM speech_usage
          WHERE day_key = ? AND client_key = ?
        `).bind(new Date().toISOString().slice(0, 10), `user:${user.id}`).first<{ seconds: number }>();
        if (!usage) throw new Error("Could not load today's speech usage.");
        return assessmentResponse(request, {
          user,
          todaySpeechUsageSeconds: usage.seconds,
          dailySpeechLimitSeconds: user.plan === "pro" ? proUserDailySecondsLimit : freeUserDailySecondsLimit,
        });
      } catch (error) {
        console.error("Could not load account:", error);
        return assessmentResponse(request, { error: "Account details are temporarily unavailable." }, 500);
      }
    }

    if (url.pathname === "/api/progress" && request.method === "POST") {
      if (!isTrustedRequest(request)) {
        return assessmentResponse(request, { error: "Origin not allowed." }, 403);
      }
      try {
        const user = await authenticatedUser(request, env.DB);
        if (!user) return assessmentResponse(request, { error: "Sign in to save progress." }, 401);
        const payload = await parseJsonBody(request);
        if (!isValidCardReference(payload?.trackId) || !isValidCardReference(payload?.cardId)
          || typeof payload?.score !== "number" || !Number.isFinite(payload.score)
          || payload.score < 0 || payload.score > 100) {
          return assessmentResponse(request, { error: "Invalid progress update." }, 400);
        }
        await env.DB.prepare(`
          INSERT INTO user_card_progress (user_id, track_id, card_id, best_score, attempts)
          VALUES (?, ?, ?, ?, 1)
          ON CONFLICT(user_id, track_id, card_id) DO UPDATE SET
            best_score = MAX(user_card_progress.best_score, excluded.best_score),
            attempts = user_card_progress.attempts + 1,
            updated_at = CURRENT_TIMESTAMP
        `).bind(user.id, payload.trackId, payload.cardId, payload.score).run();
        return assessmentResponse(request, { success: true });
      } catch (error) {
        console.error("Could not save practice progress:", error);
        return assessmentResponse(request, { error: "Progress could not be saved." }, 500);
      }
    }

    if (url.pathname === "/.well-known/apple-app-site-association" && request.method === "GET") {
      const asset = await env.ASSETS.fetch(new Request(url, { method: "GET", redirect: "manual" }));
      if (!asset.ok) return new Response("Not found", { status: 404 });
      const headers = new Headers(asset.headers);
      headers.set("Content-Type", "application/json");
      return new Response(asset.body, { status: 200, headers });
    }

    if (url.pathname === "/api/assess" && request.method === "POST") {
      if (!isTrustedRequest(request)) {
        return assessmentResponse(request, { error: "Origin not allowed." }, 403);
      }
      try {
        const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
        const authHeader = request.headers.get("Authorization");
        const user = authHeader ? await authenticatedUser(request, env.DB) : null;
        if (authHeader && !user) {
          return assessmentResponse(request, { error: "Your session has expired. Please sign in again." }, 401);
        }
        const { success } = await env.ASSESS_LIMITER.limit({ key: clientIp });
        if (!success) {
          return assessmentResponse(request, { error: "Too many attempts, please wait a few seconds." }, 429);
        }
        const body = await readLimitedBody(request);
        if (!body) return assessmentResponse(request, { error: "Invalid or oversized request." }, 400);
        const requestBody = new ArrayBuffer(body.byteLength);
        new Uint8Array(requestBody).set(body);
        let formData: FormData;
        try {
          formData = await new Request(request.url, {
            method: "POST",
            headers: { "Content-Type": request.headers.get("Content-Type") || "" },
            body: requestBody,
          }).formData();
        } catch {
          return assessmentResponse(request, { error: "Invalid multipart request." }, 400);
        }
        const audioValue = formData.get("audio");
        const referenceValue = formData.get("referenceText");
        const referenceText = typeof referenceValue === "string" ? referenceValue.trim() : "";
        const locale = formData.get("locale");

        if (!(audioValue instanceof File) || audioValue.size < 4_000 || audioValue.size > 500_000
          || referenceText.length < 1 || referenceText.length > 200) {
          return assessmentResponse(request, { error: "Invalid audio or referenceText." }, 400);
        }
        if (typeof locale !== "string" || !["zh-CN", "zh-HK", "nl-NL"].includes(locale)) {
          return assessmentResponse(request, { error: "Unsupported locale" }, 400);
        }
        const audioBytes = await audioValue.arrayBuffer();
        if (!isSupportedWav(audioBytes)) {
          return assessmentResponse(request, { error: "Audio must be a 16 kHz, 16-bit mono PCM WAV." }, 400);
        }
        if (!env.AZURE_SPEECH_KEY || !env.AZURE_SPEECH_REGION) {
          return assessmentResponse(request, { error: "Azure Speech is not configured" }, 500);
        }

        const seconds = Math.max(1, (audioBytes.byteLength - 44) / 32_000);
        const clientKey = user ? `user:${user.id}` : await hashClientIp(clientIp);
        const dailyLimit = !user ? anonymousDailySecondsLimit
          : user.plan === "pro" ? proUserDailySecondsLimit : freeUserDailySecondsLimit;
        const reservation = await reserveSpeechUsage(env.DB, clientKey, seconds, dailyLimit);
        if (reservation === "monthly") {
          return assessmentResponse(request, {
            error: "Monthly free speech quota reached. Practice audio playback is still available!",
            quotaExceeded: true,
          }, 503);
        }
        if (reservation === "daily") {
          return assessmentResponse(
            request,
            { error: "Daily speaking limit reached. You can still listen and try again tomorrow." },
            429,
          );
        }

        const pronConfig = {
          ReferenceText: referenceText,
          GradingSystem: "HundredMark",
          Granularity: "Phoneme",
          Dimension: "Comprehensive",
          EnableMiscue: true,
        };

        const azureUrl = `https://${env.AZURE_SPEECH_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${encodeURIComponent(locale)}&format=detailed`;

        const azureRes = await fetch(azureUrl, {
          method: "POST",
          headers: {
            "Ocp-Apim-Subscription-Key": env.AZURE_SPEECH_KEY,
            "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
            "Pronunciation-Assessment": encodeBase64Utf8(JSON.stringify(pronConfig)),
            "Accept": "application/json",
          },
          body: audioBytes,
        });

        if (azureRes.status === 429) {
          return assessmentResponse(request, { error: "Server busy, try again in 2 seconds." }, 429);
        }
        if (!azureRes.ok) {
          return assessmentResponse(request, { error: "Azure Speech error" }, azureRes.status);
        }
        const data: unknown = await azureRes.json();

        const result = isRecord(data) ? data : {};
        const nBest = Array.isArray(result.NBest) ? result.NBest : [];
        const best = isRecord(nBest[0]) ? nBest[0] : {};
        const overall = isRecord(best.PronunciationAssessment) ? best.PronunciationAssessment : {};
        const rawWords = Array.isArray(best.Words) ? best.Words : [];
        const words: AzureAssessmentWord[] = rawWords.flatMap((entry) => {
          if (!isRecord(entry)) return [];
          const pronunciation = isRecord(entry.PronunciationAssessment)
            ? entry.PronunciationAssessment
            : {};
          const rawSyllables = Array.isArray(entry.Syllables) ? entry.Syllables : [];
          const syllables = rawSyllables.flatMap((syllable) => {
            if (!isRecord(syllable)) return [];
            const syllableAssessment = isRecord(syllable.PronunciationAssessment)
              ? syllable.PronunciationAssessment
              : {};
            return [{
              syllable: typeof syllable.Syllable === "string" ? syllable.Syllable : "",
              accuracyScore: typeof syllableAssessment.AccuracyScore === "number"
                ? syllableAssessment.AccuracyScore
                : 0,
              errorType: typeof syllableAssessment.ErrorType === "string"
                ? syllableAssessment.ErrorType
                : "None",
            }];
          });
          return [{
            word: typeof entry.Word === "string" ? entry.Word : "",
            accuracyScore: typeof pronunciation.AccuracyScore === "number"
              ? pronunciation.AccuracyScore
              : 0,
            errorType: typeof pronunciation.ErrorType === "string"
              ? pronunciation.ErrorType
              : "None",
            syllables,
          }];
        });

        return assessmentResponse(request, {
          recognitionStatus: typeof result.RecognitionStatus === "string"
            ? result.RecognitionStatus
            : "Unknown",
          recognizedText: typeof best.Display === "string" ? best.Display : "",
          accuracyScore: typeof overall.AccuracyScore === "number" ? overall.AccuracyScore : 0,
          fluencyScore: typeof overall.FluencyScore === "number" ? overall.FluencyScore : 0,
          completenessScore: typeof overall.CompletenessScore === "number" ? overall.CompletenessScore : 0,
          pronScore: typeof overall.PronScore === "number" ? overall.PronScore : 0,
          words,
        });
      } catch (err: unknown) {
        console.error("Pronunciation assessment failed:", err);
        return assessmentResponse(request, { error: "Pronunciation assessment is temporarily unavailable." }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  },
};