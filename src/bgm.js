// BGM。曲を流す係と、ファミコン風の楽器セット。音声ファイルは持たず、ブラウザの中で音を作る。
// 2026-11-30 なおなお「音楽はゲームごとに合うものを付けたい。共通にできるところは kit へ」
//
// 曲は2種類ある。どちらも音符（曲そのもの）はタイトルの側に書く。
//   loopSong … 最初に1周ぶんをまるごと作っておき、くり返し流す。つなぎ目で途切れず、重い処理は最初の1回だけ。
//              こだまの残りも曲の頭へ回り込ませる（咲耶フットボールのタイトル曲）
//   seqSong  … 1音ずつ、少し先まで予約して鳴らす。プレイ中にテンポや調を変えられる
//              （咲耶ディグ・ジャンプバグ・Nounラリー）
//
// kit が受け持つこと:
//   - 流す・止める。ふわっと入って、すっと消える
//   - ポーズ・別のアプリ（タブ）・縦持ちの案内の間は止め、戻ったら続きから
//   - 効果音とは別の音量と、BGMだけのオン/オフ（kit.js が ⚙ と 🎵 に出す）
//   - ブラウザは画面に触るまで音を出せないので、BGM を流したい画面で最初に触ったときに鳴らし始める

export const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// ---- 楽器セット（loopSong の write に渡す） ----
// 時間はすべて秒。put(t, dur, gain, wave, env) が基本で、ほかはその組み合わせ。
// 1周の長さを超えた音は、曲の頭へ回り込む（くり返したときにつながる）
export function createWriter({ bpm, bars, beatsPerBar = 4, sampleRate = 22050, seed = 1 }) {
  const SR = sampleRate;
  const BEAT = 60 / bpm;
  const E8 = BEAT / 2;
  const S16 = BEAT / 4;
  const BAR = BEAT * beatsPerBar;
  const N = Math.round(BAR * bars * SR);
  const mix = new Float32Array(N);
  // 毎回同じ音になるよう、ノイズも決まった順の乱数で作る
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;

  function put(t, dur, g, wave, env) {
    const i0 = Math.round(t * SR);
    const n = Math.round(dur * SR);
    for (let i = 0; i < n; i++) {
      const x = i / SR;
      mix[(((i0 + i) % N) + N) % N] += wave(x) * env(x, dur) * g;
    }
  }
  // 波の形。f は Hz、x は音の頭からの秒
  const sq = (f, duty = 0.5) => (x) => ((x * f) % 1 < duty ? 1 : -1); // 矩形波（duty 0.125 / 0.25 / 0.5 で音色が変わる）
  const tri = (f) => (x) => 4 * Math.abs(((x * f) % 1) - 0.5) - 1; // 三角波（ベース向き）
  const saw = (f) => (x) => 2 * ((x * f) % 1) - 1;
  const sine = (f) => (x) => Math.sin(2 * Math.PI * f * x);
  const noise = () => () => rnd();
  // 音量の形。ar = 立ち上がり a 秒・終わり r 秒（decay を渡すと、のばす間に小さくなる）
  const ar = (a, r, decay = 0) => (x, d) => Math.min(1, x / a) * Math.min(1, (d - x) / r) * (decay ? Math.exp(-x / decay) : 1);
  const exp = (k) => (x) => Math.exp(-x * k);

  // ---- よく使う音 ----
  // 1音。midi はノート番号（60 = ド）。echo を渡すとこだまを1つ足す（{ after: 秒, gain }）
  function note(t, midi, dur, { wave = "square", duty = 0.25, gain = 0.05, a = 0.004, r = 0.05, decay = 0, echo = null } = {}) {
    const f = hz(midi);
    const w = wave === "triangle" ? tri(f) : wave === "saw" ? saw(f) : wave === "sine" ? sine(f) : sq(f, duty);
    const env = ar(a, r, decay);
    put(t, dur, gain, w, env);
    if (echo) put(t + echo.after, dur, echo.gain, w, env);
  }
  // ドラム。kick = ドン、snare = タン、hat = チッ
  // kick は周波数を下げながら鳴らすので、位相を積み上げる（乱数は使わない）
  function kick(t, g = 0.3) {
    let ph = 0;
    put(t, 0.14, g, (x) => {
      ph += (50 + 110 * Math.exp(-x * 35)) / SR;
      return Math.sin(2 * Math.PI * ph);
    }, exp(18));
  }
  function snare(t, g = 0.07) {
    put(t, 0.12, g, noise(), exp(28));
    put(t, 0.12, g * 0.8, tri(190), exp(30));
  }
  function hat(t, g = 0.02) {
    put(t, 0.03, g, noise(), ar(0.001, 0.025));
  }
  // 小節 bar の、頭から step 個目の8分音符の時刻
  const at = (bar, step = 0) => bar * BAR + step * E8;

  return {
    SR, N, BEAT, E8, S16, BAR, bars, mix,
    hz, rnd, put, sq, tri, saw, sine, noise, ar, exp,
    note, kick, snare, hat, at,
  };
}

