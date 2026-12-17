// Strength tracker. Plain ES module, no build step. The program comes from
// ../program.json; the log lives in localStorage (or claude.ai storage when
// the page runs as an artifact). See CLAUDE.md for the data model.

const $ = (i) => document.getElementById(i);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));
const nice = (s) => parse(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const short = (s) => parse(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const repsTxt = (t) => t.split('×')[1] || '';
const restSec = (r) => { const m = r.match(/(\d+)(?:–(\d+))?\s*(min|s)/); if (!m) return 90; const a = +m[1], b = m[2] ? +m[2] : a, v = (a + b) / 2; return m[3] === 'min' ? v * 60 : v; };
const num = (v) => (v === '' || v == null || isNaN(+v) ? null : +v);
const e1rm = (w, r) => (w && r ? w * (1 + Math.min(r, 12) / 30) : 0);
const fmt = (n) => Math.round(n).toLocaleString();
const lb = (n) => (Math.round(n * 10) / 10).toLocaleString();
const round5 = (n) => Math.round(n / 5) * 5;
const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
const OFFSET = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const TICK = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>';

/* ── program ─────────────────────────────────────────────────────────────── */
let P = null, DAYS = [], DAY = {}, EX = {};
let CYCLE = 4, DELOAD = 4, BARS = {}, PLATES = [], STEP = { lowerBarbell: 10, default: 5 };

function loadProgram(json) {
  if (!json || !Array.isArray(json.days) || !json.days.length) throw new Error('program.json has no "days" list');
  P = json;
  CYCLE = +json.cycleWeeks || 4;
  DELOAD = +json.deloadWeek || 0;
  BARS = json.equipment?.bars || { barbell: 45 };
  PLATES = (json.equipment?.plates || [45, 35, 25, 10, 5, 2.5]).slice().sort((a, b) => b - a);
  STEP = { ...STEP, ...(json.equipment?.step || {}) };
  DAYS = json.days.map((d) => ({
    k: d.key, d: d.label, n: d.name, f: d.focus || '', type: d.type === 'lower' ? 'lower' : 'upper',
    // "id" pins an exercise's history key, so a renamed exercise keeps its log
    ex: (d.exercises || []).map((e) => ({ id: e.id || slug(e.name), n: e.name, t: e.target, r: e.rest || '90 s', c: e.cue || '', bw: !!e.bodyweight, eq: e.equipment || (e.bodyweight ? 'bodyweight' : 'other'), type: d.type === 'lower' ? 'lower' : 'upper' })),
  }));
  DAY = Object.fromEntries(DAYS.map((d) => [d.k, d]));
  EX = Object.fromEntries(DAYS.flatMap((d) => d.ex.map((e) => [e.id, e])));
}

/* ── state ───────────────────────────────────────────────────────────────── */
const S = {
  view: 'log', day: null, date: ymd(new Date()), sessions: {}, settings: null, ready: false, local: false, db: null, col: null,
  dirty: {}, pend: {}, chain: {}, timers: {}, lift: 'back-squat', table: {},
  open: null, // the exercise whose set editor is showing
  cur: {},    // exercise id → set index being edited
  draft: {},  // exercise id → {i, w, r} typed or stepped but not logged yet
};
const todayKey = () => KEYS[new Date().getDay()];
const sid = () => S.date + '_' + S.day;
const weekOf = (date) => { if (!S.settings?.start) return 1; const w = Math.floor(Math.round((parse(date) - parse(S.settings.start)) / 864e5) / 7); return ((w % CYCLE) + CYCLE) % CYCLE + 1; };
const curWeek = () => S.sessions[sid()]?.week || weekOf(S.date);
const nsets = (t, w) => { const n = parseInt(t) || 3; return w === DELOAD ? Math.max(2, n - 1) : n; };
const planned = (s) => { const d = DAY[s.day]; return d ? d.ex.reduce((a, e) => a + nsets(e.t, s.week), 0) : 0; };
function status(t, bad) { const el = $('status'); el.textContent = t; el.classList.toggle('bad', !!bad); }

/* ── storage ─────────────────────────────────────────────────────────────── */
function loadLocal() { try { const j = JSON.parse(localStorage.getItem('ssq-log') || '{}'); S.sessions = j.sessions || {}; S.settings = j.settings || null; } catch (e) { /* empty log */ } }
function saveLocal() {
  try { localStorage.setItem('ssq-log', JSON.stringify({ sessions: S.sessions, settings: S.settings })); status('Saved on this device'); }
  catch (e) { status('Couldn’t save on this device. Your phone may be out of storage.', true); }
}
function write(id, obj) {
  if (S.local) { saveLocal(); return; }
  S.dirty[id] = (S.dirty[id] || 0) + 1; status('Saving…');
  S.chain[id] = (S.chain[id] || Promise.resolve())
    .then(() => (obj === null ? S.db.doc(S.col + '/' + id).delete() : S.db.doc(S.col + '/' + id).set(obj)))
    .then(() => status('Saved to your account'), () => status('Save failed. Check your connection; your entries stay on screen.', true))
    .finally(() => { S.dirty[id]--; });
}
function queueSave(id) {
  clearTimeout(S.timers[id]); S.pend[id] = 1;
  S.timers[id] = setTimeout(() => { delete S.pend[id]; const s = S.sessions[id]; if (s) write(id, JSON.parse(JSON.stringify({ ...s, t: Date.now() }))); }, 500);
}
function ensureSess() { const id = sid(); if (!S.sessions[id]) S.sessions[id] = { sid: id, kind: 'session', date: S.date, day: S.day, week: weekOf(S.date), sets: {}, notes: '' }; return S.sessions[id]; }

/* ── derived ─────────────────────────────────────────────────────────────── */
const list = () => Object.values(S.sessions).filter((s) => s && s.kind === 'session');
const hasData = (x) => x && (x.w != null || x.r != null);
function lastFor(exId, date, ok = () => true) { let b = null; for (const s of list()) if (s.date < date && ok(s) && s.sets?.[exId]?.some(hasData) && (!b || s.date > b.date)) b = s; return b; }
function bestBefore(exId, date) { let m = 0; for (const s of list()) if (s.date < date) for (const x of s.sets?.[exId] || []) if (x?.w > m) m = x.w; return m; }
const vol = (s) => { let v = 0; for (const k in s.sets || {}) for (const x of s.sets[k] || []) if (x?.w && x?.r) v += x.w * x.r; return v; };
const done = (s) => { let n = 0; for (const k in s.sets || {}) for (const x of s.sets[k] || []) if (x?.d) n++; return n; };
const doneOf = (s, exId) => (s?.sets?.[exId] || []).filter((x) => x?.d).length;
function range(t) { const m = repsTxt(t).match(/(\d+)(?:-(\d+))?/); if (!m) return null; const lo = +m[1]; return { lo, hi: m[2] ? +m[2] : lo }; }
const unit = (e) => (e.eq === 'dumbbell' ? 'lb each' : e.eq === 'added' ? 'lb added' : 'lb');
const usesWeight = (e) => !e.bw;

// Next session's weight, from last session's reps against the target range.
// It follows the program's rules; it never overrides what you type.
function suggest(e, week) {
  if (!usesWeight(e)) return null;
  const rg = range(e.t);
  let L = lastFor(e.id, S.date), back = false;
  if (L && L.week === DELOAD && week !== DELOAD) { const pre = lastFor(e.id, S.date, (s) => s.week !== DELOAD); if (pre) { L = pre; back = true; } }
  if (!L) return null;
  const sets = (L.sets[e.id] || []).filter((x) => x && x.w != null && x.r != null);
  if (!sets.length) return null;
  const top = Math.max(...sets.map((x) => x.w)), work = sets.filter((x) => x.w === top);
  const step = e.type === 'lower' && (e.eq === 'barbell' || e.eq === 'trapbar') ? STEP.lowerBarbell : STEP.default;
  if (week === DELOAD) return { w: round5(top * 0.9), r: rg?.hi ?? work[0].r, text: `Deload week: about 10% lighter than last time’s ${lb(top)} lb.` };
  if (back) return { w: top + step, r: rg?.lo ?? work[0].r, text: `Back from the deload. Start ${step} lb above your last ${lb(top)} lb.` };
  if (!rg) return { w: top, r: work[0].r, text: `Last time you did ${lb(top)} lb.` };
  if (work.every((x) => x.r >= rg.hi)) return { w: top + step, r: rg.lo, text: `You hit ${rg.hi} reps on every set at ${lb(top)} lb last time, so add ${step} lb.` };
  if (work.some((x) => x.r < rg.lo)) return { w: top, r: rg.lo, text: `Stay at ${lb(top)} lb until every set reaches ${rg.lo} reps.` };
  return { w: top, r: rg.hi, text: `Stay at ${lb(top)} lb and aim for ${rg.hi} reps on every set.` };
}

// Plates for one side of the bar, heaviest first.
function plateMath(e, w) {
  const bar = BARS[e.eq]; if (!bar || w == null) return null;
  if (w < bar) return { bar, side: [], short: true };
  let left = (w - bar) / 2; const side = [];
  for (const p of PLATES) while (left >= p - 1e-9) { side.push(p); left -= p; }
  return { bar, side, rem: Math.round(left * 2 * 100) / 100 };
}
function plateSvg(side) {
  const H = { 45: 50, 35: 44, 25: 38, 10: 28, 5: 22, 2.5: 18 }, Wd = { 45: 12, 35: 11, 25: 10, 10: 7, 5: 6, 2.5: 5 };
  let x = 12, body = '';
  for (const p of side) { const h = H[p] || 20, w = Wd[p] || 6; body += `<rect class="plate p${String(p).replace('.5', '')}" x="${x}" y="${27 - h / 2}" width="${w}" height="${h}" rx="1.5"/>`; x += w + 2; }
  const W = Math.max(x + 18, 60);
  return `<svg viewBox="0 0 ${W} 54" width="${W}" height="54" aria-hidden="true"><rect class="sleeve" x="0" y="24" width="${W}" height="6" rx="2"/><rect class="collar" x="2" y="17" width="6" height="20" rx="1.5"/>${body}</svg>`;
}

function platesHtml(e, w) {
  const pm = plateMath(e, w); if (!pm) return '';
  const txt = pm.short ? `<b>Under the bar</b>The bar alone is ${lb(pm.bar)} lb.`
    : !pm.side.length ? `<b>Just the bar</b>${lb(pm.bar)} lb.`
    : `<b>${pm.side.map(lb).join(' + ')}</b>per side, on a ${lb(pm.bar)} lb bar${pm.rem ? `. Plates can’t make the last ${lb(pm.rem)} lb` : ''}.`;
  return `<div class="plates">${plateSvg(pm.side)}<p>${txt}</p></div>`;
}

/* ── header ──────────────────────────────────────────────────────────────── */
function renderHead() {
  const isLog = S.view === 'log';
  document.querySelector('.head').hidden = !isLog;
  if (!isLog) return;
  const today = ymd(new Date()), isToday = S.date === today, w = curWeek(), d = DAY[S.day];
  $('date').value = S.date;
  $('datetxt').textContent = isToday ? 'Today, ' + short(S.date) : nice(S.date);
  $('week').innerHTML = Array.from({ length: CYCLE }, (_, i) => i + 1).map((k) => `<option value="${k}"${k === w ? ' selected' : ''}>Week ${k}${k === DELOAD ? ' (deload)' : ''}</option>`).join('');
  $('wktxt').textContent = w === DELOAD ? 'Deload week' : `Week ${w} of ${CYCLE}`;
  $('wkpick').classList.toggle('deload', w === DELOAD);
  const s = S.sessions[sid()], tot = d.ex.reduce((a, e) => a + nsets(e.t, w), 0), n = s ? done(s) : 0;
  const note = w === DELOAD ? 'Deload: one fewer set on everything, about 10% lighter.'
    : tot && n >= tot ? 'Every set is logged. Add notes below if anything stood out.'
    : todayKey() === 'sun' && isToday ? 'Sunday is rest. Pick a day to review it or log it anyway.' : '';
  $('head-day').innerHTML = `<div class="title"><div><h1>${esc(d.n)}</h1><p>${esc(WEEKDAY[d.k] || d.d)}, ${esc(lowerFirst(d.f))}</p></div>
    <div class="count"><b>${n}/${tot}</b><span>sets done</span></div></div>
    <div class="progress" aria-hidden="true"><i id="pbar"></i></div>${note ? `<p class="note-line">${esc(note)}</p>` : ''}`;
  $('pbar').style.width = (tot ? (n / tot) * 100 : 0) + '%';
  // which of this week's days already have a logged set
  const m0 = monday(parse(S.date)), m1 = ymd(addDays(m0, 7)), m0s = ymd(m0);
  const logged = new Set(list().filter((x) => x.date >= m0s && x.date < m1 && done(x) > 0).map((x) => x.day));
  const tk = todayKey();
  $('days').innerHTML = DAYS.map((x) => `<button type="button" class="day${isToday && x.k === tk ? ' today' : ''}" data-d="${esc(x.k)}" aria-pressed="${x.k === S.day}" aria-label="${esc(WEEKDAY[x.k] || x.d)}, ${esc(x.n)}${logged.has(x.k) ? ', logged this week' : ''}"><b>${logged.has(x.k) ? TICK : ''}${esc(x.d)}</b><small>${esc(x.n)}</small></button>`).join('');
}

/* ── today ───────────────────────────────────────────────────────────────── */
function curSet(e, n, s) {
  if (S.cur[e.id] != null && S.cur[e.id] < n) return S.cur[e.id];
  const sets = s?.sets?.[e.id] || [];
  for (let i = 0; i < n; i++) if (!sets[i]?.d) return i;
  return n - 1;
}
function draftFor(e, i, s, sug) {
  const dr = S.draft[e.id];
  if (dr && dr.i === i) return dr;
  const x = s?.sets?.[e.id]?.[i];
  if (hasData(x)) return { i, w: x.w, r: x.r };
  const prev = s?.sets?.[e.id]?.[i - 1];
  const L = lastFor(e.id, S.date), lx = L?.sets?.[e.id]?.[i] || L?.sets?.[e.id]?.filter(hasData).slice(-1)[0];
  const rg = range(e.t);
  return { i, w: usesWeight(e) ? (prev?.w ?? sug?.w ?? lx?.w ?? null) : null, r: prev?.r ?? sug?.r ?? lx?.r ?? rg?.hi ?? null };
}
function firstOpen(s, w) { const d = DAY[S.day]; return (d.ex.find((e) => doneOf(s, e.id) < nsets(e.t, w)) || d.ex[0]).id; }

function renderLog() {
  const d = DAY[S.day], w = curWeek(), s = S.sessions[sid()];
  // S.open: an exercise id, '' when every row is closed, null to pick the next unfinished one
  if (S.open == null || (S.open !== '' && !d.ex.some((e) => e.id === S.open))) S.open = firstOpen(s, w);
  $('v-log').innerHTML = `<ol class="ledger">${d.ex.map((e, k) => (e.id === S.open ? openRow(e, k, w, s) : row(e, k, w, s))).join('')}</ol>
    <div class="after"><label class="vh" for="notes">Session notes</label>
    <textarea class="notes" id="notes" placeholder="Notes: how you felt, sleep, anything that hurt"${S.ready ? '' : ' disabled'}></textarea>
    <div class="actions"><button type="button" class="btn danger" id="clear"${S.ready ? '' : ' disabled'}>Clear this workout</button></div></div>`;
  $('notes').value = s?.notes || '';
}
function tgt(e, w) { const n = nsets(e.t, w); return w === DELOAD ? `${n}×${repsTxt(e.t)}` : e.t; }
function pips(e, w, s) { const n = nsets(e.t, w), sets = s?.sets?.[e.id] || []; return `<span class="pips" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i${sets[i]?.d ? ' class="on"' : ''}></i>`).join('')}</span>`; }
function row(e, k, w, s) {
  const n = nsets(e.t, w), dn = doneOf(s, e.id), sets = (s?.sets?.[e.id] || []).filter((x) => x?.d);
  let sm;
  if (sets.length) sm = sets.map((x) => (x.w != null ? lb(x.w) + '×' : '') + (x.r ?? '–')).join(', ');
  else { const sg = suggest(e, w); sm = sg ? `Try ${lb(sg.w)} ${unit(e)}` : e.bw ? 'Bodyweight' : lastFor(e.id, S.date) ? '' : 'First time'; }
  return `<li class="${dn >= n ? 'done' : ''}"><button type="button" class="xrow" data-open="${esc(e.id)}" aria-expanded="false">
    <span class="no">${k + 1}</span><span class="nm">${esc(e.n)}</span><span class="tg">${esc(tgt(e, w))}</span>
    <span class="sm">${pips(e, w, s)}<span>${dn}/${n}${sm ? ', ' + esc(sm) : ''}</span></span></button></li>`;
}
function openRow(e, k, w, s) {
  const n = nsets(e.t, w), i = curSet(e, n, s), sets = s?.sets?.[e.id] || [], sg = suggest(e, w), dr = draftFor(e, i, s, sg);
  const editing = !!sets[i]?.d, dis = S.ready ? '' : ' disabled', best = usesWeight(e) && e.eq !== 'added' ? bestBefore(e.id, S.date) : 0;
  const plates = BARS[e.eq] ? `<div id="platebox">${platesHtml(e, dr.w)}</div>` : '';
  const L = lastFor(e.id, S.date);
  const lastTxt = L ? `Last time, ${nice(L.date)}: ` + L.sets[e.id].filter(hasData).map((x) => (x.w != null ? lb(x.w) + '×' : '') + (x.r ?? '–')).join(', ') + '.' : '';
  const sugBox = sg ? `<p class="suggest"><b>${lb(sg.w)} ${esc(unit(e))}</b> suggested. ${esc(sg.text)}</p>`
    : !e.bw && !L ? '<p class="suggest">First time: pick a weight you could lift for 2 more reps.</p>' : '';
  const setRows = Array.from({ length: n }, (_, j) => {
    const x = sets[j] || {}, has = hasData(x);
    const v = has ? `<span class="v">${x.w != null ? lb(x.w) + ' × ' : ''}${esc(x.r ?? '–')}</span>` : `<span class="v todo">${j === i ? 'Up next' : 'Not logged'}</span>`;
    const pr = best && x.d && x.w > best ? '<span class="pr">PR</span>' : '<span></span>';
    return `<li class="${j === i ? 'cur' : ''}"><button type="button" data-set="${j}" aria-label="Set ${j + 1}${has ? ', ' + esc((x.w != null ? x.w + ' pounds, ' : '') + (x.r ?? '') + ' reps') : ''}${x.d ? ', done' : ''}"><span class="i">${j + 1}</span>${v}${pr}${x.d ? CHECK : '<span></span>'}</button></li>`;
  }).join('');
  return `<li class="open"><div class="sheet" data-ex="${esc(e.id)}">
    <button type="button" class="xrow" data-open="" aria-expanded="true"><span class="no">${k + 1}</span><span class="nm">${esc(e.n)}</span><span class="tg">${esc(tgt(e, w))}</span></button>
    <p class="cue">${esc(e.c)}${lastTxt ? ' ' + esc(lastTxt) : ''}</p>
    ${sugBox}
    <div class="editor-h"><h3>Set ${i + 1} of ${n}</h3><span>Rest ${esc(e.r)} after</span></div>
    ${usesWeight(e) ? `<div class="step"><button type="button" data-step="w" data-by="-5" aria-label="5 pounds less"${dis}>−5</button>
      <div class="field"><input type="number" inputmode="decimal" step="any" min="0" id="dw" aria-label="Weight, ${esc(unit(e))}" placeholder="0" value="${esc(dr.w ?? '')}"${dis}><span>${esc(unit(e))}</span></div>
      <button type="button" data-step="w" data-by="5" aria-label="5 pounds more"${dis}>+5</button></div>` : ''}
    <div class="step"><button type="button" data-step="r" data-by="-1" aria-label="One rep less"${dis}>−1</button>
      <div class="field"><input type="number" inputmode="numeric" min="0" id="dr" aria-label="Reps" placeholder="0" value="${esc(dr.r ?? '')}"${dis}><span>${/s\//.test(e.t) ? 'sec' : 'reps'}</span></div>
      <button type="button" data-step="r" data-by="1" aria-label="One rep more"${dis}>+1</button></div>
    ${plates}
    <button type="button" class="go" id="logset"${dis}>${editing ? `Update set ${i + 1}` : `Log set ${i + 1}`}</button>
    ${editing ? `<button type="button" class="undo" id="unset"${dis}>Mark set ${i + 1} as not done</button>` : ''}
    <ol class="sets">${setRows}</ol>
  </div></li>`;
}

function setDraft(key, v) {
  const e = EX[S.open], d = DAY[S.day], w = curWeek(), s = S.sessions[sid()], n = nsets(e.t, w), i = curSet(e, n, s);
  const dr = { ...draftFor(e, i, s, suggest(e, w)) }; dr[key] = v; S.draft[e.id] = dr;
  return d;
}
$('v-log').addEventListener('input', (ev) => {
  const t = ev.target; if (!S.ready) return;
  if (t.id === 'notes') { ensureSess().notes = t.value; queueSave(sid()); return; }
  if (t.id === 'dw' || t.id === 'dr') {
    setDraft(t.id === 'dw' ? 'w' : 'r', num(t.value));
    // keep the plate drawing in step with what's typed, without a re-render
    if (t.id === 'dw' && $('platebox')) $('platebox').innerHTML = platesHtml(EX[S.open], num(t.value));
  }
});
$('v-log').addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.open != null) { S.open = b.dataset.open; renderLog(); if (b.dataset.open) document.querySelector('li.open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
  if (!S.ready) return;
  if (b.id === 'clear') {
    if (b.dataset.c !== '1') { b.dataset.c = '1'; b.textContent = 'Tap again to clear every set'; return; }
    const id = sid(); clearTimeout(S.timers[id]); delete S.pend[id]; delete S.sessions[id]; S.cur = {}; S.draft = {}; S.open = null; write(id, null); go('log'); return;
  }
  const e = EX[S.open]; if (!e) return;
  const w = curWeek(), s = S.sessions[sid()], n = nsets(e.t, w), i = curSet(e, n, s);
  if (b.dataset.step) {
    const k = b.dataset.step, dr = draftFor(e, i, s, suggest(e, w));
    // an empty barbell field starts from the bar, not from zero
    const base = dr[k] ?? (k === 'w' && BARS[e.eq] ? BARS[e.eq] - +b.dataset.by : 0);
    const v = Math.max(0, base + +b.dataset.by);
    setDraft(k, v); renderLog(); return;
  }
  if (b.dataset.set != null) { S.cur[e.id] = +b.dataset.set; delete S.draft[e.id]; renderLog(); return; }
  if (b.id === 'unset') {
    const ss = ensureSess(), a = ss.sets[e.id] || []; if (a[i]) a[i] = { ...a[i], d: false };
    queueSave(ss.sid); delete S.draft[e.id]; go('log'); return;
  }
  if (b.id === 'logset') {
    const dr = draftFor(e, i, s, suggest(e, w));
    if (dr.r == null) { $('dr')?.focus(); status('Enter your reps for this set first.', true); return; }
    const ss = ensureSess(), a = (ss.sets[e.id] = ss.sets[e.id] || []);
    const wasDone = !!a[i]?.d;
    a[i] = { w: usesWeight(e) ? dr.w : null, r: dr.r, d: true };
    for (let j = 0; j < a.length; j++) if (!a[j]) a[j] = {};
    queueSave(ss.sid); delete S.draft[e.id]; delete S.cur[e.id];
    if (!wasDone) {
      const left = n - doneOf(ss, e.id), d = DAY[S.day], idx = d.ex.indexOf(e);
      let next = '';
      if (left > 0) next = `Next: set ${curSet(e, n, ss) + 1} of ${e.n}`;
      else {
        const nx = d.ex.slice(idx + 1).concat(d.ex.slice(0, idx)).find((x) => doneOf(ss, x.id) < nsets(x.t, w));
        if (nx) { S.open = nx.id; next = `Next: ${nx.n}`; }
      }
      if (next) startTimer(restSec(e.r), next); else { stopTimer(); S.open = ''; }
    }
    go('log');
    if (S.open !== e.id) document.querySelector('li.open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
});

/* ── history ─────────────────────────────────────────────────────────────── */
function renderHist() {
  const L = list().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const byDate = {}; for (const s of L) (byDate[s.date] = byDate[s.date] || []).push(s);
  const today = ymd(new Date()), m0 = monday(new Date());
  const q = (f) => (f <= 0 ? '' : f < 0.34 ? 'q1' : f < 0.67 ? 'q2' : f < 1 ? 'q3' : 'q4');
  let rows = '';
  for (let k = 0; k < 8; k++) {
    const ws = addDays(m0, -7 * k);
    rows += `<tr><td class="lab">${esc(short(ymd(ws)))}</td>` + DAYS.map((d) => {
      const date = ymd(addDays(ws, OFFSET[d.k] ?? 0)), ss = byDate[date] || [], s = ss.sort((a, b) => done(b) - done(a))[0];
      const now = date === today ? ' now' : '';
      if (!s) return `<td><span class="c${now}" role="img" aria-label="${esc(nice(date))}: nothing logged"></span></td>`;
      const tot = planned(s), dn = done(s), lab = `${nice(s.date)}: ${DAY[s.day]?.n || s.day}, ${dn} of ${tot} sets`;
      return `<td><button type="button" class="${q(tot ? dn / tot : 0) || ''}${now}" data-s="${esc(s.sid)}" aria-label="${esc(lab)}" title="${esc(lab)}"></button></td>`;
    }).join('') + '</tr>';
  }
  $('v-hist').innerHTML = `<div class="vhead"><h2>History</h2>${L.length ? '<button type="button" class="btn" id="csv">Copy as CSV</button>' : ''}</div>
    <div class="sec"><div><h3>Last 8 weeks</h3><p>Each square is a training day. Brighter means more of its sets done.</p></div></div>
    <div class="box cal"><table><thead><tr><th class="w"><span class="vh">Week of</span></th>${DAYS.map((d) => `<th scope="col">${esc(d.d)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
      <div class="scale" aria-hidden="true"><span>Fewer sets</span><i class="q1"></i><i class="q2"></i><i class="q3"></i><i class="q4"></i><span>All sets</span></div></div>
    <div class="sec"><div><h3>Sessions</h3><p>${L.length} logged</p></div></div>
    ${L.length ? `<div class="box"><ul class="sess">${L.map((s) => { const d = DAY[s.day]; return d ? `<li><button type="button" data-s="${esc(s.sid)}"><b>${esc(nice(s.date))}</b><span class="v">${fmt(vol(s))} lb</span><small>${esc(d.n)}, week ${esc(s.week)}</small><small class="r">${done(s)} of ${planned(s)} sets</small></button></li>` : ''; }).join('')}</ul></div>`
    : '<div class="box empty"><p>Nothing logged yet. Your sessions show up here after your first set.</p><button type="button" class="btn" data-go="log">Start today’s workout</button></div>'}
    <div id="csvout"></div>`;
}
$('v-hist').addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.go) { go(b.dataset.go); return; }
  if (b.id === 'csv') {
    const rows = [['date', 'week', 'day', 'exercise', 'set', 'weight_lb', 'reps', 'done']];
    for (const s of list().sort((a, b) => (a.date < b.date ? -1 : 1))) for (const k in s.sets || {}) (s.sets[k] || []).forEach((x, i) => { if (hasData(x)) rows.push([s.date, s.week, DAY[s.day]?.n || s.day, EX[k]?.n || k, i + 1, x.w ?? '', x.r ?? '', x.d ? 1 : 0]); });
    const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? '"' + String(c).replace(/"/g, '""') + '"' : c)).join(',')).join('\n');
    const show = () => { $('csvout').innerHTML = '<label class="vh" for="csvbox">CSV of every set</label><textarea id="csvbox" readonly></textarea>'; $('csvbox').value = csv; $('csvbox').select(); };
    try { navigator.clipboard.writeText(csv).then(() => { b.textContent = 'Copied ' + (rows.length - 1) + ' sets'; }, show); } catch (e) { show(); }
    return;
  }
  const s = S.sessions[b.dataset.s]; if (s) { S.date = s.date; S.day = s.day; S.open = null; go('log'); }
});

/* ── progress ────────────────────────────────────────────────────────────── */
function liftPoints() {
  const pts = [];
  for (const s of list()) for (const x of s.sets?.[S.lift] || []) if (x?.w && x?.r) {
    const v = e1rm(x.w, x.r), p = pts.find((q) => q.date === s.date);
    if (!p) pts.push({ date: s.date, w: x.w, r: x.r, v }); else if (v > p.v) Object.assign(p, { w: x.w, r: x.r, v });
  }
  pts.sort((a, b) => (a.date < b.date ? -1 : 1));
  let m = 0; for (const p of pts) { p.best = p.v > m; if (p.best) m = p.v; }
  return pts;
}
function repRecords() {
  const all = []; for (const s of list()) for (const x of s.sets?.[S.lift] || []) if (x?.w && x?.r) all.push({ w: x.w, r: x.r, date: s.date });
  // one row per set; a set that's the record for several rep counts covers them all ("1–5")
  const out = [];
  for (let r = 1; r <= 12; r++) {
    let b = null; for (const x of all) if (x.r >= r && (!b || x.w > b.w || (x.w === b.w && x.date < b.date))) b = x;
    if (!b) break;
    const prev = out[out.length - 1];
    if (prev && prev.set === b) prev.to = r; else out.push({ from: r, to: r, set: b });
  }
  return out;
}
function weekPoints() {
  const m0 = monday(new Date()), out = [];
  for (let k = 7; k >= 0; k--) {
    const a = ymd(addDays(m0, -7 * k)), z = ymd(addDays(m0, -7 * k + 7));
    const ss = list().filter((s) => s.date >= a && s.date < z);
    const lower = ss.filter((s) => DAY[s.day]?.type === 'lower').reduce((t, s) => t + vol(s), 0);
    const upper = ss.filter((s) => DAY[s.day]?.type !== 'lower').reduce((t, s) => t + vol(s), 0);
    out.push({ start: a, lower, upper, v: lower + upper, n: ss.length, now: k === 0 });
  }
  return out;
}
function renderProg() {
  const opts = DAYS.map((d) => `<optgroup label="${esc(d.n)}">${d.ex.filter((e) => usesWeight(e) && e.eq !== 'added').map((e) => `<option value="${esc(e.id)}"${e.id === S.lift ? ' selected' : ''}>${esc(e.n)}</option>`).join('')}</optgroup>`).join('');
  const pts = liftPoints(), wk = weekPoints(), recs = repRecords(), name = EX[S.lift]?.n || 'this lift';
  const best = pts.length ? Math.max(...pts.map((p) => p.v)) : 0, ch = pts.length > 1 ? pts[pts.length - 1].v - pts[0].v : null;
  const heavy = recs[0]?.set;
  $('v-prog').innerHTML = `<div class="vhead"><h2>Progress</h2><label class="vh" for="lift">Lift</label><select class="lift" id="lift">${opts}</select></div>
    <div class="box figs">
      <div><b>${best ? fmt(best) : '–'}</b><span>best estimated 1RM, lb</span></div>
      <div><b class="${ch == null ? '' : ch >= 0 ? 'up' : 'down'}">${ch == null ? '–' : (ch >= 0 ? '+' : '−') + fmt(Math.abs(ch))}</b><span>since your first session, lb</span></div>
      <div><b>${heavy ? lb(heavy.w) : '–'}</b><span>heaviest weight lifted, lb</span></div>
    </div>
    <div class="sec"><div><h3>Estimated 1RM</h3><p>${esc(name)}, best set each session, by the Epley formula.</p></div>${pts.length ? `<button type="button" class="linkbtn" data-t="lift">${S.table.lift ? 'Show chart' : 'Show table'}</button>` : ''}</div>
    <div class="box" id="c-lift"></div>
    <div class="sec"><div><h3>Rep records</h3><p>The heaviest weight you’ve lifted for at least that many reps.</p></div></div>
    <div class="box">${recs.length ? `<table class="tbl"><thead><tr><th>Reps</th><th class="n">Weight, lb</th><th class="n">Set</th><th class="n">Date</th></tr></thead><tbody>${recs.map((x) => `<tr><td>${x.from === x.to ? x.from : x.from + '–' + x.to}</td><td class="n">${lb(x.set.w)}</td><td class="n d">${lb(x.set.w)}×${x.set.r}</td><td class="n d">${esc(short(x.set.date))}</td></tr>`).join('')}</tbody></table>` : `<div class="empty"><p>No sets of ${esc(name)} logged yet.</p></div>`}</div>
    <div class="sec"><div><h3>Weekly volume</h3><p>Weight × reps across all lifts, Monday to Sunday.</p></div><button type="button" class="linkbtn" data-t="week">${S.table.week ? 'Show chart' : 'Show table'}</button></div>
    <div class="box" id="c-week"></div>`;
  HIDERS = []; drawLift(pts); drawWeeks(wk);
}
$('v-prog').addEventListener('change', (ev) => { if (ev.target.id === 'lift') { S.lift = ev.target.value; renderProg(); } });
$('v-prog').addEventListener('click', (ev) => { const b = ev.target.closest('[data-t]'); if (b) { S.table[b.dataset.t] = !S.table[b.dataset.t]; renderProg(); } });

function niceTicks(lo, hi, n = 4) {
  if (hi <= lo) hi = lo + 1;
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const a = Math.floor(lo / step) * step, z = Math.ceil(hi / step) * step, t = [];
  for (let v = a; v <= z + step / 2; v += step) t.push(+v.toFixed(6));
  return t;
}
const svg = (w, h, title, body) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img"><title>${esc(title)}</title>${body}</svg>`;

// one tooltip per plot; follows a finger or the mouse along x.
// A tap outside every plot hides them (one document listener for all).
let HIDERS = [];
document.addEventListener('pointerdown', (ev) => { for (const [el, hide] of HIDERS) if (!el.contains(ev.target)) hide(); });
function hover(el, xs, html, mark) {
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; el.appendChild(tip);
  const at = (cx) => { let k = 0; for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - cx) < Math.abs(xs[k] - cx)) k = i; return k; };
  const show = (ev) => {
    const r = el.getBoundingClientRect(), sv = el.querySelector('svg').getBoundingClientRect(), k = at(ev.clientX - sv.left);
    tip.innerHTML = html(k); tip.hidden = false; mark(k);
    const half = tip.offsetWidth / 2, x = xs[k] + (sv.left - r.left);
    tip.style.left = Math.min(Math.max(x, half + 4), r.width - half - 4) + 'px';
  };
  const hide = () => { tip.hidden = true; mark(-1); };
  el.addEventListener('pointerdown', show); el.addEventListener('pointermove', show);
  el.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') hide(); });
  HIDERS.push([el, hide]);
}

