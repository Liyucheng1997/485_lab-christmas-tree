/* 声音：一只用 WebAudio 现场合成的八音盒，加上风声、炉火和音效。没有任何音频文件。
 * 曲子都是公有领域的老歌，谱子直接写在下面（音名:拍数）。
 * 每个音符响起时会通知画面（poll），灯串就是这样跟着旋律跳的。 */

const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midiOf = (s) => {
  const m = s.match(/^([A-G])([#b]?)(\d)$/);
  return SEMI[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (+m[3] + 1) * 12;
};
const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);

/** "G4:1.5 A4:.5 r:1" → [{ at, midi, dur }]，单位是拍。 */
function parse(text, startAt = 0) {
  let at = startAt;
  const out = [];
  for (const tok of text.trim().split(/\s+/)) {
    if (tok === "|") continue;
    const [n, d] = tok.split(":");
    const dur = d ? +d : 1;
    if (n !== "r") out.push({ at, midi: midiOf(n), dur });
    at += dur;
  }
  return { notes: out, beats: at };
}

const CHORD = { "": [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10] };
function chordOf(name) {
  const m = name.match(/^([A-G][#b]?)(m|7)?$/);
  const root = midiOf(`${m[1]}3`);
  return CHORD[m[2] || ""].map((x) => root + x);
}

const SONGS = [
  {
    name: "平安夜", bpm: 84, meter: 3, shift: -2, style: "rock",
    melody: `G4:1.5 A4:.5 G4 | E4:3 | G4:1.5 A4:.5 G4 | E4:3 | D5:2 D5 | B4:3 | C5:2 C5 | G4:3 |
      A4:2 A4 | C5:1.5 B4:.5 A4 | G4:1.5 A4:.5 G4 | E4:3 | A4:2 A4 | C5:1.5 B4:.5 A4 | G4:1.5 A4:.5 G4 | E4:3 |
      D5:2 D5 | F5:1.5 D5:.5 B4 | C5:3 | E5:3 | C5 G4 E4 | G4:1.5 F4:.5 D4 | C4:3 | r:3`,
    chords: "C C C C G G C C F F C C F F C C G G7 C C C G7 C C",
  },
  {
    name: "圣诞树", bpm: 96, meter: 3, shift: 0, pickup: 1, style: "waltz",
    melody: `C4 | F4:.75 F4:.25 F4 G4 | A4:.75 A4:.25 A4:1.5 A4:.5 | G4:.5 A4:.5 Bb4 E4 | G4 F4 C4 |
      F4:.75 F4:.25 F4 G4 | A4:.75 A4:.25 A4:1.5 A4:.5 | G4:.5 A4:.5 Bb4 E4 | G4 F4 r:.5 C5:.5 |
      C5:.5 A4:.5 D5:1.5 C5:.5 | C5:.5 Bb4:.5 Bb4:1.5 Bb4:.5 | Bb4:.5 G4:.5 C5:1.5 Bb4:.5 | Bb4:.5 A4:.5 A4 C4 |
      F4:.75 F4:.25 F4 G4 | A4:.75 A4:.25 A4:1.5 A4:.5 | G4:.5 A4:.5 Bb4 E4 | G4 F4 r`,
    chords: "F F C7 F F F C7 F F C7 C7 F F F C7 F",
  },
  {
    name: "铃儿响叮当", bpm: 176, meter: 4, shift: 0, style: "bounce",
    melody: `E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:.5 | E4:4 | F4 F4 F4:1.5 F4:.5 | F4 E4 E4 E4:.5 E4:.5 | E4 D4 D4 E4 | D4:2 G4:2 |
      E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:.5 | E4:4 | F4 F4 F4:1.5 F4:.5 | F4 E4 E4 E4:.5 E4:.5 | G4 G4 F4 D4 | C4:4`,
    chords: "C C C C F C D7 G C C C C F C G7 C",
  },
  {
    name: "祝你圣诞快乐", bpm: 152, meter: 3, shift: 0, pickup: 1, style: "waltz",
    melody: `G4 | C5 C5:.5 D5:.5 C5:.5 B4:.5 | A4 A4 A4 | D5 D5:.5 E5:.5 D5:.5 C5:.5 | B4 G4 G4 | E5 E5:.5 F5:.5 E5:.5 D5:.5 | C5 A4 G4:.5 G4:.5 | A4 D5 B4 | C5:2 G4 |
      C5 C5 C5 | B4:2 B4 | C5 B4 A4 | G4:2 D5 | E5 D5 C5 | G5 G4 G4:.5 G4:.5 | A4 D5 B4 | C5:3`,
    chords: "C F D7 G E7 Am G7 C C G D7 G C G G7 C",
  },
];

/** 把一首歌展开成按时间排好的事件：旋律、低音、分解和弦、铺底、和弦标记。 */
function arrange(song) {
  const spb = 60 / song.bpm, pickup = song.pickup || 0, ev = [];
  const mel = parse(song.melody).notes;
  for (const n of mel) ev.push({ t: n.at * spb, k: "mel", midi: n.midi + song.shift + 12, vel: 0.9 });
  const chords = song.chords.split(/\s+/);
  chords.forEach((name, bar) => {
    const c = chordOf(name).map((x) => x + song.shift), b0 = (pickup + bar * song.meter) * spb;
    ev.push({ t: b0, k: "chord", notes: c, dur: song.meter * spb });
    const at = (beat, midi, vel) => ev.push({ t: b0 + beat * spb, k: "acc", midi, vel });
    if (song.style === "rock") [[0, c[0]], [0.5, c[2]], [1, c[0] + 12], [1.5, c[1] + 12], [2, c[0] + 12], [2.5, c[2]]].forEach(([b, m], i) => at(b, m, i ? 0.26 : 0.42));
    else if (song.style === "waltz") { at(0, c[0], 0.42); at(1, c[1] + 12, 0.22); at(1, c[2], 0.2); at(2, c[1] + 12, 0.22); at(2, c[2], 0.2); }
    else { at(0, c[0], 0.42); at(1, c[1] + 12, 0.24); at(2, c[2], 0.34); at(3, c[1] + 12, 0.24); at(3, c[0] + 12, 0.2); }
  });
  ev.sort((a, b) => a.t - b.t);
  return { ev, length: (pickup + chords.length * song.meter) * spb };
}

/* 开场曲：《钟声颂歌》的固定音型，一层层加厚，最后一串上行音阶把星星送上树顶。 */
export const INTRO_BAR = 1.08; // 一小节多少秒；开场动画的时间点都按小节算
export const INTRO_BARS = 12;
function arrangeIntro() {
  const b = INTRO_BAR / 3, ev = [];
  const G = { Gm: ["G3", "Bb3", "D4"], F: ["F3", "Bb3", "D4"], Eb: ["Eb3", "G3", "Bb3"], D: ["D3", "F#3", "A3"] };
  const plan = [null, null, "Gm", "F", "Eb", "D", "Gm", "F", "Eb", "D"];
  plan.forEach((ch, bar) => {
    const t0 = bar * INTRO_BAR, grow = bar / 10;
    [["Bb4", 0], ["A4", 1], ["Bb4", 1.5], ["G4", 2]].forEach(([n, at], i) => {
      ev.push({ t: t0 + at * b, k: "mel", midi: midiOf(n) + 12, vel: 0.42 + grow * 0.45 + (i ? 0 : 0.1) });
      if (bar >= 6) ev.push({ t: t0 + at * b, k: "acc", midi: midiOf(n) + 24, vel: 0.2 + grow * 0.15 });
    });
    if (!ch) return;
    const c = G[ch].map(midiOf);
    ev.push({ t: t0, k: "chord", notes: c, dur: INTRO_BAR });
    ev.push({ t: t0, k: "acc", midi: c[0], vel: 0.5 });
    if (bar >= 4) c.forEach((m, i) => ev.push({ t: t0 + (0.5 + i * 0.5) * b, k: "acc", midi: m + 12, vel: 0.26 }));
  });
  const run = ["D4", "E4", "F#4", "G4", "A4", "Bb4", "C5", "D5", "E5", "F#5", "G5", "A5"];
  ev.push({ t: 10 * INTRO_BAR, k: "chord", notes: ["D3", "F#3", "A3", "C4"].map(midiOf), dur: 2 * INTRO_BAR });
  run.forEach((n, i) => ev.push({ t: 10 * INTRO_BAR + i * b * 0.5, k: "mel", midi: midiOf(n) + 12, vel: 0.5 + i * 0.035 }));
  ev.sort((a, c) => a.t - c.t);
  return { ev, length: INTRO_BARS * INTRO_BAR };
}

export function createAudio({ volume = 0.8, music = true } = {}) {
  let ctx = null, master, musicBus, dry, wet, tone, thin, sfx, wind, fire, padBus;
  let playing = false, timer = 0, queue = [], cursor = 0, trackStart = 0, trackLen = 0, songIndex = 0, chord = [58, 62, 65];
  let onSong = null;
  const shown = []; // 等着通知画面的音符

  function impulse(seconds, decay) {
    const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const f = i / n;
        lp += ((Math.random() * 2 - 1) - lp) * (0.75 - f * 0.6); // 尾巴越来越暗
        d[i] = lp * Math.pow(1 - f, decay);
      }
    }
    return buf;
  }
  function noiseBuffer(seconds, shape) {
    const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = shape(i, n);
    return buf;
  }
  const gainNode = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC({ latencyHint: "interactive" });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3.5; comp.connect(ctx.destination);
    master = gainNode(volume, comp);
    // 音乐：薄 → 亮度 → 干 / 混响。镜头退到球外时声音变小变薄，像真的从桌上那只八音盒里出来
    tone = ctx.createBiquadFilter(); tone.type = "lowpass"; tone.frequency.value = 11000;
    thin = ctx.createBiquadFilter(); thin.type = "highpass"; thin.frequency.value = 40;
    thin.connect(tone);
    dry = gainNode(0.8, master);
    const conv = ctx.createConvolver();
    conv.buffer = impulse(3.6, 2.6);
    wet = gainNode(0.55, conv);
    conv.connect(master);
    tone.connect(dry); tone.connect(wet);
    musicBus = gainNode(1, thin);
    padBus = gainNode(1, thin);
    sfx = gainNode(0.9, master);
    const sfxWet = gainNode(0.5, conv);
    sfx.connect(sfxWet);

    // 风：低频噪声 + 缓慢摆动的带通
    const nb = noiseBuffer(6, (() => { let b = 0; return () => (b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02) * 3.5; })());
    const wsrc = ctx.createBufferSource(); wsrc.buffer = nb; wsrc.loop = true;
    const wf = ctx.createBiquadFilter(); wf.type = "bandpass"; wf.frequency.value = 420; wf.Q.value = 0.8;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.09; lg.gain.value = 190; lfo.connect(lg).connect(wf.frequency); lfo.start();
    wind = gainNode(0, master);
    wsrc.connect(wf).connect(wind); wsrc.start();

    // 炉火：细碎的噼啪声 + 低低的燃烧声
    let crack = 0;
    const fb = noiseBuffer(7, () => { if (Math.random() < 0.00028) crack = 0.4 + Math.random() * 0.6; crack *= 0.985; return crack * (Math.random() * 2 - 1) + (Math.random() * 2 - 1) * 0.012; });
    const fsrc = ctx.createBufferSource(); fsrc.buffer = fb; fsrc.loop = true;
    const ff = ctx.createBiquadFilter(); ff.type = "lowpass"; ff.frequency.value = 3800;
    fire = gainNode(0, master);
    fsrc.connect(ff).connect(fire); fsrc.start();
  }

  async function unlock() {
    init();
    if (ctx && ctx.state !== "running") { try { await ctx.resume(); } catch { /* 浏览器不让出声就算了 */ } }
    return !!ctx && ctx.state === "running";
  }

  /** 八音盒的一根音梳：基音 + 两个不谐和的高次泛音，高音衰减得更快。 */
  function tine(midi, t, vel, to = musicBus) {
    const f = hz(midi), decay = Math.min(3.4, 2.6 * Math.pow(440 / f, 0.45));
    const out = ctx.createGain();
    out.gain.value = vel * 0.32;
    out.connect(to);
    for (const [ratio, amp, len] of [[1, 1, 1], [2.005, 0.28, 0.6], [5.41, 0.16, 0.16], [8.9, 0.05, 0.06]]) {
      if (f * ratio > 16000) continue;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f * ratio;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.0025);
      g.gain.exponentialRampToValueAtTime(0.0004, t + decay * len);
      o.connect(g).connect(out);
      o.start(t); o.stop(t + decay * len + 0.02);
    }
  }
  /** 铺底的弦乐：很轻，只负责把空气填满。 */
  function pad(notes, t, dur) {
    const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 900; f.Q.value = 0.3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.028, t + Math.min(0.7, dur * 0.5));
    g.gain.linearRampToValueAtTime(0, t + dur + 0.8);
    f.connect(g).connect(padBus);
    for (const n of notes) for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth"; o.frequency.value = hz(n + 12); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.85);
    }
  }

  function pump() {
    if (!ctx || !playing) return;
    const horizon = ctx.currentTime + 1.3; // 标签页切到后台时定时器会变慢，所以多排一点
    for (;;) {
      while (cursor < queue.length && trackStart + queue[cursor].t < horizon) {
        const e = queue[cursor++], t = Math.max(trackStart + e.t, ctx.currentTime);
        if (e.k === "chord") pad(e.notes, t, e.dur);
        else tine(e.midi, t, e.vel);
        shown.push({ t, k: e.k, midi: e.midi, vel: e.vel, notes: e.notes });
      }
      if (cursor < queue.length || trackStart + trackLen > horizon) break;
      startTrack(arrange(SONGS[songIndex]), trackStart + trackLen + (queue.gap || 0), 2.2, SONGS[songIndex].name);
      songIndex = (songIndex + 1) % SONGS.length;
    }
  }
  function startTrack(track, at, gap, name) {
    queue = track.ev; queue.gap = gap; trackLen = track.length; trackStart = at; cursor = 0;
    if (name) shown.push({ t: at, k: "song", name });
  }
  function begin() {
    playing = true;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setTargetAtTime(1, ctx.currentTime, 0.05);
    padBus.gain.setTargetAtTime(1, ctx.currentTime, 0.05);
    clearInterval(timer);
    timer = setInterval(pump, 120);
    pump();
  }

  /** 从开场曲开始放，返回起始时刻（音频时钟），开场动画按它对拍子。 */
  function playIntro() {
    if (!ctx) return 0;
    songIndex = 0; shown.length = 0;
    const at = ctx.currentTime + 0.12;
    startTrack(arrangeIntro(), at, 0);
    begin();
    return at;
  }
  function playMusic() {
    if (!ctx) return;
    shown.length = 0;
    startTrack(arrange(SONGS[songIndex]), ctx.currentTime + 0.25, 2.2, SONGS[songIndex].name);
    songIndex = (songIndex + 1) % SONGS.length;
    begin();
  }
  function stopMusic() {
    playing = false;
    clearInterval(timer);
    shown.length = 0;
    if (!ctx) return;
    // 已经排进去的音符跟着这条旧总线一起淡掉，下次用新的
    const old = [musicBus, padBus];
    for (const b of old) b.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    setTimeout(() => old.forEach((b) => b.disconnect()), 1500);
    musicBus = gainNode(1, thin); padBus = gainNode(1, thin);
  }

  // ---------------------------------------------------------------- 音效
  function burst(t, { from = 800, to = 4000, dur = 1, gain = 0.2, q = 0.8, type = "bandpass" }) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuffer(Math.max(0.2, dur), () => Math.random() * 2 - 1);
    const f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(sfx);
    s.start(t); s.stop(t + dur);
  }
  const fx = {
    ribbon(t) { burst(t, { from: 2400, to: 6500, dur: 0.6, gain: 0.05 }); },
    open(t) {
      burst(t, { from: 300, to: 5200, dur: 1.5, gain: 0.13 });
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.35);
      g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      o.connect(g).connect(sfx); o.start(t); o.stop(t + 0.65);
    },
    star(t) {
      burst(t - 1.5, { from: 700, to: 8000, dur: 1.6, gain: 0.1 });
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.9);
      g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
      o.connect(g).connect(sfx); o.start(t); o.stop(t + 1.9);
      [70, 77, 82, 86, 89, 94, 98].forEach((m, i) => tine(m, t + i * 0.035, 0.5, sfx));
      burst(t, { from: 9000, to: 5000, dur: 2.2, gain: 0.05, type: "highpass" });
    },
    shake(t) {
      for (let i = 0; i < 4; i++) burst(t + i * 0.17, { from: 500 + i * 120, to: 1800, dur: 0.3, gain: 0.12 });
      for (let i = 0; i < 9; i++) tine(86 + [0, 3, 7, 12, 5][i % 5], t + Math.random() * 0.9, 0.12, sfx);
    },
    whistle(t) {
      for (const [d, len] of [[0, 0.28], [0.4, 0.75]]) for (const f of [622, 740, 932]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "triangle"; o.frequency.setValueAtTime(f * 0.96, t + d); o.frequency.linearRampToValueAtTime(f, t + d + 0.08);
        g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.045, t + d + 0.05);
        g.gain.setValueAtTime(0.045, t + d + len); g.gain.linearRampToValueAtTime(0, t + d + len + 0.14);
        o.connect(g).connect(sfx); o.start(t + d); o.stop(t + d + len + 0.2);
      }
    },
    bells(t, dur = 6) {
      // 雪橇铃：一串高频小铃，按小跑的节奏
      for (let x = 0; x < dur; x += 0.21) {
        const env = Math.sin((x / dur) * Math.PI);
        for (const f of [3520, 4410, 5230]) {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.frequency.value = f * (1 + Math.random() * 0.02);
          g.gain.setValueAtTime(0.014 * env * (Math.round(x / 0.21) % 2 ? 0.6 : 1), t + x);
          g.gain.exponentialRampToValueAtTime(0.0001, t + x + 0.13);
          o.connect(g).connect(sfx); o.start(t + x); o.stop(t + x + 0.14);
        }
      }
    },
    paper(t) { burst(t, { from: 3000, to: 1400, dur: 0.35, gain: 0.07 }); },
  };
  const play = (name, delay = 0, ...a) => { if (ctx && ctx.state === "running") fx[name](ctx.currentTime + delay, ...a); };

  /** 敲一颗彩球：h 是它在树上的高度（0..1）。音高会贴到正在响的和弦上，所以怎么乱敲都和谐。 */
  function chime(h) {
    if (!ctx || ctx.state !== "running") return;
    const want = 64 + h * 32;
    let best = 72, bd = 1e9;
    for (const c of chord) for (let o = 0; o < 7; o++) {
      const m = (c % 12) + 12 * (o + 4);
      if (Math.abs(m - want) < bd) { bd = Math.abs(m - want); best = m; }
    }
    tine(best, ctx.currentTime, 0.95, sfx);
    tine(best + 12, ctx.currentTime + 0.05, 0.3, sfx);
  }

  /** 取出到点的音符。 */
  function poll(fn) {
    if (!ctx) return;
    const now = ctx.currentTime;
    while (shown.length && shown[0].t <= now) {
      const e = shown.shift();
      if (e.k === "chord") chord = e.notes;
      else if (e.k === "song") onSong?.(e.name);
      else fn(e);
    }
  }

  /** out：0 在雪地里，1 在书桌前；gust：风力。 */
  function setSpace(out, gust) {
    if (!ctx) return;
    const t = ctx.currentTime, k = 0.25;
    tone.frequency.setTargetAtTime(11000 - out * 6500, t, k);
    thin.frequency.setTargetAtTime(40 + out * 330, t, k);
    dry.gain.setTargetAtTime(0.8 - out * 0.1, t, k);
    wet.gain.setTargetAtTime(0.55 - out * 0.33, t, k);
    wind.gain.setTargetAtTime((0.12 + gust * 0.5) * (1 - out), t, k);
    fire.gain.setTargetAtTime(out * 0.3, t, k);
  }

  return {
    unlock, playIntro, playMusic, stopMusic, play, chime, poll, setSpace,
    setMusic(on) { music = on; if (!ctx) return; if (on && !playing) playMusic(); else if (!on && playing) stopMusic(); },
    setVolume(v) { volume = v; if (ctx) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05); },
    set onSong(fn) { onSong = fn; },
    get now() { return ctx ? ctx.currentTime : 0; },
    get ready() { return !!ctx && ctx.state === "running"; },
    get playing() { return playing; },
  };
}
