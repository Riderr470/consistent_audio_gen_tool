import { useEffect, useRef, useState } from "react";
import { Menu, Plus, RotateCcw, X } from "lucide-react";
import type {
  AudioTakeMeta,
  CharacterBatchTrack,
  CharacterProfile,
  DualSceneRecord,
  EmotionPreset,
  Episode,
  StudioProjectState,
} from "./types/studio";
import {
  CHARACTER_COLORS,
  PREBUILT_VOICES,
  SEED_CHARACTERS,
  SEED_EPISODES,
  buildCharacterStylePrompt,
  buildLockedCastStylePrompt,
  type SpeakingSpeedMode,
  type VoiceArchetypePreset,
} from "./lib/voiceDesign";
import {
  base64ToArrayBuffer,
  decodeAudioBuffer,
  extractWaveformPeaks,
} from "./lib/audioEngine";
import type { ParsedScriptTurn } from "./lib/scriptParser";
import {
  clearAllStudioStorage,
  deleteAudioTakeBuffer,
  loadProjectState,
  saveAudioTakeBuffer,
  saveProjectState,
} from "./lib/audioStorage";
import { CharacterAvatar } from "./components/CharacterAvatar";
import { CastVoiceStudio } from "./components/CastVoiceStudio";
import { DialogueScriptStudio } from "./components/DialogueScriptStudio";
import { PostProductionMaster } from "./components/PostProductionMaster";

