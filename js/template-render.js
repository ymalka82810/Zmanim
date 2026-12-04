/**
 * ציור לוח על גבי תבנית מקובץ ישן: כל אזור מכוסה בצבע הרקע שלו,
 * והערך החדש נכתב במקומו בצבע, בגודל ובגופן של הטקסט המקורי.
 * גופן שמוטמע ב-PDF הוא בדרך כלל חלקי: אות שאין בו נכתבת בגופן חלופי.
 */

import { hebDateString } from './hebrew.js';
import { toYmd } from './dates.js';

const FALLBACK = '"Assistant", Arial, sans-serif';
const SERIF_FALLBACK = '"Frank Ruhl Libre", "David Libre", Georgia, serif';
// pdf.js לא תמיד מזהה גופן עם תגים (למשל David מ-Chrome/Word), ותבניות ישנות נשמרו בלי serif – משלימים לפי שם הגופן
const SERIF_NAME = /serif|times|roman|david|frank|narkis|guttman|keter|hadasim|drugulin|koren|taamey|ezra|sbl|cardo|georgia|garamond/i;

/** גופן חלופי לגופן מהקובץ: קודם הגופן עצמו לפי השם (אם מותקן במכשיר), ואחר כך גופן עברי בסגנון דומה – עם תגים או בלי */
function fallbackCss(f) {
  const serif = f.serif || SERIF_NAME.test(f.family || '');
  return (f.family ? '"' + f.family.replace(/"/g, '') + '", ' : '') + (serif ? SERIF_FALLBACK : FALLBACK);
}

/* ---------- ניתוח צבעים (פעם אחת, בשמירת התבנית) ---------- */

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

function median(list) {
  const out = [0, 1, 2].map(i => { const v = list.map(p => p[i]).sort((a, b) => a - b); return v[v.length >> 1] || 255; });
  return out;
}

/** צבע רקע, צבע טקסט ועובי, לפי הפיקסלים סביב האזור ובתוכו */
export function analyzeSlot(canvas, box) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const pad = 3;
  const x0 = Math.max(0, Math.floor(box.x) - pad), y0 = Math.max(0, Math.floor(box.y) - pad);
  const x1 = Math.min(canvas.width, Math.ceil(box.x + box.w) + pad), y1 = Math.min(canvas.height, Math.ceil(box.y + box.h) + pad);
  if (x1 - x0 < 2 || y1 - y0 < 2) return { bg: '#ffffff', fg: '#000000', bold: false };
  const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data, W = x1 - x0, H = y1 - y0;
  const px = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };

  const ring = [];
  for (let x = 0; x < W; x++) { ring.push(px(x, 0), px(x, H - 1)); }
  for (let y = 0; y < H; y++) { ring.push(px(0, y), px(W - 1, y)); }
  const bg = median(ring);

  const inside = [];
  for (let y = pad; y < H - pad; y++) for (let x = pad; x < W - pad; x++) inside.push(px(x, y));
  const far = inside.map(p => [dist(p, bg), p]).sort((a, b) => b[0] - a[0]);
  const top = far.slice(0, Math.max(1, Math.floor(far.length * 0.08)));
  const fg = top[0] && top[0][0] > 40 ? [0, 1, 2].map(i => top.reduce((s, x) => s + x[1][i], 0) / top.length) : [0, 0, 0];
  // עובי הקו: אורך חציוני של רצפי דיו אופקיים ביחס לגובה האותיות
  const threshold = dist(fg, bg) * 0.5, runs = [];
  for (let y = pad; y < H - pad; y++) {
    let run = 0;
    for (let x = pad; x < W - pad; x++) {
      if (dist(px(x, y), bg) > threshold) run++;
      else if (run) { runs.push(run); run = 0; }
    }
    if (run) runs.push(run);
  }
  runs.sort((a, b) => a - b);
  const stroke = (runs[runs.length >> 1] || 0) / Math.max(1, H - 2 * pad);
  return { bg: hex(bg), fg: hex(fg), bold: stroke > 0.16, stroke };
}

/**
 * התאמת גובה התיבה לדיו בפועל: המיקום מה-PDF מוערך לפי גודל הגופן, ותיבה גבוהה מדי
 * הייתה מכסה גם חלק מהשורה שמעל או מתחת.
 */
export function refineBox(canvas, box) {
  if (!box.size) return box;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const x0 = Math.max(0, Math.floor(box.x)), x1 = Math.min(canvas.width, Math.ceil(box.x + box.w));
  // מעט מעל ומתחת לתחום הרגיל, בשביל ניקוד שנפרד מהשורה
  const reach = Math.ceil(box.size * 0.4);
  const y0 = Math.max(0, Math.floor(box.baseline - box.size * 1.05) - reach), y1 = Math.min(canvas.height, Math.ceil(box.baseline + box.size * 0.4) + reach);
  if (x1 - x0 < 2 || y1 - y0 < 2) return box;
  // קוראים גם מעט מסביב לתיבה, כדי להשלים אות שנחתכה בקצה
  const ext = Math.ceil(box.size * 0.6), xa = Math.max(0, x0 - ext), xb = Math.min(canvas.width, x1 + ext);
  const DW = xb - xa, H = y1 - y0, data = ctx.getImageData(xa, y0, DW, H).data;
  const px = (x, y) => { const i = (y * DW + x - xa) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const bg = median([...Array(x1 - x0).keys()].flatMap(i => [px(x0 + i, 0), px(x0 + i, H - 1)]));
  const inkRow = y => { for (let x = x0; x < x1; x++) if (dist(px(x, y), bg) > 70) return true; return false; };
  // מתחילים מאמצע האותיות ומתרחבים עד שורה ריקה
  let top = Math.min(H - 1, Math.max(0, Math.round(box.baseline - box.size * 0.35) - y0)), bottom = top;
  if (!inkRow(top)) return box;
  while (top > 0 && inkRow(top - 1)) top--;
  while (bottom < H - 1 && inkRow(bottom + 1)) bottom++;
  // "דיו" גבוה בהרבה מהטקסט: הרקע לא אחיד (צבעים, תמונה), ואי אפשר למצוא לפיו את גבולות הטקסט
  if (bottom - top > box.size * 1.5) return box;
  // ניקוד (למשל החולם מעל ו') מופרד מהאותיות בשורה ריקה: בלי זה הוא נשאר בתמונה אחרי המחיקה
  const gapMax = Math.ceil(box.size * 0.25), top0 = top, bottom0 = bottom;
  for (let y = top0 - 1, gap = 0; y >= Math.max(0, top0 - reach) && gap <= gapMax; y--) { if (inkRow(y)) { top = y; gap = 0; } else gap++; }
  for (let y = bottom0 + 1, gap = 0; y <= Math.min(H - 1, bottom0 + reach) && gap <= gapMax; y++) { if (inkRow(y)) { bottom = y; gap = 0; } else gap++; }
  // המיקום האופקי מוערך לפי רוחב תווים, ולפעמים חותך אות: מרחיבים עד עמודה ריקה
  const inkCol = x => { for (let y = top; y <= bottom; y++) if (dist(px(x, y), bg) > 70) return true; return false; };
  let left = x0, right = x1 - 1;
  while (left > xa && inkCol(left)) left--;
  while (right < xb - 1 && inkCol(right)) right++;
  // הגענו עד קצה התחום: זה רקע צבעוני ולא אות שנחתכה
  if (left === xa && xa < x0) left = x0;
  if (right === xb - 1 && xb > x1) right = x1 - 1;
  return { ...box, x: left, w: right - left + 1, y: y0 + top - 2, h: bottom - top + 5 };
}

/**
 * הגובה של הטקסט שבתיבה לפי הדיו בפועל, כשהתיבה גבוהה ממנו ונכנסת לשורה שכנה: { y, h }, או null.
 * בניגוד ל-refineBox, שורה נחשבת שורה של הטקסט רק כשיש בה הרבה דיו – קו דק שעובר בתיבה (הזנב של בועה,
 * קו מסגרת) לא מחבר אותה לשורה שמעליה או מתחתיה
 */
function tightBox(canvas, b) {
  const size = b.size;
  const x0 = Math.max(0, Math.floor(b.x)), x1 = Math.min(canvas.width, Math.ceil(b.x + b.w));
  const y0 = Math.max(0, Math.floor(b.y)), y1 = Math.min(canvas.height, Math.ceil(b.y + b.h));
  const W = x1 - x0, H = y1 - y0;
  if (W < 4 || H < 4) return null;
  const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, W, H).data;
  const px = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const bg = median([...Array(W).keys()].flatMap(x => [px(x, 0), px(x, H - 1)]));
  const count = y => { let n = 0; for (let x = 0; x < W; x++) if (dist(px(x, y), bg) > 70) n++; return n; };
  const rows = [...Array(H).keys()].map(count);
  const thr = Math.max(4, W * 0.015);
  const at = Math.round(b.baseline - size * 0.35) - y0;
  if (at < 0 || at >= H || rows[at] <= thr) return null;
  // מאמצע האותיות לשני הכיוונים, עד שורה כמעט ריקה; רווח קטן (ניקוד, גרש) לא עוצר
  const gapMax = Math.max(2, Math.round(size * 0.12));
  let top = at, bottom = at;
  for (let y = at - 1, gap = 0; y >= 0 && gap <= gapMax; y--) { if (rows[y] > thr) { top = y; gap = 0; } else gap++; }
  for (let y = at + 1, gap = 0; y < H && gap <= gapMax; y++) { if (rows[y] > thr) { bottom = y; gap = 0; } else gap++; }
  // קצוות דקים של אותיות (ל׳ שעולה, ק׳ שיורדת): ממשיכים רק בדיו שמחובר לדיו שכבר בשורות של הטקסט,
  // כדי לא לצרף קו שעובר לידן (הזנב של בועה) או את השורה השכנה
  const ink = (x, y) => dist(px(x, y), bg) > 70;
  const grow = (from, step, reach) => {
    let on = new Uint8Array(W), edge = from;
    for (let x = 0; x < W; x++) if (ink(x, from)) on[x] = 1;
    for (let y = from + step, k = 0; y >= 0 && y < H && k < reach; y += step, k++) {
      if (rows[y] > thr) break;
      const next = new Uint8Array(W);
      let any = false;
      for (let x = 0; x < W; x++) if (ink(x, y) && (on[x] || on[x - 1] || on[x + 1])) { next[x] = 1; any = true; }
      if (!any) break;
      on = next; edge = y;
    }
    return edge;
  };
  const reach = Math.round(size * 0.5);
  top = grow(top, -1, reach);
  bottom = grow(bottom, 1, reach);
  // הדיו ממלא את כל התיבה: אין שורה שכנה בתוכה
  if (top === 0 && bottom === H - 1) return null;
  const ny = y0 + top - 2, nh = bottom - top + 5;
  if (nh >= b.h - 2 || nh < size * 0.4) return null;
  return { y: ny, h: nh };
}

/**
 * ניקוד או סימן שנפרד מהאזור בשורה ריקה, מעליו או מתחתיו: כמה פיקסלים צריך להוסיף למחיקה כדי שלא יישאר בתמונה.
 * בתבניות שנשמרו לפני ש-refineBox כלל אותם, וגם כשהתיבה לא עברה התאמה
 */
export function markMargins(canvas, box) {
  const none = { up: 0, down: 0 }, size = box.size || box.h * 0.72;
  if (!(size > 0)) return none;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const reach = Math.ceil(size * 0.4), gapMax = Math.ceil(size * 0.25);
  const x0 = Math.max(0, Math.floor(box.x)), x1 = Math.min(canvas.width, Math.ceil(box.x + box.w));
  const y0 = Math.max(0, Math.floor(box.y) - reach), y1 = Math.min(canvas.height, Math.ceil(box.y + box.h) + reach);
  if (x1 - x0 < 2 || y1 - y0 < 2) return none;
  const W = x1 - x0, H = y1 - y0, data = ctx.getImageData(x0, y0, W, H).data;
  const px = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  // הרקע: מהשורות הקיצוניות של התחום שנקרא, כמו ב-refineBox
  const bg = median([...Array(W).keys()].flatMap(x => [px(x, 0), px(x, H - 1)]));
  const inkRow = y => { for (let x = 0; x < W; x++) if (dist(px(x, y), bg) > 70) return true; return false; };
  const top = Math.floor(box.y) - y0, bottom = Math.ceil(box.y + box.h) - 1 - y0;
  let up = 0, down = 0;
  for (let y = top - 1, gap = 0; y >= 0 && gap <= gapMax; y--) { if (inkRow(y)) { up = top - y; gap = 0; } else gap++; }
  for (let y = bottom + 1, gap = 0; y < H && gap <= gapMax; y++) { if (inkRow(y)) { down = y - bottom; gap = 0; } else gap++; }
  // דיו שממשיך עד סוף התחום שנבדק אינו ניקוד אלא השורה השכנה (שורה צפופה מעל או מתחת): לא מוחקים ממנה
  if (up && inkRow(0) && y0 > 0) up = 0;
  if (down && inkRow(H - 1) && y1 < canvas.height) down = 0;
  return { up, down };
}

/**
 * שורות הטקסט שבתוך האזור, לפי הפיקסלים (למסמך סרוק): [{ top, bottom }] מלמעלה למטה.
 * ניקוד או קו דק שנפרדו משורה מצורפים אליה
 */
export function inkLines(canvas, box) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(canvas.width, Math.ceil(box.x + box.w)), y1 = Math.min(canvas.height, Math.ceil(box.y + box.h));
  if (x1 - x0 < 2 || y1 - y0 < 2) return [];
  const W = x1 - x0, H = y1 - y0, data = ctx.getImageData(x0, y0, W, H).data;
  const px = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const bg = median([...Array(W).keys()].flatMap(x => [px(x, 0), px(x, H - 1)]));
  // שורה עם דיו: כמה פיקסלים כהים, ולא נקודה בודדת של רעש
  const ink = y => { let n = 0; for (let x = 0; x < W; x++) if (dist(px(x, y), bg) > 70 && ++n > 2) return true; return false; };
  const bands = [];
  for (let y = 0, start = -1; y <= H; y++) {
    const on = y < H && ink(y);
    if (on && start < 0) start = y;
    if (!on && start >= 0) { bands.push({ top: y0 + start, bottom: y0 + y - 1 }); start = -1; }
  }
  if (!bands.length) return [];
  const tall = Math.max(...bands.map(b => b.bottom - b.top + 1));
  const out = [];
  for (const b of bands) {
    const last = out[out.length - 1], h = b.bottom - b.top + 1;
    // פס נמוך (ניקוד, קו) או צמוד לשורה שלפניו – חלק ממנה
    if (last && (h < tall * 0.35 || b.top - last.bottom < tall * 0.15)) last.bottom = b.bottom;
    else if (h >= tall * 0.35) out.push({ ...b });
  }
  return out;
}

/* ---------- ערכים ---------- */

function gregText(day, fmt) {
  const [y, m, d] = toYmd(day).split('-');
  const p = s => fmt.pad ? s : String(+s);
  return p(d) + fmt.sep + p(m) + fmt.sep + (fmt.year === 2 ? y.slice(2) : y);
}

/** הטקסט החדש לאזור, או null אם אין ערך */
export function slotValue(slot, v) {
  switch (slot.kind) {
    case 'rule': return v.rules[slot.when + '|' + slot.name] ?? null;
    // ההודעה כולה, בנוסח שהגבאי קבע, באה מלוח הקידושים – גם בתבנית שנשמרה עם טקסט לפני הקידוש
    case 'kiddush': return v.rules[slot.when + '|' + slot.name] ?? null;
    case 'zman': return (v.zmanim[slot.when] || {})[slot.zman] ?? null;
    case 'title': return v.title;
    case 'parasha': return (slot.prefix || '') + v.parasha;
    case 'parashaName': return (slot.prefix || '') + v.parashaName;
    // בשבת בלי שם מיוחד האזור נמחק (נכתב טקסט ריק על הרקע)
    case 'special': return v.special || '';
    // בלי כתובת בהגדרות – הכתובת מהקובץ נשארת כמו שהיא
    case 'address': return v.address || null;
    case 'hebDate': {
      let s = hebDateString(v.hebDay);
      if (slot.noYear) s = s.split(' ').slice(0, -1).join(' ');
      // "ה'תשפ"ז" כמו בקובץ הישן
      else if (slot.hei) s = s.replace(/ (\S+)$/, ' ה׳$1');
      return slot.ascii ? s.replace(/״/g, '"').replace(/׳/g, "'") : s;
    }
    case 'gregDate': return gregText(v.firstDay, slot.fmt || { sep: '/', year: 4, pad: false });
    case 'text': return slot.text ?? '';
    default: return null;
  }
}

/** מפתח קבוע לאזור, לטקסט שהגבאי שינה בו. אזורים עם אותו תוכן (למשל הכותרת פעמיים) משתנים יחד */
export const slotKey = s => s.renderKey ?? (s.kind === 'text' ? 'text|' + Math.round(s.box.x) + ',' + Math.round(s.box.y)
  : [s.kind, s.when, s.name, s.zman].filter(x => x != null && x !== '').join('|'));

