import { useEffect, useMemo, useRef, useState } from 'react';
import type { Look } from '../../shared/types';
import { Btn, Icon, Logo, toggleCamera } from '../components/ui';
import { faceStore } from '../lib/face';
import { navigate } from '../lib/router';
import { useScene } from '../lib/stage';
import { profileStore, useStore } from '../lib/store';
import type { SceneSpec } from '../three/Stage';

const CREW: { look: Look; anim: 'wave' | 'dance' | 'think' | 'sus' }[] = [
  { look: { color: 'sky', pattern: 'stripes', hat: 'propeller', acc: 'none', face: 'cheeky' }, anim: 'wave' },
  { look: { color: 'lemon', pattern: 'overalls', hat: 'party', acc: 'balloon', face: 'classic' }, anim: 'dance' },
  { look: { color: 'mint', pattern: 'dots', hat: 'chef', acc: 'scarf', face: 'sleepy' }, anim: 'think' },
  { look: { color: 'grape', pattern: 'zigzag', hat: 'tophat', acc: 'bowtie', face: 'classic' }, anim: 'sus' },
];

export function Home() {
  const profile = useStore(profileStore);
  const face = useStore(faceStore);
  const camOn = face.state === 'on';

  // Phones: fit the 3D crew into the free space between the title and the buttons,
  // whatever the screen (or in-app browser) height is.
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ top: number; bottom: number } | null>(null);
  useEffect(() => {
    const measure = () => {
      const a = top.current?.getBoundingClientRect();
      const b = bottom.current?.getBoundingClientRect();
      if (innerWidth > 760 || !a || !b || !b.top) { setFit(null); return; }
      const r = (v: number) => Math.round((v / innerHeight) * 1000) / 1000;
      const next = { top: r(a.bottom + 6), bottom: r(b.top - 16) };
      setFit((f) => (f && f.top === next.top && f.bottom === next.bottom ? f : next));
    };
    // re-measure whenever anything moves: first layout, web fonts arriving, rotation, browser bars
    measure();
    const ro = new ResizeObserver(measure);
    if (top.current) ro.observe(top.current);
    if (bottom.current) ro.observe(bottom.current);
    ro.observe(document.documentElement);
    void document.fonts?.ready.then(measure);
    const t = [setTimeout(measure, 400), setTimeout(measure, 1500)];
    addEventListener('resize', measure);
    return () => { t.forEach(clearTimeout); ro.disconnect(); removeEventListener('resize', measure); };
  }, []);

  const scene = useMemo<SceneSpec>(() => ({
    mode: 'home',
    // phones: the crew fills exactly the strip between the title and the buttons
    frame: { wide: [0.72, 0.57], tall: [0.5, fit ? fit.top + (fit.bottom - fit.top) * 0.5 : 0.47] },
    box: fit ?? undefined,
    actors: [
      { id: 'me', look: profile.look, face: camOn ? 'local' : null, anim: camOn ? 'wave' : 'idle' },
      ...CREW.map((c, i) => ({ id: `home${i}`, look: c.look, anim: c.anim })),
    ],
  }), [profile.look, camOn, fit]);
  useScene(scene);

  return (
    <div className="home">
      <div className="hero">
        <div className="logo-wrap" ref={top}>
          <h1 style={{ lineHeight: 0 }}><Logo /></h1>
          <p className="tagline">LOOK CUTE. BLUFF SMART. DON'T GET CAUGHT.</p>
        </div>
        <div className="bottom col" style={{ gap: 14 }} ref={bottom}>
          <div className="cta">
            <Btn color="pink" size="big" id="play-online" onClick={() => navigate('/play/online')}>{Icon.globe} Play Online</Btn>
            <Btn color="yellow" size="big" id="play-offline" onClick={() => navigate('/play/offline')}>{Icon.phone} Play Offline</Btn>
          </div>
        </div>
      </div>
      <div />
      <div className="face-demo pe">
        <Btn color={camOn ? 'mint' : 'purple'} id="try-face" onClick={() => void toggleCamera(!camOn)} disabled={face.state === 'starting'}>
          {camOn ? Icon.cam : Icon.camOff}
          <span>{camOn ? 'Your face is live!' : face.state === 'starting' ? 'Starting camera…' : 'Put MY face on a Guy'}</span>
        </Btn>
      </div>
    </div>
  );
}
