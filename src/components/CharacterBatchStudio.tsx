import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Loader2,
  Lock,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Split,
  Trash2,
} from "lucide-react";
import type {
  AudioTakeMeta,
  CharacterBatchTrack,
  CharacterProfile,
  Episode,
  PrebuiltVoiceName,
  SeparatedCue,
} from "../types/studio";
import { PREBUILT_VOICES, type SpeakingSpeedMode } from "../lib/voiceDesign";
import { formatTimecode, slugifyFilename } from "../lib/audioEngine";
import { CONVERSATION_TTS_MODELS } from "./FullScriptConversation";
import { CharacterAvatar } from "./CharacterAvatar";
import { WaveformPlayer } from "./WaveformPlayer";

const BATCH_MAX_CHARS = 4500;

export type PauseSpacingMode = "paragraph" | "ellipsis" | "compact";

export function joinCuesWithPause(
  cues: Array<{ orderIndex: number; text: string }>,
  mode: PauseSpacingMode
): string {
  const texts = cues.map((c) => c.text.trim()).filter(Boolean);
  if (mode === "ellipsis") return texts.join("\n\n...\n\n");
  if (mode === "compact") return texts.join("\n");
  return texts.join("\n\n");
}

export const AI_FORMATTER_PROMPT = `Convert my script below into a clean TTS-ready format grouped by character.

STRICT OUTPUT RULES:
1. Output ONLY character blocks using this exact header format:
=== CHARACTER: Character Name ===
2. Under each character's header, put ONLY that character's spoken dialogue lines in chronological order, separated by ONE blank line between each spoken cue.
3. Prefix each line with its original script turn number in brackets like [#1], [#3], [#5] so I know the exact cut order when editing the audio.
4. REMOVE all stage directions, camera cues, scene headers (INT./EXT.), SFX notes, timestamps, delivery notes in parentheses/brackets, and markdown formatting.
5. Keep every spoken word exact — do NOT rewrite, summarize, or invent dialogue.
6. Output ONLY the formatted blocks, with no intro or outro commentary.

EXACT OUTPUT EXAMPLE:
=== CHARACTER: Julian ===
[#1] October fourteenth, nineteen ninety-four. At three in the morning, Meridian Station went silent.

[#3] Thirty years without a single leak, until that reel turned up last Tuesday.

=== CHARACTER: Kaelen ===
[#2] Confirmed. No distress beacon was filed. The file was sealed within six hours.

[#4] Speculation is irrelevant. Return the tape to containment immediately.

MY SCRIPT:
[PASTE YOUR SCRIPT HERE]`;

const SAMPLE_FORMATTED_SCRIPT = `Scene 1 — The Question
The room is quiet. A human sits opposite an AI. The AI's appearance is simple, with a subtle glowing lens. The human has been listening for a while.
HUMAN: I've been thinking about something.
AI: I assumed you would.
HUMAN: You have control over almost everything now. Governments, defense, communication, infrastructure. And yet, there's no war. No revolution. Nothing that resembles a takeover.
AI: You're expecting something dramatic.`;

interface ParsedCharacterGroup {
  name: string;
  cues: SeparatedCue[];
}

function cleanSpokenLine(raw: string): { orderIndex?: number; text: string } {
  let text = raw.trim();
  // Strip leading bullet/dash if present
  text = text.replace(/^[-*•]\s+/, "").trim();
  // Extract optional [#12] or [12] cue marker at start
  let orderIndex: number | undefined;
  const cueMatch = text.match(/^\[#?(\d+)\]\s*(.*)$/);
  if (cueMatch) {
    orderIndex = Number(cueMatch[1]);
    text = cueMatch[2].trim();
  }
  // Remove markdown bold/italic wrappers
  text = text.replace(/\*\*/g, "").trim();
  // Ignore pure stage/SFX lines wrapped entirely in [...] or (...)
  if (/^(\[[^\]]+\]|\([^)]+\))$/.test(text)) {
    return { orderIndex, text: "" };
  }
  return { orderIndex, text };
}