/**
 * כשאין בתבנית אזור לשבת מיוחדת: סוג האזור שאליו מוסיפים את שם השבת ("שבת זכור") –
 * הכותרת, ואם אין כותרת – הפרשה. null כשיש אזור משלה, או כשאין לאן להוסיף.
 */
export function specialHost(slots) {
  if (slots.some(s => s.kind === 'special')) return null;
  return ['title', 'parasha', 'parashaName'].find(k => slots.some(s => s.kind === k)) || null;
}

/** הטקסט שנכתב באזור: מה שהגבאי כתב (v.edits), או הערך המחושב. host – מ-specialHost */
export function slotText(slot, v, host) {
  const k = slotKey(slot);
  if (v.edits && k in v.edits) return String(v.edits[k]);
  const text = slotValue(slot, v);
  // "שבת פרשת תצוה – שבת זכור", "לשבת תצוה – זכור"
  if (!v.special || slot.kind !== host || text == null) return reword(slot, text);
  return reword(slot, text + ' – ' + (slot.kind === 'parashaName' ? v.special.replace(/^שבת\s+/, '') : v.special));
}

/**
 * הנוסח שהגבאי שינה בשורה: slot.rewords – זוגות [מה שהיה, מה שנכתב במקומו], לפי הסדר.
 * רק המילים שנערכו מוחלפות, כך שמה שמשתנה משבוע לשבוע (שם בעל הקידוש) ממשיך להתעדכן
 */
function reword(slot, text) {
  if (text == null || !slot.rewords) return text;
  // המילים נמצאות גם כשיש ביניהן ירידת שורה (ההודעה מלוח הקידושים), וירידות השורה שבטקסט נשמרות
  const find = from => new RegExp(from.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g');
  const out = slot.rewords.reduce((t, [from, to]) => from && from.trim() ? t.replace(find(from), () => to) : t, text);
  return out.replace(/[^\S\n]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim();
}

/* ---------- ציור ---------- */

const imgCache = new Map();
function loadImage(src) {
  if (!imgCache.has(src)) {
    imgCache.clear();
    imgCache.set(src, new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; }));
  }
  return imgCache.get(src);
}

/* ---------- גופנים מהקובץ ---------- */

const faces = new Map();   // שם משפחה ← Promise<boolean>

function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i += 7) h = (h * 33 + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + str.length.toString(36);
}

/**
 * טעינת גופן (base64) לדפדפן. מחזיר את שם המשפחה, או null אם הטעינה נכשלה.
 * weight, style – המשקל והסגנון שהגופן רשום בהם, כדי שהדפדפן לא יעבה או יטה שוב גופן שכבר מודגש או נטוי
 */
async function loadFace(data, weight = 'normal', style = 'normal') {
  const family = 'tpl-' + hash(data) + (weight === 'normal' ? '' : '-' + weight) + (style === 'normal' ? '' : '-' + style);
  if (!faces.has(family)) {
    faces.set(family, (async () => {
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      const face = new FontFace(family, bytes, { weight, style });
      await face.load();
      document.fonts.add(face);
      return true;
    })().catch(() => false));
  }
  return (await faces.get(family)) ? family : null;
}

const isItalic = f => !!f.italic || /italic|oblique/i.test(f.ps || '');

/**
 * הדגשה ונטייה של אזור: מה שהגבאי בחר, ואם לא בחר – כמו בקובץ: לפי הגופן, עובי הקו בתמונה,
 * או טקסט שהוטה בקובץ עצמו (box.italic)
 */
export function slotLook(slot, f, style) {
  return { bold: slot.bold ?? !!((f && f.bold) || (style && style.bold)),
    italic: slot.italic ?? !!((f && isItalic(f)) || (slot.box && slot.box.italic)) };
}

const cssFont = (look, size, css) => (look.italic ? 'italic ' : '') + (look.bold ? '700 ' : '400 ') + size + 'px ' + css;

/**
 * לכל גופן בתבנית: { family, map } לגופן מוטמע, או { css } לגופן מערכת לפי השם.
 * plainCss – בלי הגופן המלא, לטקסט שהגבאי ביטל בו הדגשה או נטייה של הגופן שבקובץ
 */
async function templateFonts(tpl) {
  const out = {};
  for (const [k, f] of Object.entries(tpl.fonts || {})) {
    const weight = f.bold ? '700' : '400', style = isItalic(f) ? 'italic' : 'normal';
    const family = f.data && f.map ? await loadFace(f.data, weight, style) : null;
    // f.full – האותיות מהגופן המלא (מהמחשב של הגבאי או מקובץ שהעלה), לאותיות שחסרות בגופן המוטמע
    const full = f.full ? await loadFace(f.full, weight, style) : null;
    const plainCss = fallbackCss(f), css = (full ? '"' + full + '", ' : '') + plainCss;
    out[k] = { ...(family ? { family, map: f.map } : {}), bold: !!f.bold, italic: style === 'italic', css, plainCss };
    // הקנבס לא מחכה לגופן רשת – טוענים מראש את האותיות העבריות של הגופן החלופי, בכל הדגשה ונטייה
    await Promise.all([false, true].flatMap(bold => [false, true].map(italic =>
      document.fonts.load(cssFont({ bold, italic }, 20, css), 'אבצץ').catch(() => {}))));
  }
  return out;
}

const HEB = /[֐-׿]/;

/**
 * הטקסט בסדר ויזואלי (משמאל לימין), כי האותיות בגופן המוטמע נמצאות בקוד פרטי
 * שהדפדפן לא מזהה כעברית. מספרים ואותיות לטיניות נשארים משמאל לימין.
 */
function visualOrder(text) {
  if (!HEB.test(text)) return text;
  const mirror = { '(': ')', ')': '(', '[': ']', ']': '[' };
  return [...text].reverse().join('')
    .replace(/[0-9A-Za-z:./-]+/g, m => [...m].reverse().join(''))
    .replace(/[()[\]]/g, c => mirror[c]);
}

/**
 * כותב טקסט במרכז (cx) בגופן מהקובץ. אות שאין בגופן נכתבת בגופן החלופי.
 * draw=false – רק מודד ומחזיר את הרוחב.
 */
function embeddedText(ctx, text, f, look, size, cx, baseline, draw) {
  const segs = [];
  for (const ch of visualOrder(text)) {
    const emb = !/\s/.test(ch) && ch in f.map;
    const last = segs[segs.length - 1];
    if (last && last.emb === emb) last.s += emb ? f.map[ch] : ch;
    else segs.push({ emb, s: emb ? f.map[ch] : ch });
  }
  // גופן רגיל שהגבאי הדגיש או הטה: הדפדפן מעבה או מטה אותו בעצמו
  const fonts = { true: cssFont(look, size, '"' + f.family + '"'), false: cssFont(look, size, f.css) };
  // LRO … PDF – כופה סדר משמאל לימין על קטע בגופן החלופי, שכבר נמצא בסדר ויזואלי
  const str = sg => sg.emb ? sg.s : '\u202D' + sg.s + '\u202C';
  let w = 0, asc = 0, desc = 0;
  for (const sg of segs) {
    ctx.font = fonts[sg.emb];
    const m = ctx.measureText(str(sg));
    sg.w = m.width; w += sg.w;
    asc = Math.max(asc, m.actualBoundingBoxAscent ?? size * 0.75); desc = Math.max(desc, m.actualBoundingBoxDescent ?? size * 0.25);
  }
  if (draw) {
    ctx.save();
    ctx.direction = 'ltr'; ctx.textAlign = 'left';
    let x = cx - w / 2;
    for (const sg of segs) { ctx.font = fonts[sg.emb]; ctx.fillText(str(sg), x, baseline); x += sg.w; }
    ctx.restore();
  }
  return { w, asc, desc };
}

/** מחלקים טקסט לעד n שורות בנקודות הרווח שבהן השורה הרחבה ביותר הכי צרה */
function splitLines(text, measure, n, room = 0) {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return null;
  // לכל מספר שורות – החלוקה שבה השורה הרחבה ביותר הכי צרה
  const best = new Map();
  // כל החלוקות של המילים לשורות רצופות (עד n), מהשורה הראשונה והלאה
  const walk = (from, acc) => {
    if (from === words.length) {
      if (acc.length < 2) return;
      const max = Math.max(...acc.map(measure)), b = best.get(acc.length);
      if (!b || max < b.max) best.set(acc.length, { max, lines: acc });
      return;
    }
    if (acc.length === n) return;
    for (let i = from + 1; i <= words.length; i++) walk(i, [...acc, words.slice(from, i).join(' ')]);
  };
  walk(0, []);
  if (!best.size) return null;
  const all = [...best.entries()].sort((a, b) => a[0] - b[0]);
  // room – כמה שפחות שורות שנכנסות ברוחב (שורות רחבות ומלאות, ולא הרבה שורות קצרות); בלי – הכי צר
  const fit = room > 0 && all.find(([, b]) => b.max <= room);
  return fit ? fit[1].lines : all.reduce((a, b) => b[1].max < a[1].max ? b : a)[1].lines;
}

/**
 * החלוקה שהגבאי בחר: lines[i] – השורה (0 עד count-1) של המילה ה-i. מילים שאחרי סוף הרשימה
 * (שם פרשה ארוך יותר מזה שבתצוגה) הולכות לשורה של המילה האחרונה.
 */
export function wordLine(lines, i, count = 2) {
  return Math.min(lines && lines.length ? lines[Math.min(i, lines.length - 1)] || 0 : 0, count - 1);
}
/**
 * השורות לפי הבחירה, בלי שורות ריקות. null כשהכל נשאר בשורה אחת.
 * נוסח שהגבאי ערך לשבוע מסוים שומר את השורות שלו בירידות שורה (\n)
 */
function chosenLines(text, lines, count) {
  if (text.includes('\n')) {
    const own = text.split('\n').map(ln => ln.trim()).filter(Boolean);
    return own.length > 1 ? own : null;
  }
  const out = Array.from({ length: count }, () => []);
  text.trim().split(/\s+/).forEach((w, i) => out[wordLine(lines, i, count)].push(w));
  const full = out.filter(a => a.length).map(a => a.join(' '));
  return full.length > 1 ? full : null;
}

/**
 * פותח עד d שורות ריקות בתמונה, בשורה ריקה שבין from ל-to: מה שמתחתיה יורד, והמקום נלקח מהרווחים
 * הריקים הגדולים שמתחתיה (עד 60% מכל רווח). השורה הריקה משוכפלת, כך שקווים אנכיים (מסגרת) נמשכים.
 * shift(cut, end, k) – נקרא על כל הזזה: מה שבין cut ל-end ירד ב-k
 */
function openRows(canvas, from, to, d, shift) {
  const { W, H, c2, runs, best } = blankGap(canvas, from, to);
  if (!best) return 0;
  const cut = (best.s + best.e) >> 1;
  // השוליים שבתחתית התמונה לא נלקחים
  const below = runs.filter(r => r.s > best.run.e && r.e < H).sort((a, b) => (b.e - b.s) - (a.e - a.s));
  const take = [];
  let left = Math.ceil(d);
  for (const r of below) {
    if (left <= 0) break;
    const k = Math.min(left, Math.floor((r.e - r.s) * 0.6));
    if (k < 1) continue;
    take.push({ at: r.s + ((r.e - r.s - k) >> 1), k });
    left -= k;
  }
  c2.imageSmoothingEnabled = false;
  for (const { at, k } of take.sort((a, b) => a.at - b.at)) {
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = at - cut;
    tmp.getContext('2d').drawImage(canvas, 0, cut, W, at - cut, 0, 0, W, at - cut);
    c2.drawImage(tmp, 0, cut + k);
    c2.drawImage(tmp, 0, 0, W, 1, 0, cut, W, k);
    shift(cut, at, k);
  }
  return Math.ceil(d) - left;
}

/**
 * ההפך מ-openRows: סוגר עד d שורות ריקות ברווח שבין from ל-to, ומה שמתחתיו עולה. השורות שנסגרו נוספות
 * לרווחים הריקים הגדולים שמתחתיו (עד פי 2 מכל רווח), ואם אין כאלה – לשוליים שבתחתית
 */
function closeRows(canvas, from, to, d, shift) {
  const { W, H, c2, runs, best } = blankGap(canvas, from, to);
  if (!best) return 0;
  // שורה ריקה אחת לפחות נשארת בין השורות
  const total = Math.min(Math.ceil(d), best.e - best.s - 1);
  if (total < 1) return 0;
  const cut = best.s + ((best.e - best.s - total) >> 1);
  const blankRow = document.createElement('canvas');
  blankRow.width = W; blankRow.height = 1;
  blankRow.getContext('2d').drawImage(canvas, 0, cut, W, 1, 0, 0, W, 1);
  const below = runs.filter(r => r.s > best.run.e).sort((a, b) => (a.e === H) - (b.e === H) || (b.e - b.s) - (a.e - a.s));
  const give = [];
  let left = total;
  for (const r of below) {
    if (left <= 0) break;
    const k = r.e === H ? left : Math.min(left, r.e - r.s);
    if (k < 1) continue;
    give.push({ at: r.e === H ? H : r.s + ((r.e - r.s) >> 1), k });
    left -= k;
  }
  if (left > 0) give.push({ at: H, k: left });
  c2.imageSmoothingEnabled = false;
  for (const { at, k } of give.sort((a, b) => a.at - b.at)) {
    const h = at - cut - k;
    if (h > 0) {
      const tmp = document.createElement('canvas');
      tmp.width = W; tmp.height = h;
      tmp.getContext('2d').drawImage(canvas, 0, cut + k, W, h, 0, 0, W, h);
      c2.drawImage(tmp, 0, cut);
    }
    c2.drawImage(blankRow, 0, 0, W, 1, 0, at - k, W, k);
    shift(cut + k, at, -k);
  }
  return total;
}

/**
 * עצמים בצד השורות (בועת הסבר, מסגרת קטנה): רכיב דיו מחובר שגבוה מכמה שורות, צר מרוב העמוד ולא עובר במרכז
 * העמוד, יחד עם מה שבתוכו. הם נמחקים מהתמונה (צבע הרקע במקומם), כדי שהשורות שלידם ייחשבו שורות עם רווחים
 * ביניהן, ומוחזרים כתמונות שקופות מסביב: { img, y0, y1 } – כדי להחזיר כל אחד כיחידה אחת אחרי ההזזה
 */
