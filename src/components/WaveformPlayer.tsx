import { useEffect, useRef, useState } from "react";
import { Download, Pause, Play } from "lucide-react";
import { formatTimecode, triggerBlobDownload } from "../lib/audioEngine";
import { loadAudioTakeBuffer } from "../lib/audioStorage";

interface WaveformPlayerProps {
  takeId: string;
  peaks: number[];
  durationSec: number;
  accentColor?: string;
  downloadFilename?: string;
  compact?: boolean;
}

export function WaveformPlayer({
  takeId,
  peaks,
  durationSec,
  accentColor = "#E59838",
  downloadFilename,
  compact = false,
}: WaveformPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cleanup audio element and object URL on take change or unmount
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setTotalDuration(durationSec);
    setError(null);

    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [takeId, durationSec]);

  const ensureAudioLoaded = async (): Promise<HTMLAudioElement | null> => {
    if (audioRef.current) return audioRef.current;
    setLoadingAudio(true);
    setError(null);
    try {
      const buffer = await loadAudioTakeBuffer(takeId);
      if (!buffer) {
        setError("Audio take not found in local storage.");
        return null;
      }
      const blob = new Blob([buffer], { type: "audio/wav" });
      const url = URL.createObjectURL(blob);
      objectUrlRef.current = url;

      const audio = new Audio(url);
      audio.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setTotalDuration(audio.duration);
        }
      });
      audio.addEventListener("ended", () => {
        setIsPlaying(false);
        setCurrentTime(0);
      });
      audioRef.current = audio;
      return audio;
    } catch {
      setError("Failed to decode audio take.");
      return null;
    } finally {
      setLoadingAudio(false);
    }
  };

  // Smooth playback progress ticker
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      if (audioRef.current) {
        setCurrentTime(audioRef.current.currentTime);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  // Draw waveform bars on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(120, Math.floor(rect.width));
    const height = Math.max(24, Math.floor(rect.height));

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const bars = peaks.length > 0 ? peaks : new Array(64).fill(0.15);
    const barGap = 2;
    const barWidth = Math.max(
      1.5,
      (width - barGap * (bars.length - 1)) / bars.length
    );
    const progressRatio =
      totalDuration > 0 ? Math.min(1, currentTime / totalDuration) : 0;

    for (let i = 0; i < bars.length; i++) {
      const x = i * (barWidth + barGap);
      const amp = Math.max(0.08, Math.min(1, bars[i]));
      const barHeight = Math.max(3, amp * (height - 6));
      const y = (height - barHeight) / 2;

      const barProgress = (i + 0.5) / bars.length;
      ctx.fillStyle =
        barProgress <= progressRatio ? accentColor : "rgba(148, 163, 184, 0.28)";

      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barHeight, 1.5);
      ctx.fill();
    }

    // Playhead cursor line
    if (progressRatio > 0 && progressRatio < 1) {
      const playheadX = progressRatio * width;
      ctx.fillStyle = "#F8FAFC";
      ctx.fillRect(playheadX - 0.75, 2, 1.5, height - 4);
    }
  }, [peaks, currentTime, totalDuration, accentColor]);

  const handleTogglePlay = async () => {
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
      return;
    }
    const audio = await ensureAudioLoaded();
    if (!audio) return;
    try {
      await audio.play();
      setIsPlaying(true);
    } catch {
      setError("Playback blocked by browser audio policy.");
    }
  };

  const handleSeek = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || totalDuration <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left) / rect.width)
    );
    const audio = await ensureAudioLoaded();
    if (!audio) return;
    const targetTime = ratio * (audio.duration || totalDuration);
    audio.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const handleDownloadWav = async () => {
    const buffer = await loadAudioTakeBuffer(takeId);
    if (!buffer) return;
    const blob = new Blob([buffer], { type: "audio/wav" });
    triggerBlobDownload(blob, downloadFilename || `take_${takeId}.wav`);
  };

  return (
    <div
      className={`flex items-center gap-3 w-full ${
        compact ? "py-1.5" : "py-2"
      }`}
    >
      <button
        type="button"
        onClick={handleTogglePlay}
        disabled={loadingAudio}
        aria-label={isPlaying ? "Pause audio take" : "Play audio take"}
        className="w-9 h-9 rounded-lg bg-[#1F242E] hover:bg-[#2A303D] border border-white/10 text-[#F1F3F5] flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50"
      >
        {isPlaying ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <canvas
          ref={canvasRef}
          onClick={handleSeek}
          className={`w-full cursor-pointer block ${
            compact ? "h-8" : "h-10"
          }`}
          title="Click to seek"
        />
        {error && <span className="text-xs text-[#EF4444]">{error}</span>}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <span className="font-mono text-xs text-[#9CA3AF] tabular-nums whitespace-nowrap">
          {formatTimecode(currentTime)} / {formatTimecode(totalDuration)}
        </span>
        {downloadFilename && (
          <button
            type="button"
            onClick={handleDownloadWav}
            aria-label="Download WAV clip"
            title="Download native WAV clip"
            className="w-8 h-8 rounded-lg hover:bg-white/8 text-[#9CA3AF] hover:text-[#F1F3F5] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
