import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { colorOf } from '../../shared/cosmetics';
import type { Look } from '../../shared/types';
import { drawDefaultFace, makeFaceMaterial, type Expr, type FaceMaterial } from './faceTex';

export type Anim = 'idle' | 'walk' | 'wave' | 'talk' | 'think' | 'nervous' | 'sus' | 'point' | 'celebrate' | 'defeat' | 'shock' | 'dance';

const INK = '#2b1b4e';
const Z_SQUASH = 0.92;

// ------------------------------------------------------------------ body profile
// The bean silhouette: a hand-tuned spline revolved around Y. Everything that has to sit
// on the body (face surface, caps, scarves) samples this same profile so it fits exactly.
const PROFILE = new THREE.SplineCurve(
  [
    [0.001, 0], [0.2, 0.012], [0.36, 0.07], [0.46, 0.2], [0.5, 0.4], [0.492, 0.62], [0.468, 0.85],
    [0.43, 1.05], [0.36, 1.22], [0.25, 1.34], [0.12, 1.405], [0.001, 1.42],
  ].map(([r, y]) => new THREE.Vector2(r, y)),
).getPoints(56);

export function radiusAt(y: number): number {
  for (let i = 1; i < PROFILE.length; i++) {
    const a = PROFILE[i - 1];
    const b = PROFILE[i];
    if (y <= b.y) return a.x + ((b.x - a.x) * (y - a.y)) / Math.max(1e-5, b.y - a.y);
  }
  return 0.001;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function cached<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geoCache.get(key);
  if (!g) { g = make(); geoCache.set(key, g); }
  return g as T;
}

const bodyGeo = () => cached('body', () => {
  const g = new THREE.LatheGeometry(PROFILE, 56, Math.PI); // seam at the back, u=0.5 is the front
  g.scale(1, 1, Z_SQUASH);
  g.computeVertexNormals();
  return g;
});

/** A fitted shell made from the top of the body profile (for caps and helmets). */
function capGeo(yMin: number, inflate: number) {
  return cached(`cap${yMin}:${inflate}`, () => {
    const pts = PROFILE.filter((p) => p.y >= yMin).map((p) => new THREE.Vector2(p.x * inflate + 0.004, p.y + (inflate - 1) * 0.5));
    pts.unshift(new THREE.Vector2(radiusAt(yMin) * inflate + 0.004, yMin));
    const g = new THREE.LatheGeometry(pts, 40);
    g.scale(1, 1, Z_SQUASH);
    return g;
  });
}

