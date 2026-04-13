/**
 * SciJudge — Gemini Proxy Server
 * ────────────────────────────────────────────────────────────────────
 * All AI features now run through Gemini — no Ollama needed.
 *
 *  /tts            → Gemini 2.5 Flash TTS (natural voice)
 *  /chat           → Gemini 2.0 Flash (judge conversation + scoring)
 *  /vision         → Gemini 2.0 Flash (board/PDF analysis)
 *  /analyze-body   → Gemini 2.0 Flash Vision (body language)
 *  /health         → status check
 *  /voices         → available TTS voices
 *
 * Setup:
 *   npm install express cors @google/genai
 *   GEMINI_API_KEY=your_key node server.js
 */

const express = require('express');
const cors    = require('cors');
const { GoogleGenAI } = require('@google/genai');

const PORT    = 3579;
const API_KEY = process.env.GEMINI_API_KEY || '';

if (!API_KEY) {
  console.error('\n❌  GEMINI_API_KEY env variable is not set.');
  console.error('    Run:  GEMINI_API_KEY=your_key node server.js\n');
  process.exit(1);
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const ai = new GoogleGenAI({ apiKey: API_KEY });

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    voice: 'Aoede',
    ttsModel: 'gemini-2.5-flash-preview-tts',
    chatModel: 'gemini-2.0-flash',
    visionModel: 'gemini-2.0-flash',
  });
});

// ── Available TTS voices ──────────────────────────────────────────────────────
const VOICES = [
  { id: 'Aoede',  label: 'Aoede  — warm, clear (recommended)' },
  { id: 'Charon', label: 'Charon — deep, authoritative'        },
  { id: 'Fenrir', label: 'Fenrir — strong, confident'          },
  { id: 'Kore',   label: 'Kore   — bright, expressive'         },
  { id: 'Puck',   label: 'Puck   — energetic, enthusiastic'    },
  { id: 'Leda',   label: 'Leda   — gentle, measured'           },
  { id: 'Orus',   label: 'Orus   — calm, professional'         },
  { id: 'Zephyr', label: 'Zephyr — light, friendly'            },
];
app.get('/voices', (_req, res) => res.json(VOICES));

// ── TTS  POST /tts  { text, voice? } → audio/wav ─────────────────────────────
app.post('/tts', async (req, res) => {
  const { text, voice = 'Aoede' } = req.body;
  if (!text?.trim()) return res.status(400).json({ error: 'text required' });

  try {
    const result = await ai.models.generateContent({
      model: 'gemini-2.5-flash-preview-tts',
      contents: [{ parts: [{ text: text.trim() }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }
      }
    });

    const audioData = result.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!audioData) return res.status(502).json({ error: 'No audio returned' });

    const wav = pcmToWav(Buffer.from(audioData, 'base64'), 24000, 1, 16);
    res.set('Content-Type', 'audio/wav');
    res.set('Content-Length', wav.length);
    res.send(wav);
  } catch (err) {
    console.error('TTS error:', err?.message);
    res.status(500).json({ error: err?.message || 'TTS failed' });
  }
});

// ── Chat  POST /chat  { messages: [{role,content}] } → { response } ──────────
app.post('/chat', async (req, res) => {
  const { messages } = req.body;
  if (!Array.isArray(messages) || messages.length === 0)
    return res.status(400).json({ error: 'messages array required' });

  try {
    const systemParts = messages
      .filter(m => m.role === 'system')
      .map(m => m.content)
      .join('\n\n');

    const history = messages.filter(m => m.role !== 'system');

    const contents = history.map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));

    const result = await ai.models.generateContent({
      model: 'gemini-2.0-flash',
      contents,
      config: {
        systemInstruction: systemParts || undefined,
        temperature: 0.7,
        maxOutputTokens: 512,
      }
    });

    const text = result.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    res.json({ response: text });
  } catch (err) {
    console.error('Chat error:', err?.message);
    res.status(500).json({ error: err?.message || 'Chat failed' });
  }
});

