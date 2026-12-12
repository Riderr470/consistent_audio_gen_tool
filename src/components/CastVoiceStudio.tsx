import { useState } from "react";
import { Copy, Loader2, Play, Plus, Trash2, Volume2 } from "lucide-react";
import type {
  AgeRegister,
  AudioTakeMeta,
  CharacterProfile,
  EmotionPreset,
  PacePreset,
  PitchBias,
  VoiceGender,
} from "../types/studio";
import {
  ACCENT_PRESETS,
  CHARACTER_COLORS,
  EMOTION_PRESETS,
  PREBUILT_VOICES,
  TIMBRE_PRESETS,
  VOCAL_CUES,
  VOICE_ARCHETYPES,
  buildCharacterStylePrompt,
  describeAccentStrength,
  describeExpressiveness,
  describeIntensity,
  type VoiceArchetypePreset,
} from "../lib/voiceDesign";
import { slugifyFilename } from "../lib/audioEngine";
import { CharacterAvatar } from "./CharacterAvatar";
import { WaveformPlayer } from "./WaveformPlayer";

interface CastVoiceStudioProps {
  character: CharacterProfile;
  auditionTake?: AudioTakeMeta;
  isAuditioning: boolean;
  auditionError: string | null;
  canDelete: boolean;
  onUpdateCharacter: (updated: CharacterProfile) => void;
  onDuplicateCharacter: (character: CharacterProfile) => void;
  onDeleteCharacter: (characterId: string) => void;
  onAddFromArchetype: (preset: VoiceArchetypePreset) => void;
  onAuditionVoice: (
    character: CharacterProfile,
    text: string,
    emotion: EmotionPreset,
    intensity: number
  ) => void;
}

const AGE_REGISTERS: AgeRegister[] = [
  "Youthful",
  "Young Adult",
  "Adult",
  "Seasoned",
  "Elderly",
];

const PITCH_BIASES: PitchBias[] = [
  "Deep Bass",
  "Low",
  "Mid-Low",
  "Neutral",
  "Mid-High",
  "High",
];

const PACE_PRESETS: PacePreset[] = [
  "Deliberate",
  "Measured",
  "Conversational",
  "Brisk",
];

const GENDER_OPTIONS: VoiceGender[] = ["Male", "Female", "Neutral"];