const FACE = { y0: 0.63, y1: 1.29, hw: 0.34 };
/** The face surface: a patch that hugs the body, with planar-projected UVs so a face reads undistorted from the front. */
const faceGeo = () => cached('face', () => {
  const N = 20;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const v = j / N;
      const y = FACE.y0 + (FACE.y1 - FACE.y0) * v;
      const r = radiusAt(y);
      const x = Math.max(-r * 0.93, Math.min(r * 0.93, -FACE.hw + 2 * FACE.hw * u));
      const zc = Math.sqrt(Math.max(0, r * r - x * x));
      const slope = (radiusAt(y + 0.01) - radiusAt(y - 0.01)) / 0.02;
      const n = new THREE.Vector3(x / r, -slope, (zc / r) / Z_SQUASH).normalize();
      pos.push(x + n.x * 0.006, y + n.y * 0.006, zc * Z_SQUASH + n.z * 0.006);
      nor.push(n.x, n.y, n.z);
      uv.push(u, v);
      if (i < N && j < N) {
        const a = j * (N + 1) + i;
        idx.push(a, a + 1, a + N + 2, a, a + N + 2, a + N + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
});

// ------------------------------------------------------------------ materials
const matCache = new Map<string, THREE.MeshPhysicalMaterial>();
/** Soft vinyl-toy material. */
export function toy(hex: string, o: { rough?: number; metal?: number; coat?: number; emissive?: number; side?: THREE.Side } = {}) {
  const key = `${hex}|${o.rough}|${o.metal}|${o.coat}|${o.emissive}|${o.side}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({
      color: hex, roughness: o.rough ?? 0.45, metalness: o.metal ?? 0, clearcoat: o.coat ?? 0.45, clearcoatRoughness: 0.32,
      emissive: o.emissive ? hex : '#000', emissiveIntensity: o.emissive ?? 0, side: o.side ?? THREE.FrontSide,
    });
    matCache.set(key, m);
  }
  return m;
}

const shade = (hex: string, toward: string, k: number) => `#${new THREE.Color(hex).lerp(new THREE.Color(toward), k).getHexString()}`;

const suitCache = new Map<string, THREE.MeshPhysicalMaterial>();
function suitMaterial(look: Look) {
  const key = `${look.color}|${look.pattern}`;
  let m = suitCache.get(key);
  if (m) return m;
  const c = colorOf(look.color);
  const W = 512;
  const H = 512;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  // v=0 (feet) is the bottom of the canvas, u=0.5 is the character's front
  const Y = (v: number) => H * (1 - v);
  g.fillStyle = c.hex;
  g.fillRect(0, 0, W, H);
  const dark = shade(c.hex, INK, 0.35);
  switch (look.pattern) {
    case 'belly':
      g.fillStyle = c.accent;
      g.beginPath();
      g.ellipse(W / 2, Y(0.27), W * 0.105, H * 0.15, 0, 0, Math.PI * 2);
      g.fill();
      break;
    case 'stripes':
      g.fillStyle = c.accent;
      for (let i = 0; i < 4; i++) g.fillRect(0, Y(0.16 + i * 0.09), W, H * 0.04);
      break;
    case 'dots':
      g.fillStyle = c.accent;
      for (let r = 0; r < 5; r++) for (let i = 0; i < 12; i++) {
        g.beginPath();
        g.ellipse(((i + (r % 2) * 0.5) / 12) * W, Y(0.1 + r * 0.085), W * 0.014, H * 0.022, 0, 0, Math.PI * 2);
        g.fill();
      }
      break;
    case 'overalls':
      g.fillStyle = dark;
      g.fillRect(0, Y(0.36), W, H);
      g.fillRect(W * 0.5 - W * 0.085, Y(0.5), W * 0.03, H * 0.16);
      g.fillRect(W * 0.5 + W * 0.055, Y(0.5), W * 0.03, H * 0.16);
      g.fillStyle = '#ffd23f';
      for (const d of [-0.07, 0.07]) { g.beginPath(); g.ellipse(W * (0.5 + d), Y(0.38), W * 0.012, H * 0.016, 0, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = shade(dark, INK, 0.25);
      g.fillRect(W * 0.5 - W * 0.035, Y(0.3), W * 0.07, H * 0.07);
      break;
    case 'zigzag':
      g.strokeStyle = c.accent;
      g.lineWidth = H * 0.035;
      g.lineJoin = 'miter';
      g.beginPath();
      for (let i = 0; i <= 24; i++) g.lineTo((i / 24) * W, Y(0.3 + (i % 2 ? 0.06 : 0)));
      g.stroke();
      break;
    case 'stars':
      g.fillStyle = '#fff6a8';
      for (let i = 0; i < 26; i++) {
        const x = ((i * 0.381966) % 1) * W;
        const y = Y(0.08 + ((i * 0.618) % 1) * 0.4);
        const r = 7 + (i % 3) * 3;
        g.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = (k * Math.PI) / 5;
          const rr = k % 2 ? r * 0.45 : r;
          g.lineTo(x + Math.sin(a) * rr * 0.8, y - Math.cos(a) * rr * 1.2);
        }
        g.fill();
      }
      break;
    case 'hearts':
      g.fillStyle = c.id === 'cherry' || c.id === 'rose' || c.id === 'bubblegum' ? '#ffffff' : '#ff4f7a';
      for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) {
        const x = ((i + (r % 2) * 0.5) / 9) * W;
        const y = Y(0.12 + r * 0.1);
        const k = W * 0.013;
        g.beginPath();
        g.moveTo(x, y + k * 1.6);
        g.bezierCurveTo(x - k * 2.2, y, x - k * 1.2, y - k * 1.6, x, y - k * 0.5);
        g.bezierCurveTo(x + k * 1.2, y - k * 1.6, x + k * 2.2, y, x, y + k * 1.6);
        g.fill();
      }
      break;
    case 'checker': {
      g.fillStyle = c.accent;
      const n = 16;
      for (let r = 0; r < 5; r++) for (let i = 0; i < n; i++) if ((i + r) % 2) g.fillRect((i / n) * W, Y(0.1 + (r + 1) * 0.07), W / n, H * 0.07);
      break;
    }
    case 'rainbow': {
      const cols = ['#f43f5e', '#ff8a3c', '#ffd23f', '#3ddc97', '#38b6ff', '#8b5cf6'];
      cols.forEach((col, i) => { g.fillStyle = col; g.fillRect(0, Y(0.42 - i * 0.03), W, H * 0.031); });
      break;
    }
    case 'spots': {
      g.fillStyle = c.id === 'charcoal' || c.id === 'midnight' ? '#ffffff' : '#2a2740';
      const blobs: [number, number, number][] = [[0.12, 0.3, 1.2], [0.33, 0.18, 0.9], [0.62, 0.36, 1.3], [0.8, 0.15, 1], [0.95, 0.42, 0.8], [0.45, 0.47, 0.7], [0.22, 0.52, 0.8]];
      for (const [u, v, k] of blobs) {
        g.beginPath();
        for (let j = 0; j < 9; j++) { const a2 = (j / 9) * Math.PI * 2; const rr = W * 0.035 * k * (0.8 + ((j * 7) % 5) * 0.08); g.lineTo(u * W + Math.cos(a2) * rr, Y(v) + Math.sin(a2) * rr * 0.9); }
        g.fill();
      }
      break;
    }
    case 'hoodie':
      g.fillStyle = dark;
      g.fillRect(0, Y(0.58), W, H * 0.03);
      g.fillStyle = c.accent;
      g.fillRect(W * 0.5 - W * 0.09, Y(0.3), W * 0.18, H * 0.1);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 5;
      for (const d of [-0.025, 0.025]) { g.beginPath(); g.moveTo(W * (0.5 + d), Y(0.58)); g.lineTo(W * (0.5 + d * 1.2), Y(0.46)); g.stroke(); }
      break;
    case 'tux':
      g.fillStyle = '#2a2740';
      g.fillRect(0, Y(0.5), W, H);
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(W * 0.5 - W * 0.07, Y(0.5));
      g.lineTo(W * 0.5 + W * 0.07, Y(0.5));
      g.lineTo(W * 0.5, Y(0.14));
      g.closePath();
      g.fill();
      g.fillStyle = '#2a2740';
      for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(W * 0.5, Y(0.4 - i * 0.07), W * 0.008, H * 0.011, 0, 0, Math.PI * 2); g.fill(); }
      break;
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  m = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3, sheen: 0.4, sheenRoughness: 0.5, sheenColor: new THREE.Color(c.accent) });
  suitCache.set(key, m);
  return m;
}

let blobMat: THREE.MeshBasicMaterial | null = null;
function blobMaterial() {
  if (blobMat) return blobMat;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 64);
  grad.addColorStop(0, 'rgba(50,20,100,0.62)');
  grad.addColorStop(0.6, 'rgba(50,20,100,0.3)');
  grad.addColorStop(1, 'rgba(60,30,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  blobMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1 });
  return blobMat;
}

// ------------------------------------------------------------------ small builders
const sphere = (r: number) => cached(`s${r}`, () => new THREE.SphereGeometry(r, 24, 16));
function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number] = [0, 0, 0], r: [number, number, number] = [0, 0, 0], s: [number, number, number] | number = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...p);
  m.rotation.set(...r);
  if (typeof s === 'number') m.scale.setScalar(s); else m.scale.set(...s);
  m.castShadow = true;
  parent.add(m);
  return m;
}

