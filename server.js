const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
// Nebius Power-Up proof: active server-side calls to Token Factory.
// NEBIUS_MODEL_ID must be an active catalog model loaded from env.
const NEBIUS_BASE_URL = process.env.NEBIUS_BASE_URL || 'https://api.tokenfactory.nebius.com/v1';
const NEBIUS_MODEL_ID = process.env.NEBIUS_MODEL_ID || 'Qwen/Qwen3-30B-A3B-Instruct-2507';

// Key comes from env, or from a mounted secret file (Render secret files
// live at /etc/secrets/<name>) so the value never sits in the repo or chat.
const SECRET_FILE = process.env.NEBIUS_SECRET_FILE || '/etc/secrets/nebius.env';
function nebiusKey() {
  if (process.env.NEBIUS_API_KEY) return process.env.NEBIUS_API_KEY;
  try {
    const m = fs.readFileSync(SECRET_FILE, 'utf8').match(/^NEBIUS_API_KEY=(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, '');
  } catch {}
  return '';
}

async function callNebius({ role, topic }, fetchImpl = fetch) {
  const started = Date.now();
  const res = await fetchImpl(`${NEBIUS_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${nebiusKey()}`,
    },
    body: JSON.stringify({
      model: NEBIUS_MODEL_ID,
      messages: [
        { role: 'system', content: 'You are a concise interview coach. Never invent facts about the candidate. Give 3 rapid-fire questions with one-line answer hints.' },
        { role: 'user', content: `Role: ${role}. Topic: ${topic}.` },
      ],
      max_tokens: 400,
    }),
  });
  if (!res.ok) throw new Error(`Nebius ${res.status}`);
  const data = await res.json();
  const latencyMs = Date.now() - started;
  const tokens = data.usage?.completion_tokens || 0;
  return {
    text: data.choices?.[0]?.message?.content || '',
    telemetry: {
      model: data.model || NEBIUS_MODEL_ID,
      latencyMs,
      tokensPerSec: latencyMs ? Math.round((tokens / latencyMs) * 1000) : 0,
    },
  };
}

const server = http.createServer(async (req, res) => {
  if (req.url === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }
  if (req.url === '/api/prep' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const { role = 'Full Stack Developer', topic = 'React and APIs' } = JSON.parse(body || '{}');
        if (!nebiusKey()) throw new Error('Live generation is being switched on right now — please try again in a bit.');
        const out = await callNebius({ role: String(role).slice(0, 80), topic: String(topic).slice(0, 120) });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out));
      } catch (e) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  const file = path.join(__dirname, 'index.html');
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(fs.readFileSync(file));
});

if (require.main === module) server.listen(PORT, () => console.log(`listening ${PORT}`));
module.exports = { callNebius, nebiusKey, NEBIUS_BASE_URL, NEBIUS_MODEL_ID };
