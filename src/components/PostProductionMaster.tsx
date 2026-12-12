import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FileArchive,
  FileText,
  Loader2,
  Pause,
  Play,
  Sliders,
  Square,
} from "lucide-react";
import type {
  AudioTakeMeta,
  CharacterProfile,
  Episode,
  ExportFormat,
  ExportSampleRate,
  ExportSettings,
  LoudnessTarget,
} from "../types/studio";
import {
  analyzeAudioBuffer,
  buildPostProductionBundleZip,
  decodeAudioBuffer,
  encodeAudioBuffer,
  formatTimecode,
  generateCueSheetCsv,
  generateSrtSubtitles,
  processAudioForPostProduction,
  renderCharacterAlignedStem,
  slugifyFilename,
  stitchEpisodeTimeline,
  triggerBlobDownload,
  type LoudnessMetrics,
  type TimelineClip,
} from "../lib/audioEngine";
import { loadAudioTakeBuffer } from "../lib/audioStorage";
import { CharacterAvatar } from "./CharacterAvatar";

interface PostProductionMasterProps {
  episode: Episode;
  characters: CharacterProfile[];
  takesMeta: Record<string, AudioTakeMeta>;
  onUpdateEpisodeGap: (gapSeconds: number) => void;
  onJumpToScript: () => void;
}

const FORMAT_OPTIONS: Array<{
  value: ExportFormat;
  label: string;
  detail: string;
}> = [
  {
    value: "wav-24",
    label: "WAV 24-bit PCM",
    detail: "Premiere Pro, DaVinci Resolve, YouTube Master",
  },
  {
    value: "wav-32f",
    label: "WAV 32-bit Float",
    detail: "Pro DAW Headroom (Audition, Pro Tools, Reaper)",
  },
  {
    value: "aiff-24",
    label: "AIFF 24-bit PCM",
    detail: "Final Cut Pro & Logic Pro Native",
  },
  {
    value: "wav-16",
    label: "WAV 16-bit PCM",
    detail: "Compact Uncompressed Broadcast",
  },
];

const LOUDNESS_OPTIONS: Array<{
  value: LoudnessTarget;
  label: string;
  detail: string;
}> = [
  {
    value: "youtube-14",
    label: "-14 LUFS (YouTube Standard)",
    detail: "Matched to YouTube playback loudness ceiling",
  },
  {
    value: "podcast-16",
    label: "-16 LUFS (Podcast / Stereo)",
    detail: "Balanced speech loudness for stereo mixes",
  },
  {
    value: "peak-1",
    label: "-1.0 dBFS Peak Normalized",
    detail: "Maximum dynamic range with true-peak headroom",
  },
  {
    value: "raw",
    label: "Unprocessed Native",
    detail: "Zero gain adjustment; raw synthesis output",
  },
];

