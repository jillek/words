export interface Env {
  ASSETS: { fetch: typeof fetch };
  AZURE_SPEECH_KEY: string;
  AZURE_SPEECH_REGION: string;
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
      try {
        const formData = await request.formData();
        const audioValue = formData.get("audio");
        const referenceText = String(formData.get("referenceText") || "").trim();
        const locale = String(formData.get("locale") || "zh-CN").trim();

        if (!(audioValue instanceof File) || !referenceText) {
          return Response.json({ error: "Missing audio or referenceText" }, { status: 400 });
        }
        if (!["zh-CN", "zh-HK", "nl-NL", "en-US"].includes(locale)) {
          return Response.json({ error: "Unsupported locale" }, { status: 400 });
        }
        if (!env.AZURE_SPEECH_KEY || !env.AZURE_SPEECH_REGION) {
          return Response.json({ error: "Azure Speech is not configured" }, { status: 500 });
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
          body: await audioValue.arrayBuffer(),
        });

        const data: unknown = await azureRes.json();
        if (!azureRes.ok) {
          return Response.json({ error: "Azure Speech error" }, { status: azureRes.status });
        }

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
        const errorMessage = err instanceof Error ? err.message : "Assessment failed";
        return Response.json({ error: errorMessage }, { status: 500 });
      }
    }

    return env.ASSETS.fetch(request);
  },
};