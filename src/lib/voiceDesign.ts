import type {
  CharacterProfile,
  EmotionPreset,
  Episode,
  PrebuiltVoiceName,
  VoiceGender,
} from "../types/studio";

export interface PrebuiltVoiceInfo {
  name: PrebuiltVoiceName;
  gender: "Male" | "Female";
  register: string;
  character: string;
  bestFor: string;
}

export const PREBUILT_VOICES: PrebuiltVoiceInfo[] = [
  // Male Voices (14)
  {
    name: "Algieba",
    gender: "Male",
    register: "Smooth Deep Baritone",
    character: "Silky, velvety low resonance with effortless composure",
    bestFor: "Smooth deep narration, luxury essays, late-night storytelling",
  },
  {
    name: "Schedar",
    gender: "Male",
    register: "Even Stoic Mid-Low",
    character: "Flat, steady, uninflected delivery with minimal pitch drift",
    bestFor: "Stoic emotionless characters, tactical analysts, cold deadpan",
  },
  {
    name: "Charon",
    gender: "Male",
    register: "Deep Authoritative Bass",
    character: "Resonant, grounded, commanding studio weight",
    bestFor: "Documentary narrators, seasoned leads, deep gravitas",
  },
  {
    name: "Orus",
    gender: "Male",
    register: "Firm Deep Baritone",
    character: "Focused, crisp, disciplined low-register voice",
    bestFor: "Stoic leaders, serious thrillers, direct commentary",
  },
  {
    name: "Umbriel",
    gender: "Male",
    register: "Smooth Relaxed Baritone",
    character: "Warm, mellow, unhurried smooth vocal tone",
    bestFor: "Chill video essays, smooth hosts, calm dialogue",
  },
  {
    name: "Enceladus",
    gender: "Male",
    register: "Low Breathy Baritone",
    character: "Intimate, close-mic, soft-edged deep tone",
    bestFor: "Noir monologues, atmospheric horror, introspective leads",
  },
  {
    name: "Iapetus",
    gender: "Male",
    register: "Clear Analytical Male",
    character: "Clean, matter-of-fact, emotionally restrained clarity",
    bestFor: "Stoic specialists, deadpan investigators, technical scripts",
  },
  {
    name: "Alnilam",
    gender: "Male",
    register: "Deep Firm Baritone",
    character: "Strong, steady, decisive vocal projection",
    bestFor: "Commanders, corporate antagonists, serious trailers",
  },
  {
    name: "Algenib",
    gender: "Male",
    register: "Gravelly Low Male",
    character: "Weathered, textured, raspy cinematic edge",
    bestFor: "Hardened veterans, rough anti-heroes, gritty drama",
  },
  {
    name: "Fenrir",
    gender: "Male",
    register: "Intense Textured Male",
    character: "Forceful, dramatic, heavy emotional punch",
    bestFor: "Antagonists, intense confrontations, action scenes",
  },
  {
    name: "Rasalgethi",
    gender: "Male",
    register: "Measured Clinical Male",
    character: "Cool, articulate, unhurried dry precision",
    bestFor: "Emotionless AI personas, stoic scientists, narrators",
  },
  {
    name: "Zubenelgenubi",
    gender: "Male",
    register: "Low Casual Male",
    character: "Grounded, laid-back, natural conversational bass",
    bestFor: "Relaxed YouTube commentary, dry sidekicks",
  },
  {
    name: "Sadaltager",
    gender: "Male",
    register: "Knowledgeable Tenor-Baritone",
    character: "Assured, poised, informative studio delivery",
    bestFor: "Explainers, historical channels, podcast hosts",
  },
  {
    name: "Puck",
    gender: "Male",
    register: "Agile Expressive Tenor",
    character: "Quick-witted, lively, wide dynamic range",
    bestFor: "Energetic hosts, witty banter, comedic timing",
  },

  // Female Voices (10)
  {
    name: "Kore",
    gender: "Female",
    register: "Clear Firm Alto",
    character: "Crisp, poised, articulate with steady authority",
    bestFor: "Leads, investigators, documentary hosts",
  },
  {
    name: "Despina",
    gender: "Female",
    register: "Smooth Velvet Alto",
    character: "Polished, fluid, warm studio tone",
    bestFor: "Smooth narration, prestige storytelling",
  },
  {
    name: "Sulafat",
    gender: "Female",
    register: "Warm Expressive Alto",
    character: "Rich, grounded, empathetic natural cadence",
    bestFor: "Emotional drama, intimate video essays",
  },
  {
    name: "Gacrux",
    gender: "Female",
    register: "Mature Contralto",
    character: "Deep, seasoned, commanding female voice",
    bestFor: "Mentors, directors, dramatic leads",
  },
  {
    name: "Erinome",
    gender: "Female",
    register: "Clear Neutral Alto",
    character: "Clean, restrained, objective precision",
    bestFor: "Stoic analysts, clinical narrators",
  },
  {
    name: "Zephyr",
    gender: "Female",
    register: "Bright Nimble Soprano",
    character: "Airy, responsive, quick emotional shifts",
    bestFor: "Young leads, dynamic storytellers",
  },
  {
    name: "Aoede",
    gender: "Female",
    register: "Breezy Conversational",
    character: "Natural, effortless, engaging rhythm",
    bestFor: "Casual commentary, co-hosts",
  },
  {
    name: "Vindemiatrix",
    gender: "Female",
    register: "Gentle Soft Alto",
    character: "Calm, hushed, reflective poise",
    bestFor: "Quiet emotional scenes, narration",
  },
  {
    name: "Achernar",
    gender: "Female",
    register: "Soft Intimate Tone",
    character: "Delicate, understated, close-mic warmth",
    bestFor: "Inner monologues, subtle drama",
  },
  {
    name: "Leda",
    gender: "Female",
    register: "Youthful Bright Voice",
    character: "Fresh, spirited, crisp diction",
    bestFor: "Younger cast members, energetic dialogue",
  },
];