function drawLift(pts) {
  const box = $('c-lift'); if (!box) return;
  if (!pts.length) { box.innerHTML = `<div class="empty"><p>No sets of ${esc(EX[S.lift]?.n || 'this lift')} logged yet.</p></div>`; return; }
  if (S.table.lift) {
    box.innerHTML = `<table class="tbl"><thead><tr><th>Date</th><th class="n">Best set</th><th class="n">Est. 1RM, lb</th></tr></thead><tbody>${pts.slice().reverse().map((p) => `<tr><td>${esc(nice(p.date))}${p.best && pts.length > 1 ? ' <span class="muted">(new best)</span>' : ''}</td><td class="n d">${lb(p.w)}×${esc(p.r)}</td><td class="n">${fmt(p.v)}</td></tr>`).join('')}</tbody></table>`;
    return;
  }
  box.innerHTML = '<div class="plot"></div><div class="key"><span><i class="k-best"></i>New best</span><span><i class="k-dot"></i>Session</span></div>';
  const el = box.querySelector('.plot');
  const W = Math.max(280, el.clientWidth - 20), H = 210, L = 38, R = 14, T = 22, B = 24;
  const vs = pts.map((p) => p.v), ticks = niceTicks(Math.min(...vs) * 0.96, Math.max(...vs) * 1.03);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1], y = (v) => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
  const t0 = parse(pts[0].date).getTime(), t1 = parse(pts[pts.length - 1].date).getTime();
  const x = (d) => (pts.length === 1 ? (L + W - R) / 2 : L + (W - L - R) * ((parse(d).getTime() - t0) / (t1 - t0)));
  const xs = pts.map((p) => x(p.date)), last = pts[pts.length - 1];
  const grid = ticks.map((t) => `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`).join('');
  const xl = (pts.length > 1 ? [pts[0], last] : [last]).map((p, i, a) => `<text x="${x(p.date)}" y="${H - 4}" text-anchor="${a.length === 1 ? 'middle' : i ? 'end' : 'start'}">${esc(short(p.date))}</text>`).join('');
  const path = pts.map((p, i) => (i ? 'L' : 'M') + x(p.date).toFixed(1) + ' ' + y(p.v).toFixed(1)).join('');
  el.innerHTML = svg(W, H, `${EX[S.lift]?.n || ''} estimated 1RM by session`, `${grid}${xl}<line class="xh" id="lx" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>
    <path class="line" d="${path}"/>${pts.map((p) => `<circle class="dot${p.best ? ' best' : ''}" cx="${x(p.date)}" cy="${y(p.v)}" r="4"/>`).join('')}
    <text class="lab" x="${Math.min(x(last.date), W - R)}" y="${y(last.v) - 11}" text-anchor="${pts.length > 1 ? 'end' : 'middle'}">${fmt(last.v)}</text>`);
  const dots = el.querySelectorAll('.dot'), lx = el.querySelector('#lx');
  hover(el, xs, (k) => `<b>${fmt(pts[k].v)} lb</b>${esc(nice(pts[k].date))}, best set ${lb(pts[k].w)}×${esc(pts[k].r)}${pts[k].best && k ? ', a new best' : ''}`, (k) => {
    dots.forEach((d, i) => d.setAttribute('r', i === k ? 6 : 4));
    if (k < 0) lx.setAttribute('visibility', 'hidden'); else { lx.setAttribute('x1', xs[k]); lx.setAttribute('x2', xs[k]); lx.setAttribute('visibility', 'visible'); }
  });
}