function takeSides(canvas, R, skip = []) {
  const { W, H, c2, blank, isInk, bg } = R;
  // גובה שורה רגיל: החציון של הפסים עם דיו
  const hs = [];
  for (let y = 0, s0 = -1; y <= H; y++) {
    if (y < H && !blank[y]) { if (s0 < 0) s0 = y; } else if (s0 >= 0) { hs.push(y - s0); s0 = -1; }
  }
  if (!hs.length) return [];
  hs.sort((a, b) => a - b);
  const lineH = hs[hs.length >> 1];
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isInk(x, y)) mask[y * W + x] = 1;
  const lab = new Int32Array(W * H), comps = [];
  for (let k0 = 0; k0 < W * H; k0++) {
    if (!mask[k0] || lab[k0]) continue;
    const id = comps.length + 1, c = { id, x0: W, x1: -1, y0: H, y1: -1, rows: new Map() }, stack = [k0];
    lab[k0] = id;
    while (stack.length) {
      const q = stack.pop(), x = q % W, y = (q - x) / W;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      const row = c.rows.get(y); if (!row) c.rows.set(y, [x, x]); else { if (x < row[0]) row[0] = x; if (x > row[1]) row[1] = x; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const k = ny * W + nx;
        if (mask[k] && !lab[k]) { lab[k] = id; stack.push(k); }
      }
    }
    comps.push(c);
  }
  const big = comps.filter(c => c.y1 - c.y0 > lineH * 2.2 && c.x1 - c.x0 < W * 0.6 && !(c.x0 <= W / 2 && c.x1 >= W / 2));
  if (!big.length) return [];
  // Int32Array: מספרי הרכיבים בעמוד שלם גדולים מ-255
  const side = new Int32Array(comps.length + 1);
  for (const g of big) {
    side[g.id] = g.id;
    // מה שבתוך העצם: בכל השורות שלו בין הקצה הימני לשמאלי של העצם באותה שורה – ולא רק בתוך המלבן שסביבו,
    // כדי שאותיות של שורה שליד הזנב של בועה לא יילקחו איתה
    const inside = c => {
      for (let y = c.y0; y <= c.y1; y++) { const row = g.rows.get(y); if (!row || c.x0 < row[0] || c.x1 > row[1]) return false; }
      return true;
    };
    // טקסט של אזור שנכתב מחדש (skip – התיבות שלהם) אינו חלק מהעצם, גם כשהוא בתוך המלבן שלו
    const ours = c => !skip.some(b => c.x0 < b.x + b.w && c.x1 >= b.x && c.y0 < b.y + b.h && c.y1 >= b.y);
    for (const c of comps) if (!side[c.id] && c.x0 >= g.x0 && c.x1 <= g.x1 && c.y0 >= g.y0 && c.y1 <= g.y1 && inside(c) && ours(c)) side[c.id] = g.id;
    // שבר קטן של העצם שנותק ממנו בדחיסה (הקצה הדק של הזנב): רכיב קטן שנמצא עד 3 פיקסלים מהעצם
    const near = c => {
      for (const [y, [a, z]] of c.rows) for (let x = a; x <= z; x++)
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < W && ny < H && lab[ny * W + nx] === g.id) return true;
        }
      return false;
    };
    for (const c of comps) if (!side[c.id] && c.y1 - c.y0 < lineH * 0.6 && c.x1 - c.x0 < lineH * 1.5 && c.x1 >= g.x0 - 4 && c.x0 <= g.x1 + 4 && c.y1 >= g.y0 - 4 && c.y0 <= g.y1 + 4 && ours(c) && near(c)) side[c.id] = g.id;
  }
  const data = c2.getImageData(0, 0, W, H), out = [];
  for (const g of big) {
    const x0 = Math.max(0, g.x0 - 2), y0 = Math.max(0, g.y0 - 2), w = Math.min(W, g.x1 + 3) - x0, h = Math.min(H, g.y1 + 3) - y0;
    const only = new ImageData(w, h);
    // סביב כל פיקסל של העצם עוד 2 פיקסלים (החלקת הקצוות), בלי לגעת בדיו שאינו שלו
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      let hit = false;
      for (let dy = -2; dy <= 2 && !hit; dy++) for (let dx = -2; dx <= 2 && !hit; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && side[lab[ny * W + nx]] === g.id) hit = true;
      }
      const id = lab[y * W + x];
      if (!hit || (id && side[id] !== g.id)) continue;
      const i = (y * W + x) * 4, j = ((y - y0) * w + (x - x0)) * 4;
      for (let t = 0; t < 4; t++) only.data[j + t] = data.data[i + t];
      data.data[i] = bg[0]; data.data[i + 1] = bg[1]; data.data[i + 2] = bg[2]; data.data[i + 3] = 255;
    }
    const img = document.createElement('canvas');
    img.width = w; img.height = h;
    img.getContext('2d').putImageData(only, 0, 0);
    out.push({ img, x: x0, y0, y1: y0 + h });
  }
  c2.putImageData(data, 0, 0);
  return out;
}

/** הכי פחות שמוקטן העמוד כולו כשאין מספיק רווחים לטקסט שנוסף */
const MIN_PAGE_SCALE = 0.7;

/**
 * פותח d שורות ריקות ברווח שבין from ל-to, בשביל טקסט שנוסף ותופס יותר מקום, תוך ריווח יחסי של העמוד כולו:
 * המקום נלקח מכל הרווחים שבין השורות בעמוד – מעל ומתחת – כל רווח לפי הגודל שלו, וכל רווח שומר לפחות
 * כמחצית מגודלו (כך שהעמוד נשאר מאוזן ולא רק מה שמתחת נדחס). מה שמעל המקום שנפתח עולה, ומה שמתחתיו יורד.
 * אם גם זה לא מספיק – העמוד כולו מוקטן באותו יחס (רוחב וגובה, סביב המרכז), כדי שכל הכתב יישאר בגודל
 * יחסי זה לזה ולא רק הטקסט החדש יוקטן. shift – כמו ב-openRows. מחזיר את יחס ההקטנה (1 – בלי הקטנה)
 */
function makeRoom(canvas, from, to, d, shift) {
  // בועה בצד השורות לא נחשבת: בלעדיה יש רווחים בין השורות שלידה. היא חוזרת בסוף, כיחידה אחת
  const R0 = blankRows(canvas), sides = takeSides(canvas, R0);
  const R = sides.length ? blankRows(canvas) : R0, { W, H, c2, blank, bg, frame } = R;
  let segs = [];
  const putSides = () => {
    for (const sd of sides) {
      const mid = (sd.y0 + sd.y1) / 2, m = segs.find(m => mid >= m.s && mid < m.e) || segs.find(m => m.s >= mid);
      c2.drawImage(sd.img, sd.x, sd.y0 + (m ? m.o : 0));
    }
  };
  const runs = [];
  for (let y = 0, s = -1; y <= H; y++) {
    if (y < H && blank[y]) { if (s < 0) s = y; } else if (s >= 0) { runs.push({ s, e: y }); s = -1; }
  }
  let best = null;
  for (const r of runs) {
    const s = Math.max(r.s, Math.ceil(from)), e = Math.min(r.e, Math.floor(to));
    if (e - s > 0 && (!best || e - s > best.e - best.s)) best = { s, e, run: r };
  }
  if (!best) { putSides(); return 1; }
  const cut = (best.s + best.e) >> 1;
  const need = Math.ceil(d);
  // שורה ריקה למילוי: צבע הרקע, ורק קווי המסגרת האנכיים
  const blankRow = document.createElement('canvas');
  blankRow.width = W; blankRow.height = 1;
  {
    const row = c2.getImageData(0, cut, W, 1);
    for (let x = 0; x < W; x++) if (!frame[x]) { const k = x * 4; row.data[k] = bg[0]; row.data[k + 1] = bg[1]; row.data[k + 2] = bg[2]; row.data[k + 3] = 255; }
    blankRow.getContext('2d').putImageData(row, 0, 0);
  }
  // הרווחים שבין השורות (בלי השוליים שבראש העמוד ובתחתיתו, ובלי הרווח שבו נפתח המקום)
  const inner = runs.filter(r => r.s > 0 && r.e < H && r !== best.run);
  const lens = inner.map(r => r.e - r.s).sort((a, b) => a - b);
  const med = lens.length ? lens[lens.length >> 1] : 0;
  // רווח קטן מאוד (ניקוד שנפרד מהאות) אינו רווח בין שורות
  const gaps = inner.filter(r => r.e - r.s >= Math.max(3, med * 0.3)).map(r => {
    const len = r.e - r.s, keep = Math.max(1, Math.ceil(len * 0.5));
    return { r, cap: Math.max(0, len - keep) };
  }).filter(g => g.cap > 0);
  // שוליים ריקים בתחתית העמוד, גדולים מהשוליים שבראשו: המקום נלקח קודם מהם (מה שמתחת למקום שנפתח יורד אליהם),
  // כדי שהרווחים שבין השורות – גם הרווח שמעל הטקסט שנוסף ומתחתיו – יישארו כמו בקובץ
  // (בתוך מסגרת – השוליים שבין הטקסט לקו התחתון שלה, בהשוואה לשוליים שבין הקו העליון לטקסט)
  const { rule } = R, text = y => !blank[y] && !rule[y];
  let first = 0, last = H - 1;
  while (first < H && !text(first)) first++;
  while (last > 0 && !text(last)) last--;
  const headRun = runs.find(r => r.e === first), tailRun = runs.find(r => r.s === last + 1 && r.s > cut && r !== best.run);
  const spare = tailRun ? Math.max(0, tailRun.e - tailRun.s - Math.max(headRun ? headRun.e - headRun.s : 0, Math.round(H * 0.03))) : 0;
  const fromTail = Math.min(spare, need);
  if (fromTail > 0) {
    const i = gaps.findIndex(g => g.r === tailRun);
    if (i >= 0) gaps.splice(i, 1);
    gaps.push({ r: { s: tailRun.s, e: tailRun.s + fromTail }, cap: fromTail, tail: true });
  }
  const rest = need - fromTail, cap = gaps.reduce((t, g) => t + (g.tail ? 0 : g.cap), 0);
  // כל רווח נותן לפי היחס של מה שהוא יכול לתת
  let got = 0;
  for (const g of gaps) { g.t = g.tail ? g.cap : cap <= rest ? g.cap : Math.floor(g.cap * rest / cap); got += g.t; }
  for (const g of [...gaps].sort((a, b) => (b.cap - b.t) - (a.cap - a.t))) {
    if (got >= need || cap <= rest) break;
    if (!g.tail && g.t < g.cap) { g.t++; got++; }
  }
  // האירועים לפי הסדר: הסרת שורות מרווח, והוספת got שורות במקום שנפתח
  const events = gaps.filter(g => g.t > 0).map(g => ({ at: g.r.s + ((g.r.e - g.r.s - g.t) >> 1), t: g.t }));
  if (got > 0) {
    events.push({ at: cut, add: got });
    events.sort((a, b) => a.at - b.at);
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = H;
    const t2 = tmp.getContext('2d');
    t2.imageSmoothingEnabled = false;
    let y = 0, o = 0;
    for (const ev of events) {
      if (ev.at > y) { t2.drawImage(canvas, 0, y, W, ev.at - y, 0, y + o, W, ev.at - y); segs.push({ s: y, e: ev.at, o }); }
      if (ev.add) { t2.drawImage(blankRow, 0, 0, W, 1, 0, ev.at + o, W, ev.add); o += ev.add; y = ev.at; }
      else { o -= ev.t; y = ev.at + ev.t; }
    }
    if (H > y) { t2.drawImage(canvas, 0, y, W, H - y, 0, y + o, W, H - y); segs.push({ s: y, e: H, o }); }
    c2.clearRect(0, 0, W, H);
    c2.drawImage(tmp, 0, 0);
    // מה שעולה – מהעליון, ומה שיורד – מהתחתון, כדי שאף תיבה לא תוזז פעמיים
    for (const m of segs.filter(m => m.o < 0)) shift(m.s, m.e, m.o);
    for (const m of segs.filter(m => m.o > 0).reverse()) shift(m.s, m.e, m.o);
  }
  putSides();
  const left = need - got;
  if (left < 1) return 1;
  // העמוד מלא: מקטינים את כולו, כדי שגם הטקסט החדש (שמוקטן איתו) ייכנס. f = H / (H + left)
  const f = Math.max(MIN_PAGE_SCALE, H / (H + left));
  const add = Math.round(H - H * f);
  if (add < 1) return 1;
  const cut2 = cut + (got > 0 ? events.filter(ev => ev.at < cut && !ev.add).reduce((t, ev) => t - ev.t, 0) : 0);
  const pivot = W / 2, nw = W * f, x0 = pivot - nw / 2;
  const top = Math.round(cut2 * f);
  const tmp = document.createElement('canvas');
  tmp.width = W; tmp.height = H;
  const t2 = tmp.getContext('2d');
  t2.fillStyle = hex(bg);
  t2.fillRect(0, 0, W, H);
  t2.imageSmoothingEnabled = true;
  t2.imageSmoothingQuality = 'high';
  if (cut2 > 0) t2.drawImage(canvas, 0, 0, W, cut2, x0, 0, nw, top);
  t2.drawImage(canvas, 0, cut2, W, H - cut2, x0, top + add, nw, H - top - add);
  c2.clearRect(0, 0, W, H);
  c2.drawImage(tmp, 0, 0);
  const fy = (H - top - add) / (H - cut2);
  shift(0, cut2, 0, top / Math.max(1, cut2), pivot);
  shift(cut2, H, top + add - cut2, fy, pivot);
  return { f, pivot };
}

/**
 * השורות בתמונה: blank[y] – שורה ריקה (רק קווים אנכיים של מסגרת), rule[y] – קו אופקי לרוחב רוב העמוד
 * (קו מפריד, צד של מסגרת), שתוחם את הקטע שבו השורות מתרווחות
 */
function blankRows(canvas) {
  const W = canvas.width, H = canvas.height, c2 = canvas.getContext('2d', { willReadFrequently: true });
  const data = c2.getImageData(0, 0, W, H).data;
  const sample = [];
  for (let y = 0; y < H; y += 7) for (let x = 0; x < W; x += 7) { const i = (y * W + x) * 4; sample.push([data[i], data[i + 1], data[i + 2]]); }
  const bg = median(sample);
  const ink = i => Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 110;
  // עמודה שיש בה דיו ברוב הגובה היא קו אנכי (מסגרת): שורה שיש בה רק קווים כאלה היא ריקה
  const col = new Uint32Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ink((y * W + x) * 4)) col[x]++;
  const blank = new Uint8Array(H), rule = new Uint8Array(H);
  for (let y = 0; y < H; y++) {
    let n = 0, all = 0;
    for (let x = 0; x < W; x++) if (ink((y * W + x) * 4)) { all++; if (col[x] < H * 0.5) n++; }
    blank[y] = n <= 2;
    rule[y] = all > W * 0.6;
  }
  // הטווח האופקי של הדיו בשורות y0..y1 (בלי קווים אנכיים של מסגרת): { l, r }, או null כשאין דיו
  // skip – טווחים אופקיים [a, b) שלא נחשבים (עצם בצד השורות, כמו בועה)
  const isInk = (x, y) => col[x] < H * 0.5 && ink((y * W + x) * 4);
  const span = (y0, y1, skip = null) => {
    const ok = x => !skip || !skip.some(([a, b]) => x >= a && x < b);
    let l = W, r = -1;
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
      for (let x = 0; x < W; x++) if (ok(x) && isInk(x, y)) { if (x < l) l = x; break; }
      for (let x = W - 1; x >= 0; x--) if (ok(x) && isInk(x, y)) { if (x > r) r = x; break; }
    }
    return r >= l ? { l, r: r + 1 } : null;
  };
  const frame = col.map(n => n >= H * 0.5 ? 1 : 0);
  return { W, H, c2, blank, rule, span, isInk, bg, frame };
}

/** התקרה להגדלת הכתב כשנמחקת שורה: פי כמה מהגודל המקורי */
const MAX_ERASE_SCALE = 1.8;

/**
 * מחיקת טקסט מהתמונה (אזורים מסוג "מחיקה"), וריווח מחדש של השורות סביבו: בקטע שבין הקווים האופקיים
 * (או בעמוד כולו) הרווח שנשאר במקום הטקסט חוזר לגודל של רווח רגיל בין השורות, והמקום שהתפנה מתחלק
 * בין כל הרווחים שבין השורות באותו קטע, כל רווח לפי הגודל שלו. השוליים בראש הקטע ובתחתיתו לא משתנים,
 * וכך גם מה שמחוץ לקטע. shift(cut, end, k) – כמו ב-openRows. units – תיבות של אזורים רב-שורתיים, שהשורות שבהן זזות יחד
 */
