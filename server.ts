import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

const VOICE_FALLBACK_MAP: Record<string, string> = {
  // Male voices (14) — intentionally distributed across distinct core anchors
  Algieba: "Charon",
  Schedar: "Fenrir",
  Charon: "Charon",
  Orus: "Charon",
  Umbriel: "Charon",
  Enceladus: "Charon",
  Alnilam: "Fenrir",
  Algenib: "Fenrir",
  Fenrir: "Fenrir",
  Iapetus: "Fenrir",
  Rasalgethi: "Puck",
  Zubenelgenubi: "Charon",
  Sadaltager: "Puck",
  Puck: "Puck",
  // Female voices (10)
  Kore: "Kore",
  Zephyr: "Zephyr",
  Aoede: "Zephyr",
  Despina: "Kore",
  Sulafat: "Kore",
  Leda: "Zephyr",
  Vindemiatrix: "Zephyr",
  Gacrux: "Kore",
  Erinome: "Kore",
  Achernar: "Zephyr",
};

const CORE_VOICES = ["Charon", "Fenrir", "Puck", "Kore", "Zephyr"];

const DEPRECATED_MODELS = new Set([
  "gemini-1.5-flash",
  "gemini-1.5-pro",
  "gemini-pro",
  "gemini-2.0-flash",
  "gemini-2.0-pro",
  "gemini-2.0-flash-thinking",
]);

function resolveTtsModel(requestedModel?: string, modelTier?: string): string {
  const raw = typeof requestedModel === "string" ? requestedModel.trim() : "";
  if (raw) {
    if (DEPRECATED_MODELS.has(raw.toLowerCase())) {
      return "gemini-3.8-flash-tts";
    }
    // Allow valid Gemini TTS model identifiers (letters, digits, hyphens, dots)
    if (/^[a-zA-Z0-9._-]{4,80}$/.test(raw)) {
      return raw;
    }
  }
  return modelTier === "draft"
    ? "gemini-3.8-flash-lite-tts"
    : "gemini-3.8-flash-tts";
}

function ensureWavBase64(base64Data: string, mimeType?: string): string {
  const rawBytes = Buffer.from(base64Data, "base64");
  // Already a complete WAV file (RIFF header)
  if (
    rawBytes.length >= 12 &&
    rawBytes.toString("ascii", 0, 4) === "RIFF" &&
    rawBytes.toString("ascii", 8, 12) === "WAVE"
  ) {
    return base64Data;
  }
  // If raw PCM (e.g., audio/L16;rate=24000 from Gemini 2.5 TTS), prepend 44-byte WAV header
  const rateMatch = mimeType?.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + rawBytes.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(rawBytes.length, 40);
  return Buffer.concat([header, rawBytes]).toString("base64");
}

function ensureDistinctFallbackSpeakers(
  speakers: Array<{ name: string; voiceName: string }>
): Array<{ name: string; voiceName: string }> {
  const used = new Set<string>();
  return speakers.map((s) => {
    let candidate = VOICE_FALLBACK_MAP[s.voiceName] || "Charon";
    if (used.has(candidate)) {
      const alternate = CORE_VOICES.find((v) => !used.has(v));
      if (alternate) candidate = alternate;
    }
    used.add(candidate);
    return { ...s, voiceName: candidate };
  });
}

const VALID_VOICES = new Set(Object.keys(VOICE_FALLBACK_MAP));

function isVoiceRejectionError(err: unknown): boolean {
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: number }).status)
      : 0;
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  return (
    status === 400 &&
    (msg.includes("voice") ||
      msg.includes("prebuilt") ||
      msg.includes("invalid_argument"))
  );
}

function isQuotaExhaustedError(err: unknown): boolean {
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: number }).status)
      : 0;
  const msg = err instanceof Error ? err.message : "";
  return status === 429 || msg.includes("RESOURCE_EXHAUSTED");
}