function drawWeeks(wk) {
  const box = $('c-week'); if (!box) return;
  if (S.table.week) {
    box.innerHTML = `<table class="tbl"><thead><tr><th>Week of</th><th class="n">Lower, lb</th><th class="n">Upper, lb</th><th class="n">Total, lb</th></tr></thead><tbody>${wk.slice().reverse().map((p) => `<tr><td>${esc(short(p.start))}${p.now ? ' <span class="muted">(this week)</span>' : ''}</td><td class="n d">${fmt(p.lower)}</td><td class="n d">${fmt(p.upper)}</td><td class="n">${fmt(p.v)}</td></tr>`).join('')}</tbody></table>`;
    return;
  }
  box.innerHTML = '<div class="plot"></div><div class="key"><span><i class="k-lower"></i>Lower days</span><span><i class="k-upper"></i>Upper days</span></div>';
  const el = box.querySelector('.plot');
  const W = Math.max(280, el.clientWidth - 20), H = 190, L = 40, R = 4, T = 12, B = 24;
  const ticks = niceTicks(0, Math.max(1000, ...wk.map((p) => p.v)), 3), top = ticks[ticks.length - 1];
  const y = (v) => T + (H - T - B) * (1 - v / top), band = (W - L - R) / wk.length, bw = Math.max(8, Math.min(34, band - 10));
  const cx = (i) => L + band * i + band / 2, every = band < 44 ? 2 : 1;
  const grid = ticks.map((t) => `<line class="${t ? 'gl' : 'base'}" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${t >= 1000 ? fmt(t / 1000) + 'k' : fmt(t)}</text>`).join('');
  // a segment with rounded top corners only when it's the top of its stack
  const seg = (x0, ya, yb, round, cls) => {
    const h = yb - ya; if (h <= 0) return '';
    const r = round ? Math.min(4, h, bw / 2) : 0;
    return `<path class="${cls}" d="M${x0} ${yb}V${ya + r}${r ? `Q${x0} ${ya} ${x0 + r} ${ya}` : ''}H${x0 + bw - r}${r ? `Q${x0 + bw} ${ya} ${x0 + bw} ${ya + r}` : ''}V${yb}Z"/>`;
  };
  const cols = wk.map((p, i) => {
    const x0 = cx(i) - bw / 2, yl = y(p.lower), yt = y(p.v);
    const lowerSeg = seg(x0, yl, y(0), !p.upper, 'b-lower');
    const upperSeg = p.upper ? seg(x0, yt, yl - (p.lower ? 2 : 0), true, 'b-upper') : '';
    return `<g class="col">${lowerSeg}${upperSeg}</g>`;
  }).join('');
  const xl = wk.map((p, i) => ((wk.length - 1 - i) % every ? '' : `<text x="${cx(i)}" y="${H - 4}" text-anchor="middle">${p.now ? 'This wk' : esc(short(p.start))}</text>`)).join('');
  el.innerHTML = svg(W, H, 'Weekly volume, last 8 weeks, lower and upper days', `${grid}${cols}${xl}`);
  const colEls = [...el.querySelectorAll('.col')];
  hover(el, wk.map((_, i) => cx(i)), (k) => `<b>${fmt(wk[k].v)} lb</b>Week of ${esc(short(wk[k].start))}<br>Lower ${fmt(wk[k].lower)}, upper ${fmt(wk[k].upper)}`, (k) => {
    colEls.forEach((g, i) => { g.style.opacity = k < 0 || i === k ? '' : '.4'; });
  });
}
let rz = 0;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.view === 'prog') renderProg(); }, 150); });