function respace(src, erased, shift, units = [], skip = []) {
  const before = blankRows(src);
  const sctx = src.getContext('2d');
  for (const s of erased) {
    const b = s.box, pad = Math.max(2, (b.size || b.h * 0.72) * 0.08);
    sctx.fillStyle = (s.style || {}).bg || '#ffffff';
    sctx.fillRect(b.x - pad, b.y - (b.up || 0) - pad, b.w + 2 * pad, b.h + (b.up || 0) + (b.down || 0) + 2 * pad);
  }
  // עצמים בצד השורות (בועת הסבר עם הזנב שלה) יוצאים מהתמונה לפני זיהוי השורות, כל אחד כיחידה אחת – גם הקצה
  // הדק של הזנב, שבזיהוי לפי שורות היה נחשב חלק מהשורה שלידו ונשאר מאחור כשהבועה זזה. הם חוזרים בסוף
  const taken = takeSides(src, blankRows(src), skip).map(t => ({ ...t, y: t.y0 }));
  const cur = blankRows(src), { W, H, c2, blank, rule, span } = cur;
  const placed = new Set();
  // שורות הטקסט (פסים של שורות עם דיו), לפני המחיקה ואחריה
  const bands = (bl, from, to) => {
    const out = [];
    for (let y = from, s = -1; y <= to; y++) {
      if (y < to && !bl[y]) { if (s < 0) s = y; } else if (s >= 0) { out.push({ s, e: y }); s = -1; }
    }
    return out;
  };
  // הקטעים: מקו אופקי אחד לבא אחריו. כל קטע שנמחק בו טקסט מתרווח בנפרד
  const sections = new Map();
  for (const s of erased) {
    const mid = Math.round(s.box.y + s.box.h / 2);
    let top = Math.max(0, Math.min(H - 1, mid)), bottom = top;
    while (top > 0 && !rule[top - 1]) top--;
    while (bottom < H && !rule[bottom]) bottom++;
    sections.set(top + ':' + bottom, [top, bottom]);
  }
  // יחס ההגדלה המשותף של כל קטע שהתרווח: { top, bottom, f }
  const scales = [];
  // בקטעים שמתחתית העמוד ומעלה, כדי שההזזות של קטע אחד לא יזיזו את הגבולות של קטע שעוד לא סודר
  for (const [top, bottom] of [...sections.values()].sort((a, b) => b[0] - a[0])) {
    const now = bands(blank, top, bottom);
    if (!now.length) {
      // שורה של טבלה (בין שני קווים) שכל מה שבה נמחק: השורה נסגרת יחד עם הקו שמתחתיה, ומה שמתחתיה עולה
      let end = bottom;
      while (end < H && rule[end]) end++;
      if (bottom < H && end > bottom && bands(before.blank, top, bottom).length) dropRows(src, top, end - top, shift);
      continue;
    }
    // ניקוד שנפרד מהשורה בשורה ריקה אחת או שתיים אינו רווח בין שורות
    const lineH = now.map(r => r.e - r.s).sort((a, b) => a - b)[now.length >> 1];
    const minGap = Math.max(2, lineH * 0.3);
    const merge = list => {
      const out = [];
      for (const r of list) {
        const last = out[out.length - 1];
        // רק פס נמוך (ניקוד, קו) מצטרף לשכן שלו. שני פסים בגובה של שורה הם שתי שורות, גם כשהם קרובים מאוד
        // (למשל שורה שנמצאת ממש מתחת לבועה) – אחרת שורה שנמחקה נבלעת בשכנה ולא מתפנה מקומה
        if (last && r.s - last.e < minGap && Math.min(r.e - r.s, last.e - last.s) < lineH * 0.6) { last.e = r.e; if (r.img && !last.img) Object.assign(last, { img: r.img, imgY: r.imgY }); }
        else out.push({ ...r });
      }
      return out;
    };
    /*
     * פס גבוה מכמה שורות שיש בו עצם בצד (בועת הסבר, מסגרת קטנה): העצם הוא רכיב דיו מחובר אחד שגבוה משורה וחצי,
     * יחד עם מה שבתוכו (הטקסט שבבועה). השורות שבפס מזוהות בלי העצם, כדי שיתרווחו כל אחת לחוד ושהרווח מתחתיהן
     * יימדד מהטקסט ולא מתחתית העצם. העצם (side) זז כיחידה אחת עם השורה שלידו. images – גם התמונות להעתקה
     */
    const splitTall = (R, list, images) => {
      const out = [], sides = [];
      for (const r of list) {
        const BH = r.e - r.s;
        if (BH < lineH * 2.2) { out.push(r); continue; }
        // רכיבים מחוברים של דיו בפס
        const lab = new Int32Array(W * BH), comps = [];
        for (let y0 = 0; y0 < BH; y0++) for (let x0 = 0; x0 < W; x0++) {
          if (lab[y0 * W + x0] || !R.isInk(x0, r.s + y0)) continue;
          const id = comps.length + 1, c = { id, x0, x1: x0, y0, y1: y0, rows: new Map() }, stack = [y0 * W + x0];
          lab[y0 * W + x0] = id;
          while (stack.length) {
            const q = stack.pop(), x = q % W, y = (q - x) / W;
            if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
            const row = c.rows.get(y); if (!row) c.rows.set(y, [x, x]); else { if (x < row[0]) row[0] = x; if (x > row[1]) row[1] = x; }
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx, ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= W || ny >= BH) continue;
              const k = ny * W + nx;
              if (!lab[k] && R.isInk(nx, r.s + ny)) { lab[k] = id; stack.push(k); }
            }
          }
          comps.push(c);
        }
        const big = comps.filter(c => c.y1 - c.y0 > lineH * 1.6);
        if (!big.length) { out.push(r); continue; }
        // רכיב בתוך עצם גדול: בכל השורות שלו הוא בין הקצה הימני לשמאלי של העצם באותה שורה
        const within = (c, g) => {
          for (let y = c.y0; y <= c.y1; y++) {
            const row = g.rows.get(y);
            if (!row || c.x0 < row[0] || c.x1 > row[1]) return false;
          }
          return true;
        };
        const side = new Uint8Array(comps.length + 1);
        for (const g of big) side[g.id] = 1;
        for (const c of comps) if (!side[c.id] && big.some(g => within(c, g))) side[c.id] = 1;
        // שבר קטן של העצם שנותק ממנו בדחיסה (קצה דק של הזנב של בועה): רכיב נמוך שנמצא עד 3 פיקסלים מהעצם
        const bigId = new Set(big.map(g => g.id));
        const near = c => {
          for (const [y, [a, z]] of c.rows) for (let x = a; x <= z; x++)
            for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
              const nx = x + dx, ny = y + dy;
              if (nx >= 0 && ny >= 0 && nx < W && ny < BH && bigId.has(lab[ny * W + nx])) return true;
            }
          return false;
        };
        for (const c of comps) if (!side[c.id] && c.y1 - c.y0 < lineH * 0.6 && c.x1 - c.x0 < lineH && big.some(g => c.x1 >= g.x0 - 3 && c.x0 <= g.x1 + 3 && c.y1 >= g.y0 - 3 && c.y0 <= g.y1 + 3) && near(c)) side[c.id] = 1;
        // השורות בלי העצם
        const isSide = (x, y) => { const id = lab[y * W + x]; return id && side[id]; };
        const subs = [];
        for (let y = 0, s0 = -1; y <= BH; y++) {
          let n = 0;
          if (y < BH) for (let x = 0; x < W && n <= 2; x++) if (lab[y * W + x] && !side[lab[y * W + x]]) n++;
          if (y < BH && n > 2) { if (s0 < 0) s0 = y; } else if (s0 >= 0) { subs.push({ s: r.s + s0, e: r.s + y }); s0 = -1; }
        }
        if (subs.length < 2) { out.push(r); continue; }
        let img = null, sideImg = null;
        if (images) {
          // שתי תמונות של הפס: בלי העצם (רקע במקומו) – לשורות, ורק העצם (שקוף מסביב) – כדי להעתיק אותו כיחידה.
          // סביב כל פיקסל של העצם נלקחים עוד 2 פיקסלים, כדי שלא יישאר ממנו קו דק (החלקת הקצוות)
          const data = c2.getImageData(0, r.s, W, BH), only = new ImageData(W, BH);
          const grow = new Uint8Array(W * BH);
          for (let y = 0; y < BH; y++) for (let x = 0; x < W; x++) if (isSide(x, y))
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx, ny = y + dy;
              if (nx >= 0 && ny >= 0 && nx < W && ny < BH && !(lab[ny * W + nx] && !side[lab[ny * W + nx]])) grow[ny * W + nx] = 1;
            }
          const bgPix = [data.data[0], data.data[1], data.data[2]];
          for (let k = 0; k < W * BH; k++) if (grow[k]) {
            const i = k * 4;
            for (let j = 0; j < 4; j++) only.data[i + j] = data.data[i + j];
            data.data[i] = bgPix[0]; data.data[i + 1] = bgPix[1]; data.data[i + 2] = bgPix[2]; data.data[i + 3] = 255;
          }
          img = document.createElement('canvas'); img.width = W; img.height = BH; img.getContext('2d').putImageData(data, 0, 0);
          sideImg = document.createElement('canvas'); sideImg.width = W; sideImg.height = BH; sideImg.getContext('2d').putImageData(only, 0, 0);
        }
        for (const sb of subs) {
          // הטווח האופקי של הטקסט בשורה, וכמה העצם מגיע אליה מכל צד – כדי שהכתב המוגדל לא יגיע אליו
          let l = W, rr = -1, sideL = W, sideR = -1;
          for (let y = sb.s - r.s; y < sb.e - r.s; y++) for (let x = 0; x < W; x++) {
            const id = lab[y * W + x];
            if (!id) continue;
            if (side[id]) { if (x < sideL) sideL = x; if (x > sideR) sideR = x; }
            else { if (x < l) l = x; if (x > rr) rr = x; }
          }
          out.push({ ...sb, sp: rr >= l ? { l, r: rr + 1 } : null, side: sideR >= 0 ? { l: sideL, r: sideR + 1 } : null, img, imgY: r.s });
        }
        if (images) {
          let y0 = BH, y1 = 0;
          for (const g of big) { y0 = Math.min(y0, g.y0); y1 = Math.max(y1, g.y1 + 1); }
          sides.push({ img: sideImg, y: r.s, y0: r.s + y0, y1: r.s + y1 });
        }
      }
      return { out, sides };
    };
    const cut = splitTall(cur, merge(now), true), sides = [...cut.sides];
    // העצמים שהוצאו ושהמרכז שלהם בקטע: זזים עם השורות שבו. השורות שלידם לא מוגדלות עד אליהם
    for (const t of taken) {
      if (placed.has(t) || (t.y0 + t.y1) / 2 < top || (t.y0 + t.y1) / 2 >= bottom) continue;
      sides.push(t);
      for (const r of cut.out) if (r.e > t.y0 && r.s < t.y1) {
        if (r.sp === undefined) r.sp = span(r.s, r.e);
        r.side = r.side ? { l: Math.min(r.side.l, t.x), r: Math.max(r.side.r, t.x + t.img.width) } : { l: t.x, r: t.x + t.img.width };
      }
    }
    // טקסט של אזור שתופס כמה שורות (הודעה בתחתית העמוד): השורות שלו זזות ומוגדלות יחד, כיחידה אחת, כדי שהתיבה
    // של האזור (שהטקסט החדש נכתב בה והרקע שלה מכסה את הישן) תזוז ותוגדל יחד איתן
    const together = list => {
      const out = [];
      for (const r of list) {
        const last = out[out.length - 1], mid = (r.s + r.e) / 2;
        const u = last && !r.img && !last.img && units.find(b => (last.s + last.e) / 2 >= b.y && (last.s + last.e) / 2 < b.y + b.h && mid >= b.y && mid < b.y + b.h);
        if (u) {
          last.e = r.e;
          if (last.sp !== undefined || r.sp !== undefined) {
            const a = last.sp !== undefined ? last.sp : span(last.s, last.e), c = r.sp !== undefined ? r.sp : span(r.s, r.e);
            last.sp = a && c ? { l: Math.min(a.l, c.l), r: Math.max(a.r, c.r) } : a || c;
          }
        } else out.push({ ...r });
      }
      return out;
    };
    const lines = together(merge(cut.out)), old = merge(splitTall(before, merge(bands(before.blank, top, bottom)), false).out), n = lines.length;
    if (!n || !old.length) continue;
    // הרווחים לפני המחיקה, כדי לדעת מה הגודל הרגיל של רווח שהטקסט שבו נמחק
    const oldGaps = old.slice(1).map((r, i) => ({ s: old[i].e, e: r.s }));
    const gaps = lines.slice(1).map((r, i) => {
      const s = lines[i].e, e = r.s, len = e - s;
      // רווח שהיו בתוכו שורות לפני המחיקה: חוזר לגודל של הרווח הגדול מבין אלה שהיו בו (רווח פסקה נשמר)
      const inside = oldGaps.filter(g => g.s >= s && g.e <= e);
      return inside.length > 1 ? Math.min(len, Math.max(...inside.map(g => g.e - g.s))) : len;
    });
    // השוליים בראש הקטע ובתחתיתו נשארים כמו לפני המחיקה, גם כשנמחקה השורה הראשונה או האחרונה בו
    const head = Math.min(lines[0].s, old[0].s) - top, tail = bottom - Math.max(lines[n - 1].e, old[old.length - 1].e);
    const inked = lines.reduce((t, r) => t + r.e - r.s, 0), total = gaps.reduce((t, g) => t + g, 0);
    const avail = bottom - top - head - tail;
    if ((n > 1 && total < 1) || avail - inked - total < 1) continue;
    // המקום שהתפנה מתחלק באופן יחסי: הכתב גדל באותו יחס שגדלים הרווחים, ורק מה שנשאר מתווסף לרווחים.
    // כל שורה גדלה עד הרוחב שמותר לה (הכתב לא יוצא מהשוליים ולא מגיע לעצם שבצד), כך ששורה רחבה אחת
    // לא עוצרת את ההגדלה של כל השאר. הגדלה מוגבלת לתקרה, כדי שמחיקת שורה אחת לא תנפח את הכל
    const spans = lines.map(r => r.sp !== undefined ? r.sp : span(r.s, r.e));
    const seen = spans.filter(Boolean);
    const lim = lines.map(() => 1);
    let pivot = W / 2;
    if (seen.length) {
      const centers = seen.map(x => (x.l + x.r) / 2).sort((a, b) => a - b);
      pivot = centers[centers.length >> 1];
      const minL = Math.min(...seen.map(x => x.l)), maxR = Math.max(...seen.map(x => x.r));
      const m = Math.max(2, 0.5 * Math.min(minL, W - maxR));
      const gapX = Math.max(8, lineH * 0.3);
      lines.forEach((r, i) => {
        const sp = spans[i];
        if (!sp) return;
        let f = Math.min(MAX_ERASE_SCALE,
          sp.l < pivot ? (pivot - m) / (pivot - sp.l) : Infinity,
          sp.r > pivot ? (W - m - pivot) / (sp.r - pivot) : Infinity);
        // שורה שליד עצם בצד: הכתב המוגדל לא מגיע אליו
        const sd = r.side;
        if (sd && sd.r <= sp.l && pivot > sp.l) f = Math.min(f, (pivot - (sd.r + gapX)) / (pivot - sp.l));
        if (sd && sd.l >= sp.r && sp.r > pivot) f = Math.min(f, ((sd.l - gapX) - pivot) / (sp.r - pivot));
        lim[i] = Math.max(1, f);
      });
    }
    // יחס ההגדלה המשותף: הגדול ביותר שבו השורות (כל אחת עד התקרה שלה) והרווחים ממלאים את המקום
    const fill = g => lines.reduce((t, r, i) => t + (r.e - r.s) * Math.min(g, lim[i]), 0) + total * g;
    let lo = 1, hi = MAX_ERASE_SCALE;
    if (fill(hi) <= avail) lo = hi;
    else for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (fill(mid) <= avail) lo = mid; else hi = mid; }
    const fs = lines.map((r, i) => { const f = Math.min(lo, lim[i]); return f > 1.01 && spans[i] ? f : 1; });
    const hs = lines.map((r, i) => fs[i] === 1 ? r.e - r.s : Math.round((r.e - r.s) * fs[i]));
    const room = avail - hs.reduce((t, h) => t + h, 0);
    if (room < 1 || (n > 1 && room - total < 1)) continue;
    // כל רווח גדל לפי הגודל שלו. שורה אחת שנשארה בקטע – באמצע המקום
    scales.push({ top, bottom, f: lo });
    const k = n > 1 ? room / total : 0, to = [];
    let acc = top + head + (n > 1 ? 0 : room / 2);
    lines.forEach((r, i) => {
      to.push(i === n - 1 && n > 1 ? bottom - tail - hs[i] : Math.round(acc));
      acc += hs[i] + (i < n - 1 ? gaps[i] * k : 0);
    });
    // התמונה החדשה של הקטע: כל שורה מועתקת למקומה החדש, והרווחים ממולאים בשורה ריקה מתוכם (כדי שקווי מסגרת אנכיים יימשכו)
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = bottom - top;
    const t2 = tmp.getContext('2d');
    t2.imageSmoothingEnabled = false;
    // שורה ריקה מהרווח שלפני השורה i בתמונה הנוכחית (i = n – השוליים שבתחתית)
    // שורה ריקה באמת: בין שורות שליד עצם בצד השורה שבאמצע עוברת דרך העצם, ואז לוקחים את השורה הריקה הקרובה ביותר
    const clean = y => {
      for (let d = 0; d < bottom - top; d++) {
        if (y - d >= top && blank[y - d]) return y - d;
        if (y + d < bottom && blank[y + d]) return y + d;
      }
      return y;
    };
    const blankAt = i => clean(((i ? lines[i - 1].e : top) + (i < n ? lines[i].s : bottom)) >> 1);
    // שורה ריקה למילוי הרווחים: צבע הרקע, ורק קווי המסגרת האנכיים מהשורה עצמה – כדי שרעש של דחיסת JPEG
    // או שארית החלקה של אות סמוכה לא יימתחו לפסים לאורך הרווח
    const rows = new Map();
    const blankRow = y => {
      if (!rows.has(y)) {
        const c = document.createElement('canvas');
        c.width = W; c.height = 1;
        const d = c2.getImageData(0, y, W, 1);
        for (let x = 0; x < W; x++) if (!cur.frame[x]) { const k = x * 4; d.data[k] = cur.bg[0]; d.data[k + 1] = cur.bg[1]; d.data[k + 2] = cur.bg[2]; d.data[k + 3] = 255; }
        c.getContext('2d').putImageData(d, 0, 0);
        rows.set(y, c);
      }
      return rows.get(y);
    };
    let y = top;
    for (let i = 0; i <= n; i++) {
      const at = i < n ? to[i] : bottom;
      if (at > y) t2.drawImage(blankRow(blankAt(i)), 0, 0, W, 1, 0, y - top, W, at - y);
      if (i < n) {
        const r = lines[i], h = r.e - r.s, sp = spans[i];
        // שורה מפס שיש בו עצם בצד: מועתקת מהתמונה שבלי העצם; העצם עצמו נכתב בסוף, כיחידה אחת
        const from = r.img || src, fy = r.img ? r.s - r.imgY : r.s;
        const f = fs[i];
        if (f === 1 || !sp) t2.drawImage(from, 0, fy, W, h, 0, at - top, W, h);
        else {
          // שורה מוגדלת: הרקע (עם קווי המסגרת) משורה ריקה, והכתב עצמו מוגדל סביב מרכז הקטע
          t2.imageSmoothingEnabled = false;
          t2.drawImage(blankRow(blankAt(i)), 0, 0, W, 1, 0, at - top, W, hs[i]);
          t2.imageSmoothingEnabled = true;
          t2.imageSmoothingQuality = 'high';
          t2.drawImage(from, sp.l, fy, sp.r - sp.l, h, pivot - (pivot - sp.l) * f, at - top, (sp.r - sp.l) * f, hs[i]);
          t2.imageSmoothingEnabled = false;
        }
        y = at + hs[i];
      }
    }
    // העצמים שבצד: כל אחד זז עם השורה שהכי קרובה למרכז שלו, באותו מרחק ממנה (ביחס להגדלה), בלי לשנות את גודלו
    for (const sd of sides) {
      const mid = (sd.y0 + sd.y1) / 2;
      let i = 0;
      lines.forEach((r, j) => { if (Math.abs((r.s + r.e) / 2 - mid) < Math.abs((lines[i].s + lines[i].e) / 2 - mid)) i = j; });
      const r = lines[i], fi = hs[i] / (r.e - r.s);
      const dy = Math.round(to[i] + hs[i] / 2 + (mid - (r.s + r.e) / 2) * fi - (sd.y1 - sd.y0) / 2) - sd.y0;
      t2.drawImage(sd.img, sd.x || 0, sd.y + dy - top);
      placed.add(sd);
    }
    c2.drawImage(tmp, 0, top);
    // התיבות זזות (ומוגדלות) עם השורות: קודם השורות שיורדות, מהתחתונה, ואחר כך שעולות, מהעליונה – כדי שאף שורה לא תוזז פעמיים
    const shifts = lines.map((r, i) => ({ s: r.s, e: r.e, k: to[i] - r.s, f: fs[i] === 1 ? 1 : hs[i] / (r.e - r.s) })).filter(m => m.k || m.f !== 1);
    for (const m of shifts.filter(m => m.k > 0 || (m.k === 0 && m.f !== 1)).reverse()) shift(m.s, m.e, m.k, m.f, pivot);
    for (const m of shifts.filter(m => m.k < 0)) shift(m.s, m.e, m.k, m.f, pivot);
  }
  // עצמים שלא היו בקטע שהתרווח חוזרים למקומם
  for (const t of taken) if (!placed.has(t)) c2.drawImage(t.img, t.x, t.y0);
  return scales;
}

