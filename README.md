# 咲耶ゲームフレームワーク（SAKUYA GAME FRAMEWORK）

咲耶シリーズのブラウザゲームを作るための共通フレームワークです。共通の部品を1か所にまとめています。
リポジトリ名・読み込みの URL・コードでの呼び名は `sakuya-kit`（`createKit` / `kit`）のままです（4作が `sakuya-kit@<版>` で読み込んでいるので変えない）。
各タイトルは **1プレイの中身（`update` / `render`）だけ** を書き、次の部品は kit が受け持ちます。

| 部品 | 内容 |
|---|---|
| コントローラー | キーボード、左半分のバーチャルスティック（アナログ／4方向／上でボタン）、画面右半分の長押し、ジャイロ（任意）、右下のボタン群、長押しトグル、自動連射（V）、音（M） |
| お決まりの仕組み | スコア（1UP・ハイスコア保存）、残機、チェックポイント、CNP の回収管理、HUD（スコア・ロスター・残機・ゲージ） |
| 一時保存 | 切りのよい所で保存し、次に開いたとき「つづきから／はじめから」を出す（この端末の中だけ・使い切り。使うタイトルだけ） |
| ポーズ | canvas 中央のボタン、P / Esc キー、タブ切替や通知の割り込み時の入力リセット |
| スコア登録 | TOP10 入り判定、ニックネームと X ID（実在確認つき）の入力フォーム |
| ランキング | Google スプレッドシート + GAS（全タイトルで1本の GAS を共有）。タイトル別と**総合ランキング**の切り替えタブ付き |
| CNP | 11体の ID・名前・色・画像の正典、ランキングに出す救出ロスター |
| 結果の演出 | CLEAR / GAME OVER の演出動画（解錠、フォールバック、スキップ、ミュート連動）と、共通の見た目の結果画面 |
| タイトル・OGP | タイトル名・OGP画像・アイコン・manifest.json を、全タイトル同じ手順で差し替えるツール（`tools/ogp.html`）。中身はタイトルごとに自由 |
| その他 | スタートボタン、縦持ち案内（アプリの中のブラウザでは「外のブラウザで開いてね」）、全画面／ホーム画面追加の案内、効果音とミュート、シェア、60Hz 固定ループ、レトロ UI |

ビルドは不要です（素の ES Modules）。

## 使い方

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/naonao1971/sakuya-kit@0.12.0/kit.css">

<div class="sk-wrap">
  <canvas id="game" width="960" height="540"></canvas>
</div>

<script type="module">
  import { createKit } from "https://cdn.jsdelivr.net/gh/naonao1971/sakuya-kit@0.12.0/kit.js";

  const kit = createKit({
    gameId: "scramble",                 // ランキングのシート名になる（英数字・-・_）
    title: "SAKUYA SCRAMBLE",
    subtitle: "- RESCUE 11 CNP -",
    gasUrl: "https://script.google.com/macros/s/.../exec",
    cnp: true,
    controls: {
      stick: true,
      gyro: true,
      buttons: [
        { id: "fire", label: "X", keys: ["KeyX"], primary: true,
          onPress: () => {...}, onRelease: () => {...} },
        { id: "bomb", label: "💣", keys: ["KeyZ"], onPress: () => {...} },
      ],
      toggles: [
        { id: "autofire", name: "自動連射", label: "🔫", value: true, onChange: (on) => {...} },
      ],
    },
    share: { when: "clear", text: (r) => `スコア ${r.score}` },
    cutscenes: {
      clear: { src: "clear.mp4", image: "clear.png" }, // 流し終えたら静止画に戻る
      gameOver: { src: "gameover.mp4" },               // タップ・キーで飛ばせる
    },

    onStart() { /* 1プレイ分の状態を初期化 */ },
    update(kit) { /* 60Hz 固定で呼ばれる。プレイ中かつ非ポーズ時のみ */ },
    render(ctx, kit) { /* 毎フレーム呼ばれる。kit.phase で画面を描き分ける */ },
  });

  // プレイの終わりにゲームから呼ぶ
  kit.gameOver({ score: 12345, cleared: true, rescued: [1, 4, 11] });
