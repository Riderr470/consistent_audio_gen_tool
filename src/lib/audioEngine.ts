import JSZip from "jszip";
import type {
  CharacterProfile,
  Episode,
  ExportFormat,
  ExportSettings,
  LoudnessTarget,
} from "../types/studio";

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

let sharedDecodeContext: AudioContext | null = null;
function getDecodeContext(): AudioContext {
  if (!sharedDecodeContext || sharedDecodeContext.state === "closed") {
    sharedDecodeContext = new AudioContext();
  }
  return sharedDecodeContext;
}

export async function decodeAudioBuffer(
  arrayBuffer: ArrayBuffer
): Promise<AudioBuffer> {
  const ctx = getDecodeContext();
  return ctx.decodeAudioData(arrayBuffer.slice(0));
}

export function extractWaveformPeaks(
  buffer: AudioBuffer,
  barCount = 80
): number[] {
  const channel = buffer.getChannelData(0);
  const totalSamples = channel.length;
  if (totalSamples === 0) {
    return new Array(barCount).fill(0.05);
  }
  const blockSize = Math.max(1, Math.floor(totalSamples / barCount));
  const peaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(totalSamples, start + blockSize);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(channel[j]);
      if (abs > peak) peak = abs;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.06, Math.min(1, p / maxPeak)));
}

export interface LoudnessMetrics {
  approxLufs: number;
  peakDbfs: number;
  durationSec: number;
}

export function analyzeAudioBuffer(buffer: AudioBuffer): LoudnessMetrics {
  const len = buffer.length;
  if (len === 0) {
    return { approxLufs: -70, peakDbfs: -70, durationSec: 0 };
  }
  let sumSq = 0;
  let peak = 0;
  const channels = buffer.numberOfChannels;

  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const v = data[i];
      const abs = Math.abs(v);
      if (abs > peak) peak = abs;
      sumSq += v * v;
    }
  }

  const rms = Math.sqrt(sumSq / (len * channels));
  // Standard speech RMS-to-LUFS approximation (-0.691 dB K-weighting offset)
  const approxLufs =
    rms > 1e-6 ? Math.max(-70, 20 * Math.log10(rms) - 0.691) : -70;
  const peakDbfs = peak > 1e-6 ? 20 * Math.log10(peak) : -70;

  return {
    approxLufs,
    peakDbfs,
    durationSec: buffer.duration,
  };
}

function applyLoudnessGainInPlace(
  buffer: AudioBuffer,
  target: LoudnessTarget
): void {
  if (target === "raw") return;

  const metrics = analyzeAudioBuffer(buffer);
  let gainDb = 0;

  if (target === "youtube-14") {
    gainDb = -14 - metrics.approxLufs;
  } else if (target === "podcast-16") {
    gainDb = -16 - metrics.approxLufs;
  } else if (target === "peak-1") {
    gainDb = -1 - metrics.peakDbfs;
  }

  // Clamp gain boost to avoid elevating noise floor excessively
  gainDb = Math.max(-18, Math.min(18, gainDb));

  // Protect true peak at -1.0 dBFS ceiling
  const projectedPeak = metrics.peakDbfs + gainDb;
  if (projectedPeak > -1.0) {
    gainDb -= projectedPeak - -1.0;
  }

  const linearGain = Math.pow(10, gainDb / 20);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const scaled = data[i] * linearGain;
      // Gentle soft clip safety above 0.96
      if (scaled > 0.96) {
        data[i] = 0.96 + Math.tanh((scaled - 0.96) * 4) * 0.035;
      } else if (scaled < -0.96) {
        data[i] = -0.96 + Math.tanh((scaled + 0.96) * 4) * 0.035;
      } else {
        data[i] = scaled;
      }
    }
  }
}

/**
 * Renders an AudioBuffer offline to target sample rate, channel count,
 * optional broadcast vocal polish (80Hz HPF + 3.2kHz clarity shelf + soft compressor),
 * and target loudness normalization.
 */
