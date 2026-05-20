// SciJudge Proxy Server v3.0
// Endpoints: chat, vision, tts, research, schedule, send-digest, cron-digest
// Deploy on Railway. Set env vars:
//   OPENAI_API_KEY, GEMINI_API_KEY, RESEND_API_KEY
//   CRON_SECRET (any random string to protect the cron endpoint)

import express  from 'express';
import cors     from 'cors';
import fetch    from 'node-fetch';
import fs       from 'fs';
import path     from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app  = express();
const PORT = process.env.PORT || 3579;

const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const CRON_SECRET    = process.env.CRON_SECRET    || 'scijudge-cron';
const FROM_EMAIL     = process.env.FROM_EMAIL     || 'SciJudge <digest@yourdomain.com>';

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// ── Persistent schedule store (JSON file on Railway volume) ──
const STORE_PATH = path.join(__dirname, 'schedules.json');
function loadStore()  { try { return JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')); } catch { return {}; } }
function saveStore(s) { fs.writeFileSync(STORE_PATH, JSON.stringify(s, null, 2)); }

// ── Health ───────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({ status:'ok', openai:!!OPENAI_API_KEY, gemini:!!GEMINI_API_KEY, resend:!!RESEND_API_KEY, version:'3.0.0' });
});

// ── Chat ─────────────────────────────────────────────────────
app.post('/chat', async (req, res) => {
  if (!OPENAI_API_KEY) return res.status(503).json({ error:'OpenAI key not configured' });
  const { messages, model='gpt-4o-mini', max_tokens=1024 } = req.body;
  if (!messages) return res.status(400).json({ error:'messages required' });
  try {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${OPENAI_API_KEY}` },
      body: JSON.stringify({ model, messages, max_tokens })
    });
    const d = await r.json();
    res.json({ content: d.choices?.[0]?.message?.content || '' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── Vision ───────────────────────────────────────────────────
app.post('/vision', async (req, res) => {
  if (!OPENAI_API_KEY) return res.status(503).json({ error:'OpenAI key not configured' });
  const { prompt, image_b64, model='gpt-4o-mini' } = req.body;
  if (!prompt || !image_b64) return res.status(400).json({ error:'prompt and image_b64 required' });
  try {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${OPENAI_API_KEY}` },
      body: JSON.stringify({ model, max_tokens:512, messages:[{ role:'user', content:[
        { type:'text', text:prompt },
        { type:'image_url', image_url:{ url:`data:image/jpeg;base64,${image_b64}`, detail:'low' } }
      ]}]})
    });
    const d = await r.json();
    res.json({ content: d.choices?.[0]?.message?.content || '' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── TTS (Gemini) ─────────────────────────────────────────────
app.post('/tts', async (req, res) => {
  if (!GEMINI_API_KEY) return res.status(503).json({ error:'Gemini key not configured' });
  const { text, voice='Aoede' } = req.body;
  if (!text) return res.status(400).json({ error:'text required' });
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${GEMINI_API_KEY}`, {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body: JSON.stringify({ contents:[{ parts:[{ text }] }], generationConfig:{ responseModalities:['AUDIO'], speechConfig:{ voiceConfig:{ prebuiltVoiceConfig:{ voiceName:voice } } } } })
    });
    const d = await r.json();
    const b64 = d?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!b64) return res.status(500).json({ error:'No audio data' });
    res.set('Content-Type','audio/wav').send(Buffer.from(b64,'base64'));
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════
//  RESEARCH AGENT
//  POST /research
//  Body: { reflection, unansweredQuestions, category, abstract, model? }
//  Returns: { queries, articles: [{ title, authors, year, abstract, url, source }] }
// ══════════════════════════════════════════════════════════════
app.post('/research', async (req, res) => {
  const { reflection='', unansweredQuestions=[], category='Science', abstract='', model='gpt-4o-mini' } = req.body;

  try {
    // Step 1: Generate targeted search queries from the reflection
    const queryPrompt = `A student just presented a ${category} science fair project.
${abstract ? 'Project abstract: ' + abstract.slice(0,300) : ''}

Student reflection:
- What went wrong: ${reflection.wrong || 'Not specified'}
- What they didn't understand: ${reflection.unclear || 'Not specified'}
- Questions they couldn't answer: ${unansweredQuestions.join('; ') || 'None specified'}

Generate 5 targeted academic search queries to help them learn what they struggled with.
Reply with ONLY 5 lines, one query per line, no numbers or bullets.`;

    let queries = [];
    if (OPENAI_API_KEY) {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${OPENAI_API_KEY}` },
        body: JSON.stringify({ model, max_tokens:200, messages:[{ role:'user', content:queryPrompt }] })
      });
      const d = await r.json();
      queries = (d.choices?.[0]?.message?.content || '').split('\n').map(q => q.trim()).filter(Boolean).slice(0,5);
    }

    // Fallback: build queries from category + unanswered questions directly
    if (queries.length === 0) {
      queries = [
        category,
        ...unansweredQuestions.slice(0,3).map(q => q.slice(0,80)),
        reflection.unclear?.slice(0,80) || category + ' fundamentals'
      ].filter(Boolean).slice(0,5);
    }

    // Step 2: Fetch articles from arXiv + Semantic Scholar in parallel
    const articles = [];
    await Promise.allSettled(queries.map(async (q, i) => {
      // Alternate between arXiv and Semantic Scholar
      if (i % 2 === 0) {
        const arxivResults = await fetchArxiv(q, 2);
        articles.push(...arxivResults);
      } else {
        const ssResults = await fetchSemanticScholar(q, 2);
        articles.push(...ssResults);
      }
    }));

    // Deduplicate by title
    const seen = new Set();
    const unique = articles.filter(a => {
      const key = a.title?.toLowerCase().slice(0,40);
      if (seen.has(key)) return false;
      seen.add(key); return true;
    }).slice(0,10);

    res.json({ queries, articles: unique });
  } catch(e) {
    console.error('Research error:', e);
    res.status(500).json({ error: e.message });
  }
});

