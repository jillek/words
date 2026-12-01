# Project Overview & Architecture
You are building a multi-language vocabulary, listening, and pronunciation learning app (Mandarin, Hong Kong Cantonese, Dutch, English) designed for both adult tracks (HSK, G&B) and child tracks (HK EDB K1–K4, Dutch BAK).

## Tech Stack
- **Runtime & Package Manager**: Bun (`bun test`, `bun run`), TypeScript 5.8 (`strict: true`, `exactOptionalPropertyTypes: true`).
- **Frontend & Routing**: React 19, TanStack Start v1 (`@tanstack/react-start`, `@tanstack/react-router`), TanStack Query v5, Tailwind CSS v4 (`@theme` tokens in `src/styles.css`), Radix UI / Shadcn UI, Lucide React.
- **Backend & Storage**: Cloudflare Workers (`workerd`), Cloudflare D1 (SQLite) via Drizzle ORM, Cloudflare R2 (audio MP3s & simplified kid icons), Cloudflare KV (`PRO_STATUS` entitlement cache).
- **Native Shell**: Capacitor 8 (`@capacitor/core`, `@capacitor/ios`, `@capacitor/haptics`, StoreKit).

## Core Domain Model (Relational)
Never store vocabulary or user progress in flat CSVs or browser-only `localStorage` as the source of truth. Follow the **Concept-Lexeme** relational model:
1. `concepts`: Language-agnostic semantic units (`id`, `slug`, `icon_r2_key` for kid-friendly simplified visuals, `category`).
2. `lexemes`: Language-specific realizations (`id`, `concept_id`, `lang_code` e.g. `zh-CN`, `zh-HK`, `nl-NL`, `en-US`, `script_text`, `romanization` e.g. Pinyin/Jyutping/IPA, `tone_pattern`, `example_sentence`, `example_romanization`).
3. `audio_assets`: R2-backed MP3 pointers (`id`, `lexeme_id`, `clip_type` enum: `word` | `sentence` | `combined`, `r2_key`, `version_hash`, `tts_provider`, `pitch_contour_json` pre-computed normalized $F_0$ array).
4. `tracks` & `track_items`: Curated learning curricula (`HSK1`, `EDB_K1`, `BAK_NL`, `GNB_CUSTOM`) ordered by `position`, plus `is_free_tier` flags.
5. `user_profiles` & `user_progress`: Support multiple learner profiles under one account (e.g., parent adult profile + child profile) tracking SRS intervals, mastery status, and pronunciation scores.

## Pronunciation & Audio Analysis Engine (Zero-Cost Client-Side)
- **Dual-Signal Scoring**: Implement pronunciation feedback in `src/lib/pronunciation/` combining:
  1. **Pitch Contour + DTW (`pitchy`)**: Extract $F_0$ only on voiced frames (`clarity >= 0.85`), convert Hz to speaker-normalized semitones relative to median pitch (so adult and child vocal ranges align), and compute DTW distance against pre-computed reference contours stored in `audio_assets.pitch_contour_json`.
  2. **Web Speech API (`SpeechRecognition || webkitSpeechRecognition`)**: Transcribe using the lexeme's BCP-47 tag (`zh-CN`, `zh-HK`, `nl-NL`, `en-US`) with `maxAlternatives = 5` and compute normalized Levenshtein / phonetic similarity.
- **Language Weighting**: Weight pitch/tone at 65–70% for tonal languages (`zh-CN`, `zh-HK`) and 20% for non-tonal languages (`nl-NL`, `en-*`).
- **Graceful Degradation**: Always feature-detect `SpeechRecognition` and `navigator.mediaDevices`; if unsupported (e.g., Firefox), keep pitch visualization and self-playback active without throwing errors.

## Coding & UI Rules
- **Server Functions**: Use TanStack Start `createServerFn` for all DB reads/writes. Never expose TTS or R2 write credentials to client bundles.
- **No Query Waterfalls**: Pass `profileId` and `isPro` from root route loaders (`ensureQueryData`) down through route context so child queries execute immediately in parallel.
- **Capacitor & Hydration Safety**: Wrap all native plugin calls (`Haptics`, `StatusBar`, StoreKit, native audio session) in `Capacitor.isNativePlatform()` inside post-mount hooks or event handlers—never during SSR.
- **iOS Safe Areas**: Use root CSS `env(safe-area-inset-*)` variables. Add `collisionPadding` (>= 52px) on all Radix popovers/selects/toasts to clear the iPhone Dynamic Island.
- **Billing Guardrails**: On iOS native (`Capacitor.isNativePlatform()`), render only Apple StoreKit IAP flows (App Store Rule 3.1.1). Render Stripe/Paddle only on web. Verify receipts server-side and cache entitlements in Cloudflare KV (`PRO_STATUS`).
- **Kid Mode**: Respect a `visualMode: 'standard' | 'kids'` profile setting—in `kids` mode, prioritize `concepts.icon_r2_key`, enlarge touch targets, and hide dense phonetic notation unless toggled.