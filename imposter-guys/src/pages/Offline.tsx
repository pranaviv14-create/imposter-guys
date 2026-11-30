import { useEffect, useMemo, useRef, useState } from 'react';
import { colorOf, randomLook } from '../../shared/cosmetics';
import { pickImposters, scoreRound } from '../../shared/scoring';
import { MAX_PLAYERS, MIN_PLAYERS, type Look, type RoundResult } from '../../shared/types';
import { cleanText, pickWord, shuffle } from '../../shared/words';
import { PhasePill, RoleCard } from '../components/game';
import { Btn, ColorDot, Icon, SoundButton, Timer, click, useCountdown } from '../components/ui';
import { sound } from '../lib/audio';
import { navigate } from '../lib/router';
import { getStage, useScene } from '../lib/stage';
import { profileStore, recordGame, toast, useStore } from '../lib/store';
import type { Anim } from '../three/Character';
import type { ActorSpec, SceneSpec } from '../three/Stage';

interface OP { id: string; name: string; look: Look; score: number }
type Step =
  | { k: 'setup' }
  | { k: 'pass'; i: number; next: 'reveal' | 'vote' }
  | { k: 'reveal'; i: number }
  | { k: 'clues'; i: number; lap: number }
  | { k: 'discuss'; until: number }
  | { k: 'vote'; i: number }
  | { k: 'results' };
interface Round { n: number; word: string; category: string; imposterId: string; order: string[]; votes: Record<string, string>; result: RoundResult | null }

// words already played on this device are remembered, so games don't repeat words between sessions
const usedWords = new Set<string>((() => { try { return JSON.parse(localStorage.getItem('ig.offline.used') ?? '[]') as string[]; } catch { return []; } })());
let lastCategory = '';
const timesImposter: Record<string, number> = {};
let lastImposter = new Set<string>();
let uid = 1;

function loadNames(first: string): string[] {
  try { const raw = JSON.parse(localStorage.getItem('ig.offline.names') ?? 'null'); if (Array.isArray(raw) && raw.length >= MIN_PLAYERS) return raw.slice(0, MAX_PLAYERS).map(String); } catch { /* ignore */ }
  return [first, 'Player 2', 'Player 3'];
}

