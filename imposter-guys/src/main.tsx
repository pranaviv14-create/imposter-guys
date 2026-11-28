import '@fontsource/titan-one';
import '@fontsource-variable/nunito';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { wakeServer } from './lib/net';
import './styles.css';

wakeServer(); // start waking a sleeping free server right away, in parallel with everything else
createRoot(document.getElementById('root')!).render(<App />);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
