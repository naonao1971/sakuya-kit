// ランキング (Google スプレッドシート + Apps Script) とスコア登録フォーム。
// 1本の Apps Script を全タイトルで共有し、?game=<gameId> でシートを分ける
// （gas/apps-script.gs）。
import { escapeHTML } from "./dom.js";
import { parseRescued } from "./cnp.js";

// モバイルだとフォームがcanvasより下にあり、スクロールしないと気づけない。
// ただし即スクロールするとCLEAR画面を見る前に飛ぶので、少し見せてから誘導する
const FORM_SCROLL_DELAY_MS = 2000;
const X_ID_RE = /^[A-Za-z0-9_]{1,15}$/;
// 登録したニックネームとX IDを次回のフォームに入れておく（この端末・このドメインだけ）
const PLAYER_STORE_KEY = "sakuya-kit:player";

function loadPlayer() {
  try {
    return JSON.parse(localStorage.getItem(PLAYER_STORE_KEY) || "null") || {};
  } catch (e) {
    return {};
  }
}
function savePlayer(p) {
  try {
    localStorage.setItem(PLAYER_STORE_KEY, JSON.stringify(p));
  } catch (e) {
    /* プライベートブラウズ等では保存しない */
  }
}

// この端末で登録した人の X ID（ニックネーム → X ID）。registerAll で1台を回して遊ぶときに使う
const FAMILY_STORE_KEY = "sakuya-kit:players";
const FAMILY_MAX = 20;
function knownPlayers() {
  const list = readJSON(FAMILY_STORE_KEY, []);
  return Array.isArray(list) ? list.filter((p) => p && p.nickname) : [];
}
function knownXid(nickname) {
  const p = knownPlayers().find((q) => q.nickname === nickname);
  return (p && String(p.xid || "")) || "";
}
function rememberPlayer({ nickname, xid }) {
  writeJSON(FAMILY_STORE_KEY, [{ nickname, xid: xid || "" }, ...knownPlayers().filter((p) => p.nickname !== nickname)].slice(0, FAMILY_MAX));
}

// 端末の localStorage を JSON で読み書きする（保存できない環境では何もしない）
function readJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v == null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}
function writeJSON(key, v) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch (e) {
    /* 無視 */
  }
}
const newRecordId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

// X のアイコンが読めるかで、アカウントの実在を確かめる（送信待ちの記録を送る直前に使う）
function checkXid(username, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const img = new Image();
    const t = setTimeout(() => resolve(null), timeoutMs); // 分からない
    img.onload = () => (clearTimeout(t), resolve(true));
    img.onerror = () => (clearTimeout(t), resolve(isOffline() ? null : false));
    img.src = "https://unavatar.io/x/" + encodeURIComponent(username);
  });
}

