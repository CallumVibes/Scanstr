// t5 — the describe-proxy: input validation, rate limits, CORS, and the
// JSON-out-of-prose parsing that models make necessary.
import worker from '../worker/worker.js';

// in-memory stand-ins for the Workers runtime
const store = new Map();
globalThis.caches = { default: {
  async match(k){ return store.has(k) ? new Response(store.get(k)) : undefined; },
  async put(k, v){ store.set(k, await v.text()); }
}};

const ORIGIN = 'https://callumvibes.github.io';
const ENV = { PPQ_API_KEY: 'sk-test', ALLOWED_ORIGINS: ORIGIN, HOURLY_PER_IP: '3', DAILY_TOTAL: '100' };
const PIX = 'data:image/jpeg;base64,' + 'A'.repeat(400);

let upstream = () => new Response(JSON.stringify({
  choices: [{ message: { content: '{"category":"street-art","description":"Geometric mural in pink and teal on brick.","alt":"A mural of pink and teal shapes."}' } }]
}), { status: 200 });
globalThis.fetch = async () => upstream();

const req = (body, { ip='1.2.3.4', origin=ORIGIN, method='POST' } = {}) =>
  new Request('https://w.example/', {
    method,
    headers: { 'Content-Type':'application/json', 'Origin':origin, 'CF-Connecting-IP':ip },
    body: method === 'POST' ? JSON.stringify(body) : undefined
  });

let pass=0, fail=0;
const ok=(n,c,x='')=>{ c?(pass++,console.log('  ok   '+n)):(fail++,console.log('  FAIL '+n+(x?' — '+x:''))); };

// happy path
{
  const r = await worker.fetch(req({ image: PIX }), ENV);
  const j = await r.json();
  ok('200 on a valid image', r.status === 200, String(r.status));
  ok('category passed through', j.category === 'street-art', j.category);
  ok('description returned', j.description.startsWith('Geometric mural'), j.description);
  ok('alt returned', !!j.alt);
  ok('CORS echoes the allowed origin', r.headers.get('Access-Control-Allow-Origin') === ORIGIN);
}
// preflight
{
  const r = await worker.fetch(req(null, { method:'OPTIONS' }), ENV);
  ok('OPTIONS preflight is 204', r.status === 204, String(r.status));
}
// validation
{
  ok('GET rejected', (await worker.fetch(req(null,{method:'GET'}), ENV)).status === 405);
  ok('non-image rejected', (await worker.fetch(req({ image:'hello' }, {ip:'9.9.9.9'}), ENV)).status === 400);
  ok('missing key is a server error',
     (await worker.fetch(req({image:PIX},{ip:'9.9.9.8'}), { ALLOWED_ORIGINS: ORIGIN })).status === 500);
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(3_000_000);
  ok('oversized image rejected', (await worker.fetch(req({ image: big }, {ip:'9.9.9.7'}), ENV)).status === 413);
}
// foreign origin
{
  const r = await worker.fetch(req({ image: PIX }, { origin:'https://evil.example', ip:'8.8.8.8' }), ENV);
  ok('foreign origin refused', r.status === 403, String(r.status));
}
// per-IP rate limit (3 for this test env)
{
  const ip = '5.5.5.5';
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await worker.fetch(req({ image: PIX }, { ip }), ENV)).status);
  ok('limit lets the first three through', codes.slice(0,3).every(c => c === 200), codes.join(','));
  ok('then returns 429', codes.slice(3).every(c => c === 429), codes.join(','));
  const other = await worker.fetch(req({ image: PIX }, { ip:'6.6.6.6' }), ENV);
  ok('another IP is unaffected', other.status === 200, String(other.status));
}
// models wrapping JSON in prose or a fence
{
  upstream = () => new Response(JSON.stringify({ choices:[{ message:{ content:
    'Sure! Here you go:\n```json\n{"category":"plaque","description":"Cast metal plaque.","alt":"A plaque."}\n```' }}]}), { status:200 });
  const j = await (await worker.fetch(req({ image: PIX }, { ip:'7.7.7.1' }), ENV)).json();
  ok('JSON recovered from a fenced reply', j.category === 'plaque', JSON.stringify(j));
}
// unknown category falls back rather than poisoning the dropdown
{
  upstream = () => new Response(JSON.stringify({ choices:[{ message:{ content:
    '{"category":"spaceship","description":"x","alt":"y"}' }}]}), { status:200 });
  const j = await (await worker.fetch(req({ image: PIX }, { ip:'7.7.7.2' }), ENV)).json();
  ok('unknown category becomes poi', j.category === 'poi', j.category);
}
// upstream failures surface as 502, never as a silent success
{
  upstream = () => new Response('no credit', { status: 402 });
  const r = await worker.fetch(req({ image: PIX }, { ip:'7.7.7.3' }), ENV);
  ok('upstream error becomes 502', r.status === 502, String(r.status));
  const j = await r.json();
  ok('upstream status reported', /402/.test(j.error), j.error);
  ok('the key is never echoed back', !JSON.stringify(j).includes('sk-test'));
}
{
  upstream = () => new Response(JSON.stringify({ choices:[{ message:{ content:'I cannot help with that.' }}]}), { status:200 });
  const r = await worker.fetch(req({ image: PIX }, { ip:'7.7.7.4' }), ENV);
  ok('non-JSON reply becomes 502', r.status === 502, String(r.status));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
