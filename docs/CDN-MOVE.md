# jsDelivr が止まったときの引っ越し手順書

ゲームとアプリは、共通の部品（sakuya-kit・naoblock-kit）を **jsDelivr**（`cdn.jsdelivr.net`。GitHub の中身を世界中に配ってくれる無料のサービス）から読んでいます。
ここが止まった・終わったときに、**上から順に**進めてください。部品の本物は GitHub にタグごと残っているので、引っ越しは「写しを別の場所に置いて、アドレスを書き換える」だけです。

- 印：🙋 ＝ なおなおさんの操作か OK が要る／👩‍💻 ＝ ちーちゃん・こはくが進める
- 版と書き換える場所は 2026-12-25 に各リポジトリの既定ブランチで調べたもの。**手順3で必ず調べ直す**
- 手元の予行演習で確かめたことと、まだ確かめていないことは、いちばん下にあります

## 0. 何が起きるか（慌てる前に）

| | jsDelivr が止まっている間 |
| --- | --- |
| 咲耶シリーズ6本：前に遊んだ人 | 遊べる（部品がスマホに保存されている） |
| 咲耶シリーズ6本：初めての人 | **始まらない** |
| 組立図アプリ 2D・3D | **動かない**（前に使った人は、ブラウザの一時保存が残っていれば動くこともある）。2D は最初の画面が出るので一見ふつうだが、絵の一覧が出ない |
| naoblock.com のトップ・ランキング | ページは出る。総合ランキングの欄だけ「ランキングを読み込めませんでした。」 |

点数の記録（ランキングのシート）は別の場所にあるので、消えません。

## 1. 本当に止まっているか確かめる 👩‍💻

**いつものスマホでゲームを開いて確かめない。** 保存した部品で動くので、止まっていても遊べてしまいます。

1. ブラウザで次を開く。文字がずらっと出れば生きている
   - <https://cdn.jsdelivr.net/gh/naonao1971/sakuya-kit@0.17.2/kit.js>
   - <https://cdn.jsdelivr.net/gh/naonao1971/naoblock-kit@0.2.0/kit.js>
2. 出なければ、Wi-Fi を切ってスマホの回線でも開く（自分の回線のせいではないか）
3. ほかの人の部品も開く：<https://cdn.jsdelivr.net/npm/jquery@3.7.1/dist/jquery.min.js>
4. お知らせを見る：<https://status.jsdelivr.com/>

