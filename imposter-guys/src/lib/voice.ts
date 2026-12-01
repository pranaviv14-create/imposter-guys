import { createStore } from './store';

/**
 * Microphone + speech-to-text.
 *
 *  - The microphone track is shared with the room over WebRTC (voice chat), see rtc.ts.
 *  - Words are recognised with the browser's built-in speech recogniser (Chrome, Edge, Safari,
 *    Samsung Internet). On Chrome that is Google's server speech model, which is far more accurate
 *    for single words than anything small enough to download to a phone.
 *  - Where the recogniser is missing (Firefox) the game falls back to typing the word.
 */
export interface MicState {
  state: 'off' | 'starting' | 'on' | 'denied' | 'unsupported' | 'error';
  muted: boolean;
}
export const micStore = createStore<MicState>({ state: 'off', muted: false });

/**
 * Turn-taking for voice. While someone says their word, everybody else's microphone is closed
 * (so the speaker's phone can't pick up other voices and type the wrong word), and the speaker's
 * own phone goes quiet (so other players coming out of its speaker can't be heard either).
 * In the lobby, the discussion and the vote everyone can talk freely.
 */
export const voiceGate = createStore<{ send: boolean; hear: boolean; speaker: string | null }>({ send: true, hear: true, speaker: null });

type Rec = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
const RecCtor = (): (new () => Rec) | undefined => {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const speechSupported = () => !!RecCtor();

const FILLER = new Set(['um', 'umm', 'uh', 'uhh', 'er', 'hmm', 'like', 'the', 'a', 'an', 'my', 'word', 'is', 'its', "it's", 'okay', 'ok', 'so']);
/** Boil whatever was heard down to the one word the player meant. */
export function oneWord(heard: string): string {
  const words = heard.toLowerCase().replace(/[^\p{L}\p{N}'\- ]/gu, ' ').split(/\s+/).filter(Boolean);
  const real = words.filter((w) => !FILLER.has(w));
  return (real[0] ?? words[0] ?? '').slice(0, 24);
}

class Mic {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private buf: Uint8Array<ArrayBuffer> | null = null;

  /** bumped by stop(): a permission prompt that resolves after stop() must not turn the mic back on */
  private gen = 0;
  /** every speech recognition currently running, so leaving a room can stop them all */
  private listening = new Set<() => void>();

  get on() { return micStore.get().state === 'on'; }
  /** the live track for voice chat (null while off) */
  track(): MediaStreamTrack | null { return this.stream?.getAudioTracks()[0] ?? null; }

  async start(): Promise<boolean> {
    if (this.on) return true;
    if (!navigator.mediaDevices?.getUserMedia) { micStore.set({ state: 'unsupported', muted: false }); return false; }
    micStore.set({ state: 'starting', muted: false });
    const gen = this.gen;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      if (gen !== this.gen) { stream.getTracks().forEach((t) => t.stop()); return false; } // the player left while the prompt was open
      this.stream = stream;
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      void this.ctx.resume().catch(() => {});
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.buf = new Uint8Array(this.analyser.fftSize);
      this.ctx.createMediaStreamSource(this.stream).connect(this.analyser);
      micStore.set({ state: 'on', muted: false });
      this.applyGate();
      return true;
    } catch (e) {
      if (gen !== this.gen) return false;
      const name = (e as { name?: string }).name;
      micStore.set({ state: name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error', muted: false });
      return false;
    }
  }

  stop() {
    this.gen++;
    this.stopListening();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = this.analyser = this.buf = null;
    micStore.set({ state: 'off', muted: false });
  }

  /** Stops every speech recognition that is running. */
  stopListening() {
    for (const stop of [...this.listening]) stop();
    this.listening.clear();
  }

  setMuted(muted: boolean) {
    micStore.set({ ...micStore.get(), muted });
    this.applyGate();
  }

  /** the sent voice is live only when the player hasn't muted AND it isn't someone else's turn */
  applyGate() {
    const t = this.track();
    if (t) t.enabled = !micStore.get().muted && voiceGate.get().send;
  }

  /** loudness right now, 0..1 */
  level(): number {
    if (!this.analyser || !this.buf) return 0;
    this.analyser.getByteTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) { const v = (this.buf[i] - 128) / 128; sum += v * v; }
    return Math.min(1, Math.sqrt(sum / this.buf.length) * 4);
  }

  /**
   * Listen until one phrase has been heard. Keeps listening through silences.
   * Returns a function that stops listening.
   */
  listen(cb: { onInterim?: (text: string) => void; onFinal: (text: string) => void; onError?: (code: string) => void }): () => void {
    const Ctor = RecCtor();
    if (!Ctor) { cb.onError?.('unsupported'); return () => {}; }
    let wanted = true;
    let rec: Rec | null = null;
    let fails = 0;
    const begin = () => {
      if (!wanted) return;
      const r = new Ctor();
      rec = r;
      r.lang = navigator.language || 'en-US';
      r.continuous = false;
      r.interimResults = true;
      r.maxAlternatives = 1;
      r.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          const text = res[0]?.transcript?.trim() ?? '';
          if (res.isFinal && text) { wanted = false; cb.onFinal(text); return; }
          interim += text;
        }
        if (interim) cb.onInterim?.(interim);
      };
      r.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return; // just silence; onend restarts
        fails++;
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || fails > 3) { wanted = false; cb.onError?.(e.error); }
      };
      r.onend = () => { if (wanted) setTimeout(begin, 250); };
      try { r.start(); } catch { wanted = false; cb.onError?.('start'); }
    };
    begin();
    const stop = () => { wanted = false; this.listening.delete(stop); try { rec?.abort(); } catch { /* already stopped */ } };
    this.listening.add(stop);
    return stop;
  }
}

export const mic = new Mic();
voiceGate.subscribe(() => mic.applyGate());
