import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileDown,
  Loader2,
  Play,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type {
  AudioTakeMeta,
  CharacterProfile,
  DualSceneRecord,
  Episode,
} from "../types/studio";
import { VOCAL_CUES, type SpeakingSpeedMode } from "../lib/voiceDesign";
import {
  FULL_SCRIPT_MAX_CHARS,
  buildExampleFullScript,
  parseFullConversationScript,
  type ParsedScriptTurn,
} from "../lib/scriptParser";
import { formatTimecode, slugifyFilename } from "../lib/audioEngine";
import { CharacterAvatar } from "./CharacterAvatar";
import { WaveformPlayer } from "./WaveformPlayer";

export const CONVERSATION_TTS_MODELS = [
  {
    id: "gemini-3.8-flash-tts",
    label: "Gemini 3.8 Flash TTS — Voice Design",
  },
  {
    id: "gemini-3.8-flash-lite-tts",
    label: "Gemini 3.8 Flash Lite TTS — Fast",
  },
  {
    id: "gemini-2.5-pro-preview-tts",
    label: "Gemini 2.5 Pro Preview TTS — High Consistency",
  },
  {
    id: "gemini-2.5-flash-preview-tts",
    label: "Gemini 2.5 Flash Preview TTS — Standard",
  },
] as const;

interface FullScriptConversationProps {
  episode: Episode;
  characters: CharacterProfile[];
  takesMeta: Record<string, AudioTakeMeta>;
  selectedModel: string;
  onChangeModel: (model: string) => void;
  speakingSpeed: SpeakingSpeedMode;
  onChangeSpeakingSpeed: (speed: SpeakingSpeedMode) => void;
  isSynthesizing: boolean;
  error: string | null;
  dailyLimitReached: boolean;
  onUpdateEpisode: (updated: Episode) => void;
  onSynthesizeFullScript: (payload: {
    title: string;
    speakerA: CharacterProfile;
    speakerB: CharacterProfile | null;
    turns: ParsedScriptTurn[];
    scriptText: string;
    totalChars: number;
  }) => Promise<void>;
  onDeleteScene: (sceneId: string) => void;
  onOpenMasterExport: () => void;
}

