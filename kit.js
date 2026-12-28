// 咲耶ゲームフレームワーク（sakuya-kit）— 咲耶シリーズのブラウザゲームの共通フレームワーク
//
// ゲーム側は「1プレイの中身(update/render)」だけを書き、それ以外は kit が持つ:
//   スタート / ポーズ / 縦持ち案内 / 60Hz固定ループ / キーボード・スティック・
//   ジャイロ・ボタン / 効果音とミュート / 全画面 / スコア登録・ランキング /
//   CNPキャラ / シェア / レトロUI / CLEAR・GAME OVER の演出動画と結果画面
//
// 使い方は README.md。公開APIを変えるときは CHANGELOG.md に書き、
// 破壊的変更ならメジャー番号を上げる（各タイトルはバージョン固定で読んでいる）。
import { injectDom } from "./src/dom.js";
import { createSfx } from "./src/sfx.js";
import { createBgm, loopSong, seqSong, createWriter, hz } from "./src/bgm.js";
import { createGyro } from "./src/gyro.js";
import { createStick } from "./src/stick.js";
import { bindPress, bindHold } from "./src/buttons.js";
import { createRanking, fetchOverall, overallRowsHTML, overallNote } from "./src/ranking.js";
import { createRetro, alpha } from "./src/retro.js";
import { createCnp, CNP_DEFS } from "./src/cnp.js";
import { shareResult, openXIntent, canShareImage } from "./src/share.js";
import { createCutscene } from "./src/cutscene.js";
import { pageTitle } from "./src/brand.js";
import { createCoach, coachDone } from "./src/coach.js";
import { setupOffline } from "./src/offline.js";
import { installAudioGuard, resumeAllAudio, trackAudioContext, setPlaybackAudio } from "./src/audio-guard.js";
import { createResumeStore } from "./src/resume.js";
import { createScore, createLives, createCheckpoint, createCnpRun, createHud } from "./src/play.js";
import {
  setupFullscreenUi,
  supportsFullscreen,
  requestFullscreen,
  exitFullscreen,
  isFullscreenActive,
  isStandaloneApp,
} from "./src/fullscreen.js";

export const VERSION = "0.26.0";

// iOS / iPadOS で、鳴らせる状態にした音が演出動画の解錠などで止まったままになるのを防ぐ（src/audio-guard.js）。
// タイトルの script より先に動くよう、kit の読み込み時に入れる
installAudioGuard();

const escapeHTML = (t) =>
  String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export { CNP_DEFS, alpha, openXIntent, pageTitle, createCoach, coachDone };
// BGM の曲を作る道具（src/bgm.js）。曲そのものはタイトルに書き、kit.bgm.play(曲) か createKit の bgm で流す
export { loopSong, seqSong, createWriter, hz };

// 総合ランキングだけを表示する（シリーズのポータルページ等、ゲームの無いページ用）。
//   mountOverallRanking(document.getElementById("board"), { gasUrl, limit: 50 })
// kit.css を読み込んでおくこと。
export function mountOverallRanking(container, { gasUrl, cnp = true, limit = 10, title = "🏆 咲耶シリーズ 総合ランキング" } = {}) {
  const board = createCnpIfNeeded(cnp);
  container.classList.add("sk-leaderboard", "visible");
  container.innerHTML = `<h2 class="sk-lb-title"></h2><p class="sk-lb-note"></p><ol class="sk-lb-list"><li class="sk-lb-empty">読み込み中...</li></ol>`;
  container.querySelector(".sk-lb-title").textContent = title;
  const list = container.querySelector(".sk-lb-list");
  const note = container.querySelector(".sk-lb-note");
  const reload = () =>
    fetchOverall(gasUrl)
      .then((d) => {
        note.textContent = overallNote(d);
        list.innerHTML = overallRowsHTML(d, board, limit);
        return d;
      })
      .catch(() => {
        list.innerHTML = '<li class="sk-lb-empty">読み込めませんでした</li>';
      });
  reload();
  return { reload };
}
function createCnpIfNeeded(on) {
  return on ? createCnp() : null;
}

const DEFAULT_KEYS = {
  up: ["ArrowUp", "KeyW"],
  down: ["ArrowDown", "KeyS"],
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
};

const TARGET_FRAME_MS = 1000 / 60;
const MAX_CATCHUP_STEPS = 5;