// ---- 曲を作る ----
// write(m) の中で、m.note / m.kick などを使って1周ぶんを書く。
// drive と level は仕上げの音量のまとめ（大きい音を丸めて、割れないようにする）。drive: 0 で丸めない
export function loopSong({ bpm, bars, beatsPerBar = 4, sampleRate = 22050, volume = 0.3, fadeIn = 1.2, fadeOut = 0.3, drive = 1.5, level = 0.75, seed = 1, write }) {
  let data = null;
  let buffers = new WeakMap(); // AudioContext ごとの AudioBuffer
  const song = {
    kind: "loop",
    bpm, bars, sampleRate, volume, fadeIn, fadeOut,
    get duration() {
      return ((60 / bpm) * beatsPerBar * bars);
    },
    // 1周ぶんの音（Float32Array）。最初に呼んだときに作る。テストや書き出しにも使える
    render() {
      if (data) return data;
      const m = createWriter({ bpm, bars, beatsPerBar, sampleRate, seed });
      write(m);
      if (drive) for (let i = 0; i < m.N; i++) m.mix[i] = Math.tanh(m.mix[i] * drive) * level;
      data = m.mix;
      return data;
    },
    // 画面が落ち着いたあとの空き時間に作っておく（初めて流すときに待たせない）
    prepare() {
      if (data || typeof window === "undefined") return;
      const go = () => song.render();
      if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 4000 });
      else setTimeout(go, 1500);
    },
    _buffer(ctx) {
      let b = buffers.get(ctx);
      if (!b) {
        const d = song.render();
        b = ctx.createBuffer(1, d.length, sampleRate);
        b.getChannelData(0).set(d);
        buffers.set(ctx, b);
      }
      return b;
    },
    // 流し始める。offset は曲の頭からの秒（続きから流すとき）
    _start(ctx, out, { offset = 0, rate = 1, fade = fadeIn } = {}) {
      const now = ctx.currentTime;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now);
      if (fade > 0) g.gain.linearRampToValueAtTime(volume, now + fade);
      else g.gain.setValueAtTime(volume, now);
      g.connect(out);
      const src = ctx.createBufferSource();
      src.buffer = song._buffer(ctx);
      src.loop = true;
      src.playbackRate.value = rate;
      src.connect(g);
      const dur = song.duration;
      const off = ((offset % dur) + dur) % dur;
      src.start(now, off);
      let startAt = now - off / rate;
      let curRate = rate;
      return {
        song,
        // いま曲の頭から何秒目か
        position() {
          return (((ctx.currentTime - startAt) * curRate) % dur + dur) % dur;
        },
        setRate(r) {
          const pos = this.position();
          curRate = r;
          src.playbackRate.setValueAtTime(r, ctx.currentTime);
          startAt = ctx.currentTime - pos / r;
        },
        stop(f = fadeOut) {
          const t = ctx.currentTime;
          g.gain.cancelScheduledValues(t);
          g.gain.setValueAtTime(g.gain.value, t);
          g.gain.linearRampToValueAtTime(0, t + f);
          src.stop(t + f + 0.05);
          src.onended = () => g.disconnect();
        },
      };
    },
  };
  return song;
}

