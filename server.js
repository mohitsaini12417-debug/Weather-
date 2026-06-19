const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ─── n8n webhook URL ──────────────────────────────────────────────
// Replace this with your actual n8n webhook production URL
const N8N_WEBHOOK_URL =
  process.env.N8N_WEBHOOK_URL ||
  'https://mohitsaini001.app.n8n.cloud/webhook/ok';

// ─── CORS ─────────────────────────────────────────────────────────
app.use(
  cors({
    origin: [
      /^http:\/\/localhost(:\d+)?$/,
      /^http:\/\/127\.0\.0\.1(:\d+)?$/,
    ],
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
  })
);

// ─── Body parser ──────────────────────────────────────────────────
app.use(express.json());

// ─── Static files (serve waypoint.html etc.) ──────────────────────
app.use(express.static(path.join(__dirname)));

// ─── POST /api/generate-itinerary ─────────────────────────────────
app.post('/api/generate-itinerary', async (req, res) => {
  const { start_point, destination, start_date, days, email } = req.body;

  // ── Validate required fields ──────────────────────────────────
  const missing = [];
  if (!start_point) missing.push('start_point');
  if (!destination) missing.push('destination');
  if (!start_date) missing.push('start_date');
  if (days === undefined || days === null) missing.push('days');

  if (missing.length) {
    return res.status(400).json({
      error: 'Missing required fields',
      missing,
    });
  }

  // ── Forward to n8n webhook ────────────────────────────────────
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000); // 30 s

  try {
    const payload = { start_point, destination, start_date, days, email: email || null };
    console.log(`→ Forwarding to n8n: ${JSON.stringify(payload)}`);

    const upstream = await fetch(N8N_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    // Read response text first so we can validate it
    const rawText = await upstream.text();

    if (!upstream.ok) {
      console.error(`← n8n responded ${upstream.status}: ${rawText.slice(0, 500)}`);
      return res.status(502).json({
        error: 'Upstream webhook returned an error',
        status: upstream.status,
        detail: rawText.slice(0, 300),
      });
    }

    // Try to parse as JSON
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      console.error('← n8n returned malformed JSON:', rawText.slice(0, 500));
      return res.status(502).json({
        error: 'Upstream webhook returned malformed JSON',
        detail: rawText.slice(0, 300),
      });
    }

    console.log('← n8n response OK');
    return res.json(data);
  } catch (err) {
    clearTimeout(timeout);

    if (err.name === 'AbortError') {
      console.error('← n8n webhook timed out (30 s)');
      return res.status(504).json({
        error: 'Upstream webhook timed out after 30 seconds',
      });
    }

    console.error('← n8n fetch error:', err.message);
    return res.status(502).json({
      error: 'Could not reach the upstream webhook',
      detail: err.message,
    });
  }
});

// ─── Fallback → serve index ───────────────────────────────────────
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ─── Start ────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n  ✦ Waypoint server running at http://localhost:${PORT}`);
  console.log(`  ✦ n8n webhook target: ${N8N_WEBHOOK_URL}\n`);
});
