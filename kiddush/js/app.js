/* אפליקציית לוח קידושים: מצב, מסכים ופעולות. הנתונים ב-Convex (convex/kiddush.ts), לפי הקהילה הפעילה. */
(function(){
"use strict";
const { H, esc, pad, pkey, today0, gShort, gFull, heMonth, heDay, heYear, heFull, fmtTime,
  getSlots, slotFor, slotTitle, monthRange } = window.KiddushCalendar || {};
const $ = s => document.querySelector(s);
/** כמה סיבות לקידוש מגיעות בשורות נפרדות. בטקסט רציף מפרידים ביניהן בנקודה */
const occInline = t => esc(String(t).replace(/\n/g, ' · '));
const Auth = window.SiteAuth;
const ROLE_LABEL = {gabbai:'גבאי', rabbi:'רב', member:'חבר קהילה'};
const ACCOUNT_URL = '../account/';

const ICON = {
  cal:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  cup:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h10l-1 7a4 4 0 0 1-8 0L7 3zM12 14v5M8 21h8"/></svg>',
  doc:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
  gear:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>',
  bell:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  right:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>',
  left:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m15 6-6 6 6 6"/></svg>',
  swap:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg>'
};

function shiftMonth(dir){
  const a = S.anchor;
  if (S.mode === 'greg') S.anchor = new Date(a.getFullYear(), a.getMonth()+dir, 1);
  else { const {first} = monthRange(a,'heb'); S.anchor = dir > 0 ? new H.HDate(first.abs()+first.daysInMonth()).greg() : new H.HDate(first.abs()-1).greg(); }
  renderMain();
}
function monthTitles(){
  const {start, end} = monthRange(S.anchor, S.mode);
  const hs = new H.HDate(start), he = new H.HDate(end);
  if (S.mode === 'greg'){
    const t = start.toLocaleDateString('he-IL',{month:'long',year:'numeric'});
    const alt = heMonth(hs) === heMonth(he) ? heMonth(hs)+' '+heYear(hs.getFullYear()) : heMonth(hs)+' – '+heMonth(he)+' '+heYear(he.getFullYear());
    return {t, alt};
  }
  const t = heMonth(hs)+' '+heYear(hs.getFullYear());
  const m1 = start.toLocaleDateString('he-IL',{month:'long'}), m2 = end.toLocaleDateString('he-IL',{month:'long'});
  return {t, alt: (m1 === m2 ? m1 : m1+' – '+m2)+' '+end.getFullYear()};
}

/* ---------- State ---------- */
const S = {
  ready:false, fatal:null, signedIn:false, synagogues:[], sid:null, board:null, boardError:null, memberChoices:[],
  view:'cal', mode:'heb', anchor:today0()
};
const syn = () => S.board.synagogue;
const myRole = () => S.board?.role || null;
const isManager = () => myRole() === 'gabbai' || myRole() === 'rabbi';
const curTerms = () => S.board?.terms[0] || null;
const bookingOf = k => S.board?.bookings.find(b => b.dateKey === k) || null;
const slotLabel = k => { const sl = slotFor(k, !!syn().il); return `${slotTitle(sl)} (${gShort(sl.date)})`; };

/* ---------- Boot & data ---------- */
async function boot(){
  if (!H || !window.KiddushCalendar){ S.fatal = 'לא ניתן לטעון את לוח השנה העברי. רעננו את העמוד.'; return renderAll(); }
  try { const m = localStorage.getItem('kd_mode'); if (m) S.mode = m; } catch(e){}
  renderAll();
  try { await Auth.completeSignInFromRedirect(); } catch(e){ console.warn(e); toast('ההתחברות נכשלה. נסו שוב.'); }
  Auth.onChange(() => { S.signedIn = Auth.isAuthenticated(); loadSynagogues(); });
  S.signedIn = Auth.isAuthenticated();
  await loadSynagogues();
}

async function loadSynagogues(){
  if (!S.signedIn){ S.ready = true; S.synagogues = []; attach(null); return renderAll(); }
  // הקהילות מהכניסה הקודמת מוצגות מיד, והרשימה מהשרת מחליפה אותן כשהיא מגיעה
  const saved = Auth.cached('synagogues:mine', {});
  if (saved) useSynagogues(saved);
  try {
    const [me, synagogues] = await Promise.all([Auth.query('users:me', {}), Auth.query('synagogues:mine', {})]);
    if (me === null) S.signedIn = false;
    S.synagogues = synagogues;
  } catch(e){ console.warn(e); if (saved) return; S.synagogues = []; }
  if (!S.signedIn){ S.ready = true; attach(null); return renderAll(); }
  useSynagogues(S.synagogues);
}

function useSynagogues(synagogues){
  S.synagogues = synagogues;
  S.ready = true;
  let sid = Auth.activeSynagogueId();
  if (!S.synagogues.some(s => s._id === sid)){ sid = S.synagogues[0]?._id || null; Auth.setActiveSynagogueId(sid); }
  attach(sid);
  renderAll();
}

let unsubscribe = null, termsInitRequested = false, choicesP = null;
/** חברי הקהילה לבחירת שותפים: נטענים רק כשפותחים טופס רישום */
function ensureChoices(){
  if (!choicesP) choicesP = Auth.query('kiddush:memberChoices', { synagogueId: S.sid })
    .then(r => { S.memberChoices = r; })
    .catch(e => { console.warn(e); choicesP = null; S.memberChoices = []; });
  return choicesP;
}
function attach(sid){
  if (sid === S.sid && unsubscribe) return;
  choicesP = null; S.memberChoices = [];
  if (unsubscribe){ unsubscribe(); unsubscribe = null; }
  S.sid = sid; S.board = null; S.boardError = null; termsInitRequested = false;
  if (!sid) return;
  unsubscribe = Auth.watch('kiddush:board', { synagogueId: sid }, board => {
    S.board = board;
    if (!board.terms.length && isManager() && !termsInitRequested){
      termsInitRequested = true;
      call('kiddush:initTerms', {});
    }
    renderAll();
  }, e => { console.warn(e); S.boardError = errMsg(e); renderAll(); });
}

function errMsg(e){ return (e && typeof e.data === 'string') ? e.data : 'הפעולה לא נשמרה. נסו שוב.'; }
async function call(name, args){
  return await Auth.client().mutation(name, { synagogueId: S.sid, ...args });
}
/* פעולה שעוד רצה לא מתחילה שוב: לחיצה כפולה על "שמירה" לא רושמת את אותו דבר פעמיים */
function guard(fn){
  let running = false;
  return async (...a) => {
    if (running) return;
    running = true;
    try { await fn(...a); }
    catch(e){ console.warn(e); toast(errMsg(e)); }
    finally { running = false; }
  };
}

/* ---------- Render ---------- */
function renderAll(){ renderMain(); renderTabs(); }
function renderTabs(){
  const t = $('#tabs');
  if (!S.board){ t.hidden = true; return; }
  t.hidden = false;
  const pend = isManager() ? S.board.bookings.filter(b => b.status === 'pending').length : 0;
  const rej = (S.board.rejections || []).length + S.board.bookings.filter(b => b.partner === 'pending').length;
  const tabs = [['cal','לוח',ICON.cal],['mine','הקידושים שלי',ICON.cup],['terms','הנחיות',ICON.doc]];
  if (isManager()) tabs.push(['manage','ניהול',ICON.gear]);
  t.innerHTML = '<div class="in">'+tabs.map(([k,l,i]) =>
    `<button data-act="view" data-v="${k}" ${S.view===k?'aria-current="page"':''}>${i}<span>${l}</span>${k==='manage'&&pend?`<span class="dot">${pend}</span>`:''}${k==='mine'&&rej?`<span class="dot">${rej}</span>`:''}</button>`).join('')+'</div>';
}
function hero(text, button){
  return `<div class="hero"><h1>לוח קידושים</h1><p class="muted">${text}</p></div>${button || ''}`;
}
function renderMain(){
  const app = $('#app');
  if (S.fatal){ app.innerHTML = hero(esc(S.fatal)); return; }
  if (!S.ready){ app.innerHTML = '<div class="empty">טוען…</div>'; return; }
  if (!S.signedIn){ app.innerHTML = hero('כדי לראות את הלוח ולהירשם לקידוש יש להתחבר עם חשבון Google.', '<button class="btn btn-google" data-act="signIn">כניסה עם Google</button>'); return; }
  if (!S.sid){ app.innerHTML = hero('עדיין לא הצטרפת לקהילה. אפשר להצטרף דרך הזמנה מהגבאי או לפתוח קהילה חדשה.', `<a class="btn" href="${ACCOUNT_URL}">לחשבון שלי</a>`); return; }
  if (S.boardError){ app.innerHTML = hero(esc(S.boardError), `<a class="btn" href="${ACCOUNT_URL}">לחשבון שלי</a>`); return; }
  if (!S.board){ app.innerHTML = '<div class="empty">טוען…</div>'; return; }
  let body = '';
  if (S.view === 'cal') body = calHTML();
  else if (S.view === 'mine') body = mineHTML();
  else if (S.view === 'terms') body = termsHTML();
  else if (S.view === 'manage' && isManager()) body = manageHTML();
  else { S.view = 'cal'; body = calHTML(); }
  app.innerHTML = headerHTML() + body;
}
function headerHTML(){
  const s = syn(), unread = S.board.notifications.filter(n => !n.read).length;
  if (window.SiteMenu) SiteMenu.setCommunity({ _id: S.sid, name: s.name, il: s.il });
  return `<header class="top">
    <div class="shul"><h1>לוח קידושים</h1><small>${esc(s.city||'')}${s.city?', ':''}${s.il?'ארץ ישראל':'חוץ לארץ'} | ${ROLE_LABEL[myRole()]}</small></div>
    ${S.synagogues.length > 1?`<button class="iconbtn" data-act="switchSyn" aria-label="החלפת קהילה">${ICON.swap}</button>`:''}
    <a class="iconbtn" href="../community-calendar/" aria-label="יומן הקהילה והאירועים" title="יומן הקהילה והאירועים" style="color:inherit">${ICON.cal}</a>
    <button class="iconbtn" data-act="notes" aria-label="התראות">${ICON.bell}${unread?`<span class="dot">${unread}</span>`:''}</button>
  </header>`;
}

/* Calendar */
function statusHTML(b, past){
  if (!b) return past ? '<span class="chip block">עבר</span>' : '<span class="chip free">פנוי</span>';
  if (b.status === 'blocked') return `<span class="chip block">${esc(b.blockLabel||'לא זמין')}</span>`;
  const mineTag = b.mine ? '<span class="mine-tag">הרישום שלי</span>' : '';
  if (past) return `<span class="chip done">נעשה</span><span class="by">${esc(b.sponsorLine)}</span>${mineTag}`;
  const chip = b.status === 'approved' ? `<span class="chip appr">קידוש${b.sponsorLine ? ' ' + esc(syn().kiddushBy) : ''}</span>` : '<span class="chip pend">ממתין לאישור</span>';
  return `${chip}<span class="by">${esc(b.sponsorLine)}</span>${mineTag}`;
}
function calHTML(){
  const s = syn(), {start, end} = monthRange(S.anchor, S.mode), {t, alt} = monthTitles();
  const slots = getSlots(start, end, !!s.il), t0 = today0();
  const up = myBookings().filter(b => pkey(b.dateKey) >= t0 && (pkey(b.dateKey)-t0)/864e5 <= 10)[0];
  let remind = '';
  if (up){
    const sl = slotFor(up.dateKey, !!s.il), days = Math.round((pkey(up.dateKey)-t0)/864e5);
    remind = `<section class="card remind"><h3>הקידוש שלך ב${esc(slotTitle(sl))}</h3>
      <p>${days===0?'היום':days===1?'מחר':'בעוד '+days+' ימים'}. ${up.status==='pending'?'הבקשה עדיין ממתינה לאישור.':'כדאי לעבור שוב על ההנחיות.'}</p>
      <div class="row"><button class="btn" data-act="viewTerms">להנחיות</button><button class="btn" data-act="ics" data-k="${up.dateKey}">הוספה ליומן</button></div></section>`;
  }
  const rows = slots.map(sl => {
    const b = bookingOf(sl.key), past = sl.date < t0, isToday = +sl.date === +t0;
    const big = S.mode === 'heb' ? heDay(sl.hd) : sl.date.getDate();
    const small = S.mode === 'heb' ? gShort(sl.date) : heDay(sl.hd)+' '+heMonth(sl.hd);
    return `<button class="slot${past?' past':''}${isToday?' today':''}" data-act="slot" data-k="${sl.key}">
      <div class="date"><div class="big">${big}</div><div class="small">${esc(small)}</div></div>
      <div><div class="kind">${esc(sl.kind)}</div><h3>${esc(sl.name)}</h3>${sl.subs.length?`<div class="sub">${esc(sl.subs.join(', '))}</div>`:''}</div>
      <div class="stcol">${statusHTML(b,past)}</div></button>`;
  }).join('');
  return `${remind}
  <div class="monthbar">
    <button class="nav" data-act="prev" aria-label="החודש הקודם">${ICON.right}</button>
    <div class="title"><h2>${esc(t)}</h2><div class="alt">${esc(alt)}</div></div>
    <button class="nav" data-act="next" aria-label="החודש הבא">${ICON.left}</button>
  </div>
  <div class="modebar"><div class="seg" role="group" aria-label="סוג חודש">
    <button data-act="mode" data-m="heb" aria-pressed="${S.mode==='heb'}">חודש עברי</button>
    <button data-act="mode" data-m="greg" aria-pressed="${S.mode==='greg'}">חודש לועזי</button></div>
    <button class="link" data-act="today">היום</button></div>
  <div class="slots">${rows || '<div class="empty">אין שבתות או חגים בטווח הזה.</div>'}</div>`;
}

/* My bookings */
function myBookings(){
  return S.board.bookings.filter(b => b.mine).sort((a,b) => a.dateKey < b.dateKey ? -1 : 1);
}
function mineHTML(){
  const s = syn(), t0 = today0(), all = myBookings(), ct = curTerms();
  const up = all.filter(b => pkey(b.dateKey) >= t0), past = all.filter(b => pkey(b.dateKey) < t0).reverse();
  const item = b => {
    const k = b.dateKey, sl = slotFor(k, !!s.il), outdated = ct && b.termsVersion < ct.version && pkey(k) >= t0;
    return `<div class="card">
      <div class="row" style="justify-content:space-between"><div><div class="meta">${esc(heFull(sl.hd))} | ${esc(gFull(sl.date))}</div><h3>${esc(slotTitle(sl))}</h3></div>
      ${b.status==='approved'?'<span class="chip appr">מאושר</span>':'<span class="chip pend">ממתין לאישור</span>'}</div>
      <div class="small">${b.sponsorLine ? esc(syn().kiddushBy) + ' ' + esc(b.sponsorLine) : ''}${b.sponsorLine && b.occasionLine ? ' | ' : ''}${b.occasionLine?' | '+occInline(b.occasionLine):''}</div>
      ${partnersHTML(b)}
      <div class="meta">אושרו הנחיות גרסה ${b.termsVersion||'—'}</div>
      ${outdated?`<div class="warn">ההנחיות עודכנו לגרסה ${ct.version}. יש לעיין ולאשר מחדש.</div>`:''}
      ${pkey(k) >= t0 ? `<div class="row" style="margin-top:10px">
        ${outdated?`<button class="btn" data-act="ackTerms" data-k="${k}">עיון ואישור</button>`:`<button class="btn sec" data-act="termsVer" data-v="${b.termsVersion}">ההנחיות שאישרתי</button>`}
        <button class="btn sec" data-act="ics" data-k="${k}">הוספה ליומן</button>
        <button class="btn danger" data-act="cancelMine" data-k="${k}">ביטול הרישום</button></div>`:''}
    </div>`;
  };
  const partnerOf = S.board.bookings.filter(b => b.partner && pkey(b.dateKey) >= t0).sort((a,b) => a.dateKey < b.dateKey ? -1 : 1);
  const partnerItem = b => {
    const k = b.dateKey, sl = slotFor(k, !!s.il), pend = b.partner === 'pending';
    return `<div class="card">
      <div class="row" style="justify-content:space-between"><div><div class="meta">${esc(heFull(sl.hd))} | ${esc(gFull(sl.date))}</div><h3>${esc(slotTitle(sl))}</h3></div>
      ${pend?'<span class="chip pend">ממתין לאישורך</span>':'<span class="chip appr">אישרת</span>'}</div>
      <div class="small">${esc(b.invitedBy)} הוסיף אותך כשותף לקידוש: ${b.sponsorLine ? esc(syn().kiddushBy) + ' ' + esc(b.sponsorLine) : ''}${b.sponsorLine && b.occasionLine ? ' | ' : ''}${b.occasionLine?' | '+occInline(b.occasionLine):''}</div>
      ${partnersHTML(b)}
      <div class="row" style="margin-top:10px">${pend
        ? `<button class="btn ok" data-act="respond" data-a="1" data-k="${k}">אישור ההשתתפות</button><button class="btn danger" data-act="respond" data-a="0" data-k="${k}">דחייה</button>`
        : `<button class="btn sec" data-act="ics" data-k="${k}">הוספה ליומן</button>`}</div>
    </div>`;
  };
  const rejections = S.board.rejections || [];
  const rejItem = r => {
    const sl = slotFor(r.dateKey, !!s.il);
    return `<div class="card">
      <div class="row" style="justify-content:space-between"><div><div class="meta">${esc(heFull(sl.hd))} | ${esc(gFull(sl.date))}</div><h3>${esc(slotTitle(sl))}</h3></div>
      <span class="chip block">נדחה</span></div>
      <div class="small">${r.sponsorLine ? esc(s.kiddushBy) + ' ' + esc(r.sponsorLine) : ''}${r.sponsorLine && r.occasionLine ? ' | ' : ''}${r.occasionLine?''+occInline(r.occasionLine):''}</div>
      ${r.reason ? `<div class="warn">סיבת הדחייה: ${esc(r.reason)}</div>` : ''}
      <div class="meta">נדחה ב${esc(fmtTime(r.rejectedAt))}</div>
      <div class="row" style="margin-top:10px"><button class="btn sec" data-act="dismissRejection" data-id="${r._id}">הבנתי, הסתרה</button></div>
    </div>`;
  };
  return `${partnerOf.length ? `<div class="sechead"><h2>הזמנות לשותפות בקידוש</h2></div>`+partnerOf.map(partnerItem).join('') : ''}
    <div class="sechead"><h2>הקידושים שלי</h2></div>
    ${up.length ? up.map(item).join('') : '<div class="card empty">אין לך קידושים קרובים. בחרו שבת פנויה בלוח כדי להירשם.<div style="margin-top:12px"><button class="btn" data-act="view" data-v="cal">ללוח השבתות</button></div></div>'}
    ${rejections.length ? `<div class="sechead"><h2>בקשות שנדחו</h2></div>`+rejections.map(rejItem).join('') : ''}
    ${past.length ? `<div class="sechead"><h2>קידושים קודמים</h2></div>`+past.map(item).join('') : ''}`;
}

/* Terms */
function termsBody(t){
  if (!t) return '<p class="muted">הגבאי עדיין לא פרסם הנחיות.</p>';
  return `${t.intro?`<p class="terms-intro">${esc(t.intro)}</p>`:''}
    <ul class="terms-list">${(t.items||[]).map(i=>`<li><span>${esc(i)}</span></li>`).join('')}</ul>
    <div class="meta">גרסה ${t.version}, עודכנה ${esc(fmtTime(t.editedAt))}</div>`;
}
function termsHTML(){
  const terms = S.board.terms;
  return `<div class="sechead"><h2>הנחיות לבעל הקידוש</h2>${isManager()?'<button class="btn sec" data-act="editTerms">עריכה</button>':''}</div>
    <div class="card">${termsBody(curTerms())}</div>
    ${terms.length > 1 ? `<div class="sechead"><h2>היסטוריית גרסאות</h2></div><div class="card"><div class="list">${terms.map(v=>`
      <button class="li" style="border-inline:0;border-top:0;background:none;text-align:right;width:100%" data-act="termsVer" data-v="${v.version}">
        <span class="pill">גרסה ${v.version}</span><span class="grow"><span class="t">${esc(v.note||'עדכון')}</span><br><span class="meta">${esc(fmtTime(v.editedAt))} | ${esc(v.editedBy)}</span></span></button>`).join('')}</div></div>` : ''}`;
}

/* Manage */
function manageHTML(){
  const s = syn(), t0 = today0();
  const pend = S.board.bookings.filter(b => b.status === 'pending').sort((a,b) => a.dateKey < b.dateKey ? -1 : 1);
  const pendHTML = pend.length ? pend.map(b => {
    const k = b.dateKey, sl = slotFor(k, !!s.il);
    return `<div class="li"><div class="grow"><div class="t">${esc(slotTitle(sl))} <span class="meta">${esc(gShort(sl.date))}</span></div>
      <div class="small">${esc(b.sponsorLine)}${b.occasionLine?' | '+occInline(b.occasionLine):''}</div>
      ${partnersHTML(b)}
      <div class="meta">נרשם: ${esc(b.registrant)}${b.phone?' | '+esc(b.phone):''}${pkey(k)<t0?' | התאריך עבר':''}</div></div>
      <div class="row"><button class="btn ok" data-act="approve" data-k="${k}" ${b.awaitingPartners?'disabled title="ממתין לאישור השותפים"':''}>אישור</button><button class="btn danger" data-act="reject" data-k="${k}">דחייה</button></div></div>`;
  }).join('') : '<p class="muted">אין בקשות ממתינות.</p>';
  return `<div class="sechead"><h2>בקשות לאישור</h2></div><div class="card"><div class="list">${pendHTML}</div></div>
    <div class="card"><h3>רישום ידני או חסימת תאריך</h3><p class="small muted">לחיצה על שבת בלוח פותחת גם פעולות ניהול: רישום בשם משפחה, סימון "קידוש קהילתי" או חסימה.</p>
    <button class="btn sec" data-act="view" data-v="cal">ללוח</button></div>
    <div class="sechead"><h2>הגדרות</h2></div>
    <div class="card"><div class="row"><button class="btn sec" data-act="editTerms">עריכת ההנחיות</button><button class="btn sec" data-act="editWording">נוסח ההכרזה על הקידוש</button><a class="btn sec" href="${ACCOUNT_URL}">חברי הקהילה ופרטיה</a></div></div>`;
}

/* ---------- Sheets ---------- */
function openSheet(html){ $('#sheet').innerHTML = html; $('#sheetWrap').hidden = false; const f = $('#sheet').querySelector('input,textarea,select'); if (f && window.innerWidth > 700) f.focus(); }
function closeSheet(){ $('#sheetWrap').hidden = true; $('#sheet').innerHTML = ''; }
const sheetHead = (t, sub) => `<div class="sh"><div style="flex:1"><h2>${esc(t)}</h2>${sub?`<div class="meta">${esc(sub)}</div>`:''}</div><button class="x" data-act="close" aria-label="סגירה">×</button></div>`;
let toastT;
function toast(msg){ let t = $('.toast'); if (!t){ t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role','status'); document.body.appendChild(t); } t.textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3200); }

/** לגבאי ולרב: השותפים עם כפתור הסרה */
function managerPartnersHTML(b, k){
  const list = b.cosponsors || [];
  if (!list.length) return '';
  return `<div class="list" style="margin-top:8px">${list.map((c, i) => `<div class="li"><div class="grow"><div class="t">${esc(c.line)}</div>${c.occ?`<div class="meta">${esc(c.occ)}</div>`:''}${c.status==='pending'?'<div class="meta">ממתין לאישור השותף</div>':''}</div>
    <button class="btn danger" data-act="rmSponsor" data-k="${k}" data-i="${i}" data-line="${esc(c.line)}">הסרה</button></div>`).join('')}</div>`;
}
function sponsorsSheet(k){
  const sl = slotFor(k, !!syn().il);
  openSheet(sheetHead('הוספת בעל קידוש', slotTitle(sl)+' | '+heFull(sl.hd)) + coHTML('s', true) +
    `<div class="row" style="margin-top:16px"><button class="btn" data-act="doAddSponsors" data-k="${k}">הוספה</button><button class="btn ghost" data-act="close">ביטול</button></div>`);
  A.addCo({ p: 's' });
}

function slotSheet(k){
  const s = syn(), sl = slotFor(k, !!s.il), b = bookingOf(k), past = sl.date < today0();
  let html = sheetHead(slotTitle(sl), heFull(sl.hd)+' | '+gFull(sl.date));
  if (sl.subs.length) html += `<p class="small muted">${esc(sl.subs.join(', '))}</p>`;
  if (b && b.status !== 'blocked'){
    html += announceView(b) + (isManager() && !past ? managerPartnersHTML(b, k) : partnersHTML(b))
      + (b.partner === 'pending' ? `<div class="warn">${esc(b.invitedBy)} הוסיף אותך כשותף לקידוש. האם להשתתף?</div>` : '')
      + (isManager() && b.status === 'pending' && b.awaitingPartners ? '<div class="warn">הבקשה ממתינה לאישור של כל השותפים, ואז אפשר לאשר אותה.</div>' : '')
      + `<dl class="kv"><dt>סטטוס</dt><dd>${b.status==='approved'?'מאושר':'ממתין לאישור'}</dd>
      ${isManager()?`<dt>נרשם</dt><dd>${b.manual?'רישום ידני ע״י '+esc(b.registrant):esc(b.registrant)}</dd>`:''}
      ${b.phone?`<dt>טלפון</dt><dd dir="ltr" style="text-align:right">${esc(b.phone)}</dd>`:''}${b.note?`<dt>הערה</dt><dd>${esc(b.note)}</dd>`:''}</dl>`;
  } else if (b) html += `<p><span class="chip block">${esc(b.blockLabel||'לא זמין')}</span></p>`;
  else html += `<p><span class="chip ${past?'block':'free'}">${past?'עבר ללא קידוש':'פנוי לקידוש'}</span></p>`;
  const acts = [];
  if (!b && !past) acts.push(`<button class="btn" data-act="register" data-k="${k}">הרשמה לקידוש</button>`);
  if (b?.partner === 'pending' && !past) acts.push(`<button class="btn ok" data-act="respond" data-a="1" data-k="${k}">אישור ההשתתפות</button><button class="btn danger" data-act="respond" data-a="0" data-k="${k}">דחייה</button>`);
  if (b?.mine && !past) acts.push(`<button class="btn danger" data-act="cancelMine" data-k="${k}">ביטול הרישום שלי</button>`);
  if (isManager() && !past){
    if (b?.status === 'pending') acts.push(`<button class="btn ok" data-act="approve" data-k="${k}" ${b.awaitingPartners?'disabled':''}>אישור</button><button class="btn danger" data-act="reject" data-k="${k}">דחייה</button>`);
    if (b?.status === 'approved' && !b.mine) acts.push(`<button class="btn danger" data-act="reject" data-k="${k}">ביטול הקידוש</button>`);
    if (b && b.status !== 'blocked') acts.push(`<button class="btn sec" data-act="addSponsor" data-k="${k}">הוספת בעל קידוש</button>`);
    if (b?.status === 'blocked') acts.push(`<button class="btn sec" data-act="unblock" data-k="${k}">שחרור התאריך</button>`);
    if (!b) acts.push(`<button class="btn sec" data-act="manual" data-k="${k}">רישום ידני</button><button class="btn sec" data-act="block" data-k="${k}">חסימה / קידוש קהילתי</button>`);
  }
  if (acts.length) html += `<div class="row" style="margin-top:14px">${acts.join('')}</div>`;
  openSheet(html);
}
/* נוסח ההכרזה: שורה קבועה של הגבאי, "ע״י" + בעל הקידוש, ואז "לרגל / לזכות / לעילוי נשמת…" + שם.
   הרשימות זהות לאלו שהשרת מקבל (convex/kiddush.ts) */
const LIVING_SFX = ['שיחי׳','שתחי׳','שיחיו'], MEMORIAL_SFX = ['ז״ל','ע״ה'], MEMORIAL = 'לעילוי נשמת';
const OCC_HINT = {'לרגל':'בר המצווה של בנם','לזכות':'בנם משה','לזכות ולהצלחת':'אלונה בת אירית ומשפחתה','לרפואת':'משה בן שרה','להצלחת':'בנם משה',[MEMORIAL]:'ר׳ משה בן יעקב'};
const options = (list, sel, none) => (none ? `<option value="">${none}</option>` : '') + list.map(x => `<option${x===sel?' selected':''}>${esc(x)}</option>`).join('');
function announceHTML(p){
  const s = syn();
  return `<div class="announce">
    <div class="an-head">${esc(s.kiddushHeading)}</div>
    <label class="f" for="${p}Sponsor">מי מביא את הקידוש (לא חובה)</label>
    <div class="an-line">${s.kiddushBy?`<span class="an-fixed">${esc(s.kiddushBy)}</span>`:''}<input type="text" id="${p}Sponsor" maxlength="60" placeholder="משפחת לוי">
      <select id="${p}SponsorSfx" aria-label="תוספת אחרי השם">${options(LIVING_SFX, '', 'ללא')}</select></div>
    <label class="f" for="${p}Occ">סיבת הקידוש (לא חובה)</label>
    <div class="an-line"><select id="${p}OccType" data-announce="${p}" aria-label="סוג">${options(Object.keys(OCC_HINT), 'לרגל')}</select><input type="text" id="${p}Occ" maxlength="80" placeholder="${OCC_HINT['לרגל']}">
      <select id="${p}OccSfx" aria-label="תוספת אחרי השם">${options(LIVING_SFX, '', 'ללא')}</select></div>
    <div id="${p}OccMore"></div>
    <button type="button" class="btn ghost" data-act="addOcc" data-p="${p}">+ סיבה נוספת (לרגל / לזכות...)</button>
  </div>`;
}
const MAX_OCC = 5;
/** שורת סיבה נוספת: סוג, שם ותוספת, כמו הראשונה */
function occRow(){
  return `<div class="an-line occ-row"><select class="occ-type" aria-label="סוג">${options(Object.keys(OCC_HINT), 'לרגל')}</select>
    <input type="text" class="occ-text" maxlength="80" placeholder="${OCC_HINT['לרגל']}" aria-label="סיבת הקידוש">
    <select class="occ-sfx" aria-label="תוספת אחרי השם">${options(LIVING_SFX, '', 'ללא')}</select>
    <button type="button" class="btn ghost" data-act="rmOcc" aria-label="הסרת הסיבה">×</button></div>`;
}
/** סוג הסיבה השתנה: לעילוי נשמת מקבל ז״ל / ע״ה, והשאר שיחי׳ / שתחי׳ / שיחיו */
function announceTypeChanged(p){
  const type = $('#'+p+'OccType').value, sfx = $('#'+p+'OccSfx');
  sfx.innerHTML = options(type === MEMORIAL ? MEMORIAL_SFX : LIVING_SFX, '', 'ללא');
  $('#'+p+'Occ').placeholder = OCC_HINT[type] || '';
}
const announceValues = p => ({
  sponsorName: $('#'+p+'Sponsor').value, sponsorSuffix: $('#'+p+'SponsorSfx').value,
  occasionType: $('#'+p+'OccType').value, occasion: $('#'+p+'Occ').value, occasionSuffix: $('#'+p+'OccSfx').value,
  moreOccasions: [...document.querySelectorAll('#'+p+'OccMore .occ-row')].map(r => ({
    occasionType: r.querySelector('.occ-type').value, occasion: r.querySelector('.occ-text').value, occasionSuffix: r.querySelector('.occ-sfx').value }))
});
/** ההכרזה: כל בעל קידוש ואחריו הסיבות שלו. כשלכולם אותן סיבות – השמות ואז הסיבות פעם אחת (כמו js/luach.js) */
function announceView(b){
  const s = syn(), by = s.kiddushBy || '';
  const groups = b.sponsorGroups || [];
  const key = g => g.occasions.join('\n');
  const shared = groups.length > 1 && groups.every(g => key(g) === key(groups[0]));
  let n = 0;
  const name = g => g.name ? `<div>${by ? esc(n++ ? 'ו'+by : by)+' ' : ''}<b>${esc(g.name)}</b></div>` : '';
  const occ = list => list.map(o => `<div>${esc(o)}</div>`).join('');
  const body = shared ? groups.map(name).join('') + occ(groups[0].occasions) : groups.map(g => name(g) + occ(g.occasions)).join('');
  return `<div class="announce view"><div class="an-head">${esc(s.kiddushHeading)}</div>${body}</div>`;
}

/** שותפים שעוד לא אישרו, או כל השותפים למי שרשאי לראות אותם */
function partnersHTML(b){
  const list = b.cosponsors || [];
  if (!list.length) return '';
  return `<div class="small" style="margin-top:8px">שותפים: ${list.map(c => esc(c.line)+(c.occ?' ('+esc(c.occ)+')':'')+(c.status==='pending'?' <span class="chip pend">ממתין לאישורו</span>':'')).join(', ')}</div>`;
}
const MAX_CO = 5;
function coRow(noAccount){
  // בחירה מהקהילה אינה חובה: אפשר רק לכתוב את שם השותף
  const opts = '<option value="">'+(noAccount ? 'ללא חשבון (רישום ידני)' : 'בחירה מהקהילה (לא חובה)')+'</option>'
    + S.memberChoices.filter(m => noAccount || !m.isMe).map(m => `<option value="${esc(m.userId)}" data-name="${esc(m.name)}">${esc(m.name)}</option>`).join('');
  const by = syn().kiddushBy;
  return `<div class="co-row"><select data-co-member aria-label="חבר קהילה">${opts}</select>
    <div class="an-line">${by?`<span class="an-fixed">${esc(by)}</span>`:''}<input type="text" class="co-name" maxlength="60" placeholder="משפחת כהן" aria-label="שם השותף">
      <select class="co-sfx" aria-label="תוספת אחרי השם">${options(LIVING_SFX, '', 'ללא')}</select>
      <button type="button" class="btn ghost" data-act="rmCo" aria-label="הסרת שותף">×</button></div>
    <div class="co-occ">${occRow()}</div>
    <button type="button" class="btn ghost" data-act="addCoOcc">+ סיבה נוספת לשותף (לרגל / לזכות...)</button></div>`;
}
/** שותפים לקידוש. noAccount: רישום ידני של גבאי, שם אפשר גם שותף בלי חשבון (נחשב מאושר) */
function coHTML(p, noAccount){
  return `<div class="co-box" id="${p}Co" data-noacc="${noAccount?1:0}"><div class="co-list"></div>
    <button type="button" class="btn ghost" data-act="addCo" data-p="${p}">+ הוספת שותף לקידוש</button>
    <p class="small muted">${noAccount ? 'שותף עם חשבון יקבל בקשה לאשר. שותף בלי חשבון יירשם כמאושר.' : 'אפשר לבחור שותף מהקהילה או רק לכתוב את שמו. שותף שנבחר מהקהילה יקבל הודעה וצריך לאשר, ועד שיאשר שמו לא יופיע בהכרזה.'}</p></div>`;
}
const coPayload = p => [...document.querySelectorAll('#'+p+'Co .co-row')].map(r => {
  const userId = r.querySelector('[data-co-member]').value;
  const occasions = [...r.querySelectorAll('.co-occ .occ-row')].map(o => ({
    occasionType: o.querySelector('.occ-type').value, occasion: o.querySelector('.occ-text').value, occasionSuffix: o.querySelector('.occ-sfx').value }));
  return { ...(userId ? { userId } : {}), sponsorName: r.querySelector('.co-name').value.trim(), sponsorSuffix: r.querySelector('.co-sfx').value, occasions };
});
function coError(p){
  for (const c of coPayload(p)){
    if (!c.sponsorName) return 'נא למלא את שם השותף';
  }
  return null;
}

function registerSheet(k){
  ensureChoices();
  const sl = slotFor(k, !!syn().il);
  openSheet(sheetHead('הרשמה לקידוש', slotTitle(sl)+' | '+heFull(sl.hd)) + `
    <div class="steps"><span class="on" id="st1"></span><span id="st2"></span></div>
    <div id="step1">
      ${announceHTML('f')}
      ${coHTML('f', false)}
      <label class="f" for="fPhone">טלפון ליצירת קשר</label><input type="tel" id="fPhone" maxlength="20" dir="ltr" style="text-align:right" value="${esc(S.board.myPhone)}">
      <label class="f" for="fNote">הערה לגבאי (לא חובה)</label><input type="text" id="fNote" maxlength="200">
      <div class="row" style="margin-top:16px"><button class="btn" data-act="regNext">המשך להנחיות</button></div>
    </div>
    <div id="step2" hidden>
      <div class="card" style="background:var(--surface2)">${termsBody(curTerms())}</div>
      <label class="check"><input type="checkbox" id="fAgree"> קראתי את ההנחיות ואני מאשר אותן</label>
      <div class="row"><button class="btn" data-act="regSubmit" data-k="${k}">${isManager()?'רישום הקידוש':'שליחת הבקשה'}</button><button class="btn ghost" data-act="regBack">חזרה</button></div>
    </div>`);
}
function termsVerSheet(v){
  const t = S.board.terms.find(x => x.version == v);
  if (!t) return toast('הגרסה לא נמצאה');
  openSheet(sheetHead('הנחיות, גרסה '+t.version, t.note||'') + termsBody(t) +
    (isManager() && t !== curTerms() ? `<div class="row" style="margin-top:14px"><button class="btn sec" data-act="restoreTerms" data-v="${t.version}">שחזור כגרסה חדשה</button></div>` : ''));
}
function editTermsSheet(){
  const t = curTerms() || {intro:'', items:[]};
  openSheet(sheetHead('עריכת ההנחיות', t.version ? 'השמירה תיצור גרסה '+(t.version+1) : '') + `
    <label class="f" for="tIntro">פתיח</label><textarea id="tIntro">${esc(t.intro||'')}</textarea>
    <label class="f" for="tItems">רשימת דגשים (שורה לכל סעיף)</label><textarea id="tItems" style="min-height:220px">${esc((t.items||[]).join('\n'))}</textarea>
    <label class="f" for="tNote">מה השתנה?</label><input type="text" id="tNote" maxlength="120" placeholder="לדוגמה: עודכנה שעת ההגעה">
    <p class="small muted">בעלי קידוש עתידיים יתבקשו לאשר את הגרסה החדשה.</p>
    <div class="row"><button class="btn" data-act="saveTerms">שמירת גרסה חדשה</button><button class="btn ghost" data-act="close">ביטול</button></div>`);
}
function wordingSheet(){
  const s = syn();
  openSheet(sheetHead('נוסח ההכרזה על הקידוש') + `
    <label class="f" for="wHead">שורה ראשונה</label><input type="text" id="wHead" maxlength="80" value="${esc(s.kiddushHeading)}" placeholder="לדוגמה: קידוש והתוועדות לאחר התפילה">
    <label class="f" for="wBy">לפני שם בעל הקידוש</label><input type="text" id="wBy" maxlength="30" value="${esc(s.kiddushBy)}" placeholder="ע״י">
    <p class="small muted">שתי השורות מופיעות בטופס ההרשמה כטקסט קבוע. בעל הקידוש ממלא רק את השם ואת סיבת הקידוש.</p>
    <div class="row"><button class="btn" data-act="saveWording">שמירה</button><button class="btn ghost" data-act="close">ביטול</button></div>`);
}
function reasonSheet(k, kind){
  if (kind === 'manual') ensureChoices();
  const sl = slotFor(k, !!syn().il);
  const title = kind === 'block' ? 'חסימת תאריך' : kind === 'manual' ? 'רישום ידני' : 'דחייה או ביטול';
  let f = '';
  if (kind === 'block') f = `<label class="f" for="rText">מה יוצג בלוח</label><input type="text" id="rText" maxlength="40" value="קידוש קהילתי">`;
  else if (kind === 'manual') f = `${announceHTML('r')}${coHTML('r', true)}<label class="f" for="rPhone">טלפון</label><input type="tel" id="rPhone" dir="ltr" style="text-align:right" maxlength="20">`;
  else f = `<label class="f" for="rText">סיבה (תישלח לנרשם)</label><input type="text" id="rText" maxlength="160">`;
  openSheet(sheetHead(title, slotTitle(sl)+' | '+gFull(sl.date)) + f +
    `<div class="row" style="margin-top:16px"><button class="btn${kind==='reject'?' danger':''}" data-act="doReason" data-k="${k}" data-kind="${kind}">אישור</button><button class="btn ghost" data-act="close">ביטול</button></div>`);
}
function notesSheet(){
  const list = S.board.notifications;
  openSheet(sheetHead('התראות') + (list.length ? `<div class="list">${list.map(n => `
    <div class="li ${n.read?'':'unread'}"><div class="grow"><div>${esc(n.text)}</div><div class="meta">${esc(fmtTime(n.at))}</div></div></div>`).join('')}</div>` : '<p class="muted">אין התראות חדשות.</p>'));
  if (list.some(n => !n.read) || isManager()) call('kiddush:markRead', {}).catch(e => console.warn(e));
}
function switchSheet(){
  openSheet(sheetHead('קהילה') + `<div class="list">${S.synagogues.map(s => `<div class="li"><div class="grow"><div class="t">${esc(s.name)}</div><div class="meta">${esc(s.city||'')}</div></div>
    ${s._id===S.sid?'<span class="pill">נוכחית</span>':`<button class="btn sec" data-act="setSyn" data-sid="${s._id}">מעבר</button>`}</div>`).join('')}</div>
    <div class="row" style="margin-top:14px"><a class="btn ghost" href="${ACCOUNT_URL}">הצטרפות לקהילה אחרת</a></div>`);
}

/* ---------- ICS ---------- */
function calEvent(k){
  const s = syn(), sl = slotFor(k, !!s.il), nd = new Date(sl.date); nd.setDate(nd.getDate()+1);
  const ymd = x => x.getFullYear()+pad(x.getMonth()+1)+pad(x.getDate());
  return { start: ymd(sl.date), end: ymd(nd), title: 'קידוש – '+slotTitle(sl)+' – '+s.name,
    details: 'הקידוש שלך ב'+s.name+'. יש לעבור על ההנחיות בלוח הקידושים.' };
}
// באפליקציית Capacitor window.open/target="_blank" לא נתמך ב-WebView; ניווט רגיל נפתח אוטומטית בדפדפן החיצוני
const isNativeApp = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
function calUrl(kind, k){
  const ev = calEvent(k), body = ev.details + '\n' + Auth.publicUrl();
  const iso = x => x.slice(0,4)+'-'+x.slice(4,6)+'-'+x.slice(6);
  const q = o => new URLSearchParams(o).toString();
  const outlook = host => 'https://'+host+'/calendar/0/deeplink/compose?' + q({ path: '/calendar/action/compose',
    rru: 'addevent', subject: ev.title, body, startdt: iso(ev.start), enddt: iso(ev.end), allday: 'true' });
  return {
    google: () => 'https://calendar.google.com/calendar/render?' + q({ action: 'TEMPLATE', text: ev.title, dates: ev.start+'/'+ev.end, details: body }),
    outlook: () => outlook('outlook.live.com'),
    office: () => outlook('outlook.office.com'),
    yahoo: () => 'https://calendar.yahoo.com/?' + q({ v: '60', title: ev.title, st: ev.start, dur: 'allday', desc: body }),
  }[kind]();
}
const CALS = [['google','Google'],['apple','Apple (iPhone, Mac)'],
  ['outlook','Outlook.com'],['office','Outlook לעבודה (Microsoft 365)'],
  ['yahoo','Yahoo'],['notion','Notion Calendar']];
function badge(bg, inner){ return `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><rect width="22" height="22" rx="5" fill="${bg}"/>${inner}</svg>`; }
const CAL_ICON = {
  google: `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.64 12.204c0-.815-.073-1.598-.21-2.35H12v4.451h6.549c-.282 1.52-1.14 2.807-2.43 3.67v3.05h3.927c2.298-2.115 3.622-5.231 3.622-8.821z"/>
    <path fill="#34A853" d="M12 24c3.24 0 5.956-1.075 7.942-2.91l-3.927-3.05c-1.09.73-2.485 1.16-4.015 1.16-3.09 0-5.71-2.086-6.646-4.888H1.29v3.07C3.264 21.31 7.31 24 12 24z"/>
    <path fill="#FBBC05" d="M5.354 14.312A7.183 7.183 0 015 12c0-.803.138-1.583.354-2.312V6.618H1.29A11.986 11.986 0 000 12c0 1.937.464 3.77 1.29 5.382l4.064-3.07z"/>
    <path fill="#EA4335" d="M12 4.77c1.763 0 3.345.607 4.59 1.796l3.443-3.443C17.953 1.19 15.238 0 12 0 7.31 0 3.264 2.69 1.29 6.618l4.064 3.07C6.29 6.886 8.91 4.77 12 4.77z"/></svg>`,
  apple: badge('#000', `<path fill="#fff" transform="translate(4.5,4)" d="M12.24 1.02c0 .82-.3 1.58-.89 2.22-.63.66-1.5 1.13-2.35 1.07-.11-.87.31-1.78.89-2.36.63-.64 1.6-1.06 2.35-1.06v.13zm2.94 12.94c-.3.68-.66 1.35-1.09 1.97-.6.87-1.3 1.93-2.35 1.94-.92.01-1.19-.6-2.34-.59-1.16.01-1.46.6-2.39.6-.99-.01-1.75-.98-2.35-1.85-1.6-2.33-2.83-6.59-1.18-9.46.82-1.42 2.29-2.32 3.83-2.34 1.03-.02 1.94.71 2.35.71.4 0 1.63-.87 2.75-.74.47.03 1.78.19 2.62 1.42-.07.04-1.56.92-1.55 2.75.02 2.19 1.92 2.92 1.94 2.93l-.24.66z"/>`),
  outlook: badge('#0A2767', `<circle cx="11" cy="11" r="6" fill="#fff"/><circle cx="11" cy="11" r="3.6" fill="#0A2767"/>`),
  office: badge('#0A2767', `<circle cx="11" cy="11" r="6" fill="#fff"/><circle cx="11" cy="11" r="3.6" fill="#0A2767"/>`),
  yahoo: badge('#5F01D1', `<text x="11" y="16" text-anchor="middle" font-size="14" font-weight="800" font-family="sans-serif" fill="#fff">!</text>`),
  notion: badge('#000', `<text x="11" y="16" text-anchor="middle" font-size="13" font-weight="700" font-family="Georgia,serif" fill="#fff">N</text>`),
};
function calendarSheet(k){
  openSheet(sheetHead('הוספה ליומן', 'בחרו את היומן שלכם') + `<div class="list">${CALS.map(([id, name]) =>
    `<button class="btn sec" style="width:100%;margin-bottom:8px" data-act="addCal" data-cal="${id}" data-k="${k}">${CAL_ICON[id]}${esc(name)}</button>`).join('')}</div>`);
}
function downloadIcs(k){
  const ev = calEvent(k);
  const stamp = new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+/,'');
  const e = x => x.replace(/[,;\\]/g, m => '\\'+m);
  const sum = e(ev.title);
  const ics = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//kiddush//he','CALSCALE:GREGORIAN','BEGIN:VEVENT',
    'UID:'+k+'-'+S.sid+'@kiddush','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+ev.start,'DTEND;VALUE=DATE:'+ev.end,
    'SUMMARY:'+sum,'DESCRIPTION:'+e(ev.details),
    'BEGIN:VALARM','TRIGGER:-PT62H','ACTION:DISPLAY','DESCRIPTION:'+sum,'END:VALARM',
    'BEGIN:VALARM','TRIGGER:-PT38H','ACTION:DISPLAY','DESCRIPTION:'+sum,'END:VALARM',
    'END:VEVENT','END:VCALENDAR'].join('\r\n');
  NativeFiles.save(new Blob([ics], { type: 'text/calendar;charset=utf-8' }), 'kiddush-'+k+'.ics', { open: true })
    .catch(() => toast('יצירת קובץ היומן נכשלה'));
}

/* ---------- Actions ---------- */
const A = {
  signIn: guard(() => Auth.signInWithGoogle(location.href)),
  view: d => { S.view = d.v; closeSheet(); renderAll(); window.scrollTo(0,0); },
  prev: () => shiftMonth(-1), next: () => shiftMonth(1),
  today: () => { S.anchor = today0(); renderMain(); },
  mode: d => { S.mode = d.m; try{ localStorage.setItem('kd_mode', d.m); }catch(e){} renderMain(); },
  slot: d => slotSheet(d.k),
  close: closeSheet,
  notes: notesSheet,
  switchSyn: switchSheet,
  setSyn: d => { Auth.setActiveSynagogueId(d.sid); closeSheet(); S.view = 'cal'; attach(d.sid); renderAll(); },
  viewTerms: () => { S.view = 'terms'; renderAll(); window.scrollTo(0,0); },
  termsVer: d => termsVerSheet(d.v),
  editTerms: editTermsSheet,
  ics: d => calendarSheet(d.k),
  addCal: d => {
    if (d.cal === 'apple') downloadIcs(d.k);
    else {
      const url = calUrl(d.cal === 'notion' ? 'google' : d.cal, d.k);
      if (isNativeApp()) location.href = url; else window.open(url, '_blank', 'noopener');
    }
    closeSheet();
    if (d.cal === 'notion') toast('Notion Calendar מציג את יומן Google שמחובר אליו. שמרו את האירוע ב-Google והוא יופיע גם שם.');
  },
  register: d => registerSheet(d.k),
  regNext: () => {
    const ce = coError('f'); if (ce) return toast(ce);
    $('#step1').hidden = true; $('#step2').hidden = false; $('#st2').classList.add('on'); $('#sheet').scrollTop = 0;
  },
  regBack: () => { $('#step1').hidden = false; $('#step2').hidden = true; $('#st2').classList.remove('on'); },
  regSubmit: guard(async d => {
    if (!$('#fAgree').checked) return toast('יש לאשר את ההנחיות כדי להירשם');
    const res = await call('kiddush:register', { dateKey:d.k, label:slotLabel(d.k),
      ...announceValues('f'), cosponsors:coPayload('f'), phone:$('#fPhone').value, note:$('#fNote').value });
    closeSheet(); toast(res?.status === 'approved' ? 'הקידוש נרשם ואושר' : 'הבקשה נשלחה לאישור');
  }),
  cancelMine: d => {
    const sl = slotFor(d.k, !!syn().il);
    openSheet(sheetHead('ביטול הרישום', slotTitle(sl)) + `<p>הגבאי יקבל הודעה על הביטול.</p>
      <div class="row"><button class="btn danger" data-act="doCancel" data-k="${d.k}">ביטול הרישום</button><button class="btn ghost" data-act="close">השארת הרישום</button></div>`);
  },
  doCancel: guard(async d => {
    await call('kiddush:cancelMine', { dateKey:d.k, label:slotLabel(d.k) });
    closeSheet(); toast('הרישום בוטל');
  }),
  approve: guard(async d => {
    await call('kiddush:approve', { dateKey:d.k, label:slotLabel(d.k) });
    closeSheet(); toast('הבקשה אושרה');
  }),
  addCo: guard(async d => {
    await ensureChoices();
    const box = $('#'+d.p+'Co'), list = box.querySelector('.co-list');
    if (list.children.length >= MAX_CO) return toast('אפשר להוסיף עד '+MAX_CO+' שותפים');
    list.insertAdjacentHTML('beforeend', coRow(box.dataset.noacc === '1'));
  }),
  rmCo: (d, t) => t.closest('.co-row').remove(),
  addOcc: d => {
    const box = $('#'+d.p+'OccMore');
    if (box.children.length + 1 >= MAX_OCC) return toast('אפשר להוסיף עד '+MAX_OCC+' סיבות');
    box.insertAdjacentHTML('beforeend', occRow());
  },
  rmOcc: (d, t) => t.closest('.occ-row').remove(),
  /** סיבה נוספת לשותף, כמו אצל הנרשם */
  addCoOcc: (d, t) => {
    const box = t.closest('.co-row').querySelector('.co-occ');
    if (box.children.length >= MAX_OCC) return toast('אפשר להוסיף עד '+MAX_OCC+' סיבות');
    box.insertAdjacentHTML('beforeend', occRow());
  },
  addSponsor: d => sponsorsSheet(d.k),
  doAddSponsors: guard(async d => {
    const ce = coError('s'); if (ce) return toast(ce);
    const list = coPayload('s');
    if (!list.length) return toast('נא להוסיף בעל קידוש');
    await call('kiddush:addSponsors', { dateKey:d.k, label:slotLabel(d.k), cosponsors:list });
    closeSheet(); toast('נוסף');
  }),
  rmSponsor: guard(async d => {
    await call('kiddush:removeCosponsor', { dateKey:d.k, label:slotLabel(d.k), index:Number(d.i), line:d.line });
    closeSheet(); toast('הוסר');
  }),
  respond: guard(async d => {
    const accept = d.a === '1';
    await call('kiddush:respondCosponsor', { dateKey:d.k, label:slotLabel(d.k), accept });
    closeSheet(); toast(accept ? 'תודה, ההשתתפות אושרה' : 'ההצעה נדחתה');
  }),
  reject: d => reasonSheet(d.k, 'reject'),
  block: d => reasonSheet(d.k, 'block'),
  manual: d => reasonSheet(d.k, 'manual'),
  unblock: guard(async d => { await call('kiddush:unblock', { dateKey:d.k }); closeSheet(); toast('התאריך שוחרר'); }),
  dismissRejection: guard(async d => { await call('kiddush:dismissRejection', { rejectionId:d.id }); }),
  doReason: guard(async d => {
    const k = d.k, kind = d.kind;
    if (kind === 'manual'){
      const ce = coError('r'); if (ce) return toast(ce);
      await call('kiddush:registerManual', { dateKey:k, ...announceValues('r'), cosponsors:coPayload('r'), phone:$('#rPhone').value });
      toast('נשמר');
    } else if (kind === 'reject'){
      await call('kiddush:reject', { dateKey:k, label:slotLabel(k), reason:$('#rText').value.trim() });
      toast('הרישום הוסר');
    } else {
      const txt = $('#rText').value.trim();
      if (!txt) return toast('נא למלא את השדה');
      await call('kiddush:block', { dateKey:k, blockLabel:txt });
      toast('נשמר');
    }
    closeSheet();
  }),
  ackTerms: d => {
    const t = curTerms();
    openSheet(sheetHead('הנחיות מעודכנות', 'גרסה '+t.version) + termsBody(t) + `
      <label class="check"><input type="checkbox" id="fAgree"> קראתי את ההנחיות ואני מאשר אותן</label>
      <div class="row"><button class="btn" data-act="doAck" data-k="${d.k}">אישור</button></div>`);
  },
  doAck: guard(async d => {
    if (!$('#fAgree').checked) return toast('יש לסמן את תיבת האישור');
    await call('kiddush:ackTerms', { dateKey:d.k });
    closeSheet(); toast('תודה, האישור נשמר');
  }),
  saveTerms: guard(async () => {
    const items = $('#tItems').value.split('\n').map(x => x.trim()).filter(Boolean);
    const v = await call('kiddush:saveTerms', { intro:$('#tIntro').value, items, note:$('#tNote').value });
    closeSheet(); toast('נשמרה גרסה '+v);
  }),
  editWording: wordingSheet,
  saveWording: guard(async () => {
    await call('kiddush:saveWording', { kiddushHeading:$('#wHead').value, kiddushBy:$('#wBy').value });
    closeSheet(); toast('הנוסח נשמר');
  }),
  restoreTerms: guard(async d => {
    const v = await call('kiddush:restoreTerms', { version:Number(d.v) });
    closeSheet(); toast('גרסה '+d.v+' שוחזרה כגרסה '+v);
  })
};

document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (t){ const f = A[t.dataset.act]; if (f){ e.preventDefault(); f(t.dataset, t); } return; }
  if (e.target === $('#sheetWrap')) closeSheet();
});
document.addEventListener('change', e => {
  if (e.target.dataset.announce) announceTypeChanged(e.target.dataset.announce);
  if (e.target.classList?.contains('occ-type')){
    // סוג הסיבה בשורה נוספת השתנה: לעילוי נשמת מקבל ז״ל / ע״ה, והשאר שיחי׳ / שתחי׳ / שיחיו
    const row = e.target.closest('.occ-row'), type = e.target.value;
    row.querySelector('.occ-sfx').innerHTML = options(type === MEMORIAL ? MEMORIAL_SFX : LIVING_SFX, '', 'ללא');
    row.querySelector('.occ-text').placeholder = OCC_HINT[type] || '';
  }
  if (e.target.hasAttribute('data-co-member')){
    // בחירת חבר קהילה ממלאת את השם שלו כברירת מחדל, אלא אם הקלידו שם אחר
    const name = e.target.closest('.co-row').querySelector('.co-name');
    if (!name.value.trim() || name.dataset.auto === '1'){ name.value = e.target.selectedOptions[0]?.dataset.name || ''; name.dataset.auto = '1'; }
  }
});
document.addEventListener('input', e => { if (e.target.classList?.contains('co-name')) e.target.dataset.auto = '0'; });
document.addEventListener('keydown',e => { if (e.key === 'Escape' && !$('#sheetWrap').hidden) closeSheet(); });

/* תוצאת חיפוש (js/menu.js, SiteGo): "day:YYYY-MM-DD" פותח בלוח את השבת או החג, עם הפעולות שאפשר לעשות בהם */
if (window.SiteGo) SiteGo.on('day', async k => {
  await SiteGo.waitFor(() => S.board);
  S.view = 'cal'; S.anchor = pkey(k);
  renderAll();
  slotSheet(k);
});

boot();
})();
