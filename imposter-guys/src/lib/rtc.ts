import type { PublicState } from '../../shared/types';
import { faceCam, faceStore } from './face';
import { net, netStore } from './net';
import { isSilenced, moderationStore } from './moderation';
import { createStore } from './store';
import { mic, micStore, voiceGate } from './voice';

/**
 * Peer-to-peer mesh that carries each player's processed face frames and their voice.
 * The game server only relays the tiny signalling messages between members of one room;
 * video itself flows browser-to-browser over WebRTC (DTLS-SRTP encrypted) and is never
 * stored or routed through the game database.
 */
export const remoteFaces = createStore<Record<string, MediaStream>>({});

// `inst` identifies one page load of the sender; `sid` identifies one connection attempt.
// Both exist so that late messages belonging to a connection that has since been rebuilt are ignored.
type Sig = { k: 'hi'; inst: string } | { k: 'offer'; sdp: string; sid: string; inst: string } | { k: 'answer'; sdp: string; sid: string; inst: string } | { k: 'ice'; c: RTCIceCandidateInit; sid: string };
interface Peer { pc: RTCPeerConnection; pending: RTCIceCandidateInit[]; born: number; hasRemote: boolean; sid: string; remoteInst: string | null; watchdog: number }
const INSTANCE = Math.random().toString(36).slice(2);
const newSid = () => Math.random().toString(36).slice(2);

class FaceMesh {
  private peers = new Map<string, Peer>();
  private active = false;
  private greeted = false;

  constructor() {
    net.on((m) => {
      if (m.t === 'signal') void this.onSignal(m.from, m.data as Sig);
      if (m.t === 'welcome') this.greeted = false;
    });
    netStore.subscribe(() => this.sync());
    faceStore.subscribe(() => this.onCamChange());
    micStore.subscribe(() => this.onMicChange());
    const applyMutes = () => { for (const [id, a] of this.audio) a.muted = !voiceGate.get().hear || isSilenced(id); };
    voiceGate.subscribe(applyMutes);
    moderationStore.subscribe(applyMutes);
    // browsers may refuse to start sound before the first tap: retry on any tap
    window.addEventListener('pointerdown', () => { for (const a of this.audio.values()) if (a.paused) void a.play().catch(() => {}); });
  }

  /** one hidden <audio> per remote player */
  private audio = new Map<string, HTMLAudioElement>();
  private lastMic = false;
  private onMicChange() {
    const on = mic.on;
    if (on === this.lastMic) return;
    this.lastMic = on;
    net.send({ t: 'mic', on });
    for (const p of this.peers.values()) this.applyTrack(p);
  }
  private playAudio(id: string, track: MediaStreamTrack) {
    let el = this.audio.get(id);
    if (!el) {
      el = document.createElement('audio');
      el.autoplay = true;
      el.setAttribute('playsinline', '');
      el.style.display = 'none';
      document.body.appendChild(el);
      this.audio.set(id, el);
    }
    el.srcObject = new MediaStream([track]);
    el.muted = !voiceGate.get().hear || isSilenced(id);
    void el.play().catch(() => {});
  }

  private lastCam = false;
  private onCamChange() {
    const on = faceCam.on;
    if (on === this.lastCam) return;
    this.lastCam = on;
    net.send({ t: 'cam', on });
    for (const p of this.peers.values()) this.applyTrack(p);
  }

  private sync() {
    const { state, myId, status } = netStore.get();
    if (!state || !myId) {
      if (this.active && status === 'idle') this.closeAll();
      return;
    }
    this.active = true;
    const others = state.players.filter((p) => p.id !== myId && p.connected).map((p) => p.id);
    if (!this.greeted && status === 'online') {
      // tell everyone we are (back) here so stale connections to a previous page load get rebuilt
      this.greeted = true;
      for (const id of others) net.send({ t: 'signal', to: id, data: { k: 'hi', inst: INSTANCE } satisfies Sig });
      if (faceCam.on) net.send({ t: 'cam', on: true });
      if (mic.on) net.send({ t: 'mic', on: true });
    }
    for (const id of others) if (!this.peers.has(id) && myId < id) void this.call(id);
    const present = new Set(state.players.map((p) => p.id));
    for (const id of [...this.peers.keys()]) if (!present.has(id)) this.drop(id);
    void (state as PublicState);
  }

  private create(id: string, sid: string, remoteInst: string | null): Peer {
    this.drop(id);
    const pc = new RTCPeerConnection({ iceServers: net.ice as RTCIceServer[] });
    const peer: Peer = { pc, pending: [], born: Date.now(), hasRemote: false, sid, remoteInst, watchdog: 0 };
    this.peers.set(id, peer);
    pc.onicecandidate = (e) => { if (e.candidate) net.send({ t: 'signal', to: id, data: { k: 'ice', c: e.candidate.toJSON(), sid } satisfies Sig }); };
    pc.ontrack = (e) => {
      if (e.track.kind === 'audio') return this.playAudio(id, e.track);
      const stream = new MediaStream([e.track]);
      remoteFaces.set({ ...remoteFaces.get(), [id]: stream });
    };
    const rebuild = () => {
      if (this.peers.get(id) !== peer) return;
      const known = peer.remoteInst;
      this.drop(id);
      const me = netStore.get().myId;
      if (!me || !netStore.get().state?.players.some((p) => p.id === id && p.connected)) return;
      if (me < id) void this.call(id, known);
      else net.send({ t: 'signal', to: id, data: { k: 'hi', inst: `${INSTANCE}:${newSid()}` } satisfies Sig }); // ask the caller side to redial
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') rebuild();
      if (pc.connectionState === 'connected') clearTimeout(peer.watchdog);
    };
    // if the handshake has not completed after a while (lost message, NAT trouble), start over
    peer.watchdog = window.setTimeout(() => { if (pc.connectionState !== 'connected') rebuild(); }, 20000);
    return peer;
  }

