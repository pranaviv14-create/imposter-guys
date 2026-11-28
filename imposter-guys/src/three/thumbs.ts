import * as THREE from 'three';
import type { Look } from '../../shared/types';
import { Character } from './Character';

/** Renders small 3D previews of cosmetics (real geometry, not icons) and caches them as data URLs. */
const cache = new Map<string, string>();
let rig: { r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; ch: Character } | null = null;
let disposeTimer = 0;

function ensure() {
  if (rig) return rig;
  const canvas = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(144, 144, false);
  r.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#ffc4dd', 2.2));
  const sun = new THREE.DirectionalLight('#fff', 2.2);
  sun.position.set(3, 5, 6);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  const ch = new Character({ color: 'sky', pattern: 'plain', hat: 'none', acc: 'none', face: 'classic' });
  scene.add(ch.root);
  rig = { r, scene, cam, ch };
  return rig;
}

export type ThumbKind = 'pattern' | 'hat' | 'acc' | 'face';

export function thumb(kind: ThumbKind, look: Look): string {
  const key = `${kind}|${JSON.stringify(look)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const { r, scene, cam, ch } = ensure();
    ch.setLook(look);
    ch.root.rotation.y = kind === 'acc' && ['backpack', 'cape', 'wings'].includes(look.acc) ? 2.5 : kind === 'face' ? 0 : 0.45;
    for (let i = 0; i < 3; i++) ch.update(0.2);
    if (kind === 'hat') { cam.position.set(0, 1.95, 3.4); cam.lookAt(0, 1.55, 0); }
    else if (kind === 'face') { cam.position.set(0, 1.25, 2.9); cam.lookAt(0, 1.2, 0); }
    else if (kind === 'acc' && look.acc === 'balloon') { cam.position.set(-0.3, 1.5, 6.2); cam.lookAt(-0.3, 1.3, 0); }
    else { cam.position.set(0, 1.1, 5.0); cam.lookAt(0, 0.9, 0); }
    r.render(scene, cam);
    const url = r.domElement.toDataURL('image/png');
    cache.set(key, url);
    clearTimeout(disposeTimer);
    disposeTimer = window.setTimeout(() => { rig?.r.dispose(); rig?.r.forceContextLoss(); rig = null; }, 4000);
    return url;
  } catch {
    return '';
  }
}