export async function processAudioForPostProduction(
  source: AudioBuffer,
  settings: Pick<
    ExportSettings,
    "sampleRate" | "channels" | "loudness" | "applyVocalPolish"
  >
): Promise<AudioBuffer> {
  const targetLength = Math.max(
    1,
    Math.ceil(source.duration * settings.sampleRate)
  );
  const offline = new OfflineAudioContext(
    settings.channels,
    targetLength,
    settings.sampleRate
  );

  const srcNode = offline.createBufferSource();
  srcNode.buffer = source;

  let chainEnd: AudioNode = srcNode;

  if (settings.applyVocalPolish) {
    // 1. High-pass filter at 80Hz to strip sub-rumble before video mix
    const hpf = offline.createBiquadFilter();
    hpf.type = "highpass";
    hpf.frequency.value = 80;
    hpf.Q.value = 0.707;

    // 2. Subtle vocal presence boost at 3.2kHz (+1.8dB) for YouTube dialogue cut-through
    const presence = offline.createBiquadFilter();
    presence.type = "peaking";
    presence.frequency.value = 3200;
    presence.Q.value = 1.1;
    presence.gain.value = 1.8;

    // 3. Gentle broadcast dynamics leveling
    const compressor = offline.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 18;
    compressor.ratio.value = 2.6;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.14;

    chainEnd.connect(hpf);
    hpf.connect(presence);
    presence.connect(compressor);
    chainEnd = compressor;
  }

  chainEnd.connect(offline.destination);
  srcNode.start(0);

  const rendered = await offline.startRendering();
  applyLoudnessGainInPlace(rendered, settings.loudness);
  return rendered;
}

export interface TimelineClip {
  lineId: string;
  characterId: string;
  characterName: string;
  text: string;
  emotion: string;
  buffer: AudioBuffer;
  startSec: number;
  endSec: number;
}

/**
 * Stitches ordered episode line clips into one seamless master AudioBuffer
 * with configurable inter-line pause duration.
 */
export async function stitchEpisodeTimeline(
  clips: Array<{
    lineId: string;
    characterId: string;
    characterName: string;
    text: string;
    emotion: string;
    buffer: AudioBuffer;
  }>,
  gapSeconds: number,
  sampleRate: number,
  channels: 1 | 2
): Promise<{ masterBuffer: AudioBuffer; timeline: TimelineClip[] }> {
  const timeline: TimelineClip[] = [];
  let cursor = 0;

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const startSec = cursor;
    const endSec = startSec + clip.buffer.duration;
    timeline.push({
      ...clip,
      startSec,
      endSec,
    });
    cursor = endSec + (i < clips.length - 1 ? gapSeconds : 0.15);
  }

  const totalSamples = Math.max(1, Math.ceil(cursor * sampleRate));
  const offline = new OfflineAudioContext(channels, totalSamples, sampleRate);

  for (const item of timeline) {
    const src = offline.createBufferSource();
    src.buffer = item.buffer;
    src.connect(offline.destination);
    src.start(item.startSec);
  }

  const masterBuffer = await offline.startRendering();
  return { masterBuffer, timeline };
}

/**
 * Renders a timecode-aligned isolated stem for a single character across the entire episode duration.
 * Video editors drop all character stems onto separate tracks in Premiere / DaVinci / FCP and everything aligns frame-accurately.
 */
export async function renderCharacterAlignedStem(
  characterId: string,
  timeline: TimelineClip[],
  totalDurationSec: number,
  settings: ExportSettings
): Promise<AudioBuffer> {
  const totalSamples = Math.max(
    1,
    Math.ceil(totalDurationSec * settings.sampleRate)
  );
  const offline = new OfflineAudioContext(
    settings.channels,
    totalSamples,
    settings.sampleRate
  );

  for (const clip of timeline) {
    if (clip.characterId !== characterId) continue;
    const src = offline.createBufferSource();
    src.buffer = clip.buffer;
    src.connect(offline.destination);
    src.start(clip.startSec);
  }

  const rawStem = await offline.startRendering();
  return processAudioForPostProduction(rawStem, settings);
}

// ============================================================
// Pure Binary Post-Production Encoders (WAV 16 / 24 / 32f & AIFF 24)
// ============================================================

function writeAscii(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function encodeWav(
  buffer: AudioBuffer,
  bitDepth: 16 | 24 | 32
): ArrayBuffer {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const isFloat = bitDepth === 32;

  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, isFloat ? 3 : 1, true); // 3 = IEEE Float, 1 = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      if (bitDepth === 16) {
        const s = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        view.setInt16(offset, Math.round(s), true);
        offset += 2;
      } else if (bitDepth === 24) {
        const s = Math.round(
          sample < 0 ? sample * 0x800000 : sample * 0x7fffff
        );
        view.setUint8(offset, s & 0xff);
        view.setUint8(offset + 1, (s >> 8) & 0xff);
        view.setUint8(offset + 2, (s >> 16) & 0xff);
        offset += 3;
      } else {
        view.setFloat32(offset, sample, true);
        offset += 4;
      }
    }
  }

  return out;
}

