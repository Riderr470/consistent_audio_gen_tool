import type { CharacterProfile } from "../types/studio";
import {
  buildLockedCastStylePrompt,
  type SpeakingSpeedMode,
} from "./voiceDesign";

export const FULL_SCRIPT_MAX_CHARS = 4500;
export const FULL_SCRIPT_MAX_TURNS = 120;

export interface ParsedScriptTurn {
  lineNumber: number;
  speakerSlot: "A" | "B";
  character: CharacterProfile;
  directionNote: string;
  text: string;
  compiledStyle: string;
}

export interface ScriptParseIssue {
  lineNumber: number;
  message: string;
}

export interface ParsedFullScript {
  turns: ParsedScriptTurn[];
  issues: ScriptParseIssue[];
  totalChars: number;
  estimatedDurationSec: number;
  usedSlots: Array<"A" | "B">;
  turnCountA: number;
  turnCountB: number;
}

function normalizeSpeakerToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildAliases(char: CharacterProfile, slot: "A" | "B"): Set<string> {
  const aliases = new Set<string>();
  const full = normalizeSpeakerToken(char.name);
  if (full) {
    aliases.add(full);
    const parts = full.split(" ");
    if (parts[0]) aliases.add(parts[0]);
    if (parts.length > 1) aliases.add(parts[parts.length - 1]);
  }
  const role = normalizeSpeakerToken(char.role);
  if (role) aliases.add(role);

  if (slot === "A") {
    aliases.add("speaker 1");
    aliases.add("speaker1");
    aliases.add("speaker a");
    aliases.add("a");
    aliases.add("1");
  } else {
    aliases.add("speaker 2");
    aliases.add("speaker2");
    aliases.add("speaker b");
    aliases.add("b");
    aliases.add("2");
  }
  return aliases;
}

// Scene headers like "Scene 1 — The Question", "ACT II", "INT. ROOM - NIGHT", "---"
const SCENE_HEADER_REGEX =
  /^(?:scene\s+\d+|act\s+[0-9ivx]+|part\s+\d+|int\.|ext\.|int\/ext\.|fade\s+in|fade\s+out|cut\s+to|---+|\*\*\*+)/i;

// Matches lines like:
//   HUMAN: I've been thinking about something.
//   AI: I assumed you would.
//   Julian [calm, low]: Hello there
//   SPEAKER 1 (stoic, flat): Confirmed.
const SPEAKER_LINE_REGEX =
  /^(?:\*\*|__)?([A-Za-z0-9][A-Za-z0-9 ._-]{0,36}?)(?:\*\*|__)?(?:\s*(?:\[([^\]]+)\]|(?:\(([^)]+)\))))?\s*:\s*(.*)$/;

/**
 * Parses a full multi-turn screenplay script into structured turns for
 * single-request 1- or 2-speaker synthesis. Automatically skips Scene headers
 * and stage narration paragraphs, and maps up to 2 speaker labels (e.g. HUMAN / AI)
 * onto Speaker 1 and Speaker 2 if exact cast names aren't used.
 */
