/**
 * חלונית לעריכת טקסט בלוח: משותפת לעריכת הלוח של האתר (js/app.js) ולעורך התבנית מקובץ (js/template-ui.js).
 * מציגה שדה טקסט, ואם ניתן – בררה "רק השבוע הזה" מול "לתמיד", וכפתור מחיקה כשכבר יש עריכה קודמת.
 */

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

let styled = false;
const CSS = `
.te{border:0;border-radius:18px;padding:0;width:min(380px,calc(100vw - 32px));max-width:none;background:#fffdf9;color:#202a3f;box-shadow:0 18px 40px rgba(24,32,54,.22);font-family:"Assistant",Arial,sans-serif;direction:rtl}
.te::backdrop{background:rgba(10,16,32,.5)}
.te[open]{animation:te-in .16s ease-out}
@keyframes te-in{from{opacity:0;transform:translateY(8px) scale(.98)}}
.te-body{padding:20px 20px 4px}
.te-body h3{margin:0 0 12px;font-size:1.05rem}
.te-field{display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:10px 12px;border:1px solid #e2dcc9;border-radius:10px;background:#fff;color:inherit;font:inherit;font-size:1.05rem;resize:vertical}
.te-scope{display:flex;flex-direction:column;gap:6px;margin-top:14px;font-size:.95rem}
.te-scope label{display:flex;align-items:center;gap:6px}
.te-actions{display:flex;flex-wrap:wrap;gap:8px;padding:16px 20px 20px}
.te-actions button{min-width:80px;padding:10px 16px;border-radius:12px;font:inherit;font-weight:700;font-size:1rem;cursor:pointer}
.te-ok{border:1px solid #1e3a63;background:#1e3a63;color:#fff}
.te-ok:hover{background:#35588f;border-color:#35588f}
.te-del{border:1px solid #a33a3a;background:none;color:#a33a3a;margin-inline-start:auto}
.te-del:hover{background:#a33a3a;color:#fff}
.te-del+.te-erase{margin-inline-start:0}
.te-cancel{border:1px solid #e2dcc9;background:none;color:#3c4863}
.te-cancel:hover{background:#efe8d6}
.te button:focus-visible{outline:3px solid #ab7f2e;outline-offset:2px}
:root[data-theme="dark"] .te{background:#161d30;color:#e9ecf5;box-shadow:0 18px 40px rgba(0,0,0,.5)}
:root[data-theme="dark"] .te-field{background:#0f1526;border-color:#2a3252}
:root[data-theme="dark"] .te-ok{background:#8fb0ec;border-color:#8fb0ec;color:#0c1120}
:root[data-theme="dark"] .te-ok:hover{background:#b6cdf5;border-color:#b6cdf5}
:root[data-theme="dark"] .te-del{border-color:#f08c80;color:#f08c80}
:root[data-theme="dark"] .te-del:hover{background:#f08c80;color:#0c1120}
:root[data-theme="dark"] .te-cancel{border-color:#2a3252;color:#c3cadf}
:root[data-theme="dark"] .te button:focus-visible{outline-color:#dfb564}
.te-fmt{display:flex;gap:6px;align-items:center;margin-bottom:6px}
.te-fmt .fmt{min-width:34px;padding:4px 8px}
.te-hint{font-size:.8rem;opacity:.7}
@media print{.te{display:none!important}}
`;

/** כפתורי עיצוב לשדה טקסט: הדגשה, נטייה וקו תחתון למילים המסומנות. הסימון בטקסט: [b]…[/b] [i]…[/i] [u]…[/u] */
export const FORMAT_BTNS = '<button type="button" class="fmt" data-fmt="b" title="הדגשה למילים המסומנות"><b>B</b></button>' +
  '<button type="button" class="fmt" data-fmt="i" title="נטייה למילים המסומנות"><i>I</i></button>' +
  '<button type="button" class="fmt" data-fmt="u" title="קו תחתון למילים המסומנות"><u>U</u></button>';

