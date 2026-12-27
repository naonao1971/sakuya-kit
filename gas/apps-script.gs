/**
 * 咲耶シリーズ 共通ランキング用 Google Apps Script (Web App)
 *
 * 1本のスクリプト・1つのスプレッドシートで全タイトルのスコアを持ち、
 * タイトル別ランキングと、タイトルをまたいだ総合ランキングを返す。
 *
 *   GET  <URL>?game=scramble                  → そのタイトルの上位記録
 *   GET  <URL>?action=overall                 → 総合ランキング
 *   GET  <URL>?game=kart&action=ghost         → いちばん上の人の走り（影）。使うのは「影の版」を書いたタイトルだけ
 *   POST <URL>?game=scramble  {action:"add", record:{...}}
 *
 * ── シートの構成 ──────────────────────────────────────────
 *  _games   : タイトルの一覧（このシートだけ手で編集する）
 *             gameId | タイトル | シート名 | 総合に含める | スコア上限 | 影の版
 *             影の版: 1位の人の走りを残すタイトルだけ書く（例 k1）。空なら残さない。コースや速さを変えたら k2 にする
 *             （そのときは「シート名」も新しくする。古い記録が1位に残っていると、それを抜くまで影は出ない）
 *             スコア上限を超える記録（と負の値）は受け付けない（空欄なら上限なし）。
 *             ここに無い gameId の記録は受け付けない（"invalid game"）。新しいタイトルを足すときは、
 *             先にここへ1行書く（2026-12-06 から。前は初めての記録で自動で行が足されていたので、
 *             だれでも好きな名前でシートを作れてしまった）。
 *             総合ランキングに入れるときは「総合に含める」を TRUE にする。
 *             デモやテスト用のタイトルは FALSE のままにしておく。
 *             ここを書き換えても再デプロイは要らない。
 *  <シート名>: タイトルごとのスコア。列は下の HEADERS。
 *             列は「位置」ではなく「1行目の見出し」で読み書きする。旧版の各タイトルの
 *             シート（列の並びや名前が少し違う）をそのままコピーして使える。
 *             見出しの読み替え: 踏破率/進行度 → 進行度、回収CNP/救出数 → 回収CNP
 *  _ghosts  : 1位の人の走り（影）。タイトルごとに1行だけで、上の記録が出たら書きかえる。自動で作られる
 *  "_" で始まるシートはスコアのシートとして扱わない。
 *  「ステージ」列：どのステージ（コース・絵など）の記録か。ゲームが送ってきたときだけ入る。
 *             送らないゲーム・古い kit のゲームは空のまま（今までどおり入る・並ぶ）。
 *
 * game を付けない(旧版の)リクエストは "ranking" シート（咲耶スクランブル）を使うので、
 * 既存のデータと旧版のページはそのまま動く。
 *
 * ── 総合ランキングの計算 ──────────────────────────────────
 *  1. タイトルごとに、各プレイヤーの自己ベストを出す
 *  2. 自己ベスト ÷ そのタイトルの1位のスコア × 1000 をそのタイトルのポイントにする
 *     （どのタイトルも満点は1000。スコアの桁がタイトルごとに違っても公平になる）
 *  3. 全タイトルのポイントを合計した値で順位を付ける（同点は遊んだタイトル数が多い方が上）
 *  プレイヤーの同一判定: X ID があれば X ID（大文字小文字は区別しない）、無ければニックネーム。
 *  救出したCNPは全タイトル・全プレイの合算を返す。
 *
 * ── セットアップ ──────────────────────────────────────────
 * 1. 咲耶スクランブルのスプレッドシートを開く（既存の "ranking" シートをそのまま使う）
 * 2. 拡張機能 → Apps Script に、このファイルの内容を貼り付けて保存
 * 3. 「デプロイを管理」→ 既存デプロイの編集 → バージョン「新バージョン」
 *    （URLが変わらないので、咲耶スクランブルの設定はそのまま）
 *    新しく作る場合は「新しいデプロイ」→ウェブアプリ、実行ユーザー=自分、アクセス=全員
 * 4. 発行された URL を各タイトルの createKit({ gasUrl }) に入れる
 * 5. 他のタイトルの過去データを取り込むときは、元のスプレッドシートの "ranking" シートを
 *    このスプレッドシートへコピー（シートのタブを右クリック →「別のワークブックにコピー」）し、
 *    シート名を _games の「シート名」（jumpbug / rally など）に変える。列の並べ替えは要らない
 *
 * 「救出キャラ」は CNP の 1 始まりの番号をカンマ区切りにしたもの（例 "1,3,7"）。
 * 番号の対応は sakuya-kit/src/cnp.js の CNP_DEFS。
 */