export const ACCENT_PRESETS: string[] = [
  "General American",
  "British Received Pronunciation (RP)",
  "East London / Cockney",
  "Scottish Highlands",
  "Irish (Dublin)",
  "Australian (General)",
  "Southern American (Georgia)",
  "New York (Brooklyn)",
  "Mid-Atlantic Classic",
  "French-accented English",
  "Nordic / Scandinavian English",
  "German-accented English",
  "Spanish-accented English",
  "Italian-accented English",
  "Japanese-accented English",
  "Indian English",
  "Custom Accent",
];

export const TIMBRE_PRESETS: string[] = [
  "Silky, Deep & Resonant",
  "Cold, Flat & Clinical",
  "Stoic & Uninflected",
  "Smooth Radio Baritone",
  "Sub-Bass Documentary",
  "Warm & Velvet",
  "Crisp & Articulate",
  "Gravelly & Weathered",
  "Deep & Resonant",
  "Dry & Deadpan",
  "Smoky & Dramatic",
  "Bright & Energetic",
  "Airy & Intimate",
  "Hushed & Close-Mic",
];

export const EMOTION_PRESETS: EmotionPreset[] = [
  "Stoic & Emotionless (Flat)",
  "Calm & Velvety",
  "Cold & Detached",
  "Deadpan Monotone",
  "Neutral",
  "Warm & Sincere",
  "Commanding & Authoritative",
  "Suspicious & Guarded",
  "Whispered & Secretive",
  "Excited & Hyped",
  "Angry & Confrontational",
  "Anxious & Urgent",
  "Melancholic & Reflective",
  "Sarcastic & Dry",
  "Terrified & Shaken",
  "Amused & Playful",
];

export const VOCAL_CUES: Array<{ token: string; label: string; hint: string }> = [
  { token: "<breath>", label: "Breath", hint: "Natural inhale pause" },
  { token: "<laugh>", label: "Laugh", hint: "Organic chuckle or laugh" },
  { token: "<gasp>", label: "Gasp", hint: "Sharp intake of shock" },
  { token: "<sigh>", label: "Sigh", hint: "Exhale of relief or fatigue" },
  { token: "|yeah|", label: "Backchannel: yeah", hint: "Conversational overlap" },
  { token: "|mhm|", label: "Backchannel: mhm", hint: "Listening affirmation" },
];

export const CHARACTER_COLORS = [
  "#E59838",
  "#4E9AF1",
  "#34C38F",
  "#E06C75",
  "#A78BFA",
  "#38BDF8",
  "#F472B6",
  "#FB923C",
];

export interface VoiceArchetypePreset {
  id: string;
  label: string;
  summary: string;
  profile: Omit<CharacterProfile, "id" | "name" | "role" | "colorHex" | "avatarUrl" | "avatarZoom" | "auditionTakeId">;
  defaultName: string;
  defaultRole: string;
}

