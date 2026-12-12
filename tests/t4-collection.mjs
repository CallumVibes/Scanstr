// t4 — collection stats, mainly the streak date maths, which is easy to get
// subtly wrong and silently resets people's streaks.
import { readFileSync } from 'fs';

const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const a = src.indexOf('const dayOf ='), b = src.indexOf('function renderStats(');
if (a < 0 || b < 0) { console.error('FAIL could not extract stats'); process.exit(1); }

const DAY = 86400;
const mk = (ts, extra={}) => ({ at: ts, gh:'gcqds9ws', cat:'street-art', addr:'a:'+ts, ...extra });

async function load(scans) {
  return import('data:text/javascript,' + encodeURIComponent(
    `const localGet = () => (${JSON.stringify(scans)});\n` +
    src.slice(a, b) + '\nexport {dayOf, stats};'));
}

let pass = 0, fail = 0;
const ok = (n, c, x='') => { c ? (pass++, console.log('  ok   '+n)) : (fail++, console.log('  FAIL '+n+(x?' — '+x:''))); };

const now = Math.floor(Date.now()/1000);

// dayOf must bucket by LOCAL day, not UTC day
{
  const { dayOf } = await load([]);
  const off = new Date().getTimezoneOffset()*60;         // seconds, positive = west of UTC
  const localMidnight = Math.floor((now - off)/DAY)*DAY + off;
  ok('same local day either side of noon',
     dayOf(localMidnight + 3600) === dayOf(localMidnight + 20*3600));
  ok('midnight starts a new local day',
     dayOf(localMidnight - 60) === dayOf(localMidnight) - 1,
     `${dayOf(localMidnight-60)} vs ${dayOf(localMidnight)}`);
}

// streaks
{
  const s = (await load([])).stats();
  ok('empty store: no streak', s.streak === 0 && s.total === 0);
}
{
  const s = (await load([mk(now)])).stats();
  ok('one scan today: streak 1', s.streak === 1, String(s.streak));
}
{
  const s = (await load([mk(now), mk(now - DAY), mk(now - 2*DAY)])).stats();
  ok('three consecutive days: streak 3', s.streak === 3, String(s.streak));
}
{
  // several scans in one day must not inflate the streak
  const s = (await load([mk(now), mk(now-60), mk(now-120), mk(now - DAY)])).stats();
  ok('multiple scans in a day count once', s.streak === 2, String(s.streak));
}
{
  // yesterday but not today: the streak is still alive
  const s = (await load([mk(now - DAY), mk(now - 2*DAY)])).stats();
  ok('yesterday keeps the streak alive', s.streak === 2, String(s.streak));
}
{
  // a gap breaks it
  const s = (await load([mk(now), mk(now - 3*DAY), mk(now - 4*DAY)])).stats();
  ok('a gap breaks the streak', s.streak === 1, String(s.streak));
}
{
  const s = (await load([mk(now - 5*DAY)])).stats();
  ok('stale scan: streak 0', s.streak === 0, String(s.streak));
}

// counts
{
  const s = (await load([
    mk(now, {first:true,  gh:'gcqds9ws', cat:'street-art', addr:'x1'}),
    mk(now, {first:false, gh:'gcqdt11z', cat:'sculpture',  addr:'x2'}),
    mk(now, {first:true,  gh:'gcqds8aa', cat:'street-art', addr:'x3'})
  ])).stats();
  ok('total', s.total === 3, String(s.total));
  ok('first finds counted', s.firsts === 2, String(s.firsts));
  ok('areas by 5-char cell', s.areas === 2, String(s.areas));
  ok('categories', s.cats === 2, String(s.cats));
  ok('scanned set holds addrs', s.scanned.size === 3);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
