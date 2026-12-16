// アプリの中のブラウザ（インスタ・Threads・Facebook・LINE など）の見分け。
// そうしたブラウザは縦向きに固定されていて、横向きにできない。縦持ちの案内（「横向きにしてね」）のままだと
// ゲームが始められないので、代わりに「外のブラウザで開いてね」を出す（sakuya-kit B10・Issue #58。12/17 なおなおの実機・咲耶フットボール）。
// 見分け方はナオブロック組立図アプリ 2D（naoblock-builder の src/linegate.js の inAppBrowser）と同じ。
//   iPhone：UA に「Safari/」がない＝アプリの中／Android：UA に「; wv)」がある＝アプリの中
//   保険：インスタ・Threads（Barcelona）・Facebook（FBAN/FBAV）は名前でも必ず拾う
// 2D では LINE を外していた（LINE アプリでログインするため）が、ゲームは LINE の中でも縦固定なら遊べないので外さない（迷ったら案内を出す側）
// 「Safari で開く」ボタン（x-safari-https:// / intent://）は付けない。インスタ・Threads（iPhone）に止められて開かない（12/16 なおなおの実機・2D B23）
export function inAppBrowser(ua = typeof navigator === "undefined" ? "" : navigator.userAgent) {
  const os = /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : null;
  if (!os) return null;
  if (/Instagram|Barcelona|FBAN|FBAV/.test(ua)) return { os };
  if (os === "ios") return /Safari\//.test(ua) ? null : { os };
  return /; wv\)/.test(ua) ? { os } : null;
}

// 外のブラウザの呼び名（文の中で使う）と、アプリのメニューに出る名前（「◯◯で開く」）
export const browserName = (inApp) => (inApp && inApp.os === "ios" ? "Safari" : "Chrome など");
export const menuBrowser = (inApp) => (inApp && inApp.os === "ios" ? "Safari" : "Chrome");
