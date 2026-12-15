/* RangaSwang Next: the game.
   Every hole is one question. Every guess is a shot: too low lands short, too high lands long, and the
   closer you are, the closer the ball finishes to the pin. Keep hitting until you hole out. */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const store = {
  get(k, d){ try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch(e){ return d; } },
  set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }
};
const ordinal = n => { const s = ['th','st','nd','rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const fmtN = n => Number(n).toLocaleString('en-US');

/* ---------- settings and saved data ---------- */
const CFG = Object.assign({siteUrl:'', launch:'2026-10-26', supabaseUrl:'', supabaseKey:''}, window.RS_CONFIG || {});
const SITE = (CFG.siteUrl || location.origin).replace(/\/$/, '');
const PLAY_URL = SITE + '/';
const KEY = 'rangaswang.next.v1', CLASSIC_KEY = 'rangaswang.site.v1';
const classic = store.get(CLASSIC_KEY, {});
const save = Object.assign({rounds:{}, muted:false, name:'', device:'', mulligans:0, frozen:[], milestones:[], outfit:'clubhouse', howto:false}, store.get(KEY, {}));
if (!save.device) save.device = classic.device || ((window.crypto && crypto.randomUUID) ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
if (!save.name && classic.name) save.name = classic.name;
if (classic.muted && save.muted === false && !store.get(KEY, null)) save.muted = true;
const persist = () => store.set(KEY, save);
persist();

function dkey(d){ return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function addDays(key, n){ const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
function dayDiff(a, b){ const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5); }
const TODAY = dkey(new Date()), TOMORROW = addDays(TODAY, 1);
const NO = dayDiff(CFG.launch, TODAY) + 1;

/* ---------- zones ---------- */
// Numbers: how far off, as a ratio. Years: how many years off.
// The cup is a little forgiving (within 3%, or a year either side), like a gimme, so a guess that's
// basically right drops. The green is where you finish the job.
const NZ = {cup:Math.log(1.03), green:Math.log(1.10), fairway:Math.log(1.35), rough:Math.log(2)};
const YZ = {cup:1, green:3, fairway:10, rough:30};
const ZONES = ['cup', 'green', 'fairway', 'rough', 'water'];
const ZNAME = {cup:'In the cup', green:'Green', fairway:'Fairway', rough:'Rough', water:'Water'};
const ZEMO = {cup:'⛳', green:'🟩', fairway:'🟨', rough:'🟧', water:'🟦'};
function errOf(it, g){ return it.type === 'year' ? g - it.a : (g <= 0 ? -50 : Math.log(g / it.a)); }
function judge(it, g){
  const err = errOf(it, g), e = Math.abs(err), Z = it.type === 'year' ? YZ : NZ;
  const dir = err > 0 ? 1 : -1;
  let zone = 'water', lo = 0, hi = 1;
  if (it.type === 'year'){
    if (e <= Z.cup) zone = 'cup';
    else if (e <= Z.green){ zone = 'green'; lo = Z.cup + 1; hi = Z.green; }
    else if (e <= Z.fairway){ zone = 'fairway'; lo = Z.green + 1; hi = Z.fairway; }
    else if (e <= Z.rough){ zone = 'rough'; lo = Z.fairway + 1; hi = Z.rough; }
  } else {
    if (e <= Z.cup) zone = 'cup';
    else if (e <= Z.green){ zone = 'green'; lo = Z.cup; hi = Z.green; }
    else if (e <= Z.fairway){ zone = 'fairway'; lo = Z.green; hi = Z.fairway; }
    else if (e <= Z.rough){ zone = 'rough'; lo = Z.fairway; hi = Z.rough; }
  }
  // where in the zone it finished, in thirds, so a near miss looks like one
  const raw = zone === 'cup' || zone === 'water' ? .5 : clamp((e - lo) / Math.max(1e-9, hi - lo), 0, 1);
  const f = raw < 1/3 ? .2 : raw < 2/3 ? .5 : .8;
  return {g, err, zone, dir, f};
}
const legend = it => it.type === 'year'
  ? {green:'within 3 years', fairway:'within 10 years', rough:'within 30 years', water:'more than 30 years off', cup:'within a year'}
  : {green:'within 10%', fairway:'within 35%', rough:'within double or half', water:'more than double or half', cup:'within 3%'};

const HNAME = {'-4':'Condor', '-3':'Albatross', '-2':'Eagle', '-1':'Birdie', '0':'Par', '1':'Bogey', '2':'Double bogey', '3':'Triple bogey'};
const holeName = h => !h.holed ? 'Picked up' : h.shots.length === 1 ? 'Hole-in-one' : HNAME[clamp(h.shots.length - h.par, -4, 3)];
const holeScore = h => h.holed ? h.shots.length : h.par + 3;
const toParTxt = d => d === 0 ? 'E' : (d < 0 ? '−' + (-d) : '+' + d);
const toParWords = d => d === 0 ? 'Even par' : `${Math.abs(d)} ${d < 0 ? 'under' : 'over'} par`;

/* ---------- Rusty's wardrobe: earned with your streak ---------- */
const OUTFITS = [
  {id:'clubhouse', name:'Clubhouse', at:0, p:{vest:'#EFE8D5', vestD:'#D6CDB3', check:'#1E4A34', shirt:'#16181B', pant:'#6A7350', pantD:'#545B3D', hat:'#D5C39B', hatD:'#AE9A70'}},
  {id:'sunday', name:'Sunday Red', at:3, p:{vest:'#C8102E', vestD:'#9E0C23', check:'#16181B', shirt:'#16181B', pant:'#26272B', pantD:'#16171A', hat:'#16181B', hatD:'#000000'}},
  {id:'azalea', name:'Azalea', at:7, p:{vest:'#F4B6C8', vestD:'#DB93A9', check:'#2F6B3E', shirt:'#F7F4EC', pant:'#E9E1CF', pantD:'#CFC4AC', hat:'#2F6B3E', hatD:'#204C2B'}},
  {id:'links', name:'Links Plaid', at:14, p:{vest:'#2E4A7A', vestD:'#22375C', check:'#E9C46A', shirt:'#F2EFE6', pant:'#C9B48A', pantD:'#AD9970', hat:'#2E4A7A', hatD:'#22375C'}},
  {id:'jacket', name:"Champion's Jacket", at:30, p:{vest:'#1F6B3A', vestD:'#17532D', check:'#F2C230', shirt:'#F6F3EA', pant:'#E6DFCC', pantD:'#CBC2AB', hat:'#F6F3EA', hatD:'#D6D0BF'}},
  {id:'midnight', name:'Midnight', at:50, p:{vest:'#1B1D22', vestD:'#0E0F12', check:'#C9A13A', shirt:'#0E0F12', pant:'#1B1D22', pantD:'#0E0F12', hat:'#1B1D22', hatD:'#C9A13A'}},
  {id:'gold', name:'Gold Standard', at:100, p:{vest:'#D4AF37', vestD:'#B08F25', check:'#16181B', shirt:'#16181B', pant:'#F3EBD3', pantD:'#D9CFB2', hat:'#D4AF37', hatD:'#B08F25'}}
];
const MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365];

/* ---------- streak and mulligans ---------- */
function playedDays(){
  const s = new Set(Object.values(save.rounds).filter(r => r && r.done).map(r => r.day));
  Object.values(classic.rounds || {}).forEach(r => { if (r && r.done && r.day) s.add(r.day); });
  return s;
}
function coveredDays(){ const s = playedDays(); save.frozen.forEach(d => s.add(d)); return s; }
function streakNow(){
  const c = coveredDays();
  let k = c.has(TODAY) ? TODAY : addDays(TODAY, -1), n = 0;
  while (c.has(k)){ n++; k = addDays(k, -1); }
  return n;
}
// On open: if you missed days since your last round, spend mulligans to cover them.
const notices = [];
function applyMulligans(){
  const c = coveredDays();
  if (c.has(TODAY) || c.has(addDays(TODAY, -1))) return;
  const past = [...c].filter(d => d < TODAY).sort();
  if (!past.length) return;
  const lastDay = past[past.length - 1], gap = dayDiff(lastDay, TODAY) - 1;
  if (gap < 1) return;
  let run = 0, k = lastDay; while (c.has(k)){ run++; k = addDays(k, -1); }
  if (gap <= save.mulligans){
    for (let i = 1; i <= gap; i++) save.frozen.push(addDays(lastDay, i));
    save.mulligans -= gap; persist();
    notices.push(`You missed ${gap === 1 ? 'a day' : gap + ' days'}, so ${gap === 1 ? 'a mulligan' : gap + ' mulligans'} kept your ${run}-day streak alive.`);
  } else if (run >= 2){
    notices.push(`Your ${run}-day streak ended. Start a new one today.`);
  }
}

/* ---------- content ---------- */
async function getJSON(path){ try { const r = await fetch(path, {cache:'no-cache'}); return r.ok ? await r.json() : null; } catch(e){ return null; } }
const okHole = q => q && q.id && q.q && Number.isFinite(Number(q.a)) && [3, 4, 5].includes(Number(q.par));
const toHole = q => ({id:String(q.id), cat:String(q.cat || 'pop'), q:String(q.q), a:Math.round(Number(q.a)), type:q.type === 'year' ? 'year' : 'number',
  unit:String(q.unit || ''), fact:String(q.fact || ''), par:Number(q.par)});
async function loadCourse(key){
  const raw = await getJSON(`content/courses/days/${key}.json`);
  if (raw && Array.isArray(raw.holes) && raw.holes.filter(okHole).length >= 3)
    return {theme:String(raw.theme || ''), holes:raw.holes.filter(okHole).slice(0, 3).map(toHole)};
  return null;
}
async function fallbackCourse(key){
  const raw = await getJSON('content/courses/reserve.json');
  const list = (raw && Array.isArray(raw.holes) ? raw.holes : []).filter(okHole).map(toHole);
  if (list.length < 3) return null;
  const start = (dayDiff('2026-01-01', key) * 3) % list.length;
  return {theme:'Reserve Course', holes:[0, 1, 2].map(i => list[(start + i) % list.length])};
}
const CATS = {history:['📜','History'], pop:['🎬','Pop culture'], news:['🗞️','In the news'], geo:['🌎','Geography'], sports:['🏅','Sports']};

/* ---------- live stats (Supabase). Fails quietly: the game never waits on it ---------- */
const STATS = {
  on: !!(CFG.supabaseUrl && CFG.supabaseKey),
  async rpc(fn, body){
    if (!this.on) return null;
    const h = {'Content-Type':'application/json', apikey:CFG.supabaseKey};
    if (!/^sb_/.test(CFG.supabaseKey)) h.Authorization = 'Bearer ' + CFG.supabaseKey;
    try {
      const r = await fetch(CFG.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {method:'POST', headers:h, body:JSON.stringify(body)});
      if (!r.ok) return null;
      const t = await r.text();
      return t ? JSON.parse(t) : null;
    } catch(e){ return null; }
  }
};

/* ---------- a friend's challenge link: ?vs=435-1130-Tom ---------- */
const VS = (() => {
  const m = /^(\d)(\d)(\d)-(\d{2})(\d{2})(?:-(.{1,18}))?$/.exec(new URLSearchParams(location.search).get('vs') || '');
  if (!m) return null;
  const [, a, b, c, mm, dd, name] = m;
  if (`${mm}${dd}` !== TODAY.slice(5, 7) + TODAY.slice(8, 10)) return null;
  const who = (name || '').replace(/[^A-Za-z0-9 ._'-]/g, '').trim();
  return {strokes:[+a, +b, +c], total:+a + +b + +c, name: who && who !== 'Rookie' ? who : 'Your friend'};
})();

/* ---------- DOM ---------- */
const qcard = $('#qcard'), cast = $('#cast'), intro = $('#intro'), finalEl = $('#final');
const ansIn = $('#ans'), swingBtn = $('#swingBtn');
function showOnly(el){ [qcard, cast, intro, finalEl].forEach(x => x.hidden = x !== el); requestAnimationFrame(measureDock); }
function toast(msg){ const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => t.hidden = true, 2600); }
function measureDock(){
  const vis = [...$('#dock').children].find(el => !el.hidden);
  Scene.setInset(vis ? vis.offsetHeight + 16 : 0);
}
new ResizeObserver(measureDock).observe($('#dock'));
[...$('#dock').children].forEach(el => new ResizeObserver(measureDock).observe(el));

const muteBtn = $('#muteBtn');
function paintMute(){
  muteBtn.innerHTML = save.muted
    ? '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19.5 6a8.5 8.5 0 0 1 0 12"/></svg>';
  muteBtn.setAttribute('aria-label', save.muted ? 'Sound off. Turn sound on' : 'Sound on. Turn sound off');
  Scene.setMuted(save.muted);
}
muteBtn.addEventListener('click', () => { save.muted = !save.muted; persist(); paintMute(); if (!save.muted){ Scene.unlock(); Scene.sfx('tick'); } });

/* ---------- state ---------- */
const state = {course:null, tomorrow:null, round:null, phase:'intro', busy:false, crowd:{}, board:undefined, tour:undefined};
const R = () => state.round;
const curHole = () => R().holes[R().h];
const curItem = () => state.course.holes[R().h];
function newRound(){
  return {day:TODAY, no:NO, h:0, done:false, submitted:false, holes: state.course.holes.map(it => ({id:it.id, par:it.par, shots:[], done:false, holed:false}))};
}
function saveRound(){ save.rounds[TODAY] = R(); persist(); }
const roundToPar = r => r.holes.reduce((a, h) => a + (h.done ? holeScore(h) - h.par : 0), 0);
const roundStrokes = r => r.holes.reduce((a, h) => a + (h.done ? holeScore(h) : h.shots.length), 0);
const coursePar = () => state.course.holes.reduce((a, h) => a + h.par, 0);

function paintBar(){
  $('#noLbl').textContent = NO >= 1 ? `No. ${NO}` : 'Preview';
  const st = streakNow(), sl = $('#streakLbl');
  sl.hidden = st < 1; sl.textContent = `🔥 ${st}`; sl.title = `${st}-day streak`;
  const sc = $('#scoreLbl'); sc.className = 'score';
  if (!state.course){ sc.textContent = ''; return; }
  const r = R();
  if (!r || (!r.done && !r.holes[0].shots.length)){ sc.textContent = `Par ${coursePar()}`; return; }
  const d = roundToPar(r), thru = r.holes.filter(h => h.done).length;
  if (thru) sc.classList.add(d < 0 ? 'under' : d > 0 ? 'over' : 'e');
  sc.textContent = r.done ? `Final ${toParTxt(d)}` : thru ? `${toParTxt(d)} thru ${thru}` : `Hole ${r.h + 1}`;
}

/* ---------- intro ---------- */
function zoneLegendHTML(){
  const L = legend({type:'number'}), Y = legend({type:'year'});
  return `<ul class="zones">
    ${['cup', 'green', 'fairway', 'rough', 'water'].map(z => `<li><span class="zc z-${z}">${z === 'cup' ? '⛳ Cup' : ZNAME[z]}</span><span>${L[z]}<i> · years: ${Y[z]}</i></span></li>`).join('')}
  </ul>`;
}
function howToHTML(open){
  return `<details class="howto"${open ? ' open' : ''}><summary>How to play</summary>
    <p>Every hole is one question with a number for an answer. <b>Your guess is your shot.</b> Guess too low and the ball lands <b>short</b> of the pin. Too high and it flies <b>long</b>. The closer your guess, the closer it finishes:</p>
    ${zoneLegendHTML()}
    <p>Use where it landed to aim your next guess, and keep swinging until you hole out. Fewer shots is better. A hole closes at triple bogey.</p>
    <p>Everyone plays the same three holes each day. A new course opens at midnight.</p>
  </details>`;
}
function courseCardHTML(course, r){
  return `<div class="holes">${course.holes.map((h, i) => {
    const hs = r && r.holes[i];
    const res = hs && hs.done ? `<em class="hr ${hs.holed && hs.shots.length < hs.par ? 'u' : !hs.holed || hs.shots.length > hs.par ? 'o' : ''}">${holeName(hs)}</em>` : '';
    return `<div class="hc"><small>Hole ${i + 1}</small><b>Par ${h.par}</b><span>${CATS[h.cat] ? CATS[h.cat][0] + ' ' + CATS[h.cat][1] : ''}</span>${res}</div>`;
  }).join('')}</div>`;
}
function renderIntro(){
  const r = R(), started = r && r.holes.some(h => h.shots.length);
  const date = new Date().toLocaleDateString('en-US', {weekday:'long', month:'long', day:'numeric'});
  const st = streakNow();
  const vs = VS ? `<div class="vs"><b>${esc(VS.name)} shot ${VS.total} today (${toParTxt(VS.total - coursePar())}).</b> Same three holes. Can you beat it?</div>` : '';
  const streakLine = st > 0 ? `<p class="streakline">🔥 <b>${st}-day streak.</b> ${save.mulligans ? `You have ${save.mulligans} ${save.mulligans === 1 ? 'mulligan' : 'mulligans'} to cover a missed day.` : 'Play today to keep it going.'}</p>` : '';
  intro.innerHTML = `
    <div class="eyebrow">${esc(date)}</div>
    <h1 class="title"><span class="wm" role="img" aria-label="RangaSwang">RANGA<i class="rmk" aria-hidden="true"></i>SWANG</span> <span class="tno">${NO >= 1 ? 'No. ' + NO : ''}</span></h1>
    ${notices.map(n => `<p class="notice">${esc(n)}</p>`).join('')}
    ${vs}
    <div class="theme"><small>Today's course</small><b>${esc(state.course.theme || 'Daily Course')}</b><span>Par ${coursePar()}</span></div>
    ${courseCardHTML(state.course, r)}
    ${streakLine}
    <p class="streakline" id="introClub" hidden></p>
    ${howToHTML(!save.howto)}
    <div class="stick"><button class="go big" id="teeBtn" type="button">${started ? `Resume on hole ${r.h + 1}` : 'Tee off'}</button>
    <a class="classic" href="classic/">Play the classic game</a></div>`;
  showOnly(intro);
  $('#teeBtn').addEventListener('click', () => {
    Scene.unlock();
    save.howto = true; persist();
    startHole(R().h);
  });
}

/* ---------- playing a hole ---------- */
function startHole(i){
  const r = R(); r.h = i; saveRound();
  const hs = curHole();
  Scene.setHole(i + 1, hs.shots, false);
  state.phase = 'aim';
  paintBar();
  showQuestion();
}
const fmtG = (it, v) => it.type === 'year' ? String(v) : fmtN(v);
function shotsHTML(it, hs){
  if (!hs.shots.length) return '';
  return hs.shots.map((s, i) => `<li class="z-${s.zone}"><i>${i + 1}</i><b>${fmtG(it, s.g)}</b><span>${s.zone === 'cup' ? 'Holed' : `${s.dir > 0 ? 'Long ▸' : '◂ Short'} · ${ZNAME[s.zone]}`}</span></li>`).join('');
}
// Plain-words feedback, with the size of the miss, so the next guess can be aimed.
function hintFor(it, s){
  const long = s.dir > 0, e = Math.abs(s.err), side = long ? 'long' : 'short';
  if (it.type === 'year'){
    const when = long ? 'too late' : 'too early', way = long ? 'earlier' : 'later';
    if (s.zone === 'water') return `Splash. More than 30 years ${when}. Go a lot ${way}.`;
    if (s.zone === 'rough') return `${long ? 'Long' : 'Short'}, in the rough: 11 to 30 years ${when}. Go ${way}.`;
    if (s.zone === 'fairway') return `${long ? 'Long' : 'Short'}, in the fairway: 4 to 10 years ${when}. A bit ${way}.`;
    if (s.zone === 'green') return `On the green: just 2 or 3 years ${when}. Knock it in.`;
    return '';
  }
  const way = long ? 'lower' : 'higher';
  if (s.zone === 'water') return `Splash. ${long ? 'Way long: the answer is less than half your guess' : 'Way short: the answer is more than double your guess'}.`;
  if (s.zone === 'rough') return `${long ? 'Long' : 'Short'}, in the rough: more than 35% off. Go ${way}.`;
  if (s.zone === 'fairway') return `${long ? 'Long' : 'Short'}, in the fairway: 10% to 35% off. A bit ${way}.`;
  if (s.zone === 'green') return e <= Math.log(1.05)
    ? `So close! On the green, less than 5% ${side}. Just a touch ${way}.`
    : `On the green, 5% to 10% ${side}. Nudge it ${way}.`;
  return '';
}
function forWhat(hs){
  const n = hs.shots.length + 1;
  if (n === 1) return 'for an ace';
  const d = n - hs.par;
  if (d > 3) return '';
  return 'for ' + (HNAME[clamp(d, -4, 3)] || '').toLowerCase();
}
function showQuestion(){
  const it = curItem(), hs = curHole(), n = hs.shots.length;
  $('#qHole').textContent = `Hole ${R().h + 1} · Par ${hs.par}`;
  $('#qCat').textContent = CATS[it.cat] ? `${CATS[it.cat][0]} ${CATS[it.cat][1]}` : '';
  const left = hs.par + 3 - n;
  $('#qFor').textContent = `Shot ${n + 1} · ${forWhat(hs)}${left === 1 ? ' · last swing' : ''}`;
  $('#qText').textContent = it.q;
  $('#qShots').innerHTML = shotsHTML(it, hs);
  $('#qShots').hidden = !n;
  const lastShot = hs.shots[n - 1];
  $('#qHint').textContent = lastShot ? hintFor(it, lastShot) : (R().h === 0 && !R().holes.some(h => h.done) && !save.played1 ? 'Type a guess and swing. Too low lands short, too high lands long.' : '');
  $('#qHint').className = 'hint' + (lastShot ? ' z-' + lastShot.zone : '');
  $('#qUnit').textContent = it.type === 'year' ? '' : it.unit;
  ansIn.value = ''; ansIn.placeholder = it.type === 'year' ? 'Year' : '0';
  swingBtn.disabled = true; swingBtn.textContent = 'Swing';
  qcard.classList.remove('flying');
  showOnly(qcard);
  if (matchMedia('(pointer: fine)').matches) setTimeout(() => { try { ansIn.focus({preventScroll:true}); } catch(e){} }, 60);
}
ansIn.addEventListener('input', () => {
  const clean = ansIn.value.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').slice(0, 9);
  const it = state.round && curItem();
  const want = it && it.type === 'year' ? clean.slice(0, 4) : (clean ? fmtN(Number(clean)) : '');
  if (ansIn.value !== want) ansIn.value = want;
  swingBtn.disabled = !clean || state.phase !== 'aim';
});
$('#ansForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = ansIn.value.replace(/[^\d]/g, '');
  if (!v || state.phase !== 'aim') return;
  takeShot(parseInt(v, 10));
});

function takeShot(g){
  const it = curItem(), hs = curHole(), r = R();
  const s = judge(it, g);
  hs.shots.push(s); save.played1 = true;
  const n = hs.shots.length;
  const holed = s.zone === 'cup', out = !holed && n >= hs.par + 3;
  if (holed || out){ hs.done = true; hs.holed = holed; }
  saveRound();
  STATS.rpc('next_record_shot', {p_day:TODAY, p_device:save.device, p_hole:r.h + 1, p_shot:n, p_guess:g, p_err:Math.round(s.err * 1e4) / 1e4, p_zone:s.zone});
  state.phase = 'flight';
  qcard.classList.add('flying'); swingBtn.disabled = true; swingBtn.textContent = '…';
  try { ansIn.blur(); } catch(e){}
  Scene.play({zone:s.zone, dir:s.dir, f:s.f, n}, () => {
    if (hs.done){ paintBar(); holeOver(); return; }
    Scene.walkToBall(s);
    state.phase = 'aim';
    paintBar();
    showQuestion();
  });
}
// Tap the course to skip the animation.
$('#stage').addEventListener('pointerdown', e => { if (e.target === $('#cv') && Scene.busy()) Scene.skip(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && Scene.busy()) Scene.skip();
  if ((e.key === 'Enter' || e.key === ' ') && !cast.hidden && document.activeElement !== $('#nextBtn') && $('#nextBtn')){ e.preventDefault(); $('#nextBtn').click(); }
});

/* ---------- end of a hole ---------- */
function holeOver(){
  const hs = curHole(), it = curItem(), r = R();
  state.phase = 'rest';
  const nm = holeName(hs), d = holeScore(hs) - hs.par;
  if (hs.holed && d < 0){ Scene.react('celebrate'); Scene.sfx('cheer'); }
  else if (hs.holed) Scene.react('shrug');
  else Scene.react('sulk');
  const lastHole = r.h === r.holes.length - 1;
  $('#cStrike').textContent = nm;
  $('#cStrike').className = 'strike ' + (!hs.holed ? 'o' : d < 0 ? 'u' : d > 0 ? 'o' : 'e') + (hs.shots.length === 1 && hs.holed ? ' ace' : '');
  $('#cMeta').textContent = `Hole ${r.h + 1} · Par ${hs.par} · ${holeScore(hs)} ${holeScore(hs) === 1 ? 'stroke' : 'strokes'}`;
  $('#cQ').textContent = it.q;
  $('#cAns').textContent = `${fmtG(it, it.a)}${it.type === 'year' ? '' : ' ' + it.unit}`;
  $('#cLine').textContent = hs.shots.map(s => ZEMO[s.zone]).join('') + (hs.holed ? '' : ' ✖');
  $('#cFact').textContent = it.fact;
  const lastG = hs.shots[hs.shots.length - 1];
  $('#cClose').hidden = !(hs.holed && lastG.g !== it.a);
  $('#cClose').textContent = hs.holed && lastG.g !== it.a ? `Your ${fmtG(it, lastG.g)} was close enough to drop.` : '';
  $('#cCrowd').innerHTML = STATS.on ? '<p class="small">Checking how everyone played this hole…</p>' : '';
  $('#nextBtn').textContent = lastHole ? 'See your scorecard' : `Hole ${r.h + 2} ▸`;
  showOnly(cast);
  setTimeout(() => { try { $('#nextBtn').focus({preventScroll:true}); } catch(e){} }, 80);
  if (STATS.on) loadCrowd(r.h);
}
$('#nextBtn').addEventListener('click', () => {
  const r = R();
  if (state.phase !== 'rest') return;
  if (r.h < r.holes.length - 1) startHole(r.h + 1);
  else finish();
});

/* how everyone played this hole */
async function loadCrowd(h){
  const data = await STATS.rpc('next_hole_crowd', {p_day:TODAY, p_hole:h + 1});
  state.crowd[h] = data || null;
  if (!cast.hidden && R().h === h) $('#cCrowd').innerHTML = crowdHTML(h);
  measureDock();
}
function crowdHTML(h){
  const data = state.crowd[h], hs = R().holes[h], it = state.course.holes[h];
  if (!data) return '';
  const n = data.n || 0;
  if (n < 3) return `<p class="small">You're one of the first to play this hole today. Check back tonight to see how everyone did.</p>`;
  const mine = Math.abs(hs.shots[0].err);
  const others = (data.tee || []).map(Number);
  const beat = others.filter(e => Math.abs(e) > mine + 1e-6).length;
  const pct = Math.round(100 * beat / Math.max(1, others.length - 1));
  const holedMap = data.holed || {};
  const parOrBetter = Object.entries(holedMap).filter(([k]) => +k <= hs.par).reduce((a, [, c]) => a + c, 0);
  const teeLine = pct >= 50 ? `Off the tee you were closer than <b>${clamp(pct, 0, 100)}%</b> of ${fmtN(n)} players.`
    : `Off the tee, <b>${clamp(100 - pct, 0, 100)}%</b> of ${fmtN(n)} players were closer than you.`;
  return `<p class="crowdline">${teeLine}${parOrBetter ? ` ${Math.round(100 * parOrBetter / n)}% made par or better.` : ''}</p>${teeChart(it, others, hs.shots[0])}`;
}
// Everyone's tee shots, drawn on the hole itself.
function teeChart(it, errs, me){
  const Wv = 320, Hv = 84, gy = 54, L = -132, Rr = 132, bins = 33, bw = (Rr - L) / bins;
  const X = x => (x - L) / (Rr - L) * Wv;
  const counts = new Array(bins).fill(0);
  errs.forEach(e => {
    const z = judge(it, it.type === 'year' ? it.a + e : it.a * Math.exp(e));
    const x = clamp(Scene.landX(z), L + .01, Rr - .01);
    counts[Math.floor((x - L) / bw)]++;
  });
  const max = Math.max(1, ...counts);
  const bands = [[-132,-100,'water'],[-100,-60,'rough'],[-60,-16,'fairway'],[-16,16,'green'],[16,60,'fairway'],[60,100,'rough'],[100,132,'water']];
  const mx = X(clamp(Scene.landX(me), L, Rr));
  return `<svg class="tee" viewBox="0 0 ${Wv} ${Hv}" role="img" aria-label="Where everyone's tee shots landed. Yours is marked.">
    ${bands.map(([a, b, z]) => `<rect x="${X(a)}" y="${gy}" width="${X(b) - X(a)}" height="7" class="b-${z}"/>`).join('')}
    ${counts.map((c, i) => c ? `<rect x="${(i * bw / (Rr - L)) * Wv + .6}" y="${gy - 34 * c / max}" width="${bw / (Rr - L) * Wv - 1.2}" height="${34 * c / max}" class="bar"/>` : '').join('')}
    <line x1="${X(0)}" x2="${X(0)}" y1="${gy - 38}" y2="${gy + 7}" class="pin"/>
    <path d="M${mx} ${gy + 9} l-4.5 7 h9 z" class="me"/>
    <text x="2" y="9" class="lbl">◂ short</text><text x="${Wv - 2}" y="9" class="lbl" text-anchor="end">long ▸</text>
    <text x="${clamp(mx, 10, Wv - 10)}" y="${Hv - 1}" class="lbl you" text-anchor="middle">you</text>
  </svg>`;
}

/* ---------- finishing the round ---------- */
function finish(){
  const r = R();
  r.done = true; r.h = r.holes.length - 1; saveRound();
  const st = streakNow();
  // rewards for today's streak
  r.rewards = r.rewards || [];
  if (!r.rewarded){
    r.rewarded = true;
    if (st > 0 && st % 7 === 0 && save.mulligans < 2){ save.mulligans++; r.rewards.push('mulligan'); }
    const ms = MILESTONES.find(m => m === st);
    if (ms && !save.milestones.includes(ms)){ save.milestones.push(ms); r.rewards.push('milestone:' + ms); }
    const unlocked = OUTFITS.find(o => o.at === st && o.at > 0);
    if (unlocked){ r.rewards.push('outfit:' + unlocked.id); save.outfit = unlocked.id; Scene.setOutfit(unlocked.p); }
    saveRound(); persist();
  }
  state.phase = 'done';
  paintBar();
  renderFinal();
  const d = roundToPar(r);
  Scene.react(d < 0 ? 'celebrate' : d === 0 ? 'shrug' : 'sulk');
  loadBoards();
}
// Group chats don't render markdown, so bold uses Unicode sans-serif bold letters and digits.
const boldTxt = s => s.replace(/[A-Za-z0-9]/g, c => {
  const n = c.charCodeAt(0);
  return String.fromCodePoint(n <= 57 ? 0x1D7EC + n - 48 : n <= 90 ? 0x1D5D4 + n - 65 : 0x1D5EE + n - 97);
});
function shareText(){
  const r = R(), d = roundToPar(r), st = streakNow();
  const keys = ['1️⃣','2️⃣','3️⃣'];
  const lines = r.holes.map((h, i) => `${keys[i]} ${h.shots.map(s => ZEMO[s.zone]).join('')}${h.holed ? '' : '✖'}  ${holeScore(h)} on a par ${h.par} · ${holeName(h)}`);
  const code = `${r.holes.map(holeScore).join('')}-${TODAY.slice(5, 7)}${TODAY.slice(8, 10)}${save.name && save.name !== 'Rookie' ? '-' + encodeURIComponent(save.name) : ''}`;
  const score = `🏌️ ${boldTxt(String(roundStrokes(r)))} strokes · ${d === 0 ? 'even par' : `${boldTxt(String(Math.abs(d)))} ${d < 0 ? 'under' : 'over'} par`}`;
  return [`RangaSwang No. ${NO}`, score, '', ...lines, ...(st >= 2 ? [`🔥 ${st}-day streak`] : []), '', `Beat me: ${PLAY_URL}?vs=${code}`].join('\n');
}
const canNativeShare = () => !!navigator.share && matchMedia('(pointer: coarse)').matches;
async function doShare(){
  const txt = shareText();
  if (canNativeShare()){
    try { await navigator.share({text: txt}); return; } catch(e){ if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(txt); toast('Copied. Paste it in the group chat.'); }
  catch(e){
    const pre = $('#sharePre'); if (!pre) return;
    const ta = document.createElement('textarea'); ta.value = txt; ta.readOnly = true; ta.id = 'sharePre';
    pre.replaceWith(ta); ta.focus(); ta.select(); toast('Select the text and copy it');
  }
}
function localStats(){
  const done = Object.values(save.rounds).filter(r => r && r.done && r.holes);
  const tops = done.map(roundToPar);
  const holes = done.flatMap(r => r.holes);
  return {
    rounds: done.length,
    avg: tops.length ? tops.reduce((a, b) => a + b, 0) / tops.length : null,
    best: tops.length ? Math.min(...tops) : null,
    aces: holes.filter(h => h.holed && h.shots.length === 1).length,
    birdies: holes.filter(h => h.holed && h.shots.length < h.par).length
  };
}
function streakHTML(){
  const st = streakNow(), r = R();
  const next = OUTFITS.find(o => o.at > st);
  const rewards = (r.rewards || []).map(x => {
    if (x === 'mulligan') return `<p class="reward">🏌️ <b>You earned a mulligan.</b> If you miss a day, it covers it and your streak lives on.</p>`;
    if (x.startsWith('outfit:')){ const o = OUTFITS.find(o => o.id === x.slice(7)); return o ? `<p class="reward">🎉 <b>New fit unlocked: ${esc(o.name)}.</b> Rusty's wearing it now.</p>` : ''; }
    if (x.startsWith('milestone:') && !(r.rewards || []).some(y => y.startsWith('outfit:'))) return `<p class="reward">🎉 <b>${x.slice(10)}-day streak.</b> That's a habit.</p>`;
    return '';
  }).join('');
  const prog = next ? `<div class="prog"><div class="pbar"><i style="width:${Math.round(100 * st / next.at)}%"></i></div><span>${next.at - st} more ${next.at - st === 1 ? 'day' : 'days'} to unlock <b>${esc(next.name)}</b></span></div>` : '';
  return `<div class="sect streak">
    <div class="flame"><b>🔥 ${st}</b><span>${st === 1 ? 'day' : 'day streak'}</span></div>
    <div class="sinfo">${rewards}
      <p class="small">${save.mulligans ? `🏌️ ${save.mulligans} ${save.mulligans === 1 ? 'mulligan' : 'mulligans'} saved. One covers a missed day automatically.` : 'Play 7 days in a row to earn a mulligan, which covers a missed day.'}</p>
      ${prog}
    </div>
  </div>`;
}
function vsHTML(){
  if (!VS) return '';
  const mine = roundStrokes(R()), diff = VS.total - mine;
  const line = diff > 0 ? `You beat ${esc(VS.name)} by ${diff} ${diff === 1 ? 'stroke' : 'strokes'}.` : diff < 0 ? `${esc(VS.name)} wins by ${-diff}. Get 'em tomorrow.` : `All square with ${esc(VS.name)}.`;
  return `<div class="vs ${diff > 0 ? 'won' : ''}"><b>${line}</b> ${esc(VS.name)} ${VS.total} · You ${mine}</div>`;
}
function recapHTML(){
  const r = R();
  return r.holes.map((h, i) => {
    const it = state.course.holes[i];
    return `<div class="rh"><div class="rht"><span>Hole ${i + 1} · Par ${h.par}</span><span>${holeName(h)}</span></div>
      <p class="rq">${esc(it.q)}</p>
      <p class="ra">Answer <b>${fmtG(it, it.a)}</b>${it.type === 'year' ? '' : ' ' + esc(it.unit)} · You ${h.shots.map(s => fmtG(it, s.g)).join(' → ')}</p>
      <p class="rl">${h.shots.map(s => ZEMO[s.zone]).join('')}${h.holed ? '' : ' ✖'}</p></div>`;
  }).join('');
}
function lockerHTML(){
  const st = streakNow(), best = Math.max(st, ...save.milestones, 0), ls = localStats();
  const fits = OUTFITS.map(o => {
    const open = best >= o.at;
    return `<button type="button" class="fit${save.outfit === o.id ? ' on' : ''}" data-fit="${o.id}" ${open ? '' : 'disabled'}>
      <span class="sw" style="background:${o.p.vest};box-shadow:inset 0 -7px 0 ${o.p.check}"></span>
      <b>${esc(o.name)}</b><small>${open ? (save.outfit === o.id ? 'Wearing' : 'Wear it') : `${o.at}-day streak`}</small></button>`;
  }).join('');
  return `<div class="sect"><div class="stats">
      <div class="stat"><b>${ls.rounds}</b><small>Rounds</small></div>
      <div class="stat"><b>${ls.avg == null ? '—' : toParTxt(Math.round(ls.avg * 10) / 10)}</b><small>Avg to par</small></div>
      <div class="stat"><b>${ls.best == null ? '—' : toParTxt(ls.best)}</b><small>Best</small></div>
      <div class="stat"><b>${ls.birdies}</b><small>Birdies or better</small></div>
      <div class="stat"><b>${ls.aces}</b><small>Aces</small></div>
    </div>
    <h3>Rusty's locker</h3>
    <div class="fits">${fits}</div></div>`;
}
function tomorrowHTML(){
  const t = state.tomorrow;
  return `<div class="sect next"><span class="tmw">Tomorrow${t && t.theme ? `: <b>${esc(t.theme)}</b> · par ${t.holes.reduce((a, h) => a + h.par, 0)}` : ''}</span>
    <span class="cd">Tees off in <b id="countdown">—</b></span></div>`;
}
function renderFinal(){
  const r = R(), d = roundToPar(r), strokes = roundStrokes(r), hc = hcpNow();
  const shareLbl = canNativeShare() ? 'Share' : 'Copy result';
  finalEl.innerHTML = `
    <div class="eyebrow"><span class="wm" role="img" aria-label="RangaSwang">RANGA<i class="rmk" aria-hidden="true"></i>SWANG</span> No. ${NO} · ${esc(state.course.theme)}</div>
    <div class="result">
      <div class="mark ${d === 0 ? 'e' : (d < 0 ? 'u' : 'o') + Math.min(3, Math.abs(d))}">${toParTxt(d)}</div>
      <div><h2 class="rname">${toParWords(d)}</h2><div class="rsub"><b>${strokes} strokes</b> on a par ${coursePar()}${hc.cur ? ` · handicap <b>${fmtHcp(hc.cur.idx)}</b>` : ''}</div></div>
    </div>
    ${vsHTML()}
    <div class="share">
      <pre id="sharePre">${esc(shareText())}</pre>
      <div class="btnrow"><button class="go" id="shareBtn" type="button">${shareLbl}</button></div>
      <p class="small">Your link lets friends play the same three holes and see if they beat you.</p>
    </div>
    ${streakHTML()}
    ${tomorrowHTML()}
    ${STATS.on ? '<div class="sect" id="clubSect" hidden></div><div class="sect" id="boardSect"></div><div class="sect" id="tourSect"></div>' : ''}
    ${save.reminded ? '' : remindHTML()}
    <div class="sect"><h3>Your round</h3>${recapHTML()}</div>
    <div class="sect"><h3>Your game</h3>${hcpHTML()}</div>
    ${lockerHTML()}
    ${save.reminded ? remindHTML() : ''}
    <div class="sect foot">${howToHTML(false)}<a class="classic" href="classic/">Play the classic game</a></div>`;
  showOnly(finalEl);
  finalEl.scrollTop = 0;
  $('#shareBtn').addEventListener('click', doShare);
  finalEl.querySelectorAll('.fit').forEach(b => b.addEventListener('click', () => {
    const o = OUTFITS.find(o => o.id === b.dataset.fit); if (!o) return;
    save.outfit = o.id; persist(); Scene.setOutfit(o.p);
    finalEl.querySelectorAll('.fit').forEach(x => { x.classList.toggle('on', x === b); const s = x.querySelector('small'); if (!x.disabled) s.textContent = x === b ? 'Wearing' : 'Wear it'; });
  }));
  renderBoard(); renderTour(); renderClubs(); wireRemind(); tickCountdown();
  requestAnimationFrame(drawHcpChart);
}

/* ---------- handicap ----------
   Like a real handicap index: the average of your best rounds against par from your last 20.
   Best 1 of 3–5 rounds, 2 of 6–8, 3 of 9–11 … up to 8 of 20. Classic rounds count too, so it carries over. */
const HCP_PICK = n => n < 3 ? 0 : n <= 5 ? 1 : n <= 8 ? 2 : n <= 11 ? 3 : n <= 14 ? 4 : n <= 16 ? 5 : n <= 18 ? 6 : n === 19 ? 7 : 8;
function hcpRounds(){
  const byDay = new Map();
  Object.values(classic.rounds || {}).forEach(r => {
    if (!r || !r.done || !Array.isArray(r.holes) || !r.holes.length || r.short || !r.day) return;
    byDay.set(r.day, {day:r.day, toPar:r.holes.reduce((a, h) => a + (h.done ? h.shots.length - h.par : 0), 0), strokes:r.holes.reduce((a, h) => a + h.shots.length, 0)});
  });
  Object.values(save.rounds).forEach(r => {
    if (!r || !r.done || !Array.isArray(r.holes) || r.holes.length !== 3 || !r.day) return;
    byDay.set(r.day, {day:r.day, toPar:roundToPar(r), strokes:roundStrokes(r)});
  });
  return [...byDay.values()].sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0);
}
function hcpNow(){
  const done = hcpRounds();
  const hist = done.map((p, i) => {
    const recent = done.slice(Math.max(0, i - 19), i + 1).map(x => x.toPar);
    const k = HCP_PICK(recent.length);
    const idx = k ? Math.round(10 * recent.slice().sort((a, b) => a - b).slice(0, k).reduce((a, b) => a + b, 0) / k) / 10 : null;
    return Object.assign({}, p, {idx, n:recent.length, k});
  });
  const pts = hist.filter(p => p.idx != null);
  const cur = pts.length ? pts[pts.length - 1] : null, prev = pts.length > 1 ? pts[pts.length - 2] : null;
  return {hist, pts, cur, delta: cur && prev ? Math.round(10 * (cur.idx - prev.idx)) / 10 : null, rounds: hist.length};
}
// Golf style: 2.4 means about 2 over par on your good days; +1.2 means better than par.
const fmtHcp = v => v == null ? '—' : v <= -0.05 ? '+' + Math.abs(v).toFixed(1) : Math.abs(v) < .05 ? '0.0' : v.toFixed(1);
const shortDay = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', {month:'short', day:'numeric'}); };
function hcpHTML(){
  const h = hcpNow();
  if (!h.cur){
    const left = 3 - h.rounds;
    return `<div class="hcp"><div class="hn"><small>Handicap</small><b>—</b></div>
      <span class="hd">Finish ${left} more ${left === 1 ? 'round' : 'rounds'} to get your handicap.</span></div>`;
  }
  const d = h.delta;
  const delta = d == null ? 'Your first handicap.'
    : Math.abs(d) < .05 ? 'No change since your last round.'
    : `${d < 0 ? '▼' : '▲'} ${Math.abs(d).toFixed(1)} ${d < 0 ? 'better' : 'worse'} than after your last round.`;
  const plus = h.pts.some(p => p.idx < 0);
  return `<div class="hcp"><div class="hn"><small>Handicap</small><b>${fmtHcp(h.cur.idx)}</b></div><span class="hd">${delta}</span></div>
    <p class="small">The average of your best ${h.cur.k} of your last ${h.cur.n} rounds against par, like a real handicap. Lower is better${plus ? ', and a + means better than par' : ''}.</p>
    ${h.pts.length >= 2 ? `<div class="hchart" id="hChart"></div>
    <details class="htable"><summary>Show your handicap as a table</summary><table>
      <tr><th>Day</th><th>Score</th><th>Handicap after</th></tr>
      ${h.hist.slice().reverse().map(p => `<tr><td>${shortDay(p.day)}</td><td>${p.strokes} (${toParTxt(p.toPar)})</td><td>${fmtHcp(p.idx)}</td></tr>`).join('')}
    </table></details>` : ''}`;
}
let hcpRO = null;
function drawHcpChart(){
  const el = $('#hChart'); if (!el) return;
  const pts = hcpNow().pts; if (pts.length < 2) return;
  const W = Math.max(240, el.clientWidth || 320), H = 170, m = {t: 16, r: 46, b: 26, l: 34};
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const x = i => m.l + i * iw / (pts.length - 1);
  let lo = Math.min(...pts.map(p => p.idx)), hi = Math.max(...pts.map(p => p.idx));
  const step = hi - lo <= 4 ? 1 : hi - lo <= 10 ? 2 : 5;
  lo = Math.floor((lo - .25) / step) * step; hi = Math.ceil((hi + .25) / step) * step;
  if (hi - lo < 2 * step) hi = lo + 2 * step;
  const y = v => m.t + (hi - v) / (hi - lo) * ih;
  const tick = v => v < 0 ? '+' + Math.abs(v) : String(v);
  let grid = '';
  for (let v = lo; v <= hi + 1e-9; v += step)
    grid += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)" stroke-width="1"/>
      <text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--ink-2)">${tick(v)}</text>`;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.idx).toFixed(1)}`).join('');
  const last = pts.length - 1;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" tabindex="0" role="img"
      aria-label="Handicap over ${pts.length} rounds, from ${fmtHcp(pts[0].idx)} to ${fmtHcp(pts[last].idx)}. Use the arrow keys to step through rounds.">
      ${grid}
      <text x="${m.l}" y="${H - 6}" font-size="12" fill="var(--ink-2)">${shortDay(pts[0].day)}</text>
      <text x="${W - m.r}" y="${H - 6}" text-anchor="end" font-size="12" fill="var(--ink-2)">${shortDay(pts[last].day)}</text>
      <path d="${path}" fill="none" stroke="var(--hcp)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <line id="hX" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink-2)" stroke-width="1" visibility="hidden"/>
      <circle id="hDot" r="4.5" fill="var(--hcp)" stroke="var(--paper)" stroke-width="2" cx="${x(last)}" cy="${y(pts[last].idx)}"/>
      <text id="hEnd" x="${x(last) + 10}" y="${y(pts[last].idx) + 5}" font-size="15" font-weight="800" font-family="var(--display)" fill="var(--ink)">${fmtHcp(pts[last].idx)}</text>
      <rect x="${m.l - 12}" y="0" width="${iw + 24}" height="${H}" fill="transparent"/>
    </svg><div class="htip" id="hTip" hidden></div>`;
  const svg = el.querySelector('svg'), tip = $('#hTip'), cx = $('#hX'), dot = $('#hDot'), end = $('#hEnd');
  let cur = last;
  const show = i => {
    cur = clamp(i, 0, last);
    const p = pts[cur], px = x(cur), py = y(p.idx);
    cx.setAttribute('x1', px); cx.setAttribute('x2', px); cx.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', px); dot.setAttribute('cy', py);
    end.setAttribute('visibility', cur === last ? 'visible' : 'hidden');
    tip.replaceChildren();
    const b = document.createElement('b'); b.textContent = fmtHcp(p.idx);
    tip.append(b, document.createTextNode(`${shortDay(p.day)} · shot ${p.strokes} (${toParTxt(p.toPar)})`));
    tip.hidden = false;
    const tw = tip.offsetWidth, sxr = svg.getBoundingClientRect().width / W;
    tip.style.left = clamp(px * sxr - tw / 2, 0, el.clientWidth - tw) + 'px';
  };
  const hide = () => {
    cx.setAttribute('visibility', 'hidden'); tip.hidden = true; cur = last;
    dot.setAttribute('cx', x(last)); dot.setAttribute('cy', y(pts[last].idx)); end.setAttribute('visibility', 'visible');
  };
  const near = e => { const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) * W / r.width; return Math.round((vx - m.l) / (iw / (pts.length - 1))); };
  svg.addEventListener('pointermove', e => show(near(e)));
  svg.addEventListener('pointerdown', e => show(near(e)));
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('focus', () => show(cur));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft'){ e.preventDefault(); show(cur - 1); }
    else if (e.key === 'ArrowRight'){ e.preventDefault(); show(cur + 1); }
    else if (e.key === 'Home'){ e.preventDefault(); show(0); }
    else if (e.key === 'End'){ e.preventDefault(); show(last); }
  });
  if (!hcpRO && window.ResizeObserver){
    let lastW = el.clientWidth;
    hcpRO = new ResizeObserver(() => { const c = $('#hChart'); if (c && Math.abs(c.clientWidth - lastW) > 2){ lastW = c.clientWidth; drawHcpChart(); } });
  }
  if (hcpRO){ hcpRO.disconnect(); hcpRO.observe(el); }
}

/* ---------- clubhouses: private leaderboards for a group chat ---------- */
let clubIn = (() => { const c = (new URLSearchParams(location.search).get('club') || '').toUpperCase().replace(/[^A-Z2-9]/g, ''); return c.length === 6 ? c : ''; })();
const clubs = {list:null, boards:{}, ready:false};
const clubUrl = code => `${SITE}/?club=${code}`;
async function syncClubs(){
  if (!STATS.on) return;
  if (clubIn){
    const code = clubIn; clubIn = '';
    const j = await STATS.rpc('next_club_join', {p_device:save.device, p_code:code});
    if (j && j.code) toast(`You joined ${j.name}. Your scores show on its board.`);
    else if (j === null) toast("That clubhouse link didn't work. Ask for a fresh one.");
    try { const u = new URL(location.href); u.searchParams.delete('club'); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch(e){}
  }
  const list = await STATS.rpc('next_my_clubs', {p_device:save.device});
  if (!Array.isArray(list)){ clubs.ready = false; renderClubs(); return; }
  clubs.list = list; clubs.ready = true;
  await Promise.all(list.slice(0, 5).map(async c => { clubs.boards[c.code] = await STATS.rpc('next_club_board', {p_code:c.code, p_day:TODAY, p_device:save.device}); }));
  renderClubs(); paintIntroClub();
}
function clubTodayRows(B){
  return (B.today || []).map(e => boardRow(e, e.to_par)).join('');
}
function clubHTML(c){
  const B = clubs.boards[c.code];
  const waiting = B ? Math.max(0, B.members - B.played) : 0;
  const today = B && B.today && B.today.length ? `<ol class="board">${clubTodayRows(B)}</ol>` : `<p class="small">Nobody's played today yet.</p>`;
  const week = B && B.week && B.week.length > 1 ? `<details class="cweek"><summary>This week's standings</summary><ol class="board">${B.week.slice(0, 10).map(e => boardRow(e, e.score)).join('')}</ol></details>` : '';
  return `<div class="club" data-code="${c.code}">
    <div class="chead"><b>${esc(c.name)}</b><span class="small">${c.members} ${c.members === 1 ? 'member' : 'members'}${B ? ` · ${B.played} played today${waiting ? `, ${waiting} to go` : ''}` : ''}</span></div>
    ${today}${week}
    <div class="btnrow"><button class="ghost sm" type="button" data-invite="${c.code}">Invite friends</button><button class="linkbtn" type="button" data-leave="${c.code}">Leave</button></div>
  </div>`;
}
function renderClubs(){
  const el = $('#clubSect'); if (!el) return;
  if (!clubs.ready){ el.hidden = true; return; }
  el.hidden = false;
  const list = clubs.list || [];
  el.innerHTML = `<h3>Clubhouses</h3>
    ${list.length ? list.slice(0, 5).map(clubHTML).join('') : `<p class="small">A clubhouse is a private leaderboard for your group chat, family or office. Start one, share the link, and see who's winning today and this week.</p>`}
    <form class="nameform" id="clubForm"><label for="clubIn">${list.length ? 'Start another clubhouse' : 'Name your clubhouse'}</label>
      <div class="nrow"><input id="clubIn" maxlength="24" placeholder="The Group Chat" enterkeyhint="done"><button class="ghost" type="submit">Start</button></div></form>`;
  $('#clubForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#clubIn').value.trim().slice(0, 24) || 'Clubhouse';
    const c = await STATS.rpc('next_club_create', {p_device:save.device, p_name:name});
    if (!c || !c.code){ toast("Couldn't start it. Try again in a minute."); return; }
    toast(`${c.name} is open. Invite your friends.`);
    await syncClubs();
    invite(c.code, c.name);
  });
  el.querySelectorAll('[data-invite]').forEach(b => b.addEventListener('click', () => {
    const c = list.find(x => x.code === b.dataset.invite); invite(c.code, c.name);
  }));
  el.querySelectorAll('[data-leave]').forEach(b => b.addEventListener('click', async () => {
    if (!b.dataset.armed){ b.dataset.armed = '1'; b.textContent = 'Tap again to leave'; setTimeout(() => { if (b.isConnected){ delete b.dataset.armed; b.textContent = 'Leave'; } }, 3000); return; }
    await STATS.rpc('next_club_leave', {p_device:save.device, p_code:b.dataset.leave});
    toast('You left the clubhouse.'); syncClubs();
  }));
}
async function invite(code, name){
  const txt = `Join my RangaSwang clubhouse "${name}". Three trivia holes a day, and we see who wins: ${clubUrl(code)}`;
  if (canNativeShare()){ try { await navigator.share({text: txt}); return; } catch(e){ if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(txt); toast('Invite link copied. Paste it in the group chat.'); }
  catch(e){ prompt('Copy this invite:', txt); }
}
function paintIntroClub(){
  const el = $('#introClub'); if (!el || !clubs.list || !clubs.list.length) return;
  const c = clubs.list[0], B = clubs.boards[c.code]; if (!B) return;
  const lead = B.today && B.today[0];
  el.innerHTML = `🏠 <b>${esc(c.name)}</b>: ${B.played} of ${B.members} played today${lead ? `. ${lead.me ? "You're" : esc(lead.name) + ' is'} leading at ${toParTxt(lead.to_par)}` : ''}.`;
  el.hidden = false;
}

/* ---------- a daily reminder, without accounts or push servers: a repeating calendar event ---------- */
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; const b = $('#installBtn'); if (b) b.hidden = false; });
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function icsFor(hhmm){
  const [hh, mm] = hhmm.split(':').map(Number);
  const d = TOMORROW.replace(/-/g, ''), t = `${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}00`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RangaSwang//Daily tee time//EN', 'BEGIN:VEVENT',
    `UID:rangaswang-daily-${save.device}@rangaswang.com`, `DTSTAMP:${stamp}`, `DTSTART:${d}T${t}`, 'DURATION:PT5M', 'RRULE:FREQ=DAILY',
    'SUMMARY:⛳ RangaSwang tee time', `DESCRIPTION:Today's three holes are ready: ${SITE}/`, `URL:${SITE}/`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:RangaSwang tee time', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
function gcalFor(hhmm){
  const [hh, mm] = hhmm.split(':').map(Number);
  const d = TOMORROW.replace(/-/g, ''), t0 = `${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}00`;
  const end = new Date(2000, 0, 1, hh, mm + 5), t1 = `${String(end.getHours()).padStart(2, '0')}${String(end.getMinutes()).padStart(2, '0')}00`;
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch(e){}
  const q = new URLSearchParams({action:'TEMPLATE', text:'⛳ RangaSwang tee time', details:`Today's three holes are ready: ${SITE}/`, dates:`${d}T${t0}/${d}T${t1}`, recur:'RRULE:FREQ=DAILY'});
  if (tz) q.set('ctz', tz);
  return 'https://calendar.google.com/calendar/render?' + q.toString();
}
function remindHTML(){
  return `<div class="sect" id="remindSect"><h3>Never miss a round</h3>
    <p class="small">Get a nudge at the same time every day: it adds a repeating reminder to your calendar.</p>
    <div class="remind"><label for="remindAt">Remind me at</label><input type="time" id="remindAt" value="${esc(save.remindAt || '08:00')}">
      <a class="ghost sm" id="icsBtn" href="#">Apple or Outlook</a><a class="ghost sm" id="gcalBtn" href="#" target="_blank" rel="noopener">Google Calendar</a></div>
    ${standalone ? '' : `<p class="small">${isIOS ? 'Want it on your home screen like an app? Tap <b>Share</b>, then <b>Add to Home Screen</b>.' : ''}</p><button class="ghost sm" id="installBtn" type="button" ${installEvt ? '' : 'hidden'}>Add to home screen</button>`}
  </div>`;
}
function wireRemind(){
  const at = $('#remindAt'); if (!at) return;
  const paint = () => {
    const v = /^\d{2}:\d{2}$/.test(at.value) ? at.value : '08:00';
    const ics = $('#icsBtn');
    ics.href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(icsFor(v));
    if (isIOS) ics.removeAttribute('download'); else ics.setAttribute('download', 'rangaswang-tee-time.ics');
    $('#gcalBtn').href = gcalFor(v);
  };
  at.addEventListener('change', () => { save.remindAt = at.value; persist(); paint(); });
  [$('#icsBtn'), $('#gcalBtn')].forEach(a => a.addEventListener('click', () => { save.reminded = true; persist(); }));
  paint();
  const ib = $('#installBtn');
  if (ib) ib.addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch(e){} installEvt = null; ib.hidden = true; });
}

