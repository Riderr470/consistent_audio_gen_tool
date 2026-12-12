export type PrebuiltVoiceName =
  // Male voices
  | "Algieba"
  | "Schedar"
  | "Charon"
  | "Orus"
  | "Umbriel"
  | "Enceladus"
  | "Alnilam"
  | "Algenib"
  | "Fenrir"
  | "Iapetus"
  | "Rasalgethi"
  | "Zubenelgenubi"
  | "Sadaltager"
  | "Puck"
  // Female voices
  | "Kore"
  | "Zephyr"
  | "Aoede"
  | "Despina"
  | "Sulafat"
  | "Leda"
  | "Vindemiatrix"
  | "Gacrux"
  | "Erinome"
  | "Achernar";

export type VoiceGender = "Male" | "Female" | "Neutral";

export type AgeRegister =
  | "Youthful"
  | "Young Adult"
  | "Adult"
  | "Seasoned"
  | "Elderly";

export type PitchBias =
  | "Deep Bass"
  | "Low"
  | "Mid-Low"
  | "Neutral"
  | "Mid-High"
  | "High";

export type PacePreset =
  | "Deliberate"
  | "Measured"
  | "Conversational"
  | "Brisk";

export type EmotionPreset =
  | "Stoic & Emotionless (Flat)"
  | "Calm & Velvety"
  | "Cold & Detached"
  | "Deadpan Monotone"
  | "Neutral"
  | "Warm & Sincere"
  | "Commanding & Authoritative"
  | "Suspicious & Guarded"
  | "Whispered & Secretive"
  | "Excited & Hyped"
  | "Angry & Confrontational"
  | "Anxious & Urgent"
  | "Melancholic & Reflective"
  | "Sarcastic & Dry"
  | "Terrified & Shaken"
  | "Amused & Playful";

export interface CharacterProfile {
  id: string;
  name: string;
  role: string;
  avatarUrl?: string;
  avatarZoom?: boolean;
  colorHex: string;
  voiceGender: VoiceGender;
  baseVoice: PrebuiltVoiceName;
  ageRegister: AgeRegister;
  timbre: string;
  pitchBias: PitchBias;
  defaultPace: PacePreset;
  expressiveness: number; // 0 = Completely Emotionless / Flat Stoic, 100 = Highly Expressive
  accentRegion: string;
  customAccent?: string;
  accentStrength: number; // 0-100
  dialectNotes: string;
  voiceBible: string;
  defaultEmotion: EmotionPreset;
  auditionLine: string;
  auditionTakeId?: string;
}

export interface AudioTakeMeta {
  id: string;
  createdAt: number;
  durationSec: number;
  sampleRate: number;
  peaks: number[];
  styleSnapshot: string;
  model: string;
  emotion: EmotionPreset;
  intensity: number;
  label: string;
}

export interface ScriptLine {
  id: string;
  characterId: string;
  text: string;
  emotion: EmotionPreset;
  intensity: number; // 1 to 5
  pace: "Slow" | "Normal" | "Fast";
  deliveryNote: string;
  activeTakeId?: string;
  takeIds: string[];
}

export interface DualSceneRecord {
  id: string;
  title: string;
  speakerAId: string;
  speakerBId: string;
  lineIds: string[];
  scriptText?: string;
  turnCount?: number;
  charCount?: number;
  takeId?: string;
  createdAt: number;
}

export interface SeparatedCue {
  orderIndex: number;
  text: string;
}

export interface CharacterBatchTrack {
  id: string;
  detectedName: string;
  characterId: string;
  voiceName: PrebuiltVoiceName;
  strictVoiceLock: boolean;
  formattedText: string;
  cues: SeparatedCue[];
  takeId?: string;
  lastModel?: string;
}

export interface Episode {
  id: string;
  number: number;
  title: string;
  synopsis: string;
  gapSeconds: number;
  lines: ScriptLine[];
  dualScenes: DualSceneRecord[];
  fullScriptTitle?: string;
  fullScriptText?: string;
  fullScriptSpeakerAId?: string;
  fullScriptSpeakerBId?: string;
  rawImportScript?: string;
  characterBatches?: CharacterBatchTrack[];
}

export type ExportFormat = "wav-24" | "wav-32f" | "wav-16" | "aiff-24";
export type ExportSampleRate = 48000 | 44100 | 24000;
export type LoudnessTarget = "youtube-14" | "podcast-16" | "peak-1" | "raw";

export interface ExportSettings {
  format: ExportFormat;
  sampleRate: ExportSampleRate;
  channels: 1 | 2;
  loudness: LoudnessTarget;
  applyVocalPolish: boolean;
  gapSeconds: number;
  includeSubtitles: boolean;
  includeCueSheet: boolean;
  includeCommercialMetadata: boolean;
}

export interface StudioProjectState {
  seriesTitle: string;
  characters: CharacterProfile[];
  episodes: Episode[];
  takesMeta: Record<string, AudioTakeMeta>;
}