/* ---------- שדה טקסט מעוצב ----------
 * העיצוב נשמר בטקסט כסימון [b]…[/b] [i]…[/i] [u]…[/u] (parseMarkup ב-js/template-render.js), אבל בשדה
 * המשתמש רואה מילים מודגשות, נטויות או עם קו תחתון ממש, ולא את הסימון באותיות לועזיות.
 * השדה הוא div עם contenteditable; הערך שלו (כסימון) – fieldValue(el). */

const RICH_CSS = `
.rich-field{display:block;box-sizing:border-box;width:100%;min-height:2.4em;padding:8px 10px;border:1px solid var(--line,#e2dcc9);border-radius:8px;background:var(--panel,#fff);color:inherit;font:inherit;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;outline:none;cursor:text}
.rich-field:focus{border-color:var(--blue,#1e3a63);box-shadow:0 0 0 2px color-mix(in srgb,var(--blue,#1e3a63) 25%,transparent)}
.rich-field:empty::before{content:attr(data-placeholder);opacity:.5;pointer-events:none}
.rich-field.rich-multi{min-height:4.6em}
.rich-field.rich-line{white-space:nowrap;overflow-x:auto}
:root[data-theme="dark"] .rich-field{background:#0f1526;border-color:#2a3252}
`;
function richStyle() {
  if (document.getElementById('rich-field-css')) return;
  const st = document.createElement('style');
  st.id = 'rich-field-css';
  st.textContent = RICH_CSS;
  document.head.appendChild(st);
}

const escText = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** סימון → HTML להצגה (גם בשדה וגם במילים שבעורך השורות) */
export function markupToHtml(markup) {
  const on = { b: false, i: false, u: false };
  let html = '';
  for (const part of String(markup ?? '').split(/(\[\/?[biu]\]|\n)/)) {
    const m = /^\[(\/?)([biu])\]$/.exec(part);
    if (m) {
      const want = !m[1];
      if (on[m[2]] !== want) { on[m[2]] = want; html += want ? '<' + m[2] + '>' : '</' + m[2] + '>'; }
    } else if (part === '\n') html += '<br>';
    else html += escText(part);
  }
  // תג שלא נסגר – נסגר בסוף, כדי שה-HTML יהיה תקין
  for (const t of ['u', 'i', 'b']) if (on[t]) html += '</' + t + '>';
  return html;
}

