'use strict';
const KEY = 'eitango-cards-v2';       // この版の保存場所
const OLD_KEY = 'eitango-cards-v1';   // 前の版の保存場所。読むだけで、書き換えない
const PREV_KEY = KEY + '-before';     // ファイルを読み込む直前の記録
const AUTO = 'eitango-autospeak';
const DEFAULT_PER_DAY = 10, MORE = 10, KNOWN_DAYS = 21, BACKUP_AFTER = 50;
const $ = id => document.getElementById(id);

const SAMPLE = `Category,Term,Meaning (JP),Example,Example (JP),Usage,Cue / Collocation,Notes
見本,reschedule,予定を変更する,"Something came up. Can we reschedule our meeting to Friday?
I had to reschedule my dentist appointment.
The event was rescheduled because of the typhoon.","急用が入りました。会議を金曜に変更できますか？
歯医者の予約を変更しないといけなかった。
台風のため、イベントの日程が変更された。","決まっていた会議や予約を、別の日時に動かすとき。仕事でも、病院や美容院の予約でも使えます。
似た言葉：
postpone＝後に延ばす（新しい日は未定でもよい）
cancel＝なくす
よくある形：
reschedule A for Friday（Aを金曜に変える）",reschedule the meeting,
見本,figure out,（考えて）分かる・解決する,"I can't figure out how to turn this off.
Don't worry, we'll figure it out.
It took me an hour to figure out what was wrong.","これの消し方が分からない。
大丈夫、なんとかなるよ。
何がおかしいのか突き止めるのに1時間かかった。","すぐには分からないことを、考えたり試したりして「あ、そういうことか」と答えにたどり着くとき。日常でよく使います。
似た言葉：
find out＝聞いたり調べたりして、事実を知る
figure out＝自分の頭で考えて、分かる
よくある形：
figure out how to 〜（〜のやり方が分かる）
figure it out（it は間に入る）",figure out how to do,
見本,reliable,信頼できる,"Is this a reliable source?
She's the most reliable person on our team.
I need a car that is cheap but reliable.","これは信頼できる情報源ですか？
彼女はチームで一番頼りになる人だ。
安くても、ちゃんと走る車が必要だ。","いつも期待どおりで、安心して任せられる人や物に。約束を守る人、壊れにくい車、間違いの少ない情報など。
似た言葉：
trustworthy＝正直で、裏切らない（人柄）
reliable＝いつもちゃんとしている（安定感）
よくある形：
a reliable source / car / person",a reliable source,
見本,in advance,前もって,"You should book your tickets in advance.
Please let me know in advance if you can't come.
Thank you in advance for your help.","チケットは前もって予約した方がいいよ。
来られない場合は、前もって教えてください。
ご協力のほど、よろしくお願いします。","何かが始まる前に、先に済ませておくとき。予約、支払い、連絡などでよく出ます。
似た言葉：
beforehand＝ほぼ同じ意味
よくある形：
two weeks in advance（2週間前に）
Thank you in advance.（お願いメールの結び。相手によっては「やってくれる前提」に聞こえる）",book in advance,
見本,overwhelmed,いっぱいいっぱいで,"I'm feeling overwhelmed with work this week.
She was overwhelmed by all the information.
If you feel overwhelmed, take a short break.","今週は仕事でいっぱいいっぱいです。
彼女は情報の多さに圧倒された。
いっぱいいっぱいに感じたら、少し休んで。","仕事や情報、気持ちが多すぎて「もう抱えきれない」と感じるとき。親切に胸がいっぱい、など良いことにも使えます。
似た言葉：
busy＝忙しいだけ
overwhelmed＝気持ちの余裕までない
よくある形：
feel overwhelmed
be overwhelmed with / by 〜",feel overwhelmed with work,`;

// ---- 日付（iPhoneの現地時間で日が変わる）----
function today() {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
}

