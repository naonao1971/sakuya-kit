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
const GAS_LIST_MAX = 100; // GAS が返す記録の数の上限（gas/apps-script.gs の MAX_RECORDS_RETURNED）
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
  // 1つのゲームで、ランキングを何本か持つとき（0.25.0〜）。[{ gameId, title, maxScore }]。
  // 画面に出すのはいつも1本だけで、use(gameId) で切り替える。渡さなければ今までどおり gameId の1本だけ
  boards = null,
}) {
  const L = { clear: "クリア", progress: "進行", ...labels };
  let tab = "game";
  let overallData = null;
  let overallLoading = null;
  let xidState = "empty"; // "empty" | "loading" | "found" | "error"
  let xidToken = 0;
  let scrollTimer = null;
  let autoXid = ""; // registerAll: 欄に自動で入れた X ID（打ち込まれたものと見分ける）

  const endpoint = (b) => (gasUrl ? withParams(gasUrl, { game: b.id }) : "");

  // ── オフラインのスコアを後で送る（F2） ──
  // 送れなかった記録は「送信待ち」として端末にため、つながったとき（online）と次に開いたときに送る。
  // 最後に取れた TOP10 も端末に残し、オフラインではそれで表示と TOP10 入りの判定をする
  // ランキング1本ぶんの中身。通信の途中で use() されても、記録・送信待ち・取れた表がほかの1本に混ざらないように、
  // どの関数も「いま出しているもの」ではなく、受け取った b を読み書きする
  function createBoard({ gameId: id, title = "", maxScore: max = null }) {
    const outboxKey = `sakuya-kit:outbox:${id}`;
    const saved = readJSON(outboxKey, []);
    return {
      id,
      title,
      maxScore: max,
      outboxKey,
      rankKey: `sakuya-kit:rank:${id}`,
      cache: [],
      outbox: Array.isArray(saved) ? saved : [],
      showingSaved: false, // 端末に残した TOP10 を出しているか
      flushing: false,
      lastEntry: null, // registerAll: いま登録した人（表の上に「いま〇位」と出す）
      loading: 0, // 取りにいっている本数
      loadedAt: 0, // 最後に取れた時刻
      full: false, // GAS が返す上限（100件）まで届いたか（それより下の順位は分からない）
      closed: false, // まだ _games に行が無い（登録を受け付けない）
    };
  }
  const multi = Array.isArray(boards) && boards.length > 0;
  const boardList = (multi ? boards : [{ gameId, maxScore }]).map(createBoard);
  if (!boardList.some((b) => b.id === gameId)) boardList.unshift(createBoard({ gameId, maxScore }));
  let cur = boardList.find((b) => b.id === gameId); // 画面に出している1本
  let formBoard = cur; // 登録の窓を出したときの1本。窓が出ている間に use() されても、送り先は変わらない
  const BOARD_FRESH_MS = 60000; // 切り替えたとき、これより新しければ取り直さない
  const overallOn = !!gasUrl && overall !== false;
  // 総合タブは TOP3 だけ見せ、続きは naoblock.jp（ゲームセンター）へ。overallLink: false で従来どおり TOP10 を出す
  const moreUrl = overallLink ? withFrom(overallLink, gameId) : "";
  const overallLimit = moreUrl ? overallPreview : 10;

  // ── 「このゲーム / 総合」の切り替え ──
  function renderTitle() {
    dom.lbTitle.textContent =
      tab === "overall" ? `🏆 総合ランキング TOP${overallLimit}` : cur.title ? `${cur.title} TOP10` : "🏆 TOP10 ランキング";
  }
  if (cur.title) renderTitle();
  function setTab(next) {
    tab = next;
    for (const b of dom.lbTabs.querySelectorAll(".sk-lb-tab")) {
      b.setAttribute("aria-selected", String(b.dataset.tab === tab));
    }
    dom.lbList.hidden = tab !== "game";
    dom.lbOverall.hidden = tab !== "overall";
    renderTitle();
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
    const { lastEntry, outbox, cache } = cur;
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
  // ランキングが何本かあるときは、fetchGhost(gameId) で、どれの1位かを選べる（渡さなければ、いま出しているもの）
  function fetchGhost(id = cur.id) {
    if (!gasUrl || isOffline()) return Promise.resolve(null);
    return fetch(withParams(gasUrl, { game: id, action: "ghost" }), { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => (d && d.ghost && typeof d.ghost.data === "string" ? d.ghost : null))
      .catch(() => null);
  }

  function render() {
    const { cache, outbox, showingSaved } = cur;
    const pending =
      entryHTML() +
      (outbox.length
        ? `<li class="sk-lb-empty sk-lb-pending">送信待ち ${outbox.length}件 ― つながったら自動で登録します</li>`
        : "");
    if (!cache.length) {
      // 切り替えた直後に「まだ記録がありません」と言い切らない
      if (multi && cur.loading && !cur.loadedAt && !isOffline()) {
        dom.lbList.innerHTML = '<li class="sk-lb-empty">読み込み中...</li>' + pending;
        return;
      }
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

  const renderIf = (b) => {
    if (b === cur) render();
  };
  function fetchList(b) {
    if (!gasUrl) {
      renderIf(b);
      return Promise.resolve(false);
    }
    b.loading++;
    return fetch(endpoint(b), { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const list = (d.records || []).slice().sort((x, y) => y.score - x.score);
        b.full = list.length >= GAS_LIST_MAX;
        b.cache = bestOnly ? bestPerPlayer(list) : list;
        b.closed = multi && d.error === "invalid game";
        b.showingSaved = false;
        b.loadedAt = Date.now();
        writeJSON(b.rankKey, b.cache.slice(0, 10));
        return true;
      })
      .catch(() => {
        if (!b.cache.length) {
          const saved = readJSON(b.rankKey, []);
          if (Array.isArray(saved) && saved.length) {
            b.cache = saved;
            b.showingSaved = true;
          }
        }
        return false;
      })
      .then((ok) => {
        b.loading--;
        renderIf(b);
        return ok;
      });
  }
  function load(b = cur) {
    return fetchList(b).then((ok) => {
      if (ok && b.outbox.length) flushOutbox(b);
    });
  }
  // kit が最初に1回だけ呼ぶ。何本かあるときは、ゲームが起動の続きで use() するのを待ってから、出す1本だけを取りにいく
  function start() {
    if (!multi) {
      load();
      return;
    }
    queueMicrotask(() => {
      if (!cur.loading) load();
      for (const b of boardList) if (b !== cur) flushOutbox(b); // 前に送れなかった記録は、出していないものも送る
    });
  }

  // 出すランキングを切り替える。登録の窓は、出したときの1本のまま
  function use(id) {
    const b = boardList.find((x) => x.id === id);
    if (!b) {
      console.warn(`sakuya-kit: ranking.use("${id}") は boards にありません`);
      return false;
    }
    if (b === cur) return true;
    cur = b;
    renderTitle();
    if (!b.loading && Date.now() - b.loadedAt > BOARD_FRESH_MS) load(b);
    render();
    return true;
  }

  // この点が、いま出しているランキングの何位にあたるか（0.25.0〜）。まだ取れていない・点が無いときは null
  //   { place, best, over }：best が false なら、登録ずみの自分の記録のほうが上で、place はその順位。
  //   over が true なら、GAS が返す100件より下で、正しい順位は分からない
  function placeOf(score) {
    const b = cur;
    if (!b.loadedAt || b.closed || !(score > 0)) return null;
    const saved = loadPlayer();
    const mine = saved.nickname ? b.cache.findIndex((r) => playerKey(r) === playerKey(saved)) : -1;
    if (bestOnly && mine >= 0 && Number(b.cache[mine].score) >= score) return { place: mine + 1, best: false, over: false };
    // 同じ点は、先に登録した人が上
    const above = b.cache.filter((r, i) => !(bestOnly && i === mine) && Number(r.score) >= score).length;
    return { place: above + 1, best: true, over: b.full && above >= b.cache.length - (bestOnly && mine >= 0 ? 1 : 0) };
  }

  function postRecord(b, record) {
    return fetch(endpoint(b), { method: "POST", body: JSON.stringify({ action: "add", game: b.id, record }) }).then((r) =>
      r.json()
    );
  }

  // 送信待ちを古い順に送る。通信できなければそこで止め、残りは次の機会に
  async function flushOutbox(b) {
    if (b.flushing || !b.outbox.length || !gasUrl || isOffline()) return;
    b.flushing = true;
    let sent = 0;
    try {
      while (b.outbox.length) {
        const rec = { ...b.outbox[0] };
        if (rec.xidPending) {
          // オフラインで入れた X ID は、送る直前に確かめる。見つからなければ外して送る
          const ok = rec.xid ? await checkXid(rec.xid) : true;
          if (ok === null) break; // まだつながっていない
          if (!ok) rec.xid = "";
          delete rec.xidPending;
        }
        let d;
        try {
          d = await postRecord(b, rec);
        } catch (e) {
          break; // 通信できない。残りは次に
        }
        if (!d.success) console.warn("sakuya-kit: 送信待ちの記録を GAS が受け付けませんでした", d.error, rec);
        b.outbox.shift(); // 成功（同じ記録IDで入れ済みも含む）か、受け付けられない記録は消す
        writeJSON(b.outboxKey, b.outbox);
        sent++;
      }
    } finally {
      b.flushing = false;
    }
    if (sent) {
      fetchList(b);
      if (overallData || tab === "overall") loadOverall(true);
    } else renderIf(b);
  }
  const flushAll = () => Promise.all(boardList.map((b) => flushOutbox(b)));
  window.addEventListener("online", () => flushAll());

  function qualifies(score) {
    const { cache, maxScore } = cur;
    if (!(score > 0)) return false;
    if (cur.closed) return false; // 行が無いランキングは GAS が断るので、窓を出さない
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
    formBoard = cur;
    const { cache } = cur;
    if (multi) dom.registerMsg.textContent = `${cur.title ? cur.title + " " : ""}TOP10入り！ニックネームを登録してください`;
    if (registerAll) {
      cur.lastEntry = null;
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
    const b = formBoard;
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
        b.lastEntry = { id: record.id, nickname: record.nickname, xid: record.xid, score: record.score };
      }
      hideForm();
    };
    // 送れなかった記録は送信待ちにためて、つながったら送る
    const queue = (msg = "オフラインのため送信待ちにしました。つながったら自動で登録します") => {
      b.outbox.push(xidState === "pending" && record.xid ? { ...record, xidPending: true } : record);
      writeJSON(b.outboxKey, b.outbox);
      done(msg);
      renderIf(b);
    };
    if (isOffline()) {
      queue();
      return;
    }
    // オフラインで入れた X ID が未確認のまま、もうつながっている: 送信待ちに入れてすぐ送る（送る直前に確かめる）
    if (xidState === "pending") {
      queue("登録中...");
      flushOutbox(b);
      return;
    }
    dom.submit.disabled = true;
    dom.submitStatus.textContent = "登録中...";
    postRecord(b, record)
      .then((d) => {
        if (d.success) {
          done("登録しました！");
          load(b);
          if (overallData || tab === "overall") loadOverall(true);
        } else {
          dom.submitStatus.textContent = "登録に失敗しました: " + (d.error || "");
          updateSubmit();
        }
      })
      .catch(() => queue());
  });

  return {
    start,
    load: () => load(),
    use,
    placeOf,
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
      return cur.cache;
    },
    // いま出しているランキングの gameId
    get board() {
      return cur.id;
    },
    get pending() {
      return boardList.reduce((n, b) => n + b.outbox.length, 0);
    },
    flush: () => flushAll(),
  };
}