</script>
```

動く最小例は [`demo/index.html`](demo/index.html) です。

### kit を使っているタイトル

kit の新しい版を出したら、次の全部に「版を上げる PR」を出す（`kit.js` と `kit.css` の版番号を同じにそろえる）。

| タイトル | リポジトリ | 公開先 |
|---|---|---|
| 咲耶スクランブル | naonao1971/SakuyaScramble | https://sakuya.naoblock.jp/ |
| 咲耶Nounラリー | naonao1971/SakuyaRallyCnp | https://rally.naoblock.jp/ |
| 咲耶ジャンプバグ | naonao1971/SakuyaJumpBug | https://jumpbug.naoblock.jp/ |
| 咲耶ディグ | naonao1971/SakuyaDig | https://dig.naoblock.jp/ |
| 咲耶インベーダー | naonao1971/SakuyaInvaders | https://invaders.naoblock.jp/ |

新しいタイトルを公開したら、この表に1行足す。

### バージョンは必ず固定する

`@0.8.0` のようにタグを指定して読み込みます。kit を更新しても、古いタイトルは指定したバージョンのまま動き続けます。
更新を取り込むときは、タイトル側の URL の番号を上げ、実機で確認してから公開します。

## 設定 (`createKit(cfg)`)

| キー | 既定値 | 説明 |
|---|---|---|
| `gameId` | 必須 | ランキングのシート名。GAS の `SHEET_ALIASES` で既存シートに読み替えられる |
| `title` / `subtitle` | | 縦持ち案内に出す |
| `canvas` | `#game` | |
| `gasUrl` | `""` | 空ならランキングは「まだ記録がありません」のまま |
| `overall` | `true` | ランキングに「このゲーム / 総合」のタブを出す |
| `overallLink` | `"https://naoblock.jp/#board"` | 総合タブの下に出す「総合ランキングをぜんぶ見る」の行き先（`?from=<gameId>` が付く）。`false` で入口を出さず、従来どおり TOP10 を出す |
| `overallPreview` | `3` | `overallLink` があるとき、総合タブに出す人数 |
| `community` | `true` | 結果画面の canvas の右下に［💬 感想を送る］［🛠 次は？］（公式LINEと開発ボード）を出す。タイトル画面では、ランキングのいちばん下に「感想は公式LINEのトークへ」と［公式LINEで送る］［🛠 開発ボード］を出す。`false` でどちらも出さない（0.9.0〜。結果画面の右下は 0.15.0〜） |
| `feedbackSide` | `"right"` | 結果画面の［💬 感想を送る］［🛠 次は？］を置く側。`"left"` で canvas の左下に置く。`startAnchor` を右下にしたタイトルで、スタートや ⚙ と重なるときに使う（0.19.0〜） |
| `devBoard` | `"https://naoblock.com/dev/?p=<gameId>"` | 開発ボードのボタンの行き先。`false` でボードのボタンだけ消す（0.9.0〜） |
| `back` | `true` | タイトル・結果画面で canvas の左上に出す「← もどる」。別のページから来ていればそこへ戻り、戻り先がなければ（新しいタブ・ホーム画面から起動・URL を直接開いた）`https://naoblock.jp/?from=<gameId>` へ。文字列ならその URL へ、`false` で出さない |
| `cnp` | `false` | `true` で `kit.cnp` を使えるようにし、ランキングに救出ロスターを出す。権利表記のフッターも出る |
| `lives` | なし | `{ start: 3, extendEvery: 20000 }`（`true` なら3機・1UPなし） |
| `hiScoreKey` | `sakuya-kit:hi:<gameId>` | 旧版のハイスコアを引き継ぐときに、旧版の localStorage のキーを指定 |
| `maxScore` | なし | これを超える記録は登録フォームを出さない（GAS の `_games` のスコア上限と同じ値にする） |
| `bestOnly` | `false` | `true` で TOP10 を 1人1行に（同じ人はいちばん高い記録だけ。X ID、無ければニックネームで見分ける） |
| `registerAll` | `false` | `true` で、10位に入らない点でも登録できる（0点と `maxScore` 超えは除く）。登録のあと「いま〇位」と出し、名前を変えると、X ID もその人のもの（この端末で登録したことがあれば）に入れ替え、無ければ空にする。1台を回して遊ぶ大会向け。`bestOnly` と一緒に使うのがおすすめ（0.21.0〜） |
| `scoreText` | なし | 記録 `r` を受け取り、TOP10 に出すスコアの文字を返す関数。タイムを競うゲームで「1分15.80秒」と出すなど。並びは `score` の大きい順のまま（0.22.0〜） |
| `boards` | なし | ランキングを何本か持つとき（コース別など）。`[{ gameId, title, maxScore }]`。最初に出すのは `gameId` と同じもの。`kit.ranking.use(gameId)` で切り替え、画面に出すのはいつも1本。`_games` には1本につき1行書く（0.25.0〜） |
| `rankingLabels` | `{ clear: "クリア", progress: "進行" }` | ランキングの2段目の言葉（ラリーなら `progress: "踏破"`） |
| `controls.stick` | `true` | 左半分のバーチャルスティック |
| `controls.stickArea` | `"left"` | スティックを出せる範囲。`"canvas"` にすると canvas の上ならどこでも（迷路系向け） |
| `controls.stickDigital4` | `false` | スティックを4方向に丸める（迷路系向け） |
| `controls.stickSensitivity` | `0.5` | いっぱいに倒したときの強さ（キー入力 = 1） |
| `controls.gyro` | `false` | 傾き操作。下の「ジャイロ操作」を参照 |
| `controls.keys` | 矢印 / WASD | `{ up: [...], down: [...], left: [...], right: [...] }` |
| `controls.stickUpButton` | なし | スティックを上に倒したときに押すボタンの id（ジャンプ等） |
| `controls.rightHalfButton` | なし | 画面の右半分を押している間押すボタンの id |
| `controls.autoFire` | なし | 下の「自動連射」を参照 |
| `controls.muteKey` | `"KeyM"` | 音の切り替えキー（🎵 があるタイトルでは効果音と BGM をいっしょに切り替える） |
| `controls.buttons` | `[]` | `{ id, label, ariaLabel, keys, primary, onPress, onRelease }`。右端から並ぶ |
| `controls.toggles` | `[]` | 長押しトグル `{ id, name, label, labelOff, value, onChange }` |
| `controls.mute` / `controls.fullscreen` | `true` | 🔊 と ⛶ のトグル |
| `controls.music` | `bgm` を渡したとき `true` | BGM だけのオン/オフ（🎵）。`kit.bgm.play` を自分で呼ぶタイトルは `true` にする。下の「BGM」を参照 |
| `bgm` | なし | 画面ごとの曲 `{ title, playing, over, volume }`。下の「BGM」を参照 |
| `resume` | なし | 一時保存と「つづきから」。`{ version, check, label, when?, note? }`。下の「一時保存と「つづきから」」を参照（0.20.0〜） |
| `share` | なし | `{ when: "clear" \| "always", text(result), image?(result) → canvas, fileName?, url?, lead? }`。`lead` は大きいシェアのボタンのすぐ上に出す誘いの1行（省くと「この記録、抜ける？」。`""` なら出さない。0.26.0〜）。シェアのボタンは、ランキングの上と、結果画面の［💬 感想を送る］の並びの2か所に出る（`community: false` ならランキングの上だけ。並びのほうは 0.24.0〜）。スマホなどの共有の画面には、`text` の最後に改行して `url` を足した文を渡す（`text` にもう入っていれば足さない。0.24.0〜）。X の投稿画面には `url` を別に渡す。`url` を省くと今のページの URL（`?` より後ろは付けない） |
| `orientation` | なし | `{ image }` 縦持ち案内にキービジュアルを出す（タイトルと「横向きにしてね」の間）|
| `startAnchor` | 下端中央 | スタートボタンを置く canvas 座標 `{ x, y }` |
| `help` | | `{ pc, mobile, playing }` の案内文 |
| `footer` | 非公式ファンアート表記 | `false` で出さない |
| `controls.layout` | `"classic"` | `"ab"` で A・B の2ボタンと ⚙ 設定の配置にする。下の「A・B ボタンと ⚙ 設定」を参照 |
| `offline` | `false` | `true` で機内モードでも遊べるようにする（タイトルに `sw.js` を置く）。下の「オフライン対応」を参照 |
| `cutscenes.clear` / `cutscenes.gameOver` | なし | `{ src, image?, skippable?, blockResults?, loop? }`。下の「結果の演出」を参照 |
| `resultScreen` | 標準の結果画面 | `{ clearTitle, gameOverTitle, mediaWidth, decorate(ctx, info) }`。`false` にすると kit は描かない |
| `jingle` | `true` | 動画が無い、または再生できないときに `sfx.clear()` / `sfx.gameOver()` を鳴らす |
| `updateWhenOver` | `false` | `true` にすると、結果画面の間も `update` を呼び続ける（爆発の余韻などを動かすとき） |
| `resultsBlocked()` | | `true` を返す間は結果画面（ランキング・スタート）を出さない。演出動画の再生中などに使う |