/* ---------- leaderboards ---------- */
async function submitRound(){
  const r = R();
  if (!STATS.on || !r || !r.done) return null;
  return STATS.rpc('next_submit_round', {p_day:TODAY, p_device:save.device, p_name:save.name || 'Rookie', p_strokes:r.holes.map(holeScore), p_pars:r.holes.map(h => h.par)});
}
async function loadBoards(){
  if (!STATS.on) return;
  state.board = undefined; state.tour = undefined; renderBoard(); renderTour();
  const B = await submitRound();
  state.board = B || false; renderBoard();
  const T = B ? await STATS.rpc('next_week_board', {p_today:TODAY, p_device:save.device, p_limit:10}) : null;
  state.tour = T || false; renderTour();
  syncClubs();
}
function boardRow(e, score){
  return `<li class="${e.me ? 'me' : ''}"><span class="lr">${e.rank}</span><span class="ln">${esc(e.name)}${e.me ? ' <i>you</i>' : ''}</span><span class="lp ${score < 0 ? 'u' : score > 0 ? 'o' : ''}">${toParTxt(score)}</span></li>`;
}
function renderBoard(){
  const el = $('#boardSect'); if (!el) return;
  const B = state.board;
  if (B === undefined){ el.innerHTML = `<h3>Today's leaderboard</h3><p class="small">Checking the leaderboard…</p>`; return; }
  if (!B){ el.innerHTML = `<h3>Today's leaderboard</h3><p class="small">The leaderboard isn't reachable right now. Your round is saved on this device.</p>`; return; }
  const me = B.me, n = B.players || 0;
  let head = `${fmtN(n)} ${n === 1 ? 'player' : 'players'} so far today.`;
  if (me){
    if (n <= 1) head = `You're the first one on today's board.`;
    else if (me.rank === 1) head = `You're leading all ${fmtN(n)} players today.`;
    else head = `You beat <b>${Math.round(100 * me.beat / (n - 1))}%</b> of ${fmtN(n)} players and sit <b>${ordinal(me.rank)}</b>.`;
  }
  let list = (B.top || []).map(e => boardRow(e, e.to_par)).join('');
  if (me && !(B.top || []).some(e => e.me)) list += `<li class="gap" aria-hidden="true">⋯</li>` + boardRow(Object.assign({}, me, {me:true}), me.to_par);
  el.innerHTML = `<h3>Today's leaderboard</h3><p class="fieldline">${head}</p><ol class="board">${list}</ol>
    <form class="nameform" id="nameForm"><label for="nameIn">Your name on the boards</label>
      <div class="nrow"><input id="nameIn" maxlength="18" autocomplete="nickname" enterkeyhint="done" value="${esc(save.name || (me ? me.name : 'Rookie'))}"><button class="ghost" type="submit">Save</button></div></form>`;
  $('#nameForm').addEventListener('submit', async e => {
    e.preventDefault();
    const v = $('#nameIn').value.replace(/[^A-Za-z0-9 ._'-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);
    save.name = v || 'Rookie'; persist();
    const res = await submitRound();
    if (res){ state.board = res; renderBoard(); toast('Name saved'); const pre = $('#sharePre'); if (pre && pre.tagName === 'PRE') pre.textContent = shareText(); }
    else toast("Couldn't reach the leaderboard. Try again in a minute.");
  });
}
function renderTour(){
  const el = $('#tourSect'); if (!el) return;
  const T = state.tour;
  const intro = `<h3>This week's tour</h3><p class="small">Monday to Sunday. Your score is every round against par, and each day you skip counts as 3 over.</p>`;
  if (T === undefined){ el.innerHTML = intro + '<p class="small">Loading…</p>'; return; }
  if (!T){ el.innerHTML = ''; return; }
  const me = T.me;
  let list = (T.top || []).map(e => boardRow(e, e.score)).join('');
  if (me && !(T.top || []).some(e => e.me)) list += `<li class="gap" aria-hidden="true">⋯</li>` + boardRow(Object.assign({}, me, {me:true}), me.score);
  el.innerHTML = intro + (me ? `<p class="fieldline">You're <b>${ordinal(me.rank)}</b> of ${fmtN(T.players)} at <b>${toParTxt(me.score)}</b> after ${me.played} ${me.played === 1 ? 'round' : 'rounds'}.</p>` : '') + `<ol class="board">${list}</ol>`;
}
function tickCountdown(){
  const el = $('#countdown'); if (!el) return;
  const now = new Date(), mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const m = Math.max(0, Math.round((mid - now) / 60000));
  el.textContent = `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
  if (m <= 0 && state.phase === 'done') setTimeout(() => location.reload(), 2000);
}
setInterval(tickCountdown, 30000);

/* ---------- boot ---------- */
async function boot(){
  Scene.init($('#cv'), $('#stage'));
  paintMute();
  const fit = OUTFITS.find(o => o.id === save.outfit) || OUTFITS[0];
  Scene.setOutfit(fit.p);
  Scene.setHole(1, [], false);
  applyMulligans();
  paintBar();
  intro.innerHTML = `<div class="eyebrow">Loading today's course…</div><h1 class="title"><span class="wm">RANGA<i class="rmk" aria-hidden="true"></i>SWANG</span></h1>`;
  showOnly(intro);
  const [course, tomorrow] = await Promise.all([loadCourse(TODAY), loadCourse(TOMORROW)]);
  state.course = course || await fallbackCourse(TODAY);
  state.tomorrow = tomorrow;
  if (!state.course){
    intro.innerHTML = `<h1 class="title"><span class="wm">RANGA<i class="rmk" aria-hidden="true"></i>SWANG</span></h1><p class="lede"><b>Today's course is still being set up.</b> Check back in a little while.</p><a class="classic" href="classic/">Play the classic game</a>`;
    return;
  }
  const saved = save.rounds[TODAY];
  const same = saved && saved.holes && saved.holes.length === 3 && saved.holes.every((h, i) => h.id === state.course.holes[i].id);
  state.round = same ? saved : newRound();
  if (!same) saveRound();
  paintBar();
  const r = R();
  if (r.done){
    Scene.setHole(3, r.holes[2].shots, true);
    state.phase = 'done'; renderFinal(); loadBoards();
    Scene.react(roundToPar(r) < 0 ? 'celebrate' : 'idle');
    return;
  }
  const hs = curHole();
  Scene.setHole(r.h + 1, hs.shots, hs.done);
  if (hs.done){ state.phase = 'rest'; holeOver(); return; }
  renderIntro();
  requestAnimationFrame(() => { measureDock(); Scene.snap(); });
  syncClubs();
}
boot();
})();
