import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { colorOf } from '../../shared/cosmetics';
import type { Look } from '../../shared/types';
import { faceCam } from '../lib/face';
import { settingsStore } from '../lib/store';
import { Character, toy, type Anim, type FaceSource } from './Character';
import { World } from './World';

export interface ActorSpec {
  id: string;
  look: Look;
  name?: string;
  /** small badge in front of the name (HOST, READY, YOU…) */
  tag?: string;
  tagKind?: 'gold' | 'good' | 'pink' | 'muted';
  bubble?: string | null;
  anim?: Anim;
  /** 'local' = this device's processed camera, MediaStream = a remote player's packed face stream */
  face?: 'local' | MediaStream | null;
  dim?: boolean;
  glow?: boolean;
  rank?: number;
  /** turn towards this other actor (used when votes are revealed) */
  faceTo?: string | null;
}
export interface SceneSpec {
  mode: 'home' | 'solo' | 'ring' | 'ambient';
  actors: ActorSpec[];
  namesBelow?: boolean;
  focus?: string | null;
  /** where the scene centre sits on screen (0..1), for wide and tall viewports */
  frame?: { wide: [number, number]; tall: [number, number] };
  zoom?: number;
  /** tall screens, home: the free strip of screen (0..1 from the top) the crew must fit inside */
  box?: { top: number; bottom: number };
  onTap?: (id: string) => void;
}

interface Slot { x: number; y: number; z: number; yaw: number; scale: number }
interface Actor {
  spec: ActorSpec;
  ch: Character;
  slot: Slot;
  pos: THREE.Vector3;
  yaw: number;
  label: HTMLDivElement;
  hit: THREE.Mesh;
  podium: THREE.Group | null;
  video: HTMLVideoElement | null;
  videoTex: THREE.Texture | null;
  /** copies each remote video frame onto a canvas (same colour path as your own face) */
  copyFrame: (() => void) | null;
  stream: MediaStream | null;
  react: { anim: Anim; until: number } | null;
}

const FOV = 34;
const TAN = Math.tan((FOV / 2) * (Math.PI / 180));
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);

