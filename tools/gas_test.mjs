// node tools/gas_test.mjs … gas/apps-script.gs を、にせもののスプレッドシートで動かして確かめる
// ほかのファイルからは import { createGas } で、手元の動作確認用のランキングとして使える
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

export function createGas(games, file = fileURLToPath(new URL("../gas/apps-script.gs", import.meta.url))) {
  const sheets = {};
  const sheet = (name) => {
    const v = [];
    return {
      v,
      appendRow: (r) => v.push([...r]),
      getLastRow: () => v.length,
      getLastColumn: () => Math.max(0, ...v.map((r) => r.length)),
      getDataRange: () => ({ getValues: () => { const w = Math.max(0, ...v.map((r) => r.length)); return v.map((r) => [...r, ...Array(w - r.length).fill("")]); } }),
      getRange: (r, c, h = 1, w = 1) => ({
        getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => v[r - 1 + i]?.[c - 1 + j] ?? "")),
        setValue: (x) => { (v[r - 1] ??= [])[c - 1] = x; },
        setValues: (a) => a.forEach((row, i) => row.forEach((x, j) => { (v[r - 1 + i] ??= [])[c - 1 + j] = x; })),
      }),
    };
  };
  const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = sheet(n)) };
  const g = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ setMimeType: () => t }) },
    Logger: { log() {} },
  };
  vm.runInNewContext(fs.readFileSync(file, "utf8") + "\n;globalThis.__g={doGet,doPost};", g);
  if (games) { ss.insertSheet("_games"); games.forEach((r) => sheets._games.appendRow(r)); }
  return {
    sheets,
    get: (parameter) => JSON.parse(g.__g.doGet({ parameter })),
    post: (parameter, body) => JSON.parse(g.__g.doPost({ parameter, postData: { contents: JSON.stringify(body) } })),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const G = ["gameId", "タイトル", "シート名", "総合に含める", "スコア上限"];
  const s = createGas([G, ["kart", "カート", "kart", false, 12000, "k1"], ["rally", "ラリー", "rally", true, 6000]]);
  let n = 0;
  const add = (game, score, ghost, id = "r" + ++n) => s.post({ game }, { action: "add", record: { id, nickname: "N" + id, score, ghost } });
  const top = (game = "kart") => s.get({ game, action: "ghost" }).ghost;
  assert.equal(top(), null);
  assert.equal(add("kart", 9000, "k1:AAAA").success, true);
  assert.deepEqual(top(), { nickname: "Nr1", score: 9000, data: "k1:AAAA" });
  add("kart", 8000, "k1:BBBB"); // 下の記録では変わらない
  assert.equal(top().data, "k1:AAAA");
  add("kart", 9500, "k1:CCCC"); // 上の記録で入れ替わる
  assert.equal(top().nickname, "Nr3");
  assert.equal(add("kart", 13000, "k1:XXXX").success, false); // 上限を超える記録は影も残さない
  // 1位の人の影が残せないときは、2位の影を「1位」として出さない
  const remove = (id) => s.sheets.kart.v.splice(s.sheets.kart.v.findIndex((r) => r.includes(id)), 1);
  for (const bad of ["k0:DDDD", "k1:=A1()", "k1:", "k1:" + "A".repeat(8000), { a: 1 }, null]) {
    assert.equal(add("kart", 9600, bad, "bad").success, true);
    assert.equal(top(), null);
    add("kart", 9550, "k1:GGGG", "second"); // 2位の影で書きかえない
    assert.equal(top(), null);
    remove("bad");
    remove("second");
    assert.equal(top().data, "k1:CCCC"); // その記録を消せば、元の1位の影に戻る
  }
  add("kart", 9500, "k1:HHHH", "tie"); // 同点は先に出した方
  assert.equal(top().data, "k1:CCCC");
  remove("tie");
  assert.equal(add("kart", 9700, "k1:IIII", "=A1()").success, true); // 記録IDの記号は落ちるので、式は入らない
  assert.equal(s.sheets._ghosts.v[1][1], "A1");
  assert.equal(top().data, "k1:IIII");
  remove("A1");
  assert.equal(s.sheets._ghosts.v.length, 2); // 見出しと1行だけ
  assert.equal(top(), null); // 記録を消すと影も出ない
  add("kart", 9800, "k1:EEEE"); // そのあとは、次の1位から残す
  assert.equal(top().score, 9800);
  s.sheets._games.v[1][5] = "k2"; // 版を上げると古い影は出ない
  assert.equal(top(), null);
  s.sheets._games.v[1][2] = "kart2"; // 記録のシートも新しくすると、最初の記録から残る
  add("kart", 100, "k2:FFFF");
  assert.equal(top().data, "k2:FFFF");
  // 影の版が空のゲームは今までどおり
  assert.equal(add("rally", 500, "k1:AAAA").success, true);
  assert.equal(top("rally"), null);
  assert.equal(add("rally", 600).success, true);
  assert.deepEqual(s.get({ game: "rally" }).records.map((r) => r.score), [600, 500]);
  assert.equal(add("rally", 600, null, "same").success, true);
  assert.equal(add("rally", 600, null, "same").duplicate, true);
  assert.equal(add("shiranai", 1).error, "invalid game");
  assert.equal(s.get({ action: "overall" }).games.length, 1);
  console.log("GAS OK");
}