| 結果 | どうする |
| --- | --- |
| 全部開ける | jsDelivr は無事。ゲーム側の不具合を調べる（この手順書は使わない） |
| 片方の回線だけ開けない | その回線の問題。待つ |
| うちの2つだけ開けない | GitHub の[タグ](https://github.com/naonao1971/sakuya-kit/tags)とリポジトリが公開のまま残っているかを見る。残っていれば手順2へ |
| ほかの人の部品も開けない | jsDelivr が止まっている。手順2へ |

## 2. 引っ越すか、待つか決める 🙋

| 様子 | おすすめ |
| --- | --- |
| 止まって数時間・復旧のお知らせがある | **待つ**。たいてい、引っ越すより早く直る |
| 半日たっても直らない・見込みが出ない | 引っ越す |
| 「提供を終える」と発表された | まだ動いていても、終わる日より前に引っ越す |

「半日」はこはくの目安です。決めるのはなおなおさん。

引っ越すなら、置き場所も決めます。

| 候補 | |
| --- | --- |
| ① Cloudflare Pages（**おすすめ**） | naoblock.com で使っているので、増えるサービスがない |
| ② GitHub Pages | 写し用の公開リポジトリを1つ作る |
| ③ ほかの CDN | いちばん早いが、また同じことが起きうる |

できれば `kit.naoblock.com` のような**自分のアドレス**を付けます。次に引っ越すとき、ゲーム側を書き換えずに済みます。
（下では新しい置き場所を `https://kit.example.com` と書きます。決まったアドレスに読み替えてください）

## 3. 使っている場所と版を調べ直す 👩‍💻

GitHub の画面の検索や `gh api search/code` は**使わない**（2026-12-25 に試すと、たくさんあるのに1件しか出なかった）。全部取ってきて検索します。

```bash
mkdir -p ~/cdn-move/repos && cd ~/cdn-move/repos
gh repo list naonao1971 --limit 200 --no-archived --json name --jq '.[].name' |
  while read -r r; do [ -d "$r" ] || git clone -q "https://github.com/naonao1971/$r"; done

# 書き換える場所（文書は除く）
for r in */; do git -C "$r" grep -nI jsdelivr -- ':!*.md' | cut -c1-200 | sed "s#^#$r#"; done

# 使っている版
for r in */; do git -C "$r" grep -hoIE '(sakuya|naoblock)-kit@[0-9]+\.[0-9]+\.[0-9]+' -- ':!*.md' ':!*backlogs.json'; done | sort | uniq -c
```

`git clone` は既定ブランチを取ってきます。咲耶フットボールの既定ブランチは `main` ではなく `claude/exciting-sagan-a914c8` です（PR の向き先もこちら）。

**先に直すもの（本番が動かない）**

| リポジトリ | ファイル | 読んでいるもの（2026-12-25） |
| --- | --- | --- |
| SakuyaFootball・SakuyaInvaders・SakuyaDig・SakuyaJumpBug・SakuyaRallyCnp・SakuyaScramble | `index.html`（`kit.css` と `kit.js` の2か所） | sakuya-kit@0.17.2 |
| 同じ6本 | `sw.js`（1か所） | sakuya-kit（版は `kit.js` と同じものが自動で入る） |
| naoblock-builder（2D） | `src/kit.js` | naoblock-kit@0.2.0 |
| 〃 | `src/bgm.js` | sakuya-kit@0.15.0 の `src/bgm.js` |
| 〃 | `src/sharedranking.js` | sakuya-kit@0.16.0 の `src/ranking.js` |
| naoblock-builder-3d（3D） | `kit.js` | naoblock-kit@0.2.0 |
| naoblock | `index.html`・`ranking/index.html` | sakuya-kit@0.2.0 |

**あとで直すもの（本番は動く。新作づくりや確認で使う）**

| リポジトリ | ファイル | 中身 |
| --- | --- | --- |
| sakuya-kit | `sw-core.js` | `kitFile` の判定（手順7） |
| 〃 | `src/brand.js` | 新作の `<head>` に書き出すアドレス |
| 〃 | `.claude/skills/sakuyagamesskill/assets/starter/` の `index.html`・`sw.js` | 新作のひな形 |
| 〃 | `.claude/skills/sakuyagamesskill/scripts/playtest.mjs` | jsDelivr を手元の kit に差し替える所。直さないと、手元の kit を試しているつもりで本番の部品を試してしまう |
| 〃 | `demo/index.html`・`README.md`・`docs/GAME-GUIDE.md`・スキルの `references/kit-rules.md` | 説明 |
| naoblock-kit | `README.md`・`.claude/skills/naoblock/references/kit-change.md` | 説明 |

- この表に無い場所が検索で出たら、それも直す（表に載せていない非公開のものがあります）
- naoblock の `assets/backlogs.json` は自動で作られる写しなので、触らない

## 4. 部品の写しを作って置く

### 4-1. 写しを作る 👩‍💻

`kit.js`・`kit.css`・`sw-core.js` の3つだけでは**動きません**（`src/` と `assets/` も読むため）。タグを丸ごと取り出します。
版の並びは、手順3で出たものに合わせてください。手順7で出す新しい版も、出したらここに足します。

```bash
cd ~/cdn-move
put() { # put <リポジトリ> <版>
  d="site/gh/naonao1971/$1@$2"; mkdir -p "$d" && git -C "repos/$1" archive "$2" | tar x -C "$d"
}
for v in 0.2.0 0.15.0 0.16.0 0.17.2 0.18.0; do put sakuya-kit "$v"; done
put naoblock-kit 0.2.0
printf '/*\n  Access-Control-Allow-Origin: *\n' > site/_headers   # Cloudflare Pages 用の許可
ls site/gh/naonao1971
```

守ること：
- **フォルダの形を変えない**（`/gh/naonao1971/sakuya-kit@0.17.2/kit.js`）。kit は、アドレスの `/sakuya-kit@版/` を見て機内モード対応を動かします。この形でないと、遊べても**機内モードで開けなくなります**
- **版ごとの中身を1文字も変えない**。直したいときは新しい版を出す

### 4-2. 置く 🙋

- ① Cloudflare Pages：ダッシュボードの Workers & Pages で新しい Pages を作り、`site` フォルダをそのままアップロードする。自分のアドレスを付けるなら Custom domains で足す
- ② GitHub Pages：公開リポジトリを作って `site` の中身と、空のファイル `.nojekyll` を置き、Settings → Pages で公開する

（画面の名前は変わっているかもしれません）

### 4-3. 置けたか確かめる 👩‍💻

```bash
NEW=https://kit.example.com   # 決まったアドレスに
cd ~/cdn-move/site
for f in gh/naonao1971/*/kit.js gh/naonao1971/sakuya-kit@*/{kit.css,sw-core.js,src/bgm.js,src/ranking.js,assets/cnp/cnp_sotai_luna.png}; do
  [ -f "$f" ] || continue   # 古い版には無いファイルがある
  curl -fsS "$NEW/$f" | cmp -s - "$f" && echo "OK $f" || echo "NG $f"
done
curl -sSI "$NEW/gh/naonao1971/sakuya-kit@0.17.2/kit.js" | grep -iE '^HTTP|content-type|access-control'
```

- 全部 `OK`
- `access-control-allow-origin: *` がある。**無いとゲームは始まらない**（別のサイトの部品を読む許可）
- `content-type` が `javascript`

1つでも欠けたら、手順5へ進まない。

## 5. アドレスを書き換える 👩‍💻

**版の番号は変えず、アドレスの前半だけ**を書き換えます。これだけで、初めての人も機内モードも元どおりになります。急いでいるときに版上げを混ぜません。

リポジトリごとに作業ブランチを作って：

```bash
NEW=https://kit.example.com   # 決まったアドレスに
git switch -c cdn-move
git grep -lI 'cdn.jsdelivr.net/gh/naonao1971/' -- ':!*.md' ':!*backlogs.json' |
  NEW="$NEW" xargs perl -pi -e 's#https://cdn\.jsdelivr\.net/gh/naonao1971/#$ENV{NEW}/gh/naonao1971/#g'
git diff --stat
git grep -nI jsdelivr -- ':!*.md'   # 残りを見る
```

- 順番：**組立図アプリ 2D・3D → 咲耶シリーズ6本 → naoblock**（2D・3D は、前に使った人も動かないことが多いため）
- 2D・3D は、いつもの版の番号（`index.html` の `data-version` など）も上げる。古いファイルがスマホに残らないように
- 1リポジトリ1PR。バックログに行が無ければ、説明の行の頭に「バックログ対象外」と書く
- `playtest.mjs` は、アドレスを書き換えたゲームでは手元の kit に差し替わらない。先に手順7の `playtest.mjs` を直すか、確認用の URL で見る

🙋 **マージはなおなおさん。** 1本目をマージしたら手順6で確かめ、よければ残りへ進みます。

## 6. 引っ越したあとの確かめ方

本番に出るまで数分かかります。

👩‍💻 本番のページに古いアドレスが残っていないか（何も出なければ OK）：

```bash
for u in sakuyafootball invaders dig jumpbug rally sakuya; do
  for f in index.html sw.js; do curl -fsSL "https://$u.naoblock.com/$f" | grep -q jsdelivr && echo "残り: $u/$f"; done
done
for u in builder.naoblock.com/src/kit.js builder.naoblock.com/src/bgm.js builder.naoblock.com/src/sharedranking.js \
         builder-3d.naoblock.com/kit.js naoblock.com/ naoblock.com/ranking/; do
  curl -fsSL "https://$u" | grep -q 'cdn.jsdelivr.net/gh/naonao1971' && echo "残り: $u"
done
```

`curl: ... error` と出たら、確かめられていないので「OK」にしない。

🙋 スマホで（**2通りとも**）：

| 開き方 | すること | こうなれば OK |
| --- | --- | --- |
| **初めての人**：プライベートブラウズ | 6本のゲームを開いてスタート | 始まる。音が出る |
| 〃 | 2D・3D を開く | 絵の一覧が出て、1つ選ぶと遊べる |
| 〃 | naoblock.com とランキングを開く | 総合ランキングに名前が並ぶ |
| **前に遊んだ人**：いつものブラウザ | ゲームを開いてスタート | 始まる。自分のハイスコアが残っている |
| 〃 | 10秒待って閉じ、機内モードで開き直す | 始まる |

## 7. 落ち着いたら：kit の側も直す 👩‍💻

急ぎません。やらなくても遊べますが、kit の版を上げるたびに古い部品がスマホに残っていきます。

1. `sw-core.js` の `kitFile` に新しいアドレスを**足す**（古いほうも残す。保存済みの古い部品を片付けるのに使う）

   ```js
   const kitFile = (url) => /^https:\/\/(?:cdn\.jsdelivr\.net|kit\.example\.com)\/gh\/naonao1971\/sakuya-kit@([^/]+)\//.exec(url);
   ```
2. 手順3の「あとで直すもの」を直す
3. `kit.js` の `VERSION` と `CHANGELOG.md` を上げて PR → 🙋 マージ → 新しいタグ
4. 新しい版の写しを足す（手順4。**前の版の写しは消さない**）
5. ゲーム6本の `kit.css` と `kit.js` を新しい版にそろえる（CHANGELOG を読んでから、いつもの版上げと同じ）

これからは、**kit の版を出すたびに手順4の写しも足す**ことになります。

## 8. 元に戻すとき 🙋

jsDelivr が直っても、**急いで戻さなくて大丈夫**です。戻すかはなおなおさんが決めます。提供が終わったのなら戻しません。

1. 手順1で、jsDelivr が直っていることを確かめる（1日ほど様子を見る）
2. 手順5の PR を取り消す PR（GitHub の［Revert］）を作り、1本ずつマージする。手順7で版を上げたあとなら、Revert ではなくアドレスだけを jsDelivr に戻す。その版が jsDelivr で開けることも先に確かめる
3. 手順6と同じように確かめる（1つめのコマンドは、「残り」と出れば戻っている）
4. **新しい置き場所はすぐ消さない。** 開いたままのページが、まだ読みに来ることがある。消すときはなおなおさんの OK をもらう

途中で困ったときも同じです。書き換えの PR を Revert すれば、元の形に戻ります。

## 確かめたこと・まだのこと（2026-12-25 こはく）

**手元で予行演習した**（パソコンの Chromium。jsDelivr を止め、部品の写しを別のアドレスに置いて、本番と同じ中身のページを開いた）
- 6本とも：止まると初めての人は始まらない → アドレスだけ書き換えると始まり、機内モードでも始まる
- 前に遊んだ人（インベーダーで確認）：止まっていても始まる。引っ越し後も、元に戻したあとも始まる
- `kitFile` を直した版では、古い版の部品が片付く。直さない版でも保存はされる
- アドレスに `/sakuya-kit@版/` が無いと機内モードで開けない。別サイトの許可（CORS）が無いと始まらない
- 2D・3D・naoblock：止まると読めず、書き換えると読める

**未確認**
- iPhone・Android の実機
- Cloudflare Pages・GitHub Pages に実際に置くこと（`@` の入ったフォルダ名が通るか、も）。だから手順4-3 を飛ばさない
- 3D を最後まで遊ぶこと。3D は別のサービス（unpkg）からも部品を読むので、そちらが止まったときは、この手順書では直らない
