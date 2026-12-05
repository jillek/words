import type { D1Database, RateLimit } from "@cloudflare/workers-types";

export interface Env {
  ASSETS: { fetch: typeof fetch };
  AZURE_SPEECH_KEY: string;
  AZURE_SPEECH_REGION: string;
  DB: D1Database;
  ASSESS_LIMITER: RateLimit;
}

const maxRequestBytes = 520_000;
const monthlySecondsLimit = 16_200;
const anonymousDailySecondsLimit = 300;

function isTrustedRequest(request: Request): boolean {
  const origin = request.headers.get("Origin");
  const source = origin ?? request.headers.get("Referer");
  if (!source) return false;
  try {
    const url = new URL(source);
    if (url.username || url.password) return false;
    const trusted = (url.protocol === "https:" && url.host === "littlebylittle.jillekuipers.com")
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

async function readLimitedBody(request: Request): Promise<Uint8Array | null> {
  const length = request.headers.get("Content-Length");
  if (length && (!/^\d+$/.test(length) || Number(length) > maxRequestBytes)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxRequestBytes) {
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

async function reserveSpeechUsage(db: D1Database, clientKey: string, seconds: number): Promise<"ok" | "monthly" | "daily"> {
  const now = new Date().toISOString();
  const month = now.slice(0, 7);
  const day = now.slice(0, 10);
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS speech_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, month_key TEXT NOT NULL, day_key TEXT NOT NULL, client_key TEXT NOT NULL, seconds_used REAL NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)"),
    db.prepare("CREATE INDEX IF NOT EXISTS speech_usage_month_key_idx ON speech_usage (month_key)"),
    db.prepare("CREATE INDEX IF NOT EXISTS speech_usage_day_client_idx ON speech_usage (day_key, client_key)"),
  ]);
  // The conditional insert reserves quota in one serialized SQLite statement.
  const reservation = await db.prepare(`
    INSERT INTO speech_usage (month_key, day_key, client_key, seconds_used)
    SELECT ?, ?, ?, ?
    WHERE (SELECT COALESCE(SUM(seconds_used), 0) FROM speech_usage WHERE month_key = ?) + ? <= ?
      AND (SELECT COALESCE(SUM(seconds_used), 0) FROM speech_usage WHERE day_key = ? AND client_key = ?) + ? <= ?
  `).bind(month, day, clientKey, seconds, month, seconds, monthlySecondsLimit,
    day, clientKey, seconds, anonymousDailySecondsLimit).run();
  if (reservation.meta.changes === 1) return "ok";
  const usage = await db.prepare(
    "SELECT COALESCE(SUM(seconds_used), 0) AS total FROM speech_usage WHERE month_key = ?",
  ).bind(month).first<{ total: number }>();
  if (!usage) throw new Error("Could not read speech usage");
  return usage.total + seconds > monthlySecondsLimit ? "monthly" : "daily";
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/assess" && request.method === "POST") {
      if (!isTrustedRequest(request)) {
        return Response.json({ error: "Origin not allowed." }, { status: 403 });
      }
      try {
        const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
        const { success } = await env.ASSESS_LIMITER.limit({ key: clientIp });
        if (!success) {
          return Response.json({ error: "Too many attempts, please wait a few seconds." }, { status: 429 });
        }
        const body = await readLimitedBody(request);
        if (!body) return Response.json({ error: "Invalid or oversized request." }, { status: 400 });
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
          return Response.json({ error: "Invalid multipart request." }, { status: 400 });
        }
        const audioValue = formData.get("audio");
        const referenceValue = formData.get("referenceText");
        const referenceText = typeof referenceValue === "string" ? referenceValue.trim() : "";
        const locale = formData.get("locale");

        if (!(audioValue instanceof File) || audioValue.size < 4_000 || audioValue.size > 500_000
          || referenceText.length < 1 || referenceText.length > 200) {
          return Response.json({ error: "Invalid audio or referenceText." }, { status: 400 });
        }
        if (typeof locale !== "string" || !["zh-CN", "zh-HK", "nl-NL"].includes(locale)) {
          return Response.json({ error: "Unsupported locale" }, { status: 400 });
        }
        const audioBytes = await audioValue.arrayBuffer();
        if (!isSupportedWav(audioBytes)) {
          return Response.json({ error: "Audio must be a 16 kHz, 16-bit mono PCM WAV." }, { status: 400 });
        }
        if (!env.AZURE_SPEECH_KEY || !env.AZURE_SPEECH_REGION) {
          return Response.json({ error: "Azure Speech is not configured" }, { status: 500 });
        }

        const seconds = Math.max(1, (audioBytes.byteLength - 44) / 32_000);
        const reservation = await reserveSpeechUsage(env.DB, await hashClientIp(clientIp), seconds);
        if (reservation === "monthly") {
          return Response.json({
            error: "Monthly free speech quota reached. Practice audio playback is still available!",
            quotaExceeded: true,
          }, { status: 503 });
        }
        if (reservation === "daily") {
          return Response.json({ error: "Daily speaking limit reached. You can still listen and try again tomorrow." }, { status: 429 });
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
          return Response.json({ error: "Server busy, try again in 2 seconds." }, { status: 429 });
        }
        if (!azureRes.ok) {
          return Response.json({ error: "Azure Speech error" }, { status: azureRes.status });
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

        return Response.json({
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
        return Response.json({ error: "Pronunciation assessment is temporarily unavailable." }, { status: 500 });
      }
    }

    return env.ASSETS.fetch(request);
  },
};