/** HTML שבשדה → סימון. עיצוב מזוהה לפי התגים וגם לפי style (דפדפנים שונים מייצרים צורות שונות) */
export function htmlToMarkup(root) {
  const chars = [];   // [{ch, b, i, u}]
  const walk = (node, st) => {
    if (node.nodeType === 3) { for (const ch of node.nodeValue) chars.push({ ch: ch === '\u00a0' ? ' ' : ch, ...st }); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (tag === 'BR') { chars.push({ ch: '\n', b: false, i: false, u: false }); return; }
    const css = node.style || {};
    const weight = css.fontWeight;
    const next = {
      b: weight ? (weight === 'bold' || weight === 'bolder' || +weight >= 600) : st.b || tag === 'B' || tag === 'STRONG',
      i: css.fontStyle ? css.fontStyle === 'italic' || css.fontStyle === 'oblique' : st.i || tag === 'I' || tag === 'EM',
      u: st.u || tag === 'U' || /underline/.test(css.textDecoration || css.textDecorationLine || ''),
    };
    const block = (tag === 'DIV' || tag === 'P') && node !== root;
    if (block && chars.length && chars[chars.length - 1].ch !== '\n') chars.push({ ch: '\n', b: false, i: false, u: false });
    node.childNodes.forEach(c => walk(c, next));
  };
  walk(root, { b: false, i: false, u: false });
  while (chars.length && chars[chars.length - 1].ch === '\n') chars.pop();
  let out = '';
  const cur = { b: false, i: false, u: false };
  for (const c of chars) {
    const want = c.ch === '\n' ? { b: false, i: false, u: false } : c;
    for (const t of ['u', 'i', 'b']) if (cur[t] && !want[t]) { out += '[/' + t + ']'; cur[t] = false; }
    for (const t of ['b', 'i', 'u']) if (!cur[t] && want[t]) { out += '[' + t + ']'; cur[t] = true; }
    out += c.ch;
  }
  for (const t of ['u', 'i', 'b']) if (cur[t]) out += '[/' + t + ']';
  return out;
}

/** HTML של שדה מעוצב, לשילוב בתבנית מחרוזת. attrs – מאפיינים נוספים (למשל 'data-k="text"') */
export function richFieldHtml(markup, attrs = '', opts = {}) {
  richStyle();
  return '<div class="rich-field' + (opts.multiline ? ' rich-multi' : ' rich-line') + '" contenteditable="true" role="textbox"' +
    (opts.multiline ? ' aria-multiline="true"' : '') + ' dir="auto" spellcheck="true"' +
    (opts.placeholder ? ' data-placeholder="' + escText(opts.placeholder).replace(/"/g, '&quot;') + '"' : '') +
    ' ' + attrs + '>' + markupToHtml(markup) + '</div>';
}

/** הערך של שדה: סימון לשדה מעוצב, value לשדה רגיל */
export const fieldValue = el => el && el.isContentEditable ? htmlToMarkup(el) : el ? el.value : '';

/* הדבקה כטקסט פשוט (בלי גופנים וצבעים מאתרים אחרים), ובשדה של שורה אחת – בלי ירידות שורה.
 * Enter בשדה של שורה אחת לא מוסיף שורה (המאזין של הדף מחליט מה לעשות בו). Ctrl+B/I/U עובדים כרגיל */
document.addEventListener('paste', e => {
  const el = e.target.closest && e.target.closest('.rich-field');
  if (!el) return;
  e.preventDefault();
  let text = (e.clipboardData || window.clipboardData).getData('text/plain');
  if (el.classList.contains('rich-line')) text = text.replace(/\s*\n\s*/g, ' ');
  document.execCommand('insertText', false, text);
});
// לחיצה על כפתור עיצוב לא מוציאה את הסמן מהשדה, אחרת הבחירה של המילים הולכת לאיבוד לפני שהעיצוב חל עליה
document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('.fmt[data-fmt]')) e.preventDefault(); }, true);
document.addEventListener('keydown', e => {
  const el = e.target.closest && e.target.closest('.rich-field');
  if (!el) return;
  if (e.key === 'Enter' && el.classList.contains('rich-line')) e.preventDefault();
  else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertLineBreak'); }
}, true);

/** כל מילה עם סימון מאוזן משלה (נפתח ונסגר בתוכה), כדי שאפשר יהיה להציג ולערוך כל מילה או שורה לבד */
export function balanceWords(words) {
  const on = { b: false, i: false, u: false };
  return words.map(w => {
    let out = ['b', 'i', 'u'].filter(t => on[t]).map(t => '[' + t + ']').join('');
    for (const part of w.split(/(\[\/?[biu]\])/)) {
      const m = /^\[(\/?)([biu])\]$/.exec(part);
      if (m) { on[m[2]] = !m[1]; out += part; } else out += part;
    }
    out += ['u', 'i', 'b'].filter(t => on[t]).map(t => '[/' + t + ']').join('');
    return out.replace(/\[([biu])\]\[\/\1\]/g, '');
  });
}

