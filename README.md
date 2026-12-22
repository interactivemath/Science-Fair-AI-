# SciJudge

**An AI science fair judge for practice before the real competition.**

SciJudge runs a mock judging session in the browser. You present your project out loud, the AI judge asks questions, and you get a score out of 100 with written feedback.

> **Status:** Working prototype. It runs on your own computer. See [Known limitations](#known-limitations).

## Features

- **Spoken interview:** The app listens through your microphone and the judge answers out loud.
- **Three competition levels:** Regional (encouraging), State (balanced), and International (ISEF-level, intense).
- **Two question modes:** *Interrupt* (the judge asks questions as you speak) and *End Only* (you present first, then answer questions).
- **Follow-up questions:** If an answer is short or vague, the judge probes the topic, then moves on after three weak answers.
- **Project context:** Add an abstract (up to 250 words) and upload your board as an image or PDF.
- **Body language feedback (optional):** The camera view rates eye contact, posture, confidence, engagement, fidgeting, and facial tension.
- **Session history:** Past results are saved in your browser, and you can export them to CSV.

## How it works

| Part | Technology |
| --- | --- |
| App | One HTML file with plain JavaScript and CSS |
| Judge conversation and scoring | A chat model in [Ollama](https://ollama.com), on your computer |
| Board and body language analysis | A vision model in Ollama, such as LLaVA |
| Judge voice | Gemini 2.5 Flash TTS, through the local Node.js server |
| Speech input | Web Speech API in Chrome or Edge |

If the voice server is not running, the app uses the browser's built-in voice.

## Setup

### Requirements

- Chrome or Edge
- A microphone (a camera is optional)
- [Ollama](https://ollama.com)
- For the Gemini voice: Node.js 18.11 or later and a [Gemini API key](https://aistudio.google.com/app/apikey)

### 1. Start Ollama

Download a chat model. The vision model is optional.

```bash
ollama pull llama3.1
ollama pull llava
```

Quit Ollama if it is already open. Then start it with browser access:

```bash
OLLAMA_ORIGINS=* ollama serve
```

This setting lets any website that you open send requests to Ollama. Stop Ollama when you finish.

### 2. Start the voice server (optional)

In a second terminal:

```bash
git clone https://github.com/interactivemath/Science-Fair-AI-.git
cd Science-Fair-AI-
npm install
GEMINI_API_KEY=your_key_here npm start
```

The server runs at `http://localhost:3579`. Do not commit your API key.

### 3. Open the app

1. Open `maindraft2.html` in Chrome or Edge.
2. Create a local account.
3. Select **Connect**, then choose a chat model and, if you want one, a vision model.
4. Enter your project details and select **Start Mock Judging Session**.
5. Present your project. Select **End & Score** when you finish.

## Scoring

| Category | Points |
| --- | ---: |
| Research question | 10 |
| Design and methodology | 15 |
| Execution and data | 20 |
| Creativity and impact | 20 |
| Poster presentation | 10 |
| Interview | 25 |
| **Total** | **100** |

The scores come from an AI model. Use them for practice, not as a prediction of real results.

## Server endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Server status and model names |
| GET | `/voices` | Available judge voices |
| POST | `/tts` | Text to speech (WAV) |
| POST | `/chat` | Gemini chat |
| POST | `/vision` | Gemini image analysis |
| POST | `/analyze-body` | Gemini body language analysis |

The app on this branch still sends chat and vision requests to Ollama, not to the last three endpoints.

## Files

| File | Purpose |
| --- | --- |
| `maindraft2.html` | The app (v2) |
| `MainDraft.html` | Another draft of the app, almost the same as v2 |
| `server.js` | Gemini server |
| `package.json` | Server dependencies and scripts |
| `SystemPrompts.ipynb` | Early, unfinished prompt experiments with the Anthropic API |

## Other branches

The `master` branch has a newer server (v3.0) that is not merged into `main`. It uses OpenAI for chat and vision, finds related papers on arXiv and Semantic Scholar, and can email study digests through Resend. Its setup is different from the steps above.

## Known limitations

- Accounts exist only in your browser's local storage. They are not secure, so do not reuse a real password.
- Google sign-in is a placeholder, and password reset does not work.
- The server port is fixed at 3579.
- There are no automated tests.

## License

[MIT](LICENSE)
