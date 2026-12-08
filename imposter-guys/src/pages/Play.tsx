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
  const [tab, setTab] = useState<'home' | 'create' | 'join'>(query.get('join') ? 'join' : 'home');
  const [code, setCode] = useState((query.get('join') ?? '').toUpperCase().slice(0, 5));
  const [busy, setBusy] = useState(false);
  /** the server says Play Now (public matchmaking) is open */
  const [playNow, setPlayNow] = useState(false);
  const [instantPublic, setInstantPublic] = useState(false);
  const camOn = face.state === 'on';
  useEffect(() => {
    let live = true;
    fetch(apiUrl('/api/health'), { cache: 'no-store' }).then((r) => r.json()).then((b) => { if (live) { setPlayNow(b?.matchmaking === true); setInstantPublic(b?.instantPublic === true); } }).catch(() => {});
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
  const enter = (action: 'create' | 'join', listed = false, roomCode?: string, autoJoin = false) => {
    if (!nameOk || busy) return;
    if (listed) { faceCam.stop(); mic.stop(); }
    setBusy(true);
    net.connect(action, roomCode, { listed, autoJoin });
  };
  const quickPlay = async () => {
    if (!nameOk || busy) return;
    if (instantPublic) { enter('create', true, undefined, true); return; }
    // Older deployed servers expose their public lobby list instead of atomic seating.
    faceCam.stop(); mic.stop(); setBusy(true);
    try {
      const response = await fetch(apiUrl('/api/rooms'), { cache: 'no-store' });
      const list = response.ok ? (await response.json()).rooms : [];
      const open = list?.find((room: {status: string; players: number; max: number}) => room.status === 'lobby' && room.players < room.max);
      net.connect(open ? 'join' : 'create', open?.code, { listed: true, autoJoin: true });
    } catch { net.connect('create', undefined, { listed: true, autoJoin: true }); }
  };

  return (
    <div className="split">
      <form className="panel glass side col" onSubmit={e => {
        e.preventDefault();
        if (tab === 'join' && code.length === 5) enter('join', false, code);
      }}>
        <div className="row">
          {tab !== 'home' && <button type="button" className="icon-btn small" aria-label="Back" disabled={busy} onClick={() => setTab('home')}>←</button>}
          <h2>{tab === 'home' ? 'Play Online' : tab === 'create' ? 'Create room' : 'Join with code'}</h2>
        </div>
        <div className="row">
          <ColorDot hex={c.hex} />
          <input id="name" className="text grow" aria-label="Display name" maxLength={14} value={profile.name} placeholder="Your name" autoComplete="nickname" onChange={e => profileStore.set({ ...profile, name: e.target.value.slice(0, 14) })} />
          {tab === 'home' && <Btn size="small" onClick={() => navigate('/characters?back=online')}>Style</Btn>}
        </div>
        {tab === 'home' && <>
          {playNow && <Btn color="mint" size="big" block id="play-now" disabled={busy || !nameOk} onClick={quickPlay}>Play Now</Btn>}
          <div className="online-actions">
            <Btn color="pink" id="go" disabled={busy || !nameOk} onClick={() => setTab('create')}>Create room</Btn>
            <Btn id="tab-join" disabled={busy} onClick={() => setTab('join')}>Join with code</Btn>
          </div>
          <CameraRow compact />
        </>}
        {tab === 'create' && <div className="online-actions">
          <Btn id="vis-private" disabled={busy || !nameOk} onClick={() => enter('create')}>Private</Btn>
          {playNow && <Btn color="blue" id="vis-public" disabled={busy || !nameOk} onClick={() => enter('create', true)}>Public</Btn>}
        </div>}
        {tab === 'join' && <>
          <label className="field">Room code<input id="code" className="text code" value={code} maxLength={5} placeholder="ABCDE" onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} /></label>
          <Btn id="go" type="submit" color="pink" disabled={busy || !nameOk || code.length !== 5}>Join room</Btn>
        </>}
        {busy && <ConnectWait text="Connecting…" />}
        {netState.status === 'error' && <p role="alert">{netState.error}</p>}
      </form>
    </div>
  );
}