/**
 * מוחק את k השורות שמ-cut בתמונה: מה שמתחתיהן עולה, והשורות נוספות לרווחים הריקים הגדולים שמתחתיהן (שורה ריקה
 * מהקטע עצמו, כדי שקווים אנכיים של מסגרת יימשכו), ואם אין – לתחתית העמוד. shift – כמו ב-openRows
 */
function dropRows(canvas, cut, k, shift) {
  const { W, H, c2, runs } = blankGap(canvas, 0, 0);
  if (k < 1 || cut + k > H) return;
  const blankRow = document.createElement('canvas');
  blankRow.width = W; blankRow.height = 1;
  blankRow.getContext('2d').drawImage(canvas, 0, cut + 1, W, 1, 0, 0, W, 1);
  const below = runs.filter(r => r.s >= cut + k).sort((a, b) => (b.e - b.s) - (a.e - a.s));
  const give = [];
  let left = k;
  for (const r of below) {
    if (left <= 0) break;
    const n = Math.min(left, r.e - r.s);
    if (n < 1) continue;
    give.push({ at: r.s + ((r.e - r.s) >> 1), k: n });
    left -= n;
  }
  if (left > 0) give.push({ at: H, k: left });
  c2.imageSmoothingEnabled = false;
  // לפי הסדר מלמעלה: כל פעם נמחקות g.k שורות ב-cut, ומה שבין cut למקום שמקבל את השורות עולה
  for (const g of give.sort((a, b) => a.at - b.at)) {
    const h = g.at - cut - g.k;
    if (h > 0) {
      const tmp = document.createElement('canvas');
      tmp.width = W; tmp.height = h;
      tmp.getContext('2d').drawImage(canvas, 0, cut + g.k, W, h, 0, 0, W, h);
      c2.drawImage(tmp, 0, cut);
    }
    c2.drawImage(blankRow, 0, 0, W, 1, 0, g.at - g.k, W, g.k);
    shift(cut + g.k, g.at, -g.k);
  }
}

/** השורות הריקות בתמונה (runs: { s, e }), והרווח הריק הארוך ביותר שבין from ל-to (best) */
function blankGap(canvas, from, to) {
  const { W, H, c2, blank } = blankRows(canvas);
  const runs = [];
  for (let y = 0, s = -1; y <= H; y++) {
    if (y < H && blank[y]) { if (s < 0) s = y; } else if (s >= 0) { runs.push({ s, e: y }); s = -1; }
  }
  // הרווח הארוך ביותר בין from ל-to
  let best = null;
  for (const r of runs) {
    const s = Math.max(r.s, Math.ceil(from)), e = Math.min(r.e, Math.floor(to));
    if (e - s > 0 && (!best || e - s > best.e - best.s)) best = { s, e, run: r };
  }
  return { W, H, c2, runs, best };
}

/**
 * מספור האזורים לפי הסדר בעמוד: מלמעלה למטה, ובאותה שורה – מימין לשמאל. ranks[i] – המספר של slots[i]
 */
export function slotRanks(slots) {
  const items = slots.map((s, i) => ({ i, x: s.box.x, y: s.box.y, h: s.box.h }));
  items.sort((a, b) => a.y - b.y);
  const rows = [];
  items.forEach(it => {
    const row = rows.find(r => Math.abs(r.y - it.y) <= it.h * 0.6);
    if (row) { row.items.push(it); row.y = (row.y * (row.items.length - 1) + it.y) / row.items.length; }
    else rows.push({ y: it.y, items: [it] });
  });
  rows.sort((a, b) => a.y - b.y);
  const ranks = [];
  let n = 0;
  rows.forEach(r => { r.items.sort((a, b) => b.x - a.x); r.items.forEach(it => { ranks[it.i] = ++n; }); });
  return ranks;
}

/**
 * הפסקאות: אזור שסומן joinPrev מצטרף לפסקה של האזור שלפניו בעמוד. הרווח לפני הפסקה נקבע באזור הראשון שלה
 * (spaceBefore), והרווח אחריה – באחרון (spaceAfter), באחוזים מגודל הטקסט. לכל אזור: { top, bottom } –
 * { pct } רווח שנקבע, {} אוטומטי, { inner: true } בתוך הפסקה. אזורים בשורה הראשונה או האחרונה מקבלים את רווח הפסקה
 */
export function paraEdges(slots) {
  const ranks = slotRanks(slots);
  const groups = [];
  for (const i of slots.map((s, i) => i).sort((a, b) => ranks[a] - ranks[b])) {
    if (slots[i].joinPrev && groups.length) groups[groups.length - 1].push(slots[i]);
    else groups.push([slots[i]]);
  }
  const sameRow = (a, b) => Math.abs(a.box.y - b.box.y) <= Math.max(a.box.h, b.box.h) * 0.6;
  const out = new Map();
  for (const g of groups) {
    const head = g[0], tail = g[g.length - 1];
    for (const s of g) out.set(s, {
      top: !sameRow(s, head) ? { inner: true } : head.spaceBefore != null ? { pct: head.spaceBefore } : {},
      bottom: !sameRow(s, tail) ? { inner: true } : tail.spaceAfter != null ? { pct: tail.spaceAfter } : {}
    });
  }
  return out;
}