type Spinner = (t: number, dt: number) => void;

function buildHat(id: string, look: Look, spin: Spinner[]): THREE.Group {
  const g = new THREE.Group();
  const c = colorOf(look.color);
  const gold = toy('#ffc531', { metal: 0.85, rough: 0.25 });
  switch (id) {
    case 'crown': {
      add(g, cached('crownBand', () => new THREE.CylinderGeometry(0.25, 0.225, 0.13, 28, 1, true)), toy('#ffc531', { metal: 0.85, rough: 0.25, side: THREE.DoubleSide }), [0, 1.37, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        add(g, cached('crownSpike', () => new THREE.ConeGeometry(0.06, 0.16, 12)), gold, [Math.sin(a) * 0.235, 1.5, Math.cos(a) * 0.235]);
        add(g, sphere(0.032), toy(i % 2 ? '#ff4f9a' : '#38b6ff', { coat: 1, rough: 0.1 }), [Math.sin(a) * 0.235, 1.59, Math.cos(a) * 0.235]);
      }
      g.rotation.z = -0.08;
      break;
    }
    case 'party': {
      const h = new THREE.Group();
      add(h, cached('partyCone', () => new THREE.ConeGeometry(0.19, 0.5, 24)), toy('#7a5cff'), [0, 0.25, 0]);
      add(h, cached('partyBand', () => new THREE.TorusGeometry(0.19, 0.03, 10, 24)), toy('#ffd23f'), [0, 0.01, 0], [Math.PI / 2, 0, 0]);
      add(h, cached('partyBand2', () => new THREE.TorusGeometry(0.115, 0.022, 10, 24)), toy('#ff4f9a'), [0, 0.2, 0], [Math.PI / 2, 0, 0]);
      add(h, sphere(0.075), toy('#ffd23f', { rough: 0.8, coat: 0 }), [0, 0.52, 0]);
      h.position.set(0.08, 1.33, 0);
      h.rotation.z = -0.22;
      g.add(h);
      break;
    }
    case 'propeller': {
      add(g, capGeo(1.2, 1.035), toy('#f43f5e'));
      add(g, cached('capBrim', () => new THREE.SphereGeometry(0.2, 20, 10)), toy('#ffd23f'), [0, 1.23, 0.3], [0.25, 0, 0], [1, 0.14, 0.75]);
      add(g, cached('propStem', () => new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8)), toy('#ffffff'), [0, 1.5, 0]);
      const rotor = new THREE.Group();
      rotor.position.y = 1.56;
      add(rotor, sphere(0.04), toy('#ffd23f'));
      add(rotor, sphere(0.1), toy('#38b6ff'), [0.13, 0, 0], [0.4, 0, 0], [1.3, 0.12, 0.45]);
      add(rotor, sphere(0.1), toy('#3ddc97'), [-0.13, 0, 0], [-0.4, 0, 0], [1.3, 0.12, 0.45]);
      g.add(rotor);
      spin.push((_t, dt) => { rotor.rotation.y += dt * 9; });
      break;
    }
    case 'tophat': {
      const h = new THREE.Group();
      add(h, cached('topBrim', () => new THREE.CylinderGeometry(0.31, 0.31, 0.035, 28)), toy('#2a2740'));
      add(h, cached('topTube', () => new THREE.CylinderGeometry(0.2, 0.19, 0.36, 28)), toy('#2a2740'), [0, 0.19, 0]);
      add(h, cached('topBand', () => new THREE.CylinderGeometry(0.2, 0.198, 0.07, 28)), toy('#ff4f9a'), [0, 0.07, 0]);
      h.position.set(-0.05, 1.33, 0);
      h.rotation.z = 0.12;
      g.add(h);
      break;
    }
    case 'chef': {
      const white = toy('#ffffff', { rough: 0.7, coat: 0.1 });
      add(g, cached('chefBand', () => new THREE.CylinderGeometry(0.235, 0.23, 0.17, 28)), white, [0, 1.4, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        add(g, sphere(0.15), white, [Math.sin(a) * 0.16, 1.58, Math.cos(a) * 0.16]);
      }
      add(g, sphere(0.17), white, [0, 1.66, 0]);
      break;
    }
    case 'viking': {
      add(g, capGeo(1.17, 1.04), toy('#aab4c8', { metal: 0.9, rough: 0.3 }));
      add(g, cached('vikRim', () => new THREE.TorusGeometry(radiusAt(1.17) * 1.045, 0.03, 10, 36)), gold, [0, 1.185, 0], [Math.PI / 2, 0, 0], [1, Z_SQUASH, 1]);
      for (const d of [-1, 1]) {
        const horn = new THREE.Group();
        add(horn, cached('horn1', () => new THREE.CylinderGeometry(0.06, 0.085, 0.16, 14)), toy('#fff3d6'), [0, 0.08, 0]);
        add(horn, cached('horn2', () => new THREE.ConeGeometry(0.06, 0.2, 14)), toy('#fff3d6'), [0.035, 0.24, 0], [0, 0, -0.45]);
        horn.position.set(d * 0.31, 1.3, 0);
        horn.rotation.z = -d * 0.9;
        if (d < 0) horn.scale.x = -1;
        g.add(horn);
      }
      break;
    }
    case 'flower': {
      const f = new THREE.Group();
      add(f, cached('stem', () => new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8)), toy('#3ddc97'), [0, 0.1, 0]);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        add(f, sphere(0.07), toy('#ffffff'), [Math.sin(a) * 0.1, 0.22, Math.cos(a) * 0.1], [0, 0, 0], [1, 0.35, 1]);
      }
      add(f, sphere(0.065), toy('#ffd23f'), [0, 0.235, 0], [0, 0, 0], [1, 0.6, 1]);
      f.position.set(0, 1.4, 0);
      g.add(f);
      spin.push((t) => { f.rotation.z = Math.sin(t * 2) * 0.18; f.rotation.x = 0.25; });
      break;
    }
    case 'sprout': {
      const f = new THREE.Group();
      add(f, cached('stem', () => new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8)), toy('#3ddc97'), [0, 0.08, 0]);
      for (const d of [-1, 1]) add(f, sphere(0.1), toy('#3ddc97'), [d * 0.085, 0.2, 0], [0, 0, d * 0.6], [1.1, 0.16, 0.6]);
      f.position.set(0, 1.4, 0);
      g.add(f);
      spin.push((t) => { f.rotation.z = Math.sin(t * 2.4) * 0.2; });
      break;
    }
    case 'halo': {
      const h = add(g, cached('halo', () => new THREE.TorusGeometry(0.2, 0.03, 12, 36)), toy('#ffe066', { emissive: 0.9, rough: 0.3 }), [0, 1.66, 0], [Math.PI / 2 + 0.12, 0, 0]);
      h.castShadow = false;
      spin.push((t) => { h.position.y = 1.66 + Math.sin(t * 2) * 0.025; });
      break;
    }
    case 'wizard': {
      const h = new THREE.Group();
      add(h, cached('wizBrim', () => new THREE.CylinderGeometry(0.4, 0.4, 0.03, 32)), toy('#5b3fd6'));
      add(h, cached('wizCone', () => new THREE.CylinderGeometry(0.07, 0.25, 0.42, 24)), toy('#5b3fd6'), [0, 0.22, 0]);
      add(h, cached('wizTip', () => new THREE.ConeGeometry(0.07, 0.26, 16)), toy('#5b3fd6'), [0.05, 0.53, 0], [0, 0, -0.5]);
      add(h, cached('wizBand', () => new THREE.TorusGeometry(0.245, 0.028, 10, 28)), gold, [0, 0.04, 0], [Math.PI / 2, 0, 0]);
      add(h, sphere(0.035), toy('#ffe066', { emissive: 0.8 }), [0, 0.22, 0.165]);
      h.position.set(0, 1.27, 0);
      h.rotation.z = 0.06;
      g.add(h);
      break;
    }
    case 'beanie': {
      const knit = toy(c.id === 'tangerine' ? '#38b6ff' : '#ff8a3c', { rough: 0.9, coat: 0 });
      add(g, capGeo(1.15, 1.05), knit);
      add(g, cached('beanieCuff', () => new THREE.TorusGeometry(radiusAt(1.16) * 1.06, 0.055, 10, 36)), toy('#ffffff', { rough: 0.9, coat: 0 }), [0, 1.17, 0], [Math.PI / 2, 0, 0], [1, Z_SQUASH, 1]);
      add(g, sphere(0.11), toy('#ffffff', { rough: 1, coat: 0 }), [0, 1.5, 0]);
      break;
    }
    case 'bunny': {
      for (const d of [-1, 1]) {
        const e = new THREE.Group();
        add(e, sphere(0.09), toy('#ffffff', { rough: 0.8 }), [0, 0.22, 0], [0, 0, 0], [1, 2.8, 0.6]);
        add(e, sphere(0.055), toy('#ffb6cf', { rough: 0.8 }), [0, 0.22, 0.04], [0, 0, 0], [1, 2.6, 0.4]);
        e.position.set(d * 0.13, 1.34, 0);
        e.rotation.z = -d * 0.22;
        g.add(e);
        spin.push((t) => { e.rotation.x = Math.sin(t * 2.2 + d) * 0.12; });
      }
      break;
    }
    case 'cat': {
      for (const d of [-1, 1]) {
        add(g, cached('catEar', () => new THREE.ConeGeometry(0.11, 0.2, 4)), toy(shade(c.hex, INK, 0.15)), [d * 0.2, 1.38, 0], [0, Math.PI / 4, -d * 0.45], [1, 1, 0.55]);
        add(g, cached('catEarIn', () => new THREE.ConeGeometry(0.06, 0.12, 4)), toy('#ffb6cf'), [d * 0.2, 1.37, 0.035], [0, Math.PI / 4, -d * 0.45], [1, 1, 0.4]);
      }
      break;
    }
    case 'cowboy': {
      const h = new THREE.Group();
      const brown = toy('#a0622d', { rough: 0.7, coat: 0.1 });
      add(h, cached('cowBrim', () => new THREE.CylinderGeometry(0.46, 0.46, 0.03, 32)), brown, [0, 0, 0], [0, 0, 0], [1, 1, 0.85]);
      add(h, cached('cowCrown', () => new THREE.CylinderGeometry(0.2, 0.24, 0.26, 28)), brown, [0, 0.14, 0]);
      add(h, cached('cowBand', () => new THREE.CylinderGeometry(0.242, 0.242, 0.05, 28)), toy('#2a2740'), [0, 0.05, 0]);
      h.position.set(0, 1.3, 0);
      h.rotation.x = -0.08;
      g.add(h);
      break;
    }
    case 'beret': {
      add(g, sphere(0.27), toy(c.id === 'cherry' ? '#2a2740' : '#f43f5e', { rough: 0.85, coat: 0 }), [0.06, 1.39, 0], [0, 0, -0.25], [1.15, 0.38, 1.05]);
      add(g, cached('beretStem', () => new THREE.CylinderGeometry(0.02, 0.02, 0.07, 8)), toy('#2a2740'), [0.06, 1.5, 0]);
      break;
    }
    case 'bow': {
      const b = new THREE.Group();
      const ribbon = toy(c.id === 'bubblegum' || c.id === 'rose' ? '#7a5cff' : '#ff4f9a');
      for (const d of [-1, 1]) add(b, cached('bowLoop', () => new THREE.ConeGeometry(0.13, 0.24, 16)), ribbon, [d * 0.12, 0, 0], [0, 0, d * Math.PI / 2], [1, 1, 0.5]);
      add(b, sphere(0.06), ribbon);
      b.position.set(0.16, 1.36, 0.08);
      b.rotation.z = -0.35;
      g.add(b);
      break;
    }
    case 'headphones': {
      add(g, cached('hpBand', () => new THREE.TorusGeometry(0.455, 0.03, 10, 32, Math.PI)), toy('#2a2740'), [0, 0.99, 0]);
      for (const d of [-1, 1]) {
        add(g, cached('hpCup', () => new THREE.CylinderGeometry(0.13, 0.13, 0.09, 24)), toy(c.id === 'cherry' ? '#38b6ff' : '#f43f5e'), [d * 0.475, 0.99, 0], [0, 0, Math.PI / 2]);
        add(g, cached('hpPad', () => new THREE.CylinderGeometry(0.1, 0.1, 0.1, 24)), toy('#2a2740'), [d * 0.48, 0.99, 0], [0, 0, Math.PI / 2]);
      }
      break;
    }
  }
  return g;
}