// IEEE 754 80-bit extended float encoder for AIFF COMM chunk sample rate
function writeExtended80(view: DataView, offset: number, value: number) {
  let sign = 0;
  let v = value;
  if (v < 0) {
    sign = 0x8000;
    v = -v;
  }
  if (v === 0) {
    for (let i = 0; i < 10; i++) view.setUint8(offset + i, 0);
    return;
  }
  const exp = Math.floor(Math.log2(v));
  const biasedExp = exp + 16383;
  const norm = v / Math.pow(2, exp);
  const hiMantissa = Math.floor(norm * 0x80000000);
  const loMantissa = Math.floor(
    (norm * 0x80000000 - hiMantissa) * 0x100000000
  );

  view.setUint16(offset, sign | (biasedExp & 0x7fff), false);
  view.setUint32(offset + 2, hiMantissa >>> 0, false);
  view.setUint32(offset + 6, loMantissa >>> 0, false);
}

/**
 * Encodes uncompressed 24-bit Big-Endian AIFF (native for Final Cut Pro / Logic Pro).
 */
export function encodeAiff24(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 3;
  const soundDataSize = numFrames * numChannels * bytesPerSample;
  const ssndChunkSize = 8 + soundDataSize;
  const commChunkSize = 18;
  const formSize = 4 + (8 + commChunkSize) + (8 + ssndChunkSize);

  const out = new ArrayBuffer(8 + formSize);
  const view = new DataView(out);

  writeAscii(view, 0, "FORM");
  view.setUint32(4, formSize, false);
  writeAscii(view, 8, "AIFF");

  // COMM chunk
  writeAscii(view, 12, "COMM");
  view.setUint32(16, commChunkSize, false);
  view.setUint16(20, numChannels, false);
  view.setUint32(22, numFrames, false);
  view.setUint16(26, 24, false);
  writeExtended80(view, 28, sampleRate);

  // SSND chunk
  writeAscii(view, 38, "SSND");
  view.setUint32(42, ssndChunkSize, false);
  view.setUint32(46, 0, false); // offset
  view.setUint32(50, 0, false); // blockSize

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 54;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      const s = Math.round(sample < 0 ? sample * 0x800000 : sample * 0x7fffff);
      // Big-endian 24-bit signed integer
      view.setUint8(offset, (s >> 16) & 0xff);
      view.setUint8(offset + 1, (s >> 8) & 0xff);
      view.setUint8(offset + 2, s & 0xff);
      offset += 3;
    }
  }

  return out;
}

export function encodeAudioBuffer(
  buffer: AudioBuffer,
  format: ExportFormat
): { blob: Blob; ext: string } {
  if (format === "aiff-24") {
    const ab = encodeAiff24(buffer);
    return { blob: new Blob([ab], { type: "audio/aiff" }), ext: "aiff" };
  }
  const bitDepth = format === "wav-16" ? 16 : format === "wav-32f" ? 32 : 24;
  const ab = encodeWav(buffer, bitDepth);
  return { blob: new Blob([ab], { type: "audio/wav" }), ext: "wav" };
}

// ============================================================
// Subtitles (SRT) & Video Post-Production Cue Sheet (CSV)
// ============================================================