const GAMES_SHEET = "_games";
const GAMES_HEADERS = ["gameId", "タイトル", "シート名", "総合に含める", "スコア上限", "影の版"];
const GHOSTS_SHEET = "_ghosts";
const GHOSTS_HEADERS = ["gameId", "記録ID", "スコア", "影"];
const GHOST_MAX = 8000; // 影の長さの上限（文字）
// _games が無いときに最初に書く行（スコア上限は旧版の各タイトルの GAS の MAX_SCORE）
const INITIAL_GAMES = [
  ["scramble", "咲耶スクランブル", "ranking", true, ""],
  ["jumpbug", "咲耶ジャンプバグ", "jumpbug", true, 60000],
  ["rally", "咲耶Nounラリー", "rally", true, 6000],
];
const LEGACY_SHEET = "ranking"; // game を付けない旧版リクエストの行き先
// 記録ID: ゲームが記録ごとに付ける番号。オフラインでためた記録を送り直したとき、二重に入れないために使う（F2）
const HEADERS = ["スコア", "ニックネーム", "X ID", "登録日時", "端末", "救出キャラ", "回収CNP", "クリア", "進行度", "記録ID", "ステージ"];
// 見出しの読み替え（旧版の各タイトルのシートの見出し → 共通の名前）
const HEADER_ALIASES = { 踏破率: "進行度", 救出数: "回収CNP" };
const FIELD_OF = {
  スコア: "score",
  ニックネーム: "nickname",
  "X ID": "xid",
  登録日時: "created",
  端末: "device",
  救出キャラ: "rescued",
  回収CNP: "cnp",
  クリア: "cleared",
  進行度: "progress",
  記録ID: "rid",
  ステージ: "stage",
};
const MAX_RECORDS_RETURNED = 100;
const MAX_OVERALL_RETURNED = 100;
const OVERALL_POINTS = 1000; // 各タイトルの満点
const OVERALL_CACHE_KEY = "overall";
const OVERALL_CACHE_SEC = 60; // 総合は全シートを読むので、登録が無い間は1分使い回す

// ── タイトル一覧 (_games) ──────────────────────────────────

function gamesSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(GAMES_SHEET);
  if (!sh) {
    sh = ss.insertSheet(GAMES_SHEET);
    sh.appendRow(GAMES_HEADERS);
    INITIAL_GAMES.forEach(function (r) {
      sh.appendRow(r);
    });
  }
  return sh;
}

function readGames_() {
  const rows = gamesSheet_().getDataRange().getValues().slice(1);
  return rows
    .filter(function (r) {
      return String(r[0] || "").trim();
    })
    .map(function (r) {
      const id = String(r[0]).trim();
      return {
        id: id,
        title: String(r[1] || id).trim(),
        sheet: String(r[2] || id).trim(),
        overall: r[3] === true || String(r[3]).toUpperCase() === "TRUE",
        maxScore: r[4] === "" || r[4] == null ? null : Number(r[4]),
        ghostVer: String(r[5] == null ? "" : r[5]).trim(),
      };
    });
}

