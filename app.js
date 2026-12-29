'use strict';
const NEW_PER_DAY = 30;           // 1日に出す新しい単語の数
const KEY = 'eitango-cards-v1';   // iPhone内の保存場所の名前
const $ = id => document.getElementById(id);

const SAMPLE = `index,Rank,Priority,Category,Term,Meaning (JP),Cue / Collocation,Notes,Status
1,1,High,見本,reschedule,予定を変更する,reschedule the meeting,"postpone は「延期する」",
2,2,High,見本,figure out,解決する・理解する,figure out how to use it,,
3,3,Medium,見本,reliable,信頼できる,a reliable source,,
4,4,Medium,見本,in advance,前もって,book in advance,,
5,5,Low,見本,overwhelmed,いっぱいいっぱいで,"feel overwhelmed, not just busy",,`;

// ---- 日付（iPhoneの現地時間で日が変わる）----
function today() {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
}

// ---- CSV ----
function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else q = false;
    } else if (c === '"' && cell === '') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (q) throw new Error('CSVの「"」が閉じていません。');
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

const COLS = { index: 'index', rank: 'rank', priority: 'priority', category: 'category', term: 'term',
  'meaning (jp)': 'meaning', 'cue / collocation': 'cue', notes: 'notes', status: 'status' };

function csvToCards(text) {
  const rows = parseCSV(text);
  const head = (rows.shift() || []).map(h => COLS[h.trim().toLowerCase().replace(/\s+/g, ' ')]);
  if (!head.includes('term') || !head.includes('meaning'))
    throw new Error('1行目に「Term」と「Meaning (JP)」の列が見つかりません。');
  const seen = new Map(), cards = [];
  let skipped = 0;
  for (const r of rows) {
    const c = {};
    head.forEach((k, i) => { if (k) c[k] = (r[i] || '').trim(); });
    if (!c.term || !c.meaning) { skipped++; continue; }
    const base = c.term.toLowerCase(), same = seen.get(base) || [];
    if (same.includes(c.meaning)) { skipped++; continue; }
    same.push(c.meaning); seen.set(base, same);
    c.key = same.length > 1 ? `${base}#${same.length}` : base;   // 同じ単語で意味が違うもの
    cards.push(c);
  }
  if (!cards.length) throw new Error('読み込める単語がありませんでした。');
  return { cards, skipped };
}

const fresh = () => ({ ivl: 0, ease: 2.5, due: null, first: null, log: [] });

// 同じ単語は学習記録を残したまま、意味などの文章だけ新しくする
function mergeCards(old, incoming) {
  const map = new Map(old.filter(c => !c.sample).map(c => [c.key, c]));
  const samples = new Map(old.filter(c => c.sample).map(c => [c.key, c]));
  let added = 0, updated = 0;
  for (const c of incoming) {
    const prev = map.get(c.key) || samples.get(c.key);
    map.has(c.key) ? updated++ : added++;
    const { ivl, ease, due, first, log } = prev || fresh();
    map.set(c.key, { ...c, ivl, ease, due, first, log });
  }
  return { cards: [...map.values()], added, updated };
}

// ---- 次に出す日の計算（間隔反復）0=もう一回 1=難しい 2=できた 3=簡単 ----
function nextInterval(c, g) {
  if (g === 0) return 0;
  if (!c.ivl) return [0, 1, 2, 4][g];
  const hard = Math.max(c.ivl + 1, Math.round(c.ivl * 1.2));
  const good = Math.max(hard + 1, Math.round(c.ivl * c.ease));
  const easy = Math.max(good + 1, Math.round(c.ivl * c.ease * 1.3));
  return Math.min([0, hard, good, easy][g], 3650);
}
function grade(c, g) {
  const t = today();
  c.ivl = nextInterval(c, g);
  c.ease = Math.min(3, Math.max(1.3, c.ease + [-0.2, -0.15, 0, 0.15][g]));
  c.due = t + c.ivl;
  if (c.first === null) c.first = t;
  c.log.push([t, g]);
}
function buildQueue(cards) {
  const t = today();
  const review = cards.filter(c => c.first !== null && c.due <= t).sort((a, b) => a.due - b.due);
  const room = Math.max(0, NEW_PER_DAY - cards.filter(c => c.first === t).length);
  return { review, fresh: cards.filter(c => c.first === null).slice(0, room) };
}

// ---- 保存 ----
let state;
function save(next = state) {
  localStorage.setItem(KEY, JSON.stringify(next));   // 失敗したら例外。呼び出し側で知らせる
  state = next;
}
function validState(s) {
  const okNum = n => Number.isFinite(n);
  const okDay = n => n === null || Number.isInteger(n);
  return !!s && s.app === 'eitango-cards' && s.version === 1 && Array.isArray(s.cards) &&
    new Set(s.cards.map(c => c && c.key)).size === s.cards.length &&
    s.cards.every(c => c && typeof c.key === 'string' && typeof c.term === 'string' && typeof c.meaning === 'string' &&
      okNum(c.ivl) && okNum(c.ease) && okDay(c.due) && okDay(c.first) &&
      (c.first === null) === (c.due === null) && Array.isArray(c.log));
}
function load() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try { const s = JSON.parse(raw); if (validState(s)) { state = s; return; } } catch {}
    localStorage.setItem(KEY + '-broken', raw);      // 壊れていても捨てずに残す
    say('前の記録を読めませんでした。書き出したファイルがあれば読み込んでください。');
  }
  save({ app: 'eitango-cards', version: 1,
    cards: csvToCards(SAMPLE).cards.map(c => ({ ...c, sample: true, ...fresh() })) });
}

