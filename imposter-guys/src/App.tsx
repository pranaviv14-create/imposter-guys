import { useEffect, useRef, useState } from 'react';
import { Nav, Toasts } from './components/ui';
import { sound } from './lib/audio';
import { useRoute } from './lib/router';
import { setStage } from './lib/stage';
import { Characters } from './pages/Characters';
import { Home } from './pages/Home';
import { HowTo, Leaderboard, ProfilePage, SettingsPage } from './pages/Info';
import { Offline } from './pages/Offline';
import { OnlineSetup, PlayMenu } from './pages/Play';
import { Room } from './pages/Room';
import { Stage } from './three/Stage';

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [webgl, setWebgl] = useState(true);
  const { path } = useRoute();

  useEffect(() => {
    let stage: Stage | null = null;
    try {
      stage = new Stage(canvas.current!, labels.current!);
      stage.onBoing = () => sound.play('pop');
      setStage(stage);
    } catch (e) {
      console.error('WebGL unavailable', e);
      setWebgl(false);
    }
    const unlock = () => sound.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => { setStage(null); stage?.dispose(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);

  const inGame = path.startsWith('/room/') || path === '/play/offline';
  let page;
  if (path === '/') page = <Home />;
  else if (path === '/play') page = <PlayMenu />;
  else if (path === '/play/online') page = <OnlineSetup />;
  else if (path === '/play/offline') page = <Offline />;
  else if (path.startsWith('/room/')) page = <Room code={path.split('/')[2].toUpperCase()} />;
  else if (path === '/characters') page = <Characters />;
  else if (path === '/how') page = <HowTo />;
  else if (path === '/leaderboard') page = <Leaderboard />;
  else if (path === '/profile') page = <ProfilePage />;
  else if (path === '/settings') page = <SettingsPage />;
  else page = <Home />;

  return (
    <>
      {webgl ? <canvas id="stage" ref={canvas} tabIndex={-1} aria-hidden /> : <div className="no-webgl" />}
      <div id="stage-labels" ref={labels} />
      <div className="app">
        {!inGame && <Nav />}
        <main className="page" key={path} style={{ display: 'flex' }}>{page}</main>
      </div>
      <Toasts />
    </>
  );
}
