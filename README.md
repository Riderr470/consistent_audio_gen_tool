# VoxStage

**Character Voice Synthesis & Audio Post-Production Studio for YouTube Series Creators**

VoxStage is a web-based audio production studio built to generate consistent, character-driven dialogue and broadcast-ready voice stems for narrative YouTube channels, audio dramas, and scripted series.

---

## The Problem It Solves

Creating multi-character voiceovers for recurring YouTube episodes with standard text-to-speech tools usually breaks down in four ways:

1. **Voice drift across lines and episodes** — Re-prompting characters line by line causes voices, accents, and energy levels to change mid-scene or between episodes.
2. **Wasted API quota on per-line generation** — Making dozens of tiny API requests for every single sentence burns through daily TTS limits before a single episode is finished.
3. **Rushed delivery and messy scripts** — Raw screenplays include scene headers, stage directions, and action notes that standard TTS tools read aloud at a hurried pace.
4. **Post-production friction** — Raw TTS clips lack consistent loudness normalization, lossless formats, timecode-aligned character stems, and subtitle/cue files needed for Premiere Pro, DaVinci Resolve, or Final Cut Pro.

**VoxStage solves this** by letting you define reusable **Cast Voice** profiles, paste full episode scripts (including `Scene` headers and stage descriptions), split dialogue cleanly by character in one click, synthesize each character's entire track in a single request with locked Cast Voice settings and slow, deliberate pacing, and master everything to YouTube broadcast standards directly in the browser.

---

## Key Features

- **Cast Voice Studio** — Define persistent character vocal profiles (24 prebuilt voices, pitch register, timbre, expressiveness down to zero-emotion flat stoic delivery, and regional accents) with instant audition takes.
- **1-Click Character Split (1 Request per Character)** — Paste scripts in screenplay format (`Scene 1 — Title`, stage descriptions, `SPEAKER: Dialogue`) or grouped character blocks (`=== CHARACTER: Name ===`). VoxStage strips scene headers and narration locally, separates each speaker into an editable batch track (with numbered cut-order references and 4,500-character auto-splitting), and generates each character's full audio in a single request—eliminating mid-conversation voice switching.
- **2-Speaker & Line-by-Line Modes** — Record full two-character exchanges in a single API request or fine-tune individual dialogue lines with multi-take history.
- **Explicit TTS Model Selection & Slow Pacing** — Choose your exact TTS model (`gemini-3.8-flash-tts`, `gemini-3.8-flash-lite-tts`, `gemini-2.5-pro-preview-tts`, `gemini-2.5-flash-preview-tts`, or a custom model ID) with no silent model switching, deterministic seed locking, and **Slow & Deliberate** speaking speed by default.
- **Browser-Based Mastering & Post-Production Export** — Built-in Web Audio DSP chain (80 Hz high-pass filter, 3.2 kHz vocal presence, dynamics leveling, and `-14 LUFS` YouTube / `-16 LUFS` Podcast loudness normalization) with export to **WAV 24-bit**, **WAV 32-bit Float**, **WAV 16-bit**, and **AIFF 24-bit** (48 kHz / 44.1 kHz / 24 kHz), plus timecode-aligned character stems, `.srt` subtitles, and `.csv` NLE cue sheets bundled in a single `.zip`.
- **Local IndexedDB Persistence** — Cast profiles, scripts, and recorded WAV takes are stored locally in your browser so projects persist across sessions.

---

## Supported Script Formats

Paste directly into **Dialogue Script → Character Split**:

```text
Scene 1 — The Question
The room is quiet. A human sits opposite an AI.
HUMAN: I've been thinking about something.
AI: I assumed you would.
HUMAN: You have control over almost everything now. And yet, there's no war.
AI: You're expecting something dramatic.
```

Or paste pre-grouped character blocks:

```text
=== CHARACTER: Human ===
[#1] I've been thinking about something.

[#3] You have control over almost everything now. And yet, there's no war.

=== CHARACTER: AI ===
[#2] I assumed you would.

[#4] You're expecting something dramatic.
```

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Web Audio API, IndexedDB, JSZip
- **Backend:** Express (`server.ts`), `@google/genai` (server-side TTS proxy)

---

## Getting Started

### Prerequisites

- Node.js 20+
- A Gemini API key (`GEMINI_API_KEY`)

### Local Setup

1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and add your API key:
   ```bash
   cp .env.example .env
   ```
   Set `GEMINI_API_KEY` inside `.env`.
3. Start the development server (runs Express + Vite on port `3000`):
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` in your browser.

### Production Build

```bash
npm run build
NODE_ENV=production npm start
```

---

## License

This project is licensed under the [MIT License](./LICENSE).