export function createKit(cfg) {
  if (!cfg || !cfg.gameId) throw new Error("sakuya-kit: gameId は必須です");
  const canvas = cfg.canvas || document.getElementById("game");
  if (!canvas) throw new Error("sakuya-kit: canvas が見つかりません");
  const ctx = canvas.getContext("2d");
  // <title>・OGP と画面内のタイトル表記がずれていないか（tools/ogp.html で作った <head> と同じ形か）
  if (cfg.title && document.title && document.title !== pageTitle(cfg)) {
    console.warn(
      `sakuya-kit: <title>「${document.title}」が createKit の title/subtitle から作る表記「${pageTitle(cfg)}」と違います。` +
        "tools/ogp.html で <head> を作り直してください"
    );
  }
  const controls = {
    stick: true,
    stickDigital4: false,
    stickSensitivity: 0.5, // いっぱいに倒したときの推力(キー入力=1)
    // 傾き操作。既定は使わない。true または { autoStart, sensitivity, deadzoneDeg, maxDeg }
    gyro: false,
    gyroSensitivity: 0.55,
    mute: true,
    // BGM だけのオン/オフ（🎵）。既定は createKit に bgm を渡したときだけ出す。
    // kit.bgm.play を自分で呼ぶタイトルは true にする
    music: !!cfg.bgm,
    fullscreen: true,
    keys: DEFAULT_KEYS,
    buttons: [],
    toggles: [],
    // 自動連射。{ onFire, interval, defaultOn, key, button, tapMs }（下の「自動連射」参照）
    autoFire: null,
    // スティックを出せる範囲。"left"（画面の左半分）/ "canvas"（canvas の上ならどこでも）
    stickArea: "left",
    // スティックを上に倒したとき押すボタンの id（ジャンプ等）
    stickUpButton: null,
    // 画面の右半分を押している間押すボタンの id（ボタンが見えにくい端末でも操作できる）
    rightHalfButton: null,
    muteKey: "KeyM",
    // ボタンの並び。"classic"（既定。ボタンと長押しトグルを並べる）/
    // "ab"（A・B の2ボタンと ⚙ 設定。音・全画面・自動連射などは ⚙ のモーダルに入る。F3）
    layout: "classic",
    ...(cfg.controls || {}),
  };
  const AB = controls.layout === "ab";
  // autoStart: スタート時に自動で傾き操作へ切り替える（咲耶スクランブル方式）。
  //            false なら最初はスティックで、📱 のトグルを長押しした人だけ傾き操作になる
  const gyroOpts = controls.gyro
    ? { autoStart: true, deadzoneDeg: 4, maxDeg: 28, ...(controls.gyro === true ? {} : controls.gyro) }
    : null;
  if (gyroOpts && typeof gyroOpts.sensitivity === "number") controls.gyroSensitivity = gyroOpts.sensitivity;
  const isMobile = "ontouchstart" in window || navigator.maxTouchPoints > 0;
  const portraitMQ = window.matchMedia("(orientation: portrait)");

  // ---- 状態 ----
  let phase = "title"; // "title" | "playing" | "over"
  let paused = false;
  let frame = 0;
  let result = null; // { score, cleared, rescued, cnp, progress, newRecord, rank }
  let resultHandled = false;
  let orientationBlocked = false;
  const listeners = {};

  const dom = injectDom(cfg, canvas);
  if (controls.stickArea === "canvas") dom.joyHintCap.textContent = "どこでも押したまま倒す";

  // ---- 左上の「← もどる」（タイトル・結果画面だけ） ----
  // 別のページから来ていて、このタブに戻り先があればそこへ戻る。
  // 新しいタブで開いた・ホーム画面から起動した・URL を直接開いた人は、戻り先がないので naoblock.jp へ。
  // back: false で出さない。文字列なら戻り先がないときの行き先を変える
  const backOn = cfg.back !== false;
  const backHome = typeof cfg.back === "string" ? cfg.back : `https://naoblock.jp/?from=${encodeURIComponent(cfg.gameId)}`;
  const canGoBack = !!document.referrer && window.history.length > 1 && !isStandaloneApp();
  dom.back.href = backHome;
  dom.back.textContent = "← もどる";
  dom.back.setAttribute("aria-label", canGoBack ? "前のページにもどる" : "naoblock.jp（ゲームセンター）へ");
  dom.back.addEventListener("click", (e) => {
    if (!canGoBack) return;
    e.preventDefault();
    window.history.back();
  });

  // canvas の縦横比と、実際の表示の高さ（kit.css の大きさの計算に使う）
  document.documentElement.style.setProperty("--sk-aspect", String(canvas.width / canvas.height));
  const setVh = () => {
    if (window.innerHeight > 80) document.documentElement.style.setProperty("--sk-vh", `${window.innerHeight}px`);
  };
  setVh();
  window.addEventListener("resize", setVh);
  window.addEventListener("orientationchange", () => setTimeout(setVh, 300));
  const status = (msg) => {
    dom.status.textContent = msg || "";
  };

  // up/down/left/right: デジタル(キー)。stickX/Y・gyroX/Y: アナログ -1..1
  const input = {
    up: false,
    down: false,
    left: false,
    right: false,
    stickX: 0,
    stickY: 0,
    gyroX: 0,
    gyroY: 0,
    buttons: {}, // id -> 押下中か
    // キー・スティック・ジャイロを合成した移動量。各軸 -1..1
    axis() {
      const x =
        (input.right ? 1 : 0) - (input.left ? 1 : 0) +
        input.stickX * controls.stickSensitivity +
        input.gyroX * controls.gyroSensitivity;
      const y =
        (input.down ? 1 : 0) - (input.up ? 1 : 0) +
        input.stickY * controls.stickSensitivity +
        input.gyroY * controls.gyroSensitivity;
      return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
    },
  };

  const sfx = createSfx();
  // BGM（src/bgm.js）。ポーズ中・縦持ちの案内中・ページが裏にあるとき・演出動画の間は止め、戻ったら続きから流す
  const bgm = createBgm({
    sfx,
    canPlay: () =>
      !document.hidden && !(phase === "playing" && paused) && !orientationBlocked && !(activeCutscene && activeCutscene.isPlaying()),
  });
  // 画面ごとの曲。{ title, playing, over } のうち書いたものだけ kit が切り替える（null は止める）。
  // 書いていない画面では、タイトルが kit.bgm.play / stop で好きに流せる
  const bgmScenes = cfg.bgm || null;
  function bgmScene(ph) {
    if (!bgmScenes || !(ph in bgmScenes)) return;
    if (bgmScenes[ph]) bgm.play(bgmScenes[ph]);
    else bgm.stop();
  }
  if (bgmScenes && typeof bgmScenes.volume === "number") bgm.setVolume(bgmScenes.volume);
  const retro = createRetro(canvas, () => frame);
  const cnp = cfg.cnp ? createCnp() : null;
  const cnpRun = cnp ? createCnpRun(cnp) : null;
  if (cnp) cnp.run = cnpRun;
  const livesCfg = cfg.lives === true ? {} : cfg.lives;
  const lives = livesCfg ? createLives(livesCfg) : null;
  const score = createScore({
    gameId: cfg.gameId,
    hiScoreKey: cfg.hiScoreKey,
    extendEvery: livesCfg && livesCfg.extendEvery ? livesCfg.extendEvery : 0,
    onExtend: () => {
      if (lives) lives.gain();
      emit("extend");
    },
  });
  const checkpoint = createCheckpoint();
  const hud = createHud({ ctx, canvas, retro, score, lives, cnp, run: cnpRun });
  // オフライン対応（F1）。タイトルに sw.js を置き、offline: true のときだけ
  // CNP の絵は名指しで保存させる（ページの読み込みの記録に載らず、オフラインで出ないことがあった）
  const offline = setupOffline(cfg.offline, { extraUrls: () => (cnp ? cnp.chars.map((ch) => ch.src) : []) });

  // ---- 一時保存と「つづきから」（src/resume.js）。createKit に resume を渡したゲームだけ ----
  const resumeCfg = cfg.resume || null;
  let resumeRow = null; // ⚙ の「つづきを消す」
  const resumeStore = resumeCfg
    ? createResumeStore({
        gameId: cfg.gameId,
        version: resumeCfg.version,
        check: resumeCfg.check,
        onChange: () => refreshResume(),
      })
    : null;
  let resumeRec = null; // いまある保存 { id, data }（画面に出すための控え。始めるときは必ず読み直す）
  let resumeShown = null; // スタートボタンに「つづきから」として出している保存
  const resumeActive = () => !!resumeStore && (typeof resumeCfg.when !== "function" || !!resumeCfg.when());
  function resumeLabel(rec) {
    try {
      return (resumeCfg.label && resumeCfg.label(rec.data)) || "";
    } catch (e) {
      return "";
    }
  }
  function refreshResume() {
    resumeRec = resumeStore.peek();
    if (resumeRow) resumeRow.hidden = !resumeRec;
  }

  const ranking = createRanking({
    dom,
    gasUrl: cfg.gasUrl || "",
    gameId: cfg.gameId,
    cnp,
    isMobile,
    getResult: () => result,
    overall: cfg.overall,
    overallLink: cfg.overallLink,
    overallPreview: cfg.overallPreview,
    maxScore: cfg.maxScore,
    bestOnly: !!cfg.bestOnly,
    registerAll: !!cfg.registerAll,
    labels: cfg.rankingLabels,
    scoreText: cfg.scoreText,
    boards: cfg.boards,
  });

  // ---- CLEAR / GAME OVER の演出動画 ----
  // 既定: GAME OVER は死ぬたびに流れるので飛ばせる＆流している間は結果画面を出さない。
  //       CLEAR は1回きりのご褒美なので飛ばせず、流しながらランキングも出す。
  const csCfg = cfg.cutscenes || {};
  const cutscenes = {};
  for (const [kind, defaults] of [
    ["gameOver", { skippable: true, blockResults: true }],
    ["clear", { skippable: false, blockResults: false }],
  ]) {
    const c = csCfg[kind];
    if (!c) continue;
    cutscenes[kind] = createCutscene({ wrap: dom.wrap, sfx, ...defaults, ...c });
  }
  let activeCutscene = null;
  for (const cs of Object.values(cutscenes)) {
    cs.onEnded(() => {
      if (activeCutscene === cs) activeCutscene = null;
    });
  }
  function skipCutscene() {
    if (!activeCutscene || !activeCutscene.skippable) return false;
    activeCutscene.stop();
    activeCutscene = null;
    return true;
  }
  function stopCutscenes() {
    activeCutscene = null;
    for (const cs of Object.values(cutscenes)) cs.stop();
  }
  // 結果画面を止めている演出があるか（コマが出ている間だけ。出ないなら待たせない）
  const cutsceneBlocking = () =>
    !!activeCutscene && activeCutscene.blockResults && activeCutscene.isPlaying() && activeCutscene.hasFrame();
  // ゲームオーバー演出はいつでも飛ばせる。飛ばしても流し終えたのと同じ結果画面へ進む
  canvas.addEventListener("pointerdown", () => {
    if (phase === "over") skipCutscene();
  });

  function emit(name, ...args) {
    for (const fn of listeners[name] || []) fn(...args);
    const hook = cfg["on" + name[0].toUpperCase() + name.slice(1)];
    if (typeof hook === "function") hook(...args);
  }

  const isPlayable = () => phase === "playing" && !paused && !orientationBlocked;

  // ---- 操作系（タッチ端末のみ） ----
  const stick = controls.stick
    ? createStick({
        dom,
        canvas,
        input,
        // スティックと置き場所の影はタッチ端末だけ（PCで左側をクリックしても出さない）
        isPlayable: () => isMobile && isPlayable(),
        digital4: controls.stickDigital4,
        area: controls.stickArea,
        onUp: controls.stickUpButton ? (up) => pressById(controls.stickUpButton, up, "stick") : null,
      })
    : null;

  const holdButtons = [];
  const pressButtons = [];

  function makeBtn(className, label, aria) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = className;
    b.textContent = label;
    if (aria) b.setAttribute("aria-label", aria);
    dom.pad.appendChild(b);
    return b;
  }

  // ---- 自動連射 ----
  // defaultOn: "touch"（既定。タッチ端末だけ最初からオン）/ true / false
  // button を指定すると、そのボタンを短くタップ(tapMs未満)で切り替え、押し続ける間は通常の押下になる
  //（咲耶ジャンプバグ方式）。指定しなければ 🔫 の長押しトグルを出す（咲耶スクランブル方式）。
  // key（既定 V）でも切り替えられる。
  const af = controls.autoFire
    ? { interval: 10, defaultOn: "touch", key: "KeyV", button: null, tapMs: 250, ...controls.autoFire }
    : null;
  let autoFireOn = af ? (af.defaultOn === "touch" ? isMobile : !!af.defaultOn) : false;
  // AB 配置では、設定で切り替えた自動連射をこの端末に残す
  const AF_KEY = `sakuya-kit:autofire:${cfg.gameId || ""}`;
  if (af && AB) {
    try {
      const v = localStorage.getItem(AF_KEY);
      if (v === "1" || v === "0") autoFireOn = v === "1";
    } catch (e) {
      /* 保存できない環境では既定のまま */
    }
  }
  let autoFireTimer = 0;
  let autoFireToggleUi = null;
  function setAutoFire(on, announce = true) {
    if (!af) return;
    autoFireOn = !!on;
    autoFireTimer = 0;
    if (autoFireToggleUi) autoFireToggleUi.set(autoFireOn);
    const markId = af.button || af.showOn;
    const bdef = markId && buttonDefs.find((d) => d.id === markId);
    if (AB && announce) {
      try {
        localStorage.setItem(AF_KEY, autoFireOn ? "1" : "0");
      } catch (e) {
        /* 無視 */
      }
    }
    if (bdef && bdef.el) bdef.el.classList.toggle("sk-auto-on", autoFireOn);
    if (announce) status(autoFireOn ? "自動連射: オン" : "自動連射: オフ");
    emit("autoFire", autoFireOn);
  }

  // 主ボタン・副ボタン（右端から並ぶ）
  // 1つのボタンを複数の入力元（画面のボタン・キー・スティックの上・画面右半分）から押せるので、
  // 押している入力元の集合で持ち、全部離れたときに離したことにする
  let buttonList = controls.buttons;
  if (AB) {
    // A・B の2つまで。slot（"A" / "B"）が無ければ並び順で A → B
    buttonList = buttonList.map((d, i) => ({ ...d, slot: d.slot || (i === 0 ? "A" : "B") }));
    buttonList.sort((a, b) => a.slot.localeCompare(b.slot));
    if (buttonList.length > 2) console.warn("sakuya-kit: layout \"ab\" のボタンは A・B の2つまでです（3つ目以降は出しません）");
    buttonList = buttonList.slice(0, 2);
  }
  const buttonDefs = buttonList.map((def) => ({ keys: [], ...def, _src: new Set(), _downAt: 0 }));
  for (const def of buttonDefs) {
    input.buttons[def.id] = false;
    const b = AB
      ? makeBtn(`sk-btn sk-ab sk-ab-${def.slot.toLowerCase()}`, "", `${def.slot}: ${def.ariaLabel || def.hint || def.label || def.id}`)
      : makeBtn("sk-btn" + (def.primary ? " sk-primary" : ""), def.label, def.ariaLabel || def.label);
    if (AB) {
      b.innerHTML = `<span class="sk-ab-letter">${def.slot}</span>${def.hint ? `<span class="sk-ab-hint">${escapeHTML(def.hint)}</span>` : ""}`;
    }
    def.el = b;
    bindPress(b, () => pressSource(def, "pad", true), () => pressSource(def, "pad", false));
    pressButtons.push(b);
  }

  function pressSource(def, src, down) {
    if (down) def._src.add(src);
    else def._src.delete(src);
    const now = def._src.size > 0;
    if (src === "pad" && af && af.button === def.id) {
      // 短いタップは自動連射の切り替え（押し続けたら通常の押下）
      if (down) def._downAt = performance.now();
      else if (def._downAt && performance.now() - def._downAt < af.tapMs && phase === "playing" && !paused) {
        setAutoFire(!autoFireOn);
      }
    }
    pressButton(def, now);
  }
  function pressById(id, down, src) {
    const def = buttonDefs.find((d) => d.id === id);
    if (def) pressSource(def, src, down);
  }

  function pressButton(def, down) {
    if (input.buttons[def.id] === down) return;
    input.buttons[def.id] = down;
    if (phase !== "playing" || paused) return;
    if (down && def.onPress) def.onPress();
    if (!down && def.onRelease) def.onRelease();
  }


  // 画面の右半分を押している間、指定のボタンを押す（ボタン自体・入力欄の上は除く）
  const rightHalfTouches = new Set();
  if (controls.rightHalfButton) {
    const touches = rightHalfTouches;
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!isPlayable() || e.clientX < window.innerWidth / 2) return;
        if (e.target && e.target.closest && e.target.closest("button, input, a, .sk-leaderboard")) return;
        touches.add(e.pointerId);
        pressById(controls.rightHalfButton, true, "right");
      },
      { passive: true }
    );
    const up = (e) => {
      if (!touches.delete(e.pointerId)) return;
      if (!touches.size) pressById(controls.rightHalfButton, false, "right");
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  // ---- 設定のモーダル（layout: "ab" のとき。⚙ で開く）----
  const settings = createSettings();
  function createSettings() {
    const root = document.createElement("div");
    root.className = "sk-settings";
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "設定");
    root.innerHTML = `<div class="sk-settings-panel">
        <p class="sk-settings-title">⚙ 設定</p>
        <div class="sk-settings-list"></div>
        <p class="sk-settings-keys"></p>
        <button type="button" class="sk-settings-close">閉じる</button>
      </div>`;
    const list = root.querySelector(".sk-settings-list");
    const keysNote = root.querySelector(".sk-settings-keys");
    let resumeOnClose = false;
    const api = {
      get open() {
        return !root.hidden;
      },
      show() {
        if (!root.parentNode) document.body.appendChild(root);
        resumeOnClose = phase === "playing" && !paused;
        if (resumeOnClose) setPaused(true);
        keysNote.textContent = isMobile ? "" : "キー: P 一時停止 ・ M 音" + (af && af.key ? " ・ V 自動連射" : "") + " ・ Esc 閉じる";
        root.hidden = false;
        const first = list.querySelector("button");
        if (first) first.focus({ preventScroll: true });
      },
      hide() {
        root.hidden = true;
        if (resumeOnClose && phase === "playing") setPaused(false);
        resumeOnClose = false;
      },
      addRow({ id, name, value, onText = "オン", offText = "オフ", onChange, state }) {
        state[id] = !!value;
        const row = document.createElement("button");
        row.type = "button";
        row.className = "sk-set-row";
        row.innerHTML = `<span class="sk-set-name"></span><span class="sk-set-val"></span>`;
        row.querySelector(".sk-set-name").textContent = name;
        const val = row.querySelector(".sk-set-val");
        const render = () => {
          row.classList.toggle("on", state[id]);
          val.textContent = state[id] ? onText : offText;
          row.setAttribute("aria-pressed", state[id] ? "true" : "false");
        };
        render();
        row.addEventListener("click", async () => {
          state[id] = !state[id];
          render();
          if (onChange) await onChange(state[id]);
          render();
        });
        list.appendChild(row);
        return { el: row, render, set: (v) => ((state[id] = !!v), render()) };
      },
      // オン/オフではなく、押すと1回だけ何かする行
      addAction({ name, onClick }) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "sk-set-row sk-set-action";
        row.innerHTML = `<span class="sk-set-name"></span><span class="sk-set-val" aria-hidden="true">▶</span>`;
        row.querySelector(".sk-set-name").textContent = name;
        row.addEventListener("click", onClick);
        list.appendChild(row);
        return row;
      },
    };
    root.querySelector(".sk-settings-close").addEventListener("click", () => api.hide());
    // 枠の外（暗い所）を押しても閉じる
    root.addEventListener("pointerdown", (e) => {
      if (e.target === root) api.hide();
    });
    return api;
  }

  // ---- 確認の窓（つづきを消す前など） ----
  // cancel を渡さなければ、知らせるだけの窓（ボタン1つ）。onOk はタップの中で同期的に呼ぶ（音の解錠が効くように）
  let ask = null; // { close }
  function openAsk({ text, ok = "OK", cancel = null, onOk = null }) {
    if (ask) ask.close();
    const before = document.activeElement;
    const root = document.createElement("div");
    root.className = "sk-settings sk-ask";
    root.setAttribute("role", "alertdialog");
    root.setAttribute("aria-modal", "true");
    root.innerHTML = `<div class="sk-settings-panel"><p class="sk-ask-text"></p><div class="sk-ask-btns"></div></div>`;
    const textEl = root.querySelector(".sk-ask-text");
    textEl.textContent = text;
    root.setAttribute("aria-label", text);
    const btns = root.querySelector(".sk-ask-btns");
    const close = () => {
      if (!ask) return;
      ask = null;
      root.remove();
      window.removeEventListener("keydown", onKey, true);
      if (before && before.isConnected && before.focus) before.focus({ preventScroll: true });
    };
    const add = (label, className, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `sk-settings-close ${className}`;
      b.textContent = label;
      b.addEventListener("click", () => {
        close();
        if (fn) fn();
      });
      btns.appendChild(b);
      return b;
    };
    const cancelBtn = cancel ? add(cancel, "sk-ask-cancel") : null;
    const okBtn = add(ok, "sk-ask-ok", onOk);
    // 窓が出ている間は、うしろのゲームにキーを渡さない（Tab・Enter・Space は窓のボタンに効く）
    function onKey(e) {
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Tab") {
        e.preventDefault();
        const list = [...btns.children];
        const i = list.indexOf(document.activeElement);
        list[(i + (e.shiftKey ? list.length - 1 : 1)) % list.length].focus();
      } else if ((e.key === "Enter" || e.key === " ") && (e.repeat || !btns.contains(document.activeElement))) {
        e.preventDefault(); // 押しっぱなしの連打で決めない・窓の外のボタンを押さない
      }
    }
    window.addEventListener("keydown", onKey, true);
    root.addEventListener("pointerdown", (e) => {
      if (e.target === root) close();
    });
    document.body.appendChild(root);
    ask = { close };
    (cancelBtn || okBtn).focus({ preventScroll: true }); // 消すほうを、うっかり Enter で選ばないように
  }

  // 長押しトグル（ゲーム固有 → ミュート → 全画面 → ジャイロ の順に内側へ）
  const toggleState = {};
  function addToggle({ id, label, labelOff, ariaOn, ariaOff, value, iconState, onChange, name, onText, offText }) {
    if (AB) return settings.addRow({ id, name: name || ariaOn.split(":")[0], value, onText, offText, onChange, state: toggleState });
    const b = makeBtn("sk-btn sk-hold" + (iconState ? " sk-icon-state" : ""), label);
    toggleState[id] = !!value;
    const render = () => {
      const on = toggleState[id];
      b.classList.toggle("on", on);
      b.textContent = on || !labelOff ? label : labelOff;
      b.setAttribute("aria-label", on ? ariaOn : ariaOff);
    };
    render();
    bindHold(
      b,
      async () => {
        toggleState[id] = !toggleState[id];
        render();
        if (onChange) await onChange(toggleState[id]);
        render();
      },
      () => status(`長押しで${ariaOn.split(":")[0]}を切り替えます`)
    );
    holdButtons.push(b);
    return { el: b, render, set: (v) => ((toggleState[id] = !!v), render()) };
  }

  // 自動連射のトグル（🔫）。ボタン方式でないときだけ
  function addToggleLater() {
    return addToggle({
      id: "autofire",
      name: "自動連射",
      label: "🔫",
      ariaOn: "自動連射:オン(長押しでオフ)",
      ariaOff: "自動連射:オフ(長押しでオン)",
      value: autoFireOn,
      onChange: (v) => setAutoFire(v),
    });
  }

  if (af && !af.button) autoFireToggleUi = addToggleLater();
  if (af) setAutoFire(autoFireOn, false);

  for (const t of controls.toggles) {
    addToggle({
      ariaOn: `${t.name || t.id}:オン(長押しでオフ)`,
      ariaOff: `${t.name || t.id}:オフ(長押しでオン)`,
      ...t,
      onChange: async (v) => {
        if (t.onChange) await t.onChange(v);
        status(`${t.name || t.id}: ${v ? "オン" : "オフ"}`);
      },
    });
  }

  // 音のオン/オフ。🔊 の長押しと M キーのどちらからでも。設定はこの端末に残す。
  // BGM を使うタイトル（controls.music）では、効果音 🔊 と BGM 🎵 を別々に切り替えられる
  // （電車の中では BGM だけ消したい、など。2026-11-30 なおなお「効果音とBGMは分けた方が良い」）。
  // M キーは両方をいっしょに切り替える
  const MUTE_KEY = "sakuya-kit:mute";
  const MUSIC_KEY = "sakuya-kit:bgm-mute";
  const musicUi = !!controls.music;
  let soundToggle = null;
  let musicToggle = null;
  try {
    const sfxOff = localStorage.getItem(MUTE_KEY) === "1";
    sfx.setMuted(sfxOff);
    // BGM の設定がまだ無い人は、今までの 🔊（効果音・BGM）の設定を引き継ぐ
    const m = localStorage.getItem(MUSIC_KEY);
    bgm.setMuted(musicUi && m !== null ? m === "1" : sfxOff);
  } catch (e) {
    /* 保存できない環境では毎回オン */
  }
  const anySoundOn = () => !sfx.muted || !bgm.muted;
  function save(key, off) {
    try {
      localStorage.setItem(key, off ? "1" : "0");
    } catch (e) {
      /* 無視 */
    }
  }
  async function setSound(on) {
    setPlaybackAudio(on || (musicUi && !bgm.muted)); // 消音モードでも鳴らす扱いは、音がオンの間だけ
    await sfx.unlock(); // オンに戻した直後から鳴るよう、ここでも起こしておく
    trackAudioContext(sfx.ctx);
    sfx.setMuted(!on);
    save(MUTE_KEY, !on);
    if (!musicUi) bgm.setMuted(!on); // 🎵 が無いタイトルでは、🔊 が BGM もいっしょに切り替える
    if (soundToggle) soundToggle.set(on);
    for (const cs of Object.values(cutscenes)) cs.syncMuted(); // 再生中の演出動画にも即反映
    emit("mute", !on);
    status(on ? "効果音: オン" : "効果音: オフ");
    if (on) sfx.pickup(); // 音量の確認用に一発鳴らす
  }
  async function setMusic(on) {
    setPlaybackAudio(on || !sfx.muted);
    await sfx.unlock();
    trackAudioContext(sfx.ctx);
    bgm.setMuted(!on);
    save(MUSIC_KEY, !on);
    if (musicToggle) musicToggle.set(on);
    emit("bgmMute", !on);
    status(on ? "BGM: オン" : "BGM: オフ");
  }
  if (controls.mute) {
    const name = musicUi ? "効果音" : "効果音・BGM";
    soundToggle = addToggle({
      id: "sound",
      name,
      label: "🔊",
      labelOff: "🔇",
      ariaOn: `${name}:オン(長押しでオフ)`,
      ariaOff: `${name}:オフ(長押しでオン)`,
      value: !sfx.muted,
      onChange: (on) => setSound(on),
    });
    if (musicUi) {
      musicToggle = addToggle({
        id: "music",
        name: "BGM",
        label: "🎵",
        labelOff: "🔕",
        ariaOn: "BGM:オン(長押しでオフ)",
        ariaOff: "BGM:オフ(長押しでオン)",
        value: !bgm.muted,
        onChange: (on) => setMusic(on),
      });
    }
  }

  let fsToggle = null;
  if (controls.fullscreen && supportsFullscreen && isMobile) {
    fsToggle = addToggle({
      id: "fullscreen",
      name: "全画面表示",
      label: "⛶",
      ariaOn: "全画面表示:オン(長押しでオフ)",
      ariaOff: "全画面表示:オフ(長押しでオン)",
      value: false,
      onChange: async (on) => {
        if (on) await requestFullscreen();
        else await exitFullscreen();
        fsToggle.set(isFullscreenActive());
      },
    });
  }

  let gyro = null;
  let gyroToggle = null;
  if (gyroOpts) {
    gyro = createGyro({
      input,
      status,
      onActiveChange: (usingTilt) => {
        // 傾きが効いている間はスティックを受け付けない（足し合わさると勝手に流れる）
        if (stick) stick.setEnabled(!usingTilt);
        if (gyroToggle) gyroToggle.set(gyro.active || (!gyro.userChoiceMade && gyroOpts.autoStart));
      },
    });
    gyro.deadzoneDeg = gyroOpts.deadzoneDeg; // この角度までの傾きは無視（手ぶれ）
    gyro.maxDeg = gyroOpts.maxDeg; // この角度まで傾けると最大入力
    if (gyro.available && isMobile) {
      // アイコンが今のモードを表す: 🕹️ = タップでキー/タッチへ、📱 = タップで傾きへ
      gyroToggle = addToggle({
        id: "gyro",
        name: "移動の操作",
        onText: "傾き",
        offText: "スティック",
        label: "🕹️",
        labelOff: "📱",
        ariaOn: "傾き操作:オン(長押しでキー/タッチ操作へ)",
        ariaOff: "傾き操作:オフ(長押しで傾き操作へ)",
        iconState: true,
        value: gyroOpts.autoStart,
        onChange: async () => {
          await gyro.toggle();
          gyroToggle.set(gyro.active);
        },
      });
    }
  }

  // ⚙ の「つづきを消す」。つづきがあるときだけ出す
  if (resumeStore) {
    resumeRow = settings.addAction({ name: "つづきを消す", onClick: () => askClearResume() });
    refreshResume();
    // ほかのタブで使った・消したとき、ページに戻ってきたときに、ボタンの表示をそろえる
    window.addEventListener("storage", (e) => {
      if (e.key === null || e.key === resumeStore.KEY) refreshResume();
    });
    window.addEventListener("pageshow", refreshResume);
    document.addEventListener("visibilitychange", refreshResume);
  }
  function askClearResume() {
    refreshResume();
    if (!resumeRec) return;
    const label = resumeLabel(resumeRec);
    openAsk({
      text: `つづき${label ? `（${label}）` : ""}を消しますか？\n消すと、もとに戻せません。`,
      ok: "消す",
      cancel: "やめる",
      onOk: () => resumeStore.clear(),
    });
  }

  // ⚙（AB 配置）。A・B の左に置き、押すと設定のモーダルを開く。PC とタイトル画面でも出す
  let settingsBtn = null;
  if (AB) {
    // B を使わないタイトルでも B の場所を空けておき、⚙ をどのタイトルでも同じ位置にする
    if (buttonDefs.length < 2) {
      const spacer = makeBtn("sk-btn sk-ab sk-ab-b sk-ab-spacer", "");
      spacer.setAttribute("aria-hidden", "true");
      spacer.tabIndex = -1;
    }
    settingsBtn = makeBtn("sk-btn sk-settings-btn", "⚙", "設定を開く");
    settingsBtn.addEventListener("click", () => settings.show());
  }

  const fsUi = setupFullscreenUi({
    dom,
    onChange: (active) => {
      if (fsToggle) fsToggle.set(active);
      repositionAll();
    },
  });

  // ---- 位置合わせ（すべて canvas の実寸基準） ----
  // 「はじめから」。つづきがあるときだけ、スタート（＝つづきから）の横に出す
  let freshBtn = null;
  if (resumeStore) {
    freshBtn = document.createElement("button");
    freshBtn.type = "button";
    freshBtn.className = "sk-fresh";
    freshBtn.textContent = "はじめから";
    freshBtn.style.display = "none";
    freshBtn.addEventListener("click", () => {
      freshBtn.blur();
      pressFresh();
    });
    dom.wrap.appendChild(freshBtn);
  }
  const startLabel = dom.start.textContent;
  // スタートボタンを「スタート」⇔「つづきから」に切り替える（変わったときだけ DOM に触る）
  function updateResumeUi() {
    const rec = resumeRec && resumeActive() ? resumeRec : null;
    if ((rec && rec.id) === (resumeShown && resumeShown.id)) return;
    resumeShown = rec;
    dom.start.classList.toggle("sk-start-resume", !!rec);
    if (rec) {
      const note = resumeStore.memoryOnly
        ? "端末に保存できず、閉じると消えます"
        : resumeCfg.note || "始めると、つづきは消えます";
      dom.start.innerHTML = `<b>つづきから</b> <span class="sk-start-where"></span><small></small>`;
      dom.start.querySelector(".sk-start-where").textContent = resumeLabel(rec);
      dom.start.querySelector("small").textContent = note;
    } else dom.start.textContent = startLabel;
    if (startShown) positionStart();
  }

  const startAnchor = cfg.startAnchor || { x: canvas.width / 2, y: canvas.height - 34 };
  let startShown = false;
  let backShown = false;
  let feedbackShown = false;
  let shareShown = false;
  let pauseShown = null;
  let padShown = null;

  function positionStart() {
    const rect = canvas.getBoundingClientRect();
    let left = startAnchor.x * (rect.width / canvas.width);
    let top = startAnchor.y * (rect.height / canvas.height);
    // 中心合わせなので、縁に近いと半分がはみ出す。実寸で内側へクランプする
    const halfW = dom.start.offsetWidth / 2;
    const halfH = dom.start.offsetHeight / 2;
    const inset = 6;
    left = Math.max(halfW + inset, Math.min(rect.width - halfW - inset, left));
    top = Math.max(halfH + inset, Math.min(rect.height - halfH - inset, top));
    // canvas が外枠より狭いと（横持ちの Safari など）左右に余白ができる。その分を足してゲーム画面の中心に合わせる
    const ox = canvas.offsetLeft;
    const oy = canvas.offsetTop;
    dom.start.style.left = `${ox + left}px`;
    dom.start.style.top = `${oy + top}px`;
    if (freshBtn && resumeShown) {
      // 「はじめから」は「つづきから」の右。入らなければ左
      const gap = 10;
      const w = freshBtn.offsetWidth;
      const right = left + halfW + gap;
      freshBtn.style.left = `${ox + (right + w <= rect.width - inset ? right : Math.max(inset, left - halfW - gap - w))}px`;
      freshBtn.style.top = `${oy + top}px`;
    }
    if (shareShown) positionShare();
  }
  function positionBack() {
    dom.back.style.left = `${canvas.offsetLeft + 8}px`;
    dom.back.style.top = `${canvas.offsetTop + 8}px`;
  }
  function positionFeedback() {
    // canvas の右下（transform で自分の右下を合わせる）。feedbackSide: "left" なら左下（自分の左下を合わせる）
    const left = cfg.feedbackSide === "left" ? canvas.offsetLeft + 8 : canvas.offsetLeft + canvas.offsetWidth - 8;
    dom.feedback.style.left = `${left}px`;
    dom.feedback.style.top = `${canvas.offsetTop + canvas.offsetHeight - 8}px`;
    if (shareShown) positionShare();
  }
  // シェアは、左の並びなら「次は？」の右。スタートなどに当たるとき（ラリーなど）と右の並びでは、1段上に置く。
  // 右の並びで横に足すと、咲耶カートの「リベンジする？」に当たるため
  function positionShare() {
    const btn = dom.shareQuick;
    const right = cfg.feedbackSide !== "left";
    btn.classList.toggle("sk-feedback-up", right);
    if (right) return;
    const b = btn.getBoundingClientRect();
    const gap = 8;
    const hitUp = 17; // 押せる範囲が見た目より上へ広い分（kit.css）
    const hits = [dom.start, freshBtn].some((el) => {
      const r = el && el.getBoundingClientRect();
      return r && r.width && r.left < b.right + gap && r.right > b.left - gap && r.top < b.bottom && r.bottom > b.top - hitUp;
    });
    btn.classList.toggle("sk-feedback-up", hits || b.right > canvas.getBoundingClientRect().right - gap);
  }
  function positionPause() {
    const rect = canvas.getBoundingClientRect();
    dom.pause.style.left = `${canvas.offsetLeft + rect.width / 2}px`;
    dom.pause.style.top = `${canvas.offsetTop + rect.height / 2}px`;
  }
  const PAD_INSET = 8;
  function positionPad() {
    const rect = canvas.getBoundingClientRect();
    dom.pad.style.setProperty("--pad-right", `${window.innerWidth - rect.right + PAD_INSET}px`);
    dom.pad.style.setProperty("--pad-bottom", `${window.innerHeight - rect.bottom + PAD_INSET}px`);
  }
  function positionOrientation() {
    const rect = canvas.getBoundingClientRect();
    const o = dom.orientation;
    o.style.left = "0px";
    o.style.top = "0px";
    o.style.width = `${rect.width}px`;
    o.style.height = "auto";
    // heightで固定するとSafariのアドレスバー分縮んだときに中身がはみ出す
    o.style.minHeight = `${rect.height}px`;
  }
  function repositionAll() {
    if (startShown) positionStart();
    if (backShown) positionBack();
    if (feedbackShown) positionFeedback();
    if (pauseShown) positionPause();
    if (padShown) positionPad();
    if (orientationBlocked) positionOrientation();
    if (stick) stick.reposition();
  }
  window.addEventListener("resize", repositionAll);
  // 書体の読み込み・全画面の切り替えなどで、ボタンや canvas の大きさが変わったら置き直す
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => repositionAll());
    ro.observe(canvas);
    ro.observe(dom.start);
    ro.observe(dom.wrap); // 外枠だけ幅が変わると canvas の左右の余白が動く
  }

  // ---- 縦持ち案内（スマホのみ。毎フレーム引き直す） ----
  // iOS の orientationchange はメディアクエリ更新より先に発火することがあるので、
  // イベントだけに頼らず loop から毎フレーム評価する
  let orientationApplied = null;
  function updateOrientation() {
    const block = isMobile && portraitMQ.matches;
    orientationBlocked = block;
    if (block === orientationApplied) return;
    if (block) positionOrientation();
    dom.orientation.classList.toggle("visible", block);
    orientationApplied = block;
  }

  // ---- 表示の切り替え（毎フレーム。DOMに触るのは変化した時だけ） ----
  const resultsBlocked = () =>
    cutsceneBlocking() || (typeof cfg.resultsBlocked === "function" ? !!cfg.resultsBlocked() : false);

  function updateUi() {
    const waiting = phase !== "playing";
    const blocked = resultsBlocked();
    const showStart = waiting && !blocked;
    if (resumeStore) {
      updateResumeUi();
      freshBtn.style.display = showStart && resumeShown ? "" : "none";
    }
    dom.start.style.display = showStart ? "" : "none";
    dom.fsPlay.hidden = !(showStart && !fsUi.standalone) || orientationBlocked;
    if (showStart && !startShown) positionStart();
    startShown = showStart;

    const showBack = backOn && showStart && !orientationBlocked;
    if (showBack !== backShown) {
      dom.back.style.display = showBack ? "" : "none";
      if (showBack) positionBack();
      backShown = showBack;
    }

    // 結果画面の右下（feedbackSide: "left" なら左下）に、感想と開発ボードへの入口。演出動画の間・縦持ちの案内の間は出さない
    const showFeedback = !!dom.feedback && phase === "over" && showStart && !orientationBlocked;
    if (showFeedback !== feedbackShown) {
      dom.feedback.style.display = showFeedback ? "" : "none";
      if (showFeedback) positionFeedback();
      dom.leaderboard.classList.toggle("sk-community-off", showFeedback);
      feedbackShown = showFeedback;
    }

    const showPause = phase === "playing";
    if (showPause !== pauseShown) {
      dom.pause.style.display = showPause ? "" : "none";
      if (showPause) positionPause();
      pauseShown = showPause;
    }

    // AB 配置では ⚙ をいつでも出し、A・B はタッチ端末のプレイ中だけ出す
    const showPad = AB ? !orientationBlocked && !cutsceneBlocking() : isMobile && phase === "playing" && !orientationBlocked;
    if (AB) dom.pad.classList.toggle("sk-ab-idle", !(isMobile && phase === "playing"));
    if (showPad !== padShown) {
      dom.pad.classList.toggle("visible", showPad);
      if (showPad) positionPad();
      if (!showPad && stick) stick.release();
      padShown = showPad;
    }
    if (stick) stick.updateHint();

    // ランキングはタイトル・結果画面で出す。結果が出たら一度だけ登録フォームを判定する
    const showBoard = waiting && !blocked;
    ranking.setVisible(showBoard);
    if (phase === "over" && !blocked && !resultHandled) {
      resultHandled = true;
      if (result && result.rank && ranking.qualifies(result.score)) ranking.showForm();
      else ranking.hideForm();
    }
    if (!showBoard) ranking.hideForm();

    const shareOn = !!cfg.share && phase === "over" && !blocked && result &&
      (cfg.share.when === "always" || result.cleared);
    dom.share.classList.toggle("visible", !!shareOn);
    const showQuick = !!dom.shareQuick && !!shareOn && feedbackShown;
    if (showQuick !== shareShown) {
      shareShown = showQuick;
      dom.shareQuick.style.display = showQuick ? "" : "none";
      if (showQuick) positionShare();
      else shareNotice("");
    }

    // プレイ中(タッチ端末)だけページのスクロール/pull-to-refreshを止める
    document.body.classList.toggle("sk-playing-lock", isMobile && phase === "playing");
  }

  // ---- ポーズ ----
  function setPaused(p) {
    if (phase !== "playing") return;
    paused = !!p;
    dom.pause.textContent = paused ? "▶" : "⏸";
    dom.pause.classList.toggle("paused", paused);
    dom.pause.setAttribute("aria-label", paused ? "再開" : "一時停止");
    // 押したままポーズすると、再開直後に押しっぱなし扱いになるのを防ぐ
    if (paused) resetInputs();
    status(paused ? "一時停止中" : "");
    emit("pause", paused);
  }
  dom.pause.addEventListener("click", () => setPaused(!paused));

  // ---- 入力のリセット（ポーズ・タブ切替・通知の割り込み） ----
  function resetInputs() {
    input.up = input.down = input.left = input.right = false;
    input.gyroX = input.gyroY = 0;
    if (stick) stick.release();
    for (const def of buttonDefs) {
      if (def.el && def.el._skReset) def.el._skReset();
      def._src.clear();
      input.buttons[def.id] = false;
    }
    for (const b of holdButtons) if (b._skReset) b._skReset();
    emit("inputReset");
  }
  // 画面から指が全部離れたのに、スティックやボタンが押しっぱなしで残るときの保険。
  // 端末によっては pointerup / pointercancel がまれに届かず、スティックが倒れたままになる
  // （咲耶スクランブルとジャンプバグで「右に倒したまま戻せない」が起きた）。
  // touchend / touchcancel は別の経路で届くので、残りの指が0本になったらタッチの入力を全部離す。
  // キーボードの入力には触らない
  function releaseTouchInputs() {
    if (stick) stick.release();
    if (controls.rightHalfButton && rightHalfTouches.size) {
      rightHalfTouches.clear();
      pressById(controls.rightHalfButton, false, "right");
    }
    for (const def of buttonDefs) {
      def._downAt = 0; // 離し損ねた指を「短いタップ」と数えて自動連射を切り替えない
      if (def.el && def.el._skReset) def.el._skReset();
      for (const src of [...def._src]) if (!src.startsWith("key:")) def._src.delete(src);
      pressButton(def, def._src.size > 0);
    }
  }
  const onTouchEnd = (e) => {
    if (e.touches && e.touches.length === 0) releaseTouchInputs();
  };
  window.addEventListener("touchend", onTouchEnd, { passive: true });
  window.addEventListener("touchcancel", onTouchEnd, { passive: true });
  window.addEventListener("blur", resetInputs);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) resetInputs();
  });

  // ---- キーボード ----
  // 入力欄にフォーカスがある間はゲーム操作キーを奪わない
  const isTyping = (e) => {
    const t = e.target;
    return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  };
  const dirOf = (code) => Object.keys(controls.keys).find((k) => controls.keys[k].includes(code));
  window.addEventListener("keydown", (e) => {
    // 設定のモーダルを開いている間は、Esc で閉じる以外のキーをゲームに渡さない
    if (settings.open) {
      if (e.code === "Escape") {
        settings.hide();
        e.preventDefault();
      }
      return;
    }
    if (cfg.onKeyDown && cfg.onKeyDown(e) === false) return;
    if (isTyping(e)) return;
    if (phase === "over" && skipCutscene()) {
      e.preventDefault();
      return;
    }
    const dir = dirOf(e.code);
    if (dir) {
      input[dir] = true;
      e.preventDefault();
      return;
    }
    const btn = buttonDefs.find((d) => d.keys.includes(e.code));
    if (btn) {
      if (!e.repeat) pressSource(btn, "key:" + e.code, true);
      e.preventDefault();
      return;
    }
    if (controls.muteKey && e.code === controls.muteKey && !e.repeat) {
      if (musicUi) {
        const on = !anySoundOn();
        setSound(on);
        setMusic(on);
      } else setSound(sfx.muted);
      e.preventDefault();
    } else if (af && af.key && e.code === af.key && !e.repeat) {
      if (phase === "playing" && !paused) setAutoFire(!autoFireOn);
      e.preventDefault();
    } else if ((e.code === "KeyP" || e.code === "Escape") && !e.repeat) {
      setPaused(!paused);
      e.preventDefault();
    } else if ((e.code === "Enter" || e.code === "Space") && phase !== "playing" && !resultsBlocked()) {
      if (freshBtn && e.target === freshBtn) return; // 「はじめから」を選んでいるときは、そのボタンに渡す
      pressStart();
      e.preventDefault();
    }
  });
  window.addEventListener("keyup", (e) => {
    if (isTyping(e)) return;
    const dir = dirOf(e.code);
    if (dir) {
      input[dir] = false;
      return;
    }
    const btn = buttonDefs.find((d) => d.keys.includes(e.code));
    if (btn) pressSource(btn, "key:" + e.code, false);
  });

  // ---- ピンチズーム封じ（プレイ中のみ） ----
  ["gesturestart", "gesturechange", "gestureend"].forEach((type) => {
    document.addEventListener(type, (e) => {
      if (isMobile && phase === "playing") e.preventDefault();
    });
  });
  document.addEventListener(
    "touchmove",
    (e) => {
      if (isMobile && phase === "playing" && e.touches.length > 1) e.preventDefault();
    },
    { passive: false }
  );

  // ---- スタート ----
  // AudioContext の再開も iOS のジャイロ許可も「ユーザー操作の延長」でないと効かない。
  // resume() を先に await すると操作由来の許可が切れるので、呼び出しだけ同期的に出す。
  let starting = false;
  // resume: 使う保存の id（「つづきから」）／ fresh: 消してよい保存の id（「はじめから」で確かめたもの）
  async function requestStart({ resume = null, fresh = null } = {}) {
    if (starting) return;
    starting = true;
    try {
      // iPad・iPhone の消音モードでもゲームの音が鳴るよう、メディア再生として扱ってもらう（音がオンのときだけ）
      setPlaybackAudio(anySoundOn());
      const audio = sfx.unlock();
      trackAudioContext(sfx.ctx);
      // 演出動画もユーザー操作が必要なので、ここが唯一の解錠点（読み込みもここから始まる）。
      // iOS ではこの無音の再生で、いま鳴らせる状態にした音が止まることがあるので、解錠が済んだら再開させる
      for (const cs of Object.values(cutscenes)) cs.unlock(resumeAllAudio);
      emit("startGesture"); // その他、ユーザー操作の中で済ませたい処理
      if (isMobile && controls.fullscreen) requestFullscreen().then(() => fsUi.sync());
      if (gyro && gyro.available && isMobile) {
        if (!gyro.userChoiceMade && gyroOpts.autoStart) {
          await gyro.enableIfAvailable();
          // iOSの許可ダイアログ表示中に AudioContext が suspended に戻ることがある
          await sfx.unlock();
        } else if (gyro.active) {
          gyro.recalibrate();
        }
      }
      await audio;
      resumeAllAudio(); // 全画面・ジャイロの許可ダイアログの後にも、止まった音を戻しておく
      // つづきは、ゲームが始まる（相手や面が見える）直前のここで読み直して使い切る。
      // ほかのタブで先に使われていたら始めない
      if (resume !== null) {
        const data = resumeStore.use(resume);
        if (data === null) return resumeGone();
        start({ resume: data });
      } else if (resumeActive()) {
        const rec = resumeStore.peek();
        if (rec && rec.id !== fresh) return resumeGone(); // 確かめていない保存は消さない
        resumeStore.clear();
        start();
      } else start();
    } finally {
      starting = false;
    }
  }
  function resumeGone() {
    refreshResume();
    openAsk({
      text: resumeRec
        ? "つづきの中身が、ほかの画面で変わりました。\nもう一度えらんでください。"
        : "このつづきは、もうありません。\nほかの画面で始めたか、消したようです。",
    });
  }
  // スタートボタン・Enter・kit.start()。つづきを出しているときは「つづきから」
  function pressStart() {
    if (!resumeStore || !resumeActive()) return requestStart();
    const known = resumeRec;
    refreshResume();
    if ((known && known.id) !== (resumeRec && resumeRec.id)) return resumeGone(); // 見せていた保存とちがう
    return requestStart({ resume: resumeRec && resumeRec.id });
  }
  function pressFresh() {
    refreshResume();
    if (!resumeRec) return requestStart();
    const id = resumeRec.id;
    const label = resumeLabel(resumeRec);
    openAsk({
      text: `はじめから遊びますか？\nつづき${label ? `（${label}）` : ""}は消えます。`,
      ok: "はじめから",
      cancel: "やめる",
      onOk: () => requestStart({ fresh: id }),
    });
  }
  dom.start.addEventListener("click", () => pressStart());

  function start(info) {
    result = null;
    resultHandled = false;
    paused = false;
    dom.pause.classList.remove("paused");
    dom.pause.textContent = "⏸";
    dom.pause.setAttribute("aria-label", "一時停止");
    shareNotice("");
    stopCutscenes();
    ranking.hideForm();
    resetInputs();
    if (stick) stick.resetTeaching();
    // ランキングまで下りてから遊び直したときは、ゲーム画面へ戻す
    if (window.scrollY > 0) window.scrollTo({ top: 0 });
    score.reset();
    if (lives) lives.reset();
    checkpoint.reset();
    if (cnpRun) cnpRun.reset();
    autoFireTimer = 0;
    phase = "playing";
    bgmScene("playing");
    if (!gyro || !gyro.active) {
      status(cfg.help && cfg.help.playing ? cfg.help.playing : isMobile ? "画面の左側を押したまま倒すと移動できます" : "");
    }
    if (info) emit("start", info);
    else emit("start");
  }

  // ---- ゲームから呼ぶ: 1プレイの終了 ----
  function gameOver(r = {}) {
    if (phase !== "playing") return;
    const rescued = r.rescued || (cnpRun ? cnpRun.list() : []);
    const finalScore = Math.floor(r.score != null ? r.score : score.value);
    result = {
      score: finalScore,
      cleared: !!r.cleared,
      rescued,
      cnp: r.cnp != null ? r.cnp : rescued.length,
      progress: r.progress != null ? Math.max(0, Math.min(100, Math.round(r.progress))) : r.cleared ? 100 : null,
      newRecord: score.commit(finalScore),
      ghost: r.ghost || null, // 走りの影（文字列）。登録するとき一緒に送る
      rank: r.rank !== false, // false：上位に入る点でも、ランキングの登録の窓を出さない（練習・勝ち抜き戦の途中など）
    };
    phase = "over";
    paused = false;
    bgmScene("over");
    resetInputs();
    status("");
    // 音は動画側を使う。動画が無い/間に合わない/再生できないときだけジングルを鳴らす
    const jingle = () => {
      if (cfg.jingle === false) return;
      if (result.cleared) sfx.clear();
      else sfx.gameOver();
    };
    const cs = cutscenes[result.cleared ? "clear" : "gameOver"];
    if (cs && cs.canPlayThrough()) {
      activeCutscene = cs;
      cs.play(jingle);
    } else {
      jingle();
    }
    emit("gameOver", result);
  }

  // ---- シェア ----
  // お知らせは、下のシェアのボタンの下と、結果画面の並びの上（スクロールなしで見える）の両方に出す。
  // 上のほうは結果の絵に重なるので、しばらくしたら消す。X の画面を開いている間（このページが隠れている間）は数えない
  const NOTICE_SEC = 8;
  let noticeTimer = 0;
  // お知らせが無い間、下のボタンの下には「押すと何が起きるか」を出す。共有メニューが使えないとき（パソコンなど）だけ（0.26.0〜）
  const shareHint = cfg.share && !canShareImage() ? "画像を保存して、X の投稿画面を開きます" : "";
  dom.shareStatus.textContent = shareHint;
  function shareNotice(msg) {
    dom.shareStatus.textContent = msg || shareHint;
    const box = dom.shareQuickMsg;
    if (!box) return;
    clearInterval(noticeTimer);
    box.textContent = msg;
    box.hidden = !msg;
    if (!msg) return;
    let left = NOTICE_SEC;
    noticeTimer = setInterval(() => {
      if (document.visibilityState === "hidden" || --left > 0) return;
      clearInterval(noticeTimer);
      box.hidden = true;
    }, 1000);
  }
  if (cfg.share) {
    const shareBtns = [dom.shareBtn, dom.shareQuick].filter(Boolean);
    let sharing = false; // どちらのボタンを続けて押しても1回だけ
    const share = async () => {
      if (sharing || !result) return;
      sharing = true;
      for (const b of shareBtns) b.disabled = true;
      shareNotice("");
      try {
        await shareResult({
          text: cfg.share.text(result),
          canvas: cfg.share.image ? cfg.share.image(result) : canvas,
          fileName: cfg.share.fileName || `${cfg.gameId}-result.png`,
          pageUrl: cfg.share.url,
          status: shareNotice,
        });
      } finally {
        // PC はすぐ終わるので、二度押しの2回目が通らないよう少し待つ
        setTimeout(() => {
          sharing = false;
          for (const b of shareBtns) b.disabled = false;
        }, 600);
      }
    };
    for (const b of shareBtns) b.addEventListener("click", share);
  }

  // ---- 結果画面（全タイトル共通の見た目） ----
  // GAME OVER: 暗幕 → 演出動画(再生中のみ) → 流し終えたら「GAME OVER / PUSH START」
  // CLEAR    : 暗幕 → 上に動画(流し終えたら静止画) → 下に「CLEAR / SCORE」
  //            ここに PUSH START は描かない（真下に明滅するスタートボタンが出るため）
  const rs = { clearTitle: "CLEAR", gameOverTitle: "GAME OVER", mediaWidth: 560, ...(cfg.resultScreen || {}) };
  function drawMedia(m, y) {
    const w = rs.mediaWidth;
    const h = w * (m.h / m.w);
    const x = (canvas.width - w) / 2;
    const top = y == null ? (canvas.height - h) / 2 : y;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 20;
    ctx.drawImage(m.src, x, top, w, h);
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = retro.colors.gold;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, top + 1, w - 2, h - 2);
    ctx.restore();
    return { x, y: top, w, h, video: m.video };
  }
  function drawResultScreen() {
    const c = retro.colors;
    const cleared = result.cleared;
    const cs = cutscenes[cleared ? "clear" : "gameOver"];
    ctx.save();
    ctx.fillStyle = cleared ? "rgba(6, 20, 16, 0.75)" : "rgba(0, 0, 0, 0.72)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = "center";
    if (!cleared) {
      const m = cs && activeCutscene === cs ? cs.media() : null;
      if (m && m.video) {
        // 演出中は動画だけを見せ、文字は流し終えてから出す
        const rect = drawMedia(m);
        if (rs.decorate) rs.decorate(ctx, { kind: "gameOver", rect, result, playing: true, kit });
        ctx.restore();
        return;
      }
      ctx.fillStyle = c.danger;
      ctx.font = retro.font(34);
      ctx.fillText(rs.gameOverTitle, canvas.width / 2, canvas.height / 2 - 16);
      if (retro.blinkOn()) {
        ctx.fillStyle = c.ink;
        ctx.font = retro.font(12);
        ctx.fillText("PUSH START", canvas.width / 2, canvas.height / 2 + 32);
      }
      if (rs.decorate) rs.decorate(ctx, { kind: "gameOver", rect: null, result, playing: false, kit });
    } else {
      let textTop = canvas.height / 2 - 30;
      const m = cs ? cs.media() : null;
      let rect = null;
      if (m) {
        rect = drawMedia(m, 20);
        textTop = rect.y + rect.h + 42;
      }
      ctx.fillStyle = c.gold;
      ctx.font = retro.font(30);
      ctx.fillText(rs.clearTitle, canvas.width / 2, textTop);
      ctx.fillStyle = c.ink;
      ctx.font = retro.font(14);
      ctx.fillText(`SCORE ${String(result.score).padStart(7, "0")}`, canvas.width / 2, textTop + 36);
      // 画像の左右の余白に救出ロスターを並べる等は decorate で足す
      if (rs.decorate) rs.decorate(ctx, { kind: "clear", rect, result, playing: !!(m && m.video), kit });
    }
    ctx.restore();
  }

  // ---- 60Hz 固定ステップのループ ----
  // 30fpsしか出ない端末でもゲーム内時間が遅れないよう、足りない分は update を追加で回す
  let acc = 0;
  let last = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    bgm.sync();
    if (!Number.isFinite(ts)) ts = last || 0;
    if (!last) last = ts;
    let elapsed = ts - last;
    last = ts;
    if (elapsed > 1000) elapsed = TARGET_FRAME_MS; // タブ復帰時は追いつこうとしない
    acc += elapsed;
    updateOrientation();
    let steps = 0;
    while (acc >= TARGET_FRAME_MS && steps < MAX_CATCHUP_STEPS) {
      frame++;
      if (phase === "over" && cfg.updateWhenOver && cfg.update) {
        // 結果画面の裏でも演出（爆発の余韻・明滅など）を動かしたいタイトル向け
        cfg.update(kit);
      } else if (phase === "playing" && !paused && !orientationBlocked) {
        if (cnpRun) cnpRun.tick();
        if (af && autoFireOn && af.onFire && ++autoFireTimer >= af.interval) {
          autoFireTimer = 0;
          af.onFire(kit);
        }
        if (cfg.update) cfg.update(kit);
      }
      acc -= TARGET_FRAME_MS;
      steps++;
    }
    if (steps === MAX_CATCHUP_STEPS) acc = 0;
    updateUi();
    if (cfg.render) cfg.render(ctx, kit);
    if (phase === "over" && result && cfg.resultScreen !== false) drawResultScreen();
    if (phase === "playing" && paused) retro.pauseOverlay(isMobile);
  }

  // ---- 初期表示 ----
  if (isMobile) {
    status(
      cfg.help && cfg.help.mobile
        ? cfg.help.mobile
        : gyro && gyro.available && gyroOpts.autoStart
          ? "スタートを押すと、対応端末では傾き操作に切り替わります"
          : "画面の左側を押したまま倒すと移動、右下のボタンで操作できます"
    );
  } else {
    status(cfg.help && cfg.help.pc ? cfg.help.pc : "キーボードで操作できます（Pキーで一時停止）");
  }

  // canvas はCSSのfont-familyを見ないので、描画前にレトロ書体を明示ロードする
  if (document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load('16px "Press Start 2P"'), document.fonts.load('16px "DotGothic16"')])
      .then(() => {
        if (startShown) positionStart();
      })
      .catch(() => {});
  }

  const kit = {
    VERSION,
    canvas,
    ctx,
    input,
    sfx,
    retro,
    cnp,
    ranking,
    offline,
    settings: { open: () => settings.show(), close: () => settings.hide(), get isOpen() { return settings.open; } },
    gyro,
    isMobile,
    status,
    gameOver,
    setPaused,
    start: () => pressStart(),
    resetInputs,
    toggle: (id) => toggleState[id],
    // 画面のボタン要素（溜め表示など、見た目をゲーム側で変えたいとき用）
    buttonEl: (id) => {
      const d = buttonDefs.find((x) => x.id === id);
      return d ? d.el : null;
    },
    // 一時保存（createKit に resume を渡したゲームだけ。無ければ null）
    resume: resumeStore && {
      save: (data) => resumeStore.save(data),
      read: () => resumeStore.read(),
      clear: () => resumeStore.clear(),
      use: () => resumeStore.use(),
    },
    score,
    lives,
    checkpoint,
    hud,
    autoFire: {
      get on() {
        return autoFireOn;
      },
      set: (v) => setAutoFire(v),
      toggle: () => setAutoFire(!autoFireOn),
    },
    setSound,
    setMusic,
    bgm,
    cutscene: {
      get playing() {
        return !!activeCutscene && activeCutscene.isPlaying();
      },
      get kind() {
        return activeCutscene ? (activeCutscene === cutscenes.clear ? "clear" : "gameOver") : null;
      },
      skip: skipCutscene,
      videos: cutscenes,
    },
    on(name, fn) {
      (listeners[name] = listeners[name] || []).push(fn);
      return kit;
    },
    get phase() {
      return phase;
    },
    get paused() {
      return paused;
    },
    get frame() {
      return frame;
    },
    get result() {
      return result;
    },
    get orientationBlocked() {
      return orientationBlocked;
    },
  };

  // ブラウザは画面に触るまで音を出せない。BGM を流したい画面（タイトルなど）では、最初に触ったときに鳴らし始める
  function bgmGesture() {
    if (!bgm.song || bgm.muted || (sfx.ctx && sfx.ctx.state === "running")) return;
    setPlaybackAudio(anySoundOn());
    sfx.unlock();
    trackAudioContext(sfx.ctx);
  }
  for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, bgmGesture, { capture: true, passive: true });
  bgmScene("title");

  ranking.start();
  requestAnimationFrame(loop);
  return kit;
}
