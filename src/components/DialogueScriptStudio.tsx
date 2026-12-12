import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Users,
} from "lucide-react";
import type {
  AudioTakeMeta,
  CharacterBatchTrack,
  CharacterProfile,
  DualSceneRecord,
  EmotionPreset,
  Episode,
  ScriptLine,
} from "../types/studio";
import {
  EMOTION_PRESETS,
  VOCAL_CUES,
  describeIntensity,
  type SpeakingSpeedMode,
} from "../lib/voiceDesign";
import { slugifyFilename } from "../lib/audioEngine";
import { CharacterAvatar } from "./CharacterAvatar";
import { WaveformPlayer } from "./WaveformPlayer";
import { FullScriptConversation } from "./FullScriptConversation";
import { CharacterBatchStudio } from "./CharacterBatchStudio";
import type { ParsedScriptTurn } from "../lib/scriptParser";

interface DialogueScriptStudioProps {
  episode: Episode;
  characters: CharacterProfile[];
  takesMeta: Record<string, AudioTakeMeta>;
  synthesizingLineIds: Set<string>;
  lineErrors: Record<string, string>;
  batchProgress: { current: number; total: number } | null;
  modelTier: "studio" | "draft";
  onChangeModelTier: (tier: "studio" | "draft") => void;
  onUpdateEpisode: (updated: Episode) => void;
  onSynthesizeLine: (episodeId: string, lineId: string) => Promise<void>;
  onBatchSynthesize: (mode: "missing" | "all") => Promise<void>;
  onCancelBatch: () => void;
  onDeleteTake: (episodeId: string, lineId: string, takeId: string) => void;
  onSynthesizeDualScene: (
    title: string,
    speakerAId: string,
    speakerBId: string,
    lineIds: string[]
  ) => Promise<void>;
  onSynthesizeFullScript: (payload: {
    title: string;
    speakerA: CharacterProfile;
    speakerB: CharacterProfile | null;
    turns: ParsedScriptTurn[];
    scriptText: string;
    totalChars: number;
  }) => Promise<void>;
  isSynthesizingDual: boolean;
  dualError: string | null;
  dualDailyLimitReached: boolean;
  conversationModel: string;
  onChangeConversationModel: (model: string) => void;
  speakingSpeed: SpeakingSpeedMode;
  onChangeSpeakingSpeed: (speed: SpeakingSpeedMode) => void;
  synthesizingBatchIds: Set<string>;
  batchErrors: Record<string, { message: string; dailyLimitReached: boolean }>;
  onSynthesizeBatch: (track: CharacterBatchTrack) => Promise<void>;
  onDeleteDualScene: (sceneId: string) => void;
  onOpenMasterExport: () => void;
}

