import React, { useEffect, useMemo, useRef, useState } from 'react';
import { colorOf } from '../../shared/cosmetics';
import { MAX_ONLINE_PLAYERS, MIN_PLAYERS, REVEAL_SECS, type PublicPlayer, type PublicState } from '../../shared/types';
import { PhasePill, RoleCard } from '../components/game';
import { Btn, CamButton, ConnectWait, ColorDot, Icon, SoundButton, Timer, click, useCountdown } from '../components/ui';
import { sound } from '../lib/audio';
import { faceCam, faceStore } from '../lib/face';
import { isPublicSession, net, netStore, savedRoomCode } from '../lib/net';
import { navigate } from '../lib/router';
import { remoteFaces } from '../lib/rtc';
import { leaveRoom } from '../lib/roomExit';
import { forRoom, isBlocked, moderationStore, toggleBlock, toggleMute } from '../lib/moderation';
import { REPORT_REASONS } from '../../shared/validate';
import { getStage, useScene } from '../lib/stage';
import { recordGame, settingsStore, toast, useStore } from '../lib/store';
import { mic, micStore, oneWord, speechSupported, voiceGate } from '../lib/voice';
import type { Anim } from '../three/Character';
import type { ActorSpec, SceneSpec } from '../three/Stage';

const EMOTES: [string, string, Anim][] = [['wave', 'Wave', 'wave'], ['dance', 'Dance', 'dance'], ['hmm', 'Hmm…', 'sus'], ['gasp', 'Gasp!', 'shock'], ['cheer', 'Cheer', 'celebrate']];