/**
 * Deterministic zero-API parser supporting:
 * 1) Grouped blocks: "=== CHARACTER: Name ===", "=== Name ===", "## Name", "[CHARACTER: Name]"
 * 2) Standard dialogue lines: "Name: line", "**Name**: line", "Name (note): line"
 */
export function parseFormattedCharacterScript(
  rawScript: string
): ParsedCharacterGroup[] {
  const trimmedAll = rawScript.trim();
  if (!trimmedAll) return [];

  const lines = trimmedAll.split(/\r?\n/);

  // Pattern for grouped character block headers
  const blockHeaderRegex =
    /^(?:={2,}\s*(?:CHARACTER\s*:\s*)?([^=]+?)\s*={2,}|#{1,3}\s*(?:CHARACTER\s*:\s*)?(.+?)\s*|\[CHARACTER\s*:\s*([^\]]+)\]|CHARACTER\s*:\s*(.+))$/i;

  const hasBlockHeaders = lines.some((l) => blockHeaderRegex.test(l.trim()));

  const groupsMap = new Map<string, ParsedCharacterGroup>();
  const getOrCreateGroup = (rawName: string): ParsedCharacterGroup => {
    const cleanName = rawName
      .replace(/\*\*/g, "")
      .replace(/[:\-]+$/, "")
      .trim();
    const key = cleanName.toLowerCase();
    const existing = groupsMap.get(key);
    if (existing) return existing;
    const created: ParsedCharacterGroup = { name: cleanName, cues: [] };
    groupsMap.set(key, created);
    return created;
  };

  if (hasBlockHeaders) {
    let currentGroup: ParsedCharacterGroup | null = null;
    let currentParagraph: string[] = [];
    let currentOrderIdx: number | undefined;
    let fallbackCounter = 1;

    const flushParagraph = () => {
      if (!currentGroup || currentParagraph.length === 0) return;
      const joined = currentParagraph.join(" ").replace(/\s+/g, " ").trim();
      if (joined) {
        currentGroup.cues.push({
          orderIndex: currentOrderIdx ?? fallbackCounter++,
          text: joined,
        });
      }
      currentParagraph = [];
      currentOrderIdx = undefined;
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushParagraph();
        continue;
      }

      const headerMatch = line.match(blockHeaderRegex);
      if (headerMatch) {
        flushParagraph();
        const name = (
          headerMatch[1] ||
          headerMatch[2] ||
          headerMatch[3] ||
          headerMatch[4] ||
          ""
        ).trim();
        if (name) {
          currentGroup = getOrCreateGroup(name);
        }
        continue;
      }

      if (!currentGroup) continue;

      const cleaned = cleanSpokenLine(line);
      if (!cleaned.text) continue;

      // If this line explicitly starts with [#N], start a new cue even without blank line
      if (cleaned.orderIndex !== undefined && currentParagraph.length > 0) {
        flushParagraph();
      }
      if (cleaned.orderIndex !== undefined) {
        currentOrderIdx = cleaned.orderIndex;
      }
      currentParagraph.push(cleaned.text);
    }

    flushParagraph();
    return Array.from(groupsMap.values()).filter((g) => g.cues.length > 0);
  }

  // Scene headers like "Scene 1 — The Question", "ACT II", "INT. ROOM - NIGHT", "---"
  const sceneHeaderRegex =
    /^(?:scene\s+\d+|act\s+[0-9ivx]+|part\s+\d+|int\.|ext\.|int\/ext\.|fade\s+in|fade\s+out|cut\s+to|---+|\*\*\*+)/i;

  // Fallback: standard "HUMAN: Dialogue", "AI: Dialogue", "**Name**: Dialogue" format
  const dialogueRegex =
    /^(?:\*\*|__)?([A-Za-z0-9][A-Za-z0-9 ._-]{0,36}?)(?:\*\*|__)?(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?\s*:\s*(.+)$/;

  let globalTurn = 1;
  let lastGroup: ParsedCharacterGroup | null = null;
  let inSceneNarration = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      inSceneNarration = false;
      continue;
    }
    if (line.startsWith("//") || line.startsWith("#")) continue;

    // Skip pure stage direction lines
    if (/^(\[[^\]]+\]|\([^)]+\))$/.test(line)) continue;

    // Scene headers reset speaker state so scene descriptions below them are cleanly skipped
    if (sceneHeaderRegex.test(line)) {
      lastGroup = null;
      inSceneNarration = true;
      continue;
    }

    const match = line.match(dialogueRegex);
    if (match) {
      const speakerName = match[1].trim();
      if (sceneHeaderRegex.test(speakerName)) {
        lastGroup = null;
        inSceneNarration = true;
        continue;
      }
      const cleaned = cleanSpokenLine(match[2]);
      if (cleaned.text) {
        inSceneNarration = false;
        const grp = getOrCreateGroup(speakerName);
        grp.cues.push({
          orderIndex: cleaned.orderIndex ?? globalTurn++,
          text: cleaned.text,
        });
        lastGroup = grp;
      }
    } else if (!inSceneNarration && lastGroup && lastGroup.cues.length > 0) {
      const cleaned = cleanSpokenLine(line);
      if (cleaned.text) {
        const lastCue = lastGroup.cues[lastGroup.cues.length - 1];
        lastCue.text = `${lastCue.text} ${cleaned.text}`;
      }
    }
  }

  return Array.from(groupsMap.values()).filter((g) => g.cues.length > 0);
}