function buildAcc(id: string, look: Look, spin: Spinner[]): THREE.Group {
  const g = new THREE.Group();
  const c = colorOf(look.color);
  const pop = ['cherry', 'bubblegum', 'tangerine'].includes(c.id) ? '#ffd23f' : '#f43f5e';
  switch (id) {
    case 'scarf': {
      const r = radiusAt(0.6);
      add(g, cached('scarf', () => new THREE.TorusGeometry(r + 0.01, 0.075, 12, 40)), toy(pop, { rough: 0.85, coat: 0 }), [0, 0.6, 0], [Math.PI / 2, 0, 0], [1, Z_SQUASH, 1]);
      add(g, cached('scarfTail', () => new RoundedBoxGeometry(0.15, 0.32, 0.06, 3, 0.03)), toy(pop, { rough: 0.85, coat: 0 }), [0.2, 0.43, r * Z_SQUASH - 0.01], [0.12, 0, -0.12]);
      break;
    }
    case 'bowtie': {
      const z = radiusAt(0.56) * Z_SQUASH + 0.03;
      for (const d of [-1, 1]) add(g, cached('bow', () => new THREE.ConeGeometry(0.085, 0.15, 14)), toy(pop), [d * 0.085, 0.56, z], [0, 0, d * Math.PI / 2], [1, 1, 0.55]);
      add(g, sphere(0.04), toy(shade(pop, INK, 0.3)), [0, 0.56, z + 0.01]);
      break;
    }
    case 'backpack': {
      add(g, cached('pack', () => new RoundedBoxGeometry(0.52, 0.52, 0.26, 4, 0.1)), toy('#7a5cff'), [0, 0.6, -0.47]);
      add(g, cached('packPocket', () => new RoundedBoxGeometry(0.34, 0.2, 0.1, 3, 0.04)), toy('#ffd23f'), [0, 0.5, -0.6]);
      for (const d of [-1, 1]) add(g, cached('strap', () => new THREE.TorusGeometry(0.2, 0.025, 8, 20, Math.PI)), toy('#5b3fd6'), [d * 0.26, 0.66, 0.02], [0, Math.PI / 2, -Math.PI / 2], [1, 2.25, 1]);
      break;
    }
    case 'balloon': {
      const b = new THREE.Group();
      add(b, cached('string', () => new THREE.CylinderGeometry(0.006, 0.006, 1.15, 5)), toy('#ffffff'), [0, 0.575, 0]).castShadow = false;
      add(b, sphere(0.25), toy(pop, { coat: 1, rough: 0.15 }), [0, 1.38, 0], [0, 0, 0], [1, 1.18, 1]);
      add(b, cached('knot', () => new THREE.ConeGeometry(0.04, 0.06, 8)), toy(pop), [0, 1.08, 0]);
      b.position.set(-0.66, 0.42, 0.05);
      g.add(b);
      spin.push((t) => { b.rotation.z = 0.12 + Math.sin(t * 1.3) * 0.07; b.rotation.x = Math.sin(t * 0.9) * 0.06; });
      break;
    }
    case 'lei': {
      const cols = ['#ff4f9a', '#ffd23f', '#ffffff', '#ff8a3c', '#c69bff'];
      const r = radiusAt(0.62) + 0.03;
      for (let i = 0; i < 18; i++) {
        const a2 = (i / 18) * Math.PI * 2;
        add(g, sphere(0.055), toy(cols[i % cols.length], { rough: 0.7 }), [Math.sin(a2) * r, 0.62 + Math.cos(a2) * 0.03, Math.cos(a2) * r * Z_SQUASH], [0, 0, 0], [1, 0.75, 1]);
      }
      break;
    }
    case 'bell': {
      const r = radiusAt(0.66);
      add(g, cached('collar', () => new THREE.TorusGeometry(r + 0.005, 0.035, 10, 40)), toy('#f43f5e'), [0, 0.66, 0], [Math.PI / 2, 0, 0], [1, Z_SQUASH, 1]);
      add(g, sphere(0.065), toy('#ffc531', { metal: 0.85, rough: 0.25 }), [0, 0.6, r * Z_SQUASH + 0.04]);
      break;
    }
    case 'cape': {
      add(g, cached('cape', () => new THREE.CylinderGeometry(0.47, 0.66, 0.9, 20, 1, true, Math.PI * 0.55, Math.PI * 0.9)), toy('#f43f5e', { side: THREE.DoubleSide, rough: 0.7, coat: 0.1 }), [0, 0.45, 0.02], [0, 0, 0], [1, 1, Z_SQUASH]);
      add(g, cached('capeCollar', () => new THREE.TorusGeometry(radiusAt(0.88) + 0.012, 0.045, 10, 36)), toy('#ffd23f'), [0, 0.88, 0], [Math.PI / 2, 0, 0], [1, Z_SQUASH, 1]);
      break;
    }
    case 'wings': {
      for (const d of [-1, 1]) {
        const w = new THREE.Group();
        add(w, sphere(0.2), toy('#ffffff', { rough: 0.6 }), [d * 0.17, 0.05, 0], [0, 0, d * 0.5], [1.1, 0.6, 0.14]);
        add(w, sphere(0.14), toy('#ffffff', { rough: 0.6 }), [d * 0.14, -0.1, 0], [0, 0, d * 0.1], [1.1, 0.5, 0.14]);
        w.position.set(d * 0.12, 0.85, -0.44);
        g.add(w);
        spin.push((t) => { w.rotation.y = d * (0.35 + Math.sin(t * 7) * 0.3); });
      }
      break;
    }
    case 'medal': {
      const z = radiusAt(0.46) * Z_SQUASH;
      for (const d of [-1, 1]) add(g, cached('ribbon', () => new RoundedBoxGeometry(0.05, 0.3, 0.015, 2, 0.006)), toy('#38b6ff'), [d * 0.075, 0.6, z - 0.012], [-0.12, 0, d * 0.5]);
      add(g, cached('medal', () => new THREE.CylinderGeometry(0.085, 0.085, 0.03, 24)), toy('#ffc531', { metal: 0.9, rough: 0.2 }), [0, 0.46, z + 0.025], [Math.PI / 2 - 0.1, 0, 0]);
      break;
    }
  }
  return g;
}