### フック

`onStart`、`onGameOver(result)`、`onPause(paused)`、`onMute(muted)`（効果音）、`onBgmMute(muted)`、`onInputReset`、
`onStartGesture`（スタートのタップの中で同期的に呼ばれる。動画の解錠などに使う）、
`onKeyDown(e)`（`false` を返すと kit のキー処理を止める）

`kit.on("start", fn)` の形でも登録できます。

## `kit` オブジェクト

| | |
|---|---|
| `kit.phase` | `"title"` / `"playing"` / `"over"` |
| `kit.paused` / `kit.frame` / `kit.result` | |
| `kit.input.axis()` | キー、スティック、ジャイロを合成した `{ x, y }`（各 -1..1） |
| `kit.input.up` など / `stickX` / `gyroX` / `buttons[id]` | 生の入力値 |
| `kit.sfx` | `tone()`、`noise()`、定番音 `shot` `hit` `pickup` `bonus` `explode` `stage` `gameOver` `clear` |
| `kit.bgm` | `play(曲)`、`stop()`、`setRate(速さ)`、`setVolume(0..1)`、`playing`、`muted`。下の「BGM」を参照 |
| `kit.setSound(on)` / `kit.setMusic(on)` | 効果音 / BGM のオン・オフ（端末に覚える） |
| `kit.retro` | `colors`、`font(px)`、`blinkOn()`、`panel()`、`frame()`、`titleText()`、`caption()`、`crt()` |
| `kit.cnp` | `chars`（`id` `label` `hue` `no` `img` `ready`）、`draw(ctx, ch, x, y, size)`、`byNo(no)` |
| `kit.buttonEl(id)` | 画面のボタン要素（溜め表示などで見た目を変えるとき） |
| `kit.status(msg)` | canvas の下の案内文 |
| `kit.gameOver(result)` / `kit.setPaused(bool)` / `kit.start()` | `result` は `{ score, cleared, rescued, cnp, progress, rank }`（どれも省略できる）。`rank: false` でランキング登録の窓を出さない |
| `kit.resume` | `resume` を渡していなければ `null`。`save(中身)`、`read()`、`clear()`、`use()`。下の「一時保存と「つづきから」」を参照 |
| `kit.gyro` | ジャイロ無効なら `null`。`active`、`recalibrate()`、`toggle()` |
| `kit.ranking` | `load()`、`loadOverall(force)`、`setTab("game" \| "overall")`、`records`、`overall`。`boards` があるとき：`use(gameId)`（出すものを切り替える）、`board`（いま出している gameId）。`placeOf(score)` は `{ place, best, over }`（その点が何位か。`best: false` は登録ずみの自分の記録のほうが上、`over: true` は100件より下）か `null`（まだ取れていない） |
| `kit.cutscene` | `playing`、`kind`（`"clear"` / `"gameOver"` / `null`）、`skip()`、`videos` |

## BGM（0.14.0〜）

曲のファイルは置かず、ブラウザの中で音を作ります。**曲そのもの（音符）はタイトルに書き、流す係は kit** です。
2026-11-30、咲耶フットボールのタイトル曲を入れたとき、ほかの3作（ディグ・ジャンプバグ・Nounラリー）もそれぞれ同じ仕組みを自分で書いていたので kit にまとめました。

kit が受け持つこと:

