# SciJudge — Gemini Live Voice Setup

## What this does
Instead of the browser's robotic built-in voice, SciJudge now uses
**Gemini Live** (`gemini-2.5-flash-preview-tts`) for natural, human-sounding
speech. A small Node.js server runs locally to proxy requests (keeping your
API key off the client).

---

## Quick Start (3 steps)

### 1. Get a Gemini API key
Go to https://aistudio.google.com/app/apikey and create a free key.

### 2. Start the server
```bash
# Install dependencies (one time only)
npm install

# Start the server — replace the key below with yours
GEMINI_API_KEY=your_api_key_here node server.js
```

You should see:
```
✅  SciJudge TTS server running on http://localhost:3579
    Voice: Aoede  |  Model: gemini-live-2.5-flash-preview-tts
```

### 3. Open SciJudge.html
Open `SciJudge.html` in Chrome or Edge. The voice settings panel will show
**"Gemini Live · Aoede voice · Ready"** in green.

---

## Available Voices

| Voice   | Character                        |
|---------|----------------------------------|
| Aoede   | Warm, clear — **recommended**    |
| Charon  | Deep, authoritative              |
| Fenrir  | Strong, confident                |
| Kore    | Bright, expressive               |
| Puck    | Energetic, enthusiastic          |
| Leda    | Gentle, measured                 |
| Orus    | Calm, professional               |
| Zephyr  | Light, friendly                  |

Switch voices in the **Voice Settings** dropdown on the setup screen.

---

## Fallback
If the server is not running, SciJudge automatically falls back to
the browser's built-in speech synthesis so the app still works.

---

## Files
```
SciJudge.html   — the main app (open in browser)
server.js       — Gemini TTS proxy (run with Node.js)
package.json    — Node dependencies
```

## Requirements
- Node.js 18+
- A Gemini API key (free tier works fine)
- Chrome or Edge for the Web Speech Recognition API