/* ── plan ────────────────────────────────────────────────────────────────── */
function renderPlan() {
  const rest = P.rest;
  $('v-plan').innerHTML = `<div class="vhead"><h2>${esc(P.name || 'Program')}</h2></div>
    ${(P.rules || []).length ? `<ul class="box rules">${P.rules.map((r) => `<li><b>${esc(r.title)}.</b> ${esc(r.text)}</li>`).join('')}</ul>` : ''}
    ${DAYS.map((d) => `<section class="pday ${d.type}"><header><h3>${esc(d.n)}</h3><span><i></i>${esc(WEEKDAY[d.k] || d.d)}, ${esc(lowerFirst(d.f))}</span></header>
      ${d.ex.map((e, k) => `<div class="prow"><span class="no">${k + 1}</span><div>${esc(e.n)}<small>${esc(e.c)}</small></div><div class="t">${esc(e.t)}<small>rest ${esc(e.r)}</small></div></div>`).join('')}</section>`).join('')}
    ${rest ? `<section class="pday"><header><h3>${esc(rest.name)}</h3><span>${esc(WEEKDAY[rest.day] || rest.label)}</span></header><div class="prow"><span></span><div>${esc(rest.note)}</div><span></span></div></section>` : ''}`;
}

/* ── navigation ──────────────────────────────────────────────────────────── */
function go(v) {
  S.view = v;
  for (const b of $('tabs').children) { if (b.dataset.v === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  for (const k of ['log', 'hist', 'prog', 'plan']) $('v-' + k).hidden = k !== v;
  renderHead();
  ({ log: renderLog, hist: renderHist, prog: renderProg, plan: renderPlan })[v]();
}
$('tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b && P) { go(b.dataset.v); window.scrollTo(0, 0); } });
$('days').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) { S.day = b.dataset.d; S.open = null; S.cur = {}; S.draft = {}; go('log'); } });
$('week').addEventListener('change', (ev) => {
  if (!S.ready) { renderHead(); return; } const k = +ev.target.value;
  S.settings = { kind: 'settings', start: ymd(addDays(monday(parse(S.date)), -(k - 1) * 7)) }; write('settings', { ...S.settings });
  const s = S.sessions[sid()]; if (s) { s.week = k; queueSave(s.sid); }
  S.draft = {}; go(S.view);
});
$('date').addEventListener('change', (ev) => { if (ev.target.value) { S.date = ev.target.value; S.open = null; S.cur = {}; S.draft = {}; go('log'); } });