// ------------------------------------------------------------------ animation
interface Pose { by: number; sq: number; lx: number; lz: number; yaw: number; aLx: number; aLz: number; aRx: number; aRz: number; lL: number; lR: number }
const REST: Pose = { by: 0, sq: 1, lx: 0, lz: 0, yaw: 0, aLx: 0, aLz: -0.38, aRx: 0, aRz: 0.38, lL: 0, lR: 0 };

function poseFor(a: Anim, t: number, ph: number): Pose {
  const s = Math.sin;
  const p = { ...REST };
  // everybody always breathes a little
  p.sq = 1 + 0.022 * s(2.3 * t + ph);
  p.by = 0.012 * s(2.3 * t + ph + 1.2);
  switch (a) {
    case 'idle':
      p.lz = 0.035 * s(1.1 * t + ph);
      p.aLz -= 0.07 * s(2.3 * t + ph);
      p.aRz += 0.07 * s(2.3 * t + ph);
      p.yaw = 0.06 * s(0.6 * t + ph * 2);
      break;
    case 'walk':
      p.by = Math.abs(s(9 * t)) * 0.08;
      p.lz = 0.1 * s(9 * t);
      p.lx = 0.12;
      p.lL = 0.8 * s(9 * t);
      p.lR = -0.8 * s(9 * t);
      p.aLx = -0.7 * s(9 * t);
      p.aRx = 0.7 * s(9 * t);
      break;
    case 'wave':
      p.aRz = 2.45 + 0.4 * s(11 * t);
      p.lz = -0.07;
      p.by = 0.03 * Math.abs(s(5.5 * t));
      break;
    case 'talk':
      p.by = 0.04 * Math.abs(s(6 * t));
      p.sq = 1 + 0.03 * s(12 * t);
      p.aRx = -1.0 + 0.3 * s(5 * t);
      p.aRz = 0.75;
      p.aLx = -0.7 + 0.3 * s(4 * t + 1);
      p.aLz = -0.7;
      p.lz = 0.04 * s(3 * t);
      break;
    case 'think':
      p.aRx = -2.0;
      p.aRz = -0.35;
      p.aLx = -0.5;
      p.aLz = 0.25;
      p.lz = 0.09;
      p.yaw = 0.18 * s(0.9 * t + ph);
      break;
    case 'nervous':
      p.lz = 0.025 * s(31 * t);
      p.aLx = p.aRx = -1.05;
      p.aLz = 0.35;
      p.aRz = -0.35;
      p.yaw = 0.4 * s(3 * t + ph);
      p.sq = 0.97 + 0.01 * s(20 * t);
      break;
    case 'sus':
      p.lx = 0.2;
      p.yaw = 0.35 * s(1.4 * t + ph);
      p.aLz = -0.95;
      p.aRz = 0.95;
      p.aLx = p.aRx = 0.35;
      break;
    case 'point':
      p.aRx = -1.5 + 0.05 * s(8 * t);
      p.aRz = 0.05;
      p.lx = 0.12;
      p.by = 0.02 * Math.abs(s(8 * t));
      break;
    case 'celebrate':
      p.by = Math.abs(s(7 * t + ph)) * 0.38;
      p.sq = 1 + 0.09 * s(14 * t + ph * 2);
      p.aLz = -2.7 + 0.3 * s(12 * t);
      p.aRz = 2.7 - 0.3 * s(12 * t + 1);
      p.yaw = 0.45 * s(3.5 * t + ph);
      p.lL = 0.3 * s(7 * t);
      p.lR = -0.3 * s(7 * t);
      break;
    case 'dance':
      p.by = Math.abs(s(6 * t + ph)) * 0.1;
      p.lz = 0.16 * s(6 * t + ph);
      p.aLz = -1.3 + 0.9 * s(6 * t + ph);
      p.aRz = 1.3 + 0.9 * s(6 * t + ph);
      p.yaw = 0.3 * s(3 * t + ph);
      break;
    case 'defeat':
      p.lx = 0.42;
      p.sq = 0.93;
      p.by = -0.02;
      p.aLx = p.aRx = -0.25;
      p.aLz = -0.12;
      p.aRz = 0.12;
      p.yaw = 0.14 * s(4.5 * t);
      break;
    case 'shock':
      p.lx = -0.28;
      p.sq = 1.07;
      p.aLz = -1.7;
      p.aRz = 1.7;
      p.lz = 0.02 * s(40 * t);
      p.by = 0.05;
      break;
  }
  return p;
}