export async function templateCanvas(tpl, values) {
  const img = await loadImage(tpl.image);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  const fonts = await templateFonts(tpl);
  // התמונה שעליה כותבים, לפני הכתיבה: ממנה בודקים את המקום הפנוי מעל ומתחת לכל אזור,
  // ובה פותחים מקום כשצריך (ולכן גם התיבות מועתקות – הן זזות יחד עם התמונה)
  const src = document.createElement('canvas');
  src.width = canvas.width; src.height = canvas.height;
  src.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
  // אזור שהוזז בעורך (origin – המקום שלו בקובץ): הטקסט המקורי נמחק מהמקום הישן, והשם שליד השעה עובר יחד איתה
  const sctx0 = src.getContext('2d');
  const wipe = (b, bg) => {
    const pad = Math.max(2, (b.size || b.h * 0.72) * 0.08);
    sctx0.fillStyle = bg;
    sctx0.fillRect(b.x - pad, b.y - pad, b.w + 2 * pad, b.h + 2 * pad);
  };
  for (const s of tpl.slots) {
    if (!s.origin) continue;
    const bg = (s.style || {}).bg || '#ffffff';
    wipe(s.origin.box, bg);
    if (s.origin.labelBox && s.labelBox) wipe(s.origin.labelBox, (s.labelStyle || {}).bg || bg);
  }
  for (const s of tpl.slots) {
    const from = s.origin && s.origin.labelBox, to = s.labelBox;
    if (from && to) sctx0.drawImage(img, from.x, from.y, from.w, from.h, to.x, to.y, to.w, to.h);
  }
  const copy = b => b && { ...b }, given = tpl;
  tpl = { ...tpl, slots: tpl.slots.map(s => ({ ...s, box: copy(s.box), labelBox: copy(s.labelBox),
    ...(s.origin ? { origin: { box: s.origin.box, labelBox: copy(s.origin.labelBox) } } : {}) })),
    candidates: (tpl.candidates || []).map(c => ({ ...c, box: copy(c.box) })) };
  // המפתח של אזור טקסט נקבע לפי מקומו בקובץ – נשמר לפני שהאזורים זזים בריווח מחדש, כדי שעריכות לשבוע ימשיכו להתאים
  for (const s of tpl.slots) if (s.box) s.renderKey = slotKey(s);
  // תיבה שסומנה גבוהה מהטקסט שלה ונכנסת לשורה שמעליה או מתחתיה (למשל אזור טקסט שמגיע עד אמצע "מנחה"):
  // הגובה שלה מותאם לדיו בפועל, כדי שהרקע שמכסה את הטקסט הישן לא ימחק חלק מהשורה השכנה
  const hits = (a, b) => a && b && a !== b && Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);
  for (const s of tpl.slots) {
    const b = s.box;
    if (!b || !b.size || b.baseline == null || s.kind === 'erase') continue;
    // גם טקסט מהקובץ שלא סומן כאזור (שורת טלפון שמתחת לברכה): התיבה של הברכה מה-PDF יכולה להגיע עד אמצעו
    const inside = k => k.x >= b.x - 1 && k.x + k.w <= b.x + b.w + 1 && k.y >= b.y - 1 && k.y + k.h <= b.y + b.h + 1;
    if (!tpl.slots.some(o => o !== s && o.kind !== 'erase' && (hits(b, o.box) || hits(b, o.labelBox))) &&
      !tpl.candidates.some(c => hits(b, c.box) && !inside(c.box))) continue;
    const r = tightBox(src, b);
    if (r) { Object.assign(b, r); b.tight = true; }
  }
  // סימני פיסוק שצמודים לטקסט בשורה ("שבת שלום!!!"): בקובץ הם פריטים נפרדים, ולכן אזור טקסט שנוצר מהטקסט שזוהה
  // לא כולל אותם. הם מצורפים לאזור, כדי שיימחקו יחד עם הטקסט הישן ושטקסט חדש וארוך יותר לא יוקטן בגללם
  for (const s of tpl.slots) {
    const b = s.box;
    if (!b || s.kind !== 'text' || s.labelBox || s.origin) continue;
    const others = [...tpl.slots.filter(o => o !== s).flatMap(o => [o.box, o.labelBox]), ...tpl.candidates.map(c => c.box)]
      .filter(k => k && !(Math.abs(k.x - b.x) < 1 && Math.abs(k.y - b.y) < 1));
    for (const dir of [-1, 1]) {
      const r = gluedMarks(src, b, dir, (s.style || {}).bg || '#ffffff', others);
      if (r) { b.w += r.w; if (dir < 0) b.x -= r.w; }
    }
  }
  // ניקוד מופרד שמעל האזור או מתחתיו נמחק יחד איתו
  // בתיבה שהותאמה לדיו אין מה להוסיף: מה שמעליה ומתחתיה הוא השורה השכנה (או קו של בועה), לא ניקוד
  for (const s of tpl.slots) if (s.box && !s.box.tight) Object.assign(s.box, markMargins(src, s.box));
  // תיבה שסומנה גבוהה ונכנסת לקו מפריד שמעליה או מתחתיה (למשל אזור שם החג בתבנית בלי טקסט בקובץ): היא מקוצרת
  // עד הקו, כדי שהרקע שמכסה את הטקסט הישן לא ימחק חלק מהקו
  {
    const { rule } = blankRows(src);
    for (const s of tpl.slots) {
      const b = s.box;
      if (!b || s.kind === 'erase') continue;
      const y0 = Math.max(0, Math.floor(b.y - (b.up || 0))), y1 = Math.min(src.height, Math.ceil(b.y + b.h + (b.down || 0)));
      const mid = b.baseline != null ? b.baseline - (b.size || b.h * 0.5) * 0.35 : (y0 + y1) / 2;
      let top = y0, bottom = y1;
      for (let y = y0; y < y1; y++) if (rule[y]) { if (y < mid) top = Math.max(top, y + 3); else bottom = Math.min(bottom, y - 2); }
      if ((top === y0 && bottom === y1) || bottom - top < 4) continue;
      const nt = Math.max(b.y, top), nb = Math.min(b.y + b.h, bottom);
      if (nb - nt < 4) continue;
      Object.assign(b, { y: nt, h: nb - nt, up: Math.min(b.up || 0, nt - top), down: Math.min(b.down || 0, bottom - nb) });
    }
  }
  // המקום הישן של השם זז יחד עם הטקסט שבקובץ, כדי שיימצא לפיו הטקסט של השם (redrawLabel)
  const allBoxes = [...tpl.slots.flatMap(s => [s.box, s.labelBox, s.origin && s.origin.labelBox]), ...tpl.candidates.map(c => c.box)].filter(Boolean);
  // כל ההזזות לפי הסדר: מהן יודעים איפה נקודה מהקובץ נמצאת בתמונה החדשה, ולהפך
  const moves = [];
  // f ≠ 1 – השורה גם מוגדלת (סביב pivot אופקית, ומראשיתה אנכית): התיבות שבתוכה מוגדלות איתה, וגם גודל הכתב
  const shiftBoxes = (cut, end, k, f = 1, pivot = 0) => {
    moves.push([cut, end, k, f]);
    for (const b of allBoxes) {
      const mid = b.y + b.h / 2;
      if (!(mid >= cut && mid < end)) continue;
      if (f === 1) { b.y += k; if (b.baseline != null) b.baseline += k; continue; }
      const at = v => cut + k + (v - cut) * f;
      if (b.baseline != null) b.baseline = at(b.baseline);
      b.y = at(b.y); b.h *= f;
      b.x = pivot + (b.x - pivot) * f; b.w *= f;
      for (const key of ['size', 'up', 'down']) if (b[key] != null) b[key] *= f;
    }
  };
  // טקסט שנמחק מהקובץ: נמחק מהתמונה, והמקום שהתפנה מתחלק בין הרווחים שבין השורות סביבו
  // שורת זמן שאין לה ערך בלוח הזה (תפילה שלא חלה בו, זמן שאין ביום הזה): השורה כולה – השעה, השם שלידה והקו
  // שביניהם – נמחקת ומתרווחת כמו מחיקה, במקום שתישאר בה השעה הישנה מהקובץ
  /*
   * רוחב שמותר לטקסט חדש בשורה משלו (קידוש, הודעה, שם שבת מיוחדת): בקובץ התיבה ברוחב הטקסט הישן בלבד, שיכול להיות
   * קצר בהרבה מהחדש. כשאין בשורה עוד אזור – עד הדיו הקרוב משני הצדדים (בועה, מסגרת) סביב המרכז, ולא יותר מ-80% מהעמוד
   */
  const wideRoom = (s, b, size, cx = b.x + b.w / 2) => {
    if (!['kiddush', 'text', 'special', 'title', 'parasha', 'parashaName', 'address'].includes(s.kind) || s.labelBox) return 0;
    if (tpl.slots.some(o => o !== s && o.kind !== 'erase' && o.box && Math.abs((o.box.y + o.box.h / 2) - (b.y + b.h / 2)) < Math.max(o.box.h, b.h) / 2)) return 0;
    const bg = (s.style || {}).bg || '#ffffff';
    const L = b.x - freeBeside(src, b, -1, bg, src.width), R = b.x + b.w + freeBeside(src, b, 1, bg, src.width);
    return Math.max(0, Math.min(2 * Math.min(cx - L, R - cx) - size, src.width * 0.8));
  };
  // כך גם טקסט שנמחק בעריכה (ריק) בשורה משלו: השורה מתרווחת במקום שיישאר רווח ריק
  if (values) {
    const host0 = specialHost(tpl.slots);
    const rowOf = (a, b) => Math.abs((a.y + a.h / 2) - (b.y + b.h / 2)) < Math.max(a.h, b.h) / 2;
    const gone = [];
    for (const s of tpl.slots) {
      if (!s.box || s.kind === 'erase') continue;
      const v = slotText(s, values, host0);
      const timeless = (s.kind === 'rule' || s.kind === 'zman') && v == null;
      const empty = (s.kind === 'text' || s.kind === 'special') && v != null && !String(v).replace(/\[\/?[biu]\]/g, '').trim()
        && !tpl.slots.some(o => o !== s && o.kind !== 'erase' && o.box && rowOf(o.box, s.box));
      if (!timeless && !empty) continue;
      gone.push(s);
      const b = s.box, l = s.labelBox || b;
      const x0 = Math.min(b.x, l.x), y0 = Math.min(b.y - (b.up || 0), l.y), x1 = Math.max(b.x + b.w, l.x + l.w), y1 = Math.max(b.y + b.h + (b.down || 0), l.y + l.h);
      s.kind = 'erase';
      s.box = { ...b, x: x0, y: y0, w: x1 - x0, h: y1 - y0, up: 0, down: 0 };
      s.style = { ...(s.style || {}), bg: (s.style || {}).bg || '#ffffff' };
    }
    // כל השעות בשורה נמחקו (הדלקת נרות ושקיעה): גם מה שביניהן ("||") נמחק – תיבה אחת מקצה לקצה
    for (const s of gone) {
      const row = gone.filter(o => rowOf(o.box, s.box));
      if (row.length < 2 || tpl.slots.some(o => o.kind !== 'erase' && o.box && rowOf(o.box, s.box))) continue;
      const x0 = Math.min(...row.map(o => o.box.x)), x1 = Math.max(...row.map(o => o.box.x + o.box.w));
      const y0 = Math.min(...row.map(o => o.box.y)), y1 = Math.max(...row.map(o => o.box.y + o.box.h));
      Object.assign(s.box, { x: x0, w: x1 - x0, y: y0, h: y1 - y0 });
    }
  }
  const erased = tpl.slots.filter(s => s.kind === 'erase' && s.box);
  // טקסט רב-שורתי שהשבוע תופס פחות שורות מבקובץ – עריכת הנוסח לשבוע, או ערך קצר יותר (למשל שורת קידוש בלי
  // קידוש מאושר: רק הכותרת): השורות שנשארו נשארות למעלה, והשורות שפונו נמחקות מהתמונה ומתרווחות כמו מחיקה
  // מהלוח, כך שהמקום מתחלק באופן יחסי בין כל הרווחים – אבל רק בציור של השבוע הזה, בלי לשנות את התבנית
  const hostRows = specialHost(tpl.slots);
  for (const s of tpl.slots) {
    const b = s.box, was = s.srcLines;
    if (!b || !s.wrap || !(was > 1) || !values) continue;
    const raw = slotText(s, values, hostRows);
    if (raw == null) continue;
    let now;
    if (/\S\s*\n\s*\S/.test(raw) || (values.edits && slotKey(s) in values.edits)) now = raw.split('\n').filter(ln => ln.trim()).length;
    else {
      // טקסט בלי ירידות שורה: שורה אחת רק כשהוא נכנס ברוחב, בגודל המקורי (כמו בשלב 1)
      const rich = parseMarkup(raw.replace(/\s*\n\s*/g, ' ').trim());
      if (!rich.plain) continue;
      const f = fonts[b.font] || fonts[tpl.mainFont], st = s.style || { bg: '#fff', fg: '#000', bold: false };
      const size = (b.size || b.h * 0.72) * ((s.sizePct || 100) / 100);
      const write = textWriter(ctx, f, slotLook(s, f, st), b.x + b.w / 2, styledRuns(rich, s.underline || s.ulDim));
      const measure = str => write(str, size, b.baseline ?? (b.y + b.h * 0.78), false), room = Math.max(b.w * 1.15, b.w + size, wideRoom(s, b, size));
      // לא נכנס בשורה אחת: כמה שורות ייכתבו (כמו בשלב 1 – כמה שפחות שורות שנכנסות ברוחב)
      const split = measure(rich.plain) <= room ? null : splitLines(rich.plain, measure, s.lineCount || 2, room);
      now = !split ? (measure(rich.plain) <= room ? 1 : 0) : Math.max(...split.map(measure)) <= room ? split.length : 0;
    }
    if (now < 1 || now >= was) continue;
    // השורות שבתמונה: כשזוהו בדיוק כמספר השורות שבקובץ יודעים איזה מקום להשאיר ואיזה למחוק. שורות שהדיו שלהן
    // נוגע זו בזו (אות עולה מתחת לאות יורדת) מזוהות כפס אחד – מספיק שהשורות שנשארות זוהו כל אחת לחוד
    let rows = inkLines(src, b);
    const lineH = (b.size || b.h / was * 0.72) * 1.6;
    if (rows.length < was) {
      // פס של כמה שורות נוגעות: מחולק לפי הגובה של שורה בקובץ, אם כך יוצא בדיוק מספר השורות שבקובץ
      const pitch = b.h / was, parts = rows.map(r => Math.max(1, Math.round((r.bottom - r.top + 1) / pitch)));
      if (parts.reduce((t, k) => t + k, 0) === was) rows = rows.flatMap((r, i) => Array.from({ length: parts[i] }, (_, j) => {
        const h = (r.bottom - r.top + 1) / parts[i];
        return { top: Math.round(r.top + j * h), bottom: Math.round(r.top + (j + 1) * h) - 1 };
      }));
    }
    if (rows.length > was || rows.length <= now || rows.slice(0, now).some(r => r.bottom - r.top + 1 > lineH)) continue;
    const gone = { top: rows[now].top, bottom: rows[rows.length - 1].bottom };
    erased.push({ kind: 'erase', box: { x: b.x, y: gone.top, w: b.w, h: gone.bottom - gone.top + 1, size: b.size, up: 0, down: 0 }, style: s.style });
    // מרכז וגובה של כל שורה שנשארה, כדי שהטקסט החדש ייכתב על השורות כפי שהן אחרי הריווח מחדש
    s.rowHint = rows.slice(0, now).map(r => [(r.top + r.bottom) / 2, r.bottom - r.top + 1]);
    const keepTop = rows[0].top, keepBottom = rows[now - 1].bottom;
    Object.assign(b, { y: keepTop, h: keepBottom - keepTop + 1, baseline: (keepTop + keepBottom) / 2 + (b.size || b.h * 0.72) * 0.3, up: 0, down: 0 });
  }
  /*
   * לוח של כמה טורים (ערב שבת ויום השבת זה ליד זה): שורה שנמחקה בטור אחד נסגרת רק בטור שלה – מה שמתחתיה בטור עולה,
   * והטור השני לא זז. טור: בשורה של המחיקה יש עוד דיו לצד, והגבול שבאמצע ביניהם פנוי לאורך כמה שורות מתחת
   */
  const inColumn = e => {
    const R = blankRows(src), { W, isInk } = R, b = e.box;
    const y0 = Math.max(0, Math.floor(b.y - (b.up || 0))), y1 = Math.min(src.height, Math.ceil(b.y + b.h + (b.down || 0)));
    const colInk = (x, ya, yb) => { for (let y = ya; y < yb; y++) if (isInk(x, y)) return true; return false; };
    let oL = -1, oR = -1;
    for (let x = Math.floor(b.x) - 3; x >= 0; x--) if (colInk(x, y0, y1)) { oL = x; break; }
    for (let x = Math.ceil(b.x + b.w) + 3; x < W; x++) if (colInk(x, y0, y1)) { oR = x; break; }
    if (oL < 0 && oR < 0) return false;
    const xL = oL >= 0 ? Math.round((oL + b.x) / 2) : 0, xR = oR >= 0 ? Math.round((oR + b.x + b.w) / 2) : W;
    // עד איפה הגבול פנוי: שם נגמר הטור (שורה שעוברת לרוחב, קו מפריד)
    const crosses = y => (oL >= 0 && (isInk(xL - 1, y) || isInk(xL, y) || isInk(xL + 1, y))) || (oR >= 0 && (isInk(xR - 1, y) || isInk(xR, y) || isInk(xR + 1, y)));
    let yEnd = y1;
    while (yEnd < src.height && !crosses(yEnd)) yEnd++;
    // השורה שחוצה את הגבול מתחילה כבר באות הגבוהה הראשונה שלה (גם אם היא לא על הגבול) – היא לא חלק מהטור
    const any = y => { for (let x = xL; x < xR; x++) if (isInk(x, y)) return true; return false; };
    if (yEnd < src.height) while (yEnd > y1 && any(yEnd - 1)) yEnd--;
    if (yEnd - y1 < 2 * (y1 - y0)) return false;
    // השורות בטור (לפני המחיקה)
    const bands = [];
    for (let y = Math.max(0, y0 - 3 * (y1 - y0)), st = -1; y <= yEnd; y++) {
      let n = 0;
      if (y < yEnd) for (let x = xL; x < xR && n <= 2; x++) if (isInk(x, y)) n++;
      if (y < yEnd && n > 2) { if (st < 0) st = y; } else if (st >= 0) { bands.push({ s: st, e: y }); st = -1; }
    }
    const mine = bands.find(r => r.e > y0 && r.s < y1), next = bands.find(r => r.s >= y1 && (!mine || r.s >= mine.e));
    const c = src.getContext('2d');
    c.fillStyle = (e.style || {}).bg || '#ffffff';
    const pad = Math.max(2, (b.size || b.h * 0.72) * 0.08);
    c.fillRect(b.x - pad, y0 - pad, b.w + 2 * pad, y1 - y0 + 2 * pad);
    if (!mine || !next) return true;
    const d = next.s - mine.s, h = yEnd - next.s;
    if (d > 0 && h > 0) {
      const tmp = document.createElement('canvas');
      tmp.width = xR - xL; tmp.height = h;
      tmp.getContext('2d').drawImage(src, xL, next.s, xR - xL, h, 0, 0, xR - xL, h);
      c.fillRect(xL, next.s - d, xR - xL, h + d);
      c.drawImage(tmp, xL, next.s - d);
      for (const k of allBoxes) {
        const mx = k.x + k.w / 2, my = k.y + k.h / 2;
        if (mx >= xL && mx < xR && my >= next.s && my < yEnd) { k.y -= d; if (k.baseline != null) k.baseline -= d; }
      }
    }
    return true;
  };
  for (let i = erased.length - 1; i >= 0; i--) if (inColumn(erased[i])) erased.splice(i, 1);
  erased.sort((a, b) => a.box.y - b.box.y);
  // תיבות של אזורים שתופסים כמה שורות בתמונה – כדי שהשורות שלהן יזוזו יחד בריווח מחדש
  const units = tpl.slots.filter(s => s.kind !== 'erase' && s.box && s.box.size && s.box.h > s.box.size * 1.5).map(s => s.box);
  // הגודל של כל אזור לפני הריווח מחדש, כדי לדעת כמה הוגדל איתו
  const size0 = new Map(tpl.slots.map(s => [s, s.box && s.box.size]));
  const scales = erased.length ? respace(src, erased, shiftBoxes, units, tpl.slots.filter(s => s.kind !== 'erase').flatMap(s => [s.box, s.labelBox]).filter(Boolean)) : [];
  // איפה נקודה מהקובץ נמצאת בתמונה אחרי כל ההזזות
  const mapY = y => moves.reduce((y, [cut, end, k, f = 1]) => y >= cut && y < end ? cut + k + (y - cut) * f : y, y);

  // שלב 1: השורות והגודל של כל אזור, לפי הרוחב
  const host = specialHost(tpl.slots);
  const plans = [];
  for (const s of tpl.slots) {
    if (s.kind === 'erase') continue;
    const raw = slotText(s, values, host);
    if (raw == null) continue;
    // ירידות שורה שנשמרו בעריכה לשבוע מסוים: קובעות את השורות רק כשמותר לגלוש
    const own = s.wrap && /\S\s*\n\s*\S/.test(raw);
    const rich = parseMarkup(own ? raw.trim() : raw.replace(/\s*\n\s*/g, ' ').trim());
    const text = rich.plain, styled = styledRuns(rich, s.underline || s.ulDim);
    const b = s.box, st = s.style || { bg: '#fff', fg: '#000', bold: false };
    let size = (b.size || b.h * 0.72) * ((s.sizePct || 100) / 100);
    let cx = b.x + b.w / 2;
    const baseline = b.baseline ?? (b.y + b.h * 0.78);
    const f = fonts[b.font] || fonts[tpl.mainFont];
    const mk = (c, x) => textWriter(c, f, slotLook(s, f, st), x, styled);
    let writeAt = mk(ctx, cx);
    // שעה ליד שם ("שחרית – 8:45"): הצד הקרוב לשם נשאר במקומו, ושעה רחבה יותר (08:45) גדלה לצד הרחוק – עד הדיו
    // הבא בשורה – במקום להתרחב לשני הצדדים ולכסות את הקו שבין השם לשעה
    // בלי תיבה לשם (תבנית שסומנה בלי שמות): הצד של השם הוא הצד שבו הדיו (הקו והשם) קרוב יותר
    const nearL = !s.wrap && !s.labelBox && (s.kind === 'rule' || s.kind === 'zman') ? freeBeside(src, b, -1, st.bg, size * 3) : 0;
    const nearR = nearL ? freeBeside(src, b, 1, st.bg, size * 3) : 0;
    const lb = !s.wrap && (s.labelBox || (nearL && nearR !== nearL ? { x: nearR < nearL ? b.x + b.w : b.x - 1, w: 1 } : null));
    // שעות בטור של טבלה: היישור של הטור (שעות שמתחילות או נגמרות באותו מקום) קובע איזה צד נשאר במקומו
    const col = lb && tpl.slots.filter(o => o !== s && (o.kind === 'rule' || o.kind === 'zman') && o.box);
    const same = f => col ? col.filter(o => Math.abs(f(o.box) - f(b)) < 6).length : 0;
    const aL = same(k => k.x), aR = same(k => k.x + k.w), aC = same(k => k.x + k.w / 2);
    const toLeft = aL >= 2 && aL > aR && aL > aC ? false : aR >= 2 && aR > aL && aR > aC ? true : lb && lb.x + lb.w / 2 > b.x + b.w / 2;
    const free = lb ? freeBeside(src, b, toLeft ? -1 : 1, st.bg, size * 5) : 0;
    // ולא יותר מרוחב העמוד סביב מרכז האזור, כדי שטקסט ארוך (גם בשורה שהוגדלה בריווח מחדש) לא ייצא מהדף
    const room = Math.min(Math.max(b.w * 1.15, b.w + size, lb ? b.w + free - size * 0.3 : 0, wideRoom(s, b, size, cx)),
      Math.max(b.w, 2 * Math.min(cx, canvas.width - cx) - size));
    // טקסט חדש בשורה משלו, שהשורה הישנה שלו לא הוגדלה בריווח מחדש (למשל ליד בועה בצד): גדל כמו שאר השורות בקטע,
    // כדי שיישאר בגודל יחסי להן – עד הרוחב של המקום שלו, כדי שלא יגיע לבועה
    const sec = scales.find(k => b.y + b.h / 2 >= k.top && b.y + b.h / 2 < k.bottom);
    const grown = b.size && size0.get(s) ? b.size / size0.get(s) : 1;
    const alone = !s.labelBox && !tpl.slots.some(o => o !== s && o.kind !== 'erase' && o.box && Math.abs((o.box.y + o.box.h / 2) - (b.y + b.h / 2)) < Math.max(o.box.h, b.h) / 2);
    if (sec && alone && !s.rowHint && sec.f > grown * 1.01 && (s.kind === 'text' || s.kind === 'kiddush')) {
      const parts = (/\S\s*\n\s*\S/.test(text) ? text.split('\n') : s.wrap && s.lines ? chosenLines(text, s.lines, s.lineCount || 2) || [text] : [text]);
      const widest0 = Math.max(...parts.map(ln => writeAt(ln, size, baseline, false)));
      // עד הדיו הקרוב משני הצדדים (בועה בצד), סביב מרכז האזור
      const L = b.x - freeBeside(src, b, -1, st.bg, canvas.width), R = b.x + b.w + freeBeside(src, b, 1, st.bg, canvas.width);
      const near = Math.min(room, 2 * Math.min(cx - L, R - cx) - size * 0.5);
      size *= Math.max(1, Math.min(sec.f / grown, widest0 > 0 ? near / widest0 : 1));
    }
    const minSize = size * 0.6;
    // טקסט ארוך מהמקום: מקטינים עד 70%, ואם עדיין לא נכנס ומותר לגלוש – מחלקים לכמה שורות
    let w = writeAt(text, size, baseline, false);
    let lines = [text];
    // שם שבת מיוחדת שנוסף לכותרת ולא נכנס בשורה אחת יורד לשורה משלו, בגודל המקורי ככל האפשר
    const added = s.kind === host && values.special ? text.lastIndexOf(' – ') : -1;
    const count = s.lineCount || 2;
    const chosen = s.wrap ? chosenLines(text, s.lines, count) : null;
    const widest = ls => Math.max(...ls.map(ln => writeAt(ln, size, baseline, false)));
    let pre = null;
    // טקסט שתפס כמה שורות בקובץ הישן (srcLines): מחלקים לשורות בגודל המקורי, ומקטינים רק אם עדיין לא נכנס
    const multi = s.wrap && s.srcLines > 1;
    const split = w > room && multi && !chosen ? splitLines(text, str => writeAt(str, size, baseline, false), count, room) : null;
    if ((w > room || own) && chosen) {
      // השורות שנבחרו נכתבות בגודל המקורי, ומוקטנות רק כשהשורה הרחבה ביניהן עדיין לא נכנסת.
      // המקום לשורות הנוספות נפתח בריווח העמוד (שלב 2), כדי שהטקסט יישאר בגודל של השורות שלידו
      const cw = widest(chosen);
      if (cw > room) size = Math.max(size * 0.7, size * room / cw);
      lines = chosen;
      w = widest(lines);
    } else if (split && widest(split) <= room) {
      lines = split;
      w = widest(lines);
    } else if (w > room && added > 0) {
      // בשורה משלו השם המיוחד נכתב במלואו ("שבת הגדול", ולא רק "הגדול" כמו אחרי "לשבת צו –")
      lines = [text.slice(0, added), s.kind === 'parashaName' ? String(values.special).trim() : text.slice(added + 3)];
      const widest = () => Math.max(...lines.map(ln => writeAt(ln, size, baseline, false)));
      w = widest();
      if (w > room) { size = Math.max(size * 0.7, size * room / w); w = widest(); }
    } else if (w > room && s.wrap && (pre = splitLines(text, str => writeAt(str, size, baseline, false), count, room)) && widest(pre) <= room) {
      // טקסט שמותר לו לגלוש: קודם מחלקים לשורות בגודל המקורי, ורק אם עדיין לא נכנס – מקטינים
      lines = pre;
      w = widest(lines);
    } else if (w > room) {
      size = Math.max(size * 0.7, size * room / w);
      w = writeAt(text, size, baseline, false);
      if (s.wrap) {
        const split = splitLines(text, str => writeAt(str, size, baseline, false), count);
        if (split) { lines = split; w = Math.max(...lines.map(ln => writeAt(ln, size, baseline, false))); }
      }
    }
    if (lb && lines.length === 1) {
      cx = toLeft ? b.x + b.w - w / 2 : b.x + w / 2;
      writeAt = mk(ctx, cx);
    }
    // המרווח בין השורות: כפי שנבחר, אבל לא פחות ממרווח נוח לקריאה. need – המינימום שבו שורה לא עולה על השורה שמעליה
    const n = lines.length, pct = s.wrap ? (s.lineHeightPct || 100) / 100 : 1;
    const layout = function (sz) {
      const ink = lines.map(ln => (this && this.writeAt || writeAt).ink(ln, sz));
      const touch = n > 1 ? Math.max(...ink.slice(1).map((m, i) => ink[i].desc + m.asc)) : 0, need = n > 1 ? touch + sz * 0.08 : 0;
      const gap = Math.max(sz * 1.15 * pct, need + sz * 0.15);
      // ריווח פסקה: הרווח שמעל הטקסט ומתחתיו גדול מהרווח שבין שורותיו, כדי שייראה כפסקה נפרדת מהשורות השכנות
      const para = n > 1 ? gap - touch + sz * 0.35 : 0;
      return { ink, need, gap, touch, para, minPara: n > 1 ? sz * 0.15 : 0, height: g => (n - 1) * g + ink[0].asc + ink[n - 1].desc };
    };
    // pen – כותב באותו גופן על קנבס אחר (התמונה שעליה מסדרים את הפסקאות)
    // שורות שנשארו אחרי מחיקת שורה בשבוע הזה: המקום והגובה שלהן בתמונה אחרי הריווח מחדש
    const rowsAt = s.rowHint && s.rowHint.length === lines.length ? s.rowHint.map(([c, h]) => {
      const slope = mapY(c + 1) - mapY(c);
      return [mapY(c), h * slope];
    }) : null;
    plans.push({ s, text, st, size, minSize, cx, writeAt, lines, w, n, rowsAt, pre: b.size && size0.get(s) ? b.size / size0.get(s) : 1, rowHint0: s.rowHint && s.rowHint.map(r => r[1]), layout, mk, mv: moves.length, pen: c => mk(c, cx) });
  }

  // עצמים בצד השורות (בועת הסבר) יוצאים מהתמונה עד סוף הכתיבה: הרקע של טקסט חדש לא מוחק חלק מהם (קצה הזנב שליד
  // השורה), והם לא נחשבים שורה בריווח. התיבה שלהם זזה עם כל הזזה, והם נכתבים מחדש בסוף, מעל הכל
  const rewritten = tpl.slots.filter(s => s.kind !== 'erase').flatMap(s => [s.box, s.labelBox]).filter(Boolean);
  const bubbles = takeSides(src, blankRows(src), rewritten).map(t => {
    const m = { x: t.x, y: t.y0, w: t.img.width, h: t.img.height, img: t.img };
    allBoxes.push(m);
    return m;
  });

  // שלב 2: ריווח הפסקאות, מלמעלה למטה. הרווח מעל פסקה ומתחתיה נקבע בשורות הריקות שבתמונה (מה שמתחת עולה או יורד),
  // וטקסט של כמה שורות נכתב כבר כאן על התמונה, כדי שהרווח מהשורה שמתחתיו יימדד מהטקסט החדש
  const spaceOf = (p, sz) => {
    const b = p.s.box;
    // כמה שורות: נבדקות רק העמודות של הטקסט עצמו, כדי שקו שעובר בקצה התיבה (הזנב של בועה) לא ייחשב שורה שכנה
    const x0 = p.n > 1 ? p.cx - p.w / 2 : Math.min(b.x, p.cx - p.w / 2), x1 = p.n > 1 ? p.cx + p.w / 2 : Math.max(b.x + b.w, p.cx + p.w / 2);
    return verticalRoom(src, b, x0, x1, sideBoxes(tpl, p.s), p.st.bg, sz * (p.n + 1), sz);
  };
  const edges = paraEdges(tpl.slots.filter(s => s.kind !== 'erase'));
  // המרווח הרצוי: { px, exact }. exact – בדיוק כך (הגבאי קבע), אחרת – לפחות כך. null – נשאר כמו בקובץ
  const want = (spec, p, L) => {
    if (spec.pct != null) return { px: spec.pct / 100 * p.size, exact: true };
    if (p.n < 2) return null;
    // בתוך פסקה – כמו הרווח שבין השורות; פסקה אוטומטית – רווח מעט גדול ממנו
    return { px: spec.inner ? L.gap - L.touch : L.para, exact: false };
  };
  // רווח שנקבע מתחת לפסקה נשמר, כדי שרווח קטן יותר שנקבע מעל הפסקה שאחריה לא יבטל אותו (הגדול קובע)
  const marks = [];
  const markBelow = (y, px) => { const m = { x: 0, y, w: 0, h: 0, px }; marks.push(m); allBoxes.push(m); };
  const markAt = (y, p) => marks.find(m => Math.abs(m.y - y) < p.size * 0.3);
  const resize = (from, to, d) => d > 0.5 ? openRows(src, from, to, d, shiftBoxes) : d < -0.5 ? closeRows(src, from, to, -d, shiftBoxes) : 0;
  const sctx = src.getContext('2d');
  sctx.direction = 'rtl';
  sctx.textAlign = 'center';
  const done = new Set();
  for (const p of [...plans].sort((a, b) => a.s.box.y - b.s.box.y)) {
    // שורות שמסודרות לפי הריווח מחדש של המחיקה: נכתבות בשלב 3 על השורות עצמן
    if (p.rowsAt) continue;
    const b = p.s.box, e = edges.get(p.s), L = p.layout(p.size), pad = Math.max(1, p.size * 0.06);
    let top = want(e.top, p, L);
    let bottom = want(e.bottom, p, L);
    const baseline = () => b.baseline ?? (b.y + b.h * 0.78);
    let space = spaceOf(p, p.size);
    // טקסט שקיבל יותר שורות מבקובץ (קידוש ארוך): הרווח מעליו ומתחתיו כמו בקובץ – כך רווח של פסקה נשמר,
    // ואם אין מקום הוא נפתח בריווח העמוד, במקום שהשורה הנוספת תמלא את רווח הפסקה
    if (p.n > Math.max(1, p.s.srcLines || 1)) {
      // כמו בקובץ – לא פחות מהרווח שבין שורות הטקסט, ולא יותר מ-2.5 שורות
      const lim = p.size * 2.5, line = Math.max(1, L.gap - L.touch);
      if (top && !top.exact) top = { px: Math.max(line, Math.min(lim, b.y - (b.up || 0) - space.top)), exact: false };
      if (bottom && !bottom.exact) bottom = { px: Math.max(line, Math.min(lim, space.bottom - (b.y + b.h + (b.down || 0)))), exact: false };
    }
    const mark = markAt(space.top - pad, p);
    if (mark) top = { px: Math.max(mark.px, top ? top.px : 0), exact: true };
    if (p.n < 2) {
      // שורה אחת נשארת במקומה, והרווחים שהגבאי קבע נקבעים סביבה
      if (top) {
        const inkTop = Math.min(b.y, baseline() - L.ink[0].asc), above = space.top - pad;
        resize(above, inkTop, top.px - (inkTop - above));
        space = spaceOf(p, p.size);
      }
      if (bottom) {
        const inkBottom = Math.max(b.y + b.h, baseline() + L.ink[0].desc), below = space.bottom + pad;
        resize(inkBottom, below, bottom.px - (below - inkBottom));
        markBelow(inkBottom, bottom.px);
      }
      continue;
    }
    // כמה שורות: לא נכנס עם הרווחים – מורידים את מה שמתחתיו; נשאר יותר מדי מקום ושני הרווחים נקבעו – מעלים אותו
    const a = top ? top.px : 0, z = bottom ? bottom.px : 0, h = L.height(L.gap);
    const miss = h + a + z - (space.bottom - space.top + (top && top.exact ? pad : 0) + (bottom && bottom.exact ? pad : 0));
    if (miss > 1) {
      // הריווח נעשה בכל העמוד; אם העמוד הוקטן – גם הטקסט שעוד לא נכתב מוקטן באותו יחס, כדי שהגדלים יישארו יחסיים
      const sc = makeRoom(src, b.y + b.h, space.bottom + pad, miss, shiftBoxes);
      if (sc !== 1) for (const q of plans) {
        if (done.has(q)) continue;
        q.size *= sc.f; q.minSize *= sc.f; q.w *= sc.f;
        q.cx = sc.pivot + (q.cx - sc.pivot) * sc.f;
        q.writeAt = q.mk(ctx, q.cx);
        q.pen = c => q.mk(c, q.cx);
      }
    }
    else if (miss < -1 && top && top.exact && bottom && bottom.exact) resize(Math.max(b.y + b.h, space.top - pad + a + h), space.bottom + pad, miss);
    const inkBottom = paint(p, sctx, p.pen(sctx), top, bottom);
    done.add(p);
    if (bottom && bottom.exact) markBelow(inkBottom, bottom.px);
  }
  ctx.drawImage(src, 0, 0);

  // שלב 3: כתיבת שאר האזורים, והשם שליד השעה
  for (const p of plans) {
    if (!done.has(p)) paint(p, ctx, p.writeAt, null, null);
    if ((p.s.sizePct || 100) !== 100) p.s.labelInk = redrawLabel(ctx, tpl, p.s, fonts, p.st);
  }
  for (const m of bubbles) ctx.drawImage(m.img, m.x, m.y, m.w, m.h);
  // איפה נכתב כל אזור בתמונה החדשה – כדי שהמסגרות בעורך יהיו על הטקסט עצמו ובגודל שלו
  canvas.layout = {
    slots: new Map(given.slots.map((s, i) => {
      const o = tpl.slots[i];
      return [s, { box: o.box, labelBox: o.labelBox, ink: o.ink, labelInk: o.labelInk }];
    })),
    candidates: tpl.candidates.map(c => c.box),
    toView: y => moves.reduce((y, [cut, end, k, f = 1]) => y >= cut && y < end ? cut + k + (y - cut) * f : y, y),
    toSrc: y => moves.reduceRight((y, [cut, end, k, f = 1]) => y >= cut + k && y < cut + k + (end - cut) * f ? cut + (y - cut - k) / f : y, y)
  };

  /**
   * המקום, המרווח והגודל הסופיים, והכתיבה על c. top, bottom – הרווח הרצוי מעל ומתחת (מ-want).
   * מחזיר את תחתית הדיו של הטקסט
   */
  function paint(p, c, write, top, bottom) {
    const { s, st, cx, lines, n, minSize } = p, b = s.box;
    let { rowsAt } = p;
    let { size, w } = p;
    const baseline = b.baseline ?? (b.y + b.h * 0.78);
    let L, lineGap, baselines;
    if (rowsAt) {
      // הזזות שנעשו אחרי שהשורות חושבו (פתיחת מקום לטקסט אחר): השורות זזות איתן
      const later = moves.slice(p.mv);
      if (later.length) rowsAt = rowsAt.map(([c, h]) => {
        const at = y => later.reduce((y, [cut, end, k, f = 1]) => y >= cut && y < end ? cut + k + (y - cut) * f : y, y);
        return [at(c), h * (at(c + 1) - at(c))];
      });
      // הטקסט נכתב על השורות שבתמונה, באותו גודל יחסי שבו הן גדלו בריווח מחדש, ממורכז על כל שורה
      // הגודל של התיבה כבר הוגדל עם השורה (p.pre) – לא מגדילים פעמיים
      const grow = rowsAt.reduce((t, [c, h], i) => t + h / p.rowHint0[i], 0) / rowsAt.length;
      size *= grow / p.pre;
      L = p.layout(size);
      w = Math.max(...lines.map(ln => p.writeAt(ln, size, baseline, false)));
      baselines = rowsAt.map(([c], i) => c + (L.ink[i].asc - L.ink[i].desc) / 2);
    } else {
      L = p.layout(size); lineGap = L.gap;
      const space = spaceOf(p, size), pad = Math.max(1, size * 0.06);
      const avail = space.bottom - space.top, room = avail - (top ? L.minPara : 0) - (bottom ? L.minPara : 0);
      // לא נכנס: קודם מצמצמים את ריווח הפסקה, אחר כך את המרווח בין השורות (עד שהן כמעט נוגעות), ואחר כך מקטינים את הטקסט
      if (L.height(lineGap) > room && n > 1) lineGap = Math.max(L.need, lineGap - (L.height(lineGap) - room) / (n - 1));
      if (L.height(lineGap) > room && size > minSize) {
        const k = Math.max(minSize / size, room / L.height(lineGap));
        size *= k;
        L = p.layout(size);
        lineGap = Math.max(L.need, lineGap * k);
        w = Math.max(...lines.map(ln => p.writeAt(ln, size, baseline, false)));
      }
      // השורות ממורכזות סביב קו הבסיס המקורי, ומוזזות למעלה או למטה לפי הרווחים שמעליהן ומתחתיהן.
      // רווח שהגבאי קבע נמדד מהדיו השכן עצמו; כשאין מספיק מקום, הרווחים קטנים באותו יחס
      const first = baseline - (n - 1) / 2 * lineGap;
      const top0 = first - L.ink[0].asc, bottom0 = first + (n - 1) * lineGap + L.ink[n - 1].desc;
      const lo0 = space.top - (top && top.exact ? pad : 0), hi0 = space.bottom + (bottom && bottom.exact ? pad : 0);
      const a = top ? top.px : 0, z = bottom ? bottom.px : 0, slack = hi0 - lo0 - (bottom0 - top0);
      let shift;
      if (slack < 0) shift = (space.top + space.bottom) / 2 - (top0 + bottom0) / 2;
      else {
        const k = a + z > slack ? slack / (a + z) : 1, lo = lo0 + a * k, hi = hi0 - z * k;
        // טקסט שקיבל יותר שורות ממה שהיה לו בקובץ: באמצע המקום, כך שהרווח מעליו ומתחתיו שווה
        const grew = n > Math.max(1, s.srcLines || 1);
        shift = top && top.exact ? lo - top0 : bottom && bottom.exact ? hi - bottom0
          : grew ? (lo + hi) / 2 - (top0 + bottom0) / 2
          : top0 < lo ? lo - top0 : bottom0 > hi ? hi - bottom0 : 0;
      }
      baselines = lines.map((ln, i) => first + shift + i * lineGap);
    }
    const left = Math.min(b.x, cx - w / 2) - 2, right = Math.max(b.x + b.w, cx + w / 2) + 2;
    // הרקע מכסה את הטקסט המקורי ואת הדיו של החדש, ולא יותר – כדי לא למחוק את השורה השכנה
    const ul = s.underline, ulBottom = ul ? (ul.off + ul.th) * size + 2 : 0;
    let y0 = Math.min(b.y - (b.up || 0), baselines[0] - L.ink[0].asc - 2) - 1, y1 = Math.max(b.y + b.h + (b.down || 0), baselines[n - 1] + L.ink[n - 1].desc + 2, baselines[n - 1] + ulBottom) + 1;
    // כשהטקסט נכתב על שורות שבתמונה – מכסים בדיוק את השורות האלה (הכתב המקורי שלהן)
    if (rowsAt) { y0 = Math.min(y0, rowsAt[0][0] - rowsAt[0][1] / 2 - 2); y1 = Math.max(y1, rowsAt[n - 1][0] + rowsAt[n - 1][1] / 2 + 2); }
    c.fillStyle = st.bg;
    c.fillRect(left, y0, right - left, y1 - y0);
    c.fillStyle = st.fg;
    lines.forEach((ln, i) => {
      const lw = write(ln, size, baselines[i], true);
      // קו תחתון, כמו בקובץ: מתחת לכל שורה, ברוחב הטקסט שלה
      if (ul && lw > 0) c.fillRect(cx - lw / 2, baselines[i] + ul.off * size, lw, Math.max(1, ul.th * size));
    });
    // המקום של הטקסט החדש; נוסף לתיבות, כדי שיזוז יחד עם מה שנפתח או נסגר מעליו אחר כך
    if (w > 0) {
      const iy = baselines[0] - L.ink[0].asc;
      s.ink = { x: cx - w / 2, y: iy, w, h: baselines[n - 1] + L.ink[n - 1].desc - iy };
      allBoxes.push(s.ink);
    }
    return baselines[n - 1] + L.ink[n - 1].desc;
  }
  return canvas;
}