/* ── rest timer ──────────────────────────────────────────────────────────── */
let tEnd = 0, tLen = 0, tInt = 0, ac = null, tHide = 0;
function beep() {
  try { navigator.vibrate?.([180, 80, 180]); } catch (e) { /* no vibration */ }
  try { if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.value = 0.15; o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.35); } catch (e) { /* no audio */ }
}
function startTimer(sec, label) {
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume?.(); } catch (e) { /* no audio */ }
  clearTimeout(tHide); tLen = sec; tEnd = Date.now() + sec * 1e3;
  $('timer').hidden = false; $('timer').classList.remove('done'); $('tlbl').textContent = label ? 'Rest. ' + label : 'Rest';
  $('tskip').textContent = 'Skip'; clearInterval(tInt); tInt = setInterval(tick, 250); tick();
}
function stopTimer() { clearInterval(tInt); clearTimeout(tHide); $('timer').hidden = true; }
function tick() {
  const l = Math.max(0, Math.ceil((tEnd - Date.now()) / 1e3));
  $('tt').textContent = Math.floor(l / 60) + ':' + pad(l % 60); $('tbar').style.transform = `scaleX(${tLen ? l / tLen : 0})`;
  if (l <= 0) {
    clearInterval(tInt); $('timer').classList.add('done'); $('tt').textContent = 'Go';
    $('tlbl').textContent = $('tlbl').textContent.replace(/^Rest\.? ?/, 'Rest’s up. '); $('tskip').textContent = 'Close'; beep();
    tHide = setTimeout(stopTimer, 60000);
  }
}
$('tplus').addEventListener('click', () => { if ($('timer').classList.contains('done')) startTimer(30, $('tlbl').textContent.replace(/^Rest’s up\. ?/, '')); else { tEnd += 3e4; tLen += 30; tick(); } });
$('tskip').addEventListener('click', stopTimer);

