import * as THREE from 'three';
import { toy } from './Character';

type Tick = (t: number, dt: number) => void;

function m(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number] = [0, 0, 0], r: [number, number, number] = [0, 0, 0], s: [number, number, number] | number = 1, shadow = true) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(...p);
  mesh.rotation.set(...r);
  if (typeof s === 'number') mesh.scale.setScalar(s); else mesh.scale.set(...s);
  mesh.castShadow = shadow;
  mesh.receiveShadow = shadow;
  parent.add(mesh);
  return mesh;
}

function floorTexture() {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const c = S / 2;
  // sunburst
  for (let i = 0; i < 24; i++) {
    g.fillStyle = i % 2 ? '#fff4dc' : '#ffe9c2';
    g.beginPath();
    g.moveTo(c, c);
    g.arc(c, c, c, (i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2);
    g.fill();
  }
  const ring = (r: number, w: number, col: string) => { g.strokeStyle = col; g.lineWidth = w * S; g.beginPath(); g.arc(c, c, r * c, 0, Math.PI * 2); g.stroke(); };
  ring(0.955, 0.05, '#ff7eb6');
  ring(0.885, 0.014, '#ffffff');
  ring(0.62, 0.02, '#8fdcff');
  ring(0.27, 0.035, '#b79bff');
  g.fillStyle = '#d9c8ff';
  g.beginPath();
  g.arc(c, c, 0.25 * c, 0, Math.PI * 2);
  g.fill();
  // star in the middle
  g.fillStyle = '#ffffff';
  g.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = (k % 2 ? 0.075 : 0.17) * c;
    g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
  }
  g.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function stripeTexture(a: string, b: string, n: number) {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 8;
  const g = cv.getContext('2d')!;
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect((i / n) * 256, 0, 256 / n + 1, 8); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function questionTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 256;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#7a5cff';
  g.fillRect(0, 0, 512, 256);
  g.font = '900 170px "Titan One", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const x of [128, 384]) {
    g.fillStyle = '#2b1b4e';
    g.fillText('?', x + 6, 140);
    g.fillStyle = '#ffd23f';
    g.fillText('?', x, 132);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The floating candy-island arena and everything around it. */
export class World {
  group = new THREE.Group();
  private ticks: Tick[] = [];
  private confetti: THREE.InstancedMesh;
  private confVel: THREE.Vector3[] = [];
  private confPos: THREE.Vector3[] = [];
  private confRot: THREE.Vector3[] = [];
  private confLife = 0;
  foregroundClouds = new THREE.Group();
  orb = new THREE.Group();
  /** the two candy windmills (hidden on the home screen, where they would sit behind the title) */
  windmills: THREE.Group[] = [];
  /** distant floating islands (also hidden on the home screen) */
  islets: THREE.Group[] = [];

  constructor() {
    const G = this.group;
    // ---------- sky
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(140, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
        uniforms: {},
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `varying vec3 vP;
          void main(){
            float h = vP.y;
            vec3 top = vec3(0.20,0.56,1.0), mid = vec3(0.50,0.82,1.0), hor = vec3(1.0,0.84,0.93), low = vec3(1.0,0.91,0.70);
            vec3 c = mix(hor, mid, smoothstep(0.0,0.28,h));
            c = mix(c, top, smoothstep(0.25,0.9,h));
            c = mix(c, low, smoothstep(0.0,-0.35,h));
            // soft sun glow
            float sun = pow(max(dot(vP, normalize(vec3(0.45,0.5,-0.75))),0.0), 22.0);
            c += vec3(1.0,0.95,0.75) * sun * 0.55;
            gl_FragColor = vec4(c,1.0);
          }`,
      }),
    );
    G.add(sky);

    // ---------- main island
    const top = m(G, new THREE.CylinderGeometry(6.4, 6.4, 0.5, 72), [
      new THREE.MeshStandardMaterial({ map: stripeTexture('#ff7eb6', '#ffffff', 36), roughness: 0.6 }),
      new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.75 }),
      toy('#ff7eb6'),
    ] as unknown as THREE.Material, [0, -0.25, 0]);
    top.castShadow = false;
    m(G, new THREE.TorusGeometry(6.4, 0.22, 14, 72), toy('#ff5fa2'), [0, -0.02, 0], [Math.PI / 2, 0, 0]);
    m(G, new THREE.CylinderGeometry(6.0, 3.2, 1.6, 48), toy('#8b5cf6', { rough: 0.7, coat: 0.1 }), [0, -1.3, 0]);
    m(G, new THREE.CylinderGeometry(3.2, 0.8, 1.8, 40), toy('#6a45d8', { rough: 0.7, coat: 0.1 }), [0, -3.0, 0]);
    m(G, new THREE.TorusGeometry(4.7, 0.3, 12, 60), toy('#ffd23f'), [0, -1.25, 0], [Math.PI / 2, 0, 0]);

    // ---------- inflatable arches behind the stage
    const archCols = ['#38b6ff', '#ffd23f', '#ff5fa2'];
    archCols.forEach((col, i) => {
      const r = 5.6 - i * 1.25;
      const a = m(G, new THREE.TorusGeometry(r, 0.42, 18, 56, Math.PI), toy(col, { coat: 0.8, rough: 0.3 }), [0, -0.1, -5.4 + i * 0.1]);
      const phase = i;
      this.ticks.push((t) => { a.scale.y = 1 + Math.sin(t * 1.4 + phase) * 0.012; });
    });

    // ---------- the mystery orb (the "secret word" lives here)
    const orb = this.orb;
    const qTex = questionTexture();
    qTex.wrapS = THREE.RepeatWrapping;
    m(orb, new THREE.SphereGeometry(0.62, 40, 28), new THREE.MeshPhysicalMaterial({ map: qTex, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 }));
    const ringA = m(orb, new THREE.TorusGeometry(0.95, 0.045, 10, 48), toy('#ffd23f', { emissive: 0.4 }), [0, 0, 0], [1.2, 0, 0]);
    const ringB = m(orb, new THREE.TorusGeometry(1.12, 0.035, 10, 48), toy('#ff5fa2', { emissive: 0.4 }), [0, 0, 0], [0.4, 0.6, 0]);
    orb.position.set(0, 3.9, -3.6);
    G.add(orb);
    this.ticks.push((t, dt) => {
      orb.children[0].rotation.y += dt * 0.7;
      orb.position.y = 3.9 + Math.sin(t * 1.2) * 0.14;
      ringA.rotation.z += dt * 0.9;
      ringB.rotation.y += dt * 0.6;
    });

    // ---------- spinning candy windmills left and right
    for (const d of [-1, 1]) {
      const base = new THREE.Group();
      base.position.set(d * 6.0, 0, -3.6);
      m(base, new THREE.CylinderGeometry(0.2, 0.3, 2.9, 20), new THREE.MeshStandardMaterial({ map: stripeTexture('#ffffff', d > 0 ? '#38b6ff' : '#3ddc97', 6), roughness: 0.5 }), [0, 1.45, 0], [0, 0, 0]);
      m(base, new THREE.SphereGeometry(0.38, 20, 14), toy('#ffd23f'), [0, 0.1, 0], [0, 0, 0], [1, 0.5, 1]);
      const rotor = new THREE.Group();
      rotor.position.set(0, 2.95, 0.28);
      m(rotor, new THREE.SphereGeometry(0.2, 16, 12), toy('#ffd23f'));
      const cols = ['#ff5fa2', '#ffd23f', '#38b6ff', '#3ddc97'];
      for (let i = 0; i < 4; i++) {
        const blade = new THREE.Group();
        m(blade, new THREE.SphereGeometry(0.42, 18, 12), toy(cols[i]), [0, 0.62, 0], [0, 0.35, 0], [0.62, 1.25, 0.12]);
        blade.rotation.z = (i / 4) * Math.PI * 2;
        rotor.add(blade);
      }
      base.add(rotor);
      G.add(base);
      this.windmills.push(base);
      this.ticks.push((_t, dt) => { rotor.rotation.z += dt * 1.1 * d; });
    }

    // ---------- lollipop trees + jelly domes round the rim
    const treeSpots: [number, number, number, string][] = [[-3.6, -4.3, 1.1, '#3ddc97'], [3.7, -4.2, 1.25, '#ff8a3c'], [-5.9, -2.0, 0.9, '#ff5fa2'], [5.9, -1.9, 0.95, '#8b5cf6'], [-1.9, -5.4, 0.8, '#ffd23f'], [2.1, -5.5, 0.85, '#38b6ff']];
    for (const [x, z, s, col] of treeSpots) {
      const tr = new THREE.Group();
      tr.position.set(x, 0, z);
      tr.scale.setScalar(s);
      m(tr, new THREE.CylinderGeometry(0.07, 0.09, 1.5, 10), toy('#ffffff'), [0, 0.75, 0]);
      const head = m(tr, new THREE.SphereGeometry(0.62, 24, 18), toy(col, { coat: 0.9, rough: 0.25 }), [0, 1.75, 0], [0, 0, 0], [1, 1, 0.55]);
      m(tr, new THREE.TorusGeometry(0.3, 0.05, 8, 24), toy('#ffffff'), [0, 1.75, 0.33], [0, 0, 0], 1, false);
      G.add(tr);
      const ph = x;
      this.ticks.push((t) => { tr.rotation.z = Math.sin(t * 1.3 + ph) * 0.04; head.rotation.z = t * 0.2; });
    }
    for (const [x, z, col] of [[-5.8, 2.6, '#3ddc97'], [5.8, 2.5, '#ffd23f'], [-5.2, -3.9, '#38b6ff'], [4.9, -4.3, '#ff5fa2']] as [number, number, string][]) {
      const d = m(G, new THREE.SphereGeometry(0.42, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), toy(col, { coat: 1, rough: 0.2 }), [x, 0, z]);
      const ph = x * 2;
      this.ticks.push((t) => { const k = 1 + Math.sin(t * 2.2 + ph) * 0.06; d.scale.set(1 / k, k, 1 / k); });
    }

    // ---------- bunting between two poles
    const flagCols = ['#ff5fa2', '#ffd23f', '#38b6ff', '#3ddc97', '#8b5cf6', '#ff8a3c'];
    const flagGeo = new THREE.ConeGeometry(0.17, 0.34, 3);
    flagGeo.rotateX(Math.PI);
    flagGeo.scale(1, 1, 0.12);
    for (let i = 0; i <= 26; i++) {
      const u = i / 26;
      const x = -6.2 + u * 12.4;
      const y = 5.3 - Math.sin(u * Math.PI) * 1.0;
      const f = m(G, flagGeo, toy(flagCols[i % flagCols.length], { side: THREE.DoubleSide }), [x, y - 0.17, -6.3], [0, 0, 0], 1, false);
      this.ticks.push((t) => { f.rotation.x = Math.sin(t * 2.6 + i * 0.7) * 0.22; });
    }
    for (const d of [-1, 1]) {
      m(G, new THREE.CylinderGeometry(0.09, 0.12, 5.9, 12), toy('#ffffff'), [d * 6.25, 2.6, -6.3]);
      m(G, new THREE.SphereGeometry(0.2, 16, 12), toy('#ffd23f'), [d * 6.25, 5.6, -6.3]);
    }

    G.add(this.foregroundClouds);
    // ---------- clouds
    const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, emissive: '#bcdcff', emissiveIntensity: 0.35, fog: false });
    const puff = new THREE.SphereGeometry(1, 16, 12);
    for (let i = 0; i < 16; i++) {
      const cl = new THREE.Group();
      const n = 4 + (i % 3);
      for (let k = 0; k < n; k++) m(cl, puff, cloudMat, [(k - n / 2) * 1.2, Math.sin(k * 1.7) * 0.3, Math.cos(k) * 0.4], [0, 0, 0], [1.2 + Math.sin(k * 2.1 + i) * 0.35, 0.8 + Math.cos(k + i) * 0.2, 1], false);
      const ang = (i / 16) * Math.PI * 2 + i * 0.37;
      const rad = 22 + (i % 5) * 7;
      const y = i % 4 === 0 ? -6 - (i % 3) * 2 : 3 + (i % 6) * 2.6;
      // every cloud floats behind the island, so none can drift across the players
      cl.position.set(Math.sin(ang) * rad, y, -Math.abs(Math.cos(ang)) * rad - 14);
      cl.scale.setScalar(1.1 + (i % 4) * 0.5);
      (cl.position.z + cl.scale.z * 2 > -5 ? this.foregroundClouds : G).add(cl);
      const speed = 0.25 + (i % 3) * 0.12;
      this.ticks.push((_t, dt) => { cl.position.x += dt * speed; if (cl.position.x > 60) cl.position.x = -60; });
    }

    // ---------- distant floating islets
    const islets: [number, number, number, number, string][] = [[-15, 1.5, -20, 2.6, '#3ddc97'], [16, 3.5, -24, 3.2, '#ffd23f'], [-26, 6, -34, 4, '#ff8a3c'], [27, 0, -16, 2.2, '#38b6ff'], [4, 8, -40, 4.5, '#ff5fa2']];
    for (const [x, y, z, r, col] of islets) {
      const is = new THREE.Group();
      is.position.set(x, y, z);
      m(is, new THREE.CylinderGeometry(r, r * 0.92, 0.5, 32), toy(col, { rough: 0.6 }), [0, 0, 0], [0, 0, 0], 1, false);
      m(is, new THREE.ConeGeometry(r * 0.9, r * 1.3, 24), toy('#8b5cf6', { rough: 0.8, coat: 0 }), [0, -0.25 - r * 0.65, 0], [Math.PI, 0, 0], 1, false);
      m(is, new THREE.TorusGeometry(r * 0.55, r * 0.12, 12, 30, Math.PI), toy('#ffffff'), [0, 0.25, 0], [0, x * 0.3, 0], 1, false);
      m(is, new THREE.SphereGeometry(r * 0.28, 16, 12), toy('#ff5fa2'), [r * 0.5, 0.25 + r * 0.5, r * 0.2], [0, 0, 0], 1, false);
      m(is, new THREE.CylinderGeometry(r * 0.03, r * 0.03, r * 0.5, 6), toy('#ffffff'), [r * 0.5, 0.25 + r * 0.2, r * 0.2], [0, 0, 0], 1, false);
      G.add(is);
      this.islets.push(is);
      this.ticks.push((t) => { is.position.y = y + Math.sin(t * 0.5 + x) * 0.5; is.rotation.y = t * 0.05; });
    }

    // ---------- balloons drifting up
    for (let i = 0; i < 9; i++) {
      const b = new THREE.Group();
      m(b, new THREE.SphereGeometry(0.34, 18, 14), toy(flagCols[i % flagCols.length], { coat: 1, rough: 0.15 }), [0, 0, 0], [0, 0, 0], [1, 1.2, 1], false);
      m(b, new THREE.CylinderGeometry(0.008, 0.008, 0.9, 4), toy('#ffffff'), [0, -0.85, 0], [0, 0, 0], 1, false);
      const ang = (i / 9) * Math.PI * 2;
      const rad = 8.5 + (i % 3) * 2.5;
      // spread left-right, always well behind the stage so they never float through the players
      const bx = Math.sin(ang) * rad;
      const bz = -8 - Math.abs(Math.cos(ang)) * 3 - (i % 3) * 1.5;
      G.add(b);
      this.ticks.push((t) => {
        const y = ((t * 0.35 + i * 1.7) % 14) - 3;
        b.position.set(bx + Math.sin(t * 0.6 + i) * 0.4, y, bz);
      });
    }

    // ---------- confetti
    const cg = new THREE.PlaneGeometry(0.1, 0.16);
    const cm = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    this.confetti = new THREE.InstancedMesh(cg, cm, 260);
    this.confetti.frustumCulled = false;
    this.confetti.visible = false;
    const col = new THREE.Color();
    for (let i = 0; i < 260; i++) {
      this.confetti.setColorAt(i, col.set(flagCols[i % flagCols.length]));
      this.confVel.push(new THREE.Vector3());
      this.confPos.push(new THREE.Vector3());
      this.confRot.push(new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6));
    }
    G.add(this.confetti);
  }

  burst(at: THREE.Vector3) {
    this.confLife = 4.2;
    this.confetti.visible = true;
    for (let i = 0; i < this.confPos.length; i++) {
      this.confPos[i].copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.2 + Math.random() * 0.6, (Math.random() - 0.5) * 1.2));
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3.5;
      this.confVel[i].set(Math.cos(a) * sp, 3.5 + Math.random() * 4.5, Math.sin(a) * sp);
    }
  }

  private dummy = new THREE.Object3D();
  update(t: number, dt: number) {
    for (const f of this.ticks) f(t, dt);
    if (this.confLife > 0) {
      this.confLife -= dt;
      const d = this.dummy;
      for (let i = 0; i < this.confPos.length; i++) {
        const v = this.confVel[i];
        v.y -= 6.5 * dt;
        v.multiplyScalar(1 - 1.4 * dt);
        this.confPos[i].addScaledVector(v, dt);
        d.position.copy(this.confPos[i]);
        const r = this.confRot[i];
        d.rotation.set(r.x + t * 5, r.y + t * 4, r.z);
        d.scale.setScalar(Math.min(1, this.confLife));
        d.updateMatrix();
        this.confetti.setMatrixAt(i, d.matrix);
      }
      this.confetti.instanceMatrix.needsUpdate = true;
      if (this.confLife <= 0) this.confetti.visible = false;
    }
  }
}