export const VOICE_ARCHETYPES: VoiceArchetypePreset[] = [
  {
    id: "smooth-deep-male",
    label: "Smooth Deep Male",
    summary: "Velvety bass-baritone · Algieba · Rich & Composed",
    defaultName: "Julian Vance",
    defaultRole: "Smooth Deep Narrator",
    profile: {
      voiceGender: "Male",
      baseVoice: "Algieba",
      ageRegister: "Seasoned",
      timbre: "Silky, Deep & Resonant",
      pitchBias: "Deep Bass",
      defaultPace: "Measured",
      expressiveness: 45,
      accentRegion: "General American",
      accentStrength: 20,
      dialectNotes: "Effortless low-end resonance, smooth legato phrasing, rich studio warmth",
      voiceBible:
        "Deep, velvety smooth male voice with calm confidence and intimate broadcast clarity; zero harshness or rushing",
      defaultEmotion: "Calm & Velvety",
      auditionLine:
        "Every empire leaves two histories behind. <breath> The one carved into marble for the crowds, and the quieter truth kept in the dark.",
    },
  },
  {
    id: "stoic-emotionless-male",
    label: "Stoic Emotionless Male",
    summary: "Zero-emotion flat deadpan · Schedar · Clinical & Detached",
    defaultName: "Kaelen Mercer",
    defaultRole: "Stoic Specialist",
    profile: {
      voiceGender: "Male",
      baseVoice: "Schedar",
      ageRegister: "Adult",
      timbre: "Cold, Flat & Clinical",
      pitchBias: "Mid-Low",
      defaultPace: "Deliberate",
      expressiveness: 0,
      accentRegion: "General American",
      accentStrength: 15,
      dialectNotes: "Completely flat pitch contour, clipped unhurried cadence, zero vocal warmth or excitement",
      voiceBible:
        "Strictly stoic, completely emotionless male voice; absolute deadpan monotone, detached, unfazed, zero dramatic inflection",
      defaultEmotion: "Stoic & Emotionless (Flat)",
      auditionLine:
        "The perimeter failed at zero-two-hundred. Panic changes nothing. State the facts and proceed to the secondary corridor.",
    },
  },
  {
    id: "gravelly-deep-male",
    label: "Gravelly Thriller Male",
    summary: "Weathered raspy low male · Algenib · Cinematic Weight",
    defaultName: "Captain Soren Lind",
    defaultRole: "Veteran Antagonist",
    profile: {
      voiceGender: "Male",
      baseVoice: "Algenib",
      ageRegister: "Seasoned",
      timbre: "Gravelly & Weathered",
      pitchBias: "Low",
      defaultPace: "Deliberate",
      expressiveness: 55,
      accentRegion: "Nordic / Scandinavian English",
      accentStrength: 65,
      dialectNotes: "Textured low rasp, clipped pauses between phrases",
      voiceBible:
        "Hardened, gravelly male voice carrying quiet threat and decades of experience",
      defaultEmotion: "Commanding & Authoritative",
      auditionLine:
        "Turn off your recorder. <breath> Some signals were buried at sea for a reason.",
    },
  },
  {
    id: "british-deep-narrator",
    label: "British Deep Essayist",
    summary: "Deep RP baritone · Charon · Documentary Clarity",
    defaultName: "Arthur Vance",
    defaultRole: "Documentary Host",
    profile: {
      voiceGender: "Male",
      baseVoice: "Charon",
      ageRegister: "Seasoned",
      timbre: "Sub-Bass Documentary",
      pitchBias: "Low",
      defaultPace: "Measured",
      expressiveness: 50,
      accentRegion: "British Received Pronunciation (RP)",
      accentStrength: 60,
      dialectNotes: "Crisp final consonants, poised documentary cadence",
      voiceBible:
        "Authoritative British deep-voiced storyteller with razor-sharp articulation",
      defaultEmotion: "Warm & Sincere",
      auditionLine:
        "On the night of October fourteenth, the station went silent for forty-two seconds—and nobody filed a report.",
    },
  },
  {
    id: "poised-female-lead",
    label: "Poised Lead Female",
    summary: "Crisp articulate alto · Kore · Investigative Edge",
    defaultName: "Elena Rostova",
    defaultRole: "Lead Investigator",
    profile: {
      voiceGender: "Female",
      baseVoice: "Kore",
      ageRegister: "Adult",
      timbre: "Crisp & Articulate",
      pitchBias: "Neutral",
      defaultPace: "Conversational",
      expressiveness: 60,
      accentRegion: "General American",
      accentStrength: 40,
      dialectNotes: "Direct journalistic phrasing, composed under pressure",
      voiceBible:
        "Sharp, focused female field reporter with controlled urgency",
      defaultEmotion: "Suspicious & Guarded",
      auditionLine:
        "Stop the tape right there. That frequency dip behind the static isn't weather interference.",
    },
  },
];