/** מוסיף או מסיר עיצוב מהטקסט המסומן בשדה. false כשלא סומן כלום */
export function toggleTag(field, tag) {
  if (field.isContentEditable) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !field.contains(sel.anchorNode)) return false;
    document.execCommand('styleWithCSS', false, false);
    document.execCommand({ b: 'bold', i: 'italic', u: 'underline' }[tag]);
    return true;
  }
  const a = field.selectionStart, b = field.selectionEnd, v = field.value;
  if (a == null || a === b) return false;
  const open = '[' + tag + ']', close = '[/' + tag + ']';
  let sel = v.slice(a, b), from = a, to = b;
  if (sel.startsWith(open) && sel.endsWith(close)) sel = sel.slice(open.length, sel.length - close.length);
  else if (v.slice(0, a).endsWith(open) && v.slice(b).startsWith(close)) { from -= open.length; to += close.length; }
  else sel = open + sel.split(open).join('').split(close).join('') + close;
  field.value = v.slice(0, from) + sel + v.slice(to);
  field.setSelectionRange(from, from + sel.length);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/**
 * פתיחת חלונית עריכת טקסט. opts:
 *   format – כפתורי הדגשה, נטייה וקו תחתון למילים מסומנות
 *   text – הטקסט הנוכחי להצגה בשדה
 *   multiline – textarea במקום input
 *   weekLabel – תווית השבוע המוצג (למשל "שבת פרשת בראשית"); בלי זה אין בררת שבוע, וחוסכים תמיד "לתמיד"
 *   weekFirst – true כדי שהבררה "רק השבוע הזה" תסומן כברירת מחדל (אחרת "לתמיד")
 *   hasOverride – יש כבר עריכה קודמת לטקסט הזה, אז מוצג כפתור מחיקה
 *   onSave(text, scope) – scope הוא 'week' או 'always'
 *   onDelete() – מוחקת את העריכה הקיימת (חוזר לערך הרגיל)
 *   onErase() – כשיש: כפתור "מחיקה מהלוח", שמוחק את הטקסט מהלוח עצמו
 */
export function openTextEdit(opts) {
  if (!styled) {
    styled = true;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const dlg = document.createElement('dialog');
  dlg.className = 'te';
  let field;
  if (opts.format) {
    const holder = document.createElement('div');
    holder.innerHTML = richFieldHtml(opts.text || '', '', { multiline: !!opts.multiline });
    field = holder.firstChild;
    field.classList.add('te-field');
  } else {
    field = document.createElement(opts.multiline ? 'textarea' : 'input');
    field.className = 'te-field';
    field.value = opts.text || '';
    field.dir = 'auto';
    if (opts.multiline) field.rows = 3;
  }
  if (!opts.multiline) field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });

  dlg.innerHTML = '<div class="te-body"><h3>עריכת טקסט</h3></div><div class="te-actions">' +
    '<button type="button" class="te-ok">שמירה</button>' +
    (opts.hasOverride ? '<button type="button" class="te-del">מחיקה</button>' : '') +
    (opts.onErase ? '<button type="button" class="te-del te-erase" title="הטקסט יימחק מהלוח, והשורות סביבו יתרווחו מחדש">מחיקה מהלוח</button>' : '') +
    '<button type="button" class="te-cancel">ביטול</button></div>';
  const body = dlg.querySelector('.te-body');
  if (opts.format) {
    const bar = document.createElement('div');
    bar.className = 'te-fmt';
    bar.innerHTML = FORMAT_BTNS + '<span class="te-hint">סמנו מילים ולחצו</span>';
    bar.addEventListener('click', e => { const t = e.target.closest('[data-fmt]'); if (t) { toggleTag(field, t.dataset.fmt); field.focus(); } });
    body.appendChild(bar);
  }
  body.appendChild(field);
  if (opts.weekLabel) {
    body.insertAdjacentHTML('beforeend', '<div class="te-scope">' +
      '<label><input type="radio" name="teScope" value="week"' + (opts.weekFirst !== false ? ' checked' : '') + '> רק השבוע הזה (' + esc(opts.weekLabel) + ')</label>' +
      '<label><input type="radio" name="teScope" value="always"' + (opts.weekFirst === false ? ' checked' : '') + '> לתמיד</label></div>');
  }
  document.body.appendChild(dlg);

  const close = () => dlg.close();
  function save() {
    const scope = dlg.querySelector('input[name="teScope"]:checked');
    opts.onSave(fieldValue(field), scope ? scope.value : 'always');
    close();
  }
  dlg.querySelector('.te-ok').onclick = save;
  dlg.querySelector('.te-cancel').onclick = close;
  const del = dlg.querySelector('.te-del:not(.te-erase)');
  if (del) del.onclick = () => { opts.onDelete(); close(); };
  const erase = dlg.querySelector('.te-erase');
  if (erase) erase.onclick = () => { opts.onErase(); close(); };
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  field.focus();
  if (field.isContentEditable) document.execCommand('selectAll');
  else field.select();
}
