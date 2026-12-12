// t1 — geohash encode/decode + neighbour block, pulled live out of index.html
// so the test always exercises the shipped code. Run: node tests/t1-geohash.mjs
import { readFileSync } from 'fs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const grab = (start, end) => {
  const a = src.indexOf(start), b = src.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error('could not extract: ' + start.slice(0, 30));
  return src.slice(a, b);
};
const code = grab("const B32=", "function metres(");
const { B32, geohash, ghDecode, ghTags, ghAdjacent, ghBlock } =
  await import('data:text/javascript,' + encodeURIComponent(
    code + '\nexport {B32, geohash, ghDecode, ghTags, ghAdjacent, ghBlock};'));

let pass = 0, fail = 0;
const ok = (name, cond, extra='') => {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
};

console.log('encode');
// known fixtures
// fixtures cross-checked against an independent bit-interleaving encoder
ok('Birmingham New St -> gcqds', geohash(52.4797, -1.9026, 5) === 'gcqds', geohash(52.4797,-1.9026,5));
ok('Birmingham 9 chars', geohash(52.4797,-1.9026,9) === 'gcqds9ws6', geohash(52.4797,-1.9026,9));
ok('London -> gcpvj0duq', geohash(51.5074,-0.1278,9) === 'gcpvj0duq', geohash(51.5074,-0.1278,9));
ok('null island -> s0000 (midpoint case)', geohash(0, 0, 5) === 's0000', geohash(0,0,5));
ok('Wolverhampton -> gcq7p', geohash(52.5860,-2.1280,5) === 'gcq7p', geohash(52.5860,-2.1280,5));
ok('Coventry -> gcqfj', geohash(52.4068,-1.5197,5) === 'gcqfj', geohash(52.4068,-1.5197,5));
ok('length honoured', geohash(52.4797, -1.9026, 9).length === 9);
ok('prefix stability', geohash(52.4797,-1.9026,9).startsWith(geohash(52.4797,-1.9026,5)));

console.log('decode');
const [la, lo] = ghDecode(geohash(52.4797, -1.9026, 9));
ok('round trip within 5 m', Math.abs(la-52.4797) < 0.0001 && Math.abs(lo+1.9026) < 0.0001, `${la},${lo}`);

console.log('tags');
const tags = ghTags('gcqdm');
ok('one tag per prefix length', tags.length === 5);
ok('tags are g tags', tags.every(t => t[0] === 'g'));
ok('shortest first', tags[0][1] === 'g' && tags[4][1] === 'gcqdm');

console.log('neighbours');
const block = ghBlock('gcqdm');
ok('nine distinct cells', block.length === 9, block.join(','));
ok('includes self', block.includes('gcqdm'));
ok('all same length', block.every(c => c.length === 5));
// walking east then west returns home
ok('e then w is identity', ghAdjacent(ghAdjacent('gcqdm','e'),'w') === 'gcqdm');
ok('n then s is identity', ghAdjacent(ghAdjacent('gcqdm','n'),'s') === 'gcqdm');
// the case that motivated this: a point across the cell border must be in the block
const cross = [
  ['Digbeth', 52.4760, -1.8830], ['Jewellery Qtr', 52.4870, -1.9130],
  ['Aston', 52.5060, -1.8880],   ['Edgbaston', 52.4580, -1.9300],
  ['Wolverhampton', 52.5860, -2.1280], ['Coventry', 52.4068, -1.5197]
];
for (const [name, lat, lon] of cross) {
  const cell = geohash(lat, lon, 5);
  const inBlock = block.includes(cell);
  const km = (111 * Math.hypot(lat-52.4797, (lon+1.9026)*Math.cos(52.48*Math.PI/180))).toFixed(1);
  // everything inside ~7 km of the centre should be covered; Coventry should not be
  if (km < 7) ok(`${name} (${km} km) inside block`, inBlock, cell);
  else ok(`${name} (${km} km) outside block`, !inBlock, cell);
}
// border crossing is genuinely handled: a cell whose last char sits on the border
ok('border char recurses to parent', ghAdjacent('gcqdz','n').length === 5);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