function withParams(gasUrl, params) {
  const u = new URL(gasUrl);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

// どのタイトルから来たか分かるように ?from=<gameId> を付ける（#board などのアンカーは残る）
function withFrom(url, gameId) {
  try {
    const u = new URL(url);
    if (gameId) u.searchParams.set("from", gameId);
    return u.toString();
  } catch (e) {
    return url;
  }
}

// Xのアイコンとリンク
function xHTML(rawXid) {
  const xid = String(rawXid || "").replace(/^@/, "").trim();
  if (!X_ID_RE.test(xid)) return "";
  return `<img class="sk-lb-avatar" src="https://unavatar.io/x/${encodeURIComponent(xid)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
     <a class="sk-lb-xlink" href="https://x.com/${encodeURIComponent(xid)}" target="_blank" rel="noopener noreferrer">@${escapeHTML(xid)}</a>`;
}

const medalOf = (rank) => (rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `${rank}`);

// CNPロスター。救出キャラを持たない記録では出さない
export function rosterHTML(cnp, rescued) {
  if (!cnp) return "";
  const got = parseRescued(rescued, cnp.chars.length);
  if (!got.size) return "";
  const slots = cnp.chars
    .map((ch) => {
      const on = got.has(ch.no);
      const img = on ? `<img src="${escapeHTML(ch.src)}" alt="" onerror="this.remove()">` : "";
      return `<span class="sk-lb-slot${on ? " got" : ""}" style="--h:${ch.hue}" title="${escapeHTML(ch.label)}">${img}</span>`;
    })
    .join("");
  return `<span class="sk-lb-roster">${slots}<span class="sk-lb-roster-count">${got.size}/${cnp.chars.length}</span></span>`;
}

// 記録の2段目（クリア / 進行度 / CNP の体数）。ロスター（番号の一覧）がある記録は roster 側で見せる
function subLineHTML(cnp, r, labels) {
  const parts = [];
  if (r.cleared === true || r.cleared === "TRUE") parts.push(escapeHTML(labels.clear));
  else if (r.progress != null && r.progress !== "") parts.push(`${escapeHTML(labels.progress)} ${Math.floor(Number(r.progress) || 0)}%`);
  const hasList = cnp && parseRescued(r.rescued, cnp.chars.length).size > 0;
  if (!hasList && r.cnp != null && r.cnp !== "" && cnp) parts.push(`CNP ${Number(r.cnp) || 0}/${cnp.chars.length}`);
  return parts.length ? `<span class="sk-lb-sub">${parts.join(" ・ ")}</span>` : "";
}

// ── 総合ランキング ──
// GAS の ?action=overall が返す { games, players, maxPerGame } を描く
export function overallRowsHTML(data, cnp, limit = 10) {
  const players = (data && data.players) || [];
  if (!players.length) return '<li class="sk-lb-empty">まだ記録がありません</li>';
  const games = data.games || [];
  const max = data.maxPerGame || 1000;
  return players
    .slice(0, limit)
    .map((p, i) => {
      const chips = games
        .map((g) => {
          const e = p.games && p.games[g.id];
          const pts = e ? e.points : "—";
          const top = e && e.points >= max ? " sk-lb-game-top" : "";
          return `<span>${escapeHTML(g.title)} <span class="sk-lb-game-pts${top}">${pts}</span></span>`;
        })
        .join("");
      return `<li class="sk-lb-row">
          <span class="sk-lb-rank">${medalOf(i + 1)}</span>
          <span class="sk-lb-name">${escapeHTML(p.nickname)}</span>
          <span class="sk-lb-xname">${xHTML(p.xid)}</span>
          <span class="sk-lb-score">${Math.floor(Number(p.total) || 0)}pt</span>
          <span class="sk-lb-games">${chips}</span>
          ${rosterHTML(cnp, p.rescued) ||
            (cnp && p.cnpBest ? `<span class="sk-lb-sub">CNP 最高 ${p.cnpBest}/${cnp.chars.length}</span>` : "")}
        </li>`;
    })
    .join("");
}

export function overallNote(data) {
  const n = ((data && data.games) || []).length;
  const max = (data && data.maxPerGame) || 1000;
  return `各タイトルの自己ベスト ÷ そのタイトルの1位 × ${max} の合計（対象 ${n} タイトル／X IDが同じ記録は同じ人として合算）`;
}

export function fetchOverall(gasUrl) {
  return fetch(withParams(gasUrl, { action: "overall" }), { cache: "no-store" }).then((r) => r.json());
}

// 総合ランキングの中で、この端末で登録した人の順位（X ID があれば X ID、なければニックネームで探す）
export function overallRankOf(data, player) {
  const players = (data && data.players) || [];
  const xid = String((player && player.xid) || "").replace(/^@/, "").toLowerCase();
  const name = String((player && player.nickname) || "");
  if (!xid && !name) return null;
  const i = players.findIndex((p) =>
    xid ? String(p.xid || "").replace(/^@/, "").toLowerCase() === xid : !p.xid && p.nickname === name,
  );
  return i < 0 ? null : { rank: i + 1, total: Math.floor(Number(players[i].total) || 0), count: players.length };
}

export function createRanking({
  dom,
  gasUrl,
  gameId,
  cnp,
  isMobile,
  getResult,
  overall = true,
  overallLink = "https://naoblock.jp/#board",
  overallPreview = 3,
  maxScore = null,
  labels = {},
  bestOnly = false,
  // true: 10位に入らない点でも登録できる（0.21.0〜）。家族や友だちで1台を回して遊ぶときのため
  registerAll = false,
  // 行に足すもの（0.16.0〜）。記録 r を受け取って HTML の文字列を返す（ニックネームの前に出る）。
  // r.stage（どのステージ・絵の記録か）を見て、サムネやリンクを出すのに使う。文字を出すときはタイトル側で escape する
  rowExtra = null,
  // スコアの見せ方（0.22.0〜）。記録 r を受け取って文字を返す（タイムを競うゲームで「1分15.80秒」と出すなど）。並びは今までどおり score の大きい順
  scoreText = null,
}) {
  const L = { clear: "クリア", progress: "進行", ...labels };
  let cache = [];
  let tab = "game";
  let overallData = null;
  let overallLoading = null;
  let xidState = "empty"; // "empty" | "loading" | "found" | "error"
  let xidToken = 0;
  let scrollTimer = null;
  let autoXid = ""; // registerAll: 欄に自動で入れた X ID（打ち込まれたものと見分ける）
  let lastEntry = null; // registerAll: いま登録した人（表の上に「いま〇位」と出す）

  const endpoint = () => (gasUrl ? withParams(gasUrl, { game: gameId }) : "");

  // ── オフラインのスコアを後で送る（F2） ──
  // 送れなかった記録は「送信待ち」として端末にため、つながったとき（online）と次に開いたときに送る。
  // 最後に取れた TOP10 も端末に残し、オフラインではそれで表示と TOP10 入りの判定をする
  const OUTBOX_KEY = `sakuya-kit:outbox:${gameId}`;
  const RANK_CACHE_KEY = `sakuya-kit:rank:${gameId}`;
  let outbox = readJSON(OUTBOX_KEY, []);
  if (!Array.isArray(outbox)) outbox = [];
  let showingSaved = false; // 端末に残した TOP10 を出しているか
  let flushing = false;
  const overallOn = !!gasUrl && overall !== false;
  // 総合タブは TOP3 だけ見せ、続きは naoblock.jp（ゲームセンター）へ。overallLink: false で従来どおり TOP10 を出す
  const moreUrl = overallLink ? withFrom(overallLink, gameId) : "";
  const overallLimit = moreUrl ? overallPreview : 10;

  // ── 「このゲーム / 総合」の切り替え ──
  function setTab(next) {
    tab = next;
    for (const b of dom.lbTabs.querySelectorAll(".sk-lb-tab")) {
      b.setAttribute("aria-selected", String(b.dataset.tab === tab));
    }
    dom.lbList.hidden = tab !== "game";
    dom.lbOverall.hidden = tab !== "overall";
    dom.lbTitle.textContent = tab === "overall" ? `🏆 総合ランキング TOP${overallLimit}` : "🏆 TOP10 ランキング";
    if (tab === "overall") loadOverall(false);
  }
  if (overallOn) {
    dom.lbTabs.hidden = false;
    for (const b of dom.lbTabs.querySelectorAll(".sk-lb-tab")) {
      b.addEventListener("click", () => setTab(b.dataset.tab));
    }
  }

  function renderOverall() {
    dom.lbOverallNote.textContent = overallData ? overallNote(overallData) : "";
    dom.lbOverallList.innerHTML = overallData
      ? overallRowsHTML(overallData, cnp, overallLimit)
      : '<li class="sk-lb-empty">読み込み中...</li>';
    const me = moreUrl && overallData ? overallRankOf(overallData, loadPlayer()) : null;
    dom.lbOverallMe.hidden = !me;
    dom.lbOverallMe.textContent = me ? `あなたは総合 ${me.rank}位（${me.total}pt／${me.count}人中）` : "";
    dom.lbOverallMore.hidden = !moreUrl;
    if (moreUrl) dom.lbOverallMore.href = moreUrl;
  }

  // force=false なら一度読んだものを使い回す（タブを行き来するたびに通信しない）
  function loadOverall(force) {
    if (!overallOn) return Promise.resolve(null);
    if (overallData && !force) {
      renderOverall();
      return Promise.resolve(overallData);
    }
    if (overallLoading) return overallLoading;
    renderOverall();
    overallLoading = fetchOverall(gasUrl)
      .then((d) => {
        overallData = d;
        return d;
      })
      .catch(() => {
        overallData = { games: [], players: [] };
        return overallData;
      })
      .finally(() => {
        overallLoading = null;
        renderOverall();
      });
    return overallLoading;
  }

  // registerAll: 10位に入らなかった人にも、登録できたことと順位が分かるようにする
  function entryHTML() {
    if (!lastEntry) return "";
    // 送信待ちの間は、表にある前の記録を見つけて「登録しました」と出してしまわないように、何も出さない
    if (outbox.some((r) => r.id === lastEntry.id)) return "";
    const i = cache.findIndex(
      (r) => playerKey(r) === playerKey(lastEntry) && (bestOnly || Number(r.score) === lastEntry.score),
    );
    if (i < 0) return ""; // まだ取り直していない・送信待ち
    // GAS が返すのは上位100件まで。それより下は順位を出せないので、何も出さない
    return `<li class="sk-lb-empty sk-lb-entry">登録しました！ ${escapeHTML(lastEntry.nickname)}さんは いま${i + 1}位</li>`;
  }

  function scoreLabel(r) {
    const n = Math.floor(Number(r.score) || 0);
    if (!scoreText) return String(n);
    try {
      return String(scoreText(r) ?? n);
    } catch (e) {
      console.warn("sakuya-kit: scoreText でエラー", e);
      return String(n);
    }
  }

  // いちばん上の人の走り（影）を取る。{ nickname, score, data } か、無ければ null（影を使わないゲーム・古い GAS・通信できないとき）
  function fetchGhost() {
    if (!gasUrl || isOffline()) return Promise.resolve(null);
    return fetch(withParams(gasUrl, { game: gameId, action: "ghost" }), { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => (d && d.ghost && typeof d.ghost.data === "string" ? d.ghost : null))
      .catch(() => null);
  }

  function render() {
    const pending =
      entryHTML() +
      (outbox.length
        ? `<li class="sk-lb-empty sk-lb-pending">送信待ち ${outbox.length}件 ― つながったら自動で登録します</li>`
        : "");
    if (!cache.length) {
      dom.lbList.innerHTML =
        (isOffline()
          ? '<li class="sk-lb-empty">オフラインのため、ランキングは表示できません</li>'
          : '<li class="sk-lb-empty">まだ記録がありません</li>') + pending;
      return;
    }
    const note = showingSaved ? '<li class="sk-lb-empty sk-lb-offline">オフライン中 ― 最後に取得したランキングです</li>' : "";
    dom.lbList.innerHTML = note + pending + cache
      .slice(0, 10)
      .map((r, i) => {
        const medal = medalOf(i + 1);
        const xPart = xHTML(r.xid);
        const deviceIcon = r.device === "モバイル" ? "📱" : r.device === "PC" ? "💻" : "";
        let extra = "";
        if (rowExtra) {
          try {
            extra = rowExtra(r) || "";
          } catch (e) {
            console.warn("sakuya-kit: rowExtra でエラー", e);
          }
        }
        return `<li class="sk-lb-row">
            <span class="sk-lb-rank">${medal}</span>
            <span class="sk-lb-name">${extra ? `<span class="sk-lb-extra">${extra}</span>` : ""}${deviceIcon ? `<span title="${escapeHTML(r.device)}">${deviceIcon}</span> ` : ""}${escapeHTML(r.nickname)}</span>
            <span class="sk-lb-xname">${xPart}</span>
            <span class="sk-lb-score">${escapeHTML(scoreLabel(r))}</span>
            ${subLineHTML(cnp, r, L)}
            ${rosterHTML(cnp, r.rescued)}
          </li>`;
      })
      .join("");
  }

  // ランキングを取り直す。取れたら端末に残し、取れなければ端末に残した分を出す
  // bestOnly: 1人1行（その人のいちばん高い記録だけ）。人の見分け方は GAS の総合と同じ
  // （X ID があれば X ID・大文字小文字は区別しない、無ければニックネーム）
  const playerKey = (r) => {
    const x = String(r.xid || "").trim().replace(/^@/, "").toLowerCase();
    return x ? `x:${x}` : `n:${String(r.nickname || "").trim()}`;
  };
  const bestPerPlayer = (list) => {
    const seen = new Set();
    return list.filter((r) => {
      const k = playerKey(r);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  function fetchList() {
    if (!gasUrl) {
      render();
      return Promise.resolve(false);
    }
    return fetch(endpoint(), { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        cache = (d.records || []).slice().sort((a, b) => b.score - a.score);
        if (bestOnly) cache = bestPerPlayer(cache);
        showingSaved = false;
        writeJSON(RANK_CACHE_KEY, cache.slice(0, 10));
        render();
        return true;
      })
      .catch(() => {
        if (!cache.length) {
          const saved = readJSON(RANK_CACHE_KEY, []);
          if (Array.isArray(saved) && saved.length) {
            cache = saved;
            showingSaved = true;
          }
        }
        render();
        return false;
      });
  }
  function load() {
    return fetchList().then((ok) => {
      if (ok && outbox.length) flushOutbox();
    });
  }

  function postRecord(record) {
    return fetch(endpoint(), { method: "POST", body: JSON.stringify({ action: "add", game: gameId, record }) }).then((r) =>
      r.json()
    );
  }

  // 送信待ちを古い順に送る。通信できなければそこで止め、残りは次の機会に
  async function flushOutbox() {
    if (flushing || !outbox.length || !gasUrl || isOffline()) return;
    flushing = true;
    let sent = 0;
    try {
      while (outbox.length) {
        const rec = { ...outbox[0] };
        if (rec.xidPending) {
          // オフラインで入れた X ID は、送る直前に確かめる。見つからなければ外して送る
          const ok = rec.xid ? await checkXid(rec.xid) : true;
          if (ok === null) break; // まだつながっていない
          if (!ok) rec.xid = "";
          delete rec.xidPending;
        }
        let d;
        try {
          d = await postRecord(rec);
        } catch (e) {
          break; // 通信できない。残りは次に
        }
        if (!d.success) console.warn("sakuya-kit: 送信待ちの記録を GAS が受け付けませんでした", d.error, rec);
        outbox.shift(); // 成功（同じ記録IDで入れ済みも含む）か、受け付けられない記録は消す
        writeJSON(OUTBOX_KEY, outbox);
        sent++;
      }
    } finally {
      flushing = false;
    }
    if (sent) {
      fetchList();
      if (overallData || tab === "overall") loadOverall(true);
    } else render();
  }
  window.addEventListener("online", () => flushOutbox());

  function qualifies(score) {
    if (!(score > 0)) return false;
    // 上限を超える記録は GAS が断るので、フォームを出さない（出すと「登録に失敗」になるだけ）
    if (maxScore != null && score > maxScore) {
      console.warn(`sakuya-kit: スコア ${score} が maxScore ${maxScore} を超えています`);
      return false;
    }
    if (registerAll) return true;
    if (bestOnly) {
      // 前に登録した名前で、もう同じかそれより高い記録があれば出さない（登録しても表は変わらないので）
      const saved = loadPlayer();
      if (saved.nickname) {
        const mine = cache.find((r) => playerKey(r) === playerKey(saved));
        if (mine && score <= Number(mine.score)) return false;
      }
    }
    if (cache.length < 10) return true;
    return score > cache[9].score;
  }

  function setVisible(v) {
    dom.leaderboard.classList.toggle("visible", !!v);
  }

  function scrollToForm() {
    if (!dom.register.classList.contains("visible")) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    dom.register.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    try {
      dom.nick.focus({ preventScroll: true });
    } catch (e) {
      /* preventScroll未対応は無視 */
    }
  }

  function showForm() {
    dom.register.classList.add("visible");
    if (registerAll) {
      lastEntry = null;
      render();
      const score = Number((getResult() || {}).score) || 0;
      const top10 = cache.length < 10 || score > cache[9].score;
      dom.registerMsg.textContent = top10
        ? "TOP10入り！ニックネームを登録してください"
        : "記録を残せます！ニックネームを登録してください";
    }
    const saved = loadPlayer();
    // 前の版で登録した人は名簿にいないので、足しておく（名前を変えて戻したときに X ID が消えないように）
    if (registerAll && saved.nickname && !knownPlayers().some((p) => p.nickname === saved.nickname)) rememberPlayer(saved);
    dom.nick.value = saved.nickname || "";
    dom.xidInput.value = saved.xid || "";
    autoXid = dom.xidInput.value;
    dom.submitStatus.textContent = "";
    xidState = "empty";
    setXidPreview(null, "");
    if (dom.xidInput.value) verifyXid(dom.xidInput.value);
    updateSubmit();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(scrollToForm, FORM_SCROLL_DELAY_MS);
  }

  function hideForm() {
    // 待たずに再スタートされたとき、ゲーム中に誘導スクロールが割り込まないよう必ず取り消す
    clearTimeout(scrollTimer);
    scrollTimer = null;
    dom.register.classList.remove("visible");
  }

  // ニックネーム入力済み かつ (X IDが空 または 確認済み) のときだけ登録できる
  function updateSubmit() {
    const xidOk = xidState === "empty" || xidState === "found" || xidState === "pending";
    dom.submit.disabled = !dom.nick.value.trim() || !xidOk;
  }

  function setXidPreview(mode, html) {
    dom.xidPreview.className = "sk-xid" + (mode ? " visible xid-" + mode : "");
    dom.xidPreview.innerHTML = html || "";
  }

  // unavatar.io のアバター読み込み成否で、Xアカウントが実在するかを簡易検証する
  function verifyXid(raw) {
    const username = String(raw || "").replace(/^@/, "").trim();
    const token = ++xidToken;
    if (!username) {
      xidState = "empty";
      setXidPreview(null, "");
      updateSubmit();
      return;
    }
    if (!X_ID_RE.test(username)) {
      xidState = "error";
      setXidPreview("error", "形式エラー：半角英数字・アンダースコアのみ、最大15文字で入力してください");
      updateSubmit();
      return;
    }
    if (isOffline()) {
      // オフラインでは確かめられないので、送るときに確かめる（見つからなければ X ID を外して登録）
      xidState = "pending";
      setXidPreview("loading", "オフラインのため、つながってから確認します");
      updateSubmit();
      return;
    }
    xidState = "loading";
    setXidPreview("loading", "確認中...");
    updateSubmit();
    const img = new Image();
    img.onload = () => {
      if (token !== xidToken) return;
      xidState = "found";
      setXidPreview(
        "found",
        `<img src="https://unavatar.io/x/${encodeURIComponent(username)}" alt="" class="sk-xid-avatar">` +
          `<a href="https://x.com/${encodeURIComponent(username)}" target="_blank" rel="noopener noreferrer">@${escapeHTML(username)}</a>` +
          `<span>を確認しました</span>`
      );
      updateSubmit();
    };
    img.onerror = () => {
      if (token !== xidToken) return;
      if (isOffline()) {
        xidState = "pending";
        setXidPreview("loading", "オフラインのため、つながってから確認します");
        updateSubmit();
        return;
      }
      xidState = "error";
      setXidPreview("error", "このXアカウントの名称を取得できませんでした。IDを確認してください");
      updateSubmit();
    };
    img.src = "https://unavatar.io/x/" + encodeURIComponent(username);
  }

  dom.xidInput.addEventListener("input", () => {
    xidState = dom.xidInput.value.trim() ? "loading" : "empty";
    setXidPreview(null, "");
    updateSubmit();
  });
  dom.xidInput.addEventListener("blur", () => verifyXid(dom.xidInput.value));
  dom.nick.addEventListener("input", () => {
    // registerAll: 1台を回して遊ぶと、前の人の X ID が残ったまま別の人の名前で登録されてしまう
    // （X ID が同じだと同じ人として数える）。名前を変えたら、この端末でその名前と一緒に登録した
    // X ID に入れ替える（無ければ空）。自分で打ち込んだ X ID には触らない
    if (registerAll && dom.xidInput.value === autoXid) {
      const next = knownXid(dom.nick.value.trim());
      if (next !== autoXid) {
        autoXid = next;
        dom.xidInput.value = next;
        verifyXid(next);
        dom.submitStatus.textContent = next ? "" : "名前が変わったので、X の ID を空にしました";
      }
    }
    updateSubmit();
  });

  dom.submit.addEventListener("click", () => {
    const nickname = dom.nick.value.trim();
    if (!nickname) {
      dom.submitStatus.textContent = "ニックネームを入力してください";
      dom.nick.focus();
      return;
    }
    if (xidState !== "empty" && xidState !== "found" && xidState !== "pending") {
      dom.submitStatus.textContent = "XのIDを確認できるまで登録できません";
      dom.xidInput.focus();
      return;
    }
    if (!gasUrl) {
      dom.submitStatus.textContent = "ランキング機能が未設定です（gasUrl 未設定）";
      return;
    }
    const result = getResult() || {};
    const record = {
      id: newRecordId(), // 送り直しても二重に入らないよう、記録ごとの番号を付ける（F2）
      nickname,
      xid: dom.xidInput.value.trim().replace(/^@/, ""),
      score: Math.floor(result.score || 0),
      created: Date.now(),
      device: isMobile ? "モバイル" : "PC",
      rescued: Array.isArray(result.rescued) ? result.rescued.join(",") : String(result.rescued || ""),
      cnp: result.cnp != null ? result.cnp : "",
      cleared: !!result.cleared,
      progress: result.progress != null ? result.progress : "",
      // どのステージ・絵の記録か（0.16.0〜。GAS の「ステージ」列。送らないゲームは空）
      stage: result.stage != null ? String(result.stage) : "",
    };
    // 走りの影（0.22.0〜。GAS は、その時点でいちばん上の1人分だけ残す）
    if (result.ghost) record.ghost = String(result.ghost);
    const done = (msg) => {
      dom.submitStatus.textContent = msg;
      savePlayer({ nickname: record.nickname, xid: record.xid });
      if (registerAll) {
        rememberPlayer(record);
        lastEntry = { id: record.id, nickname: record.nickname, xid: record.xid, score: record.score };
      }
      hideForm();
    };
    // 送れなかった記録は送信待ちにためて、つながったら送る
    const queue = (msg = "オフラインのため送信待ちにしました。つながったら自動で登録します") => {
      outbox.push(xidState === "pending" && record.xid ? { ...record, xidPending: true } : record);
      writeJSON(OUTBOX_KEY, outbox);
      done(msg);
      render();
    };
    if (isOffline()) {
      queue();
      return;
    }
    // オフラインで入れた X ID が未確認のまま、もうつながっている: 送信待ちに入れてすぐ送る（送る直前に確かめる）
    if (xidState === "pending") {
      queue("登録中...");
      flushOutbox();
      return;
    }
    dom.submit.disabled = true;
    dom.submitStatus.textContent = "登録中...";
    postRecord(record)
      .then((d) => {
        if (d.success) {
          done("登録しました！");
          load();
          if (overallData || tab === "overall") loadOverall(true);
        } else {
          dom.submitStatus.textContent = "登録に失敗しました: " + (d.error || "");
          updateSubmit();
        }
      })
      .catch(() => queue());
  });

  return {
    load,
    render,
    loadOverall,
    fetchGhost,
    setTab,
    qualifies,
    setVisible,
    showForm,
    hideForm,
    rosterHTML: (rescued) => rosterHTML(cnp, rescued),
    get overall() {
      return overallData;
    },
    get records() {
      return cache;
    },
    get pending() {
      return outbox.length;
    },
    flush: () => flushOutbox(),
  };
}