- 流す・止める。ふわっと入って、すっと消える
- ポーズ・別のアプリ（タブ）・縦持ちの案内・演出動画の間は止め、戻ったら**続きから**流す
- ブラウザは画面に触るまで音を出せないので、曲を流したい画面で最初に触ったときに鳴らし始める（タイトル画面の BGM）
- 効果音とは別の音量と、**BGM だけのオン/オフ**（🎵 / ⚙ の「BGM」。端末に覚える）。M キーは両方をいっしょに切り替える
- 今まで 🔊 を切っていた人は、BGM も切った状態から始まる（設定を引き継ぐ）

### 曲の作り方は2種類

```js
import { createKit, loopSong, seqSong } from "https://cdn.jsdelivr.net/gh/naonao1971/sakuya-kit@0.15.0/kit.js";

// 1) loopSong … 1周ぶんを最初にまるごと作って、くり返す。つなぎ目で途切れない（こだまも頭へ回り込む）。
//    ドラムやこだまを重ねた厚い曲向き。作るのは画面が落ち着いた後の空き時間（30秒の曲で 0.2 秒ほど）
const TITLE = loopSong({
  bpm: 128, bars: 16, volume: 0.3,
  write(m) {
    // m.note(秒, ノート番号, 長さ, { wave, duty, gain, a, r, decay, echo })
    // m.kick(秒) / m.snare(秒, 強さ) / m.hat(秒, 強さ)、m.put(秒, 長さ, 強さ, 波, 音量の形) で何でも
    // m.E8（8分音符の秒）・m.S16・m.BEAT・m.BAR・m.at(小節, 8分の何個目)
    m.note(m.at(0), 60, m.E8 * 2, { wave: "square", duty: 0.25, gain: 0.05 });
    m.kick(m.at(0));
  },
});

// 2) seqSong … 1ステップずつ少し先まで予約して鳴らす。プレイ中にテンポや調を変えられる
const PLAY = seqSong({
  steps: 32,                                  // 何ステップで1周か
  stepDur: () => (fuel < 25 ? 0.098 : 0.132), // 1ステップの秒。関数なら毎回読み直す
  volume: 1,
  step(i, m) {
    // m.t（鳴らす時刻）・m.dur（このステップの長さ）・m.hz(ノート番号)
    if (LEAD[i]) m.tone({ midi: LEAD[i], dur: m.dur * 0.9, type: "square", gain: 0.05 });
    if (i % 2) m.noise({ dur: 0.035, gain: 0.03, filterFrom: 9000, filterTo: 6000 });
  },
});

const kit = createKit({
  // 画面ごとに kit が切り替える。null は止める。書いていない画面ではタイトルが自由に流せる
  bgm: { title: TITLE, playing: PLAY, over: null },
  // ...
});

// 自分で切り替えるとき（ステージで曲を変える、ボス戦、など）
kit.bgm.play(BOSS);                // 同じ曲が流れていれば何もしない
kit.bgm.play(PLAY, { restart: true }); // 頭から
kit.bgm.stop();                    // 止める（次の play は頭から）
kit.bgm.setRate(1.12);             // 速く。seqSong は音の高さそのまま、loopSong は高さも上がる
```

- `m.tone` の `env` は `"pluck"`（既定。`kit.sfx.tone` と同じ、すぐ立ち上がって減る）と `"gate"`（同じ大きさでのばす）
- `loopSong(...).render()` は1周ぶんの音（`Float32Array`）を返す。Node でも動くので、曲の比較や書き出しに使える
- 音量の目安：BGM の線は `kit.bgm.volume`（既定 0.5、効果音の線と同じ）で、その中で曲ごとに `volume` を掛ける。BGM は効果音より控えめに
- 曲はゲームの雰囲気に合わせてタイトルごとに作る。元ネタの曲をそのまま写さない（作風だけ寄せたオリジナルにする）

## 自動連射

```js
controls: {
  autoFire: { onFire: (kit) => fireVulcan(), interval: 10 },          // 🔫 の長押しトグル（スクランブル方式）
  // autoFire: { onFire, button: "fire" },  // fire ボタンを短くタップで切り替え、押し続けたら通常の押下（ジャンプバグ方式）
}
```

- `defaultOn`: `"touch"`（既定。タッチ端末だけ最初からオン）/ `true` / `false`
- `key`: 切り替えキー（既定 `"KeyV"`）。`tapMs`: ボタン方式でタップとみなす長さ（既定 250ms）
- オンの間、プレイ中は `interval` フレームごとに `onFire(kit)` が呼ばれる（ポーズ中・縦持ち中は止まる）
- ボタン方式では、オンの間そのボタンをマゼンタで縁取る
- `kit.autoFire.on` / `set(bool)` / `toggle()`

## お決まりの仕組み（使う分だけ）

| | 使い方 |
|---|---|
| スコア | `kit.score.add(100)`、`kit.score.value`、`kit.score.hi`。`lives.extendEvery` ごとに残機+1（`onExtend` フック） |
| 残機 | `kit.lives.lose()`（残りを返す）、`gain()`、`value` |
| チェックポイント | `kit.checkpoint.set({ x, y }, index)`、`kit.checkpoint.value` |
| CNP の回収 | `kit.cnp.run.collect(ch.no)`（初めてなら true）、`has(no)`、`count`、`list()`、`pick(weight?)`（未回収ほど出やすい） |
| HUD | `kit.hud.score()`（左上）、`kit.hud.roster()`（上段中央）、`kit.hud.lives()`（右上）、`kit.hud.gauge({ label: "FUEL", ratio })` |

