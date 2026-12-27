// はじめての人への操作ガイド（0.12.0〜）。咲耶フットボールのバックログから（2026-11-29 なおなお「遊び方がわからない」）
//
// 決まった順に「次へ」で読ませるのではなく、ゲームから届く合図（emit）で進む。
//   - いまの1手だけを光らせて、ちび咲耶の吹き出しで言う（光る枠・吹き出しはタップを素通りさせる。押せるのは「とばす」だけ）
//   - when() が false の間は、wait の文を出して待つ（例：シュートが飛んでくるまで）
//   - 最後まで行くか「とばす」で「済み」を端末に覚え、次からは出さない（進み具合も覚えるので、途中でやめても続きから）
//
// 使い方（ゲーム側）:
//   const coach = createCoach({ id: "sakuya-football", avatar: "assets/coach-sakuya.png", steps, canShow, onDone });
//   coach.start();              // 出してよい場面になったら
//   coach.emit("pass");         // 人が操作したとき（その段の on に入っていれば次へ）
//   coach.tick();               // 毎フレーム（位置合わせと when の見直し。変わったときだけ DOM に触る）
//
// steps: [{ id, text, on, target, when, wait, then, next }]
//   text   : 文（<b> 可）。関数なら毎回呼ぶ
//   on     : 進む合図の名前（文字列か配列）
//   target : 光らせる場所。要素・CSS セレクター・{ left, top, width, height }・それらの配列（同時押し）、またはそれを返す関数。無ければ枠を出さない
//            要素（ボタン）なら、枠に加えてボタンそのものを点滅させる（.sk-coach-hot）。シリーズのきまり「押すボタンを光らせる」（2026-11-29）
//   when   : この段をいま出せるか（無ければいつでも）。false の間は wait を出す（wait も無ければ隠す）
//            合図は、届いた瞬間に when が true か、直前の tick でこの段の案内を出していれば受け付ける
//            （パスは蹴った「あと」に emit するとボールを持っていないので、そこで止まらないように。2026-11-29）
//   then   : この段を終えたときに呼ぶ（例：攻撃の練習から守備の練習へ切り替える）。「つぎへ」で飛ばしたときも呼ぶ
//   next   : false なら「つぎへ」を出さない（0.23.0〜。スタートを押すまで先へ進めない段など、飛ばしても何も起きない所）
//
// dock: () => { left, top, width, height }（0.13.0〜）
//   吹き出しを、光らせる場所の近くではなく、決まった場所（ゲーム画面の横のパネルなど）に収める。
//   遊ぶ場所の上に吹き出しが重なって見えない、という声から（咲耶フットボール、2026-11-29 なおなお）。null を返す間はいつもどおり
// 吹き出しの「つぎへ」でその段だけ飛ばせる（できない操作で止まらないように）。「とばす」はガイドをぜんぶやめる

const PRAISE_MS = 1100;
const FINALE_MS = 4200;

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 覚えられなければ次も出る */ } },
};

// その端末で、もうガイドを終えた（または「とばす」を押した）か
export function coachDone(id) {
  return store.get(`${id}:coach-done`) === "1";
}