export function FullScriptConversation({
  episode,
  characters,
  takesMeta,
  selectedModel,
  onChangeModel,
  speakingSpeed,
  onChangeSpeakingSpeed,
  isSynthesizing,
  error,
  dailyLimitReached,
  onUpdateEpisode,
  onSynthesizeFullScript,
  onDeleteScene,
  onOpenMasterExport,
}: FullScriptConversationProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isPresetModel = CONVERSATION_TTS_MODELS.some(
    (m) => m.id === selectedModel
  );
  const [useCustomModel, setUseCustomModel] = useState(!isPresetModel);

  const speakerA =
    characters.find((c) => c.id === episode.fullScriptSpeakerAId) ||
    characters[0];
  const fallbackB =
    characters.find((c) => c.id !== speakerA.id) || characters[0];
  const speakerB =
    characters.length > 1
      ? characters.find(
          (c) =>
            c.id === episode.fullScriptSpeakerBId && c.id !== speakerA.id
        ) || fallbackB
      : null;

  const sceneTitle =
    episode.fullScriptTitle ??
    `Scene ${String(episode.dualScenes.length + 1).padStart(2, "0")}`;

  const scriptText =
    episode.fullScriptText !== undefined
      ? episode.fullScriptText
      : buildExampleFullScript(speakerA, speakerB || undefined);

  const parsed = useMemo(
    () =>
      parseFullConversationScript(
        scriptText,
        speakerA,
        speakerB,
        speakingSpeed
      ),
    [scriptText, speakerA, speakerB, speakingSpeed]
  );

  const updateScriptFields = (patch: Partial<Episode>) => {
    onUpdateEpisode({ ...episode, ...patch });
  };

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      updateScriptFields({
        fullScriptText: scriptText ? `${scriptText}\n${snippet}` : snippet,
      });
      return;
    }
    const start = el.selectionStart ?? scriptText.length;
    const end = el.selectionEnd ?? scriptText.length;
    const next =
      scriptText.slice(0, start) + snippet + scriptText.slice(end);
    updateScriptFields({ fullScriptText: next });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const insertSpeakerTurn = (char: CharacterProfile, withDirection = false) => {
    const prefix = scriptText.length > 0 && !scriptText.endsWith("\n") ? "\n" : "";
    const first = char.name.split(" ")[0];
    const template = withDirection ? `${prefix}${first} [direction]: ` : `${prefix}${first}: `;
    insertAtCursor(template);
  };

  const handleImportFromLines = () => {
    const eligible = episode.lines.filter(
      (l) =>
        (l.characterId === speakerA.id ||
          (speakerB && l.characterId === speakerB.id)) &&
        l.text.trim().length > 0
    );
    if (eligible.length === 0) return;
    const formatted = eligible
      .map((line) => {
        const c = characters.find((ch) => ch.id === line.characterId) || speakerA;
        const first = c.name.split(" ")[0];
        const dirParts = [
          line.emotion,
          line.pace !== "Normal" ? `${line.pace.toLowerCase()} pace` : "",
          line.deliveryNote.trim(),
        ].filter(Boolean);
        return `${first} [${dirParts.join(", ")}]: ${line.text.trim()}`;
      })
      .join("\n");
    updateScriptFields({ fullScriptText: formatted });
  };

  const handleLoadExample = () => {
    updateScriptFields({
      fullScriptText: buildExampleFullScript(speakerA, speakerB || undefined),
    });
  };

  const hasBlockingErrors =
    parsed.turns.length === 0 ||
    parsed.issues.length > 0 ||
    parsed.totalChars > FULL_SCRIPT_MAX_CHARS;

  const handleGenerate = async () => {
    if (hasBlockingErrors || isSynthesizing) return;
    const activeSpeakerB =
      parsed.usedSlots.includes("B") && speakerB ? speakerB : null;
    const activeSpeakerA = parsed.usedSlots.includes("A")
      ? speakerA
      : speakerB || speakerA;

    await onSynthesizeFullScript({
      title: sceneTitle.trim() || `Scene ${episode.dualScenes.length + 1}`,
      speakerA: activeSpeakerA,
      speakerB: activeSpeakerA.id === activeSpeakerB?.id ? null : activeSpeakerB,
      turns: parsed.turns,
      scriptText,
      totalChars: parsed.totalChars,
    });
  };

  const charRatio = parsed.totalChars / FULL_SCRIPT_MAX_CHARS;
  const charColor =
    parsed.totalChars > FULL_SCRIPT_MAX_CHARS
      ? "text-[#EF4444]"
      : charRatio > 0.85
        ? "text-[#F59E0B]"
        : "text-[#E59838]";

  const firstA = speakerA.name.split(" ")[0];
  const firstB = speakerB ? speakerB.name.split(" ")[0] : null;

  return (
    <div className="space-y-8">
      {/* Speaker Lock & Scene Title Row */}
      <section className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Speaker 1 Slot */}
          <div className="p-4 rounded-lg bg-[#13161C] border border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#8B93A3]">
                Speaker 1 (Cast Lock)
              </span>
              <span className="font-mono text-[11px] text-[#7D8596] tabular-nums">
                {parsed.turnCountA} {parsed.turnCountA === 1 ? "turn" : "turns"}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <CharacterAvatar character={speakerA} size="sm" />
              <select
                value={speakerA.id}
                onChange={(e) => {
                  const nextA = e.target.value;
                  const patch: Partial<Episode> = {
                    fullScriptSpeakerAId: nextA,
                  };
                  if (speakerB && nextA === speakerB.id) {
                    const other = characters.find((c) => c.id !== nextA);
                    if (other) patch.fullScriptSpeakerBId = other.id;
                  }
                  updateScriptFields(patch);
                }}
                aria-label="Select Speaker 1"
                className="flex-1 h-9 px-2.5 text-sm font-medium text-[#F1F3F5] bg-[#0F1217] border border-white/10 rounded-md focus:border-[#E59838] focus:outline-none"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.role}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-xs text-[#8B93A3] truncate">
              {speakerA.baseVoice} · {speakerA.pitchBias} ·{" "}
              {speakerA.expressiveness <= 5
                ? "Zero Emotion (Flat)"
                : speakerA.defaultEmotion}
            </div>
          </div>

          {/* Speaker 2 Slot */}
          <div className="p-4 rounded-lg bg-[#13161C] border border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#8B93A3]">
                Speaker 2 (Cast Lock)
              </span>
              <span className="font-mono text-[11px] text-[#7D8596] tabular-nums">
                {parsed.turnCountB} {parsed.turnCountB === 1 ? "turn" : "turns"}
              </span>
            </div>
            {speakerB ? (
              <>
                <div className="flex items-center gap-3">
                  <CharacterAvatar character={speakerB} size="sm" />
                  <select
                    value={speakerB.id}
                    onChange={(e) =>
                      updateScriptFields({
                        fullScriptSpeakerBId: e.target.value,
                      })
                    }
                    aria-label="Select Speaker 2"
                    className="flex-1 h-9 px-2.5 text-sm font-medium text-[#F1F3F5] bg-[#0F1217] border border-white/10 rounded-md focus:border-[#E59838] focus:outline-none"
                  >
                    {characters
                      .filter((c) => c.id !== speakerA.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} — {c.role}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="text-xs text-[#8B93A3] truncate">
                  {speakerB.baseVoice} · {speakerB.pitchBias} ·{" "}
                  {speakerB.expressiveness <= 5
                    ? "Zero Emotion (Flat)"
                    : speakerB.defaultEmotion}
                </div>
              </>
            ) : (
              <p className="text-xs text-[#717A8C] py-2">
                Add a second character in Cast Voices to enable 2-speaker
                dialogue. Single-speaker monologues still work in 1 request.
              </p>
            )}
          </div>
        </div>

        {/* Scene Label + TTS Model + Speaking Speed */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9CA3AF]">
              Scene / Take Title
            </span>
            <input
              type="text"
              value={sceneTitle}
              onChange={(e) =>
                updateScriptFields({ fullScriptTitle: e.target.value })
              }
              placeholder="e.g., Scene 01 — The Question"
              className="w-full h-9 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
            />
          </label>

          <div className="space-y-1.5">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Conversation TTS Model (Locked)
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
                aria-label="Select conversation TTS model"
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
              aria-label="Select speaking speed"
              className="w-full h-9 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
            >
              <option value="very-slow">Very Slow &amp; Dramatic</option>
              <option value="slow">Slow &amp; Deliberate (Default)</option>
              <option value="measured">Calm &amp; Measured</option>
              <option value="normal">Natural Conversational</option>
            </select>
          </label>
        </div>

        {/* Live 1-Request Budget Meter */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-3">
            <span className={charColor}>
              {parsed.totalChars.toLocaleString()} /{" "}
              {FULL_SCRIPT_MAX_CHARS.toLocaleString()} chars
            </span>
            <span className="text-[#4B5563]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#CBD5E1]">
              {parsed.turns.length}{" "}
              {parsed.turns.length === 1 ? "turn" : "turns"}
            </span>
            <span className="text-[#4B5563]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#9CA3AF]">
              ~{formatTimecode(parsed.estimatedDurationSec)} est.
            </span>
            <span className="text-[#4B5563]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#34C38F]">1 API Request</span>
          </div>

          {parsed.totalChars > 2500 && parsed.totalChars <= FULL_SCRIPT_MAX_CHARS && (
            <span className="font-sans text-xs text-[#F59E0B]">
              Tip: 1,500–2,500 chars (~2 min) gives the tightest 2-speaker voice lock on Flash models.
            </span>
          )}
        </div>
      </section>

      {/* Full Screenplay Editor */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-[#8B93A3]">
            Format:{" "}
            <code className="font-mono text-[#E5E7EB]">
              {firstA} [how to say it]: Dialogue line
            </code>{" "}
            — brackets are optional (inherits each character&apos;s locked Voice
            Bible automatically).
          </div>
          <div className="flex items-center gap-2">
            {episode.lines.length > 0 && (
              <button
                type="button"
                onClick={handleImportFromLines}
                className="px-2.5 py-1 text-xs text-[#CBD5E1] bg-[#14171D] hover:bg-[#1E232D] border border-white/10 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                Import From Line-by-Line
              </button>
            )}
            <button
              type="button"
              onClick={handleLoadExample}
              className="px-2.5 py-1 text-xs text-[#9CA3AF] hover:text-[#F1F3F5] bg-[#14171D] hover:bg-[#1E232D] border border-white/10 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Example Script
            </button>
          </div>
        </div>

        <textarea
          ref={textareaRef}
          rows={13}
          value={scriptText}
          onChange={(e) =>
            updateScriptFields({ fullScriptText: e.target.value })
          }
          placeholder={`${firstA} [calm, smooth]: Write or paste your full 3–4 minute conversation script here...\n${firstB || firstA} [stoic, zero emotion]: Every turn is synthesized together in one consistent request.`}
          className="w-full px-4 py-3.5 text-[15px] text-[#F1F3F5] bg-[#14171D] border border-white/12 rounded-xl focus:border-[#E59838] focus:outline-none leading-relaxed font-sans resize-y"
        />

        {/* Quick Insert Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => insertSpeakerTurn(speakerA, false)}
              className="px-2.5 py-1 text-xs font-medium text-[#F1F3F5] bg-[#181C24] hover:bg-[#222834] border border-white/10 rounded-md transition-colors cursor-pointer"
            >
              + {firstA}:
            </button>
            <button
              type="button"
              onClick={() => insertSpeakerTurn(speakerA, true)}
              className="px-2.5 py-1 text-xs font-mono text-[#CBD5E1] bg-[#14171D] hover:bg-[#1E232D] border border-white/8 rounded-md transition-colors cursor-pointer"
            >
              + {firstA} [note]:
            </button>
            {speakerB && firstB && (
              <>
                <button
                  type="button"
                  onClick={() => insertSpeakerTurn(speakerB, false)}
                  className="px-2.5 py-1 text-xs font-medium text-[#F1F3F5] bg-[#181C24] hover:bg-[#222834] border border-white/10 rounded-md transition-colors cursor-pointer"
                >
                  + {firstB}:
                </button>
                <button
                  type="button"
                  onClick={() => insertSpeakerTurn(speakerB, true)}
                  className="px-2.5 py-1 text-xs font-mono text-[#CBD5E1] bg-[#14171D] hover:bg-[#1E232D] border border-white/8 rounded-md transition-colors cursor-pointer"
                >
                  + {firstB} [note]:
                </button>
              </>
            )}
            <span className="text-white/15 px-1" aria-hidden="true">
              |
            </span>
            {VOCAL_CUES.map((cue) => (
              <button
                key={cue.token}
                type="button"
                onClick={() => insertAtCursor(` ${cue.token} `)}
                title={cue.hint}
                className="px-2 py-1 text-[11px] font-mono text-[#9CA3AF] hover:text-[#F1F3F5] bg-[#14171D] hover:bg-[#1E232D] border border-white/8 rounded transition-colors cursor-pointer"
              >
                {cue.token}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={hasBlockingErrors || isSynthesizing}
            onClick={handleGenerate}
            className="px-5 py-2.5 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
          >
            {isSynthesizing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            {isSynthesizing
              ? "Generating Full Conversation..."
              : "Generate Full Conversation (1 Request)"}
          </button>
        </div>

        {/* Live Pre-Flight Parser Validation */}
        {parsed.issues.length > 0 ? (
          <div className="p-4 rounded-lg bg-[#241816] border border-[#EF4444]/35 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-[#FCA5A5]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                Fix {parsed.issues.length} script{" "}
                {parsed.issues.length === 1 ? "issue" : "issues"} before
                generating (saves API requests):
              </span>
            </div>
            <ul className="pl-6 space-y-1 text-xs text-[#FECACA]/85 list-disc">
              {parsed.issues.slice(0, 5).map((issue, idx) => (
                <li key={idx}>{issue.message}</li>
              ))}
            </ul>
          </div>
        ) : parsed.turns.length > 0 ? (
          <div className="px-4 py-3 rounded-lg bg-[#12161D] border border-white/8 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#CBD5E1]">
              <CheckCircle2 className="w-4 h-4 text-[#34C38F] shrink-0" />
              <span>
                Script verified: {parsed.turns.length} turns ready (
                {parsed.usedSlots.length === 2 && speakerB
                  ? `${firstA}: ${parsed.turnCountA} · ${firstB}: ${parsed.turnCountB}`
                  : `${parsed.usedSlots[0] === "A" ? firstA : firstB}: ${parsed.turns.length} solo turns`}
                )
              </span>
            </div>
            <span className="font-mono text-[11px] text-[#8B93A3]">
              Locked Model: {selectedModel.trim() || "gemini-3.8-flash-tts"}
            </span>
          </div>
        ) : null}

        {error &&
          (dailyLimitReached ||
          error.toLowerCase().includes("done for the day") ||
          error.toLowerCase().includes("rate limit") ? (
            <div className="p-4 rounded-lg bg-[#261714] border border-[#F59E0B]/45 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#FCD34D]">
                <Clock className="w-4 h-4 shrink-0" />
                <span>You&apos;re done for the day on this model</span>
              </div>
              <p className="text-xs text-[#FDE68A]/90 leading-relaxed">
                {error}
              </p>
            </div>
          ) : (
            <div className="p-3.5 rounded-lg bg-[#2A1618] border border-[#EF4444]/35 text-xs text-[#FCA5A5]">
              {error}
            </div>
          ))}
      </section>

      <hr className="border-white/8" />

      {/* Recorded Full-Conversation Takes */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              Recorded Conversation Takes ({episode.dualScenes.length})
            </h2>
            <p className="text-xs text-[#8B93A3] mt-0.5">
              Each take is generated in 1 consistent API request and ready for
              48 kHz / 24-bit mastering in Master &amp; Export.
            </p>
          </div>

          {episode.dualScenes.length > 0 && (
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

        {episode.dualScenes.length === 0 ? (
          <div className="py-10 px-6 rounded-lg border border-dashed border-white/12 text-center space-y-1.5">
            <p className="text-sm text-[#9CA3AF]">
              No full-conversation takes recorded for this episode yet.
            </p>
            <p className="text-xs text-[#6B7280]">
              Paste or edit your 2-person script above and click Generate Full
              Conversation to produce up to 4,500 characters in a single
              request.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/8 border-y border-white/8">
            {episode.dualScenes.map((scene: DualSceneRecord) => {
              const take = scene.takeId ? takesMeta[scene.takeId] : undefined;
              const charA = characters.find((c) => c.id === scene.speakerAId);
              const charB =
                scene.speakerBId && scene.speakerBId !== scene.speakerAId
                  ? characters.find((c) => c.id === scene.speakerBId)
                  : null;
              return (
                <div key={scene.id} className="py-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-sm font-semibold text-[#F8FAFC] truncate">
                        {scene.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#8B93A3]">
                        <span>
                          {charB
                            ? `${charA?.name || "Speaker 1"} & ${charB.name}`
                            : charA?.name || "Speaker 1"}
                        </span>
                        {scene.turnCount && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {scene.turnCount} turns
                            </span>
                          </>
                        )}
                        {scene.charCount && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {scene.charCount.toLocaleString()} chars
                            </span>
                          </>
                        )}
                        {take && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[#7D8596]">
                              {take.model}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {scene.scriptText && (
                        <button
                          type="button"
                          onClick={() =>
                            updateScriptFields({
                              fullScriptTitle: scene.title,
                              fullScriptText: scene.scriptText,
                              fullScriptSpeakerAId: scene.speakerAId,
                              fullScriptSpeakerBId: scene.speakerBId,
                            })
                          }
                          className="px-2.5 py-1 text-xs text-[#CBD5E1] bg-[#14171D] hover:bg-[#1E232D] border border-white/10 rounded-md transition-colors cursor-pointer"
                        >
                          Load Script
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteScene(scene.id)}
                        aria-label={`Delete ${scene.title}`}
                        className="p-1.5 text-[#717A8C] hover:text-[#EF4444] rounded-md hover:bg-[#2A181B] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {take && (
                    <WaveformPlayer
                      takeId={take.id}
                      peaks={take.peaks}
                      durationSec={take.durationSec}
                      accentColor={charA?.colorHex || "#E59838"}
                      downloadFilename={`ep${String(episode.number).padStart(2, "0")}_${slugifyFilename(scene.title)}.wav`}
                    />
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
