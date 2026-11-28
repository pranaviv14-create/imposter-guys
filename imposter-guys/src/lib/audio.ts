import { settingsStore } from './store';

/** All sound is synthesised with WebAudio — no audio files to download, works offline. */
type Sfx = 'click' | 'pop' | 'join' | 'ready' | 'start' | 'tick' | 'reveal' | 'clue' | 'vote' | 'win' | 'lose' | 'error' | 'turn';

class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private musicTimer = 0;
  private nextBar = 0;
  private bar = 0;

  /** Must be called from a user gesture (browsers block audio before one). */
  unlock = () => {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain();
      this.musicBus.connect(this.master);
      settingsStore.subscribe(() => this.applySettings());
      this.applySettings();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  };

  private applySettings() {
    if (!this.ctx) return;
    const s = settingsStore.get();
    this.master.gain.value = s.volume;
    this.musicBus.gain.value = s.music ? 0.16 : 0;
    if (s.music && !this.musicTimer) {
      this.nextBar = this.ctx.currentTime + 0.1;
      this.musicTimer = window.setInterval(() => this.schedule(), 200);
    } else if (!s.music && this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = 0;
    }
  }

  private tone(freq: number, dur: number, o: { type?: OscillatorType; vol?: number; to?: number; at?: number; bus?: AudioNode } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = o.at ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type ?? 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol ?? 0.2, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(o.bus ?? this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, at?: number, bus?: AudioNode) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = at ?? ctx.currentTime;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(bus ?? this.master);
    src.start(t0);
  }

  play(name: Sfx) {
    if (!this.ctx || !settingsStore.get().sfx) return;
    const now = this.ctx.currentTime;
    const seq = (notes: number[], step: number, dur: number, type: OscillatorType = 'triangle', vol = 0.18) => notes.forEach((n, i) => this.tone(n, dur, { at: now + i * step, type, vol }));
    switch (name) {
      case 'click': this.tone(620, 0.07, { to: 900, vol: 0.14 }); break;
      case 'pop': this.tone(280, 0.16, { to: 640, type: 'sine', vol: 0.22 }); break;
      case 'tick': this.tone(1100, 0.035, { type: 'square', vol: 0.05 }); break;
      case 'clue': seq([784, 988], 0.07, 0.1); break;
      case 'join': seq([523, 659, 784], 0.08, 0.14); break;
      case 'ready': seq([659, 880], 0.09, 0.14, 'sine', 0.2); break;
      case 'turn': seq([880, 1175], 0.1, 0.16, 'sine', 0.2); break;
      case 'start': seq([523, 659, 784, 1047], 0.11, 0.22); break;
      case 'reveal': this.noise(0.5, 0.16, 1400); seq([392, 523, 659], 0.09, 0.3, 'sine', 0.16); break;
      case 'vote': this.tone(200, 0.16, { to: 110, type: 'square', vol: 0.12 }); break;
      case 'win': seq([523, 659, 784, 1047, 1319, 1568], 0.1, 0.32); break;
      case 'lose': seq([440, 392, 330, 262], 0.16, 0.3, 'sawtooth', 0.08); break;
      case 'error': this.tone(160, 0.2, { type: 'sawtooth', vol: 0.09 }); break;
    }
  }

  // A tiny generative loop: bouncy bass, pluck arpeggio and a shaker over I–vi–IV–V.
  private schedule() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const beat = 60 / 116;
    while (this.nextBar < ctx.currentTime + 0.5) {
      const chords = [[262, 330, 392], [220, 262, 330], [175, 220, 262], [196, 247, 294]];
      const ch = chords[this.bar % 4];
      const t0 = this.nextBar;
      for (let b = 0; b < 4; b++) {
        this.tone(ch[0] / 2, beat * 0.5, { at: t0 + b * beat, type: 'triangle', vol: 0.5, bus: this.musicBus });
        this.noise(0.05, 0.12, 6000, t0 + b * beat + beat / 2, this.musicBus);
        const arp = [ch[0], ch[1], ch[2], ch[1] * 2];
        for (let k = 0; k < 2; k++) {
          const n = arp[(b * 2 + k + (this.bar % 2)) % 4] * 2;
          this.tone(n, beat * 0.42, { at: t0 + b * beat + (k * beat) / 2, type: 'sine', vol: 0.28, bus: this.musicBus });
        }
      }
      if (this.bar % 8 === 7) this.tone(ch[2] * 4, beat * 1.5, { at: t0 + beat * 2, type: 'sine', vol: 0.18, bus: this.musicBus });
      this.nextBar += beat * 4;
      this.bar++;
    }
  }
}

export const sound = new Sound();