export function parseFullConversationScript(
  rawScript: string,
  speakerA: CharacterProfile,
  speakerB: CharacterProfile | null,
  speed: SpeakingSpeedMode = "slow"
): ParsedFullScript {
  const aliasesA = buildAliases(speakerA, "A");
  const aliasesB = speakerB ? buildAliases(speakerB, "B") : new Set<string>();

  // Dynamic fallback aliases when the script uses role tags like HUMAN: and AI:
  const dynamicMap = new Map<string, "A" | "B">();
  let nextUnassignedSlot: "A" | "B" | null = "A";

  const rawLines = rawScript.split(/\r?\n/);
  const turns: ParsedScriptTurn[] = [];
  const issues: ScriptParseIssue[] = [];
  let inStageDescription = false;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNum = i + 1;
    const trimmed = rawLines[i].trim();
    if (!trimmed) {
      inStageDescription = false;
      continue;
    }

    // Ignore comment lines, pure bracketed stage/SFX lines, and scene headers
    if (
      trimmed.startsWith("//") ||
      trimmed.startsWith("#") ||
      /^(\[[^\]]+\]|\([^)]+\))$/.test(trimmed)
    ) {
      continue;
    }
    if (SCENE_HEADER_REGEX.test(trimmed)) {
      inStageDescription = true;
      continue;
    }

    const match = trimmed.match(SPEAKER_LINE_REGEX);
    if (match) {
      const rawSpeaker = match[1].trim();
      const bracketDirection = (match[2] || match[3] || "").trim();
      const dialogueText = match[4].trim();
      const normalized = normalizeSpeakerToken(rawSpeaker);

      // Ignore labels that look like metadata (e.g., "Scene 1: The Question")
      if (SCENE_HEADER_REGEX.test(rawSpeaker)) {
        inStageDescription = true;
        continue;
      }

      let matchedSlot: "A" | "B" | null = null;
      if (aliasesA.has(normalized)) {
        matchedSlot = "A";
        if (nextUnassignedSlot === "A") {
          nextUnassignedSlot = speakerB ? "B" : null;
        }
      } else if (speakerB && aliasesB.has(normalized)) {
        matchedSlot = "B";
        if (nextUnassignedSlot === "B") {
          nextUnassignedSlot = null;
        }
      } else if (dynamicMap.has(normalized)) {
        matchedSlot = dynamicMap.get(normalized)!;
      } else if (
        rawSpeaker.split(/\s+/).length <= 3 &&
        nextUnassignedSlot !== null
      ) {
        // Automatically bind novel speaker labels (like HUMAN -> A, AI -> B)
        const assigned: "A" | "B" = nextUnassignedSlot;
        dynamicMap.set(normalized, assigned);
        matchedSlot = assigned;
        nextUnassignedSlot = assigned === "A" && speakerB ? "B" : null;
      }

      if (matchedSlot) {
        inStageDescription = false;
        if (!dialogueText) {
          issues.push({
            lineNumber: lineNum,
            message: `Line ${lineNum}: "${rawSpeaker}:" has no dialogue text after the colon.`,
          });
          continue;
        }
        const char = matchedSlot === "A" ? speakerA : speakerB!;
        const baseLockedStyle = buildLockedCastStylePrompt(char, speed);
        const compiledStyle = bracketDirection
          ? `${baseLockedStyle}; ${bracketDirection}`
          : baseLockedStyle;

        turns.push({
          lineNumber: lineNum,
          speakerSlot: matchedSlot,
          character: char,
          directionNote: bracketDirection,
          text: dialogueText,
          compiledStyle,
        });
        continue;
      }

      if (rawSpeaker.split(/\s+/).length <= 3) {
        const expectedNames = speakerB
          ? `"${speakerA.name.split(" ")[0]}" or "${speakerB.name.split(" ")[0]}"`
          : `"${speakerA.name.split(" ")[0]}"`;
        issues.push({
          lineNumber: lineNum,
          message: `Line ${lineNum}: More than 2 speakers detected ("${rawSpeaker}"). 2-Speaker mode supports ${expectedNames} (max 2 speakers) — use Character Split for 3+ speakers.`,
        });
        continue;
      }
    }

    // Skip scene-setting stage description paragraphs before dialogue or right after a Scene header
    if (turns.length === 0 || inStageDescription) {
      continue;
    }

    // Continuation line for the active speaker turn
    const last = turns[turns.length - 1];
    last.text = `${last.text} ${trimmed}`;
  }

  let totalChars = 0;
  let turnCountA = 0;
  let turnCountB = 0;
  for (const t of turns) {
    totalChars += t.text.length;
    if (t.speakerSlot === "A") turnCountA++;
    else turnCountB++;
  }

  const usedSlots: Array<"A" | "B"> = [];
  if (turnCountA > 0) usedSlots.push("A");
  if (turnCountB > 0) usedSlots.push("B");

  if (totalChars > FULL_SCRIPT_MAX_CHARS) {
    issues.push({
      lineNumber: 0,
      message: `Total dialogue is ${totalChars.toLocaleString()} characters (limit is ${FULL_SCRIPT_MAX_CHARS.toLocaleString()} per single request). Split into two conversation scenes for clean generation.`,
    });
  }

  if (turns.length > FULL_SCRIPT_MAX_TURNS) {
    issues.push({
      lineNumber: 0,
      message: `Script has ${turns.length} turns (limit is ${FULL_SCRIPT_MAX_TURNS} turns per single request).`,
    });
  }

  // Approximate natural speaking duration (~14.5 characters per second + brief turn pause)
  const estimatedDurationSec =
    totalChars > 0 ? totalChars / 14.5 + Math.max(0, turns.length - 1) * 0.35 : 0;

  return {
    turns,
    issues,
    totalChars,
    estimatedDurationSec,
    usedSlots,
    turnCountA,
    turnCountB,
  };
}

export function buildExampleFullScript(
  speakerA: CharacterProfile,
  speakerB?: CharacterProfile
): string {
  const nameA = speakerA.name.split(" ")[0];
  if (!speakerB || speakerB.id === speakerA.id) {
    return `${nameA} [calm, smooth opening]: October fourteenth, nineteen ninety-four. <breath> At three in the morning, Meridian Station went quiet for forty-two seconds.\n\n${nameA} [measured, intrigued]: Nobody logged an outage. Nobody called the harbor master. And yet the magnetic reel kept spinning in the basement vault.`;
  }
  const nameB = speakerB.name.split(" ")[0];
  return `${nameA} [calm, smooth]: October fourteenth, nineteen ninety-four. <breath> At three in the morning, Meridian Station transmitted for forty-two seconds on an unlisted frequency.\n${nameB} [stoic, completely flat]: Confirmed. No distress beacon was filed. No vessel was dispatched. The file was sealed within six hours.\n${nameA} [low, intriguing]: Thirty years without a single leak... until that reel turned up in an estate auction last Tuesday.\n${nameB} [cold, emotionless]: Speculation is irrelevant. Return the tape to containment before the archive audit begins.\n${nameA} [composed, subtle wry edge]: |yeah| That's the funny thing about old magnetic tape. <breath> Once you play it once, you can't unhear what's underneath the static.\n${nameB} [deadpan monotone]: Then you have already compromised the timeline. State your final coordinates and close the session.`;
}