function formatSrtTime(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const hrs = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function formatTimecode(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const mins = Math.floor(totalMs / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const tenths = Math.floor((totalMs % 1000) / 100);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

function cleanCueTagsForSubtitle(text: string): string {
  return text
    .replace(/<(breath|laugh|gasp|sigh)>/gi, "")
    .replace(/\|([^|]+)\|/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function generateSrtSubtitles(timeline: TimelineClip[]): string {
  return timeline
    .map((clip, idx) => {
      const cleanText = cleanCueTagsForSubtitle(clip.text);
      return `${idx + 1}\n${formatSrtTime(clip.startSec)} --> ${formatSrtTime(clip.endSec)}\n${clip.characterName}: ${cleanText}\n`;
    })
    .join("\n");
}

export function generateCueSheetCsv(
  episode: Episode,
  timeline: TimelineClip[],
  includeCommercialMetadata = true
): string {
  const header = includeCommercialMetadata
    ? "Cue,Episode,Character,Start_Sec,End_Sec,Duration_Sec,Emotion,Audio_Source,Commercial_Use_Notes,Dialogue"
    : "Cue,Episode,Character,Start_Sec,End_Sec,Duration_Sec,Emotion,Dialogue";
  const rows = timeline.map((clip, i) => {
    const escapedText = `"${clip.text.replace(/"/g, '""')}"`;
    const escapedChar = `"${clip.characterName.replace(/"/g, '""')}"`;
    const escapedEmotion = `"${clip.emotion.replace(/"/g, '""')}"`;
    const baseCols = [
      String(i + 1).padStart(2, "0"),
      `EP${String(episode.number).padStart(2, "0")}`,
      escapedChar,
      clip.startSec.toFixed(3),
      clip.endSec.toFixed(3),
      (clip.endSec - clip.startSec).toFixed(3),
      escapedEmotion,
    ];
    if (includeCommercialMetadata) {
      baseCols.push(
        `"Synthetic AI Voice (Gemini TTS API)"`,
        `"Commercial YouTube production track - verify Paid API Terms & YouTube synthetic disclosure if applicable"`
      );
    }
    baseCols.push(escapedText);
    return baseCols.join(",");
  });
  return [header, ...rows].join("\n");
}

export function slugifyFilename(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "untitled"
  );
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Packages the complete post-production delivery folder into a ZIP:
 * - Master Episode Mix (selected bit depth / sample rate / loudness)
 * - Timecode-aligned individual Character Stems (frame-locked for Premiere/DaVinci/FCP)
 * - Individual trimmed dialogue clips folder
 * - YouTube SRT subtitle file + Post-production Cue Sheet CSV
 */
export async function buildPostProductionBundleZip(
  episode: Episode,
  characters: CharacterProfile[],
  timeline: TimelineClip[],
  masterBuffer: AudioBuffer,
  settings: ExportSettings,
  onProgress?: (label: string) => void
): Promise<Blob> {
  const zip = new JSZip();
  const epSlug = `ep${String(episode.number).padStart(2, "0")}_${slugifyFilename(episode.title)}`;

  onProgress?.("Encoding master mix...");
  const processedMaster = await processAudioForPostProduction(
    masterBuffer,
    settings
  );
  const masterEncoded = encodeAudioBuffer(processedMaster, settings.format);
  zip.file(
    `${epSlug}_MASTER_${settings.sampleRate / 1000}kHz.${masterEncoded.ext}`,
    masterEncoded.blob
  );

  // Per-character aligned stems
  const presentCharIds = Array.from(
    new Set(timeline.map((t) => t.characterId))
  );
  const stemsFolder = zip.folder("character_stems");
  for (const charId of presentCharIds) {
    const char = characters.find((c) => c.id === charId);
    const charName = char ? char.name : charId;
    onProgress?.(`Rendering aligned stem for ${charName}...`);
    const stemBuffer = await renderCharacterAlignedStem(
      charId,
      timeline,
      masterBuffer.duration,
      settings
    );
    const stemEncoded = encodeAudioBuffer(stemBuffer, settings.format);
    stemsFolder?.file(
      `${epSlug}_STEM_${slugifyFilename(charName)}.${stemEncoded.ext}`,
      stemEncoded.blob
    );
  }

  // Individual clips folder
  const clipsFolder = zip.folder("individual_lines");
  for (let i = 0; i < timeline.length; i++) {
    const clip = timeline[i];
    onProgress?.(
      `Processing line ${i + 1} of ${timeline.length} (${clip.characterName})...`
    );
    const processedClip = await processAudioForPostProduction(
      clip.buffer,
      settings
    );
    const clipEncoded = encodeAudioBuffer(processedClip, settings.format);
    clipsFolder?.file(
      `${String(i + 1).padStart(2, "0")}_${slugifyFilename(clip.characterName)}.${clipEncoded.ext}`,
      clipEncoded.blob
    );
  }

  if (settings.includeSubtitles) {
    zip.file(`${epSlug}_captions.srt`, generateSrtSubtitles(timeline));
  }
  if (settings.includeCueSheet) {
    zip.file(
      `${epSlug}_edit_cue_sheet.csv`,
      generateCueSheetCsv(episode, timeline, settings.includeCommercialMetadata)
    );
  }

  onProgress?.("Compressing post-production bundle...");
  return zip.generateAsync({ type: "blob" });
}
