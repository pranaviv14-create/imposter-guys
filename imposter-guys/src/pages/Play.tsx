import { useEffect, useMemo, useState } from 'react';
import { colorOf } from '../../shared/cosmetics';
import { Btn, CameraRow, ColorDot, ConnectWait, Icon, click } from '../components/ui';
import { faceCam, faceStore } from '../lib/face';
import { mic } from '../lib/voice';
import { apiUrl, net, netStore, savedRoomCode } from '../lib/net';
import { navigate, useRoute } from '../lib/router';
import { useScene } from '../lib/stage';
import { profileStore, settingsStore, useStore } from '../lib/store';
import type { SceneSpec } from '../three/Stage';

const AMBIENT_CAST: SceneSpec['actors'] = [
  { id: 'amb0', look: { color: 'tangerine', pattern: 'belly', hat: 'sprout', acc: 'backpack', face: 'classic' }, anim: 'dance' },
  { id: 'amb1', look: { color: 'lagoon', pattern: 'stripes', hat: 'headphones', acc: 'none', face: 'cheeky' }, anim: 'wave' },
  { id: 'amb2', look: { color: 'cherry', pattern: 'dots', hat: 'flower', acc: 'scarf', face: 'sleepy' }, anim: 'think' },
  { id: 'amb3', look: { color: 'cream', pattern: 'overalls', hat: 'party', acc: 'balloon', face: 'classic' }, anim: 'celebrate' },
];
export const AMBIENT: SceneSpec = { mode: 'ambient', actors: AMBIENT_CAST };

export function PlayMenu() {
  useScene(AMBIENT);
  const resume = savedRoomCode();
  return (
    <div className="mode-cards">
      <button className="panel mode-card" id="mode-online" onClick={() => { click(); navigate('/play/online'); }}>
        <span className="ico" style={{ background: 'var(--pink)', color: '#fff' }}>{Icon.globe}</span>
        <span className="col" style={{ gap: 6 }}>
          <h2>Play Online</h2>
          <span className="muted">Create a room, share the code, and bluff your friends from anywhere — with your live face on your Guy.</span>
          <span className="row wrap more"><span className="chip">3–15 players</span><span className="chip">Room codes</span><span className="chip">Live faces</span></span>
        </span>
      </button>
      <button className="panel mode-card" id="mode-offline" onClick={() => { click(); navigate('/play/offline'); }}>
        <span className="ico" style={{ background: 'var(--yellow)' }}>{Icon.phone}</span>
        <span className="col" style={{ gap: 6 }}>
          <h2>Play Offline</h2>
          <span className="muted">One device, everyone in the same room. Pass it round, peek at your secret role, then talk it out.</span>
          <span className="row wrap more"><span className="chip">Pass the device</span><span className="chip">No internet</span><span className="chip">No camera needed</span></span>
        </span>
      </button>
      {resume && (
        <div style={{ gridColumn: '1 / -1', textAlign: 'center' }}>
          <Btn color="mint" onClick={() => navigate(`/room/${resume}`)}>Rejoin room {resume}</Btn>
        </div>
      )}
    </div>
  );
}