export function PostProductionMaster({
  episode,
  characters,
  takesMeta,
  onUpdateEpisodeGap,
  onJumpToScript,
}: PostProductionMasterProps) {
  const [settings, setSettings] = useState<ExportSettings>({
    format: "wav-24",
    sampleRate: 48000,
    channels: 1,
    loudness: "youtube-14",
    applyVocalPolish: true,
    gapSeconds: episode.gapSeconds,
    includeSubtitles: true,
    includeCueSheet: true,
    includeCommercialMetadata: true,
  });

  const [isBuildingTimeline, setIsBuildingTimeline] = useState(false);
  const [masterBuffer, setMasterBuffer] = useState<AudioBuffer | null>(null);
  const [timeline, setTimeline] = useState<TimelineClip[]>([]);
  const [metrics, setMetrics] = useState<LoudnessMetrics | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);

  // Playback state for stitched master sequence
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const playbackSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playbackStartCtxTimeRef = useRef<number>(0);
  const playbackOffsetRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);

  // Export state
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Keep gap synced with episode
  useEffect(() => {
    setSettings((prev) => ({ ...prev, gapSeconds: episode.gapSeconds }));
  }, [episode.id, episode.gapSeconds]);

  // Identify ready Full Conversation Takes and ready Line-by-Line Takes
  const readyScenes = useMemo(
    () =>
      episode.dualScenes
        .filter((s) => s.takeId && takesMeta[s.takeId])
        .slice()
        .reverse(),
    [episode.dualScenes, takesMeta]
  );

  const renderedCount = episode.lines.filter(
    (l) => l.activeTakeId && takesMeta[l.activeTakeId]
  ).length;
  const unrenderedCount = episode.lines.length - renderedCount;

  const [sourceMode, setSourceMode] = useState<"scenes" | "lines">(
    readyScenes.length > 0 ? "scenes" : "lines"
  );

  // Auto-switch to scenes if user only has full conversation takes recorded
  useEffect(() => {
    if (readyScenes.length > 0 && renderedCount === 0) {
      setSourceMode("scenes");
    } else if (renderedCount > 0 && readyScenes.length === 0) {
      setSourceMode("lines");
    }
  }, [readyScenes.length, renderedCount]);

  const renderedLineSignature = useMemo(
    () =>
      episode.lines
        .map((l) => `${l.id}:${l.activeTakeId || ""}:${l.characterId}`)
        .join("|"),
    [episode.lines]
  );

  const readySceneSignature = useMemo(
    () => readyScenes.map((s) => `${s.id}:${s.takeId || ""}:${s.title}`).join("|"),
    [readyScenes]
  );

  const stopPlayback = () => {
    if (playbackSourceRef.current) {
      try {
        playbackSourceRef.current.stop();
      } catch {
        // already stopped
      }
      playbackSourceRef.current.disconnect();
      playbackSourceRef.current = null;
    }
    setIsPlaying(false);
  };

  useEffect(() => {
    return () => {
      stopPlayback();
      if (playbackCtxRef.current && playbackCtxRef.current.state !== "closed") {
        playbackCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Automatically assemble stitched timeline whenever rendered takes or gap changes
  useEffect(() => {
    let cancelled = false;
    stopPlayback();
    setPlayheadSec(0);
    playbackOffsetRef.current = 0;

    async function assemble() {
      if (sourceMode === "scenes") {
        if (readyScenes.length === 0) {
          setMasterBuffer(null);
          setTimeline([]);
          setMetrics(null);
          setBuildError(null);
          return;
        }
        setIsBuildingTimeline(true);
        setBuildError(null);
        try {
          const clips = [];
          for (const scene of readyScenes) {
            if (!scene.takeId) continue;
            const rawBuf = await loadAudioTakeBuffer(scene.takeId);
            if (!rawBuf) continue;
            const decoded = await decodeAudioBuffer(rawBuf);
            const charA = characters.find((c) => c.id === scene.speakerAId);
            const charB =
              scene.speakerBId && scene.speakerBId !== scene.speakerAId
                ? characters.find((c) => c.id === scene.speakerBId)
                : null;
            clips.push({
              lineId: scene.id,
              characterId: scene.speakerAId,
              characterName: charB
                ? `${charA?.name.split(" ")[0] || "Speaker 1"} & ${charB.name.split(" ")[0]}`
                : charA?.name || scene.title,
              text: scene.scriptText || scene.title,
              emotion: "Full Conversation Scene",
              buffer: decoded,
            });
          }

          if (cancelled) return;
          if (clips.length === 0) {
            setMasterBuffer(null);
            setTimeline([]);
            setMetrics(null);
            return;
          }

          const { masterBuffer: stitched, timeline: stitchedClips } =
            await stitchEpisodeTimeline(
              clips,
              settings.gapSeconds,
              48000,
              1
            );
          if (cancelled) return;
          setMasterBuffer(stitched);
          setTimeline(stitchedClips);
          setMetrics(analyzeAudioBuffer(stitched));
        } catch (err) {
          if (!cancelled) {
            setBuildError(
              err instanceof Error
                ? err.message
                : "Failed to assemble conversation sequence."
            );
          }
        } finally {
          if (!cancelled) setIsBuildingTimeline(false);
        }
        return;
      }

      const readyLines = episode.lines.filter(
        (l) => l.activeTakeId && takesMeta[l.activeTakeId]
      );
      if (readyLines.length === 0) {
        setMasterBuffer(null);
        setTimeline([]);
        setMetrics(null);
        setBuildError(null);
        return;
      }

      setIsBuildingTimeline(true);
      setBuildError(null);
      try {
        const clips = [];
        for (const line of readyLines) {
          if (!line.activeTakeId) continue;
          const rawBuf = await loadAudioTakeBuffer(line.activeTakeId);
          if (!rawBuf) continue;
          const decoded = await decodeAudioBuffer(rawBuf);
          const char = characters.find((c) => c.id === line.characterId);
          clips.push({
            lineId: line.id,
            characterId: line.characterId,
            characterName: char?.name || "Speaker",
            text: line.text,
            emotion: line.emotion,
            buffer: decoded,
          });
        }

        if (cancelled) return;
        if (clips.length === 0) {
          setMasterBuffer(null);
          setTimeline([]);
          setMetrics(null);
          return;
        }

        const { masterBuffer: stitched, timeline: stitchedClips } =
          await stitchEpisodeTimeline(
            clips,
            settings.gapSeconds,
            48000,
            1
          );
        if (cancelled) return;
        setMasterBuffer(stitched);
        setTimeline(stitchedClips);
        setMetrics(analyzeAudioBuffer(stitched));
      } catch (err) {
        if (!cancelled) {
          setBuildError(
            err instanceof Error
              ? err.message
              : "Failed to assemble master sequence."
          );
        }
      } finally {
        if (!cancelled) setIsBuildingTimeline(false);
      }
    }

    assemble();
    return () => {
      cancelled = true;
    };
  }, [
    episode.id,
    sourceMode,
    readySceneSignature,
    renderedLineSignature,
    settings.gapSeconds,
    characters,
    takesMeta,
  ]);

  // Animate playhead during playback
  useEffect(() => {
    if (!isPlaying || !masterBuffer) return;
    let rafId = 0;
    const tick = () => {
      if (!playbackCtxRef.current) return;
      const elapsed =
        playbackOffsetRef.current +
        (playbackCtxRef.current.currentTime - playbackStartCtxTimeRef.current);
      if (elapsed >= masterBuffer.duration) {
        stopPlayback();
        setPlayheadSec(0);
        playbackOffsetRef.current = 0;
        return;
      }
      setPlayheadSec(elapsed);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, masterBuffer]);

  const startPlaybackAt = async (offsetSec: number) => {
    if (!masterBuffer) return;
    stopPlayback();
    if (!playbackCtxRef.current || playbackCtxRef.current.state === "closed") {
      playbackCtxRef.current = new AudioContext();
    }
    const ctx = playbackCtxRef.current;
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    const clampedOffset = Math.max(
      0,
      Math.min(offsetSec, Math.max(0, masterBuffer.duration - 0.05))
    );
    const src = ctx.createBufferSource();
    src.buffer = masterBuffer;
    src.connect(ctx.destination);
    src.start(0, clampedOffset);

    playbackSourceRef.current = src;
    playbackOffsetRef.current = clampedOffset;
    playbackStartCtxTimeRef.current = ctx.currentTime;
    setPlayheadSec(clampedOffset);
    setIsPlaying(true);
  };

  const handleToggleMasterPlay = () => {
    if (isPlaying) {
      if (playbackCtxRef.current) {
        playbackOffsetRef.current =
          playbackOffsetRef.current +
          (playbackCtxRef.current.currentTime -
            playbackStartCtxTimeRef.current);
      }
      stopPlayback();
    } else {
      startPlaybackAt(playheadSec);
    }
  };

  const handleStopMaster = () => {
    stopPlayback();
    setPlayheadSec(0);
    playbackOffsetRef.current = 0;
  };

  // Character stem breakdown
  const characterStemSummary = useMemo(() => {
    const map = new Map<
      string,
      { character: CharacterProfile; lineCount: number; speakingSec: number }
    >();
    for (const clip of timeline) {
      const char = characters.find((c) => c.id === clip.characterId);
      if (!char) continue;
      const existing = map.get(char.id);
      const dur = clip.endSec - clip.startSec;
      if (existing) {
        existing.lineCount += 1;
        existing.speakingSec += dur;
      } else {
        map.set(char.id, {
          character: char,
          lineCount: 1,
          speakingSec: dur,
        });
      }
    }
    return Array.from(map.values());
  }, [timeline, characters]);

  const handleExportMasterOnly = async () => {
    if (!masterBuffer) return;
    setExportError(null);
    setExportStatus("Processing master audio...");
    try {
      const processed = await processAudioForPostProduction(
        masterBuffer,
        settings
      );
      const encoded = encodeAudioBuffer(processed, settings.format);
      const filename = `ep${String(episode.number).padStart(2, "0")}_${slugifyFilename(episode.title)}_MASTER_${settings.sampleRate / 1000}kHz.${encoded.ext}`;
      triggerBlobDownload(encoded.blob, filename);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Master export failed."
      );
    } finally {
      setExportStatus(null);
    }
  };

  const handleExportFullBundle = async () => {
    if (!masterBuffer || timeline.length === 0) return;
    setExportError(null);
    setExportStatus("Preparing post-production bundle...");
    try {
      const zipBlob = await buildPostProductionBundleZip(
        episode,
        characters,
        timeline,
        masterBuffer,
        settings,
        (msg) => setExportStatus(msg)
      );
      const filename = `ep${String(episode.number).padStart(2, "0")}_${slugifyFilename(episode.title)}_post_production_bundle.zip`;
      triggerBlobDownload(zipBlob, filename);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Post-production bundle export failed."
      );
    } finally {
      setExportStatus(null);
    }
  };

  const handleExportSingleStem = async (character: CharacterProfile) => {
    if (!masterBuffer) return;
    setExportError(null);
    setExportStatus(`Rendering aligned stem for ${character.name}...`);
    try {
      const stemBuffer = await renderCharacterAlignedStem(
        character.id,
        timeline,
        masterBuffer.duration,
        settings
      );
      const encoded = encodeAudioBuffer(stemBuffer, settings.format);
      const filename = `ep${String(episode.number).padStart(2, "0")}_STEM_${slugifyFilename(character.name)}_${settings.sampleRate / 1000}kHz.${encoded.ext}`;
      triggerBlobDownload(encoded.blob, filename);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Character stem export failed."
      );
    } finally {
      setExportStatus(null);
    }
  };

  const handleExportSrt = () => {
    if (timeline.length === 0) return;
    const srt = generateSrtSubtitles(timeline);
    const blob = new Blob([srt], { type: "text/plain;charset=utf-8" });
    triggerBlobDownload(
      blob,
      `ep${String(episode.number).padStart(2, "0")}_${slugifyFilename(episode.title)}_captions.srt`
    );
  };

  const handleExportCueCsv = () => {
    if (timeline.length === 0) return;
    const csv = generateCueSheetCsv(
      episode,
      timeline,
      settings.includeCommercialMetadata
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    triggerBlobDownload(
      blob,
      `ep${String(episode.number).padStart(2, "0")}_${slugifyFilename(episode.title)}_cue_sheet.csv`
    );
  };

  const totalDur = masterBuffer?.duration || 0;

  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-10 py-8 space-y-10">
      {/* Header */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-5 pb-7 border-b border-white/8">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#9CA3AF]">
            <span className="font-mono text-[#E59838] tabular-nums">
              Episode {String(episode.number).padStart(2, "0")}
            </span>
            <span aria-hidden="true">·</span>
            <span>Post-Production Mastering &amp; Stem Delivery</span>
          </div>
          <h1 className="font-display text-2xl font-semibold text-[#F8FAFC]">
            {episode.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={!masterBuffer || Boolean(exportStatus)}
            onClick={handleExportMasterOnly}
            className="px-3.5 py-2 text-xs font-medium text-[#E5E7EB] bg-[#161920] hover:bg-[#1F242E] border border-white/10 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            Export Master Only
          </button>

          <button
            type="button"
            disabled={!masterBuffer || Boolean(exportStatus)}
            onClick={handleExportFullBundle}
            className="px-4 py-2 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
          >
            {exportStatus ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileArchive className="w-3.5 h-3.5" />
            )}
            {exportStatus ? exportStatus : "Download Stems + Master (.zip)"}
          </button>
        </div>
      </section>

      {exportError && (
        <div className="p-3.5 rounded-lg bg-[#2A1618] border border-[#EF4444]/35 text-xs text-[#FCA5A5]">
          {exportError}
        </div>
      )}

      {/* Mastering Source Toggle when both Full Scenes and Line-by-Line takes exist */}
      {(readyScenes.length > 0 || renderedCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center p-1 bg-[#14171D] border border-white/10 rounded-lg">
            <button
              type="button"
              onClick={() => setSourceMode("scenes")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                sourceMode === "scenes"
                  ? "bg-[#232834] text-[#F8FAFC]"
                  : "text-[#8B93A3] hover:text-[#E5E7EB]"
              }`}
            >
              Full Conversation Takes ({readyScenes.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceMode("lines")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                sourceMode === "lines"
                  ? "bg-[#232834] text-[#F8FAFC]"
                  : "text-[#8B93A3] hover:text-[#E5E7EB]"
              }`}
            >
              Line-by-Line Sequence ({renderedCount})
            </button>
          </div>
          <span className="text-xs text-[#7D8596]">
            {sourceMode === "scenes"
              ? "Mastering 1-request full conversation scenes in order"
              : "Mastering individual synthesized lines in script order"}
          </span>
        </div>
      )}

      {sourceMode === "lines" && unrenderedCount > 0 && (
        <div className="p-4 rounded-lg bg-[#1A1710] border border-[#E59838]/30 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#E5C087]">
            {unrenderedCount} of {episode.lines.length} script{" "}
            {unrenderedCount === 1 ? "line has" : "lines have"} not been
            synthesized yet and will be omitted from the master timeline until
            recorded.
          </p>
          <button
            type="button"
            onClick={onJumpToScript}
            className="text-xs font-medium text-[#E59838] hover:underline whitespace-nowrap cursor-pointer"
          >
            Return to Script Studio
          </button>
        </div>
      )}

      {/* Master Sequence Timeline & Audition Transport */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={!masterBuffer || isBuildingTimeline}
              onClick={handleToggleMasterPlay}
              className="w-10 h-10 rounded-lg bg-[#E59838] hover:bg-[#F0A84C] text-[#0D0F12] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
              aria-label={isPlaying ? "Pause master timeline" : "Play master timeline"}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              disabled={!masterBuffer || (!isPlaying && playheadSec === 0)}
              onClick={handleStopMaster}
              className="w-9 h-9 rounded-lg bg-[#161920] hover:bg-[#1F242E] border border-white/10 text-[#CBD5E1] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
              aria-label="Stop and rewind"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>

            <div className="pl-1">
              <div className="font-mono text-sm text-[#F8FAFC] tabular-nums">
                {formatTimecode(playheadSec)}{" "}
                <span className="text-[#6B7280]">/</span>{" "}
                {formatTimecode(totalDur)}
              </div>
              <div className="text-xs text-[#8B93A3]">
                {timeline.length} stitched dialogue clips
              </div>
            </div>
          </div>

          {/* Real Acoustic Metrics Readout */}
          {metrics && (
            <div className="flex flex-wrap items-center gap-6 text-xs">
              <div>
                <div className="text-[#717A8C]">Source Loudness</div>
                <div className="font-mono text-sm text-[#F1F3F5] tabular-nums mt-0.5">
                  {metrics.approxLufs.toFixed(1)} LUFS
                </div>
              </div>
              <div>
                <div className="text-[#717A8C]">Source Peak</div>
                <div className="font-mono text-sm text-[#F1F3F5] tabular-nums mt-0.5">
                  {metrics.peakDbfs.toFixed(1)} dBFS
                </div>
              </div>
              <div>
                <div className="text-[#717A8C]">Inter-Line Pause</div>
                <div className="flex items-center gap-2 mt-0.5">
                  <input
                    type="range"
                    min={0.05}
                    max={1.25}
                    step={0.05}
                    value={settings.gapSeconds}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setSettings((prev) => ({ ...prev, gapSeconds: val }));
                      onUpdateEpisodeGap(val);
                    }}
                    className="w-24 cursor-pointer"
                  />
                  <span className="font-mono text-xs text-[#E59838] tabular-nums w-11">
                    {settings.gapSeconds.toFixed(2)}s
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Visual Sequenced Clip Rail */}
        {isBuildingTimeline ? (
          <div className="h-24 rounded-lg bg-[#13161C] border border-white/8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
            <Loader2 className="w-4 h-4 animate-spin text-[#E59838]" />
            Assembling master sequence...
          </div>
        ) : buildError ? (
          <div className="p-4 rounded-lg bg-[#2A1618] border border-[#EF4444]/35 text-xs text-[#FCA5A5]">
            {buildError}
          </div>
        ) : timeline.length === 0 ? (
          <div className="py-12 px-6 rounded-lg border border-dashed border-white/12 text-center space-y-3">
            <p className="text-sm text-[#9CA3AF]">
              No synthesized dialogue lines ready for mastering yet.
            </p>
            <button
              type="button"
              onClick={onJumpToScript}
              className="px-4 py-2 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg cursor-pointer"
            >
              Synthesize Lines in Dialogue Script
            </button>
          </div>
        ) : (
          <div className="relative p-4 rounded-lg bg-[#13161C] border border-white/10 space-y-2.5 overflow-hidden">
            <div className="relative h-14 w-full bg-[#0D0F12] rounded-md border border-white/8 overflow-hidden">
              {timeline.map((clip, i) => {
                const char = characters.find((c) => c.id === clip.characterId);
                const leftPct = totalDur > 0 ? (clip.startSec / totalDur) * 100 : 0;
                const widthPct =
                  totalDur > 0
                    ? Math.max(1.2, ((clip.endSec - clip.startSec) / totalDur) * 100)
                    : 0;
                return (
                  <button
                    key={clip.lineId}
                    type="button"
                    onClick={() => startPlaybackAt(clip.startSec)}
                    title={`${clip.characterName} (${formatTimecode(clip.startSec)}): ${clip.text}`}
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      backgroundColor: `${char?.colorHex || "#E59838"}2E`,
                      borderColor: char?.colorHex || "#E59838",
                    }}
                    className="absolute top-1.5 bottom-1.5 rounded border text-left px-2 overflow-hidden hover:brightness-125 transition-all cursor-pointer"
                  >
                    <div className="text-[11px] font-medium text-[#F8FAFC] truncate leading-tight">
                      {String(i + 1).padStart(2, "0")} {clip.characterName.split(" ")[0]}
                    </div>
                    <div className="text-[10px] font-mono text-[#CBD5E1]/75 tabular-nums truncate">
                      {(clip.endSec - clip.startSec).toFixed(1)}s
                    </div>
                  </button>
                );
              })}

              {/* Moving Playhead */}
              {totalDur > 0 && (
                <div
                  style={{ left: `${(playheadSec / totalDur) * 100}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#F8FAFC]"
                />
              )}
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#717A8C] font-mono tabular-nums">
              <span>00:00.0</span>
              <span>Click any clip to jump playhead</span>
              <span>{formatTimecode(totalDur)}</span>
            </div>
          </div>
        )}
      </section>

      <hr className="border-white/8" />

      {/* Mastering & Post-Production Delivery Specifications */}
      <section className="space-y-6">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#E59838]" />
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
            Post-Production Export Specifications
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Format */}
          <div className="space-y-2.5">
            <div className="text-xs font-medium text-[#9CA3AF]">
              Lossless Container &amp; Bit Depth
            </div>
            <div className="space-y-2">
              {FORMAT_OPTIONS.map((opt) => {
                const active = settings.format === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setSettings((prev) => ({ ...prev, format: opt.value }))
                    }
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? "bg-[#1A1F28] border-[#E59838] text-[#F8FAFC]"
                        : "bg-[#13161C] border-white/8 hover:border-white/18 text-[#D1D5DB]"
                    }`}
                  >
                    <div className="text-sm font-medium">{opt.label}</div>
                    <div className="text-xs text-[#8B93A3] mt-0.5">
                      {opt.detail}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sample Rate, Channels, Loudness, Polish */}
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#9CA3AF]">
                  Sample Rate
                </span>
                <select
                  value={settings.sampleRate}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      sampleRate: Number(e.target.value) as ExportSampleRate,
                    }))
                  }
                  className="w-full h-10 px-3 text-sm font-mono text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
                >
                  <option value={48000}>48,000 Hz (Video Standard)</option>
                  <option value={44100}>44,100 Hz (CD / Audio)</option>
                  <option value={24000}>24,000 Hz (Native Master)</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#9CA3AF]">
                  Channel Layout
                </span>
                <select
                  value={settings.channels}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      channels: Number(e.target.value) as 1 | 2,
                    }))
                  }
                  className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
                >
                  <option value={1}>Mono (Dialogue Standard)</option>
                  <option value={2}>Stereo (Dual-Mono)</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Loudness Normalization Target
              </span>
              <select
                value={settings.loudness}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    loudness: e.target.value as LoudnessTarget,
                  }))
                }
                className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
              >
                {LOUDNESS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-[#717A8C]">
                {
                  LOUDNESS_OPTIONS.find((o) => o.value === settings.loudness)
                    ?.detail
                }
              </p>
            </label>

            <div className="space-y-3 pt-1">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.applyVocalPolish}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      applyVocalPolish: e.target.checked,
                    }))
                  }
                  className="mt-0.5 accent-[#E59838]"
                />
                <div>
                  <div className="text-sm font-medium text-[#E5E7EB]">
                    Broadcast Vocal Polish Chain
                  </div>
                  <div className="text-xs text-[#8B93A3]">
                    Applies 80 Hz rumble high-pass filter, +1.8 dB presence
                    clarity at 3.2 kHz, and gentle broadcast dynamics leveling.
                  </div>
                </div>
              </label>

              <label className="flex items-center gap-3 cursor-pointer text-xs text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={settings.includeSubtitles}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      includeSubtitles: e.target.checked,
                    }))
                  }
                  className="accent-[#E59838]"
                />
                Include synced YouTube subtitles (.srt) in ZIP bundle
              </label>

              <label className="flex items-center gap-3 cursor-pointer text-xs text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={settings.includeCueSheet}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      includeCueSheet: e.target.checked,
                    }))
                  }
                  className="accent-[#E59838]"
                />
                Include NLE timecode edit cue sheet (.csv) in ZIP bundle
              </label>

              <label className="flex items-center gap-3 cursor-pointer text-xs text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={settings.includeCommercialMetadata}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      includeCommercialMetadata: e.target.checked,
                    }))
                  }
                  className="accent-[#E59838]"
                />
                Include commercial production &amp; synthetic source notes in cue sheet
              </label>
            </div>
          </div>
        </div>
      </section>

      <hr className="border-white/8" />

      {/* Per-Character Timecode-Aligned Stems Table */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              Timecode-Aligned Character Stems
            </h2>
            <p className="text-sm text-[#8B93A3] mt-0.5">
              Each character stem spans the exact episode runtime so you can
              drop every track into Premiere, DaVinci Resolve, or Final Cut
              aligned to the frame.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={timeline.length === 0}
              onClick={handleExportSrt}
              className="px-3 py-1.5 text-xs text-[#CBD5E1] bg-[#14171D] hover:bg-[#1E232D] border border-white/10 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <FileText className="w-3.5 h-3.5" />
              Export .SRT
            </button>
            <button
              type="button"
              disabled={timeline.length === 0}
              onClick={handleExportCueCsv}
              className="px-3 py-1.5 text-xs text-[#CBD5E1] bg-[#14171D] hover:bg-[#1E232D] border border-white/10 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <FileText className="w-3.5 h-3.5" />
              Export Cue CSV
            </button>
          </div>
        </div>

        {characterStemSummary.length > 0 ? (
          <div className="overflow-x-auto border border-white/8 rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 bg-[#12151B] text-xs font-medium text-[#8B93A3]">
                  <th className="py-2.5 px-4">Character Track</th>
                  <th className="py-2.5 px-4">Voice &amp; Accent</th>
                  <th className="py-2.5 px-4 text-right">Lines</th>
                  <th className="py-2.5 px-4 text-right">Speaking Time</th>
                  <th className="py-2.5 px-4 text-right">Stem Export</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-sm">
                {characterStemSummary.map(
                  ({ character, lineCount, speakingSec }) => (
                    <tr
                      key={character.id}
                      className="hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <CharacterAvatar character={character} size="sm" />
                          <div>
                            <div className="font-medium text-[#F1F3F5]">
                              {character.name}
                            </div>
                            <div className="text-xs text-[#717A8C]">
                              {character.role}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#9CA3AF]">
                        {character.baseVoice} ·{" "}
                        {character.accentRegion === "Custom Accent"
                          ? character.customAccent || "Custom Accent"
                          : character.accentRegion}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-[#D1D5DB] tabular-nums">
                        {lineCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-[#D1D5DB] tabular-nums">
                        {formatTimecode(speakingSec)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={Boolean(exportStatus)}
                          onClick={() => handleExportSingleStem(character)}
                          className="px-3 py-1.5 text-xs font-medium text-[#E5E7EB] bg-[#161920] hover:bg-[#222733] border border-white/10 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download Stem
                        </button>
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-[#717A8C] border border-white/8 rounded-lg">
            Synthesize dialogue lines to populate aligned character stems.
          </div>
        )}
      </section>

      <hr className="border-white/8" />

      {/* Commercial Production & YouTube Monetization Notes */}
      <section className="space-y-3 pb-4">
        <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
          Commercial Use &amp; YouTube Monetization
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs text-[#9CA3AF] leading-relaxed">
          <div className="space-y-1">
            <div className="font-medium text-[#E5E7EB]">
              Commercial Output Rights
            </div>
            <p>
              Audio synthesized through the Gemini API can be used in commercial
              projects, including monetized YouTube series, under Google&apos;s
              Gemini API Terms of Service. Google does not claim ownership over
              your generated audio outputs.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-medium text-[#E5E7EB]">
              Production Billing &amp; Privacy
            </div>
            <p>
              For commercial channels and higher rate limits, connect a
              billing-enabled (Paid Tier) Gemini API key in Settings &gt;
              Secrets, where prompts and generated content are not used to train
              Google models.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-medium text-[#E5E7EB]">
              YouTube &amp; Policy Compliance
            </div>
            <p>
              Avoid impersonating real individuals without consent under
              Google&apos;s Prohibited Use Policy, and review YouTube
              Studio&apos;s &ldquo;Altered or Synthetic Content&rdquo;
              disclosure checkbox if your series depicts realistic real-world
              events or people.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
