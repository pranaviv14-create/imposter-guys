import { useMemo, useState } from 'react';
import { ACCS, COLORS, FACES, HATS, PATTERNS, isUnlocked, randomLook, type Item } from '../../shared/cosmetics';
import type { Look } from '../../shared/types';
import { Btn, CameraRow, Icon, click } from '../components/ui';
import { faceStore } from '../lib/face';
import { net, netStore } from '../lib/net';
import { navigate, useRoute } from '../lib/router';
import { getStage, useScene } from '../lib/stage';
import { profileStore, toast, useStore } from '../lib/store';
import type { SceneSpec } from '../three/Stage';
import { thumb } from '../three/thumbs';

type Tab = 'color' | 'pattern' | 'hat' | 'acc' | 'face';
const TABS: [Tab, string][] = [['color', 'Colour'], ['pattern', 'Outfit'], ['hat', 'Hat'], ['acc', 'Extras'], ['face', 'Face']];

export function Characters() {
  const profile = useStore(profileStore);
  const face = useStore(faceStore);
  const { query } = useRoute();
  const [tab, setTab] = useState<Tab>('color');
  const camOn = face.state === 'on';
  const look = profile.look;

  const scene = useMemo<SceneSpec>(() => ({
    mode: 'solo', frame: { wide: [0.33, 0.52], tall: [0.5, 0.28] },
    actors: [{ id: 'me', look, face: camOn && tab !== 'face' ? 'local' : camOn ? 'local' : null, anim: 'idle' }],
  }), [look, camOn, tab]);
  useScene(scene);

  const set = (patch: Partial<Look>) => {
    const next = { ...look, ...patch };
    profileStore.set({ ...profile, look: next });
    getStage()?.hop('me');
    if (netStore.get().status === 'online') net.send({ t: 'look', look: next });
  };

  const lists: Record<Tab, Item[]> = { color: COLORS, pattern: PATTERNS, hat: HATS, acc: ACCS, face: FACES };
  const items = lists[tab];
  const unlockedCount = [...COLORS, ...PATTERNS, ...HATS, ...ACCS, ...FACES].filter((i) => isUnlocked(i, profile.stats)).length;
  const total = COLORS.length + PATTERNS.length + HATS.length + ACCS.length + FACES.length;
  const back = query.get('back');

  return (
    <div className="custom">
      <div className="chip ghost hint-drag pe">Drag your Guy to spin it · tap for a hop</div>
      <div className="side">
        <div className="panel glass">
          <div className="row">
            <div className="grow">
              <h2>Your Guy</h2>
              <p className="muted">{unlockedCount}/{total} items unlocked</p>
            </div>
            <Btn size="small" color="yellow" title="Random look" onClick={() => set(randomLook())}>{Icon.dice} Surprise me</Btn>
            {back && <Btn size="small" color="pink" onClick={() => navigate(back === 'online' ? '/play/online' : `/room/${back}`)}>Done</Btn>}
          </div>
          <div className="tabs" role="tablist">
            {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { click(); setTab(id); }}>{label}</button>)}
          </div>
          {tab === 'face' && <CameraRow />}
          <div className="tiles" role="listbox" aria-label={tab}>
            {items.map((it) => {
              const open = isUnlocked(it, profile.stats);
              const on = look[tab] === it.id;
              const preview: Look = { ...look, [tab]: it.id };
              return (
                <button key={it.id} role="option" aria-selected={on} className={`tile${on ? ' on' : ''}${open ? '' : ' locked'}`}
                  onClick={() => { click(); if (open) set({ [tab]: it.id }); else toast(`Locked — ${it.unlock!.label.toLowerCase()} to unlock ${it.name}.`); }}>
                  {tab === 'color'
                    ? <span className="sw" style={{ background: (it as (typeof COLORS)[number]).hex, opacity: open ? 1 : 0.45 }} />
                    : <img className="glyph" alt="" src={thumb(tab, preview)} style={{ opacity: open ? 1 : 0.4 }} />}
                  <span>{it.name}</span>
                  {!open && <span className="lock">{it.unlock!.label}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