// ---- 読み上げ（端末に入っている英語の声を使う）----
const canSpeak = 'speechSynthesis' in window;
const AUTO = 'eitango-autospeak';
const autoOn = () => canSpeak && localStorage.getItem(AUTO) !== 'off';
function speak() {
  if (!canSpeak || !cur) return;
  const u = new SpeechSynthesisUtterance(cur.term);
  u.lang = 'en-US'; u.rate = 0.9;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

// ---- 画面 ----
const say = t => { $('msg').textContent = t; };
let queue = [], cur = null;

function showHome() {
  cur = null;
  $('study').hidden = true; $('home').hidden = false;
  const q = buildQueue(state.cards), n = q.review.length + q.fresh.length;
  $('nReview').textContent = q.review.length;
  $('nNew').textContent = q.fresh.length;
  $('nAll').textContent = state.cards.length;
  $('start').disabled = !n;
  $('start').textContent = n ? 'はじめる' : '今日の分は終わりです';
}
function showCard() {
  cur = queue[0];
  if (!cur) { say('おつかれさまでした！'); return showHome(); }
  $('home').hidden = true; $('study').hidden = false;
  $('left').textContent = `あと ${queue.length} 枚`;
  $('cat').textContent = [cur.category, cur.priority].filter(Boolean).join('・');
  $('term').textContent = cur.term;
  for (const k of ['meaning', 'cue', 'notes']) { $(k).textContent = cur[k] || ''; $(k).hidden = !cur[k]; }
  $('back').hidden = $('grades').hidden = true;
  $('flip').hidden = false;
}
function flip() {
  if (!cur || !$('back').hidden) return;
  $('back').hidden = $('grades').hidden = false;
  $('flip').hidden = true;
  if (autoOn()) speak();
  document.querySelectorAll('#grades button').forEach(b => {
    const d = nextInterval(cur, +b.dataset.g);
    b.querySelector('small').textContent = d ? `${d}日後` : '今日';
  });
}
function answer(g) {
  if (!cur || $('back').hidden) return;
  const before = JSON.stringify(cur);
  grade(cur, g);
  try { save(); } catch {
    Object.assign(cur, JSON.parse(before));
    say('保存できませんでした。iPhoneの空き容量を確認してください。');
    return showHome();
  }
  queue.shift();
  if (g === 0) queue.splice(Math.min(5, queue.length), 0, cur);   // 少し後でもう一度
  showCard();
}

// ---- ファイル ----
async function readText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('shift_jis').decode(buf); }      // Excelで保存したCSV
}
function ask(text) {
  return new Promise(res => {
    $('dlgText').textContent = text;
    const done = v => { $('dlg').onclose = null; $('dlg').close(); res(v); };
    $('dlgYes').onclick = () => done(true);
    $('dlgNo').onclick = () => done(false);
    $('dlg').onclose = () => res(false);
    $('dlg').showModal();
  });
}
async function importCSV(file) {
  try {
    const { cards, skipped } = csvToCards(await readText(file));
    const hadSample = state.cards.some(c => c.sample);
    const m = mergeCards(state.cards, cards);
    save({ ...state, cards: m.cards });
    say(`追加 ${m.added}語・更新 ${m.updated}語` + (skipped ? `・とばした行 ${skipped}` : '') +
      (hadSample ? '\n見本の単語は外しました。' : ''));
  } catch (e) { say('CSVを読み込めませんでした。\n' + e.message); }
  showHome();
}
async function importJSON(file) {
  let s;
  try { s = JSON.parse(await readText(file)); } catch {}
  if (!validState(s)) return say('このファイルは、このアプリの学習記録ではないようです。今の記録はそのままです。');
  const n = a => a.filter(c => c.first !== null).length;
  const ok = await ask(`今の記録（${state.cards.length}語・学習済み${n(state.cards)}語）を、ファイルの記録（${s.cards.length}語・学習済み${n(s.cards)}語）と入れ替えます。\n今の記録は元に戻せません。`);
  if (!ok) return say('読み込みをやめました。');
  try { save(s); say('学習記録を戻しました。'); } catch { say('保存できませんでした。今の記録はそのままです。'); }
  showHome();
}
async function exportJSON() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = `eitango-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  const file = new File([JSON.stringify(state, null, 1)], name, { type: 'application/json' });
  if (navigator.maxTouchPoints > 1 && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return say('書き出しました。'); }
    catch (e) { if (e.name === 'AbortError') return say('書き出しをやめました。'); }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  say(`「${name}」を書き出しました。`);
}

// ---- 起動 ----
function pick(btn, input, fn) {
  $(btn).onclick = () => $(input).click();
  $(input).onchange = async e => { const f = e.target.files[0]; if (f) await fn(f); e.target.value = ''; };
}
load();
pick('csvBtn', 'csvFile', importCSV);
pick('importBtn', 'jsonFile', importJSON);
$('exportBtn').onclick = exportJSON;
$('start').onclick = () => { say(''); const q = buildQueue(state.cards); queue = [...q.review, ...q.fresh]; showCard(); };
$('quit').onclick = showHome;
$('speak').onclick = e => { e.stopPropagation(); speak(); };   // カードはめくらない
$('speak').hidden = $('autoRow').hidden = !canSpeak;
$('auto').checked = autoOn();
$('auto').onchange = e => localStorage.setItem(AUTO, e.target.checked ? 'on' : 'off');
$('flip').onclick = $('card').onclick = flip;
document.querySelectorAll('#grades button').forEach(b => { b.onclick = () => answer(+b.dataset.g); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('home').hidden) showHome(); });
showHome();

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { $('offline').textContent = 'オフラインの準備ができませんでした。'; });
  navigator.serviceWorker.ready.then(() => { $('offline').textContent = '✓ 圏外でも使えます'; });
} else $('offline').textContent = 'このブラウザではオフラインで使えません。';