const EXPR: Record<Anim, Expr> = {
  idle: 'idle', walk: 'idle', wave: 'happy', talk: 'talk', think: 'think', nervous: 'nervous', sus: 'sus', point: 'sus', celebrate: 'happy', dance: 'happy', defeat: 'sad', shock: 'shock',
};

export type FaceSource = { kind: 'packed'; texture: THREE.Texture; ready: () => boolean } | null;

/** One animated bean. Body, limbs, outfit and face surface are built procedurally. */
export class Character {
  root = new THREE.Group();
  private rig = new THREE.Group();
  private torso = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private body: THREE.Mesh;
  private blob: THREE.Mesh;
  private hat = new THREE.Group();
  private acc = new THREE.Group();
  private limbMeshes: THREE.Mesh[] = [];
  private shoeMeshes: THREE.Mesh[] = [];
  private gloveMeshes: THREE.Mesh[] = [];
  private spinners: Spinner[] = [];
  private faceMat: FaceMaterial = makeFaceMaterial();
  private faceCanvas = document.createElement('canvas');
  private faceCtx: CanvasRenderingContext2D;
  private faceTex: THREE.CanvasTexture;
  private faceSource: FaceSource = null;
  private pose: Pose = { ...REST };
  private phase = Math.random() * 6.28;
  private blinkAt = 1 + Math.random() * 3;
  private lastFaceKey = '';
  private hopV = 0;
  private hopY = 0;
  private t = 0;
  look!: Look;
  anim: Anim = 'idle';
  /** extra yaw applied to the rig (used for "look at the pointer") */
  lookYaw = 0;
  private lookYawNow = 0;