async function fetchArxiv(query, maxResults=2) {
  try {
    const q = encodeURIComponent(query);
    const url = `https://export.arxiv.org/api/query?search_query=all:${q}&max_results=${maxResults}&sortBy=relevance`;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const xml = await r.text();
    const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
    return entries.map(([, entry]) => {
      const title   = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.replace(/\s+/g,' ').trim() || '';
      const summary = entry.match(/<summary>([\s\S]*?)<\/summary>/)?.[1]?.replace(/\s+/g,' ').trim() || '';
      const link    = entry.match(/<id>(https?:\/\/arxiv\.org\/abs\/[^<]+)<\/id>/)?.[1] || '';
      const year    = entry.match(/<published>(\d{4})/)?.[1] || '';
      const authors = [...entry.matchAll(/<name>(.*?)<\/name>/g)].map(m => m[1]).slice(0,3).join(', ');
      return { title, abstract: summary.slice(0,300) + (summary.length>300?'…':''), url:link, year, authors, source:'arXiv' };
    }).filter(a => a.title && a.url);
  } catch { return []; }
}

async function fetchSemanticScholar(query, maxResults=2) {
  try {
    const q = encodeURIComponent(query);
    const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${q}&limit=${maxResults}&fields=title,abstract,year,authors,externalIds,openAccessPdf`;
    const r = await fetch(url, {
      headers:{ 'User-Agent':'SciJudge/3.0 (educational tool)' },
      signal: AbortSignal.timeout(8000)
    });
    const d = await r.json();
    return (d.data || []).map(p => ({
      title:    p.title || '',
      abstract: (p.abstract || '').slice(0,300) + (p.abstract?.length>300?'…':''),
      year:     p.year?.toString() || '',
      authors:  (p.authors||[]).slice(0,3).map(a=>a.name).join(', '),
      url:      p.openAccessPdf?.url || (p.externalIds?.DOI ? `https://doi.org/${p.externalIds.DOI}` : `https://www.semanticscholar.org/paper/${p.paperId}`),
      source:   'Semantic Scholar'
    })).filter(a => a.title);
  } catch { return []; }
}

