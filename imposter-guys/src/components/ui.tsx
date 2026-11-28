import { useEffect, useRef, useState, type ReactNode } from 'react';
import { sound } from '../lib/audio';
import { faceCam, faceStore } from '../lib/face';
import { navigate, useRoute } from '../lib/router';
import { serverStore } from '../lib/net';
import { settingsStore, toast, toastStore, useStore } from '../lib/store';

export const Icon = {
  sound: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" /><path d="M17 8.5a5 5 0 010 7M19.5 6a8.5 8.5 0 010 12" /></svg>,
  mute: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" /><path d="M17 9l5 6M22 9l-5 6" /></svg>,
  cam: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="6" width="13" height="12" rx="3" fill="currentColor" /><path d="M15.5 10.5l6-3v9l-6-3" fill="currentColor" /></svg>,
  camOff: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="6" width="13" height="12" rx="3" /><path d="M15.5 10.5l6-3v9l-6-3M3 3l18 18" /></svg>,
  menu: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>,
  close: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>,
  copy: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="8" width="12" height="12" rx="3" /><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" /></svg>,
  share: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V4M8 8l4-4 4 4M5 13v5a2 2 0 002 2h10a2 2 0 002-2v-5" /></svg>,
  exit: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10 4H6a2 2 0 00-2 2v12a2 2 0 002 2h4M15 8l4 4-4 4M19 12H9" /></svg>,
  chat: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6a3 3 0 013-3h10a3 3 0 013 3v7a3 3 0 01-3 3h-5l-5 4v-4a3 3 0 01-3-3V6z" /></svg>,
  globe: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" /></svg>,
  phone: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="6.5" y="2.5" width="11" height="19" rx="3" /><path d="M10.5 18h3" /></svg>,
  dice: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" /><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /></svg>,
  lock: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><rect x="5" y="10.5" width="14" height="10" rx="3" fill="currentColor" /><path d="M8 10.5V8a4 4 0 018 0v2.5" /></svg>,
};

