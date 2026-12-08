import type { ClientMsg, PublicState, RTCIceServerLike, ServerMsg } from '../../shared/types';
import { createStore, profileStore, randomSecret, toast } from './store';

/**
 * Where the game server lives. Empty = the same address that served this page.
 * Set it in public/config.js (no rebuild needed) or with VITE_SERVER_URL at build time
 * when the client is on static hosting such as Netlify and the server is somewhere else.
 */
export const SERVER_URL: string = String((window as unknown as { IG_SERVER?: string }).IG_SERVER || import.meta.env.VITE_SERVER_URL || '').replace(/\/+$/, '');
export const apiUrl = (path: string) => `${SERVER_URL}${path}`;
const wsUrl = () => (SERVER_URL ? SERVER_URL.replace(/^http/, 'ws') : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`) + '/ws';

/**
 * Free hosting (Render) puts the server to sleep when nobody plays; the first request wakes it,
 * which can take up to a minute. We start waking it the moment the app opens, so by the time
 * players have typed their name it is usually ready.
 */
export const serverStore = createStore<{ state: 'unknown' | 'waking' | 'ready'; since: number }>({ state: 'unknown', since: Date.now() });
let warming: Promise<boolean> | null = null;

/**
 * True only for the game server's own health answer: JSON { ok: true, service: 'imposter-guys' }.
 * A 200 HTML page (e.g. the static site answering on the wrong address, or a host's
 * "waking up" page) does NOT count as a ready game server.
 */
export async function isGameServer(r: Response): Promise<boolean> {
  if (!r.ok || !/application\/json/i.test(r.headers.get('content-type') ?? '')) return false;
  try {
    const body = (await r.json()) as { ok?: unknown; service?: unknown };
    return body.ok === true && body.service === 'imposter-guys';
  } catch { return false; }
}
export function wakeServer(): Promise<boolean> {
  if (serverStore.get().state === 'ready') return Promise.resolve(true);
  warming ??= (async () => {
    const t0 = Date.now();
    const slow = setTimeout(() => { if (serverStore.get().state !== 'ready') serverStore.set({ state: 'waking', since: t0 }); }, 1500);
    try {
      while (Date.now() - t0 < 120_000) {
        try {
          const ctl = new AbortController();
          const kill = setTimeout(() => ctl.abort(), 20_000);
          const r = await fetch(apiUrl('/api/health'), { cache: 'no-store', signal: ctl.signal });
          clearTimeout(kill);
          if (await isGameServer(r)) { serverStore.set({ state: 'ready', since: t0 }); return true; }
        } catch { /* still asleep, or offline */ }
        await new Promise((res) => setTimeout(res, 2000));
      }
      return false;
    } finally { clearTimeout(slow); warming = null; }
  })();
  return warming;
}

export interface NetState {
  status: 'idle' | 'connecting' | 'queued' | 'online' | 'reconnecting' | 'error';
  /** Play Now: players waiting and the room size, while status is 'queued' */
  queue?: { waiting: number; size: number };
  error?: string;
  state: PublicState | null;
  myId: string | null;
  /** serverNow - Date.now(), so countdowns agree on every device */
  skew: number;
}
export const netStore = createStore<NetState>({ status: 'idle', state: null, myId: null, skew: 0 });

type Listener = (m: ServerMsg) => void;

/** Session identity is per browser tab (sessionStorage) so a refresh resumes the same seat. */
function session(): { token: string; code?: string; pub?: boolean } {
  try {
    const raw = sessionStorage.getItem('ig.session');
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  const s = { token: randomSecret() + randomSecret() };
  saveSession(s);
  return s;
}
function saveSession(s: { token: string; code?: string; pub?: boolean }) { try { sessionStorage.setItem('ig.session', JSON.stringify(s)); } catch { /* ignore */ } }
export function savedRoomCode(): string | undefined { return session().code; }
/** this tab's room came from Play Now (strangers): camera and mic stay off on entry */
export function isPublicSession(): boolean { return session().pub === true; }

class Net {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private retry = 0;
  private retryTimer = 0;
  private wanted: { action: 'create' | 'join' | 'queue'; code?: string; listed?: boolean; autoJoin?: boolean } | null = null;
  private viaQueue = false;
  ice: RTCIceServerLike[] = [];

  on(f: Listener) { this.listeners.add(f); return () => this.listeners.delete(f); }

  connect(action: 'create' | 'join' | 'queue', code?: string, options: { listed?: boolean; autoJoin?: boolean } = {}) {
    this.close(false);
    // a resumed seat (join to the saved code) keeps its Play Now mark through session().pub
    this.viaQueue = action === 'queue' || !!options.listed;
    this.wanted = { action, code: code?.toUpperCase(), ...options };
    netStore.set({ status: 'connecting', state: null, myId: null, skew: 0 });
    this.open();
  }

  private open() {
    if (!this.wanted) return;
    if (serverStore.get().state !== 'ready' && this.retry === 0) {
      // don't burn our retries on a sleeping server: wait for it to wake, then connect
      const wanted = this.wanted;
      void wakeServer().then((ok) => {
        if (this.wanted !== wanted) return;
        if (!ok) { this.wanted = null; netStore.set({ ...netStore.get(), status: 'error', error: "Can't reach the game server. Check your connection and try again." }); return; }
        this.retry = 1;
        this.open();
      });
      return;
    }
    let ws: WebSocket;
    try { ws = new WebSocket(wsUrl()); } catch { return this.scheduleRetry(); }
    this.ws = ws;
    ws.onopen = () => {
      const p = profileStore.get();
      const w = this.wanted!;
      this.send({ t: 'hello', action: w.action, code: w.code, listed: w.listed, autoJoin: w.autoJoin, token: session().token, profile: p.secret, name: p.name, look: p.look });
    };
    ws.onmessage = (ev) => {
      let m: ServerMsg;
      try { m = JSON.parse(ev.data); } catch { return; }
      this.handle(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!this.wanted) return;
      const st = netStore.get();
      if (st.status === 'error') return;
      this.scheduleRetry();
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  private scheduleRetry() {
    const st = netStore.get();
    // never got in at all -> report; otherwise keep trying to get our seat back
    if (!st.myId && this.retry >= (SERVER_URL ? 7 : 3)) { // a free remote server may need ~40 s to wake up
      this.wanted = null;
      netStore.set({ ...st, status: 'error', error: "Can't reach the game server. Check your connection and try again." });
      return;
    }
    netStore.set({ ...st, status: st.myId ? 'reconnecting' : 'connecting' });
    const delay = Math.min(5000, 400 * 2 ** this.retry++);
    clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.open(), delay);
  }

  private handle(m: ServerMsg) {
    const st = netStore.get();
    switch (m.t) {
      case 'welcome':
        this.retry = 0;
        serverStore.set({ state: 'ready', since: Date.now() });
        this.ice = m.ice;
        this.wanted = { action: 'join', code: m.code }; // from now on we only ever re-join this room
        saveSession({ token: session().token, code: m.code, pub: this.viaQueue || (session().code === m.code && session().pub === true) });
        netStore.set({ ...st, status: 'online', myId: m.id, error: undefined, queue: undefined });
        break;
      case 'state':
        netStore.set({ ...netStore.get(), state: m.s, skew: m.s.serverNow - Date.now() });
        break;
      case 'error':
        if (!st.myId || st.status !== 'online') {
          // failed to enter (or re-enter) the room
          this.wanted = null;
          this.ws?.close();
          saveSession({ token: session().token });
          netStore.set({ status: 'error', error: m.msg, state: null, myId: null, skew: 0 });
        } else toast(m.msg, 'error');
        break;
      case 'queued':
        netStore.set({ ...st, status: 'queued', queue: { waiting: m.waiting, size: m.size }, error: undefined });
        break;
      case 'notice':
        toast(m.msg, 'good');
        break;
      case 'bye':
        this.close(true);
        if (m.reason !== 'left') toast(m.reason, 'error');
        break;
    }
    this.listeners.forEach((f) => f(m));
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  leave() {
    this.send({ t: 'leave' });
    this.close(true);
  }

  private close(forget: boolean) {
    clearTimeout(this.retryTimer);
    this.wanted = null;
    this.retry = 0;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    if (forget) {
      saveSession({ token: randomSecret() + randomSecret() });
      netStore.set({ status: 'idle', state: null, myId: null, skew: 0 });
    }
  }
}

export const net = new Net();