export function createCoach({ id, avatar = "", steps, canShow = () => true, onDone = null, finale = "これで準備OK！", praise = "いいね！", dock = null }) {
  const DONE = `${id}:coach-done`, STEP = `${id}:coach-step`;
  let index = Math.max(0, Math.min(steps.length, +store.get(STEP) || 0));
  let stopped = coachDone(id) || index >= steps.length;
  let running = false;
  let flash = null; // { text, until }：ほめる・おわりの一言
  let shownKey = ""; // いま出している中身（変わったときだけ DOM に触る）
  let readyIndex = -1; // 直前の tick で、案内（when が true）を出していた段
  let hot = []; // いま光らせているボタン
  let fitKey = ""; // dock の中で文字を収めた時の中身と大きさ

  const ring = document.createElement("div");
  ring.className = "sk-coach-ring";
  ring.hidden = true;
  const bubble = document.createElement("div");
  bubble.className = "sk-coach";
  bubble.setAttribute("role", "status");
  bubble.hidden = true;
  bubble.innerHTML =
    (avatar ? `<img class="sk-coach-face" src="${avatar}" alt="" width="48" height="46">` : "") +
    `<div class="sk-coach-body"><p class="sk-coach-text"></p><div class="sk-coach-foot"><span class="sk-coach-count"></span><button type="button" class="sk-coach-next">つぎへ ›</button><button type="button" class="sk-coach-skip">とばす</button></div></div>`;
  const textEl = bubble.querySelector(".sk-coach-text");
  const countEl = bubble.querySelector(".sk-coach-count");
  const nextEl = bubble.querySelector(".sk-coach-next");
  document.body.append(ring, bubble);

  const finish = (skipped) => {
    stopped = true;
    running = false;
    store.set(DONE, "1");
    store.set(STEP, String(steps.length));
    if (!skipped) flash = { text: finale, until: performance.now() + FINALE_MS };
    else hide();
    if (onDone) onDone({ skipped });
  };
  bubble.querySelector(".sk-coach-skip").addEventListener("click", (e) => { e.stopPropagation(); finish(true); });
  nextEl.addEventListener("click", (e) => { e.stopPropagation(); advance(false); });
  // いまの段を終えて次へ（praise: ほめる一言を出すか）
  function advance(praise_) {
    const s = steps[index];
    if (stopped || !s) return;
    readyIndex = -1;
    index++;
    store.set(STEP, String(index));
    if (s.then) s.then();
    if (index >= steps.length) finish(false);
    else if (praise_) flash = { text: praise, until: performance.now() + PRAISE_MS };
  }

  function setHot(els) {
    if (els.length === hot.length && els.every((e, i) => e === hot[i])) return;
    for (const e of hot) e.classList.remove("sk-coach-hot");
    hot = els;
    for (const e of hot) e.classList.add("sk-coach-hot");
  }

  function hide() {
    setHot([]);
    if (!ring.hidden) ring.hidden = true;
    if (!bubble.hidden) bubble.hidden = true;
    shownKey = "";
  }

  // target を { rect, els } に（els は光らせるボタン）
  function resolve(target) {
    if (!target) return { rect: null, els: [] };
    let t = typeof target === "function" ? target() : target;
    const list = (Array.isArray(t) ? t : [t]).map((x) => (typeof x === "string" ? document.querySelector(x) : x)).filter(Boolean);
    const els = [], rects = [];
    for (const x of list) {
      const r = x.getBoundingClientRect ? x.getBoundingClientRect() : x;
      if (!r || !(r.width > 0 && r.height > 0)) continue;
      rects.push(r);
      if (x instanceof Element) els.push(x);
    }
    if (!rects.length) return { rect: null, els: [] };
    const left = Math.min(...rects.map((r) => r.left)), top = Math.min(...rects.map((r) => r.top));
    const right = Math.max(...rects.map((r) => r.left + r.width)), bottom = Math.max(...rects.map((r) => r.top + r.height));
    return { rect: { left, top, width: right - left, height: bottom - top, right, bottom }, els };
  }
  const rectOf = (target) => resolve(target).rect;

  // dock の中に文字を収める：まず顔を外し、それでも入らなければ字を小さくする（10px まで）
  function fitDock(d) {
    const key = `${shownKey}|${Math.round(d.width)}x${Math.round(d.height)}`;
    if (key === fitKey) return;
    fitKey = key;
    bubble.classList.remove("sk-coach-noface");
    bubble.style.fontSize = "";
    const over = () => bubble.scrollHeight > bubble.clientHeight + 1; // 枠の太さを除いた中身の高さで比べる
    if (!over()) return;
    bubble.classList.add("sk-coach-noface");
    for (let fs = 12; fs >= 10 && over(); fs -= 0.5) bubble.style.fontSize = `${fs}px`;
  }

  function place(r) {
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    const pad = 6;
    const d = dock ? rectOf(dock) : null;
    bubble.classList.toggle("sk-coach-docked", !!d);
    if (!d) { bubble.classList.remove("sk-coach-noface"); bubble.style.fontSize = ""; fitKey = ""; }
    if (r) {
      Object.assign(ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
      if (ring.hidden) ring.hidden = false;
    } else if (!ring.hidden) ring.hidden = true;
    if (d) {
      Object.assign(bubble.style, { left: `${d.left}px`, top: `${d.top}px`, width: `${d.width}px`, maxHeight: `${d.height}px` });
      fitDock(d);
      return;
    }
    bubble.style.maxHeight = "";
    const bw = Math.min(320, vw - 16);
    bubble.style.width = `${bw}px`;
    const bh = bubble.offsetHeight;
    let left, top;
    if (r) {
      left = Math.max(8, Math.min(vw - bw - 8, r.left + r.width / 2 - bw / 2));
      top = r.top - pad - 10 - bh;
      if (top < 8) top = Math.min(vh - bh - 8, r.bottom + pad + 10);
    } else {
      left = (vw - bw) / 2;
      top = 12;
    }
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
  }

  function show(key, text, count, r, els = [], next = true) {
    setHot(els);
    if (nextEl.hidden === next) nextEl.hidden = !next;
    if (key !== shownKey) {
      shownKey = key;
      textEl.innerHTML = text;
      countEl.textContent = count;
      bubble.hidden = false;
      bubble.classList.remove("sk-coach-in");
      void bubble.offsetWidth; // 出し直すたびに、ふわっと出す
      bubble.classList.add("sk-coach-in");
    }
    place(r);
  }

  const textOf = (s) => (typeof s === "function" ? s() : s);

  const api = {
    get active() { return !stopped; },
    get step() { return stopped ? null : steps[index] || null; },
    get index() { return index; },
    // ガイドを出し始める（もう済んでいれば何もしない）
    start() { if (!stopped) running = true; },
    // 一度しまう（結果画面・タイトルへもどったとき）。進み具合は覚えたまま
    pause() { running = false; flash = null; hide(); },
    // 人が操作した。いまの段の合図なら次へ
    emit(name) {
      if (stopped || !running) return;
      const s = steps[index];
      if (!s) return;
      const on = Array.isArray(s.on) ? s.on : [s.on];
      if (!on.includes(name) || (s.when && readyIndex !== index && !s.when())) return;
      advance(true);
    },
    // いまの段を飛ばす（吹き出しの「つぎへ」と同じ）
    next() { advance(false); },
    // i 番目の段へ（例：練習で「守備」を選んだら守備の段から）。then は呼ばない
    goto(i) {
      if (stopped) return;
      index = Math.max(0, Math.min(steps.length - 1, i));
      readyIndex = -1;
      flash = null;
      store.set(STEP, String(index));
    },
    // 毎フレーム呼ぶ
    tick() {
      if (flash && performance.now() > flash.until) flash = null;
      if (flash && canShow() && !document.querySelector(".sk-orientation.visible")) {
        show(`flash:${flash.text}`, flash.text, "", null);
        if (!ring.hidden) ring.hidden = true;
        return;
      }
      // 縦持ちの「横向きにしてね」が出ている間は出さない（光らせる場所が隠れている）
      const blocked = !!document.querySelector(".sk-orientation.visible");
      if (stopped || !running || blocked || !canShow()) { readyIndex = -1; hide(); return; }
      const s = steps[index];
      const ok = !s.when || s.when();
      readyIndex = ok ? index : -1;
      const text = ok ? textOf(s.text) : textOf(s.wait);
      if (!text) { hide(); return; }
      const t = ok ? resolve(s.target) : { rect: null, els: [] };
      show(`${index}:${ok}:${text}`, text, `${index + 1}/${steps.length}`, t.rect, t.els, s.next !== false);
    },
    // もう一度はじめから（設定などから呼ぶ）
    reset() {
      store.set(DONE, "0");
      store.set(STEP, "0");
      index = 0;
      readyIndex = -1;
      stopped = false;
      flash = null;
    },
    // 「とばす」と同じ
    skip() { finish(true); },
  };
  return api;
}