  private applyTrack(p: Peer) {
    const tx = p.pc.getTransceivers().find(t => t.receiver.track.kind === 'video');
    if (!tx) return;
    const track = faceCam.on ? faceCam.getStream().getVideoTracks()[0] ?? null : null;
    if (tx.sender.track !== track) void tx.sender.replaceTrack(track).catch(() => {});
    const ax = p.pc.getTransceivers().find(t => t.receiver.track.kind === 'audio');
    const voice = mic.on ? mic.track() : null;
    if (ax && ax.sender.track !== voice) void ax.sender.replaceTrack(voice).catch(() => {});
  }

  private async call(id: string, remoteInst: string | null = null) {
    const sid = newSid();
    const p = this.create(id, sid, remoteInst);
    // one bidirectional video lane and one voice lane, negotiated once; camera and mic then go on/off with replaceTrack (no renegotiation)
    p.pc.addTransceiver('video', { direction: 'sendrecv' });
    p.pc.addTransceiver('audio', { direction: 'sendrecv' });
    this.applyTrack(p);
    try {
      await p.pc.setLocalDescription(await p.pc.createOffer());
      if (this.peers.get(id) !== p) return;
      net.send({ t: 'signal', to: id, data: { k: 'offer', sdp: p.pc.localDescription!.sdp, sid, inst: INSTANCE } satisfies Sig });
    } catch (e) { console.warn('offer failed', e); }
  }

  private async onSignal(from: string, s: Sig) {
    const me = netStore.get().myId;
    if (!me || !s || typeof s !== 'object') return;
    try {
      if (s.k === 'hi') {
        const old = this.peers.get(from);
        // same page load on their side and a healthy/young connection on ours: nothing to rebuild
        if (old && old.remoteInst === s.inst && old.pc.connectionState !== 'failed') return;
        if (old && !old.remoteInst && Date.now() - old.born < 4000) { old.remoteInst = s.inst; return; }
        if (me < from) await this.call(from, s.inst); else this.drop(from);
      } else if (s.k === 'offer') {
        const p = this.create(from, s.sid, s.inst);
        await p.pc.setRemoteDescription({ type: 'offer', sdp: s.sdp });
        p.hasRemote = true;
        const tx = p.pc.getTransceivers().find(t => t.receiver.track.kind === 'video');
        if (tx) tx.direction = 'sendrecv';
        const ax = p.pc.getTransceivers().find(t => t.receiver.track.kind === 'audio');
        if (ax) ax.direction = 'sendrecv';
        this.applyTrack(p);
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        if (this.peers.get(from) !== p) return;
        net.send({ t: 'signal', to: from, data: { k: 'answer', sdp: p.pc.localDescription!.sdp, sid: s.sid, inst: INSTANCE } satisfies Sig });
        for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
      } else if (s.k === 'answer') {
        const p = this.peers.get(from);
        if (!p || p.sid !== s.sid || p.pc.signalingState !== 'have-local-offer') return; // stale: belongs to a replaced connection
        p.remoteInst = s.inst;
        await p.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp });
        p.hasRemote = true;
        for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
      } else if (s.k === 'ice') {
        const p = this.peers.get(from);
        if (!p || p.sid !== s.sid) return;
        if (p.hasRemote) await p.pc.addIceCandidate(s.c).catch(() => {}); else p.pending.push(s.c);
      }
    } catch (e) { console.warn('signal handling failed', e); }
  }

  private drop(id: string) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    clearTimeout(p.watchdog);
    p.pc.onicecandidate = p.pc.ontrack = p.pc.onconnectionstatechange = null;
    p.pc.close();
    const el = this.audio.get(id);
    if (el) { el.srcObject = null; el.remove(); this.audio.delete(id); }
    if (remoteFaces.get()[id]) {
      const next = { ...remoteFaces.get() };
      delete next[id];
      remoteFaces.set(next);
    }
  }

  /** Closes every peer connection (leaving a room). */
  hangUp() { this.closeAll(); }

  private closeAll() {
    this.active = false;
    for (const id of [...this.peers.keys()]) this.drop(id);
  }
}

export const faceMesh = new FaceMesh();

/** Connection summary for diagnostics (also used by the end-to-end tests). */
export function rtcDebug() {
  const peers = (faceMesh as unknown as { peers: Map<string, Peer> }).peers;
  return [...peers.entries()].map(([id, p]) => ({
    id, ice: p.pc.iceConnectionState, sig: p.pc.signalingState, conn: p.pc.connectionState,
    sending: !!p.pc.getTransceivers()[0]?.sender.track, voice: !!p.pc.getTransceivers()[1]?.sender.track, voiceLive: !!p.pc.getTransceivers()[1]?.sender.track?.enabled, dir: p.pc.getTransceivers()[0]?.currentDirection,
  }));
}
(window as unknown as { __rtc?: unknown }).__rtc = rtcDebug;