  constructor(look: Look) {
    this.faceCanvas.width = this.faceCanvas.height = 160;
    this.faceCtx = this.faceCanvas.getContext('2d')!;
    this.faceTex = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTex.colorSpace = THREE.SRGBColorSpace;
    this.faceMat.map = this.faceTex;

    this.body = new THREE.Mesh(bodyGeo(), toy('#fff'));
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    const face = new THREE.Mesh(faceGeo(), this.faceMat);
    face.renderOrder = 2;
    this.torso.add(this.body, face, this.armL, this.armR, this.hat, this.acc);
    this.torso.position.y = 0.2;

    const armGeo = cached('arm', () => new THREE.CapsuleGeometry(0.085, 0.2, 6, 14));
    const handGeo = sphere(0.108);
    for (const [arm, d] of [[this.armL, -1], [this.armR, 1]] as const) {
      arm.position.set(d * 0.435, 0.8, 0);
      this.limbMeshes.push(add(arm, armGeo, toy('#fff'), [0, -0.15, 0]));
      this.gloveMeshes.push(add(arm, handGeo, toy('#fff'), [0, -0.33, 0]));
    }
    const legGeo = cached('leg', () => new THREE.CapsuleGeometry(0.105, 0.1, 6, 14));
    const footGeo = sphere(0.135);
    for (const [leg, d] of [[this.legL, -1], [this.legR, 1]] as const) {
      leg.position.set(d * 0.19, 0.3, 0);
      this.limbMeshes.push(add(leg, legGeo, toy('#fff'), [0, -0.1, 0]));
      this.shoeMeshes.push(add(leg, footGeo, toy('#fff'), [0, -0.225, 0.045], [0, 0, 0], [1, 0.62, 1.42]));
    }
    this.rig.add(this.legL, this.legR, this.torso);
    this.root.add(this.rig);
    // soft contact shadow: grounds the character and fakes ambient occlusion at the feet
    this.blob = new THREE.Mesh(cached('blob', () => new THREE.CircleGeometry(0.62, 32).rotateX(-Math.PI / 2)), blobMaterial());
    this.blob.position.y = 0.012;
    this.blob.renderOrder = 1;
    this.root.add(this.blob);
    this.setLook(look);
  }