export function describeAccentStrength(strength: number): string {
  if (strength <= 10) return "neutral standard inflection";
  if (strength <= 35) return "subtle, understated hint of";
  if (strength <= 65) return "natural, authentic";
  if (strength <= 85) return "distinct, unmistakable";
  return "rich, theatrical";
}

export function describeExpressiveness(level: number): string {
  if (level <= 5) return "Zero emotion (strictly flat stoic monotone)";
  if (level <= 25) return "Highly restrained, minimal inflection";
  if (level <= 50) return "Composed, controlled studio delivery";
  if (level <= 75) return "Natural expressive range";
  return "Heightened cinematic expressiveness";
}

export function describeIntensity(intensity: number): string {
  switch (intensity) {
    case 1:
      return "very subtle, restrained";
    case 2:
      return "measured, controlled";
    case 3:
      return "clear, expressive";
    case 4:
      return "heightened, intense";
    case 5:
      return "peak dramatic, unrestrained";
    default:
      return "clear, expressive";
  }
}

export type SpeakingSpeedMode = "very-slow" | "slow" | "measured" | "normal";

export function describeSpeakingSpeed(speed: SpeakingSpeedMode): string {
  switch (speed) {
    case "very-slow":
      return "very slow, deliberate, unhurried pacing with long clear pauses between sentences, never rushing";
    case "slow":
      return "slow, deliberate, unhurried pacing with clear pauses between sentences, never rushing";
    case "measured":
      return "calm, measured, steady pacing with unhurried articulation";
    case "normal":
      return "natural, unhurried conversational pacing";
  }
}

export interface LineDirectionInput {
  emotion: EmotionPreset;
  intensity: number;
  pace: "Slow" | "Normal" | "Fast";
  deliveryNote?: string;
}

const FLAT_EMOTIONS = new Set<EmotionPreset>([
  "Stoic & Emotionless (Flat)",
  "Deadpan Monotone",
  "Cold & Detached",
]);

/**
 * Builds a concise, unchanging Cast Voice anchor prompt paired with explicit
 * speaking speed so the character keeps their exact designed Cast identity
 * (e.g., smooth deep bass vs. stoic flat monotone) consistently across scenes.
 */
export function buildLockedCastStylePrompt(
  character: CharacterProfile,
  speed: SpeakingSpeedMode = "slow"
): string {
  const genderWord =
    character.voiceGender === "Neutral"
      ? ""
      : `${character.voiceGender.toLowerCase()} `;
  const pitchWord =
    character.pitchBias === "Deep Bass"
      ? "very deep bass-baritone "
      : character.pitchBias === "Low"
        ? "deep low "
        : character.pitchBias === "Mid-Low"
          ? "mid-low "
          : "";

  const isZeroEmotion =
    character.expressiveness <= 5 || FLAT_EMOTIONS.has(character.defaultEmotion);

  const coreCharacter = isZeroEmotion
    ? "completely emotionless, flat stoic monotone, clinical detachment, zero pitch excitement"
    : `${character.timbre.toLowerCase()}, ${character.defaultEmotion.toLowerCase()}`;

  const accentLabel =
    character.accentRegion === "Custom Accent"
      ? (character.customAccent || "").trim()
      : character.accentRegion;
  const accentPart =
    character.accentStrength > 20 && accentLabel
      ? `${accentLabel} accent`
      : "";

  return [
    describeSpeakingSpeed(speed),
    `${pitchWord}${genderWord}voice`,
    coreCharacter,
    accentPart,
  ]
    .filter(Boolean)
    .join("; ");
}

/**
 * Compiles a deterministic vocal persona + emotional performance directive
 * so a character maintains consistent voice identity across episodes while
 * respecting zero-emotion stoic flatness or dynamic emotional acting.
 */