/** Pass-the-device mode. Runs entirely in the browser: no server, no network, no camera. */
export function Offline() {
  const profile = useStore(profileStore);
  const [players, setPlayers] = useState<OP[]>(() => loadNames(profile.name).map((name, i) => ({ id: `o${uid++}`, name, look: i === 0 ? profile.look : randomLook(), score: 0 })));
  const [step, setStep] = useState<Step>({ k: 'setup' });
  const [round, setRound] = useState<Round | null>(null);
  const [laps, setLaps] = useState(1);
  const [talk, setTalk] = useState(60);
  const [seen, setSeen] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [pointing, setPointing] = useState(false);
  const roundNo = useRef(0);

  const byId = (id: string) => players.find((p) => p.id === id)!;
  const order = round?.order ?? [];

  // ------------------------------------------------------------ flow
  const startRound = () => {
    const names = players.map((p) => cleanText(p.name, 14));
    if (names.some((n) => !n)) return toast('Every player needs a name.', 'error');
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) return toast('Two players have the same name.', 'error');
    try { localStorage.setItem('ig.offline.names', JSON.stringify(names)); } catch { /* ignore */ }
    const fixed = players.map((p, i) => ({ ...p, name: names[i] }));
    setPlayers(fixed);
    const w = pickWord(usedWords, Math.random, lastCategory);
    lastCategory = w.category;
    try { localStorage.setItem('ig.offline.used', JSON.stringify([...usedWords])); } catch { /* private mode */ }
    // random but fair over time (keyed by name so it survives players being re-added)
    const [impName] = pickImposters(fixed.map((p) => p.name), 1, timesImposter, lastImposter);
    timesImposter[impName] = (timesImposter[impName] ?? 0) + 1;
    lastImposter = new Set([impName]);
    const ord = shuffle(fixed.map((p) => p.id));
    setRound({ n: ++roundNo.current, word: w.word, category: w.category, imposterId: fixed.find((p) => p.name === impName)!.id, order: ord, votes: {}, result: null });
    setSeen(false);
    sound.play('start');
    setStep({ k: 'pass', i: 0, next: 'reveal' });
  };

  const afterReveal = (i: number) => {
    setSeen(false);
    if (i + 1 < order.length) setStep({ k: 'pass', i: i + 1, next: 'reveal' });
    else { sound.play('turn'); setStep({ k: 'clues', i: 0, lap: 1 }); }
  };
  const nextClue = (st: Extract<Step, { k: 'clues' }>) => {
    sound.play('clue');
    if (st.i + 1 < order.length) setStep({ k: 'clues', i: st.i + 1, lap: st.lap });
    else if (st.lap < laps) setStep({ k: 'clues', i: 0, lap: st.lap + 1 });
    else { sound.play('turn'); setStep({ k: 'discuss', until: Date.now() + talk * 1000 }); }
  };
  const openVote = () => { setPick(null); setStep({ k: 'pass', i: 0, next: 'vote' }); };
  const lockVote = (i: number) => {
    if (!round || !pick) return;
    sound.play('vote');
    const votes = { ...round.votes, [order[i]]: pick };
    setPick(null);
    if (i + 1 < order.length) { setRound({ ...round, votes }); setStep({ k: 'pass', i: i + 1, next: 'vote' }); return; }
    const result = scoreRound({ playerIds: players.map((p) => p.id), imposterId: round.imposterId, word: round.word, category: round.category, votes });
    setRound({ ...round, votes, result });
    const scored = players.map((p) => ({ ...p, score: p.score + (result.deltas[p.id] ?? 0) }));
    setPlayers(scored);
    // persist: device leaderboard for everyone, personal stats for player 1 (the device owner)
    const owner = players[0];
    const ownerImp = owner.id === result.imposterId;
    const ownerWon = ownerImp ? !result.caught : result.caught;
    const local = { ...profileStore.get().local };
    for (const p of players) {
      const imp = p.id === result.imposterId;
      const row = local[p.name] ?? { rounds: 0, wins: 0, points: 0, look: p.look };
      local[p.name] = { rounds: row.rounds + 1, wins: row.wins + ((imp ? !result.caught : result.caught) ? 1 : 0), points: row.points + (result.deltas[p.id] ?? 0), look: p.look };
    }
    profileStore.set({ ...profileStore.get(), local });
    recordGame({
      at: Date.now(), mode: 'offline', word: round.word, imposter: byId(round.imposterId).name, caught: result.caught,
      me: { role: ownerImp ? 'imposter' : 'crew', won: ownerWon, points: result.deltas[owner.id] ?? 0 }, players: players.map((p) => p.name),
    }, !ownerImp && votes[owner.id] === round.imposterId);
    sound.play('win');
    setStep({ k: 'results' });
  };

  // results choreography
  useEffect(() => {
    if (step.k !== 'results') { setPointing(false); return; }
    setPointing(true);
    const t = setTimeout(() => { setPointing(false); getStage()?.confetti(round?.result?.caught ? undefined : round?.imposterId); }, 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.k]);

  const left = useCountdown(step.k === 'discuss' ? step.until : null);
  useEffect(() => { if (step.k === 'discuss' && left === 0) openVote(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [left, step.k]);

  // ------------------------------------------------------------ 3D scene
  const scene = useMemo<SceneSpec>(() => {
    const r = round?.result;
    const cur = step.k === 'clues' ? order[step.i] : null;
    const actors: ActorSpec[] = players.map((p, i) => {
      let anim: Anim = 'idle';
      let tag: string | undefined;
      let tagKind: ActorSpec['tagKind'] = 'gold';
      if (step.k === 'setup') anim = (['wave', 'idle', 'dance'] as const)[i % 3];
      else if (step.k === 'clues') { anim = p.id === cur ? 'talk' : 'idle'; if (p.id === cur) { tag = 'CLUE'; tagKind = 'pink'; } }
      else if (step.k === 'discuss') anim = (['sus', 'think', 'nervous'] as const)[i % 3];
      else if (step.k === 'results' && r) {
        const imp = p.id === r.imposterId;
        anim = pointing && r.votes[p.id] ? 'point' : imp ? (r.caught ? 'defeat' : 'celebrate') : r.caught ? 'celebrate' : 'shock';
        if (imp) { tag = 'IMPOSTER'; tagKind = 'pink'; }
      } else anim = 'think';
      return {
        id: p.id, look: p.look, name: p.name || `Player ${i + 1}`, tag, tagKind, anim, glow: p.id === cur || (step.k === 'results' && r?.imposterId === p.id),
        faceTo: step.k === 'results' && pointing && r ? r.votes[p.id] ?? null : null,
      };
    });
    return { mode: 'ring', actors, focus: cur ?? (step.k === 'results' && !pointing ? r?.imposterId : null), frame: step.k === 'results' ? { wide: [0.5, 0.27], tall: [0.5, 0.28] } : { wide: step.k === 'setup' ? [0.64, 0.42] : [0.5, 0.39], tall: [0.5, step.k === 'setup' ? 0.24 : 0.36] } };
  }, [players, step, round, pointing, order]);
  useScene(scene);

  const exit = () => navigate('/play');
  const top = (title: string, sub?: string, timer?: React.ReactNode) => (
    <div className="hud-top">
      <div className="code-box" style={{ padding: '8px 14px' }}><div><small>Offline</small><b style={{ fontSize: 18, letterSpacing: '.04em' }}>Round {round?.n ?? 1}</b></div></div>
      <PhasePill title={title} sub={sub} timer={timer} />
      <div className="hud-actions"><SoundButton /><button className="icon-btn" aria-label="Quit game" title="Quit" onClick={() => { click(); exit(); }}>{Icon.exit}</button></div>
    </div>
  );

  // ------------------------------------------------------------ setup
  if (step.k === 'setup') {
    const setName = (id: string, name: string) => setPlayers((l) => l.map((p) => (p.id === id ? { ...p, name: name.slice(0, 14) } : p)));
    return (
      <div className="hud">
        <div className="hud-top"><span className="grow" /><div className="hud-actions"><SoundButton /><button className="icon-btn" aria-label="Back" onClick={() => { click(); exit(); }}>{Icon.close}</button></div></div>
        <div className="split" style={{ paddingTop: 0 }}>
          <div className="panel glass side col">
            <div><h2>Play Offline</h2><p className="muted">One device, {MIN_PLAYERS}–{MAX_PLAYERS} friends. No internet or camera needed.</p></div>
            <div className="name-rows">
              {players.map((p, i) => (
                <div className="name-row" key={p.id}>
                  <button className="icon-btn" style={{ background: colorOf(p.look.color).hex }} title="New random look" aria-label={`Randomise look for player ${i + 1}`}
                    onClick={() => { click(); setPlayers((l) => l.map((x) => (x.id === p.id ? { ...x, look: randomLook() } : x))); getStage()?.hop(p.id); }}>{Icon.dice}</button>
                  <input className="text" value={p.name} maxLength={14} aria-label={`Player ${i + 1} name`} placeholder={`Player ${i + 1}`} onChange={(e) => setName(p.id, e.target.value)} />
                  <button className="icon-btn" disabled={players.length <= MIN_PLAYERS} style={{ opacity: players.length <= MIN_PLAYERS ? 0.4 : 1 }} aria-label={`Remove player ${i + 1}`}
                    onClick={() => { click(); setPlayers((l) => l.filter((x) => x.id !== p.id)); }}>{Icon.close}</button>
                </div>
              ))}
            </div>
            <Btn size="small" id="add-player" disabled={players.length >= MAX_PLAYERS} onClick={() => setPlayers((l) => [...l, { id: `o${uid++}`, name: `Player ${l.length + 1}`, look: randomLook(), score: 0 }])}>+ Add player</Btn>
            <div className="row wrap" style={{ gap: 14 }}>
              <label className="field grow">Clue laps<div className="tabs">{[1, 2].map((n) => <button key={n} className={laps === n ? 'on' : ''} onClick={() => { click(); setLaps(n); }}>{n}</button>)}</div></label>
              <label className="field grow">Discussion<div className="tabs">{[60, 120, 180].map((n) => <button key={n} className={talk === n ? 'on' : ''} onClick={() => { click(); setTalk(n); }}>{n / 60}m</button>)}</div></label>
            </div>
            <Btn color="yellow" size="big" block id="offline-start" onClick={startRound}>Deal the roles</Btn>
          </div>
        </div>
      </div>
    );
  }
  if (!round) return null;

  // ------------------------------------------------------------ private steps (full-screen covers)
  if (step.k === 'pass') {
    const p = byId(order[step.i]);
    return (
      <div className="cover" data-testid="cover-pass">
        <div className="panel">
          <span className="chip yellow">{step.next === 'reveal' ? `Secret roles · ${step.i + 1}/${order.length}` : `Secret vote · ${step.i + 1}/${order.length}`}</span>
          <p className="muted">Pass the device to</p>
          <div className="who" style={{ color: colorOf(p.look.color).hex, WebkitTextStroke: '2px var(--ink)' }}>{p.name}</div>
          <p className="muted">Nobody else should be able to see the screen.</p>
          <Btn color="pink" size="big" block id="im-here" onClick={() => setStep(step.next === 'reveal' ? { k: 'reveal', i: step.i } : { k: 'vote', i: step.i })}>I'm {p.name}</Btn>
        </div>
      </div>
    );
  }
  if (step.k === 'reveal') {
    const p = byId(order[step.i]);
    const imp = p.id === round.imposterId;
    return (
      <div className="cover">
        <div className="panel">
          <h2>{p.name}, this is for your eyes only</h2>
          <div style={{ width: '100%' }}><RoleCard role={imp ? 'imposter' : 'crew'} word={imp ? null : round.word} category={round.category} onSeen={() => setSeen(true)} /></div>
          <Btn color="mint" size="big" block id="hide-pass" disabled={!seen} onClick={() => afterReveal(step.i)}>{seen ? (step.i + 1 < order.length ? 'Hidden — pass it on' : 'Hidden — start the clues') : 'Peek first'}</Btn>
        </div>
      </div>
    );
  }
  if (step.k === 'vote') {
    const p = byId(order[step.i]);
    return (
      <div className="cover">
        <div className="panel">
          <h2>{p.name}, who is the imposter?</h2>
          <div className="vote-grid" style={{ width: '100%' }}>
            {players.filter((x) => x.id !== p.id).map((x) => (
              <button key={x.id} className={`vote-btn${pick === x.id ? ' on' : ''}`} data-vote={x.name} onClick={() => { click(); setPick(x.id); }}><ColorDot hex={colorOf(x.look.color).hex} /><span>{x.name}</span></button>
            ))}
          </div>
          <Btn color="pink" size="big" block id="lock-vote" disabled={!pick} onClick={() => lockVote(step.i)}>{pick ? `Lock in ${byId(pick).name}` : 'Pick someone'}</Btn>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------ table steps
  if (step.k === 'clues') {
    const p = byId(order[step.i]);
    return (
      <div className="hud">
        {top(`${p.name}'s clue`, `Say it out loud · ${round.category}${laps > 1 ? ` · lap ${step.lap}/${laps}` : ''}`)}
        <div className="dock"><div className="main panel glass col">
          <div className="order">{order.map((id, i) => <span key={id} className={`chip${i === step.i ? ' cur' : i < step.i ? ' done' : ''}`}>{i + 1}. {byId(id).name}</span>)}</div>
          <p className="muted">One word (three at most) that proves you know the secret — without giving it away. The imposter only knows the category.</p>
          <Btn color="pink" size="big" block id="next-clue" onClick={() => nextClue(step)}>{step.i + 1 < order.length || step.lap < laps ? `Done — next: ${byId(order[(step.i + 1) % order.length]).name}` : 'Done — time to discuss'}</Btn>
        </div></div>
      </div>
    );
  }
  if (step.k === 'discuss') {
    return (
      <div className="hud">
        {top('Discuss!', 'Who is bluffing?', <Timer left={left} total={talk} />)}
        <div className="dock"><div className="main panel glass col">
          <p className="muted">Argue, accuse, defend. When the table is ready (or the timer runs out), everyone votes in secret.</p>
          <Btn color="pink" size="big" block id="vote-now" onClick={openVote}>Vote now</Btn>
        </div></div>
      </div>
    );
  }

  const r = round.result!;
  const board = [...players].sort((a, b) => b.score - a.score);
  return (
    <div className="hud">
      {top(r.caught ? 'Imposter caught!' : 'Imposter escaped!', `Round ${round.n}`)}
      <div className="dock"><div className="main panel glass col tall">
        <div className="result-hero">
          <div className={`big ${r.caught ? 'crew' : 'imp'}`} data-testid="result-title">{r.caught ? 'The crew wins!' : 'The imposter wins!'}</div>
          <p style={{ marginTop: 6 }}><b data-testid="imposter-name">{byId(r.imposterId).name}</b> was the imposter and {r.caught ? 'got caught.' : 'slipped away.'} The word was <span className="chip yellow" data-testid="result-word">{r.word}</span></p>
        </div>
        <div className="votes-list">
          {players.map((p) => <div key={p.id} className={r.votes[p.id] === r.imposterId ? 'hit' : ''}><b>{p.name}</b> → {r.votes[p.id] ? byId(r.votes[p.id]).name : <i>no vote</i>} {r.deltas[p.id] > 0 && <span className="delta">+{r.deltas[p.id]}</span>}</div>)}
        </div>
        <div className="list">
          {board.map((p, i) => (
            <div className="li" key={p.id} style={{ padding: '5px 12px' }}>
              <span className={`rank r${i + 1}`} style={{ width: 28, height: 28, fontSize: 14 }}>{i + 1}</span><ColorDot hex={colorOf(p.look.color).hex} />
              <span className="grow">{p.name}</span>{r.deltas[p.id] > 0 && <span className="delta">+{r.deltas[p.id]}</span>}<span className="pts" data-score={p.name}>{p.score}</span>
            </div>
          ))}
        </div>
        <div className="row wrap">
          <span className="grow"><Btn color="pink" block id="offline-next" onClick={startRound}>Next round</Btn></span>
          <Btn onClick={() => setStep({ k: 'setup' })}>Change players</Btn>
        </div>
      </div></div>
    </div>
  );
}