// gameId → { id, title, sheet, overall }。_games に無い・不正な ID は null
function resolveGame_(game) {
  const g = String(game || "").trim();
  const games = readGames_();
  if (!g) {
    const legacy = games.filter(function (x) {
      return x.sheet === LEGACY_SHEET;
    })[0];
    return legacy || { id: "", title: "", sheet: LEGACY_SHEET, overall: false };
  }
  const hit = games.filter(function (x) {
    return x.id === g;
  })[0];
  return hit || null;
}

function scoreSheet_(name, create) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    if (!create) return null;
    sheet = ss.insertSheet(name);
    sheet.appendRow(HEADERS);
  }
  return sheet;
}

// 1行目の見出しから { field: 列番号(0始まり) } を作る
function columnMap_(headerRow) {
  const map = {};
  headerRow.forEach(function (h, i) {
    let name = String(h || "").trim();
    if (HEADER_ALIASES[name]) name = HEADER_ALIASES[name];
    const f = FIELD_OF[name];
    if (f && map[f] === undefined) map[f] = i;
  });
  return map;
}

// 足りない見出しを右端に足してから列の対応を返す（既存の列は動かさない）
function ensureColumns_(sheet) {
  const lastCol = Math.max(1, sheet.getLastColumn());
  const header = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const map = columnMap_(header);
  let col = header.length;
  HEADERS.forEach(function (h) {
    if (map[FIELD_OF[h]] !== undefined) return;
    sheet.getRange(1, col + 1).setValue(h);
    map[FIELD_OF[h]] = col;
    col++;
  });
  return map;
}

function truthy_(v) {
  // 旧版のラリー・ジャンプバグは「はい / いいえ」で書いている
  return v === true || v === 1 || /^(true|1|○|yes|はい|クリア|ゴール)$/i.test(String(v == null ? "" : v).trim());
}

function readRecords_(sheet) {
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (!values.length) return [];
  const m = columnMap_(values[0]);
  const at = function (r, f) {
    return m[f] === undefined ? "" : r[m[f]];
  };
  return values
    .slice(1)
    .filter(function (r) {
      const n = at(r, "nickname");
      return n !== "" && n != null; // ニックネームが空の行は除外
    })
    .map(function (r) {
      const rescued = String(at(r, "rescued") == null ? "" : at(r, "rescued"));
      const cnpRaw = at(r, "cnp");
      const listCount = parseRescued_(rescued).length;
      const prog = at(r, "progress");
      return {
        score: Number(at(r, "score") || 0),
        nickname: String(at(r, "nickname") || ""),
        xid: String(at(r, "xid") || ""),
        created: at(r, "created") ? new Date(at(r, "created")).getTime() : null,
        device: String(at(r, "device") || ""),
        rescued: rescued,
        cnp: cnpRaw === "" || cnpRaw == null ? listCount : Number(cnpRaw) || 0,
        cleared: truthy_(at(r, "cleared")),
        progress: prog === "" || prog == null ? null : Number(prog),
        stage: String(at(r, "stage") == null ? "" : at(r, "stage")),
      };
    });
}