export function buildCharacterStylePrompt(
  character: CharacterProfile,
  direction?: LineDirectionInput
): string {
  const genderLabel: VoiceGender = character.voiceGender || "Male";
  const expressiveness =
    typeof character.expressiveness === "number"
      ? character.expressiveness
      : 50;

  const accentLabel =
    character.accentRegion === "Custom Accent"
      ? (character.customAccent || "distinct regional accent").trim()
      : character.accentRegion;

  const strengthDesc = describeAccentStrength(character.accentStrength);
  const accentClause =
    character.accentStrength <= 10
      ? `${accentLabel} with neutral standard inflection`
      : `${strengthDesc} ${accentLabel} accent`;

  const emotion = direction?.emotion ?? character.defaultEmotion;
  const isZeroEmotion = expressiveness <= 5 || FLAT_EMOTIONS.has(emotion);

  const paceClause =
    direction?.pace === "Fast"
      ? "steady, articulate pacing"
      : direction?.pace === "Slow"
        ? "very slow, deliberate, unhurried pacing with clear pauses between sentences, never rushing"
        : "slow, deliberate, unhurried pacing with clear pauses between sentences, never rushing";

  const pitchClause =
    character.pitchBias === "Deep Bass"
      ? "very deep bass-baritone register, "
      : character.pitchBias === "Neutral"
        ? ""
        : `${character.pitchBias.toLowerCase()} vocal register, `;

  const genderPrefix =
    genderLabel === "Neutral"
      ? `${character.ageRegister} voice`
      : `${character.ageRegister} ${genderLabel.toLowerCase()} voice`;

  const segments: string[] = [
    `${genderPrefix} (${character.timbre.toLowerCase()}, ${pitchClause}${paceClause})`,
    `speaking with a ${accentClause}`,
  ];

  if (character.dialectNotes.trim()) {
    segments.push(`dialect detail: ${character.dialectNotes.trim()}`);
  }

  if (character.voiceBible.trim()) {
    segments.push(`consistent persona: ${character.voiceBible.trim()}`);
  }

  if (isZeroEmotion) {
    segments.push(
      `emotional delivery: completely emotionless, flat stoic monotone with zero emotional inflection, detached deadpan composure, no warmth or pitch excitement`
    );
  } else {
    const intensityDesc = describeIntensity(direction?.intensity ?? 3);
    const rangeClause =
      expressiveness <= 30
        ? "restrained subtle emotional control"
        : expressiveness >= 80
          ? "vivid dramatic dynamic range"
          : "balanced studio expressiveness";
    segments.push(
      `emotional delivery: ${intensityDesc} ${emotion.toLowerCase()} (${rangeClause})`
    );
  }

  if (direction?.deliveryNote?.trim()) {
    segments.push(`director note: ${direction.deliveryNote.trim()}`);
  }

  return segments.join("; ");
}