- どれもスタートのたびに kit が初期化します
- `kit.gameOver({ cleared, progress })` だけ呼べば、スコアは `kit.score.value`、救出キャラは `kit.cnp.run.list()` が使われ、ハイスコアも保存されます（明示して渡すこともできます）
- ランキングには、クリア・進行度（0〜100）・CNP の体数も記録され、2段目に表示されます
- ランキングに載せたくない結果（練習、勝ち抜き戦の途中の試合など）は `kit.gameOver({ cleared, rank: false })` にすると、上位10位に入る点でも登録の窓を出しません（0.18.0〜）。効くのはその1回だけで、`rank` を渡さなければ今までどおりです。ランキングの表とハイスコアの保存は変わりません

## ジャイロ操作（使うタイトルだけ）

既定では使いません。使うタイトルは `controls.gyro` を指定します。

| 指定 | 動き |
|---|---|
| `gyro: true` | スタート時に自動で傾き操作に切り替える（咲耶スクランブル方式）。🕹️ を長押しするとスティックに戻る |
| `gyro: { autoStart: false }` | 最初はスティック。📱 を長押しした人だけ傾き操作に切り替わる |
| `gyro: { sensitivity: 0.55, deadzoneDeg: 4, maxDeg: 28 }` | 効き具合の調整（全開時の強さ、無視する傾き、最大入力になる傾き） |

- 傾きは `kit.input.axis()` に合成されるので、ゲーム側の移動処理は変わりません。生の値は `kit.input.gyroX` / `gyroY` です
- 基準（水平）は、傾き操作を始めたときの持ち方です。端末を回転させると取り直します
- 傾き操作中はスティックを無効にします（両方が足し合わさると、左側に触れただけで流れるため）
- iOS の許可ダイアログはスタートのタップ、またはトグルの長押しから出します
- 許可されても傾きデータが届かない端末では、1.5 秒後に自動でスティックへ戻します
- タッチ端末でない場合（PC）は何も起きません

## 結果の演出（CLEAR / GAME OVER）

`kit.gameOver({ cleared })` を呼ぶと、kit が次の順で処理します。

1. `cutscenes` に動画があり、途切れずに流せる状態なら、動画を再生する（音は動画のものを使う）
2. 動画が無い、読み込みが間に合わない、再生できない場合は、ジングル（`sfx.clear` / `sfx.gameOver`）を鳴らす
3. 結果画面を共通の見た目で描く

| | GAME OVER（既定） | CLEAR（既定） |
|---|---|---|
| 飛ばせるか (`skippable`) | タップ・キーで飛ばせる | 飛ばせない |
| 再生中の結果画面 (`blockResults`) | 隠す（流し終えるか飛ばしてから出す） | 出す（ランキング入力と並行） |
| 画面 | 動画だけ → 終わったら「GAME OVER / PUSH START」 | 上に動画 → 終わったら `image` の静止画、下に「CLEAR / SCORE」 |

- 動画は `preload="none"` で、スタートのタップのときに解錠と読み込みを始めます（iOS 対策）
- 🔊 のトグルは、再生中の動画の音にもすぐ反映されます
- 再スタートすると動画は止まり、先頭に戻ります
- 救出ロスターなど、タイトル独自の飾りは `resultScreen.decorate(ctx, { kind, rect, result, playing, kit })` で描き足します。`rect` は動画または静止画を描いた枠です
- 再生中かどうかは `kit.cutscene.playing` / `kit.cutscene.kind` で分かります（パイロット窓を隠すときなど）

## A・B ボタンと ⚙ 設定（シリーズ共通のボタン配置）

`controls.layout: "ab"` にすると、スティックと一緒に使うボタンを **A・B の2つと ⚙（設定）** にそろえます（フィーチャーリスト F3）。

```js
controls: {
  layout: "ab",
  buttons: [
    { id: "jump", slot: "A", hint: "JUMP", keys: ["KeyZ"], onPress: () => {} },
    { id: "fire", slot: "B", hint: "SHOT", keys: ["KeyX"] },
  ],
  autoFire: { defaultOn: "touch", showOn: "fire" },   // 自動連射の切り替えは ⚙ の中
  toggles: [{ id: "hard", name: "むずかしさ", onText: "HARD", offText: "NORMAL", value: false, onChange: (v) => {} }],
}
```

- 右端に A、その左上に B、さらに左に ⚙。ボタンには大きな A / B と、`hint` の小さな文字（役割）を出す。A・B は3つ目以降を出さない
- B を使わないタイトルでも B の場所は空けておくので、⚙ はどのタイトルでも同じ位置に出る
- ⚙ を押すとゲームを止めて設定のモーダルを開き、閉じると再開する。PC とタイトル・結果画面でも ⚙ だけは出る（Esc で閉じる）
- 設定に並ぶもの: 自動連射（`autoFire` があるとき）、効果音・BGM、全画面表示（スマホ）、移動の操作（傾き／スティック。`gyro` があるとき）、`toggles` に書いたタイトル固有の設定。
  長押しトグル（🔊 ⛶ 🔫 🕹️）はパッドに出さない
- 自動連射は、この端末に保存する（`sakuya-kit:autofire:<gameId>`）。`autoFire.showOn` のボタンを、オンの間マゼンタで縁取る
- キー（P・M・V）は今までどおり
- コードからは `kit.settings.open()` / `close()` / `isOpen`

## 一時保存と「つづきから」（0.20.0〜）

ステージや試合の間など、切りのよい所で保存し、ページを閉じても続きから遊べるようにします。使うタイトルだけが `resume` を渡します。渡さなければ何も変わりません。