export function DialogueScriptStudio({
  episode,
  characters,
  takesMeta,
  synthesizingLineIds,
  lineErrors,
  batchProgress,
  modelTier,
  onChangeModelTier,
  onUpdateEpisode,
  onSynthesizeLine,
  onBatchSynthesize,
  onCancelBatch,
  onDeleteTake,
  onSynthesizeDualScene,
  onSynthesizeFullScript,
  isSynthesizingDual,
  dualError,
  dualDailyLimitReached,
  conversationModel,
  onChangeConversationModel,
  speakingSpeed,
  onChangeSpeakingSpeed,
  synthesizingBatchIds,
  batchErrors,
  onSynthesizeBatch,
  onDeleteDualScene,
  onOpenMasterExport,
}: DialogueScriptStudioProps) {
  const [scriptMode, setScriptMode] = useState<"split" | "full" | "lines">(
    "split"
  );
  const [filterCharId, setFilterCharId] = useState<string>("all");
  const [showDualPanel, setShowDualPanel] = useState<boolean>(false);

  // Dual-speaker scene state
  const [dualTitle, setDualTitle] = useState<string>("Two-Character Exchange");
  const [speakerAId, setSpeakerAId] = useState<string>(
    characters[1]?.id || characters[0]?.id || ""
  );
  const [speakerBId, setSpeakerBId] = useState<string>(
    characters[2]?.id || characters[1]?.id || characters[0]?.id || ""
  );
  const [selectedDualLineIds, setSelectedDualLineIds] = useState<string[]>([]);

  const renderedCount = episode.lines.filter(
    (l) => l.activeTakeId && takesMeta[l.activeTakeId]
  ).length;
  const missingCount = episode.lines.length - renderedCount;

  const updateLine = (lineId: string, patch: Partial<ScriptLine>) => {
    onUpdateEpisode({
      ...episode,
      lines: episode.lines.map((l) =>
        l.id === lineId ? { ...l, ...patch } : l
      ),
    });
  };

  const handleAddLine = () => {
    const lastLine = episode.lines[episode.lines.length - 1];
    let nextChar = characters[0];
    if (lastLine && characters.length > 1) {
      const idx = characters.findIndex((c) => c.id === lastLine.characterId);
      nextChar = characters[(idx + 1) % characters.length];
    }
    const newLine: ScriptLine = {
      id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      characterId: nextChar.id,
      text: "",
      emotion: nextChar.defaultEmotion,
      intensity: 3,
      pace: "Normal",
      deliveryNote: "",
      takeIds: [],
    };
    onUpdateEpisode({
      ...episode,
      lines: [...episode.lines, newLine],
    });
  };

  const handleMoveLine = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= episode.lines.length) return;
    const next = [...episode.lines];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onUpdateEpisode({ ...episode, lines: next });
  };

  const handleRemoveLine = (lineId: string) => {
    onUpdateEpisode({
      ...episode,
      lines: episode.lines.filter((l) => l.id !== lineId),
    });
  };

  const insertCueIntoLine = (line: ScriptLine, token: string) => {
    const trimmed = line.text.trimEnd();
    updateLine(line.id, {
      text: trimmed ? `${trimmed} ${token} ` : `${token} `,
    });
  };

  const visibleLines =
    filterCharId === "all"
      ? episode.lines
      : episode.lines.filter((l) => l.characterId === filterCharId);

  // Lines eligible for the selected dual-speaker pair
  const eligibleDualLines = episode.lines.filter(
    (l) =>
      (l.characterId === speakerAId || l.characterId === speakerBId) &&
      l.text.trim().length > 0
  );

  const toggleDualLine = (lineId: string) => {
    setSelectedDualLineIds((prev) =>
      prev.includes(lineId)
        ? prev.filter((id) => id !== lineId)
        : [...prev, lineId]
    );
  };

  const handleRunDualScene = async () => {
    const orderedIds = eligibleDualLines
      .map((l) => l.id)
      .filter((id) =>
        selectedDualLineIds.length > 0
          ? selectedDualLineIds.includes(id)
          : true
      );
    if (orderedIds.length === 0) return;
    await onSynthesizeDualScene(
      dualTitle.trim() || "Two-Character Exchange",
      speakerAId,
      speakerBId,
      orderedIds
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-10 py-8 space-y-8">
      {/* Episode Header & Batch Synthesis Controls */}
      <section className="space-y-5 pb-7 border-b border-white/8">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-xs text-[#E59838] tabular-nums">
                Episode {String(episode.number).padStart(2, "0")}
              </span>
              <span className="text-xs text-[#6B7280]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">
                {episode.dualScenes.length} conversation{" "}
                {episode.dualScenes.length === 1 ? "take" : "takes"}
              </span>
              <span className="text-xs text-[#6B7280]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">
                {renderedCount}/{episode.lines.length} lines
              </span>
            </div>

            <input
              type="text"
              value={episode.title}
              onChange={(e) =>
                onUpdateEpisode({ ...episode, title: e.target.value })
              }
              aria-label="Episode title"
              placeholder="Episode Title"
              className="w-full font-display text-2xl font-semibold text-[#F8FAFC] bg-transparent border-b border-transparent hover:border-white/15 focus:border-[#E59838] focus:outline-none pb-0.5"
            />

            <input
              type="text"
              value={episode.synopsis}
              onChange={(e) =>
                onUpdateEpisode({ ...episode, synopsis: e.target.value })
              }
              aria-label="Episode synopsis"
              placeholder="Add a brief episode summary or scene context..."
              className="w-full text-sm text-[#9CA3AF] bg-transparent border-b border-transparent hover:border-white/10 focus:border-[#E59838] focus:outline-none pb-0.5"
            />
          </div>

          {/* Primary Mode Switch: AI Character Split vs 2-Speaker vs Line-by-Line */}
          <div className="flex flex-col items-start lg:items-end gap-2.5 shrink-0">
            <div className="flex items-center p-1 bg-[#14171D] border border-white/10 rounded-lg">
              <button
                type="button"
                onClick={() => setScriptMode("split")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  scriptMode === "split"
                    ? "bg-[#E59838] text-[#0D0F12] font-semibold"
                    : "text-[#9CA3AF] hover:text-[#F1F3F5]"
                }`}
              >
                Character Split
              </button>
              <button
                type="button"
                onClick={() => setScriptMode("full")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  scriptMode === "full"
                    ? "bg-[#232834] text-[#F8FAFC]"
                    : "text-[#9CA3AF] hover:text-[#F1F3F5]"
                }`}
              >
                2-Speaker (1 Req)
              </button>
              <button
                type="button"
                onClick={() => setScriptMode("lines")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  scriptMode === "lines"
                    ? "bg-[#232834] text-[#F8FAFC]"
                    : "text-[#9CA3AF] hover:text-[#F1F3F5]"
                }`}
              >
                Line-by-Line ({episode.lines.length})
              </button>
            </div>

            {scriptMode === "lines" && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDualPanel((prev) => !prev)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    showDualPanel
                      ? "bg-[#1F242E] border-[#E59838]/70 text-[#F8FAFC]"
                      : "bg-[#14171D] border-white/10 text-[#CBD5E1] hover:bg-[#1B1F27]"
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Quick 2-Speaker
                </button>

                {batchProgress ? (
                  <button
                    type="button"
                    onClick={onCancelBatch}
                    className="px-3.5 py-1.5 text-xs font-semibold text-[#FCA5A5] bg-[#2B1619] hover:bg-[#3A1C20] border border-[#EF4444]/40 rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Stop ({batchProgress.current}/{batchProgress.total})
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={episode.lines.length === 0}
                    onClick={() =>
                      onBatchSynthesize(missingCount > 0 ? "missing" : "all")
                    }
                    className="px-3.5 py-1.5 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {missingCount > 0
                      ? `Render Missing (${missingCount})`
                      : "Re-Render All"}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Workspace Toolbar for Line-by-Line mode only */}
        {scriptMode === "lines" && (
        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilterCharId("all")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filterCharId === "all"
                  ? "bg-[#1F242E] text-[#F8FAFC]"
                  : "text-[#8B93A3] hover:text-[#E5E7EB]"
              }`}
            >
              All Cast ({episode.lines.length})
            </button>
            {characters.map((char) => {
              const count = episode.lines.filter(
                (l) => l.characterId === char.id
              ).length;
              return (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => setFilterCharId(char.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    filterCharId === char.id
                      ? "bg-[#1F242E] text-[#F8FAFC]"
                      : "text-[#8B93A3] hover:text-[#E5E7EB]"
                  }`}
                >
                  {char.name.split(" ")[0]} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#717A8C]">Synthesis Mode</span>
            <div className="flex items-center p-0.5 bg-[#14171D] border border-white/10 rounded-lg">
              <button
                type="button"
                onClick={() => onChangeModelTier("studio")}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  modelTier === "studio"
                    ? "bg-[#232834] text-[#F8FAFC] font-medium"
                    : "text-[#8B93A3] hover:text-[#D1D5DB]"
                }`}
              >
                Studio Voice Design
              </button>
              <button
                type="button"
                onClick={() => onChangeModelTier("draft")}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  modelTier === "draft"
                    ? "bg-[#232834] text-[#F8FAFC] font-medium"
                    : "text-[#8B93A3] hover:text-[#D1D5DB]"
                }`}
              >
                Fast Draft
              </button>
            </div>
          </div>
        </div>
        )}
      </section>

      {scriptMode === "split" ? (
        <CharacterBatchStudio
          episode={episode}
          characters={characters}
          takesMeta={takesMeta}
          selectedModel={conversationModel}
          onChangeModel={onChangeConversationModel}
          speakingSpeed={speakingSpeed}
          onChangeSpeakingSpeed={onChangeSpeakingSpeed}
          synthesizingBatchIds={synthesizingBatchIds}
          batchErrors={batchErrors}
          onUpdateEpisode={onUpdateEpisode}
          onSynthesizeBatch={onSynthesizeBatch}
          onOpenMasterExport={onOpenMasterExport}
        />
      ) : scriptMode === "full" ? (
        <FullScriptConversation
          episode={episode}
          characters={characters}
          takesMeta={takesMeta}
          selectedModel={conversationModel}
          onChangeModel={onChangeConversationModel}
          speakingSpeed={speakingSpeed}
          onChangeSpeakingSpeed={onChangeSpeakingSpeed}
          isSynthesizing={isSynthesizingDual}
          error={dualError}
          dailyLimitReached={dualDailyLimitReached}
          onUpdateEpisode={onUpdateEpisode}
          onSynthesizeFullScript={onSynthesizeFullScript}
          onDeleteScene={onDeleteDualScene}
          onOpenMasterExport={onOpenMasterExport}
        />
      ) : (
        <>
          {/* Optional Dual-Speaker Banter Synthesis Drawer */}
          {showDualPanel && (
        <section className="p-6 rounded-xl bg-[#13161C] border border-white/10 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
                Dual-Speaker Scene Synthesis
              </h2>
              <p className="text-xs text-[#8B93A3] mt-0.5">
                Record two characters together in one cohesive studio take with
                natural timing and backchanneling (<code className="font-mono text-[#CBD5E1]">|yeah|</code>,{" "}
                <code className="font-mono text-[#CBD5E1]">|mhm|</code>).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowDualPanel(false)}
              className="text-xs text-[#8B93A3] hover:text-[#F1F3F5] cursor-pointer self-start sm:self-center"
            >
              Close Panel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Scene Take Label
              </span>
              <input
                type="text"
                value={dualTitle}
                onChange={(e) => setDualTitle(e.target.value)}
                className="w-full h-9 px-3 text-sm text-[#F1F3F5] bg-[#0F1217] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Speaker A
              </span>
              <select
                value={speakerAId}
                onChange={(e) => {
                  setSpeakerAId(e.target.value);
                  setSelectedDualLineIds([]);
                }}
                className="w-full h-9 px-3 text-sm text-[#F1F3F5] bg-[#0F1217] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.baseVoice})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Speaker B
              </span>
              <select
                value={speakerBId}
                onChange={(e) => {
                  setSpeakerBId(e.target.value);
                  setSelectedDualLineIds([]);
                }}
                className="w-full h-9 px-3 text-sm text-[#F1F3F5] bg-[#0F1217] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.baseVoice})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {speakerAId === speakerBId ? (
            <p className="text-xs text-[#F59E0B]">
              Select two different cast characters to synthesize a dual-speaker
              exchange.
            </p>
          ) : eligibleDualLines.length === 0 ? (
            <p className="text-xs text-[#8B93A3]">
              No script lines found for this character pair yet. Add lines for
              both characters below.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-[#8B93A3]">
                <span>
                  Select lines to include (leave none checked to include all{" "}
                  {eligibleDualLines.length} lines for this pair):
                </span>
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-white/6 border border-white/8 rounded-lg bg-[#0F1217]">
                {eligibleDualLines.map((line) => {
                  const char = characters.find(
                    (c) => c.id === line.characterId
                  );
                  const checked = selectedDualLineIds.includes(line.id);
                  return (
                    <label
                      key={line.id}
                      className="flex items-start gap-3 px-3.5 py-2.5 text-xs hover:bg-white/[0.02] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDualLine(line.id)}
                        className="mt-0.5 accent-[#E59838]"
                      />
                      <span className="font-medium text-[#E5E7EB] shrink-0">
                        {char?.name}:
                      </span>
                      <span className="text-[#9CA3AF] truncate">
                        {line.text}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  disabled={isSynthesizingDual || speakerAId === speakerBId}
                  onClick={handleRunDualScene}
                  className="px-4 py-2 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSynthesizingDual ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" />
                  )}
                  {isSynthesizingDual
                    ? "Synthesizing 2-Speaker Take..."
                    : "Synthesize 2-Speaker Scene"}
                </button>
              </div>
            </div>
          )}

          {dualError && (
            <div className="p-3 rounded-lg bg-[#2A1618] border border-[#EF4444]/35 text-xs text-[#FCA5A5]">
              {dualError}
            </div>
          )}

          {episode.dualScenes.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-white/8">
              <div className="text-xs font-medium text-[#9CA3AF]">
                Recorded Dual-Speaker Takes ({episode.dualScenes.length})
              </div>
              <div className="space-y-2.5">
                {episode.dualScenes.map((scene: DualSceneRecord) => {
                  const take = scene.takeId ? takesMeta[scene.takeId] : undefined;
                  const charA = characters.find(
                    (c) => c.id === scene.speakerAId
                  );
                  const charB = characters.find(
                    (c) => c.id === scene.speakerBId
                  );
                  return (
                    <div
                      key={scene.id}
                      className="p-3.5 rounded-lg bg-[#0F1217] border border-white/8 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium text-[#F1F3F5] truncate">
                            {scene.title}
                          </span>
                          <span className="text-[#6B7280]">·</span>
                          <span className="text-[#9CA3AF] truncate">
                            {charA?.name} &amp; {charB?.name}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteDualScene(scene.id)}
                          aria-label="Delete dual scene take"
                          className="text-[#717A8C] hover:text-[#EF4444] p-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {take && (
                        <WaveformPlayer
                          takeId={take.id}
                          peaks={take.peaks}
                          durationSec={take.durationSec}
                          accentColor="#E59838"
                          compact
                          downloadFilename={`ep${String(episode.number).padStart(2, "0")}_${slugifyFilename(scene.title)}.wav`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Script Lines List */}
      <section className="divide-y divide-white/8 border-y border-white/8">
        {visibleLines.length === 0 ? (
          <div className="py-14 text-center space-y-3">
            <p className="text-sm text-[#9CA3AF]">
              No dialogue lines match the current filter.
            </p>
            <button
              type="button"
              onClick={handleAddLine}
              className="px-4 py-2 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Dialogue Line
            </button>
          </div>
        ) : (
          visibleLines.map((line) => {
            const globalIndex = episode.lines.findIndex(
              (l) => l.id === line.id
            );
            const char =
              characters.find((c) => c.id === line.characterId) ||
              characters[0];
            const isBusy = synthesizingLineIds.has(line.id);
            const errorMsg = lineErrors[line.id];
            const activeTake = line.activeTakeId
              ? takesMeta[line.activeTakeId]
              : undefined;
            const validTakeIds = line.takeIds.filter((id) => takesMeta[id]);

            return (
              <div key={line.id} className="py-6 space-y-4">
                {/* Top Line Metadata Row */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-xs text-[#6B7280] tabular-nums w-6">
                      {String(globalIndex + 1).padStart(2, "0")}
                    </span>
                    <CharacterAvatar character={char} size="sm" />
                    <select
                      value={line.characterId}
                      onChange={(e) => {
                        const nextChar = characters.find(
                          (c) => c.id === e.target.value
                        );
                        updateLine(line.id, {
                          characterId: e.target.value,
                          emotion: nextChar?.defaultEmotion ?? line.emotion,
                        });
                      }}
                      aria-label="Assign character"
                      className="h-8 px-2.5 text-sm font-medium text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-md focus:border-[#E59838] focus:outline-none"
                    >
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <span className="hidden sm:inline text-xs text-[#717A8C] truncate">
                      {char.baseVoice} ·{" "}
                      {char.accentRegion === "Custom Accent"
                        ? char.customAccent || "Custom Accent"
                        : char.accentRegion}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={globalIndex === 0}
                      onClick={() => handleMoveLine(globalIndex, -1)}
                      aria-label="Move line up"
                      className="w-7 h-7 rounded-md hover:bg-white/8 text-[#717A8C] hover:text-[#F1F3F5] flex items-center justify-center disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={globalIndex === episode.lines.length - 1}
                      onClick={() => handleMoveLine(globalIndex, 1)}
                      aria-label="Move line down"
                      className="w-7 h-7 rounded-md hover:bg-white/8 text-[#717A8C] hover:text-[#F1F3F5] flex items-center justify-center disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveLine(line.id)}
                      aria-label="Delete line"
                      className="w-7 h-7 rounded-md hover:bg-[#2A181B] text-[#717A8C] hover:text-[#E06C75] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Dialogue Script Textarea */}
                <div className="pl-0 sm:pl-9 space-y-3">
                  <textarea
                    rows={2}
                    value={line.text}
                    onChange={(e) =>
                      updateLine(line.id, { text: e.target.value })
                    }
                    placeholder={`Write ${char.name}'s dialogue line...`}
                    className="w-full px-3.5 py-2.5 text-[15px] text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none leading-relaxed resize-y"
                  />

                  {/* Performance Direction Controls */}
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-[#8B93A3]">
                      <span>Emotion</span>
                      <select
                        value={line.emotion}
                        onChange={(e) =>
                          updateLine(line.id, {
                            emotion: e.target.value as EmotionPreset,
                          })
                        }
                        className="h-8 px-2 text-xs text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-md focus:border-[#E59838] focus:outline-none"
                      >
                        {EMOTION_PRESETS.map((em) => (
                          <option key={em} value={em}>
                            {em}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="flex items-center gap-1.5 text-xs text-[#8B93A3]">
                      <span>Intensity</span>
                      <div className="flex items-center p-0.5 bg-[#14171D] border border-white/10 rounded-md">
                        {[1, 2, 3, 4, 5].map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() =>
                              updateLine(line.id, { intensity: lvl })
                            }
                            title={describeIntensity(lvl)}
                            className={`w-6 h-6 text-[11px] font-mono rounded transition-colors cursor-pointer ${
                              line.intensity === lvl
                                ? "bg-[#E59838] text-[#0D0F12] font-semibold"
                                : "text-[#8B93A3] hover:text-[#F1F3F5]"
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex items-center gap-1.5 text-xs text-[#8B93A3]">
                      <span>Pace</span>
                      <select
                        value={line.pace}
                        onChange={(e) =>
                          updateLine(line.id, {
                            pace: e.target.value as ScriptLine["pace"],
                          })
                        }
                        className="h-8 px-2 text-xs text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-md focus:border-[#E59838] focus:outline-none"
                      >
                        <option value="Slow">Slow</option>
                        <option value="Normal">Normal</option>
                        <option value="Fast">Fast</option>
                      </select>
                    </label>

                    <input
                      type="text"
                      value={line.deliveryNote}
                      onChange={(e) =>
                        updateLine(line.id, { deliveryNote: e.target.value })
                      }
                      placeholder="Director note (optional)..."
                      className="flex-1 min-w-[180px] h-8 px-2.5 text-xs text-[#D1D5DB] bg-[#14171D] border border-white/10 rounded-md focus:border-[#E59838] focus:outline-none"
                    />
                  </div>

                  {/* Cue Insert Bar & Synthesize Action */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1">
                      {VOCAL_CUES.map((cue) => (
                        <button
                          key={cue.token}
                          type="button"
                          onClick={() => insertCueIntoLine(line, cue.token)}
                          title={cue.hint}
                          className="px-2 py-0.5 text-[11px] font-mono text-[#9CA3AF] hover:text-[#F1F3F5] bg-[#14171D] hover:bg-[#1E232D] border border-white/8 rounded transition-colors cursor-pointer"
                        >
                          {cue.token}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={isBusy || !line.text.trim()}
                      onClick={() => onSynthesizeLine(episode.id, line.id)}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                        activeTake
                          ? "bg-[#1A1F28] hover:bg-[#242A36] text-[#F1F3F5] border border-white/12"
                          : "bg-[#E59838] hover:bg-[#F0A84C] text-[#0D0F12] font-semibold"
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : activeTake ? (
                        <RefreshCw className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      {isBusy
                        ? "Recording..."
                        : activeTake
                          ? "Record New Take"
                          : "Synthesize Line"}
                    </button>
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-lg bg-[#2A1618] border border-[#EF4444]/35 text-xs text-[#FCA5A5]">
                      {errorMsg}
                    </div>
                  )}

                  {/* Active Take Waveform & Take Switcher */}
                  {activeTake && (
                    <div className="pt-2 space-y-2 border-t border-white/6">
                      <WaveformPlayer
                        takeId={activeTake.id}
                        peaks={activeTake.peaks}
                        durationSec={activeTake.durationSec}
                        accentColor={char.colorHex}
                        compact
                        downloadFilename={`ep${String(episode.number).padStart(2, "0")}_line${String(globalIndex + 1).padStart(2, "0")}_${slugifyFilename(char.name)}.wav`}
                      />

                      {validTakeIds.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {validTakeIds.map((tId, tIdx) => {
                              const tMeta = takesMeta[tId];
                              const selected = line.activeTakeId === tId;
                              return (
                                <div
                                  key={tId}
                                  className="inline-flex items-center"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateLine(line.id, {
                                        activeTakeId: tId,
                                      })
                                    }
                                    className={`px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer ${
                                      selected
                                        ? "bg-[#232834] text-[#F8FAFC] font-medium"
                                        : "text-[#8B93A3] hover:text-[#D1D5DB]"
                                    }`}
                                  >
                                    Take {tIdx + 1} · {tMeta.emotion}
                                  </button>
                                  {validTakeIds.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onDeleteTake(episode.id, line.id, tId)
                                      }
                                      aria-label={`Delete Take ${tIdx + 1}`}
                                      className="text-[#6B7280] hover:text-[#EF4444] px-1 cursor-pointer"
                                    >
                                      ×
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          <span className="font-mono text-[11px] text-[#6B7280]">
                            Master Take Active
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Add Line Footer Action */}
      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          onClick={handleAddLine}
          className="px-4 py-2 text-xs font-medium text-[#E5E7EB] bg-[#161920] hover:bg-[#1F242E] border border-white/10 rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Dialogue Line
        </button>

        <span className="text-xs text-[#6B7280] font-mono tabular-nums">
          {episode.lines.length} total lines
        </span>
      </div>
        </>
      )}
    </div>
  );
}