/**
 * עיצוב של מילים בתוך טקסט: [b]מודגש[/b], [i]נטוי[/i], [u]קו תחתון[/u]. מחזיר את הטקסט בלי הסימון,
 * ולכל תו את העיצוב שלו (styles) – null כשאין בטקסט שום עיצוב
 */
export function parseMarkup(raw) {
  if (!/\[\/?[biu]\]/.test(raw)) return { plain: raw, styles: null };
  const on = { b: false, i: false, u: false };
  let plain = '', styles = [], any = false;
  for (const part of raw.split(/(\[\/?[biu]\])/)) {
    const m = /^\[(\/?)([biu])\]$/.exec(part);
    if (m) { on[m[2]] = !m[1]; continue; }
    for (const ch of part) { plain += ch; styles.push({ ...on }); }
  }
  // רווחים כפולים מצטמצמים לרווח אחד, כמו שהטקסט מחולק לשורות
  const keep = [...plain].map((ch, i, a) => !(/[ \t]/.test(ch) && i > 0 && /[ \t]/.test(a[i - 1])));
  plain = [...plain].filter((_, i) => keep[i]).join('');
  styles = styles.filter((_, i) => keep[i]);
  any = styles.some(s => s.b || s.i || s.u);
  return { plain, styles: any ? styles : null };
}