```js
const kit = createKit({
  // ...
  resume: {
    version: 1,                                       // 保存する中身の形を変えたら1つ上げる（前の保存は使わなくなる）
    check: (d) => Number.isInteger(d.stage) && d.stage >= 1 && d.stage <= 4 && d.score >= 0, // 正しければ true
    label: (d) => `ステージ${d.stage + 1} から`,      // どこから続くか。「つづきから」の横に出す
    when: () => mode === "story",                     // 省略可。つづきを出す場面（モードなど）。false の間はふつうのスタートで、保存も残る
    note: "始めると、つづきは消えます",               // 省略可（これが既定）
  },
  onStart: (info) => {
    const from = info && info.resume;                 // つづきから始めたときだけ、保存した中身が入る
    startStage(from ? from.stage : 0);
    if (from) kit.score.add(from.score);
  },
});
// 1ステージ終わったところで
kit.resume.save({ stage: 1, score: kit.score.value });
kit.gameOver({ cleared: true, rank: false });
```

| | |
|---|---|
| `kit.resume.save(中身)` | 保存する（前の保存は上書き）。端末に書けたら `true`。`check` を通らない中身は保存しない |
| `kit.resume.read()` | 読むだけ。無い・おかしいときは `null` |
| `kit.resume.clear()` | 消す |
| `kit.resume.use()` | 使い切る（読んで消す）。ボタンから始めるときは kit が呼ぶので、ふつうは使わない |

- 中身は JSON にできるものだけ。この端末（ブラウザ）の中だけに、1ゲーム1つ保存する。ブラウザがあとから消すこともあるので（iPhone の Safari など）、「ずっと残る」とは書かない
- **つづきは使い切り**。始める直前（`onStart` の前＝相手や面が見える前）に読み直して消す。試合の途中で閉じたら、つづきは残らない。負けそうなときに閉じてやり直せると、ランキングが不公平になるため
- ページを閉じずに結果画面から続けるときも、同じ保存から始める。ほかのタブで先に使われていたら、始めずに知らせる
- 「はじめから」と、⚙ の「つづきを消す」（つづきがあるときだけ出る。`controls.layout: "ab"` のタイトル）は、確認を出してから消す
- 端末に書けないとき（容量切れなど）は、ページを開いている間だけ覚えておき、`note` の代わりに「端末に保存できず、閉じると消えます」と出す
- `kit.start()` と Enter / Space は、つづきが出ているときは「つづきから」になる
- 「はじめから」はスタートの右（入らなければ左）に出る。スタートの横に自前のボタンを置いているタイトルは、重ならないか確かめる

## はじめての人への操作ガイド（0.12.0〜）

はじめて遊ぶ人に、ちび咲耶が「いまの1手」だけを光らせて教える部品です。決まった順に読ませるのではなく、ゲームから届く合図で進みます。

```js
import { createKit, createCoach, coachDone } from "https://cdn.jsdelivr.net/gh/naonao1971/sakuya-kit@0.12.0/kit.js";

const coach = createCoach({
  id: "sakuya-football",                 // 端末に覚える名前（<id>:coach-done・<id>:coach-step）
  avatar: "assets/coach-sakuya.png",     // 吹き出しの顔（48×46 で出す）
  canShow: () => kit.phase === "playing" && !kit.paused,
  onDone: ({ skipped }) => { /* 試合を選べるようにする など */ },
  steps: [
    { id: "pass", on: "pass", target: ".sk-ab-b", text: "<b>B</b> でパス！",
      when: () => ball.owner === me, wait: "ボールを持つと、パスを教えるね" },
  ],
});
coach.start();          // 出してよい場面になったら
coach.emit("pass");     // 人が操作したとき
coach.tick();           // 毎フレーム
```

- 段（`steps`）は `on`（進む合図の名前）・`target`（光らせる場所：要素・セレクター・矩形を返す関数）・`when`（いま出せるか）・`wait`（待つ間の文）・`then`（終えたときに呼ぶ）
- 光る枠と吹き出しはタップを素通りさせます。押せるのは「つぎへ ›」（その段だけ飛ばす）と「とばす」（ガイドをぜんぶやめる）だけ（0.13.0〜）
- 合図は、届いた瞬間に `when()` が true か、直前の `tick()` でその段の案内を出していれば受け付けます（蹴った「あと」に `emit` してもよい）
- `dock: () => rect`（0.13.0〜）を渡すと、吹き出しを光らせる場所の近くではなく、その場所（ゲーム画面の横のパネルなど）に収めます。遊ぶ場所に吹き出しが重ならないようにしたいとき。null を返す間はいつもどおり
- `coach.next()` でいまの段を飛ばす、`coach.goto(i)` で i 番目の段へ（例：練習で「守備」を選んだら守備の段から）
- 最後まで行くか「とばす」で、次からは出ません。`coach.reset()` でもう一度はじめから
- どの段で何を教えるか、ほかのモードを鍵にするか、はタイトルごとに決めます

### ガイドを作るときのシリーズのきまり（2026-11-29〜）

咲耶シリーズでガイドを作るときは、どのタイトルもこの形にそろえます（咲耶フットボールで本番を試したなおなおから）。

1. **押すボタンを光らせる**：段の `target` には、押してほしいボタンの要素（`kit.buttonEl("shoot")` など）を渡す。kit がボタンそのものを点滅させる（`.sk-coach-hot`）。同時押しは配列で `[btnA, btnB]`
2. **遊ぶ場所に吹き出しを重ねない**：横のパネルなど、空いている場所を `dock` で渡す。ボタンにもかぶらないよう、下はボタンの手前で止める。入りきらないときは kit が顔を外して字を小さくする
3. **1段1操作・その場でできることだけ**：できない場面では `when` で待ち、`wait` で「どうすればできるか」を言う（例：「相手の陣地まで運ぼう」）
4. **止まらない**：吹き出しの「つぎへ ›」でその段を飛ばせる。飛ばしても何も起きない段（スタートを押すまで進めないなど）だけ `next: false` で隠す（0.23.0〜）。モードを選び直したら `goto` でそこから
5. **はじめては練習だけ**：ほかのモードは🔒にして、終わるか「とばす」で開ける

