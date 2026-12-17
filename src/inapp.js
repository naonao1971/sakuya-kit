// アプリの中のブラウザ（インスタ・Threads・Facebook・LINE など）の見分け。
// そうしたブラウザは縦向きに固定されていて、横向きにできない。縦持ちの案内（「横向きにしてね」）のままだと
// ゲームが始められないので、代わりに「外のブラウザで開いてね」を出す（sakuya-kit B10・Issue #58。12/17 なおなおの実機・咲耶フットボール）。
// 見分け方はナオブロック組立図アプリ 2D（naoblock-builder の src/linegate.js の inAppBrowser）と同じ。
//   iPhone：UA に「Safari/」がない＝アプリの中／Android：UA に「; wv)」がある＝アプリの中
//   保険：インスタ・Threads（Barcelona）・Facebook（FBAN/FBAV）は名前でも必ず拾う
// 2D では LINE を外していた（LINE アプリでログインするため）が、ゲームは LINE の中でも縦固定なら遊べないので外さない（迷ったら案内を出す側）
// 「Safari で開く」ボタン（x-safari-https:// / intent://）は付けない。インスタ・Threads（iPhone）に止められて開かない（12/16 なおなおの実機・2D B23）
// 返り値は null（アプリの中ではない）か { os: "ios" | "android", line: true/false }。
// LINE（UA に「Line/」）はメニューの場所がちがう（iPhone は右下の「⋮」）ので line で見分ける（0.17.2・Issue #61）
export function inAppBrowser(ua = typeof navigator === "undefined" ? "" : navigator.userAgent) {
  const os = /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : null;
  if (!os) return null;
  const line = /\bLine\//.test(ua);
  if (line || /Instagram|Barcelona|FBAN|FBAV/.test(ua)) return { os, line };
  if (os === "ios") return /Safari\//.test(ua) ? null : { os, line };
  return /; wv\)/.test(ua) ? { os, line } : null;
}

// LINE の中なら、URL に openExternalBrowser=1 を足して開き直すと、LINE が外のブラウザ（iPhone は Safari）で開いてくれる。
// 移る先の URL を返す。移らないときは null。もとのクエリとハッシュは残す。
// くり返し防止：もう openExternalBrowser=1 が付いているのに LINE の中にいる（＝効かなかった）ときは null（案内を出す）
// （0.17.2・sakuya-kit Issue #61。12/17 なおなおの実機：LINE のメニューは右下の「⋮」で、右上の「…」の案内が合わなかった）
export function lineExternalUrl(inApp, href = typeof location === "undefined" ? "" : location.href) {
  if (!inApp || !inApp.line || !href) return null;
  let url;
  try {
    url = new URL(href);
  } catch (e) {
    return null;
  }
  if (url.searchParams.get("openExternalBrowser") === "1") return null;
  url.searchParams.set("openExternalBrowser", "1");
  return url.toString();
}

// 外のブラウザの呼び名（文の中で使う）と、アプリのメニューに出る名前（「◯◯で開く」）
export const browserName = (inApp) => (inApp && inApp.os === "ios" ? "Safari" : "Chrome など");
export const menuBrowser = (inApp) => (inApp && inApp.os === "ios" ? "Safari" : "Chrome");
