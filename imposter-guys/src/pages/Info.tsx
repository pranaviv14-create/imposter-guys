import { useEffect, useState } from 'react';
import { ACCS, COLORS, FACES, HATS, PATTERNS, colorOf, isUnlocked } from '../../shared/cosmetics';
import type { LeaderRow } from '../../shared/types';
import { Btn, CameraRow, ColorDot, Toggle, click } from '../components/ui';
import { navigate } from '../lib/router';
import { useScene } from '../lib/stage';
import { profileStore, settingsStore, toast, useStore } from '../lib/store';
import { apiUrl } from '../lib/net';
import { AMBIENT } from './Play';

export function HowTo() {
  useScene(AMBIENT);
  const steps: [string, string][] = [
    ['Get your secret', 'Everyone privately receives the same secret word — except one player. The imposter only learns the category and has to wing it.'],
    ['Give a clue', 'Take turns giving a one-word (or very short) clue. Be clear enough for your crew, vague enough that the imposter learns nothing.'],
    ['Talk it out', 'Who sounded unsure? Whose clue fits anything? Discuss, accuse, defend — and watch those faces closely.'],
    ['Vote', 'Everyone secretly votes for who they think the imposter is. Votes are revealed all at once.'],
    ['The reveal', 'The imposter is caught only if they alone get the most votes. A tie means they slip away!'],
  ];
  return (
    <div className="page scroll" style={{ animation: 'none' }}>
      <div className="content">
        <h1 className="page-title">How to Play</h1>
        <div className="grid c2">
          {steps.map(([t, d], i) => (
            <div className="panel glass row" key={t} style={{ alignItems: 'flex-start', gap: 14 }}>
              <span className="step-n">{i + 1}</span>
              <div><h3>{t}</h3><p className="muted" style={{ marginTop: 4 }}>{d}</p></div>
            </div>
          ))}
          <div className="panel glass col" style={{ background: 'var(--yellow)' }}>
            <h3>Scoring</h3>
            <div className="list">
              <div className="li"><span className="pts">+2</span><span>to the <b>imposter</b> for escaping the vote</span></div>
              <div className="li"><span className="pts">+1</span><span>to every <b>crewmate</b> who voted for an imposter when the crew wins</span></div>
              <div className="li"><span className="pts">+0</span><span>for an imposter who gets caught</span></div>
            </div>
          </div>
        </div>
        <div className="grid c2">
          <div className="panel glass col">
            <h3>Two ways to play</h3>
            <p className="muted"><b>Online:</b> one player creates a room and shares the 5-letter code. 3–15 players, each on their own device. If you join while a round is running you'll watch until the next one starts.</p>
            <p className="muted"><b>Offline:</b> one device for the whole group. Pass it around, hold the button to peek at your role, then give clues out loud.</p>
            <div className="row wrap"><Btn color="pink" onClick={() => navigate('/play/online')}>Play Online</Btn><Btn color="yellow" onClick={() => navigate('/play/offline')}>Play Offline</Btn></div>
          </div>
          <div className="panel glass col">
            <h3>Your face, your rules</h3>
            <p className="muted">Turn on <b>Live face</b> and your real face is cut out of the camera picture on your own device and worn by your Guy. Only that cut-out face is sent — directly to the players in your room — and nothing is ever recorded or stored.</p>
            <p className="muted">Prefer not to? Leave the camera off and your Guy wears a cartoon face instead. You can switch at any time.</p>
          </div>
        </div>
        <div className="panel glass col">
          <h3>Tips for sneaky Guys</h3>
          <p className="muted">Imposter: listen to the first clues before committing, echo the vibe, and never go first if you can help it. Crew: a clue that is too obvious hands the word to the imposter — and you can't use the word itself.</p>
        </div>
      </div>
    </div>
  );
}