/** Owns the single WebGL canvas that lives behind every page and directs cast + camera. */
export class Stage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
  private world = new World();
  private actors = new Map<string, Actor>();
  private spec: SceneSpec = { mode: 'ambient', actors: [] };
  private modeSince = 0;
  private clock = new THREE.Timer();
  private t = 0;
  private w = 1;
  private h = 1;
  private camPos = new THREE.Vector3(0, 3, 12);
  private camTarget = new THREE.Vector3(0, 1, 0);
  private goalPos = new THREE.Vector3(0, 3, 12);
  private goalTarget = new THREE.Vector3(0, 1, 0);
  private frameNow = new THREE.Vector2(0.5, 0.5);
  private localTex: THREE.CanvasTexture;
  private localVersion = -1;
  private localSource: FaceSource;
  private pointer = new THREE.Vector2(0, 0);
  private soloYaw = 0;
  private soloVel = 0;
  private drag: { x: number; y: number; t: number; moved: boolean } | null = null;
  private podiumPool: THREE.Group[] = [];
  private sun: THREE.DirectionalLight;
  private raf = 0;
  private snapped = false;
  private hitGeo = new THREE.CapsuleGeometry(0.55, 0.8, 4, 8);
  private hitMat = new THREE.MeshBasicMaterial({ visible: false });
  private unsub: () => void;
  /** sound hook, set by the app */
  onBoing: () => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private labels: HTMLDivElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.08;

    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pm.dispose();
    this.scene.fog = new THREE.Fog('#ffd6ec', 45, 150);
    this.scene.add(this.world.group);

    this.scene.add(new THREE.HemisphereLight('#d9f0ff', '#ffb8d8', 0.85));
    const sun = (this.sun = new THREE.DirectionalLight('#fff1dc', 3.1));
    sun.position.set(5.5, 10, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -9;
    sun.shadow.camera.right = 9;
    sun.shadow.camera.top = 9;
    sun.shadow.camera.bottom = -9;
    sun.shadow.camera.far = 40;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 5;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight('#9fd0ff', 0.7);
    rim.position.set(-6, 4, -6);
    this.scene.add(rim);

    this.localTex = new THREE.CanvasTexture(faceCam.canvas);
    this.localTex.colorSpace = THREE.SRGBColorSpace;
    this.localSource = { kind: 'packed', texture: this.localTex, ready: () => faceCam.on };

    canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', this.onVis);
    this.unsub = settingsStore.subscribe(() => this.resize());
    this.resize();
    (window as unknown as { __stage?: Stage }).__stage = this;
    this.loop();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.unsub();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('resize', this.resize);
    document.removeEventListener('visibilitychange', this.onVis);
    for (const a of this.actors.values()) this.dropActor(a);
    this.actors.clear();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- public API

  apply(spec: SceneSpec) {
    if (spec.mode !== this.spec.mode) this.modeSince = this.t;
    const settled = this.spec.mode === 'ring' && spec.mode === 'ring' && this.t - this.modeSince > 0.6;
    this.spec = spec;
    const seen = new Set<string>();
    const slots = this.layout(spec.mode, spec.actors.length);
    spec.actors.forEach((s, i) => {
      seen.add(s.id);
      let a = this.actors.get(s.id);
      const slot = slots[i];
      if (!a) {
        const ch = new Character(s.look);
        const label = document.createElement('div');
        label.className = 'tag';
        label.innerHTML = '<div class="bubble"></div><div class="pill"><span class="badge"></span><span class="nm"></span></div>';
        this.labels.appendChild(label);
        const hit = new THREE.Mesh(this.hitGeo, this.hitMat);
        hit.position.y = 0.95;
        hit.userData.id = s.id;
        ch.root.add(hit);
        a = { spec: s, ch, slot, pos: new THREE.Vector3(slot.x, slot.y, slot.z), yaw: slot.yaw, label, hit, podium: null, video: null, videoTex: null, copyFrame: null, stream: null, react: null };
        if (settled) { // walk in from the back of the island
          a.pos.set(slot.x * 1.5, slot.y, -5.2);
        }
        ch.root.position.copy(a.pos);
        ch.root.rotation.y = a.yaw;
        this.scene.add(ch.root);
        this.actors.set(s.id, a);
        ch.root.scale.setScalar(0.01);
      } else if (!settled) {
        a.pos.set(slot.x, slot.y, slot.z);
        a.ch.root.position.copy(a.pos);
      }
      a.slot = slot;
      const prev = a.spec;
      a.spec = s;
      if (JSON.stringify(prev.look) !== JSON.stringify(s.look) || prev === s) a.ch.setLook(s.look);
      this.bindFace(a);
      this.paintLabel(a);
    });
    for (const [id, a] of this.actors) if (!seen.has(id)) { this.dropActor(a); this.actors.delete(id); }
    this.assignPodiums();
    this.setCameraGoal();
    if (!this.snapped && spec.mode !== 'ambient' && spec.actors.length) {
      // first real scene: start composed instead of flying in from nowhere
      this.snapped = true;
      this.camPos.copy(this.goalPos).add(new THREE.Vector3(0, 0.6, 2.5));
      this.camTarget.copy(this.goalTarget);
      const fr = spec.frame ? (this.tall ? spec.frame.tall : spec.frame.wide) : [0.5, 0.5];
      this.frameNow.set(fr[0], fr[1]);
    }
  }

  /** One-off reaction (emotes, taps, events). */
  react(id: string, anim: Anim, secs = 1.6) {
    const a = this.actors.get(id);
    if (!a) return;
    a.react = { anim, until: this.t + secs };
    a.ch.hop(2.2);
  }
  hop(id: string) { this.actors.get(id)?.ch.hop(); }
  confetti(id?: string) {
    const a = id ? this.actors.get(id) : undefined;
    this.world.burst(a ? a.pos.clone() : new THREE.Vector3(0, 0.5, 0));
  }
  resetSoloYaw() { this.soloYaw = 0; this.soloVel = 0; }

  // ---------------------------------------------------------------- internals

  private get aspect() { return this.w / this.h; }
  private get tall() { return this.aspect < 0.85; }

  private layout(mode: SceneSpec['mode'], n: number): Slot[] {
    const out: Slot[] = [];
    if (mode === 'solo') return Array.from({ length: n }, () => ({ x: 0, y: 0.22, z: 0.6, yaw: 0, scale: 1.2 }));
    if (mode === 'home') {
      const spread = this.tall ? 0.56 : Math.min(0.86, Math.max(0.66, this.aspect / 2.1));
      const base: [number, number, number, number][] = [[0, 0.9, 0, 1.28], [-1.75, -0.2, 0.28, 1], [1.75, -0.1, -0.28, 1], [-3.25, -1.5, 0.4, 0.95], [3.25, -1.6, -0.4, 0.95]];
      for (let i = 0; i < n; i++) {
        const b = base[i % base.length];
        out.push({ x: b[0] * spread, y: 0, z: b[1], yaw: b[2], scale: b[3] * (this.tall && i > 0 ? 0.9 : 1) });
      }
      return out;
    }
    if (mode === 'ambient') {
      for (let i = 0; i < n; i++) {
        const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.5;
        out.push({ x: Math.sin(a) * 2.6, y: 0, z: Math.cos(a) * 2.2, yaw: a + Math.PI, scale: 1 });
      }
      return out;
    }
    // ring: an arc open towards the camera (wide) or stacked rows on stepped podiums (tall)
    if (this.spec.actors.some(a => a.rank !== undefined)) {
      const ordered = [...this.spec.actors].sort((a, b) => (a.rank ?? n) - (b.rank ?? n));
      const positions = Array.from({ length: n }, (_, i) => i - (n - 1) / 2).sort((a, b) => Math.abs(a) - Math.abs(b));
      return this.spec.actors.map(a => ({
        x: positions[ordered.indexOf(a)] * 1.55, y: 0.22 + Math.max(0, 4 - (a.rank ?? n)) * 0.55,
        z: 0, yaw: 0, scale: 1
      }));
    }
    if (!this.tall && n <= 5) {
      // kept inside the props round the rim, so nobody stands inside a windmill or a lollipop
      const R = 3.5;
      const step = Math.min(0.44, 2.2 / Math.max(1, n - 1));
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * step;
        const x = Math.sin(a) * R * 1.05;
        const z = -Math.cos(a) * R + R * 0.78;
        out.push({ x, y: 0.22, z, yaw: Math.atan2(-x * 0.55, 6 - z), scale: 1 });
      }
    } else {
      const perRow = this.perRow(n);
      const rows = Math.ceil(n / perRow);
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, n - row * perRow);
        const col = i - row * perRow;
        // back rows stand clearly higher (stepped podiums) so their heads and names show above the front row
        const x = (col - (inRow - 1) / 2) * (this.tall ? 1.38 : 1.65);
        out.push({ x, y: 0.22 + row * (this.tall ? 2.65 : 2.95), z: 0.9 - row * 1.0 + (rows - 1) * 0.4, yaw: -x * 0.08, scale: 1 });
      }
    }
    return out;
  }

  /** How many Guys stand side by side. Phones use two rows from 4 players up, so the group fills the screen instead of a thin strip. */
  private perRow(n: number) {
    if (!this.tall) return Math.min(5, n);
    return n <= 3 ? n : n <= 8 ? Math.ceil(n / 2) : 5;
  }

  private setCameraGoal() {
    const { mode } = this.spec;
    const zoom = this.spec.zoom ?? 1;
    const fit = (halfW: number, minDist: number) => Math.max(minDist, halfW / (TAN * this.aspect));
    if (mode === 'home') {
      let d = this.tall ? fit(1.75, 7) : fit(4.6, 8.2);
      const box = this.tall ? this.spec.box : undefined;
      if (box) {
        // the front Guy stands ~d away and is ~2.35 units tall with a hat: step back until it fits the strip
        const px = Math.max(60, (box.bottom - box.top) * this.h);
        d = Math.max(fit(1.75, 4), (2.35 * this.h) / (2 * TAN * px));
      }
      this.goalPos.set(0, 1.9, d * zoom + 0.9);
      this.goalTarget.set(0, 1.05, 0);
    } else if (mode === 'solo') {
      const d = this.tall ? fit(1.25, 4.8) : 5.0;
      this.goalPos.set(0, 1.5, d * zoom + 0.6);
      this.goalTarget.set(0, 1.12, 0.6);
    } else if (mode === 'ring') {
      let halfW = 1.6, top = 2.2, zBack = 0;
      for (const a of this.actors.values()) { halfW = Math.max(halfW, Math.abs(a.slot.x) + 0.85); top = Math.max(top, a.slot.y + 2.3); zBack = Math.min(zBack, a.slot.z); }
      const n = this.actors.size;
      // phones stack big groups in rows: step back a little per extra row so every head and name stays in view
      const rows = Math.ceil(n / this.perRow(n));
      const d = Math.max(top / (2 * TAN * 0.55), fit(halfW, this.tall ? 7.8 : 5.6 + 0.42 * n)) * zoom * (1 + 0.12 * (rows - 1));
      this.goalPos.set(0, 2.9 + top * 0.25, d + 1.2);
      this.goalTarget.set(0, top * 0.42, zBack * 0.35);
      const box = this.spec.box;
      if (rows > 1 && box) {
        const span = Math.max(0.22, box.bottom - box.top);
        const pitch = this.tall ? 0.22 + (rows - 2) * 0.06 : 0.18 + (rows - 2) * 0.04;
        const distance = Math.max(fit(halfW, 6) * (this.tall && rows > 2 ? 1.04 : 1), (top + 0.35) / (2 * TAN * span)) * zoom;
        this.goalTarget.set(0, top / 2, 0);
        this.goalPos.set(0, top / 2 + distance * Math.sin(pitch), 1.5 + distance * Math.cos(pitch));
      }
      const f = this.spec.focus ? this.actors.get(this.spec.focus) : null;
      if (f && !this.tall && n <= 5) {
        this.goalTarget.lerp(new THREE.Vector3(f.slot.x, f.slot.y + 1, f.slot.z), 0.3);
        this.goalPos.lerp(new THREE.Vector3(f.slot.x, f.slot.y + 1.6, f.slot.z + 5), 0.16);
      }
    }
  }

  private bindFace(a: Actor) {
    const f = a.spec.face;
    if (f === 'local') {
      this.releaseVideo(a);
      a.ch.setFaceSource(this.localSource);
    } else if (f && typeof f === 'object') {
      if (a.stream !== f) {
        this.releaseVideo(a);
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.autoplay = true;
        v.setAttribute('playsinline', '');
        v.style.cssText = 'position:fixed;width:1px;height:1px;pointer-events:none;opacity:0';
        document.body.appendChild(v);
        v.srcObject = f;
        const resume = () => { if (v.srcObject && v.paused) void v.play().catch(() => {}); };
        v.onloadedmetadata = resume;
        v.oncanplay = resume;
        v.play().catch(() => {});
        // Remote faces go through a 2D canvas, exactly like your own face does. Uploading the
        // <video> straight to WebGL washes the colours out in some browsers (notably Safari).
        const cv = document.createElement('canvas');
        cv.width = 2;
        cv.height = 1;
        const cx = cv.getContext('2d')!;
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        let last = -1;
        a.copyFrame = () => {
          if (v.readyState < 2 || !v.videoWidth) return;
          const t = v.currentTime;
          if (t === last) return;
          last = t;
          if (cv.width !== v.videoWidth || cv.height !== v.videoHeight) {
            cv.width = v.videoWidth;
            cv.height = v.videoHeight;
            tex.dispose(); // size changed: the GPU texture must be recreated
          }
          cx.drawImage(v, 0, 0);
          tex.needsUpdate = true;
        };
        a.video = v;
        a.videoTex = tex;
        a.stream = f;
        a.ch.setFaceSource({ kind: 'packed', texture: tex, ready: () => v.readyState >= 2 && v.videoWidth > 0 });
      }
    } else {
      this.releaseVideo(a);
      a.ch.setFaceSource(null);
    }
  }
  private releaseVideo(a: Actor) {
    if (a.video) { a.video.srcObject = null; a.video.remove(); a.video = null; }
    a.videoTex?.dispose();
    a.videoTex = null;
    a.copyFrame = null;
    a.stream = null;
  }

  private paintLabel(a: Actor) {
    const s = a.spec;
    const el = a.label;
    el.style.display = s.name ? '' : 'none';
    el.classList.toggle('dim', !!s.dim);
    el.classList.toggle('crowded', this.spec.mode === 'ring' && this.spec.actors.length >= 5);
    el.classList.toggle('glow', !!s.glow);
    const bubble = el.children[0] as HTMLElement;
    const pill = el.children[1] as HTMLElement;
    const badge = pill.children[0] as HTMLElement;
    const nm = pill.children[1] as HTMLElement;
    if (bubble.textContent !== (s.bubble ?? '')) { bubble.textContent = s.bubble ?? ''; if (s.bubble) { bubble.classList.remove('pop'); void bubble.offsetWidth; bubble.classList.add('pop'); } }
    bubble.style.display = s.bubble ? '' : 'none';
    badge.textContent = s.tag ?? '';
    badge.style.display = s.tag ? '' : 'none';
    badge.className = `badge ${s.tagKind ?? 'gold'}`;
    nm.textContent = s.name ?? '';
    pill.style.setProperty('--c', colorOf(s.look.color).hex);
  }

  private dropActor(a: Actor) {
    this.releaseVideo(a);
    this.scene.remove(a.ch.root);
    a.ch.dispose();
    a.label.remove();
  }

  private makePodium() {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.74, 0.22, 36), toy('#ffffff'));
    base.position.y = -0.11;
    base.receiveShadow = true;
    base.castShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.045, 10, 40), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#fff', emissiveIntensity: 0.5, roughness: 0.4 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.03;
    const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1, 28), toy('#b79bff'));
    riser.castShadow = true;
    riser.receiveShadow = true;
    g.add(base, ring, riser);
    this.scene.add(g);
    return g;
  }

  private assignPodiums() {
    const need = this.spec.mode === 'ring' || this.spec.mode === 'solo';
    let i = 0;
    for (const a of this.actors.values()) {
      if (!need) { a.podium = null; continue; }
      const p = (this.podiumPool[i] ??= this.makePodium());
      i++;
      p.visible = true;
      p.position.set(a.slot.x, a.slot.y, a.slot.z);
      p.scale.setScalar(a.slot.scale);
      const ring = p.children[1] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      const col = colorOf(a.spec.look.color).hex;
      ring.material.color.set(col);
      ring.material.emissive.set(col);
      const riser = p.children[2];
      const hgt = Math.max(0, a.slot.y - 0.22);
      riser.visible = hgt > 0.01;
      riser.scale.y = hgt || 1;
      riser.position.y = -0.22 - hgt / 2;
      a.podium = p;
    }
    for (; i < this.podiumPool.length; i++) this.podiumPool[i].visible = false;
  }

  private resize = () => {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const q = settingsStore.get().quality;
    const coarse = matchMedia('(pointer: coarse)').matches;
    const dpr = q === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, q === 'high' ? 2.5 : coarse ? 1.75 : 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.renderer.shadowMap.enabled = q !== 'low';
    this.sun.castShadow = q !== 'low';
    const wasTall = this.tall;
    this.w = w;
    this.h = h;
    this.camera.aspect = w / h;
    if (wasTall !== this.tall || this.spec.mode !== 'ambient') this.apply(this.spec);
  };

  private onVis = () => {
    if (document.hidden) cancelAnimationFrame(this.raf);
    else { this.clock.update(); this.loop(); }
  };

  private onDown = (e: PointerEvent) => { this.drag = { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false }; };
  private onMove = (e: PointerEvent) => {
    this.pointer.set((e.clientX / this.w) * 2 - 1, -(e.clientY / this.h) * 2 + 1);
    if (this.drag) {
      const dx = e.clientX - this.drag.x;
      if (Math.abs(dx) > 4) this.drag.moved = true;
      if (this.spec.mode === 'solo' && this.drag.moved) {
        this.soloVel = dx * 0.012;
        this.soloYaw += this.soloVel;
        this.drag.x = e.clientX;
      }
    }
  };
  private onUp = (e: PointerEvent) => {
    const d = this.drag;
    this.drag = null;
    if (!d || d.moved || e.timeStamp - d.t > 700) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX / this.w) * 2 - 1, -(e.clientY / this.h) * 2 + 1), this.camera);
    const hits = ray.intersectObjects([...this.actors.values()].map((a) => a.hit), false);
    const id = hits[0]?.object.userData.id as string | undefined;
    if (!id) return;
    this.actors.get(id)?.ch.hop(3);
    this.onBoing();
    this.spec.onTap?.(id);
  };

  private v = new THREE.Vector3();
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.clock.update();
    const dt = Math.min(0.05, this.clock.getDelta());
    this.t += dt;
    const t = this.t;
    const { mode } = this.spec;

    if (faceCam.version !== this.localVersion) { this.localVersion = faceCam.version; this.localTex.needsUpdate = true; }
    for (const a of this.actors.values()) a.copyFrame?.();

    // camera
    if (mode === 'ambient') {
      const a = t * 0.06 + 0.4;
      this.goalPos.set(Math.sin(a) * 13, 5.2, Math.cos(a) * 13 + 1);
      this.goalTarget.set(0, 1.4, -0.5);
    }
    // gentle drifting camera on the menus only; in a game the view holds still so name tags don't wobble
    const sway = settingsStore.get().reducedMotion || mode === 'ring' ? 0 : 1;
    this.camPos.lerp(this.goalPos, damp(2.6, dt));
    this.camTarget.lerp(this.goalTarget, damp(3.2, dt));
    this.camera.position.copy(this.camPos);
    this.camera.position.x += (Math.sin(t * 0.35) * 0.12 + this.pointer.x * 0.18) * sway;
    this.camera.position.y += (Math.cos(t * 0.28) * 0.06 + this.pointer.y * 0.08) * sway;
    this.camera.lookAt(this.camTarget);
    const fr = this.spec.frame ? (this.tall ? this.spec.frame.tall : this.spec.frame.wide) : [0.5, 0.5];
    this.frameNow.x += (fr[0] - this.frameNow.x) * damp(3, dt);
    const box = mode === 'ring' ? this.spec.box : undefined;
    const frameY = box ? (box.top + box.bottom) / 2 : fr[1];
    this.frameNow.y += (frameY - this.frameNow.y) * damp(3, dt);
    this.camera.setViewOffset(this.w, this.h, (0.5 - this.frameNow.x) * this.w, (0.5 - this.frameNow.y) * this.h, this.w, this.h);

    if (mode === 'solo' && !this.drag) { this.soloYaw += this.soloVel; this.soloVel *= 0.92; }

    // actors
    for (const a of this.actors.values()) {
      const ch = a.ch;
      const s = a.slot;
      this.v.set(s.x, s.y, s.z).sub(a.pos);
      const dist = this.v.length();
      let anim: Anim = a.spec.anim ?? 'idle';
      let yawGoal = s.yaw;
      if (dist > 0.04) {
        const stepLen = Math.min(dist, 3.4 * dt);
        a.pos.addScaledVector(this.v.normalize(), stepLen);
        yawGoal = Math.atan2(this.v.x, this.v.z);
        anim = 'walk';
      } else {
        if (a.react) { if (t < a.react.until) anim = a.react.anim; else a.react = null; }
        const to = a.spec.faceTo ? this.actors.get(a.spec.faceTo) : null;
        if (to && to !== a) yawGoal = Math.atan2(to.pos.x - a.pos.x, to.pos.z - a.pos.z) * 0.75 + s.yaw * 0.25;
        if (mode === 'solo') yawGoal = this.soloYaw;
      }
      ch.anim = anim;
      ch.lookYaw = mode === 'home' ? THREE.MathUtils.clamp(this.pointer.x * 0.7 - s.x * 0.08, -0.6, 0.6) : 0;
      let dy = yawGoal - a.yaw;
      if (mode !== 'solo') dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      a.yaw += dy * damp(mode === 'solo' ? 14 : 8, dt);
      ch.root.position.copy(a.pos);
      ch.root.rotation.y = a.yaw;
      const sc = ch.root.scale.x + (s.scale - ch.root.scale.x) * damp(9, dt);
      ch.root.scale.setScalar(sc);
      ch.update(dt);
      if (a.podium) {
        const ring = a.podium.children[1] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
        ring.material.emissiveIntensity = a.spec.glow ? 1.6 + Math.sin(t * 6) * 0.8 : 0.35;
        if (mode === 'solo') a.podium.rotation.y = a.yaw;
      }
      // name tag
      if (a.spec.name) {
        this.v.copy(a.pos);
        if (!this.spec.namesBelow) this.v.y += 1.98 * sc + (a.spec.look.hat !== 'none' ? 0.3 : 0.05);
        this.v.project(this.camera);
        const x = (this.v.x * 0.5 + 0.5) * this.w;
        const y = (-this.v.y * 0.5 + 0.5) * this.h;
        if (a.label.classList.contains('crowded')) {
          const spacing = this.tall ? 1.38 : 1.65;
          const depth = a.pos.distanceTo(this.camera.position);
          a.label.style.width = Math.max(24, Math.floor(spacing * this.h / (2 * TAN * depth)) - 6) + 'px';
        } else if (a.label.style.width) a.label.style.width = '';
        const anchorY = this.spec.namesBelow ? '4px' : '-100%';
        a.label.style.transform = `translate(-50%,${anchorY}) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
        a.label.style.opacity = this.v.z < 1 ? '' : '0';
      }
    }

    // keep the space behind the title clear on the home screen
    this.world.foregroundClouds.visible = mode !== 'ring';
    this.world.orb.visible = mode !== 'solo' && mode !== 'home';
    for (const w of [...this.world.windmills, ...this.world.islets]) w.visible = mode !== 'home';
    this.world.update(t, dt);
    this.renderer.render(this.scene, this.camera);
  };
}