export function OnlineSetup() {
  const { query } = useRoute();
  const profile = useStore(profileStore);
  const face = useStore(faceStore);
  const netState = useStore(netStore);
  const [tab, setTab] = useState<'create' | 'join'>(query.get('join') ? 'join' : 'create');
  const [code, setCode] = useState((query.get('join') ?? '').toUpperCase().slice(0, 5));
  const [busy, setBusy] = useState(false);
  /** the server says Play Now (public matchmaking) is open */
  const [playNow, setPlayNow] = useState(false);
  const camOn = face.state === 'on';
  useEffect(() => {
    let live = true;
    fetch(apiUrl('/api/health'), { cache: 'no-store' }).then((r) => r.json()).then((b) => { if (live) setPlayNow(b?.matchmaking === true); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const c = colorOf(profile.look.color);

  const scene = useMemo<SceneSpec>(() => ({
    mode: 'solo', frame: { wide: [0.68, 0.52], tall: [0.5, 0.27] },
    actors: [{ id: 'me', look: profile.look, face: camOn ? 'local' : null, anim: 'idle' }],
  }), [profile.look, camOn]);
  useScene(scene);

  // once the server lets us in, move to the room
  useEffect(() => {
    if (!busy) return;
    if (netState.status === 'online' && netState.state) {
      settingsStore.set({ ...settingsStore.get(), camAuto: camOn });
      navigate(`/room/${netState.state.code}`);
    }
    if (netState.status === 'error') setBusy(false);
  }, [netState, busy, camOn]);

  const nameOk = profile.name.trim().length >= 1;
  const go = () => {
    if (!nameOk || busy) return;
    setBusy(true);
    net.connect(tab, tab === 'join' ? code : undefined);
  };
  const queue = () => {
    if (!nameOk || busy) return; // a second click while waiting does nothing (the server also keeps one entry per tab)
    click();
    // strangers' rooms start with camera and mic off, even if the preview here was on
    faceCam.stop();
    mic.stop();
    setBusy(true);
    net.connect('queue');
  };
  const cancelQueue = () => { click(); net.leave(); setBusy(false); };
  // leaving the page (tab closed, back button, another page) while waiting cancels at once;
  // without this the server only notices at its next heartbeat (about 10-20 s behind a proxy)
  useEffect(() => {
    const bail = () => { if (netStore.get().status === 'queued') net.leave(); };
    window.addEventListener('pagehide', bail);
    return () => { window.removeEventListener('pagehide', bail); bail(); };
  }, []);
  const waiting = busy && netState.status === 'queued';

  return (
    <div className="split">
      <form className="panel glass side col" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <div>
          <h2>Play Online</h2>
          <p className="muted">Pick a name, check your Guy, and jump into a room.</p>
        </div>
        <label className="field">Display name
          <input className="text" id="name" maxLength={14} value={profile.name} placeholder="Your name" autoComplete="nickname"
            onChange={(e) => profileStore.set({ ...profile, name: e.target.value.slice(0, 14) })} />
        </label>
        <div className="cam-row">
          <ColorDot hex={c.hex} />
          <div className="grow"><div style={{ fontWeight: 900 }}>Your Guy</div><div className="muted">{c.name} · drag to spin</div></div>
          <Btn size="small" onClick={() => navigate('/characters?back=online')}>Customise</Btn>
        </div>
        <CameraRow />
        {playNow && (
          <div className="col" data-testid="play-now">
            {waiting ? (
              <div className="chip" role="status" data-testid="queue-status" style={{ whiteSpace: 'normal', borderRadius: 14 }}>
                Finding players… {netState.queue?.waiting ?? 1} of {netState.queue?.size ?? '?'} ready. Your camera and mic stay off.
              </div>
            ) : (
              <p className="muted fine">Play Now puts you in a room with other players. Camera and mic stay off until you turn them on.</p>
            )}
            {waiting
              ? <Btn block id="cancel-queue" onClick={cancelQueue}>Cancel</Btn>
              : <Btn color="mint" size="big" block id="play-now" disabled={busy || !nameOk} onClick={queue}>Play Now</Btn>}
            <div className="muted center fine">or play with friends</div>
          </div>
        )}
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'create'} className={tab === 'create' ? 'on' : ''} onClick={() => { click(); setTab('create'); }}>Create room</button>
          <button type="button" role="tab" aria-selected={tab === 'join'} className={tab === 'join' ? 'on' : ''} id="tab-join" onClick={() => { click(); setTab('join'); }}>Join with code</button>
        </div>
        {tab === 'join' && (
          <label className="field">Room code
            <input className="text code" id="code" value={code} maxLength={5} placeholder="ABCDE" autoCapitalize="characters" autoComplete="off" spellCheck={false}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5))} />
          </label>
        )}
        {busy && netState.status !== 'error' && !waiting && <div className="muted center"><ConnectWait text="" /></div>}
        {netState.status === 'error' && <div className="chip pink" role="alert" style={{ whiteSpace: 'normal', borderRadius: 14 }}>{netState.error}</div>}
        <Btn color="pink" size="big" block type="submit" id="go" disabled={busy || !nameOk || (tab === 'join' && code.length !== 5)}>
          {busy ? 'Connecting…' : tab === 'create' ? 'Create room' : 'Join room'}
        </Btn>
      </form>
    </div>
  );
}