## オフライン対応（機内モードでも遊べる）

一度オンラインで開いた端末なら、2回目からは機内モードでも起動して遊べます（フィーチャーリスト F1）。

1. index.html と同じ場所に、次の1行だけの `sw.js` を置く（kit の版を上げても書き換えなくてよい）
   ```js
   importScripts(`https://cdn.jsdelivr.net/gh/naonao1971/sakuya-kit@${new URL(location).searchParams.get("kit")}/sw-core.js`);
   ```
2. `createKit({ offline: true })` にする

- kit が `sw.js?kit=<版>` を Service Worker として登録し、初回に読んだファイル（index.html・画像・kit・CNP の画像・書体）を端末に保存します
- オンラインのときは常に通信を先に試すので、更新はそのまま届きます。機内モードや通信が遅いとき（4秒）は保存分で動きます
- 保存しないもの: ランキング（GAS）・X のアイコン・演出動画。機内モードでは動画は流れず、ジングルと結果画面になります。
  ランキング欄は「オフラインのため、ランキングは表示できません」、登録は「つながってから、もう一度押してください」と出ます
- 一度も開いていない端末では、機内モードで起動できません。iOS の Safari では、しばらく開かないと保存分が消されることがあります（ホーム画面に追加していれば消されにくい）
- jsDelivr の `sakuya-kit@<版>` から読んだときだけ動きます（手元の kit から読む demo では何もしません）
- 状態は `kit.offline`（`enabled` / `registered` / `cached` / `version`）で分かります

## タイトル名・OGP画像・アイコンの差し替え

タイトル名や絵柄はタイトルごとに違ってかまいません。全タイトルでそろえるのは**差し替えの手順と、ファイル名・サイズ・書き方**です。

OGP は X や LINE のクローラが `<head>` を直接読んで作ります。JavaScript は実行されないので、kit.js からは差し込めません。
そのため、`tools/ogp.html`（ブラウザで開くだけで使えます）でファイルを作って置く方式にしています。

### 差し替えの手順（どのタイトルも同じ）

1. `tools/ogp.html` を開き、主題、副題、日本語名、説明文、URL を入力して、キービジュアルを選ぶ
2. 「画像をまとめて保存」と「manifest.json を保存」を押し、できたファイルをリポジトリの直下に上書きで置く
3. 「`<head>` の中身」をコピーし、index.html の `<head>` の中身と丸ごと入れ替える
4. 「`createKit` の設定」の `title` / `subtitle` を、index.html の `createKit` に反映する
5. 公開後、X などのカード確認ツールで表示を確かめる（反映に時間がかかることがあります）

### そろえるもの

| 項目 | 決まり |
|---|---|
| ファイル名 | `ogp.png`、`apple-touch-icon.png`、`icon-192.png`、`icon-512.png`、`favicon-32.png`、`manifest.json`（すべてリポジトリ直下） |
| サイズ | OGP 1200x630、アイコン 180 / 192 / 512 / 32 |
| タイトル表記 | `<title>` と `og:title` は「主題 ─ 副題」（例：`SAKUYA SCRAMBLE ─ RESCUE 11 CNP`）。副題の前後の `- -` は外す |
| `<head>` | ツールが書き出す並びのまま（手で書き足さない） |

- **OGP 画像の仕上げ：** 既定は「絵をそのまま使う」（キービジュアルを 1200x630 に切り抜くだけ）です。タイトル文字や金の枠を重ねたいときだけ「タイトル文字と金の枠を重ねる」を選びます
- **アイコン：** 黒地に金の枠と中央のモチーフ。モチーフは、キービジュアルの一部か文字・絵文字をタイトルごとに選びます
- `createKit` の title/subtitle と `<title>` がずれていると、kit が開発者コンソールに警告を出します

## 画面の大きさ

canvas の大きさ（`width` / `height` 属性）はタイトルごとに自由です（スクランブル 960×540、ラリー 826×384 など）。
表示の大きさは kit.css が縦横比を保ったまま決めます。

- PC・スマホ縦持ち: 幅は画面の 92%（最大 960px）、高さは画面の 72% まで
- スマホ横持ち: 画面の高さいっぱいまで
- 立ち絵やレーダーのようなサイドパネルが要るときは、canvas を横に広げて canvas の中に描きます（ラリー方式）

## 色を変えたいとき

部品の寸法、配置、ベベルは変えません。変えてよいのは色トークンだけで、kit.css の後に書きます。

```html
<style>:root { --magenta: #3BD1FF; }</style>
```

canvas 側の `kit.retro.colors` も同じトークンを読むので、CSS と JS の両方を直す必要はありません。

## オフラインのスコアを後で送る

オフライン（機内モードなど）で登録した記録は、端末に「送信待ち」としてため、つながったときと次にゲームを開いたときに自動で送ります（フィーチャーリスト F2）。設定は要りません。

- 最後に取れた TOP10 を端末に残し、オフラインではそれをランキング欄に出し（「オフライン中 ― 最後に取得したランキングです」）、TOP10 入りの判定にも使う。送るときに圏外になっていても、そのまま記録する
- オフラインで入れた X ID は、送る直前に実在を確かめ、見つからなければ X ID を外して登録する
- 記録ごとに番号（記録ID）を付けて送り、GAS は同じ番号の記録を二度入れない（送信中に通信が切れて送り直しても重ならない）
- 送信待ちがある間は、ランキング欄に「送信待ち N件」と出る。`kit.ranking.pending`（件数）・`kit.ranking.flush()`（今すぐ送る）
- iOS には閉じたページの裏で送る仕組みが無いので、オンラインで一度ゲームを開いたときに送る

## ランキング（GAS）と総合ランキング

[`gas/apps-script.gs`](gas/apps-script.gs) を1つのスプレッドシートにデプロイし、全タイトルでその URL を共有します。
スコアはタイトルごとのシートに入り、タイトルの一覧はスプレッドシートの `_games` シートで管理します。

| `_games` の列 | 内容 |
|---|---|
| スコア上限 | これを超える記録（と負の値）は GAS が断る。空欄なら上限なし |
| gameId | `createKit({ gameId })` と同じ値 |
| タイトル | 総合ランキングに出す名前 |
| シート名 | スコアを入れるシート（咲耶スクランブルは既存の `ranking`） |
| 総合に含める | `TRUE` のタイトルだけが総合ランキングの対象 |

- スコアのシートは、列の**位置ではなく1行目の見出し**で読み書きします。ラリーとジャンプバグの旧版のシートは、共通のスプレッドシートにそのままコピーすれば読めます（「踏破率」は「進行度」として扱う）
- **`_games` に無い gameId の記録は受け付けません**（0.16.0 の GAS から。前は初めてのスコアで自動で行が足されていた）。新しいタイトルは、最初のスコアを送る前に `_games` に1行書いてください。デモやテスト用は「総合に含める」を `FALSE` にします
- **1位の影**（0.22.0〜）：`kit.gameOver({ score, ghost })` に走りの記録を文字列で渡すと、登録のとき一緒に送ります。GAS は、いちばん上の1人分だけを `_ghosts` シートに残します。`kit.ranking.fetchGhost()` で `{ nickname, score, data }`（無ければ `null`）が返ります。使うゲームは `_games` の6列目「影の版」に版（例 `k1`）を書き、影は `k1:` で始めます。1位の人の影が残っていないときは `null` です（2位以下の影は出しません）。コースや速さを変えて古い影が合わなくなったら、版を上げ、「シート名」も新しくします
- `getResult()` が `stage`（どのステージ・コース・絵か）を返すと、スコアのシートの「ステージ」列に入り、`kit.ranking.records` の各記録にも `stage` として返ります（0.16.0〜）。`createRanking({ rowExtra })` で、記録ごとにサムネやリンクをニックネームの前に出せます
- `_games` の編集に再デプロイは要りません（総合ランキングは最大1分キャッシュされます）

### 旧版のスプレッドシートからの取り込み

Apps Script の画面で、次のような関数を足して1回実行します（同じ記録は二重に入りません）。

```js
function importLegacy() {
  importLegacySheet_("rally", "<ラリーの旧スプレッドシートのID>", "ranking");
  importLegacySheet_("jumpbug", "<ジャンプバグの旧スプレッドシートのID>", "ranking");
}
```

### 総合ランキングの計算

1. タイトルごとに、各プレイヤーの自己ベストを出す
2. **自己ベスト ÷ そのタイトルの1位 × 1000** を、そのタイトルのポイントにする（どのタイトルも満点は 1000）
3. 全タイトルのポイントの合計で順位を付ける（同点なら遊んだタイトル数が多い方が上）

- 同じ人の判定は、X ID があれば X ID（大文字と小文字は区別しない）、無ければニックネームで行います
- 救出した CNP は、全タイトル・全プレイの分を合算して表示します
- 登録したニックネームと X ID は、次回の登録フォームに自動で入ります（同じ端末・同じドメインの中だけ）

### ゲームの無いページに総合ランキングだけ出す

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/naonao1971/sakuya-kit@0.12.0/kit.css">
<section id="board"></section>
<script type="module">
  import { mountOverallRanking } from "https://cdn.jsdelivr.net/gh/naonao1971/sakuya-kit@0.12.0/kit.js";
  mountOverallRanking(document.getElementById("board"), { gasUrl: "https://script.google.com/macros/s/.../exec", limit: 50 });
</script>
```

## ディレクトリ

```
kit.js / kit.css   入口
sw-core.js         オフライン対応の Service Worker 本体（タイトルの sw.js から読む）
src/               部品ごとのモジュール
assets/cnp/        CNP 画像（256x256・透過 PNG）
gas/               共通ランキング用 Apps Script
demo/              最小の動作例（テンプレートの元）
tools/ogp.html     タイトル表記・OGP画像・アイコン・<head>・manifest.json を作るツール
docs/FEATURES.md   共通仕様のフィーチャーリスト（F1, F2, …。提案・進み具合）
docs/GAME-GUIDE.md 新作づくりガイド（Claude・Codex などに読ませる1枚もの。人向けの使い方つき）
docs/CDN-MOVE.md   jsDelivr が止まったときの引っ越し手順書
docs/INVENTORY.md  3作の共通部品の棚卸し（何を kit に入れ、何をタイトル側に残したか）
.claude/skills/sakuyagamesskill/
                   新作づくりの skill（元ネタのレトロゲームと要件 → 質問で企画 → プロト → 公開 → わいわいタウン掲載）。
                   このリポジトリを開いたセッションで自動で読まれる。references/（質問票・元ネタ表・kit のルール・公開手順）、
                   assets/starter/（新作の index.html の土台）、scripts/（自動プレイテスト、OGP・アイコンの書き出し）
```