function clampInt_(v, lo, hi) {
  const n = Math.floor(Number(v));
  if (!isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

// ── 総合ランキング ─────────────────────────────────────────

function playerKey_(rec) {
  const xid = String(rec.xid || "").replace(/^@/, "").trim().toLowerCase();
  if (xid) return "x:" + xid;
  const name = String(rec.nickname || "").trim();
  const norm = name.normalize ? name.normalize("NFKC") : name;
  return "n:" + norm.toLowerCase();
}

function parseRescued_(s) {
  return String(s || "")
    .split(",")
    .map(function (v) {
      return Number(v);
    })
    .filter(function (v) {
      return v >= 1 && v <= 99 && Math.floor(v) === v;
    });
}

function computeOverall_() {
  const games = readGames_().filter(function (g) {
    return g.overall;
  });
  const players = {};
  const gameSummaries = [];

  games.forEach(function (g) {
    const recs = readRecords_(scoreSheet_(g.sheet, false));
    // 自己ベスト（同点なら先に出した方）
    const best = {};
    recs.forEach(function (r) {
      const key = playerKey_(r);
      const p = players[key] || (players[key] = { key: key, nickname: "", xid: "", total: 0, games: {}, rescued: {}, cnpBest: 0, last: 0 });
      // 表示名は最後に登録した記録のものを使う
      if ((r.created || 0) >= p.last) {
        p.last = r.created || 0;
        p.nickname = r.nickname;
        if (r.xid) p.xid = String(r.xid).replace(/^@/, "").trim();
      }
      parseRescued_(r.rescued).forEach(function (n) {
        p.rescued[n] = true;
      });
      // 体数しか記録していないタイトル（ラリー・ジャンプバグの旧版）の分は「1プレイの最高体数」で持つ
      if (r.cnp > p.cnpBest) p.cnpBest = r.cnp;
      if (!best[key] || r.score > best[key]) best[key] = r.score;
    });
    const scores = Object.keys(best).map(function (k) {
      return best[k];
    });
    const top = scores.length ? Math.max.apply(null, scores) : 0;
    gameSummaries.push({ id: g.id, title: g.title, top: top, players: scores.length });
    if (top <= 0) return;
    Object.keys(best).forEach(function (key) {
      const pts = Math.max(0, Math.round((OVERALL_POINTS * best[key]) / top));
      players[key].games[g.id] = { score: best[key], points: pts };
      players[key].total += pts;
    });
  });

  const list = Object.keys(players)
    .map(function (k) {
      const p = players[k];
      return {
        nickname: p.nickname,
        xid: p.xid,
        total: p.total,
        played: Object.keys(p.games).length,
        games: p.games,
        rescued: Object.keys(p.rescued)
          .map(Number)
          .sort(function (a, b) {
            return a - b;
          })
          .join(","),
        cnpBest: p.cnpBest,
      };
    })
    .filter(function (p) {
      return p.played > 0;
    })
    .sort(function (a, b) {
      return b.total - a.total || b.played - a.played;
    })
    .slice(0, MAX_OVERALL_RETURNED);

  return { games: gameSummaries, players: list, maxPerGame: OVERALL_POINTS, updated: Date.now() };
}

function overall_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(OVERALL_CACHE_KEY);
  if (hit) return JSON.parse(hit);
  const data = computeOverall_();
  try {
    cache.put(OVERALL_CACHE_KEY, JSON.stringify(data), OVERALL_CACHE_SEC);
  } catch (e) {
    /* 100KBを超えたらキャッシュしないだけ */
  }
  return data;
}

// ── 1位の人の走り（影） ───────────────────────────────────

// タイトルの影の行。{ row: 行番号（無ければ0）, rid, score, data }
function ghostRow_(gameId) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(GHOSTS_SHEET);
  const rows = sh ? sh.getDataRange().getValues() : [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === gameId) return { row: i + 1, rid: String(rows[i][1]), score: Number(rows[i][2]), data: String(rows[i][3]) };
  }
  return { row: 0, rid: "", score: -1, data: "" };
}

// 今の1位の記録 { rid, nickname, score }。無ければ null（同点なら先に登録した方。TOP10 の並びと同じ）
function topRecord_(game) {
  const sheet = scoreSheet_(game.sheet, false);
  const values = sheet ? sheet.getDataRange().getValues() : [];
  if (!values.length) return null;
  const m = columnMap_(values[0]);
  if (m.rid === undefined || m.score === undefined || m.nickname === undefined) return null;
  let top = null;
  for (let i = 1; i < values.length; i++) {
    const nickname = String(values[i][m.nickname] == null ? "" : values[i][m.nickname]);
    const score = Number(values[i][m.score] || 0);
    if (nickname && (!top || score > top.score)) top = { rid: String(values[i][m.rid]), nickname: nickname, score: score };
  }
  return top;
}

