/** Pure Web Audio API procedural ambient soundscape (wind, harbor swell, distant gulls). Zero external audio files. */
export type Ambience = {
  start: () => void;
  stop: () => void;
  setMuted: (muted: boolean) => void;
  setDucked: (ducked: boolean) => void;
  update: (altitudeM: number, isNight: boolean) => void;
};

function makeNoiseBuffer(ctx: AudioContext, seconds: number, brown: boolean) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  if (brown) {
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
  } else {
    // Pink-ish filtered noise
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.65;
    }
  }
  return buf;
}

export function createAmbience(): Ambience {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let duckGain: GainNode | null = null;
  let windFilter: BiquadFilterNode | null = null;
  let windGain: GainNode | null = null;
  let harborGain: GainNode | null = null;
  let gullTimer: ReturnType<typeof setTimeout> | null = null;
  let muted = false;
  let nightNow = false;
  let running = false;

  const scheduleGull = () => {
    if (!running || !ctx || !duckGain) return;
    const delay = 9000 + Math.random() * 9000;
    gullTimer = setTimeout(() => {
      if (!running || !ctx || !duckGain) return;
      if (!muted && !nightNow && ctx.state === "running") {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const filt = ctx.createBiquadFilter();
        osc.type = "triangle";
        const base = 1650 + Math.random() * 420;
        osc.frequency.setValueAtTime(base, now);
        osc.frequency.exponentialRampToValueAtTime(base * 0.68, now + 0.34);
        osc.frequency.exponentialRampToValueAtTime(base * 0.86, now + 0.62);
        filt.type = "bandpass";
        filt.frequency.setValueAtTime(base * 0.9, now);
        filt.Q.value = 3.2;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.018, now + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);
        osc.connect(filt).connect(g).connect(duckGain);
        osc.start(now);
        osc.stop(now + 0.72);
      }
      scheduleGull();
    }, delay);
  };

  return {
    start() {
      if (running) return;
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();
        running = true;

        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.22;
        duckGain = ctx.createGain();
        duckGain.gain.value = 1;
        duckGain.connect(master).connect(ctx.destination);

        // Layer 1: High-altitude soft wind rush
        const windSrc = ctx.createBufferSource();
        windSrc.buffer = makeNoiseBuffer(ctx, 4, false);
        windSrc.loop = true;
        windFilter = ctx.createBiquadFilter();
        windFilter.type = "bandpass";
        windFilter.frequency.value = 460;
        windFilter.Q.value = 0.85;
        windGain = ctx.createGain();
        windGain.gain.value = 0.32;
        windSrc.connect(windFilter).connect(windGain).connect(duckGain);
        windSrc.start();

        // Layer 2: Warm low harbor water / street murmur with slow 0.14 Hz swell
        const harborSrc = ctx.createBufferSource();
        harborSrc.buffer = makeNoiseBuffer(ctx, 5, true);
        harborSrc.loop = true;
        const harborFilter = ctx.createBiquadFilter();
        harborFilter.type = "lowpass";
        harborFilter.frequency.value = 210;
        harborGain = ctx.createGain();
        harborGain.gain.value = 0.28;
        const lfo = ctx.createOscillator();
        const lfoDepth = ctx.createGain();
        lfo.frequency.value = 0.14;
        lfoDepth.gain.value = 55;
        lfo.connect(lfoDepth).connect(harborFilter.frequency);
        harborSrc.connect(harborFilter).connect(harborGain).connect(duckGain);
        harborSrc.start();
        lfo.start();

        if (ctx.state === "suspended") void ctx.resume().catch(() => {});
        scheduleGull();
      } catch {
        running = false;
      }
    },
    stop() {
      running = false;
      if (gullTimer) clearTimeout(gullTimer);
      gullTimer = null;
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
      master = duckGain = windFilter = windGain = harborGain = null;
    },
    setMuted(m: boolean) {
      muted = m;
      if (master && ctx) {
        master.gain.setTargetAtTime(m ? 0 : 0.22, ctx.currentTime, 0.22);
      }
    },
    setDucked(ducked: boolean) {
      if (duckGain && ctx) {
        duckGain.gain.setTargetAtTime(ducked ? 0.25 : 1.0, ctx.currentTime, ducked ? 0.35 : 0.6);
      }
    },
    update(altitudeM: number, isNight: boolean) {
      nightNow = isNight;
      if (!ctx || !windFilter || !windGain || !harborGain) return;
      const altT = Math.max(0, Math.min(1, (altitudeM - 80) / 520));
      const now = ctx.currentTime;
      windFilter.frequency.setTargetAtTime(280 + altT * 620, now, 0.4);
      windGain.gain.setTargetAtTime(0.18 + altT * 0.46, now, 0.4);
      harborGain.gain.setTargetAtTime(0.36 - altT * 0.22, now, 0.4);
    },
  };
}