function isDailyQuotaError(err: unknown): boolean {
  if (!isQuotaExhaustedError(err)) return false;
  const msg = err instanceof Error ? err.message : "";
  return (
    msg.includes("PerDay") ||
    msg.toLowerCase().includes("requests per day") ||
    msg.toLowerCase().includes("free_tier_requests")
  );
}

// Standard Gemini client for text/script parsing (gemini-4-hydrogen)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated v1beta client required for Gemini 3.8 TTS speechMetadata & speechConfig
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function deterministicVoiceSeed(voiceName: string, customSeed?: number): number {
  if (typeof customSeed === "number" && Number.isFinite(customSeed) && customSeed > 0) {
    return Math.floor(customSeed) % 2147483647;
  }
  let hash = 2166136261;
  for (let i = 0; i < voiceName.length; i++) {
    hash ^= voiceName.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (Math.abs(hash) % 900000) + 100000;
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      if (isDailyQuotaError(err)) {
        throw err;
      }
      const status =
        typeof err === "object" && err !== null && "status" in err
          ? Number((err as { status?: number }).status)
          : 0;
      const isTransient = status === 429 || status >= 500 || status === 0;
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function formatApiError(
  err: unknown,
  modelName?: string
): { status: number; message: string; dailyLimitReached?: boolean } {
  const rawMessage =
    err instanceof Error ? err.message : "Voice synthesis failed unexpectedly.";
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: number }).status) || 500
      : 500;

  if (
    status === 403 ||
    rawMessage.includes("PERMISSION_DENIED") ||
    rawMessage.includes("API_KEY_INVALID")
  ) {
    return {
      status: 403,
      message:
        "Gemini API key was rejected or is missing. Please verify your API key in Settings > Secrets.",
    };
  }
  if (isDailyQuotaError(err)) {
    const retryMatch = rawMessage.match(/Please retry in ([^."\\]+)/i);
    const retryNote = retryMatch ? ` Quota resets in ${retryMatch[1]}.` : "";
    const modelLabel = modelName ? ` (${modelName})` : "";
    return {
      status: 429,
      dailyLimitReached: true,
      message: `You are done for the day on this model${modelLabel} — your daily Free Tier request limit has been reached.${retryNote} Switch to a different TTS model above or wait until tomorrow (or connect a Paid API key in Settings > Secrets).`,
    };
  }
  if (status === 429 || rawMessage.includes("RESOURCE_EXHAUSTED")) {
    const modelLabel = modelName ? ` (${modelName})` : "";
    return {
      status: 429,
      dailyLimitReached: true,
      message: `Rate limit reached${modelLabel} — you may be done for the day on this model's Free Tier quota. Try waiting 60 seconds, switching to a different model above, or coming back after the daily reset.`,
    };
  }
  if (status === 404 || rawMessage.includes("NOT_FOUND")) {
    return {
      status: 404,
      message: `Model "${modelName || "requested"}" was not found or is not available on your API key. Please select gemini-3.8-flash-tts or gemini-3.8-flash-lite-tts.`,
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMessage,
  };
}

interface SynthesizeLineBody {
  text?: string;
  voiceName?: string;
  stylePrompt?: string;
  modelTier?: "studio" | "draft";
  model?: string;
  strictVoiceLock?: boolean;
  seed?: number;
}

interface SeparateScriptBody {
  rawScript?: string;
  castList?: Array<{ id: string; name: string; role: string }>;
}

interface SceneSpeaker {
  name: string;
  voiceName: string;
}

interface SceneTurn {
  speaker: string;
  text: string;
  style: string;
}

interface SynthesizeSceneBody {
  speakers?: SceneSpeaker[];
  turns?: SceneTurn[];
  model?: string;
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: "4mb" }));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // AI Script Separator + Formatter (extracts clean per-character spoken scripts in order)
  app.post("/api/script/separate", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error:
            "GEMINI_API_KEY is not configured on the server. Please check Settings > Secrets.",
        });
      }

      const body = req.body as SeparateScriptBody;
      const rawScript =
        typeof body.rawScript === "string" ? body.rawScript.trim() : "";
      const castList = Array.isArray(body.castList) ? body.castList : [];

      if (!rawScript) {
        return res
          .status(400)
          .json({ error: "Please paste a script to separate and format." });
      }
      if (rawScript.length > 30000) {
        return res.status(400).json({
          error:
            "Script exceeds 30,000 characters. Split it into episode acts before separating.",
        });
      }

      const castContext =
        castList.length > 0
          ? castList
              .map((c) => `- id: "${c.id}", name: "${c.name}", role: "${c.role}"`)
              .join("\n")
          : "No cast profiles provided.";

      const prompt = `You are a professional YouTube audio-drama script supervisor and TTS formatter.
Separate the following raw script by speaking character so the creator can record each character's entire audio track in ONE single TTS request and cut the lines back together during video editing.

Rules:
1. Identify every speaking character in the script. Merge obvious spelling/casing variants of the same character (e.g. "JULIAN", "Julian", "Julian (V.O.)" -> "Julian").
2. Extract EVERY spoken line in exact chronological order, assigning each spoken turn a 1-based global "orderIndex" (1, 2, 3, 4...) across the whole script so the editor knows the exact original sequence.
3. Strip ALL non-spoken stage directions, camera cues, scene headers (like "INT. OFFICE - NIGHT"), timestamps, SFX notes (like "[SFX: thunder]"), and parenthetical delivery tags (like "(angrily)" or "[whispering]") from the spoken "text".
4. Preserve the writer's exact spoken words—do NOT invent, summarize, or rewrite dialogue. Only fix broken mid-sentence line wraps and normalize punctuation so TTS reads smoothly and clearly.
5. Keep each character's lines in chronological order under their entry in "characters".
6. Match each character to an existing Cast Profile below if the name, first name, or role matches (return its exact "id" in "matchedCastId", or "" if no match).

Existing Cast Profiles:
${castContext}

Raw Script:
"""
${rawScript}
"""`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            seed: 42,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                characters: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      detectedName: {
                        type: Type.STRING,
                        description: "Clean display name of the speaking character.",
                      },
                      matchedCastId: {
                        type: Type.STRING,
                        description:
                          "Matching cast id from the provided list, or empty string if none.",
                      },
                      lines: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            orderIndex: {
                              type: Type.INTEGER,
                              description:
                                "1-based chronological turn number in the original script.",
                            },
                            text: {
                              type: Type.STRING,
                              description:
                                "Clean speakable dialogue text with stage directions and non-spoken markers removed.",
                            },
                          },
                          required: ["orderIndex", "text"],
                        },
                      },
                    },
                    required: ["detectedName", "matchedCastId", "lines"],
                  },
                },
              },
              required: ["characters"],
            },
          },
        })
      );

      const rawJson = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawJson) as {
        characters?: Array<{
          detectedName?: string;
          matchedCastId?: string;
          lines?: Array<{ orderIndex?: number; text?: string }>;
        }>;
      };

      const cleanedCharacters = (parsed.characters || [])
        .map((c) => ({
          detectedName: String(c.detectedName || "Speaker").trim(),
          matchedCastId: String(c.matchedCastId || "").trim(),
          lines: (c.lines || [])
            .map((l, idx) => ({
              orderIndex:
                typeof l.orderIndex === "number" && l.orderIndex > 0
                  ? Math.floor(l.orderIndex)
                  : idx + 1,
              text: String(l.text || "").trim(),
            }))
            .filter((l) => l.text.length > 0),
        }))
        .filter((c) => c.lines.length > 0);

      if (cleanedCharacters.length === 0) {
        return res.status(422).json({
          error:
            "No spoken character dialogue could be detected in that script. Make sure speaker names and dialogue lines are included.",
        });
      }

      return res.json({
        characters: cleanedCharacters,
        model: "gemini-4-hydrogen",
      });
    } catch (err) {
      console.error("[/api/script/separate] Error:", err);
      const formatted = formatApiError(err, "gemini-4-hydrogen");
      return res.status(formatted.status).json({
        error: formatted.message,
        dailyLimitReached: Boolean(formatted.dailyLimitReached),
      });
    }
  });

  // Single-character voice synthesis (supports Strict Voice Lock mode + full character batch up to 4,500 chars)
  app.post("/api/tts/line", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error:
            "GEMINI_API_KEY is not configured on the server. Please check Settings > Secrets.",
        });
      }

      const body = req.body as SynthesizeLineBody;
      const text = typeof body.text === "string" ? body.text.trim() : "";
      const voiceName =
        typeof body.voiceName === "string" && VALID_VOICES.has(body.voiceName)
          ? body.voiceName
          : "Kore";
      const useDeterministicLock = Boolean(body.strictVoiceLock);
      const rawStylePrompt =
        typeof body.stylePrompt === "string" ? body.stylePrompt.trim() : "";
      const stylePrompt =
        rawStylePrompt ||
        "slow, deliberate, unhurried pacing with clear pauses between sentences, never rushing";
      const model = resolveTtsModel(body.model, body.modelTier);
      const supportsSpeechMetadata = model.startsWith("gemini-3.8-");

      if (!text) {
        return res
          .status(400)
          .json({ error: "Dialogue text is required for synthesis." });
      }
      if (text.length > 4500) {
        return res.status(400).json({
          error:
            "Character script exceeds the 4,500-character single-request limit. Split it into Part 1 and Part 2.",
        });
      }

      const partPayload =
        stylePrompt && supportsSpeechMetadata
          ? {
              text,
              speechMetadata: {
                style: stylePrompt,
              },
            }
          : {
              text: `Read slowly and deliberately with this exact consistent voice (${stylePrompt}):\n\n${text}`,
            };

      let usedVoiceName = voiceName;
      const lockedSeed = deterministicVoiceSeed(`${voiceName}:${stylePrompt}`, body.seed);

      const callModel = (targetVoice: string, useDeterministicParams: boolean) =>
        withRetry(() =>
          ttsAi.models.generateContent({
            model,
            contents: [
              {
                role: "user",
                parts: [partPayload],
              },
            ],
            config: {
              ...(useDeterministicParams
                ? { seed: lockedSeed, temperature: 0.15 }
                : {}),
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: targetVoice },
                },
              },
            },
          })
        );

      let response;
      try {
        response = await callModel(usedVoiceName, useDeterministicLock);
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        const status =
          typeof err === "object" && err !== null && "status" in err
            ? Number((err as { status?: number }).status)
            : 0;
        const paramRejected =
          useDeterministicLock &&
          status === 400 &&
          (msg.includes("seed") || msg.includes("temperature"));

        if (paramRejected) {
          response = await callModel(usedVoiceName, false);
        } else {
          const fallbackVoice = VOICE_FALLBACK_MAP[usedVoiceName];
          if (
            fallbackVoice &&
            fallbackVoice !== usedVoiceName &&
            isVoiceRejectionError(err)
          ) {
            usedVoiceName = fallbackVoice;
            response = await callModel(fallbackVoice, useDeterministicLock);
          } else {
            throw err;
          }
        }
      }

      const inlineData =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const base64Audio = inlineData?.data;

      if (!base64Audio) {
        return res.status(502).json({
          error:
            "Voice engine completed without returning audio data. Try refining the text or vocal direction.",
        });
      }

      return res.json({
        audioBase64: ensureWavBase64(base64Audio, inlineData?.mimeType),
        mimeType: "audio/wav",
        model,
        voiceName: usedVoiceName,
        strictVoiceLock: useDeterministicLock,
        stylePrompt,
      });
    } catch (err) {
      const body = req.body as SynthesizeLineBody;
      const model = resolveTtsModel(body?.model, body?.modelTier);
      console.error("[/api/tts/line] Error:", err);
      const formatted = formatApiError(err, model);
      return res.status(formatted.status).json({
        error: formatted.message,
        dailyLimitReached: Boolean(formatted.dailyLimitReached),
      });
    }
  });

  // Full conversation synthesis in 1 single API request (1 speaker or 2-speaker multiSpeakerVoiceConfig)
  app.post("/api/tts/scene", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error:
            "GEMINI_API_KEY is not configured on the server. Please check Settings > Secrets.",
        });
      }

      const body = req.body as SynthesizeSceneBody;
      const speakers = Array.isArray(body.speakers) ? body.speakers : [];
      const turns = Array.isArray(body.turns) ? body.turns : [];

      if (speakers.length < 1 || speakers.length > 2) {
        return res.status(400).json({
          error:
            "Single-request conversation synthesis supports 1 or 2 cast speakers per call.",
        });
      }
      if (turns.length === 0 || turns.length > 120) {
        return res.status(400).json({
          error: "Conversation script must include between 1 and 120 dialogue turns.",
        });
      }

      const sanitizedSpeakers = speakers.map((s) => ({
        name: String(s.name || "").trim(),
        voiceName: VALID_VOICES.has(s.voiceName) ? s.voiceName : "Charon",
      }));

      if (sanitizedSpeakers.some((s) => !s.name)) {
        return res.status(400).json({
          error: "All assigned speakers must have a valid character name.",
        });
      }
      if (
        sanitizedSpeakers.length === 2 &&
        sanitizedSpeakers[0].name === sanitizedSpeakers[1].name
      ) {
        return res.status(400).json({
          error: "Both conversation speakers must have unique character names.",
        });
      }

      const nonEmptyTurns = turns.filter(
        (t) => typeof t.text === "string" && t.text.trim().length > 0
      );

      if (nonEmptyTurns.length === 0) {
        return res.status(400).json({
          error: "At least one non-empty dialogue turn is required.",
        });
      }

      const totalDialogueChars = nonEmptyTurns.reduce(
        (sum, t) => sum + t.text.trim().length,
        0
      );
      if (totalDialogueChars > 4500) {
        return res.status(400).json({
          error: `Script dialogue is ${totalDialogueChars.toLocaleString()} characters, exceeding the 4,500-character limit per single request. Split into two scenes for best consistency.`,
        });
      }

      const selectedModel = resolveTtsModel(body.model, "studio");
      const supportsSpeechMetadata = selectedModel.startsWith("gemini-3.8-");

      const isDual = sanitizedSpeakers.length === 2;

      // Build Gemini 3.8 multi-part speechMetadata payload
      const structuredParts = nonEmptyTurns.map((turn) => {
        const speakerName = String(turn.speaker || "").trim();
        const lineText = turn.text.trim();
        if (isDual) {
          const prefixedText = lineText.startsWith(`${speakerName}:`)
            ? lineText
            : `${speakerName}: ${lineText}`;
          return {
            text: prefixedText,
            speechMetadata: {
              speaker: speakerName,
              style: String(
                turn.style ||
                  "slow, deliberate, unhurried pacing with clear pauses between sentences"
              ).trim(),
            },
          };
        }
        return {
          text: lineText,
          speechMetadata: {
            style: String(
              turn.style ||
                "slow, deliberate, unhurried pacing with clear pauses between sentences"
            ).trim(),
          },
        };
      });

      // Build classic text-transcript prompt for non-3.8 TTS models (e.g. gemini-2.5-pro-preview-tts)
      const speakerGuide = sanitizedSpeakers
        .map((s) => {
          const firstTurn = nonEmptyTurns.find(
            (t) => String(t.speaker || "").trim() === s.name
          );
          return `- ${s.name}: ${firstTurn?.style || "slow, deliberate, consistent character voice"}`;
        })
        .join("\n");
      const transcriptBody = nonEmptyTurns
        .map((turn) => {
          const speakerName = String(turn.speaker || "").trim();
          const lineText = turn.text.trim();
          return isDual ? `${speakerName}: ${lineText}` : lineText;
        })
        .join("\n");
      const classicPromptText = isDual
        ? `Read the following 2-speaker conversation slowly and deliberately with clear pauses between sentences, never rushing. Keep each speaker strictly locked to their assigned voice:\n${speakerGuide}\n\n${transcriptBody}`
        : `Read the following narration slowly and deliberately with clear pauses between sentences, strictly maintaining this vocal style (${speakerGuide}):\n\n${transcriptBody}`;

      let activeSpeakers = sanitizedSpeakers;
      const sceneSeed = deterministicVoiceSeed(
        sanitizedSpeakers.map((s) => `${s.name}:${s.voiceName}`).join("|")
      );

      const runSceneCall = (
        speakerConfigs: Array<{ name: string; voiceName: string }>,
        useSpeechMetadata: boolean,
        useDeterministicParams: boolean
      ) =>
        withRetry(() =>
          ttsAi.models.generateContent({
            model: selectedModel,
            contents: [
              {
                role: "user",
                parts: useSpeechMetadata
                  ? structuredParts
                  : [{ text: classicPromptText }],
              },
            ],
            config: {
              ...(useDeterministicParams
                ? { seed: sceneSeed, temperature: 0.15 }
                : {}),
              responseModalities: ["AUDIO"],
              speechConfig:
                speakerConfigs.length === 2
                  ? {
                      multiSpeakerVoiceConfig: {
                        speakerVoiceConfigs: speakerConfigs.map((s) => ({
                          speaker: s.name,
                          voiceConfig: {
                            prebuiltVoiceConfig: { voiceName: s.voiceName },
                          },
                        })),
                      },
                    }
                  : {
                      voiceConfig: {
                        prebuiltVoiceConfig: {
                          voiceName: speakerConfigs[0].voiceName,
                        },
                      },
                    },
            },
          })
        );

      let response;
      try {
        response = await runSceneCall(activeSpeakers, supportsSpeechMetadata, true);
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        const status =
          typeof err === "object" && err !== null && "status" in err
            ? Number((err as { status?: number }).status)
            : 0;
        if (
          status === 400 &&
          (msg.includes("seed") || msg.includes("temperature"))
        ) {
          response = await runSceneCall(
            activeSpeakers,
            supportsSpeechMetadata,
            false
          );
        } else if (supportsSpeechMetadata && msg.includes("speechmetadata")) {
          response = await runSceneCall(activeSpeakers, false, false);
        } else if (isVoiceRejectionError(err)) {
          activeSpeakers = ensureDistinctFallbackSpeakers(sanitizedSpeakers);
          response = await runSceneCall(
            activeSpeakers,
            supportsSpeechMetadata,
            false
          );
        } else {
          throw err;
        }
      }

      const inlineData =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const base64Audio = inlineData?.data;

      if (!base64Audio) {
        return res.status(502).json({
          error:
            "Conversation synthesis returned no audio data. Please review your script and try again.",
        });
      }

      return res.json({
        audioBase64: ensureWavBase64(base64Audio, inlineData?.mimeType),
        mimeType: "audio/wav",
        model: selectedModel,
        voicesUsed: activeSpeakers.map((s) => ({
          name: s.name,
          voiceName: s.voiceName,
        })),
      });
    } catch (err) {
      const body = req.body as SynthesizeSceneBody;
      const selectedModel = resolveTtsModel(body?.model, "studio");
      console.error("[/api/tts/scene] Error:", err);
      const formatted = formatApiError(err, selectedModel);
      return res.status(formatted.status).json({
        error: formatted.message,
        dailyLimitReached: Boolean(formatted.dailyLimitReached),
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`VoxStage server running on http://0.0.0.0:${PORT}`);
  });
}

createApp();