// 1音ずつ鳴らす曲。step(i, m) が 1 ステップ（ふつうは8分音符）ごとに呼ばれる。i は 0 から steps-1 のくり返し。
// stepDur は1ステップの秒数。関数にすると毎ステップ読み直す（燃料が減ったら速くする、など）。
// m に渡るもの:
//   m.t     このステップが鳴る時刻（AudioContext の時刻）
//   m.dur   このステップの長さ（秒。テンポを変えるとここが変わる）
//   m.hz(midi)
//   m.tone({ freq | midi, to, dur, type, gain, delay, env })  env: "pluck"（既定。kit.sfx.tone と同じ、すぐ立ち上がって減る）
//                                                              "gate"（オルガンのように同じ大きさでのばす）
//   m.noise({ dur, gain, delay, filterFrom, filterTo })        kit.sfx.noise と同じ
export function seqSong({ steps, stepDur, step, volume = 1, fadeIn = 0, fadeOut = 0.15, lookahead = 0.12 }) {
  const song = {
    kind: "seq",
    steps, volume, fadeIn, fadeOut,
    prepare() {},
    _start(ctx, out, { offset = 0, rate = 1, fade = fadeIn } = {}) {
      const g = ctx.createGain();
      const now = ctx.currentTime;
      g.gain.setValueAtTime(fade > 0 ? 0 : volume, now);
      if (fade > 0) g.gain.linearRampToValueAtTime(volume, now + fade);
      g.connect(out);
      let noiseBuf = null;
      let i = Math.floor(offset) % steps;
      let next = now + 0.05;
      let curRate = rate;
      let on = true;
      const len = () => (typeof stepDur === "function" ? stepDur() : stepDur) / curRate;

      function tone({ freq, midi, to = null, dur = 0.12, type = "square", gain = 0.2, delay = 0, env = "pluck" } = {}) {
        const t0 = m.t + delay;
        if (t0 < ctx.currentTime) return; // 遅れた音は鳴らさない（つぶれて「プチッ」となるだけ）
        const o = ctx.createOscillator();
        const v = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq != null ? freq : hz(midi), t0);
        if (to !== null) o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur);
        if (env === "gate") {
          // 矩形波をそのまま鳴らすとプチプチ鳴るので、頭と尻に短い傾斜をつける
          v.gain.setValueAtTime(0, t0);
          v.gain.linearRampToValueAtTime(gain, t0 + 0.008);
          v.gain.setValueAtTime(gain, t0 + dur * 0.7);
          v.gain.linearRampToValueAtTime(0, t0 + dur);
        } else {
          v.gain.setValueAtTime(0.0001, t0);
          v.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
          v.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        }
        o.connect(v).connect(g);
        o.start(t0);
        o.stop(t0 + dur + 0.02);
      }
      function noise({ dur = 0.2, gain = 0.2, delay = 0, filterFrom = 1800, filterTo = 200 } = {}) {
        const t0 = m.t + delay;
        if (t0 < ctx.currentTime) return;
        if (!noiseBuf) {
          const n = ctx.sampleRate;
          noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
          const d = noiseBuf.getChannelData(0);
          for (let k = 0; k < n; k++) d[k] = Math.random() * 2 - 1;
        }
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        src.loop = true;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(filterFrom, t0);
        lp.frequency.exponentialRampToValueAtTime(Math.max(40, filterTo), t0 + dur);
        const v = ctx.createGain();
        v.gain.setValueAtTime(gain, t0);
        v.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(lp).connect(v).connect(g);
        src.start(t0);
        src.stop(t0 + dur + 0.02);
      }
      const m = { t: 0, dur: 0, hz, tone, noise };

      // 少し先（lookahead 秒）までの音をまとめて予約する。setInterval の揺れで音がもたつかないように
      function pump() {
        if (!on) return;
        while (next < ctx.currentTime + lookahead) {
          const at = Math.max(next, ctx.currentTime + 0.01);
          m.t = at;
          m.dur = len();
          step(i, m);
          next = at + m.dur;
          i = (i + 1) % steps;
        }
      }
      pump();
      const timer = setInterval(pump, 25);
      return {
        song,
        position: () => i,
        setRate(r) {
          curRate = r;
        },
        stop(f = fadeOut) {
          on = false;
          clearInterval(timer);
          const t = ctx.currentTime;
          g.gain.cancelScheduledValues(t);
          g.gain.setValueAtTime(g.gain.value, t);
          g.gain.linearRampToValueAtTime(0, t + f);
          // 予約済みの音が鳴り終わってから外す
          setTimeout(() => g.disconnect(), (f + lookahead + 0.5) * 1000);
        },
      };
    },
  };
  return song;
}