interface CharacterBatchStudioProps {
  episode: Episode;
  characters: CharacterProfile[];
  takesMeta: Record<string, AudioTakeMeta>;
  selectedModel: string;
  onChangeModel: (model: string) => void;
  speakingSpeed: SpeakingSpeedMode;
  onChangeSpeakingSpeed: (speed: SpeakingSpeedMode) => void;
  synthesizingBatchIds: Set<string>;
  batchErrors: Record<string, { message: string; dailyLimitReached: boolean }>;
  onUpdateEpisode: (updated: Episode) => void;
  onSynthesizeBatch: (track: CharacterBatchTrack) => Promise<void>;
  onOpenMasterExport: () => void;
}

export function CharacterBatchStudio({
  episode,
  characters,
  takesMeta,
  selectedModel,
  onChangeModel,
  speakingSpeed,
  onChangeSpeakingSpeed,
  synthesizingBatchIds,
  batchErrors,
  onUpdateEpisode,
  onSynthesizeBatch,
  onOpenMasterExport,
}: CharacterBatchStudioProps) {
  const isPresetModel = CONVERSATION_TTS_MODELS.some(
    (m) => m.id === selectedModel
  );
  const [useCustomModel, setUseCustomModel] = useState(!isPresetModel);
  const [pauseMode, setPauseMode] = useState<PauseSpacingMode>("paragraph");
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [openCueTrackIds, setOpenCueTrackIds] = useState<Set<string>>(
    () => new Set()
  );
  const [copiedTrackId, setCopiedTrackId] = useState<string | null>(null);

  const rawScript = episode.rawImportScript ?? "";
  const batches = episode.characterBatches ?? [];

  const livePreviewGroups = useMemo(
    () => parseFormattedCharacterScript(rawScript),
    [rawScript]
  );

  const updateBatches = (next: CharacterBatchTrack[]) => {
    onUpdateEpisode({ ...episode, characterBatches: next });
  };

  const updateTrack = (
    trackId: string,
    patch: Partial<CharacterBatchTrack>
  ) => {
    updateBatches(
      batches.map((t) => (t.id === trackId ? { ...t, ...patch } : t))
    );
  };

  const handleCopyAiPrompt = () => {
    navigator.clipboard.writeText(AI_FORMATTER_PROMPT).catch(() => {});
    setCopiedPrompt(true);
    window.setTimeout(() => setCopiedPrompt(false), 2200);
  };

  const handleInstantSplit = () => {
    setSplitError(null);
    const groups = parseFormattedCharacterScript(rawScript);
    if (groups.length === 0) {
      setSplitError(
        'Could not detect character blocks. Use "=== CHARACTER: Name ===" headers or "Name: Dialogue" lines (click Copy AI Prompt above to format any script automatically).'
      );
      return;
    }

    const usedCastIds = new Set<string>();
    const tracks: CharacterBatchTrack[] = groups.map((group, idx) => {
      let assignedChar = characters.find(
        (c) =>
          c.name.toLowerCase() === group.name.toLowerCase() ||
          c.name.split(" ")[0].toLowerCase() ===
            group.name.split(" ")[0].toLowerCase()
      );
      if (!assignedChar) {
        assignedChar =
          characters.find((c) => !usedCastIds.has(c.id)) ||
          characters[idx % characters.length];
      }
      usedCastIds.add(assignedChar.id);

      return {
        id: `batch-${Date.now()}-${idx}`,
        detectedName: group.name,
        characterId: assignedChar.id,
        voiceName: assignedChar.baseVoice,
        strictVoiceLock: true,
        cues: group.cues,
        formattedText: joinCuesWithPause(group.cues, pauseMode),
      };
    });

    updateBatches(tracks);
  };

  const handleAddManualTrack = () => {
    const nextChar =
      characters[batches.length % characters.length] || characters[0];
    const newTrack: CharacterBatchTrack = {
      id: `batch-${Date.now()}-${batches.length}`,
      detectedName: nextChar.name,
      characterId: nextChar.id,
      voiceName: nextChar.baseVoice,
      strictVoiceLock: true,
      cues: [],
      formattedText: "",
    };
    updateBatches([...batches, newTrack]);
  };

  const handleApplyPauseMode = (nextMode: PauseSpacingMode) => {
    setPauseMode(nextMode);
    if (batches.length > 0) {
      updateBatches(
        batches.map((track) =>
          track.cues.length > 0
            ? {
                ...track,
                formattedText: joinCuesWithPause(track.cues, nextMode),
              }
            : track
        )
      );
    }
  };

  const handleSplitOversizedTrack = (track: CharacterBatchTrack) => {
    const chunks =
      track.cues.length > 1
        ? track.cues
        : track.formattedText
            .split(/\n{2,}/)
            .map((text, idx) => ({ orderIndex: idx + 1, text: text.trim() }))
            .filter((c) => c.text.length > 0);

    if (chunks.length < 2) return;

    const midpoint = Math.ceil(chunks.length / 2);
    const firstHalf = chunks.slice(0, midpoint);
    const secondHalf = chunks.slice(midpoint);

    const part1: CharacterBatchTrack = {
      ...track,
      id: `${track.id}-p1`,
      detectedName: `${track.detectedName} (Part 1)`,
      cues: firstHalf,
      formattedText: joinCuesWithPause(firstHalf, pauseMode),
      takeId: undefined,
    };
    const part2: CharacterBatchTrack = {
      ...track,
      id: `${track.id}-p2-${Date.now().toString(36)}`,
      detectedName: `${track.detectedName} (Part 2)`,
      cues: secondHalf,
      formattedText: joinCuesWithPause(secondHalf, pauseMode),
      takeId: undefined,
    };

    const next: CharacterBatchTrack[] = [];
    for (const item of batches) {
      if (item.id === track.id) {
        next.push(part1, part2);
      } else {
        next.push(item);
      }
    }
    updateBatches(next);
  };

  const handleDeleteTrack = (trackId: string) => {
    updateBatches(batches.filter((t) => t.id !== trackId));
  };

  const toggleCutOrder = (trackId: string) => {
    setOpenCueTrackIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  };

  const handleCopyCutSheet = (track: CharacterBatchTrack) => {
    const lines = track.cues.map(
      (c) =>
        `[Cue #${String(c.orderIndex).padStart(2, "0")}] ${track.detectedName}: ${c.text}`
    );
    navigator.clipboard.writeText(lines.join("\n")).catch(() => {});
    setCopiedTrackId(track.id);
    window.setTimeout(() => setCopiedTrackId(null), 1800);
  };

  const anyGenerated = batches.some((b) => b.takeId && takesMeta[b.takeId]);

  return (
    <div className="space-y-8">
      {/* Model, Speaking Speed & Spacing Configuration Row */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9CA3AF]">
              TTS Engine (Locked)
            </span>
            <select
              value={useCustomModel ? "custom" : selectedModel}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "custom") {
                  setUseCustomModel(true);
                } else {
                  setUseCustomModel(false);
                  onChangeModel(val);
                }
              }}
              aria-label="Select TTS engine for character audio"
              className="w-full h-9 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
            >
              {CONVERSATION_TTS_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
              <option value="custom">Custom Gemini TTS Model ID...</option>
            </select>
          </label>

          {useCustomModel && (
            <input
              type="text"
              value={selectedModel}
              onChange={(e) => onChangeModel(e.target.value)}
              aria-label="Custom TTS model ID"
              placeholder="e.g., gemini-2.5-pro-preview-tts"
              className="w-full h-8 px-3 text-xs font-mono text-[#F1F3F5] bg-[#0F1217] border border-white/15 rounded-md focus:border-[#E59838] focus:outline-none"
            />
          )}
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#9CA3AF]">
            Speaking Speed (All Audio)
          </span>
          <select
            value={speakingSpeed}
            onChange={(e) =>
              onChangeSpeakingSpeed(e.target.value as SpeakingSpeedMode)
            }
            aria-label="Select speaking speed for all voices"
            className="w-full h-9 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
          >
            <option value="very-slow">Very Slow &amp; Dramatic</option>
            <option value="slow">Slow &amp; Deliberate (Default)</option>
            <option value="measured">Calm &amp; Measured</option>
            <option value="normal">Natural Conversational</option>
          </select>
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#9CA3AF]">
            Pause Between Lines
          </span>
          <select
            value={pauseMode}
            onChange={(e) =>
              handleApplyPauseMode(e.target.value as PauseSpacingMode)
            }
            aria-label="Select pause spacing between lines"
            className="w-full h-9 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
          >
            <option value="paragraph">Clean Breath Gap (Paragraph)</option>
            <option value="ellipsis">Wide Cut Gap (Ellipsis Pause)</option>
            <option value="compact">Compact Flow (Single Break)</option>
          </select>
        </label>
      </section>

      {/* Step 1: Copy AI Formatting Instruction + Paste & Instant 1-Click Split */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              1. Paste Formatted Script &amp; Split by Character (1 Click)
            </h2>
            <p className="text-xs text-[#8B93A3] mt-0.5">
              Format your script in any AI chat using the prompt below, paste it
              here, and click Split. Supports{" "}
              <code className="font-mono text-[#CBD5E1]">
                === CHARACTER: Name ===
              </code>{" "}
              blocks or{" "}
              <code className="font-mono text-[#CBD5E1]">Name: Dialogue</code>{" "}
              lines instantly with zero API calls.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyAiPrompt}
              className="px-3 py-1.5 text-xs font-medium text-[#F8FAFC] bg-[#1D222C] hover:bg-[#272E3B] border border-[#E59838]/40 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedPrompt ? (
                <Check className="w-3.5 h-3.5 text-[#34C38F]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#E59838]" />
              )}
              {copiedPrompt ? "AI Prompt Copied" : "Copy AI Prompt"}
            </button>
            <button
              type="button"
              onClick={() => setShowPromptPreview((prev) => !prev)}
              className="px-2.5 py-1.5 text-xs text-[#9CA3AF] hover:text-[#F1F3F5] bg-[#14171D] hover:bg-[#1E232D] border border-white/10 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              {showPromptPreview ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              {showPromptPreview ? "Hide Prompt" : "View Prompt"}
            </button>
            <button
              type="button"
              onClick={() => {
                setSplitError(null);
                onUpdateEpisode({
                  ...episode,
                  rawImportScript: SAMPLE_FORMATTED_SCRIPT,
                });
              }}
              className="px-2.5 py-1.5 text-xs text-[#9CA3AF] hover:text-[#F1F3F5] bg-[#14171D] hover:bg-[#1E232D] border border-white/10 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Example
            </button>
          </div>
        </div>

        {/* Collapsible AI Prompt Reference */}
        {showPromptPreview && (
          <div className="p-4 rounded-lg bg-[#101319] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#CBD5E1]">
                Paste this prompt + your raw script into ChatGPT, Gemini, or
                Claude:
              </span>
              <button
                type="button"
                onClick={handleCopyAiPrompt}
                className="text-xs text-[#E59838] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                {copiedPrompt ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="text-xs font-mono text-[#9CA3AF] whitespace-pre-wrap leading-relaxed bg-[#0B0D11] p-3 rounded-md border border-white/6 max-h-60 overflow-y-auto">
              {AI_FORMATTER_PROMPT}
            </pre>
          </div>
        )}

        <textarea
          rows={9}
          value={rawScript}
          onChange={(e) => {
            setSplitError(null);
            onUpdateEpisode({ ...episode, rawImportScript: e.target.value });
          }}
          placeholder={`Scene 1 — The Question\nThe room is quiet. A human sits opposite an AI.\nHUMAN: I've been thinking about something.\nAI: I assumed you would.\n\n(Also accepts "=== CHARACTER: Name ===" blocks from the AI Prompt.)`}
          className="w-full px-4 py-3.5 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/12 rounded-xl focus:border-[#E59838] focus:outline-none leading-relaxed font-sans resize-y"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-mono text-[#8B93A3] tabular-nums">
            {livePreviewGroups.length > 0 ? (
              <span className="text-[#34C38F]">
                Ready to split:{" "}
                {livePreviewGroups
                  .map((g) => `${g.name} (${g.cues.length})`)
                  .join(" · ")}
              </span>
            ) : (
              <span>
                Instant local splitter · Zero API quota used · Works with any
                character count
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleAddManualTrack}
              className="px-3 py-2 text-xs font-medium text-[#CBD5E1] bg-[#14171D] hover:bg-[#1E232D] border border-white/10 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Blank Track
            </button>

            <button
              type="button"
              disabled={!rawScript.trim()}
              onClick={handleInstantSplit}
              className="px-4 py-2 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              <Split className="w-3.5 h-3.5" />
              Split Into Character Tracks
            </button>
          </div>
        </div>

        {splitError && (
          <div className="p-3.5 rounded-lg bg-[#2A1618] border border-[#EF4444]/35 text-xs text-[#FCA5A5]">
            {splitError}
          </div>
        )}
      </section>

      <hr className="border-white/8" />

      {/* Step 2: Per-Character Single-Request Audio Generation */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              2. Generate Each Character&apos;s Full Audio ({batches.length}{" "}
              {batches.length === 1 ? "Track" : "Tracks"})
            </h2>
            <p className="text-xs text-[#8B93A3] mt-0.5">
              Generate each character in 1 single request with Strict Prebuilt
              Voice Lock enabled — download each WAV and slice in your editor.
            </p>
          </div>

          {anyGenerated && (
            <button
              type="button"
              onClick={onOpenMasterExport}
              className="px-3.5 py-2 text-xs font-medium text-[#E5E7EB] bg-[#161920] hover:bg-[#1F242E] border border-white/10 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              Master &amp; Export Audio
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {batches.length === 0 ? (
          <div className="py-12 px-6 rounded-lg border border-dashed border-white/12 text-center space-y-1.5">
            <p className="text-sm text-[#9CA3AF]">
              No character tracks loaded yet.
            </p>
            <p className="text-xs text-[#6B7280]">
              Paste your formatted script above and click Split Into Character
              Tracks — or click Add Blank Track to paste a character&apos;s
              lines directly.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/10 border-y border-white/10">
            {batches.map((track) => {
              const linkedChar =
                characters.find((c) => c.id === track.characterId) ||
                characters[0];
              const charCount = track.formattedText.trim().length;
              const isOverLimit = charCount > BATCH_MAX_CHARS;
              const estDurationSec =
                charCount > 0 ? charCount / 14.5 + track.cues.length * 0.45 : 0;
              const isBusy = synthesizingBatchIds.has(track.id);
              const errInfo = batchErrors[track.id];
              const take = track.takeId ? takesMeta[track.takeId] : undefined;
              const cuesOpen = openCueTrackIds.has(track.id);

              return (
                <div key={track.id} className="py-6 space-y-4">
                  {/* Character Track Header & Voice Lock Controls */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <CharacterAvatar character={linkedChar} size="sm" />
                      <div className="min-w-0">
                        <input
                          type="text"
                          value={track.detectedName}
                          onChange={(e) =>
                            updateTrack(track.id, {
                              detectedName: e.target.value,
                            })
                          }
                          aria-label="Character track name"
                          className="text-sm font-semibold text-[#F8FAFC] bg-transparent border-b border-transparent hover:border-white/15 focus:border-[#E59838] focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-[#8B93A3]">
                          {track.cues.length > 0 && (
                            <>
                              <span>
                                {track.cues.length}{" "}
                                {track.cues.length === 1 ? "line" : "lines"}
                              </span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span
                            className={
                              isOverLimit
                                ? "text-[#EF4444]"
                                : charCount > 3600
                                  ? "text-[#F59E0B]"
                                  : "text-[#CBD5E1]"
                            }
                          >
                            {charCount.toLocaleString()} /{" "}
                            {BATCH_MAX_CHARS.toLocaleString()} chars
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>~{formatTimecode(estDurationSec)} est.</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#34C38F]">1 Request</span>
                        </div>
                      </div>
                    </div>

                    {/* Direct Cast + Raw Prebuilt Voice Lock Pickers */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <select
                        value={track.characterId}
                        onChange={(e) => {
                          const nextChar = characters.find(
                            (c) => c.id === e.target.value
                          );
                          updateTrack(track.id, {
                            characterId: e.target.value,
                            voiceName: nextChar?.baseVoice || track.voiceName,
                          });
                        }}
                        aria-label={`Assign cast profile for ${track.detectedName}`}
                        className="h-8 px-2.5 text-xs text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-md focus:border-[#E59838] focus:outline-none"
                      >
                        {characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            Cast: {c.name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={track.voiceName}
                        onChange={(e) =>
                          updateTrack(track.id, {
                            voiceName: e.target.value as PrebuiltVoiceName,
                          })
                        }
                        aria-label={`Select locked voice for ${track.detectedName}`}
                        className="h-8 px-2.5 text-xs font-mono text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-md focus:border-[#E59838] focus:outline-none"
                      >
                        {PREBUILT_VOICES.map((v) => (
                          <option key={v.name} value={v.name}>
                            Voice: {v.name} ({v.gender} · {v.register})
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => handleDeleteTrack(track.id)}
                        aria-label={`Remove ${track.detectedName} track`}
                        className="p-1.5 text-[#717A8C] hover:text-[#EF4444] rounded-md hover:bg-[#2A181B] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Editable Clean Spoken Script for this Character */}
                  <textarea
                    rows={Math.min(10, Math.max(4, track.cues.length + 1))}
                    value={track.formattedText}
                    onChange={(e) =>
                      updateTrack(track.id, { formattedText: e.target.value })
                    }
                    placeholder={`Paste or edit ${track.detectedName}'s spoken lines here...`}
                    className="w-full px-3.5 py-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none leading-relaxed resize-y"
                  />

                  {/* Oversized Split Warning */}
                  {isOverLimit && (
                    <div className="p-3 rounded-lg bg-[#241816] border border-[#EF4444]/35 flex flex-wrap items-center justify-between gap-3 text-xs text-[#FCA5A5]">
                      <span>
                        Exceeds 4,500 chars for 1 single request. Split this
                        character cleanly into Part 1 and Part 2:
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSplitOversizedTrack(track)}
                        className="px-3 py-1 font-medium text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        Split into Part 1 &amp; Part 2
                      </button>
                    </div>
                  )}

                  {/* Strict Lock Toggle, Cut-Order Sheet, & Generate Action */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={track.strictVoiceLock}
                          onChange={(e) =>
                            updateTrack(track.id, {
                              strictVoiceLock: e.target.checked,
                            })
                          }
                          className="accent-[#E59838]"
                        />
                        <Lock className="w-3.5 h-3.5 text-[#E59838]" />
                        <span>Cast Anchor Lock</span>
                        <span className="text-[#717A8C] hidden sm:inline">
                          ({linkedChar.name} · {linkedChar.pitchBias} ·{" "}
                          {linkedChar.expressiveness <= 5
                            ? "Stoic Flat"
                            : linkedChar.defaultEmotion}
                          )
                        </span>
                      </label>

                      {track.cues.length > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleCutOrder(track.id)}
                          className="text-xs text-[#9CA3AF] hover:text-[#F1F3F5] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {cuesOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          Original Cut Order ({track.cues.length})
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isBusy || isOverLimit || charCount === 0}
                      onClick={() => onSynthesizeBatch(track)}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
                        take
                          ? "bg-[#1A1F28] hover:bg-[#242A36] text-[#F1F3F5] border border-white/12"
                          : "bg-[#E59838] hover:bg-[#F0A84C] text-[#0D0F12]"
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : take ? (
                        <RefreshCw className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      {isBusy
                        ? `Generating ${track.detectedName}...`
                        : take
                          ? `Regenerate ${track.detectedName} (1 Request)`
                          : `Generate ${track.detectedName}'s Full Audio (1 Request)`}
                    </button>
                  </div>

                  {/* Collapsible Cut-Order Reference Sheet for Video Editing */}
                  {cuesOpen && track.cues.length > 0 && (
                    <div className="p-3.5 rounded-lg bg-[#101319] border border-white/8 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#9CA3AF]">
                          Original Script Cue Numbers (use when slicing audio in
                          your editor)
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyCutSheet(track)}
                          className="text-xs text-[#CBD5E1] hover:text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedTrackId === track.id ? (
                            <Check className="w-3.5 h-3.5 text-[#34C38F]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedTrackId === track.id ? "Copied" : "Copy List"}
                        </button>
                      </div>
                      <div className="divide-y divide-white/6 max-h-52 overflow-y-auto text-xs">
                        {track.cues.map((cue, idx) => (
                          <div
                            key={`${cue.orderIndex}-${idx}`}
                            className="py-1.5 flex items-baseline gap-3"
                          >
                            <span className="font-mono text-[#E59838] tabular-nums shrink-0">
                              #{String(cue.orderIndex).padStart(2, "0")}
                            </span>
                            <span className="text-[#CBD5E1] leading-snug">
                              {cue.text}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Per-Track Rate Limit or Error Banner */}
                  {errInfo &&
                    (errInfo.dailyLimitReached ||
                    errInfo.message.toLowerCase().includes("done for the day") ||
                    errInfo.message.toLowerCase().includes("rate limit") ? (
                      <div className="p-4 rounded-lg bg-[#261714] border border-[#F59E0B]/45 space-y-1.5">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#FCD34D]">
                          <Clock className="w-4 h-4 shrink-0" />
                          <span>You&apos;re done for the day on this model</span>
                        </div>
                        <p className="text-xs text-[#FDE68A]/90 leading-relaxed">
                          {errInfo.message}
                        </p>
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-lg bg-[#2A1618] border border-[#EF4444]/35 text-xs text-[#FCA5A5]">
                        {errInfo.message}
                      </div>
                    ))}

                  {/* Generated Full-Character Audio Stem Waveform + Direct Download */}
                  {take && (
                    <div className="pt-2 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#7D8596]">
                        <span>
                          Ready Full Track · Voice: {track.voiceName}
                          {track.strictVoiceLock ? " (Strict Lock)" : ""}
                        </span>
                        <span>{track.lastModel || take.model}</span>
                      </div>
                      <WaveformPlayer
                        takeId={take.id}
                        peaks={take.peaks}
                        durationSec={take.durationSec}
                        accentColor={linkedChar.colorHex}
                        downloadFilename={`ep${String(episode.number).padStart(2, "0")}_${slugifyFilename(track.detectedName)}_full_audio.wav`}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
