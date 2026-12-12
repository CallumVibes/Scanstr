// t3 — photo preparation, run in real Chromium because stripMetadata depends on
// createImageBitmap and canvas. Verifies the shipped function actually removes
// GPS and device EXIF rather than merely intending to.
//
//   node tests/t3-exif.mjs
//
// Needs playwright. If it is not resolvable, the test skips rather than fails.
import { readFileSync } from 'fs';

let chromium;
try {
  const req = (await import('module')).createRequire(import.meta.url);
  chromium = req('playwright').chromium;
} catch {
  console.log('  skip  playwright not available'); process.exit(0);
}

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const a = html.indexOf('const MAX_EDGE'), b = html.indexOf('/* ---------- blossom upload');
if (a < 0 || b < 0) { console.error('FAIL could not find stripMetadata in index.html'); process.exit(1); }
const fn = html.slice(a, b);
const jpeg = readFileSync(new URL('./fixtures/exif-phone.jpg', import.meta.url)).toString('base64');

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto('about:blank');
const r = await page.evaluate(async ({ fn, jpeg }) => {
  eval(fn);
  const bin = atob(jpeg), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const file = new File([u8], 'phone.jpg', { type: 'image/jpeg' });
  const blob = await stripMetadata(file);
  const out = new Uint8Array(await blob.arrayBuffer());
  const bmp = await createImageBitmap(blob);
  const txt = new TextDecoder('latin1').decode(out);
  return { size: blob.size, type: blob.type, w: bmp.width, h: bmp.height,
           srcSize: u8.length, hasExif: txt.includes('Exif\0\0'),
           hasMake: txt.includes('ACME'), hasSerial: txt.includes('Serial 9931') };
}, { fn, jpeg });
await browser.close();

let pass = 0, fail = 0;
const ok = (n, c, x='') => { c ? (pass++, console.log('  ok   '+n)) : (fail++, console.log('  FAIL '+n+(x?' — '+x:''))); };

ok('Exif block removed', !r.hasExif);
ok('device make removed', !r.hasMake);
ok('device serial removed', !r.hasSerial);
ok('output is jpeg', r.type === 'image/jpeg');
ok('longest edge capped at 1600', Math.max(r.w, r.h) <= 1600, `${r.w}x${r.h}`);
ok('EXIF rotation baked in (portrait from landscape+rot90)', r.h > r.w, `${r.w}x${r.h}`);
ok('smaller than source', r.size < r.srcSize, `${r.size} vs ${r.srcSize}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