// ══════════════════════════════════════════════════════════════
//  EMAIL SCHEDULING
//  POST /schedule
//  Body: { email, frequency: 'daily'|'weekly'|'monthly', reflection, unansweredQuestions, category, abstract }
//  Stores the schedule and sends an immediate first digest
// ══════════════════════════════════════════════════════════════
app.post('/schedule', async (req, res) => {
  if (!RESEND_API_KEY) return res.status(503).json({ error:'Resend API key not configured. Add RESEND_API_KEY env var on Railway.' });
  const { email, frequency='weekly', reflection={}, unansweredQuestions=[], category, abstract } = req.body;
  if (!email || !email.includes('@')) return res.status(400).json({ error:'Valid email required' });

  const store = loadStore();
  const id    = `${email}-${Date.now()}`;
  store[id]   = { email, frequency, reflection, unansweredQuestions, category, abstract, created: new Date().toISOString(), lastSent: null, nextSend: nextSendDate(frequency) };
  saveStore(store);

  // Send first digest immediately
  try {
    await sendDigest(store[id]);
    res.json({ success:true, message:`Digest scheduled (${frequency}). First email sent to ${email}.` });
  } catch(e) {
    res.status(500).json({ error:'Schedule saved but first email failed: ' + e.message });
  }
});

// ── GET /schedule/:email — list all schedules for an email ──
app.get('/schedule/:email', (req, res) => {
  const store = loadStore();
  const entries = Object.entries(store)
    .filter(([,v]) => v.email === req.params.email)
    .map(([id,v]) => ({ id, frequency:v.frequency, category:v.category, created:v.created, nextSend:v.nextSend }));
  res.json({ schedules: entries });
});

// ── DELETE /schedule/:id — cancel a schedule ──
app.delete('/schedule/:id', (req, res) => {
  const store = loadStore();
  if (!store[req.params.id]) return res.status(404).json({ error:'Not found' });
  delete store[req.params.id];
  saveStore(store);
  res.json({ success:true });
});

// ── POST /cron-digest — called by Railway cron job every hour ──
// Protected by CRON_SECRET header
app.post('/cron-digest', async (req, res) => {
  if (req.headers['x-cron-secret'] !== CRON_SECRET) return res.status(401).json({ error:'Unauthorized' });
  const store  = loadStore();
  const now    = new Date();
  const due    = Object.entries(store).filter(([,v]) => v.nextSend && new Date(v.nextSend) <= now);
  const results = [];
  for (const [id, entry] of due) {
    try {
      await sendDigest(entry);
      store[id].lastSent = now.toISOString();
      store[id].nextSend = nextSendDate(entry.frequency);
      results.push({ id, email:entry.email, status:'sent' });
    } catch(e) {
      results.push({ id, email:entry.email, status:'error', error:e.message });
    }
  }
  saveStore(store);
  res.json({ processed: due.length, results });
});

// ── Helpers ──────────────────────────────────────────────────
function nextSendDate(frequency) {
  const d = new Date();
  if (frequency === 'daily')   d.setDate(d.getDate() + 1);
  if (frequency === 'weekly')  d.setDate(d.getDate() + 7);
  if (frequency === 'monthly') d.setMonth(d.getMonth() + 1);
  return d.toISOString();
}