export function Room({ code }: { code: string }) {
  const ns = useStore(netStore);
  const face = useStore(faceStore);
  const faces = useStore(remoteFaces);
  const moderation = useStore(moderationStore);
  useEffect(() => forRoom(code), [code]);
  const s = ns.state;
  const camOn = face.state === 'on';
  const [chatOpen, setChatOpen] = useState(false);
  const [pointing, setPointing] = useState(false);
  /** the player whose words are open (tap a Guy) */
  const [sel, setSel] = useState<string | null>(null);
  const [micCheck, setMicCheck] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  // voice turn-taking: while someone says their word only their microphone is open
  const speaker = s?.phase === 'clues' ? s.turnOrder[s.turnIndex] ?? null : null;
  const myId = s?.you.id;
  useEffect(() => {
    voiceGate.set({ send: !speaker || speaker === myId, hear: !speaker || speaker !== myId, speaker });
  }, [speaker, myId]);
  useEffect(() => () => voiceGate.set({ send: true, hear: true, speaker: null }), []);

  // navigating away from the room (back button, a menu link...) is leaving it: end the seat and all media.
  // Customise is the one exception — it returns to this room (/characters?back=CODE).
  useEffect(() => () => {
    setTimeout(() => {
      const p = location.pathname;
      const customising = p === '/characters' && new URLSearchParams(location.search).get('back') === code;
      if (!p.startsWith('/room/') && !customising && netStore.get().state?.code === code) leaveRoom();
    }, 0);
  }, [code]);

  // entering by URL / refresh: resume our seat, or go through the join form
  useEffect(() => {
    const st = netStore.get();
    if (st.status === 'idle') {
      if (savedRoomCode() === code) net.connect('join', code);
      else navigate(`/play/online?join=${code}`, true);
    } else if (st.state && st.state.code !== code) navigate(`/room/${st.state.code}`, true);
    // Play Now rooms are with strangers: the camera never switches on by itself there
    if (settingsStore.get().camAuto && !faceCam.on && !isPublicSession() && !netStore.get().state?.public) void faceCam.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // emotes from anyone in the room
  useEffect(() => {
    const off = net.on((m) => {
      if (m.t !== 'emote') return;
      const e = EMOTES.find((x) => x[0] === m.kind);
      if (e) { getStage()?.react(m.from, e[2], 2); sound.play('pop'); }
    });
    return () => { off(); };
  }, []);

  // phase change feedback
  const prev = useRef<{ phase?: string; round?: number; turn?: string; count?: number }>({});
  useEffect(() => {
    if (!s) return;
    const p = prev.current;
    const turn = s.phase === 'clues' ? s.turnOrder[s.turnIndex] : undefined;
    if (p.phase !== s.phase) {
      if (s.phase === 'results' || s.phase === 'lobby' || s.phase === 'reveal') setSel(null);
      if (s.phase === 'reveal') sound.play('start');
      if (s.phase === 'discussion' || s.phase === 'voting') sound.play('turn');
      if (s.phase === 'results' && s.result) {
        const r = s.result;
        const me = s.you.id;
        const inRound = me in r.deltas;
        const iAmImp = r.imposterIds.includes(me);
        const won = iAmImp ? !r.caughtIds.includes(me) : r.caught;
        sound.play(!inRound || won ? 'win' : 'lose');
        if (inRound && p.phase) {
          const name = (id: string) => s.players.find((x) => x.id === id)?.name ?? 'Someone';
          recordGame({
            at: Date.now(), mode: 'online', word: r.word, imposter: r.imposterIds.map(name).join(' & '), caught: r.caught,
            me: { role: iAmImp ? 'imposter' : 'crew', won, points: r.deltas[me] ?? 0 }, players: Object.keys(r.deltas).map(name),
          }, !iAmImp && r.imposterIds.includes(r.votes[me]));
        }
      }
    }
    if (turn && p.turn !== turn) {
      getStage()?.hop(turn);
      sound.play(turn === s.you.id ? 'turn' : 'clue');
    }
    if (p.count !== undefined && s.players.length > p.count) {
      sound.play('join');
      const newcomer = s.players[s.players.length - 1];
      const meActive = s.players.find((x) => x.id === s.you.id)?.active;
      if (s.phase !== 'lobby' && meActive && newcomer && !newcomer.active) toast(`${newcomer.name} is in the waiting room — they'll join the next game`);
    }
    prev.current = { phase: s.phase, round: s.round, turn, count: s.players.length };
  }, [s]);

  // results choreography: everyone points at who they voted for, then the party (or the sulk) starts
  const resultKey = s?.phase === 'results' && !s.matchOver ? s.round : 0;
  useEffect(() => {
    if (!resultKey) { setPointing(false); return; }
    setPointing(true);
    const t = setTimeout(() => {
      setPointing(false);
      const r = netStore.get().state?.result;
      if (r) getStage()?.confetti(r.caught ? undefined : r.imposterIds.find((id) => !r.caughtIds.includes(id)));
    }, 2600);
    return () => clearTimeout(t);
  }, [resultKey]);

  const [stageBox, setStageBox] = useState<{top: number; bottom: number}>();
  // big rooms (and phones from 4 players) stand in rows framed inside the free play area
  const hasRows = (s?.players.length ?? 0) > 3 && !s?.matchOver;
  useEffect(() => {
    if (!hasRows) return;
    const hud = document.querySelector('.hud');
    const header = hud?.querySelector('.hud-top');
    const dock = hud?.querySelector('.dock');
    if (!hud || !header || !dock) return;
    const measure = () => {
      const height = hud.getBoundingClientRect().height;
      if (!height) return;
      const top = (header.getBoundingClientRect().bottom + 10) / height;
      const bottom = (dock.getBoundingClientRect().top - 46) / height;
      setStageBox(prev => prev?.top === top && prev.bottom === bottom ? prev : { top, bottom });
    };
    const observer = new ResizeObserver(measure);
    for (const el of [hud, header, dock]) observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [hasRows]);

  const scene = useMemo<SceneSpec>(() => {
    if (!s) return { mode: 'ring', actors: [] };
    const r = s.result;
    const turnId = s.phase === 'clues' ? s.turnOrder[s.turnIndex] : null;
    // every word a player has said this game floats over their head, newest last
    const wordsOf = (id: string) => s.clues.filter((c) => c.playerId === id).map((c) => c.text).join(' · ') || null;
    const rowsDrop = s.players.length > 5 ? 0.04 : 0;
    // players who joined mid-game wait in the waiting room; they are not part of the game table
    const meActive = !!s.players.find((p) => p.id === s.you.id)?.active;
    if (s.phase !== 'lobby' && !s.matchOver && !meActive) {
      return {
        mode: 'ring', namesBelow: true, frame: { wide: [0.5, 0.39], tall: [0.5, 0.4] },
        actors: s.players.filter((p) => !p.active).map((p) => ({
          id: p.id, look: p.look, name: p.id === s.you.id ? `${p.name} (you)` : p.name, anim: 'idle' as Anim,
          face: p.id === s.you.id ? (camOn ? 'local' : null) : p.camOn && faces[p.id] ? faces[p.id] : null,
        })),
      };
    }
    const shown = s.phase === 'lobby' || s.matchOver ? s.players : s.players.filter((p) => p.active);
    const actors: ActorSpec[] = shown.map((p, i) => {
      const me = p.id === s.you.id;
      let anim: Anim = 'idle';
      let tag: string | undefined;
      let tagKind: ActorSpec['tagKind'] = 'gold';
      if (!p.connected) { tag = 'AWAY'; tagKind = 'muted'; }
      else if (s.phase !== 'lobby' && !p.active) { tag = 'NEXT GAME'; tagKind = 'muted'; }
      else if (s.phase === 'lobby') {
        if (p.id === s.hostId) tag = 'HOST'; else if (p.ready) { tag = 'READY'; tagKind = 'good'; }
        if (p.ready && p.id !== s.hostId) anim = 'dance';
      } else if (s.phase === 'reveal') anim = 'think';
      else if (s.phase === 'clues') { anim = p.id === turnId ? 'talk' : 'idle'; if (p.id === turnId) { tag = 'SPEAKING'; tagKind = 'pink'; } }
      else if (s.phase === 'discussion') anim = (['sus', 'think', 'nervous'] as const)[i % 3]; // deliberately role-independent
      else if (s.phase === 'voting') { anim = p.voted ? 'idle' : 'think'; if (p.voted) { tag = 'VOTED'; tagKind = 'good'; } }
      else if (s.phase === 'results' && r && p.active) {
        const imp = r.imposterIds.includes(p.id);
        if (pointing && r.votes[p.id]) anim = 'point';
        else anim = imp ? (r.caughtIds.includes(p.id) ? 'defeat' : 'celebrate') : r.caught ? 'celebrate' : 'shock';
        if (imp) { tag = 'IMPOSTER'; tagKind = 'pink'; }
      }
      const rank = 1 + s.players.filter(other => other.score > p.score).length;
      if (s.matchOver) {
        tag = undefined;
        anim = rank === 1 ? 'celebrate' : rank <= 3 ? 'dance' : 'idle';
      }
      const stream = faces[p.id];
      return {
        rank: s.matchOver ? rank : undefined, id: p.id, look: p.look, name: me ? `${p.name} (you)` : p.name, tag, tagKind, anim,
        bubble: s.phase === 'clues' || s.phase === 'discussion' || s.phase === 'voting' ? wordsOf(p.id) : s.phase === 'results' && rank <= 3 ? `#${rank}\u00a0·\u00a0${p.score}\u00a0pts` : null,
        face: me ? (camOn ? 'local' : null) : p.camOn && stream && !moderation.blocked.includes(p.id) ? stream : null,
        dim: !p.connected, glow: s.matchOver ? rank === 1 : p.id === turnId || (s.phase === 'results' && !!r?.imposterIds.includes(p.id)),
        faceTo: !s.matchOver && s.phase === 'results' && pointing && r ? r.votes[p.id] ?? null : null,
      };
    });
    return {
      mode: 'ring', actors, box: hasRows ? stageBox : undefined, namesBelow: true, focus: s.matchOver ? null : turnId ?? (s.phase === 'results' && !pointing ? r?.imposterId : null),
      // on tall (phone) screens the Guys stand lower while words are in play, so the word bubbles clear the top bar
      // (phones put 4+ players in two rows, which need to sit a bit lower to clear the top bar)
      frame: s.matchOver ? { wide: [0.5, 0.38], tall: [0.5, 0.48] } : s.phase === 'results' ? { wide: [0.5, 0.27], tall: [0.5, 0.46] } : s.phase === 'clues' || s.phase === 'discussion' || s.phase === 'voting' ? { wide: [0.5, 0.42], tall: [0.5, s.phase === 'voting' ? 0.48 : 0.40] } : { wide: [0.5, 0.39], tall: [0.5, 0.4 + rowsDrop] },
      // tap a Guy: see their words, fix your own, or (while voting) vote for them
      // in the lobby and between games this opens the player card (mute, block, report, remove)
      onTap: (id) => { const p = s.players.find((x) => x.id === id); if (p && (p.active || s.phase === 'lobby' || s.phase === 'results')) setSel(id); },
    };
  }, [s, faces, camOn, pointing, hasRows, stageBox, moderation]);
  useScene(scene);

  const left = useCountdown(s?.deadline ?? null, ns.skew);

  if (ns.status === 'error') {
    return (
      <div className="split" style={{ justifyContent: 'center' }}>
        <div className="panel glass side col center" role="alert">
          <h2>Couldn't join the room</h2>
          <p className="muted">{ns.error}</p>
          <Btn color="pink" onClick={() => navigate(`/play/online?join=${code}`)}>Try again</Btn>
          <Btn onClick={() => navigate('/')}>Back home</Btn>
        </div>
      </div>
    );
  }
  if (!s) {
    return <div className="split" style={{ justifyContent: 'center' }}><div className="panel glass col center" style={{ minWidth: 240 }}><div className="spinner" /><ConnectWait text={`Joining room ${code}…`} /></div></div>;
  }

  const me = s.players.find((p) => p.id === s.you.id)!;
  const isHost = s.hostId === s.you.id;
  const name = (id: string) => s.players.find((p) => p.id === id)?.name ?? '—';
  const turnId = s.turnOrder[s.turnIndex];
  const inviteUrl = `${location.origin}/play/online?join=${s.code}`;
  const copy = async (text: string, msg: string) => {
    try { await navigator.clipboard.writeText(text); toast(msg, 'good'); } catch { toast(`Room code: ${s.code}`); }
  };
  const share = async () => {
    click();
    if (navigator.share) { try { await navigator.share({ title: 'IMPOSTER GUYS', text: `Join my room ${s.code}!`, url: inviteUrl }); } catch { /* cancelled */ } }
    else void copy(inviteUrl, 'Invite link copied!');
  };
  const leave = () => { leaveRoom(); navigate('/play'); };
  const final = s.matchOver;
  const gameOf = `Game ${s.game}`;

  const phaseTitle: Record<PublicState['phase'], [string, string]> = {
    lobby: ['Lobby', `${s.players.length} player${s.players.length === 1 ? '' : 's'} · need ${MIN_PLAYERS}+`],
    reveal: ['Secret roles', `${gameOf} · hold your card to peek`],
    clues: [turnId === s.you.id ? 'Your word!' : `${name(turnId)}'s word`, `${gameOf} · Round ${s.clueRound}/${s.settings.clueRounds}${s.category ? ` · ${s.category}` : ''}`],
    discussion: ['Discuss!', 'Who is bluffing?'],
    voting: [s.you.vote ? 'Vote locked in' : s.you.role === 'spectator' ? 'Voting' : 'Tap a character to vote', `${gameOf} · ${s.players.filter((p) => p.voted).length}/${s.players.filter((p) => p.active && p.connected).length} votes in`],
    results: [final ? 'Final rankings' : s.result?.caught ? 'Imposter caught!' : 'Imposter escaped!', final ? `${s.game} game${s.game === 1 ? '' : 's'} played` : gameOf],
  };
  const waiting = s.phase !== 'lobby' && !final && !me.active;
  if (waiting) phaseTitle[s.phase] = ['Waiting room', `${gameOf} in progress · you're in the next one`];
  const total = s.phase === 'reveal' ? REVEAL_SECS : s.phase === 'clues' ? s.settings.turnSecs : s.phase === 'discussion' ? s.settings.discussSecs : s.settings.voteSecs;

  return (
    <div className="hud" data-phase={s.phase}>
      <div className="hud-top">
        <div className="code-box">
          <div><small>Room code</small><b data-testid="room-code">{s.code}</b></div>
          <button className="icon-btn" aria-label="Copy room code" title="Copy code" onClick={() => { click(); void copy(s.code, 'Room code copied!'); }}>{Icon.copy}</button>
          <button className="icon-btn" aria-label="Share invite link" title="Invite" onClick={() => void share()}>{Icon.share}</button>
        </div>
        <PhasePill title={phaseTitle[s.phase][0]} sub={phaseTitle[s.phase][1]} timer={s.deadline && !waiting ? <Timer left={left} total={total} /> : undefined} />
        <div className="hud-actions">
          <button className="icon-btn" aria-label="Chat" aria-pressed={chatOpen} title="Chat" onClick={() => { click(); setChatOpen((v) => !v); }}>{Icon.chat}</button>
          <MicButton />
          <CamButton />
          <SoundButton />
          <button className="icon-btn" aria-label="Leave room" title="Leave room" id="leave" onClick={() => { click(); leave(); }}>{Icon.exit}</button>
        </div>
      </div>
      {ns.status !== 'online' && <div className="chip pink conn" role="status">Connection lost — reconnecting…</div>}

      <div className="dock">
        <div className={`main panel glass col${s.phase === 'results' ? ' tall' : ''}`} data-testid="dock">
          {waiting && <WaitingRoom s={s} />}
          {s.notice && s.phase === 'lobby' && <div className="chip yellow" style={{ whiteSpace: 'normal', borderRadius: 14 }}>{s.notice}</div>}
          {s.phase === 'lobby' && <LobbyPanel s={s} me={me} isHost={isHost} onMicCheck={() => setMicCheck(true)} onRules={() => setRulesOpen(true)} />}
          {!waiting && s.phase === 'reveal' && (
            <>
              <RoleCard role={s.you.role ?? 'spectator'} word={s.you.word} category={s.category} hint={s.you.hint} onSeen={() => { if (!s.you.acked) net.send({ t: 'ack' }); }} />
              <div className="row">
                <span className="muted grow">{s.you.acked ? 'Got it. Waiting for the others…' : 'The round starts when everyone has peeked.'}</span>
                {isHost && <Btn size="small" onClick={() => net.send({ t: 'skip' })}>Start</Btn>}
              </div>
            </>
          )}
          {!waiting && s.phase === 'clues' && <CluePanel s={s} name={name} isHost={isHost} />}
          {!waiting && s.phase === 'discussion' && (
            <>
              <Recap s={s} name={name} />
              <div className="row wrap">
                <span className="muted grow">Talk it over{isHost ? ', then open the vote when the table is ready.' : '. The host opens the vote.'}</span>
                <Btn size="small" onClick={() => setChatOpen(true)}>{Icon.chat} Chat</Btn>
                {isHost && <Btn color="pink" id="open-vote" onClick={() => net.send({ t: 'skip' })}>Vote now</Btn>}
              </div>
            </>
          )}
          {!waiting && s.phase === 'voting' && <VotePanel s={s} />}
          {!waiting && s.phase === 'results' && s.result && <ResultsPanel s={s} isHost={isHost} name={name} final={final} onRules={() => setRulesOpen(true)} />}
          {!waiting && s.phase !== 'lobby' && s.phase !== 'reveal' && s.phase !== 'results' && s.you.role !== 'spectator' && <Peek s={s} />}
        </div>
        {(chatOpen || s.phase === 'lobby' || s.phase === 'discussion') && <Chat s={s} open={chatOpen} onClose={() => setChatOpen(false)} />}
      </div>
      {sel && s.players.some((p) => p.id === sel) && <WordsSheet s={s} id={sel} onClose={() => setSel(null)} />}
      {micCheck && <MicCheck onClose={() => setMicCheck(false)} />}
      {rulesOpen && <RulesSheet s={s} isHost={isHost} onClose={() => setRulesOpen(false)} />}
    </div>
  );
}

const MIC_TEXT: Record<string, string> = {
  off: 'Microphone is off.',
  starting: 'Starting the microphone…',
  on: 'Microphone is on — the room can hear you.',
  denied: 'Microphone blocked. Allow it in your browser settings (tap the lock icon in the address bar).',
  unsupported: 'This browser has no microphone access here. You can still type your words.',
  error: 'The microphone could not start. You can still type your words.',
};

/** Round HUD button: turns the mic on, then works as mute / unmute. */
function MicButton() {
  const m = useStore(micStore);
  const live = m.state === 'on' && !m.muted;
  const tap = async () => {
    click();
    if (m.state !== 'on') { if (!(await mic.start())) toast(MIC_TEXT[micStore.get().state], 'error'); }
    else mic.setMuted(!m.muted);
  };
  return (
    <button className={`icon-btn${live ? '' : ' off'}`} id="mic" aria-label={live ? 'Mute microphone' : 'Turn microphone on'} title={live ? 'Mic on' : 'Mic off'} aria-pressed={live} onClick={() => void tap()}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <rect x="9" y="3" width="6" height="11" rx="3" fill={live ? 'currentColor' : 'none'} /><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" />{!live && <path d="M4 4l16 16" />}
      </svg>
    </button>
  );
}

/** Pop-up sheet. Tapping outside closes it — but not the very tap that opened it (its click arrives a moment later). */
function Modal({ label, onClose, testid, children }: { label: string; onClose: () => void; testid?: string; children: React.ReactNode }) {
  const opened = useRef(performance.now());
  return (
    <div className="modal" role="dialog" aria-label={label} data-testid={testid} onClick={() => { if (performance.now() - opened.current > 450) onClose(); }}>
      <div className="panel col" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  );
}

/** Live loudness bar. Reads the mic directly every frame (no React re-renders). */
function Meter() {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let shown = 0;
    const tick = () => {
      shown = Math.max(mic.level(), shown * 0.85);
      if (bar.current) bar.current.style.width = `${Math.round(shown * 100)}%`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div className="meter" aria-hidden><div ref={bar} /></div>;
}

/** Mic check: is the mic picking you up, and does the game understand your words? */
function MicCheck({ onClose }: { onClose: () => void }) {
  const m = useStore(micStore);
  const [heard, setHeard] = useState('');
  const [listening, setListening] = useState(false);
  const [err, setErr] = useState('');
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => { if (micStore.get().state !== 'on') void mic.start(); return () => stop.current?.(); }, []);
  const test = () => {
    click();
    stop.current?.();
    setHeard(''); setErr(''); setListening(true);
    stop.current = mic.listen({
      onInterim: setHeard,
      onFinal: (t) => { setHeard(oneWord(t)); setListening(false); },
      onError: (c) => { setListening(false); setErr(c === 'not-allowed' || c === 'service-not-allowed' ? 'Speech recognition is blocked — allow the microphone for this site.' : 'Voice recognition is not working here. You can type your words instead.'); },
    });
  };
  return (
    <Modal label="Microphone check" onClose={onClose}>
        <div className="row"><h3 className="grow">Mic check</h3><button className="icon-btn small" aria-label="Close" onClick={onClose}>{Icon.close}</button></div>
        <p className="muted" data-testid="mic-status">{MIC_TEXT[m.state]}{m.state === 'on' && m.muted ? ' (muted)' : ''}</p>
        {m.state === 'on' ? <><Meter /><p className="muted">Talk — the bar should jump. If it stays flat, check that the right microphone is chosen and not muted.</p></>
          : m.state !== 'starting' && <Btn color="pink" onClick={() => void mic.start()}>Turn microphone on</Btn>}
        {speechSupported() ? (
          <>
            <div className="heard" data-testid="mic-heard">{heard || (listening ? 'Listening… say any word' : 'Test how the game hears your word')}</div>
            <Btn color={listening ? 'yellow' : 'blue'} onClick={test}>{listening ? 'Listening…' : heard ? 'Try another word' : 'Test voice → word'}</Btn>
          </>
        ) : <p className="muted">This browser cannot turn speech into text (try Chrome). You can still talk to the room and type your words.</p>}
        {speechSupported() && <p className="muted fine" data-testid="speech-disclosure">Speech-to-text is done by your browser; some browsers (like Chrome) send the audio to their speech service. You can always type instead.</p>}
        {err && <p className="muted" style={{ color: 'var(--red)' }}>{err}</p>}
    </Modal>
  );
}

const HINT_NAMES = ['Off', 'Category', 'Category + clue'];

function RulesSummary({ s }: { s: PublicState }) {
  const st = s.settings;
  const imps = st.imposters;
  return (
    <div className="order" data-testid="rules-summary">
      <span className="chip">{imps} imposter{imps === 1 ? '' : 's'}</span>
      <span className="chip">{st.clueRounds} round{st.clueRounds === 1 ? '' : 's'} per game</span>
      <span className="chip">{st.turnSecs}s per word</span>
      <span className="chip">{st.discussSecs ? `${st.discussSecs}s talk` : 'No talk time'}</span>
      <span className="chip">Hints: {HINT_NAMES[st.hints]}</span>
    </div>
  );
}

/** The rules, explained for everyone; the host can change them in the lobby and between games. */
function RulesSheet({ s, isHost, onClose }: { s: PublicState; isHost: boolean; onClose: () => void }) {
  const st = s.settings;
  const canEdit = isHost && (s.phase === 'lobby' || s.phase === 'results');
  const setting = (k: keyof PublicState['settings'], v: number) => { click(); net.send({ t: 'settings', settings: { [k]: v } }); };
  const rows: [keyof PublicState['settings'], string, string, number[], (v: number) => string][] = [
    ['imposters', 'Imposters per game', 'How many players get no secret word. Your choice — if you pick as many as there are players, everyone is an imposter.', [], (v) => String(v)],
    ['clueRounds', 'Rounds per game', 'A round = everyone says ONE word, in turn. 2 rounds = 2 words each.', [], (v) => String(v)],
    ['turnSecs', 'Time to say a word', 'How long each player has on their turn.', [15, 20, 30, 45, 60], (v) => `${v}s`],
    ['discussSecs', 'Talk time before the vote', 'Everyone can speak (mic) or chat to work out who the imposter is.', [0, 30, 60, 120], (v) => (v ? `${v}s` : 'Off')],
    ['voteSecs', 'Vote timer', 'Time to tap the Guy you suspect.', [30, 45, 60], (v) => `${v}s`],
    ['hints', 'Hints for the imposter', 'Off = no help. Category = e.g. "Food". Category + clue = also a loose clue word.', [0, 1, 2], (v) => HINT_NAMES[v]],
  ];
  return (
    <Modal label="Game rules" onClose={onClose} testid="rules-sheet">
      <div className="row"><h3 className="grow">{canEdit ? 'Game rules' : 'How this room plays'}</h3><button className="icon-btn small" aria-label="Close" onClick={onClose}>{Icon.close}</button></div>
      <div className="explain">
        <p><b>A game</b> = one secret word. Everyone gets it except the imposter(s).</p>
        <p><b>A round</b> = everyone says ONE word about it, in turn round the circle.</p>
        <p>After the last round: talk, then vote. Points after every game. Play as many games as you like. Each game starts with the next player in the circle. The host ends the match to see the final rankings.</p>
      </div>
      {rows.map(([k, label, help, opts, fmt]) => (
        <label key={k} className="field rule">{label}
          {k === 'imposters' || k === 'clueRounds'
            ? (
              // free choice: any number of imposters (up to the players in the game) and up to 10 rounds
              <div className="stepper" data-testid={`step-${k}`}>
                <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} data-set={`${k}-down`} disabled={!canEdit || st[k] <= 1} onClick={() => setting(k, st[k] - 1)}>−</button>
                <b>{st[k]}</b>
                <button type="button" aria-label={`More ${label.toLowerCase()}`} data-set={`${k}-up`} disabled={!canEdit || st[k] >= (k === 'imposters' ? MAX_ONLINE_PLAYERS : 10)} onClick={() => setting(k, st[k] + 1)}>+</button>
              </div>
            )
            : <div className="tabs">{opts.map((o) => <button key={o} type="button" data-set={`${k}-${o}`} className={st[k] === o ? 'on' : ''} disabled={!canEdit} onClick={() => setting(k, o)}>{fmt(o)}</button>)}</div>}
          <small>{help}</small>
        </label>
      ))}
      {!canEdit && <p className="muted">{isHost ? 'You can change the rules between games.' : 'Only the host can change these.'}</p>}
      <Btn color="pink" block onClick={onClose}>Done</Btn>
    </Modal>
  );
}

/** Shown to someone who joined while a game was running. */
function WaitingRoom({ s }: { s: PublicState }) {
  const playing = s.players.filter((p) => p.active).length;
  const waitingNames = s.players.filter((p) => !p.active).map((p) => p.name);
  return (
    <div className="col center" data-testid="waiting-room" style={{ gap: 8 }}>
      <h3>You're in the waiting room</h3>
      <p className="muted">{playing} players are in the middle of a game. You'll join automatically when the next game starts.</p>
      {waitingNames.length > 1 && <div className="row wrap" style={{ justifyContent: 'center', gap: 6 }}>{waitingNames.map((n) => <span key={n} className="chip">{n}</span>)}</div>}
    </div>
  );
}

function LobbyPanel({ s, me, isHost, onMicCheck, onRules }: { s: PublicState; me: PublicPlayer; isHost: boolean; onMicCheck: () => void; onRules: () => void }) {
  const present = s.players.filter((p) => p.connected);
  const unready = present.filter((p) => p.id !== s.hostId && !p.ready);
  const why = present.length < MIN_PLAYERS ? `Waiting for ${MIN_PLAYERS - present.length} more player${MIN_PLAYERS - present.length === 1 ? '' : 's'}…` : unready.length ? `Waiting for ${unready.map((p) => p.name).join(', ')} to ready up…` : 'Everyone is ready!';
  return (
    <>
      <div className="row wrap">
        <div className="lobby-head">
          <h3>{isHost ? "You're the host" : `Waiting for ${s.players.find((p) => p.id === s.hostId)?.name ?? 'the host'}`}</h3>
          <p className="muted" data-testid="lobby-status"><span className="lobby-full-status">{why}</span><span className="lobby-ready-count">{present.length < MIN_PLAYERS ? why : `${present.length - unready.length}/${present.length} ready`}</span></p>
        </div>
        <div className="row wrap lobby-btns">
          <Btn size="small" id="rules" onClick={() => { click(); onRules(); }}>{isHost ? 'Rules' : 'How to play'}</Btn>
          <Btn size="small" id="mic-check" onClick={() => { click(); onMicCheck(); }}>Mic check</Btn>
          <Btn size="small" onClick={() => navigate(`/characters?back=${s.code}`)}>Customise</Btn>
        </div>
      </div>
      <RulesSummary s={s} />
      <div className="row wrap">
        {isHost
          ? <Btn color="pink" size="big" block id="start" disabled={present.length < MIN_PLAYERS || unready.length > 0} onClick={() => net.send({ t: 'start' })}>Start game</Btn>
          : <Btn color={me.ready ? 'mint' : 'pink'} size="big" block id="ready" onClick={() => { sound.play('ready'); net.send({ t: 'ready', v: !me.ready }); }}>{me.ready ? "Ready! (tap to un-ready)" : "I'm ready"}</Btn>}
      </div>
    </>
  );
}

function Recap({ s, name }: { s: PublicState; name: (id: string) => string }) {
  const ids = s.turnOrder.filter((id) => s.clues.some((c) => c.playerId === id));
  return (
    <div className="order" aria-label="Words so far">
      {ids.map((id) => <span key={id} className="chip wrapchip"><ColorDot hex={colorOf(s.players.find((p) => p.id === id)?.look.color ?? '').hex} />{name(id)}: <b style={{ fontFamily: 'var(--display)', fontWeight: 400 }}>{s.clues.filter((c) => c.playerId === id).map((c) => c.text).join(' · ')}</b></span>)}
    </div>
  );
}

function CluePanel({ s, name, isHost }: { s: PublicState; name: (id: string) => string; isHost: boolean }) {
  const m = useStore(micStore);
  const gate = useStore(voiceGate);
  const ns = useStore(netStore);
  const [text, setText] = useState('');
  const [heard, setHeard] = useState('');
  /** what the microphone understood, waiting for the player to press OK (or fix it) */
  const [pending, setPending] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [typing, setTyping] = useState(!speechSupported());
  const stop = useRef<(() => void) | null>(null);
  const turnId = s.turnOrder[s.turnIndex];
  const mine = turnId === s.you.id;
  const send = (w: string) => { const v = w.trim(); if (v) { click(); net.send({ t: 'clue', text: v }); } };
  const listen = () => {
    stop.current?.();
    setHeard(''); setPending(null); setListening(true);
    stop.current = mic.listen({
      onInterim: setHeard,
      onFinal: (t) => { const w = oneWord(t); setHeard(''); setListening(false); setPending(w || null); },
      onError: () => { setListening(false); setTyping(true); toast("Couldn't hear you — type your word instead.", 'error'); },
    });
  };
  useEffect(() => {
    if (!mine) return;
    setText(''); setHeard(''); setPending(null);
    const ms = micStore.get();
    if (speechSupported() && ms.state === 'on' && !ms.muted) listen();
    return () => { stop.current?.(); stop.current = null; setListening(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, s.clueRound, s.game]);
  // a word that was heard but not confirmed yet is sent just before time runs out, instead of being lost
  const latest = useRef<string | null>(null);
  latest.current = pending ?? (text.trim() || null);
  useEffect(() => {
    if (!mine || !s.deadline) return;
    const ms = s.deadline - (Date.now() + ns.skew) - 1500;
    const t = setTimeout(() => { if (latest.current) net.send({ t: 'clue', text: latest.current }); }, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [mine, s.deadline, ns.skew]);
  return (
    <>
      <div className="order" aria-label="Turn order">
        {s.turnOrder.map((id, i) => <span key={id} className={`chip${i === s.turnIndex ? ' cur' : i < s.turnIndex ? ' done' : ''}`}>{i + 1}. {name(id)}</span>)}
      </div>
      {mine ? (
        pending !== null ? (
          <form className="confirm" data-testid="confirm" onSubmit={(e) => { e.preventDefault(); send(pending); }}>
            <small>Is this your word? Fix it if the mic got it wrong.</small>
            <div className="clue-form">
              <input className="text big-word" id="confirm-word" maxLength={24} value={pending} autoComplete="off" autoCapitalize="off" enterKeyHint="send" onChange={(e) => setPending(e.target.value.replace(/\s+/g, ''))} />
              <Btn color="pink" type="submit" id="ok-word" disabled={!pending.trim()}>OK</Btn>
            </div>
            {speechSupported() && <Btn size="small" onClick={() => { click(); listen(); }}>Say it again</Btn>}
          </form>
        ) : (
          <>
            {speechSupported() && (
              <div className="speak">
                <button className={`speak-btn${listening ? ' live' : ''}`} id="speak" aria-label={listening ? 'Listening' : 'Tap to speak'} onClick={() => { click(); if (listening) { stop.current?.(); setListening(false); } else { listen(); if (m.state !== 'on') void mic.start(); } }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" /></svg>
                </button>
                <div className="grow">
                  <div className="heard" data-testid="heard">{heard || (listening ? 'Listening… say ONE word' : 'Tap the mic and say ONE word')}</div>
                  {listening && m.state === 'on' && <Meter />}
                </div>
                {!typing && <Btn size="small" onClick={() => setTyping(true)}>Type</Btn>}
              </div>
            )}
            {typing && (
              <form className="clue-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
                <input className="text" id="clue" maxLength={24} value={text} placeholder="Type ONE word…" autoComplete="off" autoCapitalize="off" enterKeyHint="send" onChange={(e) => setText(e.target.value.replace(/\s+/g, ''))} />
                <Btn color="pink" type="submit" id="send-clue" disabled={!text.trim()}>Send</Btn>
              </form>
            )}
            <p className="muted">🔇 Everyone else's mic is off while you speak, so only your voice is heard.</p>
            {speechSupported() && !typing && <p className="muted fine" data-testid="speech-disclosure">Speech-to-text is done by your browser; some browsers (like Chrome) send the audio to their speech service. You can always type instead.</p>}
          </>
        )
      ) : (
        <div className="row">
          <span className="muted grow">{s.you.role === 'spectator' ? "You're watching this game." : `Listen — ${name(turnId)} is saying a word.${!gate.send && micStore.get().state === 'on' ? ' Your mic is paused until it is your turn.' : ''} Tap any Guy to see their words.`}</span>
          {isHost && <Btn size="small" onClick={() => net.send({ t: 'skip' })}>Skip turn</Btn>}
        </div>
      )}
      {s.clues.length > 0 && <Recap s={s} name={name} />}
    </>
  );
}

/** Opens when a Guy is tapped: their words, an editor for your own, and the vote button during voting. */
const REASON_TEXT: Record<(typeof REPORT_REASONS)[number], string> = {
  cheating: 'Cheating', 'offensive-name': 'Offensive name', harassment: 'Harassment', 'inappropriate-camera': 'Inappropriate camera', spam: 'Spam', other: 'Something else',
};

/** Mute / block (just for you), report (to the moderators) and, for the host, remove from the room. */
function PlayerSafety({ s, id, name, onClose }: { s: PublicState; id: string; name: string; onClose: () => void }) {
  const mod = useStore(moderationStore);
  const [reporting, setReporting] = useState(false);
  // the report flow: pick a reason -> sending -> the server's answer for THIS submission (matched by request id).
  // A dropped connection or a missing answer ends "Sending…" and keeps the reason; Retry reuses the same id,
  // so the server never stores the same report twice.
  type Reason = (typeof REPORT_REASONS)[number];
  type ReportUi = { rid: string; reason: Reason; status: 'sending' | 'failed' | 'sent' | 'blocked'; msg?: string };
  const [report, setReport] = useState<ReportUi | null>(null);
  const online = useStore(netStore).status === 'online';
  const pending = useRef<ReportUi | null>(null);
  pending.current = report;
  useEffect(() => { const off = net.on((m) => {
    if (m.t !== 'reportResult' || m.rid !== pending.current?.rid) return; // a late answer to another submission is ignored
    setReport((r) => (r && r.rid === m.rid ? { ...r, status: m.ok ? 'sent' : m.retryable ? 'failed' : 'blocked', msg: m.msg } : r));
    if (m.ok) setReporting(false);
  }); return () => { off(); }; }, [id]);
  // the connection dropped while sending: stop waiting, keep the reason, retry once we're back
  useEffect(() => {
    if (!online && report?.status === 'sending') setReport({ ...report, status: 'failed', msg: 'Connection lost before the report was confirmed. Retry when you are back online.' });
  }, [online, report]);
  // no answer in time
  useEffect(() => {
    if (report?.status !== 'sending') return;
    const rid = report.rid;
    const t = setTimeout(() => setReport((r) => (r && r.rid === rid && r.status === 'sending' ? { ...r, status: 'failed', msg: 'No answer from the server yet. Retry to make sure it was sent.' } : r)), 15_000);
    return () => clearTimeout(t);
  }, [report?.rid, report?.status]);
  const newRid = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  /** a new reason is a new submission; Retry resends the same submission (same request id) */
  const sendReport = (reason: Reason, rid = newRid()) => {
    if (netStore.get().status !== 'online') return;
    setReport({ rid, reason, status: 'sending' });
    net.send({ t: 'report', id, reason, rid });
  };
  const [confirmKick, setConfirmKick] = useState(false);
  const muted = mod.muted.includes(id);
  const blocked = mod.blocked.includes(id);
  const isHost = s.hostId === s.you.id;
  return (
    <div className="safety" data-testid="player-safety">
      <div className="row wrap">
        <Btn size="small" id="mute-player" onClick={() => toggleMute(id)}>{muted ? 'Unmute' : 'Mute'}</Btn>
        <Btn size="small" id="block-player" onClick={() => toggleBlock(id)}>{blocked ? 'Unblock' : 'Block'}</Btn>
        <Btn size="small" id="report-player" onClick={() => setReporting((v) => !v)}>Report</Btn>
        {isHost && <Btn size="small" id="remove-player" onClick={() => setConfirmKick(true)}>Remove</Btn>}
      </div>
      {blocked && <p className="muted fine">Blocked: you won't hear {name}, see their chat or their camera. Only you are affected.</p>}
      {reporting && (
        <div className="row wrap" role="group" aria-label="Report reason" data-testid="report-reasons">
          {REPORT_REASONS.map((r) => (
            <Btn key={r} size="small" color={report?.reason === r ? 'pink' : 'yellow'} id={`report-${r}`} disabled={!online || report?.status === 'sending'} onClick={() => sendReport(r)}>
              {REASON_TEXT[r]}
            </Btn>
          ))}
        </div>
      )}
      {reporting && !online && report?.status !== 'failed' && <p className="muted fine" data-testid="report-offline">Reconnecting… reports can be sent once you're back online.</p>}
      {report?.status === 'sending' && <p className="muted fine" data-testid="report-status">Sending your report…</p>}
      {report?.status === 'failed' && (
        <div className="row wrap" data-testid="report-status">
          <span className="grow muted" style={{ color: 'var(--red)' }}>{report.msg} ({REASON_TEXT[report.reason]})</span>
          <Btn size="small" color="pink" id="retry-report" disabled={!online} onClick={() => sendReport(report.reason, report.rid)}>{online ? 'Retry' : 'Waiting for connection…'}</Btn>
        </div>
      )}
      {report?.status === 'blocked' && <p className="muted fine" data-testid="report-status">{report.msg}</p>}
      {report?.status === 'sent' && <p className="muted fine" data-testid="report-status">✓ {report.msg}</p>}
      {confirmKick && (
        <div className="row wrap">
          <span className="grow muted">Remove {name}? They can't come back into this room.</span>
          <Btn size="small" color="pink" id="confirm-remove" onClick={() => { net.send({ t: 'kick', id }); onClose(); }}>Remove</Btn>
          <Btn size="small" onClick={() => setConfirmKick(false)}>Cancel</Btn>
        </div>
      )}
    </div>
  );
}

function WordsSheet({ s, id, onClose }: { s: PublicState; id: string; onClose: () => void }) {
  const p = s.players.find((x) => x.id === id)!;
  const me = id === s.you.id;
  const words = s.clues.filter((c) => c.playerId === id);
  const canVote = s.phase === 'voting' && !me && p.active && s.you.role !== 'spectator' && !s.you.vote;
  return (
    <Modal label={`${p.name}'s words`} onClose={onClose} testid="words-sheet">
        <div className="row">
          <ColorDot hex={colorOf(p.look.color).hex} />
          <h3 className="grow">{me ? 'Your words' : `${p.name}'s words`}</h3>
          <button className="icon-btn small" aria-label="Close" onClick={onClose}>{Icon.close}</button>
        </div>
        {!words.length && <p className="muted">{me ? "You haven't said a word yet." : 'No words yet.'}</p>}
        {words.map((c) => me
          ? <EditWord key={c.round} round={c.round} text={c.text} edited={!!c.edited} />
          : <div key={c.round} className="word-row"><b>{c.text}</b>{c.edited && <i>edited</i>}</div>)}
        {me && words.length > 0 && <p className="muted">Mic heard it wrong? Fix it here. Everyone sees that a word was edited.</p>}
        {canVote && <Btn color="pink" size="big" block id="vote-this" onClick={() => { sound.play('vote'); net.send({ t: 'vote', target: id }); onClose(); }}>Vote for {p.name}</Btn>}
        {s.phase === 'voting' && !me && s.you.vote && <p className="muted">{s.you.vote === id ? 'You voted for this player.' : 'Your vote is already locked in.'}</p>}
        {!me && <PlayerSafety s={s} id={id} name={p.name} onClose={onClose} />}
    </Modal>
  );
}

function EditWord({ round, text, edited }: { round: number; text: string; edited: boolean }) {
  const [v, setV] = useState(text === '…' ? '' : text);
  useEffect(() => { setV(text === '…' ? '' : text); }, [text]);
  const changed = v.trim() !== '' && v.trim() !== text;
  return (
    <form className="word-row" onSubmit={(e) => { e.preventDefault(); if (changed) net.send({ t: 'edit', round, text: v.trim() }); }}>
      {edited && <small>Edited</small>}
      <input className="text" aria-label={`Edit word ${round}`} data-edit={round} maxLength={24} value={v} placeholder="Your word" autoComplete="off" autoCapitalize="off" enterKeyHint="done" onChange={(e) => setV(e.target.value.replace(/\s+/g, ''))} />
      <Btn size="small" color="mint" type="submit" disabled={!changed}>Save</Btn>
    </form>
  );
}

function VotePanel({ s }: { s: PublicState }) {
  const voted = s.you.vote;
  if (s.you.role === 'spectator') return <p className="muted">The table is voting. You'll play from the next game.</p>;
  return (
    <>
      <h3>{voted ? 'Vote locked in' : 'Who is the imposter? Tap their Guy'}</h3>
      <div className="vote-grid">
        {s.players.filter((p) => p.active && p.id !== s.you.id).map((p) => (
          <button key={p.id} className={`vote-btn${voted === p.id ? ' on' : ''}`} disabled={!!voted} data-vote={p.name}
            onClick={() => { sound.play('vote'); net.send({ t: 'vote', target: p.id }); }}>
            <ColorDot hex={colorOf(p.look.color).hex} />
            <span>{p.name}<small>{s.clues.filter((c) => c.playerId === p.id).map((c) => c.text).join(' · ')}</small></span>
          </button>
        ))}
      </div>
      <p className="muted">{voted ? 'Votes stay secret until everyone is done.' : 'Tap a Guy (or a name here) to vote. One vote, no take-backs.'}</p>
    </>
  );
}

function Peek({ s }: { s: PublicState }) {
  const [show, setShow] = useState(false);
  const off = () => setShow(false);
  return (
    <button className="btn small peek" style={{ alignSelf: 'flex-start' }} onPointerDown={(e) => { e.preventDefault(); setShow(true); }} onPointerUp={off} onPointerLeave={off} onPointerCancel={off} onContextMenu={(e) => e.preventDefault()}>
      {show ? (s.you.role === 'imposter' ? `You're the IMPOSTER${s.category ? ` · ${s.category}` : ''}${s.you.hint ? ` · hint: ${s.you.hint}` : ''}` : `Word: ${s.you.word}`) : 'Hold to peek at your role'}
    </button>
  );
}

function ResultsPanel({ s, isHost, name, final, onRules }: { s: PublicState; isHost: boolean; name: (id: string) => string; final: boolean; onRules: () => void }) {
  const r = s.result!;
  // the final ranking includes everyone; a single game's results only the players who played it
  const board = (final ? [...s.players] : s.players.filter((p) => p.active)).sort((a, b) => b.score - a.score);
  const many = r.imposterIds.length > 1;
  const champs = board.filter((p) => p.score === board[0].score);
  return (
    <>
      <div className="result-hero">
        {!final && <><div className={`big ${r.caught ? 'crew' : 'imp'}`} data-testid="result-title">{r.caught ? 'The crew wins!' : many ? 'The imposters win!' : 'The imposter wins!'}</div>
        <p style={{ marginTop: 6 }}>
          {r.imposterIds.map((id, i) => <span key={id}>{i > 0 && ', '}<b data-testid="imposter-name">{name(id)}</b> ({r.caughtIds.includes(id) ? 'caught' : 'escaped'})</span>)}
          {many ? ' were the imposters.' : ' was the imposter.'} The word was <span className="chip yellow" data-testid="result-word">{r.word}</span>
        </p></>}
        {final && <p className="champ" data-testid="champion">🏆 {champs.map((p) => p.name).join(' & ')} win{champs.length === 1 ? 's' : ''} after {s.game} game{s.game === 1 ? '' : 's'} with {board[0].score} point{board[0].score === 1 ? '' : 's'}!</p>}
      </div>
      {!final && <div className="votes-list" aria-label="Who voted for whom">
        {Object.keys(r.deltas).map((id) => (
          <div key={id} className={r.imposterIds.includes(r.votes[id]) ? 'hit' : ''}>
            <b>{name(id)}</b> → {r.votes[id] ? name(r.votes[id]) : <i>no vote</i>} {r.deltas[id] > 0 && <span className="delta">+{r.deltas[id]}</span>}
          </div>
        ))}
      </div>}
      <h3 className="center">{final ? 'Final rankings' : 'Rankings so far'}</h3>
      <div className="list" aria-label="Scoreboard">
        {/* only the top 5 (and your own place, if you're further down) */}
        {board.filter((p, i) => i < 5 || p.id === s.you.id).map((p) => (
          <div className="li" key={p.id} style={{ padding: '5px 12px' }}>
            <span className={`rank r${board.findIndex((other) => other.score === p.score) + 1}`} style={{ width: 28, height: 28, fontSize: 14 }}>{board.findIndex((other) => other.score === p.score) + 1}</span><ColorDot hex={colorOf(p.look.color).hex} />
            <span className="grow">{p.name}</span>{!final && (r.deltas[p.id] ?? 0) > 0 && <span className="delta">+{r.deltas[p.id]}</span>}<span className="pts">{p.score}</span>
          </div>
        ))}
        {board.length > 5 && <p className="muted center" style={{ fontSize: 13 }}>+{board.length - 5 - (board.findIndex((p) => p.id === s.you.id) >= 5 ? 1 : 0)} more players</p>}
      </div>
      {isHost ? (
        <div className="row wrap end-row">
          <span className="grow"><Btn color="pink" block id="next-round" onClick={() => net.send({ t: 'next' })}>{final ? 'New match' : `Next game (${s.game + 1})`}</Btn></span>
          {!final && <Btn id="end-match" onClick={() => net.send({ t: 'end' })}>End & show rankings</Btn>}
          <Btn size="small" id="rules" onClick={() => { click(); onRules(); }}>Rules</Btn>
          {final && <Btn onClick={() => net.send({ t: 'lobby' })}>Back to lobby</Btn>}
        </div>
      ) : <p className="muted center">{final ? 'Match over! Waiting for the host…' : 'Waiting for the host to start the next game…'}</p>}
    </>
  );
}

function Chat({ s, open, onClose }: { s: PublicState; open: boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => { log.current?.scrollTo(0, 1e6); }, [s.chat.length]);
  return (
    <div className={`chat panel glass ${open ? 'sheet' : 'float'}`} data-testid="chat">
      <div className="row"><h3 className="grow">Table talk</h3>{open && <button className="icon-btn" style={{ width: 34, height: 34 }} aria-label="Close chat" onClick={onClose}>{Icon.close}</button>}</div>
      <div className="log" ref={log} aria-live="polite">
        {!s.chat.length && <span className="muted">Say hi, accuse someone, deny everything.</span>}
        {s.chat.filter((c) => !isBlocked(c.from)).map((c) => <div key={c.id}><b style={{ color: colorOf(s.players.find((p) => p.id === c.from)?.look.color ?? '').hex, WebkitTextStroke: '0.4px var(--ink)' }}>{c.name}:</b> {c.text}</div>)}
      </div>
      <div className="emotes">{EMOTES.map(([k, label]) => <button key={k} onClick={() => net.send({ t: 'emote', kind: k })}>{label}</button>)}</div>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { net.send({ t: 'chat', text }); setText(''); } }}>
        <input className="text" value={text} maxLength={140} placeholder="Message…" aria-label="Chat message" onChange={(e) => setText(e.target.value)} />
        <Btn size="small" color="blue" type="submit">Send</Btn>
      </form>
    </div>
  );
}