type WorkspaceTab = "cast" | "script" | "master";

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("cast");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [seriesTitle, setSeriesTitle] = useState("Meridian: Audio Drama");
  const [characters, setCharacters] =
    useState<CharacterProfile[]>(SEED_CHARACTERS);
  const [episodes, setEpisodes] = useState<Episode[]>(SEED_EPISODES);
  const [takesMeta, setTakesMeta] = useState<Record<string, AudioTakeMeta>>({});

  const [selectedCharacterId, setSelectedCharacterId] = useState<string>(
    SEED_CHARACTERS[0].id
  );
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>(
    SEED_EPISODES[0].id
  );

  // Synthesis states
  const [modelTier, setModelTier] = useState<"studio" | "draft">("studio");
  const [isAuditioning, setIsAuditioning] = useState(false);
  const [auditionError, setAuditionError] = useState<string | null>(null);

  const [synthesizingLineIds, setSynthesizingLineIds] = useState<Set<string>>(
    () => new Set()
  );
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const batchCancelRef = useRef(false);

  const [isSynthesizingDual, setIsSynthesizingDual] = useState(false);
  const [dualError, setDualError] = useState<string | null>(null);
  const [dualDailyLimitReached, setDualDailyLimitReached] = useState(false);
  const [conversationModel, setConversationModel] = useState<string>(
    "gemini-3.8-flash-tts"
  );
  const [speakingSpeed, setSpeakingSpeed] = useState<SpeakingSpeedMode>("slow");

  // Per-Character Batch Recording states
  const [synthesizingBatchIds, setSynthesizingBatchIds] = useState<Set<string>>(
    () => new Set()
  );
  const [batchErrors, setBatchErrors] = useState<
    Record<string, { message: string; dailyLimitReached: boolean }>
  >({});

  const [confirmReset, setConfirmReset] = useState(false);

  // Hydrate persisted studio state from IndexedDB
  useEffect(() => {
    let active = true;
    loadProjectState().then((saved) => {
      if (!active) return;
      if (saved && saved.characters.length > 0 && saved.episodes.length > 0) {
        const hasRecordedAudio = Object.keys(saved.takesMeta || {}).length > 0;
        const isLegacyStarter =
          !hasRecordedAudio &&
          saved.characters.some((c) => c.id === "char-narrator") &&
          !saved.characters.some((c) => c.id === "char-smooth-deep");

        if (isLegacyStarter) {
          setSeriesTitle("Meridian: Audio Drama");
          setCharacters(SEED_CHARACTERS);
          setEpisodes(SEED_EPISODES);
          setTakesMeta({});
          setSelectedCharacterId(SEED_CHARACTERS[0].id);
          setSelectedEpisodeId(SEED_EPISODES[0].id);
        } else {
          const normalizedChars: CharacterProfile[] = saved.characters.map(
            (c) => {
              const voiceInfo = PREBUILT_VOICES.find(
                (v) => v.name === c.baseVoice
              );
              return {
                ...c,
                voiceGender: c.voiceGender || voiceInfo?.gender || "Male",
                expressiveness:
                  typeof c.expressiveness === "number" ? c.expressiveness : 50,
              };
            }
          );
          setSeriesTitle(saved.seriesTitle || "Meridian: Audio Drama");
          setCharacters(normalizedChars);
          setEpisodes(saved.episodes);
          setTakesMeta(saved.takesMeta || {});
          setSelectedCharacterId(normalizedChars[0].id);
          setSelectedEpisodeId(saved.episodes[0].id);
        }
      }
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Debounced autosave to IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      const payload: StudioProjectState = {
        seriesTitle,
        characters,
        episodes,
        takesMeta,
      };
      saveProjectState(payload);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [hydrated, seriesTitle, characters, episodes, takesMeta]);

  const activeCharacter =
    characters.find((c) => c.id === selectedCharacterId) || characters[0];
  const activeEpisode =
    episodes.find((e) => e.id === selectedEpisodeId) || episodes[0];

  // Shared helper to store a newly synthesized WAV response
  const persistSynthesizedAudio = async (
    base64Audio: string,
    metaInput: Omit<AudioTakeMeta, "id" | "createdAt" | "durationSec" | "sampleRate" | "peaks">
  ): Promise<AudioTakeMeta> => {
    const arrayBuffer = base64ToArrayBuffer(base64Audio);
    const decoded = await decodeAudioBuffer(arrayBuffer);
    const peaks = extractWaveformPeaks(decoded, 84);
    const takeId = `take-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    await saveAudioTakeBuffer(takeId, arrayBuffer);

    const meta: AudioTakeMeta = {
      id: takeId,
      createdAt: Date.now(),
      durationSec: decoded.duration,
      sampleRate: decoded.sampleRate,
      peaks,
      ...metaInput,
    };

    setTakesMeta((prev) => ({ ...prev, [takeId]: meta }));
    return meta;
  };

  // Character CRUD
  const handleAddCharacter = () => {
    const nextIdx = characters.length;
    const voiceInfo = PREBUILT_VOICES[nextIdx % PREBUILT_VOICES.length];
    const colorHex = CHARACTER_COLORS[nextIdx % CHARACTER_COLORS.length];
    const newChar: CharacterProfile = {
      id: `char-${Date.now()}`,
      name: `New Character ${nextIdx + 1}`,
      role: "Supporting Cast",
      colorHex,
      voiceGender: voiceInfo.gender,
      baseVoice: voiceInfo.name,
      ageRegister: "Adult",
      timbre: "Crisp & Articulate",
      pitchBias: "Neutral",
      defaultPace: "Conversational",
      expressiveness: 50,
      accentRegion: "General American",
      accentStrength: 40,
      dialectNotes: "",
      voiceBible: "Distinct, memorable voice with steady cadence",
      defaultEmotion: "Neutral",
      auditionLine:
        "Testing one, two. <breath> Let's make sure this character's voice cuts cleanly through the mix.",
    };
    setCharacters((prev) => [...prev, newChar]);
    setSelectedCharacterId(newChar.id);
    setActiveTab("cast");
    setMobileMenuOpen(false);
  };

  const handleAddFromArchetype = (preset: VoiceArchetypePreset) => {
    const colorHex =
      CHARACTER_COLORS[characters.length % CHARACTER_COLORS.length];
    const newChar: CharacterProfile = {
      id: `char-${Date.now()}`,
      name: preset.defaultName,
      role: preset.defaultRole,
      colorHex,
      ...preset.profile,
    };
    setCharacters((prev) => [...prev, newChar]);
    setSelectedCharacterId(newChar.id);
    setActiveTab("cast");
    setMobileMenuOpen(false);
  };

  const handleUpdateCharacter = (updated: CharacterProfile) => {
    setCharacters((prev) =>
      prev.map((c) => (c.id === updated.id ? updated : c))
    );
  };

  const handleDuplicateCharacter = (source: CharacterProfile) => {
    const copy: CharacterProfile = {
      ...source,
      id: `char-${Date.now()}`,
      name: `${source.name} (Variant)`,
      auditionTakeId: undefined,
      colorHex:
        CHARACTER_COLORS[characters.length % CHARACTER_COLORS.length],
    };
    setCharacters((prev) => [...prev, copy]);
    setSelectedCharacterId(copy.id);
  };

  const handleDeleteCharacter = (characterId: string) => {
    if (characters.length <= 1) return;
    const remaining = characters.filter((c) => c.id !== characterId);
    const fallbackId = remaining[0].id;
    setCharacters(remaining);
    if (selectedCharacterId === characterId) {
      setSelectedCharacterId(fallbackId);
    }
    // Reassign orphaned episode lines to fallback cast member
    setEpisodes((prev) =>
      prev.map((ep) => ({
        ...ep,
        lines: ep.lines.map((line) =>
          line.characterId === characterId
            ? { ...line, characterId: fallbackId }
            : line
        ),
      }))
    );
  };

  // Episode CRUD
  const handleAddEpisode = () => {
    const nextNum =
      episodes.reduce((max, ep) => Math.max(max, ep.number), 0) + 1;
    const firstChar = characters[0];
    const newEp: Episode = {
      id: `ep-${Date.now()}`,
      number: nextNum,
      title: `Untitled Episode ${String(nextNum).padStart(2, "0")}`,
      synopsis: "",
      gapSeconds: 0.35,
      dualScenes: [],
      lines: [
        {
          id: `line-${Date.now()}-1`,
          characterId: firstChar.id,
          text: "",
          emotion: firstChar.defaultEmotion,
          intensity: 3,
          pace: "Normal",
          deliveryNote: "",
          takeIds: [],
        },
      ],
    };
    setEpisodes((prev) => [...prev, newEp]);
    setSelectedEpisodeId(newEp.id);
    setActiveTab("script");
    setMobileMenuOpen(false);
  };

  const handleUpdateEpisode = (updated: Episode) => {
    setEpisodes((prev) =>
      prev.map((ep) => (ep.id === updated.id ? updated : ep))
    );
  };

  // Character Audition Synthesis
  const handleAuditionVoice = async (
    character: CharacterProfile,
    text: string,
    emotion: EmotionPreset,
    intensity: number
  ) => {
    setIsAuditioning(true);
    setAuditionError(null);
    try {
      const stylePrompt = buildCharacterStylePrompt(character, {
        emotion,
        intensity,
        pace: "Slow",
      });

      const res = await fetch("/api/tts/line", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          voiceName: character.baseVoice,
          stylePrompt,
          modelTier,
          strictVoiceLock: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Voice audition failed.");
      }

      const meta = await persistSynthesizedAudio(data.audioBase64, {
        styleSnapshot: stylePrompt,
        model: data.model || "gemini-3.8-flash-tts",
        emotion,
        intensity,
        label: `${character.name} Audition`,
      });

      setCharacters((prev) =>
        prev.map((c) =>
          c.id === character.id ? { ...c, auditionTakeId: meta.id } : c
        )
      );
    } catch (err) {
      setAuditionError(
        err instanceof Error ? err.message : "Voice audition failed."
      );
    } finally {
      setIsAuditioning(false);
    }
  };

  // Single Dialogue Line Synthesis
  const handleSynthesizeLine = async (
    episodeId: string,
    lineId: string
  ): Promise<void> => {
    const ep = episodes.find((e) => e.id === episodeId);
    const line = ep?.lines.find((l) => l.id === lineId);
    if (!ep || !line || !line.text.trim()) return;

    const char =
      characters.find((c) => c.id === line.characterId) || characters[0];

    setSynthesizingLineIds((prev) => new Set(prev).add(lineId));
    setLineErrors((prev) => {
      const next = { ...prev };
      delete next[lineId];
      return next;
    });

    try {
      const stylePrompt = buildCharacterStylePrompt(char, {
        emotion: line.emotion,
        intensity: line.intensity,
        pace: line.pace,
        deliveryNote: line.deliveryNote,
      });

      const res = await fetch("/api/tts/line", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: line.text,
          voiceName: char.baseVoice,
          stylePrompt,
          modelTier,
          strictVoiceLock: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Dialogue line synthesis failed.");
      }

      const meta = await persistSynthesizedAudio(data.audioBase64, {
        styleSnapshot: stylePrompt,
        model: data.model || "gemini-3.8-flash-tts",
        emotion: line.emotion,
        intensity: line.intensity,
        label: `${char.name} · ${line.emotion}`,
      });

      setEpisodes((prev) =>
        prev.map((e) => {
          if (e.id !== episodeId) return e;
          return {
            ...e,
            lines: e.lines.map((l) =>
              l.id === lineId
                ? {
                    ...l,
                    activeTakeId: meta.id,
                    takeIds: [...l.takeIds, meta.id],
                  }
                : l
            ),
          };
        })
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to synthesize line.";
      setLineErrors((prev) => ({ ...prev, [lineId]: message }));
    } finally {
      setSynthesizingLineIds((prev) => {
        const next = new Set(prev);
        next.delete(lineId);
        return next;
      });
    }
  };

  // Batch Synthesize Episode Lines
  const handleBatchSynthesize = async (mode: "missing" | "all") => {
    const targets = activeEpisode.lines.filter((line) => {
      if (!line.text.trim()) return false;
      if (mode === "all") return true;
      return !line.activeTakeId || !takesMeta[line.activeTakeId];
    });
    if (targets.length === 0) return;

    batchCancelRef.current = false;
    setBatchProgress({ current: 0, total: targets.length });

    for (let i = 0; i < targets.length; i++) {
      if (batchCancelRef.current) break;
      setBatchProgress({ current: i + 1, total: targets.length });
      await handleSynthesizeLine(activeEpisode.id, targets[i].id);
    }

    setBatchProgress(null);
  };

  const handleCancelBatch = () => {
    batchCancelRef.current = true;
  };

  const handleDeleteTake = (
    episodeId: string,
    lineId: string,
    takeId: string
  ) => {
    deleteAudioTakeBuffer(takeId);
    setTakesMeta((prev) => {
      const next = { ...prev };
      delete next[takeId];
      return next;
    });
    setEpisodes((prev) =>
      prev.map((ep) => {
        if (ep.id !== episodeId) return ep;
        return {
          ...ep,
          lines: ep.lines.map((l) => {
            if (l.id !== lineId) return l;
            const remaining = l.takeIds.filter((id) => id !== takeId);
            const nextActive =
              l.activeTakeId === takeId
                ? remaining[remaining.length - 1]
                : l.activeTakeId;
            return { ...l, takeIds: remaining, activeTakeId: nextActive };
          }),
        };
      })
    );
  };

  // Dual-Speaker Scene Synthesis
  const handleSynthesizeDualScene = async (
    title: string,
    speakerAId: string,
    speakerBId: string,
    lineIds: string[]
  ) => {
    const charA = characters.find((c) => c.id === speakerAId);
    const charB = characters.find((c) => c.id === speakerBId);
    if (!charA || !charB) return;

    const selectedLines = activeEpisode.lines.filter((l) =>
      lineIds.includes(l.id)
    );
    if (selectedLines.length === 0) return;

    setIsSynthesizingDual(true);
    setDualError(null);
    setDualDailyLimitReached(false);
    try {
      const firstA = charA.name.trim().split(/\s+/)[0] || "Speaker1";
      const firstB = charB.name.trim().split(/\s+/)[0] || "Speaker2";
      const tagA =
        firstA.toLowerCase() === firstB.toLowerCase() ? "Speaker1" : firstA;
      const tagB =
        firstA.toLowerCase() === firstB.toLowerCase() ? "Speaker2" : firstB;

      const turns = selectedLines.map((line) => {
        const speakerChar = line.characterId === charA.id ? charA : charB;
        const speakerTag = line.characterId === charA.id ? tagA : tagB;
        return {
          speaker: speakerTag,
          text: line.text,
          style: buildCharacterStylePrompt(speakerChar, {
            emotion: line.emotion,
            intensity: line.intensity,
            pace: line.pace,
            deliveryNote: line.deliveryNote,
          }),
        };
      });

      const res = await fetch("/api/tts/scene", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: conversationModel,
          speakers: [
            { name: tagA, voiceName: charA.baseVoice },
            { name: tagB, voiceName: charB.baseVoice },
          ],
          turns,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 429 || data.dailyLimitReached) {
          setDualDailyLimitReached(true);
        }
        throw new Error(data.error || "Dual-speaker scene synthesis failed.");
      }

      const meta = await persistSynthesizedAudio(data.audioBase64, {
        styleSnapshot: `Dual-speaker scene: ${charA.name} & ${charB.name}`,
        model: data.model || conversationModel,
        emotion: "Neutral",
        intensity: 3,
        label: title,
      });

      const record: DualSceneRecord = {
        id: `scene-${Date.now()}`,
        title,
        speakerAId,
        speakerBId,
        lineIds,
        takeId: meta.id,
        createdAt: Date.now(),
      };

      setEpisodes((prev) =>
        prev.map((ep) =>
          ep.id === activeEpisode.id
            ? { ...ep, dualScenes: [record, ...ep.dualScenes] }
            : ep
        )
      );
    } catch (err) {
      setDualError(
        err instanceof Error
          ? err.message
          : "Dual-speaker scene synthesis failed."
      );
    } finally {
      setIsSynthesizingDual(false);
    }
  };

  // Full-Script 1-Request Conversation Synthesis (1 or 2 locked speakers)
  const handleSynthesizeFullScript = async (payload: {
    title: string;
    speakerA: CharacterProfile;
    speakerB: CharacterProfile | null;
    turns: ParsedScriptTurn[];
    scriptText: string;
    totalChars: number;
  }) => {
    setIsSynthesizingDual(true);
    setDualError(null);
    setDualDailyLimitReached(false);
    try {
      // Crisp single-word speaker labels prevent multi-speaker identity drift
      const rawA = payload.speakerA.name.trim().split(/\s+/)[0] || "Speaker1";
      const rawB = payload.speakerB
        ? payload.speakerB.name.trim().split(/\s+/)[0] || "Speaker2"
        : null;
      const collide =
        rawB !== null && rawA.toLowerCase() === rawB.toLowerCase();
      const tagA = collide ? "Speaker1" : rawA;
      const tagB = rawB ? (collide ? "Speaker2" : rawB) : null;

      const speakersPayload =
        payload.speakerB && tagB
          ? [
              {
                name: tagA,
                voiceName: payload.speakerA.baseVoice,
              },
              {
                name: tagB,
                voiceName: payload.speakerB.baseVoice,
              },
            ]
          : [
              {
                name: tagA,
                voiceName: payload.speakerA.baseVoice,
              },
            ];

      const turnsPayload = payload.turns.map((turn) => ({
        speaker:
          turn.character.id === payload.speakerA.id ? tagA : tagB || tagA,
        text: turn.text,
        style: turn.compiledStyle,
      }));

      const res = await fetch("/api/tts/scene", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: conversationModel,
          speakers: speakersPayload,
          turns: turnsPayload,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 429 || data.dailyLimitReached) {
          setDualDailyLimitReached(true);
        }
        throw new Error(
          data.error || "Full conversation synthesis failed."
        );
      }

      const labelSpeakers = payload.speakerB
        ? `${payload.speakerA.name} & ${payload.speakerB.name}`
        : payload.speakerA.name;

      const meta = await persistSynthesizedAudio(data.audioBase64, {
        styleSnapshot: `Full 1-request conversation: ${labelSpeakers}`,
        model: data.model || conversationModel,
        emotion: "Neutral",
        intensity: 3,
        label: payload.title,
      });

      const record: DualSceneRecord = {
        id: `scene-${Date.now()}`,
        title: payload.title,
        speakerAId: payload.speakerA.id,
        speakerBId: payload.speakerB?.id || payload.speakerA.id,
        lineIds: [],
        scriptText: payload.scriptText,
        turnCount: payload.turns.length,
        charCount: payload.totalChars,
        takeId: meta.id,
        createdAt: Date.now(),
      };

      setEpisodes((prev) =>
        prev.map((ep) =>
          ep.id === activeEpisode.id
            ? {
                ...ep,
                dualScenes: [record, ...ep.dualScenes],
                fullScriptTitle: `Scene ${String(ep.dualScenes.length + 2).padStart(2, "0")}`,
              }
            : ep
        )
      );
    } catch (err) {
      setDualError(
        err instanceof Error
          ? err.message
          : "Full conversation synthesis failed."
      );
    } finally {
      setIsSynthesizingDual(false);
    }
  };

  const handleDeleteDualScene = (sceneId: string) => {
    const target = activeEpisode.dualScenes.find((s) => s.id === sceneId);
    if (target?.takeId) {
      deleteAudioTakeBuffer(target.takeId);
    }
    setEpisodes((prev) =>
      prev.map((ep) =>
        ep.id === activeEpisode.id
          ? {
              ...ep,
              dualScenes: ep.dualScenes.filter((s) => s.id !== sceneId),
            }
          : ep
      )
    );
  };

  // Single-Request Full-Character Stem Synthesis (1 API request per character, Strict Prebuilt Voice Lock)
  const handleSynthesizeBatch = async (track: CharacterBatchTrack) => {
    const cleanText = track.formattedText.trim();
    if (!cleanText) return;

    const char =
      characters.find((c) => c.id === track.characterId) || characters[0];

    setSynthesizingBatchIds((prev) => new Set(prev).add(track.id));
    setBatchErrors((prev) => {
      const next = { ...prev };
      delete next[track.id];
      return next;
    });

    try {
      // Always honor the selected Cast Voice profile + locked speaking speed (Slow by default)
      const stylePrompt = track.strictVoiceLock
        ? buildLockedCastStylePrompt(char, speakingSpeed)
        : buildCharacterStylePrompt(char, {
            emotion: char.defaultEmotion,
            intensity: char.expressiveness <= 5 ? 1 : 3,
            pace: speakingSpeed === "very-slow" || speakingSpeed === "slow" ? "Slow" : "Normal",
          });

      const res = await fetch("/api/tts/line", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: cleanText,
          voiceName: track.voiceName || char.baseVoice,
          stylePrompt,
          model: conversationModel,
          strictVoiceLock: track.strictVoiceLock,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const isLimit = res.status === 429 || Boolean(data.dailyLimitReached);
        setBatchErrors((prev) => ({
          ...prev,
          [track.id]: {
            message: data.error || "Character audio synthesis failed.",
            dailyLimitReached: isLimit,
          },
        }));
        return;
      }

      const usedModel = data.model || conversationModel;
      const meta = await persistSynthesizedAudio(data.audioBase64, {
        styleSnapshot: track.strictVoiceLock
          ? `Strict Voice Lock (${track.voiceName})`
          : stylePrompt,
        model: usedModel,
        emotion: char.defaultEmotion,
        intensity: 3,
        label: `${track.detectedName} (Full Stem)`,
      });

      const sceneId = `stem-${track.id}`;
      const stemScene: DualSceneRecord = {
        id: sceneId,
        title: `${track.detectedName} — Full Audio Stem`,
        speakerAId: char.id,
        speakerBId: char.id,
        lineIds: [],
        scriptText: cleanText,
        turnCount: track.cues.length || 1,
        charCount: cleanText.length,
        takeId: meta.id,
        createdAt: Date.now(),
      };

      setEpisodes((prev) =>
        prev.map((ep) => {
          if (ep.id !== activeEpisode.id) return ep;
          const nextBatches = (ep.characterBatches || []).map((b) =>
            b.id === track.id
              ? { ...b, takeId: meta.id, lastModel: usedModel }
              : b
          );
          const filteredScenes = ep.dualScenes.filter((s) => s.id !== sceneId);
          return {
            ...ep,
            characterBatches: nextBatches,
            dualScenes: [stemScene, ...filteredScenes],
          };
        })
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Character audio synthesis failed.";
      setBatchErrors((prev) => ({
        ...prev,
        [track.id]: { message, dailyLimitReached: false },
      }));
    } finally {
      setSynthesizingBatchIds((prev) => {
        const next = new Set(prev);
        next.delete(track.id);
        return next;
      });
    }
  };

  const handleResetProject = async () => {
    await clearAllStudioStorage();
    setSeriesTitle("Meridian: Audio Drama");
    setCharacters(SEED_CHARACTERS);
    setEpisodes(SEED_EPISODES);
    setTakesMeta({});
    setSelectedCharacterId(SEED_CHARACTERS[0].id);
    setSelectedEpisodeId(SEED_EPISODES[0].id);
    setConfirmReset(false);
    setLineErrors({});
    setAuditionError(null);
    setDualError(null);
    setDualDailyLimitReached(false);
    setBatchErrors({});
  };

  const sidebarContent = (
    <div className="h-full flex flex-col bg-[#101318] border-r border-white/8 select-none">
      {/* Series Title */}
      <div className="px-4 py-4 border-b border-white/8 space-y-1">
        <div className="text-[11px] font-medium text-[#717A8C]">
          YouTube Series Project
        </div>
        <input
          type="text"
          value={seriesTitle}
          onChange={(e) => setSeriesTitle(e.target.value)}
          aria-label="YouTube series title"
          className="w-full font-display text-sm font-semibold text-[#F8FAFC] bg-transparent border-b border-transparent hover:border-white/15 focus:border-[#E59838] focus:outline-none pb-0.5 truncate"
        />
      </div>

      {/* Scrollable Cast & Episodes Rail */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-7">
        {/* Cast Roster */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-2">
            <span className="text-xs font-medium text-[#8B93A3]">
              Cast Voices ({characters.length})
            </span>
            <button
              type="button"
              onClick={handleAddCharacter}
              className="text-xs text-[#E59838] hover:text-[#F0A84C] inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </button>
          </div>

          <div className="space-y-1">
            {characters.map((char) => {
              const isSelected =
                activeTab === "cast" && selectedCharacterId === char.id;
              return (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => {
                    setSelectedCharacterId(char.id);
                    setActiveTab("cast");
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[#1B202A] text-[#F8FAFC]"
                      : "text-[#C5CBD6] hover:bg-white/[0.04]"
                  }`}
                >
                  <CharacterAvatar character={char} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate leading-snug">
                      {char.name}
                    </div>
                    <div className="text-[11px] text-[#7D8596] truncate">
                      {char.baseVoice} ·{" "}
                      {char.accentRegion === "Custom Accent"
                        ? char.customAccent || "Custom"
                        : char.accentRegion.split(" (")[0]}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Episodes List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-2">
            <span className="text-xs font-medium text-[#8B93A3]">
              Episodes ({episodes.length})
            </span>
            <button
              type="button"
              onClick={handleAddEpisode}
              className="text-xs text-[#E59838] hover:text-[#F0A84C] inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </button>
          </div>

          <div className="space-y-1">
            {episodes.map((ep) => {
              const isSelected =
                (activeTab === "script" || activeTab === "master") &&
                selectedEpisodeId === ep.id;
              const recorded = ep.lines.filter(
                (l) => l.activeTakeId && takesMeta[l.activeTakeId]
              ).length;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => {
                    setSelectedEpisodeId(ep.id);
                    if (activeTab === "cast") {
                      setActiveTab("script");
                    }
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[#1B202A] text-[#F8FAFC]"
                      : "text-[#C5CBD6] hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[#E59838] tabular-nums">
                      EP {String(ep.number).padStart(2, "0")}
                    </span>
                    <span className="font-mono text-[11px] text-[#7D8596] tabular-nums">
                      {recorded}/{ep.lines.length}
                    </span>
                  </div>
                  <div className="text-sm font-medium truncate mt-0.5">
                    {ep.title}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quiet Footer Action */}
      <div className="px-4 py-3 border-t border-white/8">
        {confirmReset ? (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#FCA5A5]">Reset studio?</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetProject}
                className="text-[#EF4444] font-medium hover:underline cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="text-[#8B93A3] hover:text-[#F1F3F5] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="text-xs text-[#6B7280] hover:text-[#CBD5E1] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Starter Series
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#0D0F12] text-[#F1F3F5]">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-5 lg:px-6 bg-[#0D0F12]/95 backdrop-blur border-b border-white/8 flex items-center justify-between gap-8">
        {/* Zone 1: Single Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle studio sidebar"
            className="lg:hidden p-1.5 -ml-1.5 text-[#9CA3AF] hover:text-[#F8FAFC] cursor-pointer"
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5" />
            ) : (
              <Menu className="w-5 h-5" />
            )}
          </button>
          <span className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0">
            VoxStage
          </span>
        </div>

        {/* Zone 2: Clean Single-Line Navigation Links */}
        <nav
          aria-label="Workspace sections"
          className="flex items-center gap-6 sm:gap-8 text-sm font-medium overflow-x-auto"
        >
          {(
            [
              { id: "cast", label: "Cast Voices" },
              { id: "script", label: "Dialogue Script" },
              { id: "master", label: "Master & Export" },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-14 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "border-[#E59838] text-[#F8FAFC]"
                    : "border-transparent text-[#8B93A3] hover:text-[#E5E7EB]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0 hidden sm:flex items-center">
          <button
            type="button"
            onClick={() => setActiveTab("master")}
            className="px-4 py-1.5 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Export Audio
          </button>
        </div>
      </header>

      {/* Main Studio Body */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-[268px] shrink-0 sticky top-14 h-[calc(100vh-3.5rem)]">
          {sidebarContent}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden fixed inset-0 top-14 z-40 flex">
            <div className="w-72 max-w-[85vw] h-full shadow-2xl">
              {sidebarContent}
            </div>
            <button
              type="button"
              aria-label="Close sidebar overlay"
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 bg-black/60"
            />
          </div>
        )}

        {/* Active Workspace Viewport */}
        <main className="flex-1 min-w-0 bg-[#0D0F12]">
          {activeTab === "cast" && activeCharacter && (
            <CastVoiceStudio
              character={activeCharacter}
              auditionTake={
                activeCharacter.auditionTakeId
                  ? takesMeta[activeCharacter.auditionTakeId]
                  : undefined
              }
              isAuditioning={isAuditioning}
              auditionError={auditionError}
              canDelete={characters.length > 1}
              onUpdateCharacter={handleUpdateCharacter}
              onDuplicateCharacter={handleDuplicateCharacter}
              onDeleteCharacter={handleDeleteCharacter}
              onAddFromArchetype={handleAddFromArchetype}
              onAuditionVoice={handleAuditionVoice}
            />
          )}

          {activeTab === "script" && activeEpisode && (
            <DialogueScriptStudio
              episode={activeEpisode}
              characters={characters}
              takesMeta={takesMeta}
              synthesizingLineIds={synthesizingLineIds}
              lineErrors={lineErrors}
              batchProgress={batchProgress}
              modelTier={modelTier}
              onChangeModelTier={setModelTier}
              onUpdateEpisode={handleUpdateEpisode}
              onSynthesizeLine={handleSynthesizeLine}
              onBatchSynthesize={handleBatchSynthesize}
              onCancelBatch={handleCancelBatch}
              onDeleteTake={handleDeleteTake}
              onSynthesizeDualScene={handleSynthesizeDualScene}
              onSynthesizeFullScript={handleSynthesizeFullScript}
              isSynthesizingDual={isSynthesizingDual}
              dualError={dualError}
              dualDailyLimitReached={dualDailyLimitReached}
              conversationModel={conversationModel}
              onChangeConversationModel={(nextModel) => {
                setConversationModel(nextModel);
                setDualError(null);
                setDualDailyLimitReached(false);
                setBatchErrors({});
              }}
              speakingSpeed={speakingSpeed}
              onChangeSpeakingSpeed={setSpeakingSpeed}
              synthesizingBatchIds={synthesizingBatchIds}
              batchErrors={batchErrors}
              onSynthesizeBatch={handleSynthesizeBatch}
              onDeleteDualScene={handleDeleteDualScene}
              onOpenMasterExport={() => setActiveTab("master")}
            />
          )}

          {activeTab === "master" && activeEpisode && (
            <PostProductionMaster
              episode={activeEpisode}
              characters={characters}
              takesMeta={takesMeta}
              onUpdateEpisodeGap={(gapSeconds) =>
                handleUpdateEpisode({ ...activeEpisode, gapSeconds })
              }
              onJumpToScript={() => setActiveTab("script")}
            />
          )}
        </main>
      </div>
    </div>
  );
}