async function sendDigest(entry) {
  // Fetch articles
  const researchRes = await fetch(`http://localhost:${PORT}/research`, {
    method:'POST', headers:{ 'Content-Type':'application/json' },
    body: JSON.stringify({ reflection:entry.reflection, unansweredQuestions:entry.unansweredQuestions, category:entry.category, abstract:entry.abstract })
  });
  const { articles=[], queries=[] } = await researchRes.json();

  const html = buildEmailHTML(entry, articles, queries);
  const text = buildEmailText(entry, articles);

  const r = await fetch('https://api.resend.com/emails', {
    method:'POST',
    headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${RESEND_API_KEY}` },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to:   [entry.email],
      subject: `SciJudge Study Digest — ${entry.category || 'Science Fair'}`,
      html, text
    })
  });
  if (!r.ok) { const e = await r.text(); throw new Error('Resend error: ' + e); }
}

function buildEmailHTML(entry, articles, queries) {
  const articleRows = articles.map(a => `
    <tr>
      <td style="padding:14px 0;border-bottom:1px solid #e8edf2;vertical-align:top">
        <a href="${a.url}" style="color:#0077a8;font-size:15px;font-weight:600;text-decoration:none">${a.title}</a>
        <div style="color:#666;font-size:12px;margin-top:3px">${a.authors}${a.year?' · '+a.year:''} · <span style="color:#0077a8">${a.source}</span></div>
        <div style="color:#444;font-size:13px;margin-top:6px;line-height:1.5">${a.abstract}</div>
      </td>
    </tr>`).join('');

  const gapItems = [
    entry.reflection?.wrong   ? `<li>${entry.reflection.wrong}</li>`   : '',
    entry.reflection?.unclear ? `<li>${entry.reflection.unclear}</li>` : '',
    ...(entry.unansweredQuestions||[]).map(q => `<li>${q}</li>`)
  ].filter(Boolean).join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a1a">
  <div style="background:#050d1a;border-radius:10px;padding:24px;margin-bottom:24px">
    <div style="color:#00c8f0;font-size:22px;font-weight:700">⬡ SciJudge</div>
    <div style="color:#aac;font-size:14px;margin-top:4px">Science Fair Study Digest · ${entry.frequency.charAt(0).toUpperCase()+entry.frequency.slice(1)}</div>
  </div>

  ${gapItems ? `<div style="background:#f0f7ff;border-left:3px solid #0077a8;border-radius:4px;padding:14px 18px;margin-bottom:22px">
    <div style="font-weight:700;font-size:13px;color:#0077a8;margin-bottom:8px;letter-spacing:0.5px;text-transform:uppercase">Your Study Focus</div>
    <ul style="margin:0;padding-left:18px;color:#333;font-size:14px;line-height:1.7">${gapItems}</ul>
  </div>` : ''}

  <div style="font-weight:700;font-size:18px;margin-bottom:4px">Recommended Reading</div>
  <div style="color:#666;font-size:13px;margin-bottom:16px">Curated from arXiv & Semantic Scholar based on your gaps</div>

  <table style="width:100%;border-collapse:collapse">${articleRows}</table>

  <div style="margin-top:28px;padding-top:16px;border-top:1px solid #eee;color:#999;font-size:11px">
    Sent by SciJudge · <a href="#" style="color:#999">Unsubscribe</a>
  </div>
</body></html>`;
}

function buildEmailText(entry, articles) {
  const lines = ['SciJudge Study Digest', '='.repeat(40), ''];
  if (entry.reflection?.wrong)   lines.push('What went wrong: ' + entry.reflection.wrong, '');
  if (entry.reflection?.unclear) lines.push('What I didn\'t understand: ' + entry.reflection.unclear, '');
  if (entry.unansweredQuestions?.length) lines.push('Unanswered questions:', ...entry.unansweredQuestions.map(q=>' • '+q), '');
  lines.push('RECOMMENDED READING', '-'.repeat(40));
  articles.forEach(a => lines.push(`\n${a.title}`, `${a.authors} (${a.year}) — ${a.source}`, a.url, ''));
  return lines.join('\n');
}

app.listen(PORT, () => console.log(`SciJudge server v3 running on port ${PORT}`));