// ---- CSV ----
function parseCSV(text) {
  const sep = /^[^\n]*\t/.test(text) ? '\t' : ',';   // 表をそのまま写したものはタブ区切り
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
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (q) throw new Error('CSVの「"」が閉じていません。');
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

const COLS = { index: 'index', rank: 'rank', priority: 'priority', category: 'category', status: 'status',
  term: 'term', '単語': 'term', '英語': 'term', 'meaning (jp)': 'meaning', meaning: 'meaning', '意味': 'meaning',
  'cue / collocation': 'cue', cue: 'cue', notes: 'notes', 'メモ': 'notes',
  example: 'example', '例文': 'example', 'example (jp)': 'exampleJp', '例文の訳': 'exampleJp', usage: 'usage', '使う場面': 'usage',
  phrase: 'phrase', color: 'color' };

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
    const { example, exampleJp, usage, phrase, color } = prev || {};   // 例文の列がない表を入れても、前の例文は残す
    map.set(c.key, { ...(prev && !prev.sample && { example, exampleJp, usage, phrase, color }), ...c, ivl, ease, due, first, log });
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
function plan(cards) {
  const t = today(), s = state.settings;
  const review = cards.filter(c => c.first !== null && c.due <= t).sort((a, b) => a.due - b.due);
  const room = s.perDay + (s.extraDay === t ? s.extra : 0) - cards.filter(c => c.first === t).length;
  const unseen = cards.filter(c => c.first === null);
  return { review, fresh: unseen.slice(0, Math.max(0, room)), unseen: unseen.length };
}

// ---- 保存 ----
let store, memoryOnly = false;
try { if (window.TRIAL) throw 0; store = localStorage; store.setItem('eitango-test', '1'); store.removeItem('eitango-test'); }
catch {
  const m = new Map(); memoryOnly = true;
  store = { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}
let state;
const tidy = s => {   // 前の版の記録には設定がないので補う
  const o = s.settings || {}, n = (v, d) => Number.isInteger(v) && v >= 0 ? v : d;
  return { ...s, settings: { perDay: n(o.perDay, DEFAULT_PER_DAY), extraDay: n(o.extraDay, 0), extra: n(o.extra, 0),
    backupDay: n(o.backupDay, 0), backupLogs: n(o.backupLogs, 0) } };
};
function save(next = state) {
  store.setItem(KEY, JSON.stringify(next));   // 失敗したら例外。呼び出し側で知らせる
  state = next;
}
const answers = () => state.cards.reduce((n, c) => n + c.log.length, 0);
function validState(s) {
  const okNum = n => Number.isFinite(n);
  const okDay = n => n === null || Number.isInteger(n);
  return !!s && s.app === 'eitango-cards' && s.version === 1 && Array.isArray(s.cards) &&
    new Set(s.cards.map(c => c && c.key)).size === s.cards.length &&
    s.cards.every(c => c && typeof c.key === 'string' && typeof c.term === 'string' && typeof c.meaning === 'string' &&
      okNum(c.ivl) && okNum(c.ease) && okDay(c.due) && okDay(c.first) &&
      (c.first === null) === (c.due === null) && Array.isArray(c.log));
}
function read(key) {
  const raw = store.getItem(key);
  if (!raw) return null;
  try { const s = JSON.parse(raw); if (validState(s)) return tidy(s); } catch {}
  return false;   // あるのに読めない
}
function freshenSample() {   // 見本のままの人には、例文つきの見本を見せる
  const m = new Map(csvToCards(SAMPLE).cards.map(c => [c.key, c]));
  state.cards.forEach(c => { if (c.sample && m.has(c.key)) Object.assign(c, m.get(c.key)); });
}
function load() {
  let s = read(KEY);
  if (s) { state = s; freshenSample(); return; }
  if (s === false) {
    store.setItem(KEY + '-broken', store.getItem(KEY));   // 壊れていても捨てずに残す
    say('記録を読めませんでした。「設定とデータ」の「控えから戻す」で戻せます。');
  }
  const old = read(OLD_KEY);
  if (old) { state = old; freshenSample(); save(); if (s === null && answers()) say('前の版の記録を引き継ぎました。'); return; }
  save(tidy({ app: 'eitango-cards', version: 1,
    cards: csvToCards(SAMPLE).cards.map(c => ({ ...c, sample: true, ...fresh() })) }));
}

// ---- 読み上げ（端末に入っている英語の声を使う）----
const canSpeak = 'speechSynthesis' in window;
const autoOn = () => canSpeak && store.getItem(AUTO) !== 'off';
function speak(text) {
  if (!canSpeak || !text) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; u.rate = 0.9;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

// ---- 画面 ----
const SCREENS = ['home', 'study', 'done', 'words', 'settings'];
const say = t => { $('msg').textContent = $('msg2').textContent = t; };
const visible = id => !$(id).hidden;
function show(id) {
  if (id !== 'study' && canSpeak) speechSynthesis.cancel();
  SCREENS.forEach(s => { $(s).hidden = s !== id; });
  window.scrollTo(0, 0);
}
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
const isSample = () => state.cards.every(c => c.sample);
const dueText = d => { const n = d - today(); return n <= 0 ? '今日' : n === 1 ? '明日' : `${n}日後`; };

function moreButton(btn, p) {   // 今日の分が終わった人が、もう少し進めるためのボタン
  const n = Math.min(MORE, p.unseen);
  btn.hidden = !n || p.review.length + p.fresh.length > 0;
  btn.textContent = `新しい単語をあと${n}語やる`;
}
function showHome() {
  show('home');
  const p = plan(state.cards), n = p.review.length + p.fresh.length, all = state.cards.length;
  $('todayCount').textContent = n ? `今日は${n}枚` : '今日の分は終わり';
  const next = state.cards.filter(c => c.due !== null).sort((a, b) => a.due - b.due)[0];
  $('todayDetail').textContent = n ? [p.review.length && `復習 ${p.review.length}`, p.fresh.length && `新しい単語 ${p.fresh.length}`].filter(Boolean).join('　')
    : next ? `次の復習は${dueText(next.due)}` : '';
  $('start').hidden = !n;
  moreButton($('more'), p);
  const done = state.cards.filter(c => c.first !== null && c.ivl >= KNOWN_DAYS).length, now = all - done - p.unseen;
  $('nAll').textContent = all; $('nDone').textContent = done; $('nNow').textContent = now; $('nYet').textContent = p.unseen;
  $('mDone').style.width = done / all * 100 + '%'; $('mNow').style.width = now / all * 100 + '%';
  $('sampleBox').hidden = !isSample();
  $('backupBox').hidden = memoryOnly || isSample() || answers() - state.settings.backupLogs < BACKUP_AFTER;
}

// ---- 学習 ----
let queue = [], cur = null, past = [], shownAt = 0, flippedAt = 0;
const TOO_FAST = 300;   // ミリ秒。2回続けて押したとき、次のボタンまで押されるのを防ぐ
const byKey = k => state.cards.find(c => c.key === k);

function begin() {
  say(''); past = [];
  const p = plan(state.cards);
  queue = [...p.review, ...p.fresh].map(c => c.key);
  showCard();
}
function addMore() {
  const s = state.settings, t = today(), p = plan(state.cards);
  const over = state.cards.filter(c => c.first === t).length - s.perDay;   // 設定を減らした日も、ちょうど増やす
  try { save({ ...state, settings: { ...s, extraDay: t, extra: Math.max(0, over) + Math.min(MORE, p.unseen) } }); }
  catch { return say(FULL); }
  begin();
}
const FULL = '保存できませんでした。iPhoneの空き容量を確認してください。';

function showCard(again) {
  cur = byKey(queue[0]);
  if (!cur) return showDone();
  example = again || pickExample(cur);
  show('study');
  $('card').classList.remove('open'); $('sheet').hidden = false;
  drawExample('sheet', false);
  $('left').textContent = `あと${queue.length}枚`;
  const total = past.length + queue.length;
  $('track').setAttribute('aria-valuemax', total); $('track').setAttribute('aria-valuenow', past.length);
  $('track').firstElementChild.style.width = past.length / total * 100 + '%';
  $('undo').disabled = !past.length;
  $('cat').textContent = cur.category || '';
  $('term').textContent = cur.term;
  for (const k of ['meaning', 'hint', 'phrase', 'uses', 'usage', 'notes']) $(k).textContent = '';   // 答えはめくるまで画面に置かない
  $('grades').hidden = true; $('flip').hidden = false;
  $('front').scrollTop = $('back').scrollTop = 0;
  shownAt = performance.now();
}
// 例文の中で、覚えたい単語を目立たせる（figure out → figured it out のような形の変化にも合わせる）
function marked(text, term) {
  const p = el('p'); p.lang = 'en';
  const skip = /^(something|someone|somebody|sth|sb|one's|oneself|~|\.+|…)$/i;
  const ws = term.replace(/\(.*?\)|[\/,].*$/g, ' ').split(/\s+/).filter(w => w && !skip.test(w)).map(w => {
    const safe = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return w.length > 3 ? safe.replace(/[ey]$/i, '') + "[\\w'’]*" : safe;
  });
  let m = null;
  if (ws.length) m = new RegExp('(?<![\\w])' + ws.join("(?:\\s+[\\w'’]+){0,3}?[\\s-]+") + '(?![\\w])', 'i').exec(text);
  if (!m) p.textContent = text;
  else p.append(text.slice(0, m.index), el('mark', m[0]), text.slice(m.index + m[0].length));
  return p;
}
// Color 列の「英語＝訳」で決めた部分に色を付ける。離れた部分は「 / 」で区切る。決めた部分が文にないときは null
function painted(text, parts, lang) {
  const p = el('p'); p.lang = lang;
  let at = 0;
  for (const s of parts ? parts.split(' / ') : []) {
    const i = text.indexOf(s, at);
    if (!s || i < 0) return null;
    p.append(text.slice(at, i), el('mark', s)); at = i + s.length;
  }
  if (!at) return null;
  p.append(text.slice(at));
  return p;
}
const colorOf = (c, n) => (String(c.color || '').split('\n')[n] || '').split('＝');   // 1行目はフレーズ、2行目からは例文
function pair(en, jp, [ce, cj], term) {   // 英文と訳。訳がなければ英文だけ
  const out = [painted(en, ce, 'en') || marked(en, term)];
  if (jp) { const j = painted(jp, cj, 'ja') || el('p', jp); j.className = 'jp'; out.push(j); }
  return out;
}
function drawPhrase(c) {
  const [en, jp] = String(c.phrase || '').split('＝');
  $('phrase').replaceChildren(...(en ? pair(en, jp, colorOf(c, 0), c.term) : [])); $('phrase').hidden = !en;
}
// 例文と訳の組。1つのセルに改行で並べ、訳も同じ順に書く
function examples(c) {
  const lines = v => String(v || '').split('\n').map(s => s.trim());
  const jp = lines(c.exampleJp), ex = lines(c.example).map((en, i) => ({ en, jp: jp[i] || '', color: colorOf(c, i + 1) })).filter(e => e.en);
  return ex.length ? ex : lines(c.cue).filter(Boolean).map(en => ({ en, jp: '', color: [] }));   // 例文がまだない単語は、短い言い回しを出す
}
let example = null;
function pickExample(c) {   // 前回と違う例文をランダムに選ぶ。c.seen は前回の例文
  const all = examples(c), rest = all.filter(e => e.en !== c.seen), from = rest.length ? rest : all;
  return from[Math.floor(Math.random() * from.length)] || null;
}
function drawExample(id, withJp) {
  $(id).replaceChildren();
  if (!example) return;
  const e = example, row = el('div', '', 'use'), words = el('div'), b = $('speak').cloneNode(true);
  b.removeAttribute('id'); b.setAttribute('aria-label', '例文を聞く');
  b.onclick = ev => { ev.stopPropagation(); speak(e.en); };
  words.append(...pair(e.en, withJp && e.jp, e.color, cur.term));
  row.append(words, b); $(id).append(row);
}
// 使い方の説明。最初の見出しより前の文は、意味のすぐ下（hint）に出す。「似た言葉：」のように「：」で終わる行は見出し、その下の行は箇条書きにする
function drawUsage(text) {
  const out = [], hint = []; let list = null;
  for (const line of String(text || '').split('\n').map(s => s.trim()).filter(Boolean)) {
    const m = /^([^：。、]{1,10})：(.*)$/.exec(line);
    if (m) { list = el('ul'); out.push(el('h2', m[1]), list); if (m[2]) list.append(el('li', m[2])); }
    else if (list) {
      const li = el('li'), w = /^([^＝]{1,40})＝(.+)$/.exec(line);
      if (w) li.append(el('b', w[1]), el('span', w[2])); else li.textContent = line;
      list.append(li);
    } else hint.push(el('p', line));
  }
  $('hint').replaceChildren(...hint); $('hint').hidden = !hint.length;
  $('usage').replaceChildren(...out); $('usage').hidden = !out.length;
}
function fitBack() {   // 1画面に入らないときは、読める大きさの範囲で文字を小さくする
  const b = $('back');
  for (let k = 1; k > .79; k -= .04) { b.style.setProperty('--k', k); if (b.scrollHeight <= b.clientHeight) return; }
}
function flip() {
  if (!cur || !visible('study') || $('card').classList.contains('open') || performance.now() - shownAt < TOO_FAST) return;
  for (const k of ['meaning', 'notes']) { $(k).textContent = cur[k] || ''; $(k).hidden = !cur[k]; }
  drawPhrase(cur); drawExample('uses', true); drawUsage(cur.usage);
  $('card').classList.add('open');
  const now = cur, n = past.length;   // 動きが止まる環境でもシートが残らないよう、必ず外す
  setTimeout(() => { if (cur === now && past.length === n && $('card').classList.contains('open')) $('sheet').hidden = true; }, 240);
  $('grades').hidden = false; $('flip').hidden = true;
  document.querySelectorAll('#grades button').forEach(b => {
    const d = nextInterval(cur, +b.dataset.g);
    b.querySelector('small').textContent = d ? `${d}日後` : 'すぐ';
  });
  fitBack();
  flippedAt = performance.now();
  if (autoOn()) speak(cur.term);
}
function answer(g) {
  if (!cur || !visible('study') || !$('card').classList.contains('open') || performance.now() - flippedAt < TOO_FAST) return;
  const step = { key: cur.key, before: JSON.stringify(cur), queue: [...queue], g, example };
  grade(cur, g);
  if (example) cur.seen = example.en;
  try { save(); } catch {
    Object.assign(cur, JSON.parse(step.before));
    showHome(); return say(FULL);
  }
  past.push(step);
  queue.shift();
  if (g === 0) queue.splice(Math.min(5, queue.length), 0, step.key);   // 少し後でもう一度
  showCard();
}
function undo() {
  const step = past.pop();
  if (!step) return;
  const c = byKey(step.key), after = JSON.stringify(c);
  Object.assign(c, { seen: undefined }, JSON.parse(step.before));
  try { save(); } catch { Object.assign(c, JSON.parse(after)); past.push(step); showHome(); return say(FULL); }
  queue = step.queue;
  showCard(step.example);
}
function showDone() {
  show('done');
  const words = new Set(past.map(s => s.key)).size, p = plan(state.cards);
  const soon = state.cards.filter(c => c.due !== null && c.due <= today() + 1).length;
  $('doneText').textContent = `${words}語を練習。明日の復習は${soon}枚。`;
  const weak = [...new Set(past.filter(s => s.g === 0).map(s => s.key))].map(byKey);
  $('weakBox').hidden = !weak.length;
  $('weak').replaceChildren(...weak.map(c => { const li = el('li'); li.append(el('b', c.term), el('span', c.meaning)); return li; }));
  moreButton($('doneMore'), p);
}

// ---- 単語の一覧 ----
function showWords() { show('words'); $('search').value = ''; drawList(); }
function drawList() {
  const q = $('search').value.trim().normalize('NFKC').toLowerCase();
  const hit = state.cards.filter(c => !q || [c.term, c.meaning, c.example, c.cue, c.notes].some(v => String(v || '').normalize('NFKC').toLowerCase().includes(q)));
  $('found').textContent = hit.length ? `${hit.length}語` : '見つかりません';
  $('list').replaceChildren(...hit.map(c => {
    const d = el('details'), s = el('summary');
    s.append(el('b', c.term), el('span', c.meaning, 'sub'));
    const when = c.first === null ? 'まだ出ていません' : `次の復習：${dueText(c.due)}（これまで${c.log.length}回）`;
    d.append(s, el('div', [String(c.phrase || '').replace('＝', '\n'), ...examples(c).map(e => e.jp ? e.en + '\n' + e.jp : e.en), c.usage, c.notes, when].filter(Boolean).join('\n\n'), 'more'));
    return d;
  }));
}

// ---- 設定 ----
function showSettings() {
  show('settings');
  const s = state.settings, unseen = plan(state.cards).unseen;
  if (![...$('perDay').options].some(o => +o.value === s.perDay)) $('perDay').add(new Option(`${s.perDay}語`, s.perDay));
  $('perDay').value = s.perDay;
  $('pace').textContent = unseen && s.perDay ? `残り${unseen}語は約${Math.ceil(unseen / s.perDay)}日でひと通り出ます` : '';
  $('lastBackup').textContent = s.backupDay ? `前回：${today() - s.backupDay === 0 ? '今日' : `${today() - s.backupDay}日前`}` : 'まだありません';
  $('restoreBtn').hidden = !store.getItem(PREV_KEY);
  $('auto').checked = autoOn();
}

// ---- ファイル ----
async function readText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('shift_jis').decode(buf); }      // Excelで保存したCSV
}
function ask(text, yes) {
  return new Promise(res => {
    $('dlgText').textContent = text; $('dlgYes').textContent = yes;
    const done = v => { $('dlg').onclose = null; $('dlg').close(); res(v); };
    $('dlgYes').onclick = () => done(true);
    $('dlgNo').onclick = () => done(false);
    $('dlg').onclose = () => res(false);
    $('dlg').showModal();
  });
}
function replaceState(next) {   // 直前の記録を1つ取っておいてから入れ替える
  const before = store.getItem(PREV_KEY);
  try { store.setItem(PREV_KEY, JSON.stringify(state)); save(next); }
  catch (e) {
    try { before === null ? store.removeItem(PREV_KEY) : store.setItem(PREV_KEY, before); } catch {}
    throw new Error(FULL);
  }
}
async function importCSV(file) {
  try {
    const { cards, skipped } = csvToCards(await readText(file));
    const hadSample = state.cards.some(c => c.sample), m = mergeCards(state.cards, cards);
    replaceState({ ...state, cards: m.cards });
    showHome();
    say([m.added && `${m.added}語を追加`, m.updated && `${m.updated}語の中身を更新`].filter(Boolean).join('、') + 'しました。' + (skipped ? `\n英語か意味が空の行と、重なっている行（${skipped}行）はとばしました。` : '') +
      (hadSample ? '\n見本の単語は外しました。' : ''));
  } catch (e) { showSettings(); say('単語を入れられませんでした。今の単語と記録はそのままです。\n' + e.message); }
}
async function importJSON(file) {
  let s;
  try { s = JSON.parse(await readText(file)); } catch {}
  if (!validState(s) || !s.cards.length) return say('このファイルは、このアプリの控えではないようです。今の記録はそのままです。');
  const n = a => a.filter(c => c.first !== null).length;
  const ok = await ask(`今の記録（${state.cards.length}語、練習した単語${n(state.cards)}語）を、控え（${s.cards.length}語、練習した単語${n(s.cards)}語）と入れ替えますか？\n後から1回だけ元に戻せます。`, '入れ替える');
  if (!ok) return say('入れ替えませんでした。');
  try { replaceState(tidy(s)); showHome(); say('控えから戻しました。'); } catch (e) { say(e.message + '今の記録はそのままです。'); }
}
async function restorePrev() {
  const s = read(PREV_KEY);
  if (!s) return say('前の記録を読めませんでした。今の記録はそのままです。');
  if (!await ask('ファイルを読み込む前の記録に戻しますか？\n今の記録は代わりに取っておくので、もう一度押すと元に戻ります。', '戻す')) return;
  try { replaceState(s); showHome(); say('ファイルを読み込む前の記録に戻しました。'); } catch (e) { say(e.message); }
}
async function exportJSON() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = `eitango-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  const next = { ...state, settings: { ...state.settings, backupDay: today(), backupLogs: answers() } };
  const file = new File([JSON.stringify(next, null, 1)], name, { type: 'application/json' });
  const finish = t => { try { save(next); } catch {} visible('settings') ? showSettings() : showHome(); say(t); };
  if (navigator.maxTouchPoints > 1 && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return finish('控えを保存しました。'); }
    catch (e) { if (e.name === 'AbortError') return say('控えは保存していません。'); }
  }
  const a = el('a');
  a.href = URL.createObjectURL(file); a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  finish(`控え「${name}」を保存しました。`);
}

// ---- ボタン ----
const on = (id, fn) => { $(id).onclick = fn; };
function pick(btns, input, fn) {
  btns.forEach(b => on(b, () => $(input).click()));
  $(input).onchange = async e => { const f = e.target.files[0]; if (f) await fn(f); e.target.value = ''; };
}
load();
pick(['csvBtn', 'csvBtn1'], 'csvFile', importCSV);
pick(['importBtn'], 'jsonFile', importJSON);
on('exportBtn', exportJSON); on('exportBtn1', exportJSON); on('restoreBtn', restorePrev);
on('start', begin); on('more', addMore); on('doneMore', addMore);
on('quit', showHome); on('doneHome', showHome);
on('undo', undo); on('doneUndo', undo);
on('toWords', () => { say(''); showWords(); }); on('toSettings', () => { say(''); showSettings(); });
document.querySelectorAll('.goHome').forEach(b => { b.onclick = () => { say(''); showHome(); }; });
$('search').oninput = drawList;
on('speak', e => { e.stopPropagation(); speak(cur && cur.term); });   // カードはめくらない
on('flip', flip); on('card', flip);
document.querySelectorAll('#grades button').forEach(b => { b.onclick = () => answer(+b.dataset.g); });
$('perDay').onchange = e => {
  try { save({ ...state, settings: { ...state.settings, perDay: +e.target.value } }); say(''); } catch { say(FULL); }
  showSettings();
};
$('auto').onchange = e => { try { store.setItem(AUTO, e.target.checked ? 'on' : 'off'); } catch { say(FULL); } };
$('speak').hidden = $('autoRow').hidden = !canSpeak;
document.addEventListener('keydown', e => {   // Macで使うとき：スペースでめくる、1〜4で選ぶ
  if (!visible('study') || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); flip(); }
  else if ('1234'.includes(e.key)) answer(+e.key - 1);
});
window.addEventListener('resize', () => { if (visible('study') && $('card').classList.contains('open')) fitBack(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && visible('home')) showHome(); });
window.addEventListener('storage', e => { if (e.key === KEY && e.newValue) { load(); showHome(); } });   // 別の画面で進めたとき

const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
$('installHint').hidden = memoryOnly || standalone || !/iPhone|iPad/.test(navigator.userAgent);
$('memoryOnly').hidden = !memoryOnly;
$('exportBtn').hidden = $('lastBackup').hidden = memoryOnly;
showHome();

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
const offline = t => { $('offline').textContent = t; };
if (!memoryOnly && 'serviceWorker' in navigator) {
  offline('圏外で使う準備をしています。');
  const updating = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) say('アプリが新しくなりました。閉じて開き直すと切り替わります。'); });
  navigator.serviceWorker.register('sw.js').catch(() => offline('圏外で使う準備ができませんでした。'));
  navigator.serviceWorker.ready.then(() => offline('圏外でも使えます。'));
} else offline('この開き方では、圏外では使えません。');