// 今の1位の人の影だけを返す。1位の人の影が無ければ、2位以下の影は出さずに null
function currentGhost_(game) {
  if (!game.ghostVer) return null;
  const g = ghostRow_(game.id);
  if (!g.row || g.data.indexOf(game.ghostVer + ":") !== 0) return null;
  const top = topRecord_(game);
  if (!top || !top.rid || top.rid !== g.rid || top.score !== g.score) return null;
  return { nickname: top.nickname, score: g.score, data: g.data };
}

// 今入れた記録が1位なら、影を書きかえる。形が合わないものは残さない
function saveGhost_(game, rid, score, ghost) {
  const data = String(ghost || "");
  if (!game.ghostVer || !rid || data.length > GHOST_MAX) return;
  if (data.indexOf(game.ghostVer + ":") !== 0 || !/^[A-Za-z0-9_-]+$/.test(data.slice(game.ghostVer.length + 1))) return;
  const top = topRecord_(game);
  if (!top || top.rid !== rid) return;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(GHOSTS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(GHOSTS_SHEET);
    sh.appendRow(GHOSTS_HEADERS);
  }
  const row = ghostRow_(game.id).row || sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, 4).setValues([[game.id, rid, score, data]]);
}

// ── Web App ────────────────────────────────────────────────

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === "overall") return jsonOut_(overall_());

  const game = resolveGame_(p.game);
  if (!game) return jsonOut_({ records: [], error: "invalid game" });
  if (p.action === "ghost") return jsonOut_({ ghost: currentGhost_(game) });
  const records = readRecords_(scoreSheet_(game.sheet, false))
    .sort(function (a, b) {
      return b.score - a.score;
    })
    .slice(0, MAX_RECORDS_RETURNED);
  return jsonOut_({ records: records, game: { id: game.id, title: game.title, maxScore: game.maxScore } });
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const gameParam = (e.parameter && e.parameter.game) || body.game;

    if (body.action === "add") {
      const rec = body.record || {};
      const nickname = String(rec.nickname || "").trim().slice(0, 20);
      const xid = String(rec.xid || "").replace(/^@/, "").trim().slice(0, 20);
      const score = Number(rec.score || 0);
      const created = rec.created || Date.now();
      const device = String(rec.device || "").trim().slice(0, 20);
      // 数字とカンマ以外は落とす（"1,3,7" の形以外は入れない）
      const rescued = String(rec.rescued || "").replace(/[^0-9,]/g, "").slice(0, 40);
      const cnp = rec.cnp == null || rec.cnp === "" ? parseRescued_(rescued).length : clampInt_(rec.cnp, 0, 99);
      const cleared = !!rec.cleared;
      // 旧版のラリーは踏破率を paint という名前で送ってくる
      const progRaw = rec.progress != null && rec.progress !== "" ? rec.progress : rec.paint;
      const progress = progRaw == null || progRaw === "" ? "" : clampInt_(progRaw, 0, 100);
      // 記録ID（無ければ空。旧版のページは送ってこない）
      const rid = String(rec.id || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 40);
      // ステージ（どのコース・絵の記録か）。送らないゲームは空。表示側で決まった一覧と照らすので、ここでは形だけ整える
      const stage = String(rec.stage == null ? "" : rec.stage).replace(/[\u0000-\u001f<>"'&\\]/g, "").trim().slice(0, 60);
      if (!nickname) return jsonOut_({ success: false, error: "nickname is required" });
      if (!isFinite(score) || score < 0 || Math.floor(score) !== score) {
        return jsonOut_({ success: false, error: "invalid score" });
      }

      const lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try {
        const game = resolveGame_(gameParam);
        if (!game) return jsonOut_({ success: false, error: "invalid game" });
        // 上限を超える記録は丸めずに断る（丸めると不正な記録が1位に載るため）
        if (game.maxScore != null && isFinite(game.maxScore) && score > game.maxScore) {
          return jsonOut_({ success: false, error: "score out of range" });
        }
        const sheet = scoreSheet_(game.sheet, true);
        const m = ensureColumns_(sheet);
        // 同じ記録IDがもう入っていれば、入れずに成功を返す（ゲーム側は送信待ちから消してよい）
        if (rid && m.rid !== undefined && sheet.getLastRow() > 1) {
          const ids = sheet.getRange(2, m.rid + 1, sheet.getLastRow() - 1, 1).getValues();
          for (let i = 0; i < ids.length; i++) {
            if (String(ids[i][0]) === rid) return jsonOut_({ success: true, duplicate: true });
          }
        }
        const values = { score: score, nickname: nickname, xid: xid, created: new Date(created), device: device, rescued: rescued, cnp: cnp, cleared: cleared, progress: progress, rid: rid, stage: stage };
        const width = Math.max.apply(null, Object.keys(m).map(function (k) { return m[k]; })) + 1;
        const row = new Array(width).fill("");
        Object.keys(values).forEach(function (f) {
          if (m[f] !== undefined) row[m[f]] = values[f];
        });
        sheet.appendRow(row);
        try {
          if (rec.ghost) saveGhost_(game, rid, score, rec.ghost);
        } catch (err) {
          /* 影が残せなくても、記録の登録は成功のまま */
        }
      } finally {
        lock.releaseLock();
      }
      CacheService.getScriptCache().remove(OVERALL_CACHE_KEY);
      return jsonOut_({ success: true });
    }
    return jsonOut_({ success: false, error: "unknown action" });
  } catch (err) {
    return jsonOut_({ success: false, error: String(err) });
  }
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ── 旧版のスプレッドシートからの取り込み ─────────────────────────
// 各タイトルが別々のスプレッドシートにスコアを持っていた頃の記録を、このスプレッドシートの
// タイトル別シートへ写す。Apps Script の画面で、関数を選んで「実行」する（ゲームからは呼ばれない）。
//   importLegacySheet_("rally", "<旧スプレッドシートのID>", "ranking")
// 同じ記録（スコア・ニックネーム・登録日時が同じ）は写さないので、何回実行しても二重にならない。
// 旧版のシートの列の並び・名前（踏破率・はい/いいえ）はそのまま読める。
function importLegacySheet_(game, spreadsheetId, sourceSheetName) {
  const g = resolveGame_(game);
  if (!g) throw new Error("_games に無いタイトルです。先に _games に1行足してください: " + game);
  const src = SpreadsheetApp.openById(spreadsheetId).getSheetByName(sourceSheetName || "ranking");
  if (!src) throw new Error("シートが見つかりません: " + (sourceSheetName || "ranking"));
  const key = function (r) {
    return [r.score, r.nickname, r.created].join("|");
  };
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let added = 0;
  let skipped = 0;
  try {
    const dest = scoreSheet_(g.sheet, true);
    const m = ensureColumns_(dest);
    const seen = {};
    readRecords_(dest).forEach(function (r) {
      seen[key(r)] = true;
    });
    const width = Math.max.apply(null, Object.keys(m).map(function (k) { return m[k]; })) + 1;
    readRecords_(src).forEach(function (r) {
      if (seen[key(r)]) {
        skipped++;
        return;
      }
      const values = {
        score: r.score,
        nickname: r.nickname,
        xid: r.xid,
        created: r.created ? new Date(r.created) : "",
        device: r.device,
        rescued: r.rescued,
        cnp: r.cnp,
        cleared: r.cleared,
        progress: r.progress == null ? "" : r.progress,
      };
      const row = new Array(width).fill("");
      Object.keys(values).forEach(function (f) {
        if (m[f] !== undefined) row[m[f]] = values[f];
      });
      dest.appendRow(row);
      seen[key(r)] = true;
      added++;
    });
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove(OVERALL_CACHE_KEY);
  Logger.log(game + ": " + added + " 件を取り込み、" + skipped + " 件は取り込み済みのため飛ばしました");
  return added;
}


// 末尾の "_" を付け忘れても同じように動くようにする別名
function importLegacySheet(game, spreadsheetId, sourceSheetName) {
  return importLegacySheet_(game, spreadsheetId, sourceSheetName);
}