  setLook(look: Look) {
    const prev = this.look;
    this.look = { ...look };
    const c = colorOf(look.color);
    this.body.material = suitMaterial(look);
    const limb = toy(look.pattern === 'tux' ? '#2a2740' : c.hex);
    for (const m of this.limbMeshes) m.material = limb;
    for (const m of this.gloveMeshes) m.material = toy(c.accent);
    for (const m of this.shoeMeshes) m.material = toy(shade(c.hex, INK, 0.45));
    if (!prev || prev.hat !== look.hat || prev.acc !== look.acc || prev.color !== look.color) {
      this.spinners = [];
      this.torso.remove(this.hat, this.acc);
      this.hat = buildHat(look.hat, look, this.spinners);
      this.acc = buildAcc(look.acc, look, this.spinners);
      this.torso.add(this.hat, this.acc);
    }
    this.lastFaceKey = '';
  }

  setFaceSource(src: FaceSource) { this.faceSource = src; }

  /** A quick happy hop (tap reactions, turn start, votes landing…). */
  hop(power = 2.6) { if (this.hopY < 0.02) this.hopV = power; }

  update(dt: number) {
    this.t += dt;
    const t = this.t;
    const target = poseFor(this.anim, t, this.phase);
    const k = 1 - Math.exp(-dt * 11);
    const p = this.pose;
    (Object.keys(p) as (keyof Pose)[]).forEach((key) => { p[key] += (target[key] - p[key]) * k; });

    // hop physics with a little squash on landing
    if (this.hopV !== 0 || this.hopY > 0) {
      this.hopV -= 9.5 * dt;
      this.hopY += this.hopV * dt;
      if (this.hopY <= 0) { this.hopY = 0; this.hopV = 0; }
    }
    this.lookYawNow += (this.lookYaw - this.lookYawNow) * (1 - Math.exp(-dt * 6));

    this.rig.position.y = p.by + this.hopY;
    this.blob.scale.setScalar(Math.max(0.55, 1 - (p.by + this.hopY) * 0.9));
    this.rig.rotation.set(p.lx, p.yaw + this.lookYawNow, p.lz);
    const stretch = p.sq + Math.min(0.12, Math.abs(this.hopV) * 0.03);
    const wide = 1 / Math.sqrt(stretch);
    this.torso.scale.set(wide, stretch, wide);
    this.armL.rotation.set(p.aLx, 0, p.aLz);
    this.armR.rotation.set(p.aRx, 0, p.aRz);
    this.legL.rotation.x = p.lL;
    this.legR.rotation.x = p.lR;
    for (const s of this.spinners) s(t, dt);

    // face: live packed frame when available, otherwise the animated cartoon face
    const live = this.faceSource && this.faceSource.ready() ? this.faceSource : null;
    if (live) {
      if (this.faceMat.map !== live.texture) { this.faceMat.map = live.texture; this.faceMat.userData.uPacked.value = 1; }
    } else {
      if (this.faceMat.map !== this.faceTex) { this.faceMat.map = this.faceTex; this.faceMat.userData.uPacked.value = 0; this.lastFaceKey = ''; }
      if (t > this.blinkAt + 0.14) this.blinkAt = t + 1.6 + Math.random() * 3.5;
      const blink = t > this.blinkAt ? 1 : 0;
      const expr = EXPR[this.anim];
      const moving = expr === 'talk' || expr === 'nervous' || expr === 'sus';
      const key = `${this.look.face}|${expr}|${blink}|${moving ? Math.floor(t * 12) : 0}`;
      if (key !== this.lastFaceKey) {
        this.lastFaceKey = key;
        drawDefaultFace(this.faceCtx, 160, this.look.face, expr, blink, t);
        this.faceTex.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.faceTex.dispose();
    this.faceMat.dispose();
  }
}
