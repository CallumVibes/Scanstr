/**
 * Scanstr describe-proxy — Cloudflare Worker.
 *
 * Holds the ppq.ai key server-side so it never reaches a browser, and only ever
 * exposes one narrow operation: describe a photo. Nobody holding the public URL
 * can pivot the key to video generation or anything else on the account.
 *
 * Deploy (no tooling needed, works from a phone):
 *   1. dash.cloudflare.com -> Workers & Pages -> Create -> Worker
 *   2. Edit code, paste this file, Deploy
 *   3. Settings -> Variables -> add a SECRET named PPQ_API_KEY (your sk-... key)
 *   4. Optional plain variables: ALLOWED_ORIGINS, MODEL, HOURLY_PER_IP, DAILY_TOTAL
 *   5. Put the worker URL into Scanstr (Me tab -> Photo descriptions)
 *
 * Keep a small balance on the ppq.ai account. The limits below are a deterrent
 * against casual abuse, not a billing guarantee — the only hard cap is the money
 * actually sitting in the account.
 */

const DEFAULTS = {
  MODEL: 'claude-sonnet-5.5',
  ALLOWED_ORIGINS: 'https://callumvibes.github.io',
  HOURLY_PER_IP: '30',
  DAILY_TOTAL: '2000',
  MAX_BYTES: '1600000'        // ~1.6 MB; Scanstr sends a 1600px JPEG, well under
};
const cfg = (env, k) => (env && env[k]) || DEFAULTS[k];

const CATEGORIES = ['street-art','graffiti','sculpture','plaque','viewpoint','oddity','poi'];

const PROMPT = `You are labelling a photograph for a map of street art and points of interest.

Reply with JSON only, no prose, no code fence:
{"category":"<one of ${CATEGORIES.join('|')}>","description":"<max 20 words>","alt":"<max 25 words>"}

Rules:
- description: what the thing is and what it looks like. No preamble, no "this image shows".
- Never guess a place name, street, city, artist or title. You cannot know them.
- Do not describe or identify any person. If people are present, ignore them.
- If the photo shows nothing worth mapping, use category "poi" and say so plainly in description.`;

function cors(origin, env) {
  const allowed = cfg(env, 'ALLOWED_ORIGINS').split(',').map(s => s.trim()).filter(Boolean);
  const ok = origin && (allowed.includes('*') || allowed.includes(origin));
  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0] || '',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}
const json = (body, status, headers) =>
  new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', ...headers }
  });

/**
 * Counter kept in the edge cache. Not transactional, so a determined attacker
 * racing many requests can overshoot — it stops casual abuse and runaway loops,
 * which is what it is for. Bind KV and swap this out if you need it tighter.
 */
async function bump(key, limit, ttl) {
  const cache = caches.default;
  const url = `https://rl.scanstr.invalid/${encodeURIComponent(key)}`;
  let n = 0;
  const hit = await cache.match(url);
  if (hit) n = parseInt(await hit.text(), 10) || 0;
  if (n >= limit) return false;
  await cache.put(url, new Response(String(n + 1), {
    headers: { 'Cache-Control': `max-age=${ttl}` }
  }));
  return true;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const head = cors(origin, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: head });
    if (request.method !== 'POST') return json({ error: 'POST an image' }, 405, head);
    if (!env || !env.PPQ_API_KEY) return json({ error: 'Worker is missing its PPQ_API_KEY secret' }, 500, head);

    const allowed = cfg(env, 'ALLOWED_ORIGINS').split(',').map(s => s.trim());
    if (!allowed.includes('*') && origin && !allowed.includes(origin)) {
      return json({ error: 'Origin not allowed' }, 403, head);
    }

    let body;
    try { body = await request.json(); }
    catch { return json({ error: 'Expected JSON' }, 400, head); }

    const dataUrl = body && body.image;
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return json({ error: 'image must be a data: URL' }, 400, head);
    }
    // base64 inflates by ~4/3; compare against the decoded size
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    if (b64.length * 0.75 > parseInt(cfg(env, 'MAX_BYTES'), 10)) {
      return json({ error: 'Image too large' }, 413, head);
    }

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const hour = Math.floor(Date.now() / 3600000);
    const day = Math.floor(Date.now() / 86400000);
    if (!await bump(`ip:${ip}:${hour}`, parseInt(cfg(env, 'HOURLY_PER_IP'), 10), 3600)) {
      return json({ error: 'Rate limit reached. Try again later.' }, 429, head);
    }
    if (!await bump(`all:${day}`, parseInt(cfg(env, 'DAILY_TOTAL'), 10), 86400)) {
      return json({ error: 'Daily limit reached for everyone. Try again tomorrow.' }, 429, head);
    }

    let upstream;
    try {
      upstream = await fetch('https://api.ppq.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.PPQ_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: cfg(env, 'MODEL'),
          max_tokens: 300,
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: PROMPT },
              { type: 'image_url', image_url: { url: dataUrl } }
            ]
          }]
        })
      });
    } catch (e) {
      return json({ error: 'Could not reach the model service' }, 502, head);
    }

    if (!upstream.ok) {
      const detail = (await upstream.text()).slice(0, 300);
      return json({ error: `Model service said ${upstream.status}`, detail }, 502, head);
    }

    let text = '';
    try {
      const data = await upstream.json();
      text = data?.choices?.[0]?.message?.content ?? '';
      if (Array.isArray(text)) text = text.map(p => p.text || '').join('');
    } catch {
      return json({ error: 'Unreadable response from the model service' }, 502, head);
    }

    // models wrap JSON in prose or a fence often enough to be worth handling
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return json({ error: 'Model did not return JSON', raw: text.slice(0, 200) }, 502, head);

    let out;
    try { out = JSON.parse(m[0]); }
    catch { return json({ error: 'Model JSON did not parse', raw: m[0].slice(0, 200) }, 502, head); }

    const clean = s => typeof s === 'string' ? s.trim().replace(/\s+/g, ' ').slice(0, 300) : '';
    return json({
      category: CATEGORIES.includes(out.category) ? out.category : 'poi',
      description: clean(out.description),
      alt: clean(out.alt)
    }, 200, head);
  }
};