// ── Vision  POST /vision  { imageB64, mimeType, prompt } → { response } ──────
app.post('/vision', async (req, res) => {
  const { imageB64, mimeType = 'image/jpeg', prompt } = req.body;
  if (!imageB64 || !prompt) return res.status(400).json({ error: 'imageB64 and prompt required' });

  try {
    const result = await ai.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: [{
        parts: [
          { inlineData: { mimeType, data: imageB64 } },
          { text: prompt }
        ]
      }],
      config: { temperature: 0.3, maxOutputTokens: 512 }
    });

    const text = result.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    res.json({ response: text });
  } catch (err) {
    console.error('Vision error:', err?.message);
    res.status(500).json({ error: err?.message || 'Vision failed' });
  }
});

// ── Body Language  POST /analyze-body  { imageB64 } → metrics JSON ────────────
app.post('/analyze-body', async (req, res) => {
  const { imageB64 } = req.body;
  if (!imageB64) return res.status(400).json({ error: 'imageB64 required' });

  const prompt = `You are an expert presentation coach analyzing a student's body language during a science fair presentation. Study this image carefully.

Evaluate each dimension based on visible cues (head position, eye direction, shoulder posture, facial expression, hand/body movement, overall tension).

Respond with ONLY valid JSON, no other text:
{
  "eye_contact": <0-100, where 100 = directly facing camera/audience>,
  "posture": <0-100, where 100 = upright, open, confident stance>,
  "confidence": <0-100, holistic read of presence and composure>,
  "engagement": <0-100, facial expressiveness and alertness>,
  "fidgeting": <0-100, where 0 = perfectly still, 100 = constant movement>,
  "facial_tension": <0-100, where 0 = relaxed, 100 = tense/anxious>,
  "tip": "<one specific, actionable coaching tip based on what you see, max 12 words>"
}`;

  try {
    const result = await ai.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: [{
        parts: [
          { inlineData: { mimeType: 'image/jpeg', data: imageB64 } },
          { text: prompt }
        ]
      }],
      config: { temperature: 0.2, maxOutputTokens: 256 }
    });

    const raw = result.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    const match = raw.replace(/```json|```/g, '').trim().match(/\{[\s\S]*\}/);
    if (!match) throw new Error('No JSON in response');

    res.json(JSON.parse(match[0]));
  } catch (err) {
    console.error('Body language error:', err?.message);
    res.status(500).json({ error: err?.message || 'Analysis failed' });
  }
});

// ── PCM → WAV helper ──────────────────────────────────────────────────────────
function pcmToWav(pcmData, sampleRate, numChannels, bitDepth) {
  const byteRate   = sampleRate * numChannels * (bitDepth / 8);
  const blockAlign = numChannels * (bitDepth / 8);
  const dataSize   = pcmData.length;
  const header     = Buffer.alloc(44);

  header.write('RIFF',                 0);
  header.writeUInt32LE(36 + dataSize,  4);
  header.write('WAVE',                 8);
  header.write('fmt ',                12);
  header.writeUInt32LE(16,            16);
  header.writeUInt16LE(1,             20);
  header.writeUInt16LE(numChannels,   22);
  header.writeUInt32LE(sampleRate,    24);
  header.writeUInt32LE(byteRate,      28);
  header.writeUInt16LE(blockAlign,    32);
  header.writeUInt16LE(bitDepth,      34);
  header.write('data',                36);
  header.writeUInt32LE(dataSize,      40);

  return Buffer.concat([header, pcmData]);
}

// ─────────────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n✅  SciJudge server running on http://localhost:${PORT}`);
  console.log(`    Chat:    Gemini 2.0 Flash`);
  console.log(`    Vision:  Gemini 2.0 Flash`);
  console.log(`    TTS:     Gemini 2.5 Flash Preview`);
  console.log(`    Body:    Gemini 2.0 Flash Vision`);
  console.log(`\n    Ollama is no longer needed.\n`);
});