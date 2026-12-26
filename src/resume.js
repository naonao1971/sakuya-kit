// 一時保存と「つづきから」（0.20.0〜。Backlog 14）
//
// 切りのよい所（ステージや試合の間）で保存し、次に開いたとき続きから遊べるようにする。
//   - 保存はこの端末（ブラウザ）の中だけ・1ゲーム1つ。外へは送らない
//   - つづきは「使い切り」。始めた瞬間に消える（負けそうなときに閉じてやり直せると、ランキングが不公平になるため）
//   - 何を保存するか・読んだ値が正しいかは、ゲームの側が渡す（createKit の resume）
//   - 端末に書けないとき（プライベートブラウズ・容量切れなど）は、ページを開いている間だけ覚えておく。
//     ブラウザがあとから消すこともあるので、画面に「ずっと残る」とは書かない
//
// ここは保存の出し入れだけ。ボタンや確認の窓は kit.js が受け持つ
//
// 端末に書く形: { v: ゲームが決める形の番号, id: 保存ごとに変わる目印, data: ゲームの中身 }

export function createResumeStore({ gameId, version = 1, check = null, onChange = null }) {
  const KEY = `sakuya-kit:resume:${gameId}`;
  let mem = null; // 端末に書けなかったときの控え（同じ形の文字列）

  const rawStored = () => {
    try {
      return localStorage.getItem(KEY);
    } catch (e) {
      return null;
    }
  };
  function removeStored() {
    try {
      localStorage.removeItem(KEY);
    } catch (e) {
      /* 読み書きできない端末では、もともと何も無い */
    }
    return rawStored() === null;
  }
  // 形・番号・中身がそろっているものだけ返す。おかしければ null（つづきは無いものとして扱う）
  function parse(raw) {
    if (!raw) return null;
    try {
      const rec = JSON.parse(raw);
      if (!rec || typeof rec !== "object" || rec.v !== version || typeof rec.id !== "string" || !rec.id) return null;
      if (rec.data === undefined || rec.data === null) return null;
      if (check && check(rec.data) !== true) return null;
      return rec;
    } catch (e) {
      return null;
    }
  }
  const changed = () => onChange && onChange();

  const S = {
    KEY,
    // いまの保存（{ id, data }）。毎回読み直すので、ほかのタブで使われていれば null
    peek: () => parse(mem !== null ? mem : rawStored()),
    // 端末に書けず、このページの中だけで覚えているか
    get memoryOnly() {
      return mem !== null;
    },
    // 保存する（前の保存は上書き）。端末に書けたら true
    save(data) {
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      const raw = JSON.stringify({ v: version, id, data });
      if (!parse(raw)) {
        // ここで止めておかないと、次に開いたとき黙って「つづき」が出ない
        console.warn("sakuya-kit: resume.check が、保存しようとした中身を正しくないと判断しました（保存しません）", data);
        return false;
      }
      mem = null;
      try {
        localStorage.setItem(KEY, raw);
      } catch (e) {
        /* 下で確かめる */
      }
      const ok = rawStored() === raw;
      if (!ok) {
        removeStored(); // 前の保存が残っていると、古い続きから始められてしまう
        mem = raw;
      }
      changed();
      return ok;
    },
    read() {
      const rec = S.peek();
      return rec ? rec.data : null;
    },
    clear() {
      mem = null;
      removeStored();
      changed();
    },
    // 使い切る：読み直して、あれば消してから中身を返す。もう無い・id が違う・消せないときは null
    use(id = null) {
      const rec = S.peek();
      if (!rec || (id !== null && rec.id !== id)) return null;
      mem = null;
      const gone = removeStored();
      changed();
      return gone ? rec.data : null;
    },
  };
  return S;
}