export function Logo({ small }: { small?: boolean }) {
  const bean = (
    <svg className="bean" viewBox="0 0 72 82" aria-hidden>
      <path d="M36 4C16 4 6 20 6 42v14c0 14 11 22 30 22s30-8 30-22V42C66 20 56 4 36 4z" fill="#ff4f9a" stroke="#2b1b4e" strokeWidth="7" />
      <ellipse cx="36" cy="40" rx="19" ry="17" fill="#fff7e8" stroke="#2b1b4e" strokeWidth="5" />
      <circle cx="29" cy="38" r="4" fill="#2b1b4e" /><circle cx="43" cy="38" r="4" fill="#2b1b4e" />
      <path d="M29 47q7 6 14 0" fill="none" stroke="#2b1b4e" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
  return (
    <span className={`logo${small ? ' small' : ''}`} role="img" aria-label="IMPOSTER GUYS">
      <span className="l1" aria-hidden>IMP{bean}STER</span>
      <span className="l2" aria-hidden>GUYS</span>
    </span>
  );
}

/** Plays the click blip and makes sure audio is unlocked on first interaction. */
export function click() { sound.unlock(); sound.play('click'); }

export function Btn(props: { children: ReactNode; onClick?: () => void; color?: string; size?: 'big' | 'small'; block?: boolean; disabled?: boolean; type?: 'submit' | 'button'; id?: string; title?: string }) {
  return (
    <button
      id={props.id} title={props.title} type={props.type ?? 'button'} disabled={props.disabled}
      className={`btn ${props.color ?? ''} ${props.size ?? ''} ${props.block ? 'block' : ''}`}
      onClick={() => { click(); props.onClick?.(); }}
    >{props.children}</button>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle${on ? ' on' : ''}`} onClick={() => { click(); onChange(!on); }} />;
}

const LINKS: [string, string][] = [['/', 'Home'], ['/play', 'Play'], ['/characters', 'Characters'], ['/how', 'How to Play'], ['/leaderboard', 'Leaderboard'], ['/profile', 'Profile'], ['/settings', 'Settings']];

export function SoundButton() {
  const s = useStore(settingsStore);
  const on = s.sfx || s.music;
  return (
    <button className={`icon-btn${on ? '' : ' off'}`} aria-label={on ? 'Mute sound' : 'Unmute sound'} title={on ? 'Mute' : 'Unmute'}
      onClick={() => { sound.unlock(); settingsStore.set({ ...s, sfx: !on, music: !on }); }}>
      {on ? Icon.sound : Icon.mute}
    </button>
  );
}

export function Nav() {
  const { path } = useRoute();
  const [open, setOpen] = useState(false);
  const active = (to: string) => (to === '/' ? path === '/' : path.startsWith(to));
  const go = (to: string) => { click(); setOpen(false); navigate(to); };
  return (
    <nav className="nav" aria-label="Main">
      <button className="brand" onClick={() => go('/')} aria-label="IMPOSTER GUYS home">{path !== '/' && <Logo small />}</button>
      <div className="links">
        {LINKS.map(([to, label]) => <button key={to} className={`link${active(to) ? ' on' : ''}`} onClick={() => go(to)}>{label}</button>)}
      </div>
      <button className="icon-btn burger" aria-label="Menu" onClick={() => { click(); setOpen(true); }}>{Icon.menu}</button>
      <span className="icon-btn-wrap" style={{ marginLeft: 6, pointerEvents: 'auto' }}><SoundButton /></span>
      {open && (
        <div className="menu-sheet" role="dialog" aria-label="Menu" onClick={() => setOpen(false)}>
          {LINKS.map(([to, label]) => <button key={to} className={`link${active(to) ? ' on' : ''}`} onClick={() => go(to)}>{label}</button>)}
          <button className="icon-btn" aria-label="Close menu" style={{ marginTop: 12 }}>{Icon.close}</button>
        </div>
      )}
    </nav>
  );
}

export function Toasts() {
  const list = useStore(toastStore);
  return <div className="toasts" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}</div>;
}

/** Seconds left until a server deadline, corrected for clock skew. */
export function useCountdown(deadline: number | null, skew = 0): number | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const id = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  return Math.max(0, Math.ceil((deadline - (Date.now() + skew)) / 1000));
}

export function Timer({ left, total }: { left: number | null; total: number }) {
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (left !== null && left <= 5 && left > 0 && last.current !== left) sound.play('tick');
    last.current = left;
  }, [left]);
  if (left === null) return null;
  return (
    <div className={`timer${left <= 5 ? ' low' : ''}`} style={{ ['--p' as string]: Math.min(1, left / Math.max(1, total)) }} role="timer" aria-label={`${left} seconds left`}>
      <span>{left}</span>
    </div>
  );
}

const CAM_TEXT: Record<string, string> = {
  off: 'Off — your Guy wears its cartoon face.',
  starting: 'Asking for camera permission…',
  denied: 'Permission declined. Allow the camera in your browser to use this — the cartoon face is used meanwhile.',
  unsupported: 'No camera available here — the cartoon face is used instead.',
  error: 'The camera could not start — the cartoon face is used instead.',
};

export async function toggleCamera(wantOn: boolean) {
  if (!wantOn) { faceCam.stop(); return; }
  const ok = await faceCam.start();
  if (!ok) toast(faceStore.get().message ?? 'Camera unavailable', 'error');
}

/** The camera on/off control with honest status text. */
export function CameraRow({ compact }: { compact?: boolean }) {
  const f = useStore(faceStore);
  const on = f.state === 'on' || f.state === 'starting';
  const text = f.state === 'on'
    ? f.tracking ? (f.mode === 'track' ? 'Live! Your real face is on your Guy.' : 'Live (basic mode: centre your face in the picture).') : 'Camera on — looking for your face…'
    : CAM_TEXT[f.state];
  return (
    <div className="cam-row">
      <div className="grow">
        <div style={{ fontWeight: 900 }}>Live face</div>
        {!compact && <div className="muted" data-testid="cam-status">{text}</div>}
        {!compact && <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>Only your cut-out face is shared with your room. Nothing is recorded.</div>}
      </div>
      <Toggle on={on} onChange={(v) => void toggleCamera(v)} label="Live face camera" />
    </div>
  );
}

export function CamButton() {
  const f = useStore(faceStore);
  const on = f.state === 'on' || f.state === 'starting';
  return (
    <button className={`icon-btn${on ? '' : ' off'}`} aria-label={on ? 'Turn camera off' : 'Turn camera on'} title={on ? 'Camera on' : 'Camera off'} aria-pressed={on}
      onClick={() => { click(); void toggleCamera(!on); }}>{on ? Icon.cam : Icon.camOff}</button>
  );
}

/** Shown while connecting: explains a slow first connection instead of an endless spinner. */
export function ConnectWait({ text }: { text: string }) {
  const srv = useStore(serverStore);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const secs = Math.round((Date.now() - srv.since) / 1000);
  return srv.state === 'waking' ? (
    <><p>Waking up the game server… {secs}s</p><p className="muted">It sleeps when nobody is playing. The first game after a break takes up to a minute — after that it's instant.</p></>
  ) : <p>{text}</p>;
}

export function ColorDot({ hex }: { hex: string }) { return <span className="dot" style={{ background: hex }} />; }