// ---- 曲を流す係 ----
// sfx（kit.sfx）の AudioContext を使い、効果音とは別の音量の線（bus）を出口につなぐ。
// canPlay() は kit が渡す「いま流してよいか」（ポーズ中・縦持ちの案内中・ページが裏にあるときは false）
export function createBgm({ sfx, canPlay = () => true }) {
  const B = {
    muted: false,
    volume: 0.5,
    bus: null,
    want: null, // 流したい曲
    voice: null, // いま鳴っているもの
    rate: 1,
    resume: new Map(), // 曲ごとの「続きの位置」
  };

  function bus() {
    if (!sfx.ctx) return null;
    if (!B.bus || B.bus.context !== sfx.ctx) {
      B.bus = sfx.ctx.createGain();
      B.bus.gain.value = B.muted ? 0 : B.volume;
      B.bus.connect(sfx.ctx.destination);
    }
    return B.bus;
  }

  function halt(fade) {
    if (!B.voice) return;
    B.resume.set(B.voice.song, B.voice.position());
    B.voice.stop(fade);
    B.voice = null;
  }

  // 「流したい曲」と「いま流してよいか」を見比べて、鳴らす・止めるを決める。kit が毎フレーム呼ぶ
  function sync() {
    const ctx = sfx.ctx;
    const ok = !!B.want && !B.muted && !!ctx && ctx.state === "running" && canPlay();
    if (B.voice && (!ok || B.voice.song !== B.want)) halt();
    if (ok && !B.voice) {
      const offset = B.resume.get(B.want) || 0;
      // 続きから流すときは、ふわっとではなく短く入る
      B.voice = B.want._start(ctx, bus(), { offset, rate: B.rate, fade: offset ? 0.15 : undefined });
    }
  }

  const api = {
    get muted() {
      return B.muted;
    },
    get volume() {
      return B.volume;
    },
    get playing() {
      return !!B.voice;
    },
    get song() {
      return B.want;
    },
    // 曲を流す。同じ曲がもう流れていれば何もしない。{ restart: true } で頭から
    play(song, { restart = false } = {}) {
      if (!song) return api.stop();
      if (song.prepare) song.prepare();
      if (restart || song !== B.want) {
        B.resume.delete(song);
        if (B.voice && B.voice.song === song) {
          B.voice.stop(0.05);
          B.voice = null;
        }
      }
      B.want = song;
      sync();
      return api;
    },
    // 止める。次に同じ曲を play したときは頭から
    stop(fade) {
      if (B.voice) {
        B.voice.stop(fade);
        B.voice = null;
      }
      if (B.want) B.resume.delete(B.want);
      B.want = null;
      return api;
    },
    setMuted(m) {
      B.muted = !!m;
      if (B.bus) B.bus.gain.value = B.muted ? 0 : B.volume;
      sync();
    },
    setVolume(v) {
      B.volume = Math.max(0, Math.min(1, v));
      if (B.bus) B.bus.gain.value = B.muted ? 0 : B.volume;
    },
    // 速さ。1 がふつう。loopSong は音の高さもいっしょに上がる（レコードを速く回すのと同じ）。seqSong は高さはそのまま
    // 毎フレーム呼んでもよい（同じ速さなら何もしない）
    setRate(r) {
      r = r > 0 ? r : 1;
      if (r === B.rate) return;
      B.rate = r;
      if (B.voice) B.voice.setRate(B.rate);
    },
    sync,
  };
  return api;
}
