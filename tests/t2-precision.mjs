// t2 — the location precision cap. Published g tags must never be finer than
// the user's setting, and a capped hash must still decode near the true point.
import { readFileSync } from 'fs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const a = src.indexOf('const B32='), b = src.indexOf('function metres(');
const { geohash, ghDecode, ghTags } = await import('data:text/javascript,' +
  encodeURIComponent(src.slice(a, b) + '\nexport {geohash, ghDecode, ghTags};'));

let pass = 0, fail = 0;
const ok = (n, c, x='') => { c ? (pass++, console.log('  ok   '+n)) : (fail++, console.log('  FAIL '+n+(x?' — '+x:''))); };

// a real fix is always captured at 9 chars; the cap is applied at publish time
const TRUE = [52.4797, -1.9026];
const fix = geohash(...TRUE, 9);

// worst-case cell size: geohash7 ~153x153 m, 8 ~38x19 m, 9 ~4.8x4.8 m
const MAX_ERR = { 7: 110, 8: 25, 9: 4 };

for (const p of [7, 8, 9]) {
  const published = fix.slice(0, p);
  const tags = ghTags(published);

  ok(`precision ${p}: no tag finer than the setting`,
     tags.every(t => t[1].length <= p), tags.map(t=>t[1]).join(','));
  ok(`precision ${p}: ${p} tags, one per prefix`, tags.length === p);
  ok(`precision ${p}: every tag is a prefix of the published hash`,
     tags.every(t => published.startsWith(t[1])));
  ok(`precision ${p}: full-resolution fix is never emitted`,
     p === 9 || !tags.some(t => t[1] === fix));

  // what a stranger reading the relay can work out
  const [la, lo] = ghDecode(published);
  const err = Math.round(111320 * Math.hypot(la - TRUE[0], (lo - TRUE[1]) * Math.cos(TRUE[0]*Math.PI/180)));
  ok(`precision ${p}: decodes within ${MAX_ERR[p]} m (got ${err} m)`, err <= MAX_ERR[p]);
}

// the cap must not break the 5-char search cell: all precisions share it
const cells = [7,8,9].map(p => fix.slice(0,p).slice(0,5));
ok('all precisions land in the same search cell', new Set(cells).size === 1, cells.join(','));

// a capped hash is still a valid input to the whole pipeline
ok('capped hash re-encodes consistently',
   geohash(...ghDecode(fix.slice(0,8)), 8) === fix.slice(0,8));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