export function CastVoiceStudio({
  character,
  auditionTake,
  isAuditioning,
  auditionError,
  canDelete,
  onUpdateCharacter,
  onDuplicateCharacter,
  onDeleteCharacter,
  onAddFromArchetype,
  onAuditionVoice,
}: CastVoiceStudioProps) {
  const [testEmotion, setTestEmotion] = useState<EmotionPreset>(
    character.defaultEmotion
  );
  const [testIntensity, setTestIntensity] = useState<number>(
    character.expressiveness <= 5 ? 1 : 3
  );
  const [voiceFilter, setVoiceFilter] = useState<"All" | "Male" | "Female">(
    character.voiceGender === "Female" ? "Female" : "Male"
  );
  const [lastCharId, setLastCharId] = useState<string>(character.id);

  if (character.id !== lastCharId) {
    setLastCharId(character.id);
    setTestEmotion(character.defaultEmotion);
    setTestIntensity(character.expressiveness <= 5 ? 1 : 3);
    setVoiceFilter(character.voiceGender === "Female" ? "Female" : "Male");
  }

  const updateField = <K extends keyof CharacterProfile>(
    key: K,
    value: CharacterProfile[K]
  ) => {
    onUpdateCharacter({ ...character, [key]: value });
  };

  const applyArchetypeToCurrent = (preset: VoiceArchetypePreset) => {
    onUpdateCharacter({
      ...character,
      ...preset.profile,
    });
    setTestEmotion(preset.profile.defaultEmotion);
    setTestIntensity(preset.profile.expressiveness <= 5 ? 1 : 3);
    setVoiceFilter(
      preset.profile.voiceGender === "Female" ? "Female" : "Male"
    );
  };

  const filteredVoices = PREBUILT_VOICES.filter((v) =>
    voiceFilter === "All" ? true : v.gender === voiceFilter
  );

  const maleCount = PREBUILT_VOICES.filter((v) => v.gender === "Male").length;
  const femaleCount = PREBUILT_VOICES.filter(
    (v) => v.gender === "Female"
  ).length;

  const compiledStyle = buildCharacterStylePrompt(character, {
    emotion: testEmotion,
    intensity: testIntensity,
    pace: "Normal",
  });

  const accentDisplay =
    character.accentRegion === "Custom Accent"
      ? character.customAccent?.trim() || "Custom Accent"
      : character.accentRegion;

  const insertCueInAudition = (token: string) => {
    const trimmed = character.auditionLine.trimEnd();
    const next = trimmed ? `${trimmed} ${token} ` : `${token} `;
    updateField("auditionLine", next);
  };

  const isFlatStoic = character.expressiveness <= 5;

  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-10 py-8 space-y-10">
      {/* Character Identity Header */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-8 border-b border-white/8">
        <div className="flex items-center gap-5 min-w-0">
          <CharacterAvatar character={character} size="lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={character.name}
                onChange={(e) => updateField("name", e.target.value)}
                aria-label="Character name"
                placeholder="Character Name"
                className="font-display text-2xl font-semibold text-[#F8FAFC] bg-transparent border-b border-transparent hover:border-white/15 focus:border-[#E59838] focus:outline-none pb-0.5 max-w-full"
              />
              <input
                type="text"
                value={character.role}
                onChange={(e) => updateField("role", e.target.value)}
                aria-label="Character series role"
                placeholder="Series Role"
                className="text-sm text-[#9CA3AF] bg-[#161920] border border-white/10 rounded-md px-2.5 py-1 focus:border-[#E59838] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
              <span>{character.voiceGender}</span>
              <span aria-hidden="true">·</span>
              <span>Base: {character.baseVoice}</span>
              <span aria-hidden="true">·</span>
              <span>{character.pitchBias}</span>
              <span aria-hidden="true">·</span>
              <span>{accentDisplay}</span>
              <span aria-hidden="true">·</span>
              <span>
                {isFlatStoic
                  ? "Zero Emotion (Flat)"
                  : `${character.expressiveness}% Expressive`}
              </span>
            </div>

            {/* Subtle color marker selector for waveforms & timeline tracks */}
            <div className="flex items-center gap-2 pt-1">
              <span className="text-xs text-[#717A8C]">Track Color</span>
              <div className="flex items-center gap-1.5">
                {CHARACTER_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => updateField("colorHex", hex)}
                    aria-label={`Set track color ${hex}`}
                    className={`w-4 h-4 rounded-sm transition-transform cursor-pointer ${
                      character.colorHex === hex
                        ? "ring-2 ring-white ring-offset-2 ring-offset-[#0D0F12] scale-110"
                        : "opacity-65 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onDuplicateCharacter(character)}
            className="px-3.5 py-2 text-xs font-medium text-[#D1D5DB] bg-[#161920] hover:bg-[#1E222B] border border-white/10 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Duplicate
          </button>
          {canDelete && (
            <button
              type="button"
              onClick={() => onDeleteCharacter(character.id)}
              className="px-3.5 py-2 text-xs font-medium text-[#E06C75] bg-[#161920] hover:bg-[#2A181B] border border-white/10 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove
            </button>
          )}
          <button
            type="button"
            disabled={isAuditioning || !character.auditionLine.trim()}
            onClick={() =>
              onAuditionVoice(
                character,
                character.auditionLine,
                testEmotion,
                testIntensity
              )
            }
            className="px-4 py-2 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {isAuditioning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            {isAuditioning ? "Synthesizing..." : "Audition Voice"}
          </button>
        </div>
      </section>

      {/* Quick Archetype Presets */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#F1F3F5]">
              Voice Archetype Presets
            </h2>
            <p className="text-xs text-[#8B93A3] mt-0.5">
              Apply a curated vocal template to {character.name}, or click + to
              add it as a new cast member.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {VOICE_ARCHETYPES.map((preset) => (
            <div
              key={preset.id}
              className="flex items-stretch rounded-lg bg-[#13161C] border border-white/8 hover:border-white/18 transition-colors overflow-hidden"
            >
              <button
                type="button"
                onClick={() => applyArchetypeToCurrent(preset)}
                className="flex-1 text-left px-3 py-2.5 cursor-pointer min-w-0"
              >
                <div className="text-xs font-semibold text-[#F1F3F5] truncate">
                  {preset.label}
                </div>
                <div className="text-[11px] text-[#7D8596] truncate mt-0.5">
                  {preset.profile.baseVoice} · {preset.profile.pitchBias}
                </div>
              </button>
              <button
                type="button"
                onClick={() => onAddFromArchetype(preset)}
                title={`Add "${preset.label}" as new cast character`}
                aria-label={`Add ${preset.label} as new cast character`}
                className="px-2.5 border-l border-white/8 text-[#8B93A3] hover:text-[#E59838] hover:bg-white/[0.04] flex items-center justify-center transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      <hr className="border-white/8" />

      {/* Section 1: Expanded 24-Voice Catalog */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              Base Voice Model ({PREBUILT_VOICES.length} Voices)
            </h2>
            <p className="text-sm text-[#8B93A3] mt-0.5">
              Choose from 14 distinct male and 10 female voices, then fine-tune
              register, flatness, and accent below.
            </p>
          </div>

          <div className="flex items-center p-0.5 bg-[#14171D] border border-white/10 rounded-lg self-start sm:self-auto">
            {(
              [
                { id: "Male", label: `Male (${maleCount})` },
                { id: "Female", label: `Female (${femaleCount})` },
                { id: "All", label: `All (${PREBUILT_VOICES.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setVoiceFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  voiceFilter === tab.id
                    ? "bg-[#232834] text-[#F8FAFC]"
                    : "text-[#8B93A3] hover:text-[#D1D5DB]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
          {filteredVoices.map((voice) => {
            const active = character.baseVoice === voice.name;
            return (
              <button
                key={voice.name}
                type="button"
                onClick={() =>
                  onUpdateCharacter({
                    ...character,
                    baseVoice: voice.name,
                    voiceGender: voice.gender,
                  })
                }
                className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? "bg-[#1A1F28] border-[#E59838] text-[#F8FAFC]"
                    : "bg-[#13161C] border-white/8 hover:border-white/18 text-[#D1D5DB]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-display text-sm font-semibold truncate">
                      {voice.name}
                    </span>
                    <span className="text-[11px] text-[#7D8596] shrink-0">
                      {voice.gender}
                    </span>
                  </div>
                  <Volume2
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? "text-[#E59838]" : "text-[#5C6475]"
                    }`}
                  />
                </div>
                <div className="text-xs text-[#B0B7C4] mt-1">
                  {voice.register}
                </div>
                <p className="text-[11px] text-[#717A8C] mt-1 leading-relaxed">
                  {voice.bestFor}
                </p>
              </button>
            );
          })}
        </div>

        {/* Vocal Texture, Register & Emotional Flatness Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9CA3AF]">
              Vocal Gender
            </span>
            <select
              value={character.voiceGender}
              onChange={(e) =>
                updateField("voiceGender", e.target.value as VoiceGender)
              }
              className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
            >
              {GENDER_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9CA3AF]">
              Pitch Register
            </span>
            <select
              value={character.pitchBias}
              onChange={(e) =>
                updateField("pitchBias", e.target.value as PitchBias)
              }
              className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
            >
              {PITCH_BIASES.map((bias) => (
                <option key={bias} value={bias}>
                  {bias}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9CA3AF]">
              Vocal Timbre
            </span>
            <select
              value={character.timbre}
              onChange={(e) => updateField("timbre", e.target.value)}
              className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
            >
              {TIMBRE_PRESETS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9CA3AF]">
              Age Register
            </span>
            <select
              value={character.ageRegister}
              onChange={(e) =>
                updateField("ageRegister", e.target.value as AgeRegister)
              }
              className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
            >
              {AGE_REGISTERS.map((age) => (
                <option key={age} value={age}>
                  {age}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9CA3AF]">
              Default Cadence
            </span>
            <select
              value={character.defaultPace}
              onChange={(e) =>
                updateField("defaultPace", e.target.value as PacePreset)
              }
              className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
            >
              {PACE_PRESETS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Emotional Expressiveness / Stoic Flatness Control */}
        <div className="pt-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[#9CA3AF]">
              Emotional Expressiveness (Slide to 0% for Stoic / Zero Emotion)
            </span>
            <span className="font-mono text-[#E59838] tabular-nums">
              {character.expressiveness}% ·{" "}
              {describeExpressiveness(character.expressiveness)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={character.expressiveness}
            onChange={(e) => {
              const val = Number(e.target.value);
              const nextDefaultEmotion: EmotionPreset =
                val <= 5
                  ? "Stoic & Emotionless (Flat)"
                  : character.defaultEmotion === "Stoic & Emotionless (Flat)"
                    ? "Neutral"
                    : character.defaultEmotion;
              onUpdateCharacter({
                ...character,
                expressiveness: val,
                defaultEmotion: nextDefaultEmotion,
              });
              if (val <= 5) {
                setTestEmotion("Stoic & Emotionless (Flat)");
                setTestIntensity(1);
              }
            }}
            className="w-full cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-[#6B7280] font-mono tabular-nums">
            <span>0% Zero Emotion (Flat Stoic)</span>
            <span>50% Controlled Studio</span>
            <span>100% Highly Expressive</span>
          </div>
        </div>
      </section>

      <hr className="border-white/8" />

      {/* Section 2: Customizable Accent & Regional Dialect */}
      <section className="space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
            Accent &amp; Regional Dialect
          </h2>
          <p className="text-sm text-[#8B93A3] mt-0.5">
            Dial in regional pronunciation, accent intensity, and signature
            speech habits.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Accent Region
              </span>
              <select
                value={character.accentRegion}
                onChange={(e) => updateField("accentRegion", e.target.value)}
                className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
              >
                {ACCENT_PRESETS.map((region) => (
                  <option key={region} value={region}>
                    {region}
                  </option>
                ))}
              </select>
            </label>

            {character.accentRegion === "Custom Accent" && (
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#9CA3AF]">
                  Custom Accent Description
                </span>
                <input
                  type="text"
                  value={character.customAccent || ""}
                  onChange={(e) => updateField("customAccent", e.target.value)}
                  placeholder="e.g., Welsh valley cadence, Brazilian Portuguese English, 1940s radio announcer"
                  className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
                />
              </label>
            )}

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#9CA3AF]">
                  Accent Strength
                </span>
                <span className="font-mono text-[#E59838] tabular-nums">
                  {character.accentStrength}% ·{" "}
                  {describeAccentStrength(character.accentStrength)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={character.accentStrength}
                onChange={(e) =>
                  updateField("accentStrength", Number(e.target.value))
                }
                className="w-full cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-[#6B7280] font-mono tabular-nums">
                <span>0% Neutral</span>
                <span>50% Natural</span>
                <span>100% Theatrical</span>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Pronunciation &amp; Dialect Notes
              </span>
              <input
                type="text"
                value={character.dialectNotes}
                onChange={(e) => updateField("dialectNotes", e.target.value)}
                placeholder="e.g., Non-rhotic vowels, crisp final Ts, flat monotone endings"
                className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Default Emotional Baseline
              </span>
              <select
                value={character.defaultEmotion}
                onChange={(e) => {
                  const val = e.target.value as EmotionPreset;
                  updateField("defaultEmotion", val);
                  setTestEmotion(val);
                }}
                className="w-full h-10 px-3 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
              >
                {EMOTION_PRESETS.map((em) => (
                  <option key={em} value={em}>
                    {em}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[#9CA3AF]">
            Locked Voice Bible (Applied Consistently Across Every Episode)
          </span>
          <textarea
            rows={2}
            value={character.voiceBible}
            onChange={(e) => updateField("voiceBible", e.target.value)}
            placeholder="Describe lasting vocal personality traits, mannerisms, and performance anchor..."
            className="w-full px-3.5 py-2.5 text-sm text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none resize-none leading-relaxed"
          />
        </label>
      </section>

      <hr className="border-white/8" />

      {/* Section 3: Emotional Range Audition Booth */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              Voice Audition &amp; Delivery Test
            </h2>
            <p className="text-sm text-[#8B93A3] mt-0.5">
              Test how {character.name} delivers lines before locking in your
              episode script.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-[#9CA3AF]">
              <span>Test Emotion</span>
              <select
                value={testEmotion}
                onChange={(e) =>
                  setTestEmotion(e.target.value as EmotionPreset)
                }
                className="h-9 px-2.5 text-xs text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none"
              >
                {EMOTION_PRESETS.map((em) => (
                  <option key={em} value={em}>
                    {em}
                  </option>
                ))}
              </select>
            </label>

            {!isFlatStoic && (
              <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
                <span>Intensity</span>
                <div className="flex items-center p-0.5 bg-[#14171D] border border-white/10 rounded-lg">
                  {[1, 2, 3, 4, 5].map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setTestIntensity(lvl)}
                      title={describeIntensity(lvl)}
                      className={`w-7 h-7 text-xs font-mono rounded-md transition-colors cursor-pointer ${
                        testIntensity === lvl
                          ? "bg-[#E59838] text-[#0D0F12] font-semibold"
                          : "text-[#9CA3AF] hover:text-[#F1F3F5]"
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <textarea
            rows={3}
            value={character.auditionLine}
            onChange={(e) => updateField("auditionLine", e.target.value)}
            placeholder="Write a test line for this character..."
            className="w-full px-4 py-3 text-[15px] text-[#F1F3F5] bg-[#14171D] border border-white/10 rounded-lg focus:border-[#E59838] focus:outline-none leading-relaxed"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-[#717A8C] mr-1">Insert Cue:</span>
              {VOCAL_CUES.slice(0, 4).map((cue) => (
                <button
                  key={cue.token}
                  type="button"
                  onClick={() => insertCueInAudition(cue.token)}
                  title={cue.hint}
                  className="px-2.5 py-1 text-xs font-mono text-[#CBD5E1] bg-[#161920] hover:bg-[#1F242E] border border-white/10 rounded-md transition-colors cursor-pointer"
                >
                  {cue.token}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={isAuditioning || !character.auditionLine.trim()}
              onClick={() =>
                onAuditionVoice(
                  character,
                  character.auditionLine,
                  testEmotion,
                  testIntensity
                )
              }
              className="px-4 py-2 text-xs font-semibold text-[#0D0F12] bg-[#E59838] hover:bg-[#F0A84C] rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isAuditioning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              {isAuditioning ? "Synthesizing Audition..." : "Run Audition Take"}
            </button>
          </div>
        </div>

        {/* Compiled Style Directive Preview */}
        <div className="p-3.5 rounded-lg bg-[#12151B] border border-white/8 space-y-1">
          <div className="text-xs font-medium text-[#717A8C]">
            Active Vocal Consistency Directive
          </div>
          <p className="font-mono text-xs text-[#B5BDCB] leading-relaxed">
            {compiledStyle}
          </p>
        </div>

        {auditionError && (
          <div className="p-3.5 rounded-lg bg-[#2A1618] border border-[#EF4444]/35 text-xs text-[#FCA5A5]">
            {auditionError}
          </div>
        )}

        {/* Latest Audition Waveform Playback */}
        {auditionTake ? (
          <div className="p-4 rounded-lg bg-[#14171D] border border-white/10 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9CA3AF]">
              <span>
                Latest Audition · {auditionTake.emotion}
                {!isFlatStoic ? ` · Intensity ${auditionTake.intensity}/5` : ""}
              </span>
              <span className="font-mono tabular-nums">
                {auditionTake.sampleRate / 1000} kHz WAV
              </span>
            </div>
            <WaveformPlayer
              takeId={auditionTake.id}
              peaks={auditionTake.peaks}
              durationSec={auditionTake.durationSec}
              accentColor={character.colorHex}
              downloadFilename={`${slugifyFilename(character.name)}_audition.wav`}
            />
          </div>
        ) : (
          <div className="p-5 rounded-lg border border-dashed border-white/12 text-center space-y-1">
            <p className="text-sm text-[#9CA3AF]">
              No audition take recorded for {character.name} yet.
            </p>
            <p className="text-xs text-[#6B7280]">
              Click Run Audition Take to hear this character&apos;s voice
              register, flatness, and accent.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