export function Leaderboard() {
  useScene(AMBIENT);
  const profile = useStore(profileStore);
  const [tab, setTab] = useState<'global' | 'local'>('global');
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  const [err, setErr] = useState(false);
  // online rankings are switched off on the server until they can be stored durably and fairly
  const [enabled, setEnabled] = useState(true);
  const load = () => {
    setRows(null);
    setErr(false);
    fetch(apiUrl('/api/leaderboard')).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((d) => { setEnabled(d.enabled !== false); setRows(d.rows ?? []); }).catch(() => setErr(true));
  };
  useEffect(load, []);
  const local = Object.entries(profile.local).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.points - a.points || b.wins - a.wins);

  return (
    <div className="page scroll" style={{ animation: 'none' }}>
      <div className="content" style={{ maxWidth: 720 }}>
        <h1 className="page-title">Leaderboard</h1>
        <div className="panel glass col">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'global'} className={tab === 'global' ? 'on' : ''} onClick={() => { click(); setTab('global'); }}>Online · everyone</button>
            <button role="tab" aria-selected={tab === 'local'} className={tab === 'local' ? 'on' : ''} onClick={() => { click(); setTab('local'); }}>Offline · this device</button>
          </div>
          {tab === 'global' && (
            err ? <div className="empty"><b>Can't reach the leaderboard</b>You seem to be offline.<div style={{ marginTop: 12 }}><Btn size="small" onClick={load}>Try again</Btn></div></div>
              : !rows ? <div className="empty"><div className="spinner" /></div>
                : !enabled ? <div className="empty" data-testid="leaderboard-off"><b>Online rankings are coming soon</b>We'll switch them on once scores can be kept safely and fairly. Your own stats are on your Profile, and offline scores are in the other tab.</div>
                : !rows.length ? <div className="empty"><b>No scores yet</b>Be the first — play a round online.<div style={{ marginTop: 12 }}><Btn color="pink" onClick={() => navigate('/play/online')}>Play Online</Btn></div></div>
                  : (
                    <div className="list">
                      {rows.map((r, i) => (
                        <div className="li" key={i}>
                          <span className={`rank r${i + 1}`}>{i + 1}</span><ColorDot hex={colorOf(r.look.color).hex} />
                          <span className="grow"><b>{r.name}</b><div className="muted" style={{ fontSize: 12 }}>{r.rounds} rounds · {r.wins} wins · {r.imposterRounds ? Math.round((r.escapes / r.imposterRounds) * 100) : 0}% escapes</div></span>
                          <span className="pts">{r.points}</span>
                        </div>
                      ))}
                    </div>
                  )
          )}
          {tab === 'local' && (!local.length
            ? <div className="empty"><b>No offline games yet</b>Scores from pass-the-device games on this device show up here.<div style={{ marginTop: 12 }}><Btn color="yellow" onClick={() => navigate('/play/offline')}>Play Offline</Btn></div></div>
            : (
              <div className="list">
                {local.map((r, i) => (
                  <div className="li" key={r.name}>
                    <span className={`rank r${i + 1}`}>{i + 1}</span><ColorDot hex={colorOf(r.look.color).hex} />
                    <span className="grow"><b>{r.name}</b><div className="muted" style={{ fontSize: 12 }}>{r.rounds} rounds · {r.wins} wins</div></span>
                    <span className="pts">{r.points}</span>
                  </div>
                ))}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}

export function ProfilePage() {
  useScene(AMBIENT);
  const p = useStore(profileStore);
  const s = p.stats;
  const all = [...COLORS, ...PATTERNS, ...HATS, ...ACCS, ...FACES];
  const locked = all.filter((i) => !isUnlocked(i, s));
  const rate = s.imposterRounds ? `${Math.round((s.escapes / s.imposterRounds) * 100)}%` : '—';
  const invite = async () => {
    const url = `${location.origin}/`;
    try {
      if (navigator.share) await navigator.share({ title: 'IMPOSTER GUYS', text: 'Come bluff with me on IMPOSTER GUYS!', url });
      else { await navigator.clipboard.writeText(url); toast('Game link copied — send it to a friend!', 'good'); }
    } catch { /* cancelled */ }
  };
  return (
    <div className="page scroll" style={{ animation: 'none' }}>
      <div className="content">
        <h1 className="page-title">Profile</h1>
        <div className="grid c2">
          <div className="panel glass col">
            <label className="field">Username
              <input className="text" maxLength={14} value={p.name} onChange={(e) => profileStore.set({ ...p, name: e.target.value.slice(0, 14) })} />
            </label>
            <div className="row wrap">
              <ColorDot hex={colorOf(p.look.color).hex} /><span className="grow muted">{colorOf(p.look.color).name} Guy · saved on this device</span>
            </div>
            <div className="row wrap">
              <Btn color="purple" onClick={() => navigate('/characters')}>Customise</Btn>
              <Btn onClick={() => void invite()}>Invite a friend</Btn>
            </div>
          </div>
          <div className="panel glass">
            <div className="grid c3" style={{ gap: 10 }}>
              <div className="stat"><b>{s.rounds}</b><span>Rounds</span></div>
              <div className="stat"><b>{s.wins}</b><span>Wins</span></div>
              <div className="stat"><b>{s.losses}</b><span>Losses</span></div>
              <div className="stat"><b>{s.points}</b><span>Points</span></div>
              <div className="stat"><b>{rate}</b><span>Escape rate</span></div>
              <div className="stat"><b>{s.catches}</b><span>Imposters caught</span></div>
            </div>
          </div>
        </div>
        <div className="grid c2">
          <div className="panel glass col">
            <h3>Recent games</h3>
            {!p.history.length ? <div className="empty"><b>Nothing here yet</b>Your last games will appear here.</div> : (
              <div className="list">
                {p.history.slice(0, 8).map((g, i) => (
                  <div className="li" key={i}>
                    <span className={`chip ${g.me ? (g.me.won ? 'mint' : 'pink') : ''}`}>{g.me ? (g.me.won ? 'Won' : 'Lost') : 'Hosted'}</span>
                    <span className="grow"><b>{g.word}</b><div className="muted" style={{ fontSize: 12 }}>{g.mode} · {g.imposter} was the imposter and {g.caught ? 'got caught' : 'escaped'}</div></span>
                    {g.me && <span className="pts">+{g.me.points}</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="panel glass col">
            <h3>Next unlocks</h3>
            {!locked.length ? <div className="empty"><b>Everything unlocked!</b>You absolute legend.</div> : (
              <div className="list">
                {locked.slice(0, 8).map((it) => (
                  <div className="li" key={it.id + it.name}><span className="grow"><b>{it.name}</b></span><span className="chip">{it.unlock!.label}</span></div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage() {
  useScene(AMBIENT);
  const s = useStore(settingsStore);
  const set = (patch: Partial<typeof s>) => settingsStore.set({ ...s, ...patch });
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="page scroll" style={{ animation: 'none' }}>
      <div className="content" style={{ maxWidth: 640 }}>
        <h1 className="page-title">Settings</h1>
        <div className="panel glass">
          <h3>Sound</h3>
          <div className="switch"><span>Sound effects</span><Toggle on={s.sfx} onChange={(v) => set({ sfx: v })} label="Sound effects" /></div>
          <div className="switch"><span>Music</span><Toggle on={s.music} onChange={(v) => set({ music: v })} label="Music" /></div>
          <div className="switch"><span>Volume</span><input type="range" min={0} max={1} step={0.05} value={s.volume} aria-label="Volume" onChange={(e) => set({ volume: Number(e.target.value) })} /></div>
        </div>
        <div className="panel glass col">
          <h3>Camera</h3>
          <CameraRow />
          <div className="switch"><span>Turn live face on automatically when I enter a room<div className="muted" style={{ fontSize: 12 }}>Your browser will still ask for permission the first time.</div></span><Toggle on={s.camAuto} onChange={(v) => set({ camAuto: v })} label="Auto camera" /></div>
        </div>
        <div className="panel glass">
          <h3>Graphics</h3>
          <div className="switch"><span>Quality<div className="muted" style={{ fontSize: 12 }}>Low turns off shadows and high-resolution rendering for older devices.</div></span>
            <div className="tabs" style={{ minWidth: 210 }}>
              {(['low', 'auto', 'high'] as const).map((q) => <button key={q} className={s.quality === q ? 'on' : ''} onClick={() => { click(); set({ quality: q }); }}>{q[0].toUpperCase() + q.slice(1)}</button>)}
            </div>
          </div>
          <div className="switch"><span>Reduce camera motion</span><Toggle on={s.reducedMotion} onChange={(v) => set({ reducedMotion: v })} label="Reduce motion" /></div>
        </div>
        <div className="panel glass col">
          <h3>Data</h3>
          <p className="muted">Your profile, stats and unlocks live only in this browser.</p>
          {!confirm ? <div><Btn onClick={() => setConfirm(true)}>Reset my profile…</Btn></div> : (
            <div className="row wrap">
              <Btn color="pink" onClick={() => { localStorage.removeItem('ig.profile'); location.href = '/'; }}>Yes, erase everything</Btn>
              <Btn onClick={() => setConfirm(false)}>Cancel</Btn>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