/* ── boot ────────────────────────────────────────────────────────────────── */
function refresh() {
  if (S.view === 'log') { const a = document.activeElement; if (a && $('v-log').contains(a) && a.matches('input,textarea')) return; renderHead(); renderLog(); }
  else go(S.view);
}
function useLocal(msg) { if (S.ready) return; S.local = true; loadLocal(); S.ready = true; status(msg); refresh(); }
async function connect() {
  const to = setTimeout(() => useLocal('Couldn’t reach your saved log, so entries save on this device for now.'), 10000);
  try {
    const db = await window.claude?.use?.('db'), user = await window.claude?.use?.('user');
    const uid = db && user ? await user.id() : null;
    if (!db || !uid) { clearTimeout(to); useLocal(window.claude ? 'Saving on this device only. Open it signed in to claude.ai to sync.' : 'Your log is saved on this device.'); return; }
    S.db = db; S.col = 'data/users/' + uid; let first = true;
    db.collection(S.col).onSnapshot((snap) => {
      const seen = new Set();
      for (const d of snap.docs) {
        const x = d.data(); const id = d.id || x.sid || (x.kind === 'settings' ? 'settings' : null); if (!id) continue; seen.add(id);
        if (id === 'settings') { if (!S.dirty.settings) S.settings = { ...x }; continue; }
        if (!S.dirty[id] && !S.pend[id]) S.sessions[id] = JSON.parse(JSON.stringify(x));
      }
      for (const id in S.sessions) if (!seen.has(id) && !S.dirty[id] && !S.pend[id] && S.ready && !snap.metadata?.fromCache) delete S.sessions[id];
      if (!S.ready && (!snap.metadata?.fromCache || first === false)) { clearTimeout(to); S.ready = true; status('Synced to your account'); }
      first = false; refresh();
    }, () => { clearTimeout(to); useLocal('Couldn’t load your saved log, so entries save on this device for now.'); });
  } catch (e) { clearTimeout(to); useLocal('Saving on this device only.'); }
}

async function start() {
  try {
    const res = await fetch('program.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    loadProgram(await res.json());
  } catch (e) {
    document.querySelector('.head').hidden = true;
    status(location.protocol === 'file:'
      ? 'The program can’t load from a file. Serve this folder instead: run python3 -m http.server 8000 in it and open localhost:8000.'
      : 'Couldn’t load program.json (' + e.message + '). Check that the file is next to index.html and is valid JSON.', true);
    return;
  }
  const t = todayKey(); S.day = DAY[t] ? t : DAYS[0].k;
  if (!EX[S.lift]) S.lift = DAYS.flatMap((d) => d.ex).find((e) => usesWeight(e))?.id || S.lift;
  go('log'); connect();
  // ask the browser not to clear the log when the phone runs low on space
  try { navigator.storage?.persist?.(); } catch (e) { /* not supported */ }
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
start();