/** הקטעים של שורה מתוך הטקסט המלא: [{ s, b, i, u }], או null כשהשורה לא נמצאה בטקסט (אז נכתבת בלי עיצוב) */
function styledRuns(rich, ul) {
  if (!rich.styles) return null;
  const plain = rich.plain;
  const fn = str => {
    const at = plain.indexOf(str);
    if (!str || at < 0) return null;
    const from = [...plain.slice(0, at)].length, out = [];
    [...str].forEach((ch, k) => {
      const st = rich.styles[from + k] || {};
      const last = out[out.length - 1];
      if (last && last.b === !!st.b && last.i === !!st.i && last.u === !!st.u) last.s += ch;
      else out.push({ s: ch, b: !!st.b, i: !!st.i, u: !!st.u });
    });
    // רווח בקצה של קטע עם קו תחתון לא מקוו; רווח שבין מילים מקווקו
    return out.flatMap(r => {
      if (!r.u) return [r];
      const lead = r.s.length - r.s.trimStart().length, tail = r.s.length - r.s.trimEnd().length;
      if (lead + tail >= r.s.length) return [{ ...r, u: false }];
      return [lead && { ...r, s: r.s.slice(0, lead), u: false }, { ...r, s: r.s.slice(lead, r.s.length - tail) },
        tail && { ...r, s: r.s.slice(r.s.length - tail), u: false }].filter(Boolean);
    });
  };
  fn.ul = ul;
  return fn;
}

/**
 * כותב טקסט ממורכז ב-cx בגופן f מהקובץ, או לפי שם הגופן אם הוא לא מוטמע. draw=false – רק מודד.
 * look – { bold, italic }. בגופן מודגש או נטוי אי אפשר לבטל את ההדגשה או הנטייה, ולכן אז כותבים בגופן לפי השם
 */
function textWriter(ctx, f, look, cx, styled) {
  const make = lk => {
    const removed = f && ((f.bold && !lk.bold) || (f.italic && !lk.italic));
    if (f && f.family && !removed) return (str, sz, y, draw, x = cx) => embeddedText(ctx, str, f, lk, sz, x, y, draw);
    const css = !f ? FALLBACK : removed ? f.plainCss : f.css;
    return (str, sz, y, draw, x = cx) => {
      ctx.font = cssFont(lk, sz, css);
      if (draw) ctx.fillText(str, x, y);
      const m = ctx.measureText(str);
      return { w: m.width, asc: m.actualBoundingBoxAscent ?? sz * 0.75, desc: m.actualBoundingBoxDescent ?? sz * 0.25 };
    };
  };
  const plainRun = make(look), looks = new Map();
  const runFor = r => {
    const lk = { bold: look.bold || r.b, italic: look.italic || r.i }, key = (lk.bold ? 'b' : '') + (lk.italic ? 'i' : '');
    if (!looks.has(key)) looks.set(key, make(lk));
    return looks.get(key);
  };
  // מילים בהדגשה, בנטייה או בקו תחתון: כל קטע נכתב בנפרד, והקטעים מסודרים זה ליד זה (עברית – מימין לשמאל)
  const run = (str, sz, y, draw) => {
    const parts = styled && styled(str);
    if (!parts) return plainRun(str, sz, y, draw);
    const rtl = HEB.test(str), ms = parts.map(r => runFor(r)(r.s, sz, y, false));
    const total = ms.reduce((t, m) => t + m.w, 0);
    if (draw) {
      let x = rtl ? cx + total / 2 : cx - total / 2;
      parts.forEach((r, i) => {
        const w = ms[i].w, mid = rtl ? x - w / 2 : x + w / 2;
        runFor(r)(r.s, sz, y, true, mid);
        if (r.u && r.s.trim()) {
          const u = styled.ul || { off: 0.14, th: 0.06 };
          ctx.fillRect(mid - w / 2, y + u.off * sz, w, Math.max(1, u.th * sz));
        }
        x += rtl ? -w : w;
      });
    }
    return { w: total, asc: Math.max(...ms.map(m => m.asc)), desc: Math.max(...ms.map(m => m.desc)) };
  };
  const write = (str, sz, y, draw) => run(str, sz, y, draw).w;
  // גובה הדיו של הטקסט מעל קו הבסיס ומתחתיו: { w, asc, desc }
  write.ink = (str, sz) => run(str, sz, 0, false);
  return write;
}

const rgb = h => (h.length === 4 ? [1, 2, 3].map(i => h[i] + h[i]) : [1, 3, 5].map(i => h.slice(i, i + 2))).map(v => parseInt(v, 16));

/**
 * המקום הפנוי מעל האזור ומתחתיו בתמונה המקורית – עד הדיו הקרוב (שורה אחרת, קו בטבלה): { top, bottom }.
 * עמודות של טקסט שבאותה שורה (השם שליד השעה) לא נבדקות. reach – עד כמה רחוק מחפשים
 */
function verticalRoom(src, b, x0, x1, side, bg, reach, size) {
  x0 = Math.max(0, Math.floor(x0)); x1 = Math.min(src.width, Math.ceil(x1));
  const y0 = Math.max(0, Math.floor(b.y - reach)), y1 = Math.min(src.height, Math.ceil(b.y + b.h + reach));
  const free = { top: y0, bottom: y1 };
  const cols = [];
  for (let x = x0; x < x1; x++) if (!side.some(k => x >= k.x - 1 && x <= k.x + k.w + 1)) cols.push(x - x0);
  if (cols.length < 2 || y1 - y0 < 2) return free;
  const RW = x1 - x0, data = src.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, RW, y1 - y0).data, c = rgb(bg);
  const ink = y => {
    let n = 0;
    for (const x of cols) { const i = ((y - y0) * RW + x) * 4; if (dist([data[i], data[i + 1], data[i + 2]], c) > 70 && ++n > 2) return true; }
    return false;
  };
  // דיו שצמוד לקצה האזור הוא עוד חלק מהטקסט המקורי (אות שיורדת מתחת לשורה), ולא השורה השכנה
  const edge = Math.ceil(size * 0.35);
  const scan = (from, step, end) => {
    let y = from;
    for (let n = 0; y !== end && n < edge && ink(y); n++) y += step;
    for (; y !== end; y += step) if (ink(y)) return y;
    return end;
  };
  const pad = Math.max(1, size * 0.06);
  return { top: scan(Math.floor(b.y) - 1, -1, y0 - 1) + 1 + pad, bottom: scan(Math.ceil(b.y + b.h), 1, y1) - pad };
}

/**
 * כמה מקום ריק יש ליד התיבה b בשורה שלה, לצד dir (-1 שמאלה, 1 ימינה), עד הדיו הבא או קצה התמונה – עד max
 */
function freeBeside(src, b, dir, bg, max) {
  const y0 = Math.max(0, Math.floor(b.y)), y1 = Math.min(src.height, Math.ceil(b.y + b.h));
  const start = dir < 0 ? Math.floor(b.x) - 2 : Math.ceil(b.x + b.w) + 2;
  const end = dir < 0 ? Math.max(0, start - Math.ceil(max)) : Math.min(src.width, start + Math.ceil(max));
  const x0 = Math.min(start, end), x1 = Math.max(start, end);
  if (x1 - x0 < 1 || y1 - y0 < 1) return 0;
  const data = src.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, x1 - x0, y1 - y0).data, c = rgb(bg), RW = x1 - x0;
  for (let x = start; dir < 0 ? x > end : x < end; x += dir) {
    let n = 0;
    for (let y = 0; y < y1 - y0; y++) { const i = (y * RW + (x - x0)) * 4; if (dist([data[i], data[i + 1], data[i + 2]], c) > 70 && ++n > 1) return Math.abs(x - start); }
  }
  return Math.abs(end - start);
}

/**
 * סימן פיסוק שצמוד לתיבה b מצד dir (-1 שמאלה, 1 ימינה): דיו צר וקרוב, שאחריו רווח של מילה לפחות, ושאינו טקסט אחר
 * שזוהה (others). מחזיר { w } – כמה להרחיב את התיבה לכיוון הזה כדי לכלול אותו – או null
 */
function gluedMarks(src, b, dir, bg, others) {
  const size = b.size || b.h * 0.72;
  if (!(size > 0)) return null;
  const y0 = Math.max(0, Math.floor(b.y)), y1 = Math.min(src.height, Math.ceil(b.y + b.h));
  const edge = dir < 0 ? Math.floor(b.x) - 1 : Math.ceil(b.x + b.w);
  const span = Math.ceil(size * 3.2);
  const x0 = Math.max(0, dir < 0 ? edge - span : edge), x1 = Math.min(src.width, dir < 0 ? edge + 1 : edge + span);
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  const RW = x1 - x0, data = src.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, RW, y1 - y0).data, c = rgb(bg);
  const inkCol = x => {
    if (x < x0 || x >= x1) return false;
    let n = 0;
    for (let y = 0; y < y1 - y0; y++) { const i = (y * RW + (x - x0)) * 4; if (dist([data[i], data[i + 1], data[i + 2]], c) > 70 && ++n > 1) return true; }
    return false;
  };
  const limit = dir < 0 ? x0 - 1 : x1;
  // הסימן צמוד: מתחיל בתוך רווח קטן מרווח בין מילים
  let x = edge;
  for (let k = 0; x !== limit && !inkCol(x); x += dir, k++) if (k > size * 0.45) return null;
  if (x === limit) return null;
  // סוף הסימן: אחריו רווח של מילה לפחות (או קצה העמוד)
  const word = Math.ceil(size * 0.5);
  let last = x, blank = 0;
  for (x += dir; x !== limit && blank < word; x += dir) { if (inkCol(x)) { last = x; blank = 0; } else blank++; }
  if (blank < word && x === limit && limit !== (dir < 0 ? -1 : src.width)) return null;
  const w = Math.abs(last - edge) + 1;
  if (w > size * 1.6) return null;
  // טקסט אחר שזוהה (מילה קצרה, שעה) אינו סימן פיסוק
  const lo = Math.min(edge, last), hi = Math.max(edge, last) + 1;
  const mid = b.baseline != null ? b.baseline - size * 0.35 : b.y + b.h / 2;
  if (others.some(k => k.x < hi && k.x + k.w > lo && k.y < mid && k.y + k.h > mid)) return null;
  return { w: w + 1 };
}

/** תיבות של טקסט באותה שורה של האזור, מימינו או משמאלו (לא מעליו או מתחתיו, ולא הטקסט המקורי שלו) */
function sideBoxes(tpl, s) {
  const b = s.box, out = [];
  // טקסט שנמחק כבר אינו בתמונה
  const boxes = [...tpl.slots.flatMap(o => o === s ? [s.labelBox] : o.kind === 'erase' ? [] : [o.box, o.labelBox]), ...(tpl.candidates || []).map(c => c.box)];
  for (const k of boxes) {
    if (!k || k === b) continue;
    const mid = k.y + k.h / 2, over = Math.min(k.x + k.w, b.x + b.w) - Math.max(k.x, b.x);
    if (mid > b.y && mid < b.y + b.h && over < k.w * 0.3) out.push(k);
  }
  return out;
}

/**
 * השם שליד השעה ("מנחה") הוא חלק מהתמונה, ולכן כשמשנים את גודל האזור כותבים אותו מחדש באותו גודל.
 * הצד הקרוב לשעה נשאר במקומו, כך שהשם גדל לכיוון הרחוק ממנה ולא עולה עליה.
 */
function redrawLabel(ctx, tpl, s, fonts, timeStyle) {
  const lb = s.labelBox;
  if (!lb || !['rule', 'zman', 'kiddush'].includes(s.kind)) return;
  const at = (s.origin && s.origin.labelBox) || lb;
  const cand = (tpl.candidates || []).find(c => c.box.x === at.x && c.box.y === at.y);
  const text = cand ? cand.old : s.label;
  if (!text) return;
  // טקסט רחוק מהשעה או גדול ממנה בהרבה הוא כותרת ולא השם שלה – נשאר כמו שהוא בקובץ
  const tSize = s.box.size || s.box.h * 0.72, lSize = lb.size || lb.h * 0.72;
  const gap = Math.max(lb.x - (s.box.x + s.box.w), s.box.x - (lb.x + lb.w));
  if (gap > tSize * 2 || lSize > tSize * 1.25) return;
  // תבנית שנשמרה בלי הגופן של השם: עדיף להשאיר אותו מהתמונה מאשר לכתוב אותו בגופן אחר
  if (lb.font && !fonts[lb.font]) return;
  const st = s.labelStyle || timeStyle;
  const size = lSize * (s.sizePct / 100);
  const baseline = lb.baseline ?? (lb.y + lb.h * 0.78);
  const f = fonts[lb.font] || fonts[tpl.mainFont];
  const look = slotLook({ box: lb }, f, st);
  const w = textWriter(ctx, f, look, 0)(text, size, baseline, false);
  const onRight = lb.x + lb.w / 2 > s.box.x + s.box.w / 2;
  const cx = onRight ? lb.x + w / 2 : lb.x + lb.w - w / 2;
  const left = Math.min(lb.x, cx - w / 2) - 2, right = Math.max(lb.x + lb.w, cx + w / 2) + 2;
  const top = Math.min(lb.y, baseline - size) - 1, bottom = Math.max(lb.y + lb.h, baseline + size * 0.3) + 1;
  ctx.fillStyle = st.bg;
  ctx.fillRect(left, top, right - left, bottom - top);
  ctx.fillStyle = st.fg;
  textWriter(ctx, f, look, cx)(text, size, baseline, true);
  return { x: cx - w / 2, y: top + 1, w, h: bottom - top - 2 };
}
