// A scripted player that speaks the real game protocol over WebSocket (text only: no camera,
// no mic). Used by the smoke test and the staging capacity test.
import { randomBytes } from 'node:crypto';
import { WebSocket } from 'ws';

const LOOK = { color: 'sky', pattern: 'plain', hat: 'none', acc: 'none', face: 'classic' };
const WORDS = ['round', 'bright', 'quick', 'soft', 'loud', 'tiny', 'warm', 'shiny', 'fast', 'heavy'];

export class Bot {
  constructor(base, name, { token, onState } = {}) {
    this.base = base.replace(/\/+$/, '');
    this.name = name;
    this.token = token ?? randomBytes(32).toString('hex');
    this.profile = randomBytes(16).toString('hex');
    this.id = null;
    this.code = null;
    this.state = null;
    this.waiters = [];
    this.onState = onState;
    this.closed = null;
    this.bytesIn = 0;
    /** when we last sent a chat probe, to measure state-update latency */
    this.probe = null;
    this.latencies = [];
  }

  connect() {
    const origin = this.base;
    this.ws = new WebSocket(`${this.base.replace(/^http/, 'ws')}/ws`, { headers: { origin } });
    this.ws.on('message', (d) => {
      this.bytesIn += d.length;
      const m = JSON.parse(String(d));
      if (m.t === 'welcome') { this.id = m.id; this.code = m.code; }
      if (m.t === 'state') {
        this.state = m.s;
        if (this.probe && m.s.chat.some((c) => c.text === this.probe.text)) { this.latencies.push(Date.now() - this.probe.at); this.probe = null; }
        this.onState?.(this, m.s);
      }
      this.last = m;
      for (const w of this.waiters.splice(0)) w(m);
    });
    this.ws.on('close', (code) => { this.closed = code; for (const w of this.waiters.splice(0)) w({ t: '__closed', code }); });
    this.ws.on('error', () => {});
    return new Promise((ok, fail) => {
      this.ws.once('open', ok);
      this.ws.once('unexpected-response', (_req, res) => fail(new Error(`HTTP ${res.statusCode}`)));
      this.ws.once('error', fail);
    });
  }

  send(m) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }

  /** Resolves with the first message (from now on) that matches, or rejects after `ms`. */
  next(pred, ms = 15_000) {
    if (this.state && pred({ t: 'state', s: this.state })) return Promise.resolve({ t: 'state', s: this.state });
    return new Promise((ok, fail) => {
      const t = setTimeout(() => fail(new Error(`${this.name}: timed out`)), ms);
      const w = (m) => { if (m.t === '__closed') { clearTimeout(t); fail(new Error(`${this.name}: socket closed (${m.code})`)); } else if (pred(m)) { clearTimeout(t); ok(m); } else this.waiters.push(w); };
      this.waiters.push(w);
    });
  }

  async hello(action, code, settings) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) await this.connect();
    this.send({ t: 'hello', action, code, token: this.token, profile: this.profile, name: this.name, look: LOOK, settings });
    const m = await this.next((x) => x.t === 'welcome' || x.t === 'error');
    if (m.t === 'error') throw new Error(`${this.name}: ${m.code} ${m.msg}`);
    await this.next((x) => x.t === 'state');
    return m;
  }

  /** Reacts to the game like a fast, well-behaved player: peeks, gives one word, votes. */
  autoplay() {
    this.onState = (bot, s) => {
      const me = s.you;
      if (s.phase === 'lobby' && bot.id !== s.hostId && !s.players.find((p) => p.id === bot.id)?.ready) bot.send({ t: 'ready', v: true });
      if (s.phase === 'reveal' && me.role !== 'spectator' && !me.acked) bot.send({ t: 'ack' });
      if (s.phase === 'clues' && s.turnOrder[s.turnIndex] === bot.id && bot.saidAt !== `${s.game}:${s.clueRound}`) {
        bot.saidAt = `${s.game}:${s.clueRound}`;
        bot.send({ t: 'clue', text: WORDS[Math.floor(Math.random() * WORDS.length)] });
      }
      if (s.phase === 'discussion' && bot.id === s.hostId) bot.send({ t: 'skip' });
      if (s.phase === 'voting' && me.role !== 'spectator' && !me.vote) {
        const others = s.players.filter((p) => p.active && p.id !== bot.id);
        if (others.length) bot.send({ t: 'vote', target: others[Math.floor(Math.random() * others.length)].id });
      }
    };
  }

  close() { try { this.ws?.terminate(); } catch { /* gone */ } }
}

/** Refuses anything that is not localhost unless it was explicitly named as a staging target. */
export function checkTarget(url, { allowRemote, productionHosts = [] }) {
  const u = new URL(url);
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname);
  if (productionHosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) {
    throw new Error(`Refusing to run against ${u.hostname}: it is listed as a production host.`);
  }
  if (!local && !allowRemote) throw new Error(`Refusing to run against ${u.hostname}: only localhost is allowed unless a staging target is set explicitly.`);
  return u;
}
