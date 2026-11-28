import { createStore, useStore } from './store';

const pathStore = createStore(location.pathname + location.search);
window.addEventListener('popstate', () => pathStore.set(location.pathname + location.search));

export function navigate(to: string, replace = false) {
  if (to === location.pathname + location.search) return;
  if (replace) history.replaceState(null, '', to); else history.pushState(null, '', to);
  pathStore.set(to);
  window.scrollTo(0, 0);
}
export function useRoute(): { path: string; query: URLSearchParams } {
  const full = useStore(pathStore);
  const [path, q = ''] = full.split('?');
  return { path: path.replace(/\/+$/, '') || '/', query: new URLSearchParams(q) };
}