export const SEED_CHARACTERS: CharacterProfile[] = [
  {
    id: "char-smooth-deep",
    name: "Julian Vance",
    role: "Smooth Deep Male",
    avatarUrl: "/src/assets/images/avatar_char_narrator_1796666310458.jpg",
    colorHex: "#E59838",
    voiceGender: "Male",
    baseVoice: "Algieba",
    ageRegister: "Seasoned",
    timbre: "Silky, Deep & Resonant",
    pitchBias: "Deep Bass",
    defaultPace: "Measured",
    expressiveness: 45,
    accentRegion: "General American",
    accentStrength: 20,
    dialectNotes:
      "Effortless low-end resonance, smooth legato phrasing, rich studio warmth",
    voiceBible:
      "Deep, velvety smooth male voice with calm confidence, low bass warmth, and unhurried broadcast clarity",
    defaultEmotion: "Calm & Velvety",
    auditionLine:
      "Every harbor keeps two ledgers. <breath> The one filed with the city... and the quieter truth locked beneath the brass stairs.",
  },
  {
    id: "char-stoic-male",
    name: "Kaelen Mercer",
    role: "Stoic Emotionless Male",
    avatarUrl: "/src/assets/images/avatar_char_soren_1796666313992.jpg",
    avatarZoom: true,
    colorHex: "#4E9AF1",
    voiceGender: "Male",
    baseVoice: "Schedar",
    ageRegister: "Adult",
    timbre: "Cold, Flat & Clinical",
    pitchBias: "Mid-Low",
    defaultPace: "Deliberate",
    expressiveness: 0,
    accentRegion: "General American",
    accentStrength: 15,
    dialectNotes:
      "Completely flat pitch contour, clipped steady cadence, zero vocal warmth or emotional rise",
    voiceBible:
      "Strictly stoic, completely emotionless male voice; absolute deadpan monotone, clinical detachment, zero inflection or sympathy",
    defaultEmotion: "Stoic & Emotionless (Flat)",
    auditionLine:
      "The signal ended at zero-three-fourteen. Speculation is irrelevant. Log the coordinates and close the archive.",
  },
  {
    id: "char-elena",
    name: "Elena Rostova",
    role: "Lead Investigator",
    avatarUrl: "/src/assets/images/avatar_char_elena_1796666312366.jpg",
    colorHex: "#34C38F",
    voiceGender: "Female",
    baseVoice: "Kore",
    ageRegister: "Adult",
    timbre: "Crisp & Articulate",
    pitchBias: "Neutral",
    defaultPace: "Conversational",
    expressiveness: 60,
    accentRegion: "General American",
    accentStrength: 45,
    dialectNotes:
      "Sharp, direct journalistic phrasing with slight East Coast edge",
    voiceBible:
      "Sharp, relentless field reporter who stays composed under pressure",
    defaultEmotion: "Suspicious & Guarded",
    auditionLine:
      "Wait—stop the tape right there. Did you hear that frequency dip behind the foghorn? That isn't weather interference.",
  },
  {
    id: "char-marcus",
    name: "Marcus Finch",
    role: "Audio Archivist",
    avatarUrl: "/src/assets/images/avatar_char_marcus_1796666312457.jpg",
    colorHex: "#A78BFA",
    voiceGender: "Male",
    baseVoice: "Puck",
    ageRegister: "Young Adult",
    timbre: "Bright & Energetic",
    pitchBias: "Mid-High",
    defaultPace: "Brisk",
    expressiveness: 80,
    accentRegion: "Australian (General)",
    accentStrength: 58,
    dialectNotes: "Upward conversational lilt, quick comedic timing",
    voiceBible:
      "Enthusiastic sound researcher who gets animated when cracking an audio puzzle",
    defaultEmotion: "Excited & Hyped",
    auditionLine:
      "<laugh> Oh, you are going to lose your mind when you see this spectrogram! I stripped out the harbor hum and there's a voice underneath.",
  },
];

export const SEED_EPISODES: Episode[] = [
  {
    id: "ep-01",
    number: 1,
    title: "The Signal Below Meridian",
    synopsis:
      "Smooth deep narration opens an investigation into a 1994 shortwave broadcast, contrasting with Kaelen's completely stoic, emotionless briefings.",
    gapSeconds: 0.35,
    dualScenes: [],
    lines: [
      {
        id: "line-101",
        characterId: "char-smooth-deep",
        text: "October fourteenth, nineteen ninety-four. <breath> At three in the morning, Meridian Station transmitted for forty-two seconds on a frequency that didn't officially exist.",
        emotion: "Calm & Velvety",
        intensity: 3,
        pace: "Slow",
        deliveryNote:
          "Smooth, rich bass narration drawing the viewer into the opening frame",
        takeIds: [],
      },
      {
        id: "line-102",
        characterId: "char-stoic-male",
        text: "Record confirmed. No distress beacon was filed. No rescue vessel was dispatched. The incident was classified and sealed within six hours.",
        emotion: "Stoic & Emotionless (Flat)",
        intensity: 1,
        pace: "Normal",
        deliveryNote:
          "Zero emotion, completely flat clinical delivery without emphasis",
        takeIds: [],
      },
      {
        id: "line-103",
        characterId: "char-smooth-deep",
        text: "For thirty years, that seal held. Until a single magnetic reel surfaced in an estate auction—still bearing the harbor master's wax stamp.",
        emotion: "Calm & Velvety",
        intensity: 3,
        pace: "Slow",
        deliveryNote: "Warm, velvety resonance with subtle intrigue",
        takeIds: [],
      },
      {
        id: "line-104",
        characterId: "char-stoic-male",
        text: "Return the tape to containment. Continuing this inquiry introduces unnecessary risk. There will be no further warnings.",
        emotion: "Stoic & Emotionless (Flat)",
        intensity: 1,
        pace: "Slow",
        deliveryNote: "Unflinching deadpan monotone, zero anger or emotion",
        takeIds: [],
      },
    ],
  },
];
