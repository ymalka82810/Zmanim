/**
 * מריץ את כל בדיקות הפרודקשן, או רק חלק מהן כדי שכמה תהליכים ירוצו במקביל באותו זמן בערך.
 *
 *   node test/run.js                 – הכל (npm test)
 *   node test/run.js --shard=2/4     – החלק השני מתוך ארבעה (ה-workflow ב-.github/workflows/test.yml)
 *   node test/run.js --list=4        – איזו יחידה בכל חלק, והזמן המשוער של כל חלק
 *   node test/run.js --measure       – מודד כל יחידה, כדי לעדכן את WEIGHTS כשבדיקה משתנה
 *
 * החלוקה: כל יחידה עם זמן משוער (WEIGHTS, במילישניות), והיחידות מחולקות לחלקים בשיטת LPT – מהארוכה לקצרה,
 * כל אחת לחלק שהזמן שלו הכי קצר עד עכשיו. כך החלקים יוצאים שווים בערך, והחלוקה קבועה (לא תלויה במחשב).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UNITS as VERIFY, runUnits } from './verify.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const node = (...args) => () => run(process.execPath, args);
function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
  return r.status === 0 ? 0 : 1;
}

/** קבצי JavaScript של האתר (בלי ספריות חיצוניות וקוד שנוצר אוטומטית) */
const siteJs = () => spawnSync('git', ['ls-files', '*.js', '*.mjs'], { cwd: ROOT, encoding: 'utf8' }).stdout
  .split('\n').filter(f => f && !/^(vendor|android|node_modules)\/|_generated\//.test(f));

const EXTRA = {
  // חלון התאריכים של הקופה מול טעינת כל ההיסטוריה
  fundWindow: node('test/fund-window.js'),
  // בדיקת טיפוסים של צד השרת (Convex) – אותה בדיקה ש-npx convex deploy עושה לפני פריסה
  typecheck: () => { console.log('בדיקת טיפוסים, convex/'); return run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'convex', '--noEmit']); },
  // כל קובץ JavaScript של האתר נטען בלי שגיאת תחביר
  syntax: () => {
    console.log('תחביר, קבצי JavaScript של האתר');
    let bad = 0;
    for (const f of siteJs()) bad += run(process.execPath, ['--check', f]);
    return bad;
  },
  // sw.js מעודכן לקבצים שבפועל (npm run build:sw לפני commit), אחרת מכשירים לא יקבלו את הגרסה החדשה
  swFresh: () => {
    console.log('sw.js מעודכן (npm run build:sw)');
    const before = readFileSync(ROOT + 'sw.js', 'utf8');
    if (run(process.execPath, ['tools/build-sw.js'])) return 1;
    const after = readFileSync(ROOT + 'sw.js', 'utf8');
    if (before === after) return 0;
    console.log('  ✗ sw.js לא מעודכן: הריצו npm run build:sw ועשו commit לשינוי');
    return 1;
  },
};

const UNITS = { ...Object.fromEntries(Object.keys(VERIFY).map(k => [k, () => runUnits([k])])), ...EXTRA };

/** זמן משוער לכל יחידה, במילישניות (node test/run.js --measure) */
const WEIGHTS = {
  dates: 115, datesWide: 354, yomTovIL: 79, yomTovDiaspora: 58, parashotIL: 27, parashotDiaspora: 20, moadim: 239,
  zmanim0: 728, zmanim1: 587, zmanim2: 604, zmanim3: 684, zmanim4: 627, zmanim5: 725,
  fundWindow: 140, typecheck: 1500, syntax: 1250, swFresh: 200,
};

function shards(n) {
  const out = Array.from({ length: n }, () => ({ units: [], ms: 0 }));
  const names = Object.keys(UNITS).sort((a, b) => (WEIGHTS[b] ?? 500) - (WEIGHTS[a] ?? 500) || a.localeCompare(b));
  for (const name of names) {
    const s = out.reduce((a, b) => b.ms < a.ms ? b : a);
    s.units.push(name);
    s.ms += WEIGHTS[name] ?? 500;
  }
  return out;
}

const arg = name => (process.argv.find(a => a.startsWith('--' + name)) || '').split('=')[1];

if (process.argv.includes('--measure')) {
  for (const [name, fn] of Object.entries(UNITS)) {
    const t = Date.now();
    fn();
    console.error(name + ': ' + (Date.now() - t) + 'ms');
  }
  process.exit(0);
}

if (arg('list')) {
  shards(+arg('list')).forEach((s, i) => console.log((i + 1) + ': ~' + s.ms + 'ms  ' + s.units.join(', ')));
  process.exit(0);
}

let names = Object.keys(UNITS);
const shard = arg('shard');
if (shard) {
  const [i, n] = shard.split('/').map(Number);
  if (!(n >= 1 && i >= 1 && i <= n)) { console.error('--shard=i/n, למשל --shard=1/4'); process.exit(2); }
  names = shards(n)[i - 1].units;
  console.log('חלק ' + i + ' מתוך ' + n + ': ' + names.join(', ') + '\n');
}

let failures = 0;
for (const name of names) failures += UNITS[name]();
console.log(failures ? '\n' + failures + ' שגיאות' : '\nהכל תקין ✓');
process.exit(failures ? 1 : 0);
