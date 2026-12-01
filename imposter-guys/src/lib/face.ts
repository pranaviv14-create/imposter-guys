import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import { drawDefaultFace, packInto } from '../three/faceTex';
import { createStore } from './store';

/**
 * Live face capture.
 *
 *   camera -> MediaPipe Face Landmarker (478 landmarks) -> the face is cut out along its
 *   contour, rotated upright, centred and scaled -> written into a small "packed" canvas:
 *   [ face colour | soft matte ].
 *
 * That packed canvas is BOTH the texture on your own character and the only thing that is
 * ever sent to other players (via WebRTC, canvas.captureStream). Your raw camera image and
 * your room never leave the device, and nothing is recorded.
 */
export const FACE_SIZE = 256;

export interface FaceState {
  state: 'off' | 'starting' | 'on' | 'denied' | 'unsupported' | 'error';
  /** 'track' = landmark tracking, 'basic' = centred oval crop (tracking model unavailable) */
  mode: 'track' | 'basic';
  /** a face is currently detected */
  tracking: boolean;
  message?: string;
}
export const faceStore = createStore<FaceState>({ state: 'off', mode: 'track', tracking: false });

// MediaPipe's canonical face-contour landmark loop
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

class FaceCam {
  /** packed output: left half colour, right half matte */
  readonly canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private cut = document.createElement('canvas');
  private cutCtx: CanvasRenderingContext2D;
  private scratch = document.createElement('canvas');
  private probe = document.createElement('canvas');
  private video = document.createElement('video');
  private camStream: MediaStream | null = null;
  private outStream: MediaStream | null = null;
  private landmarker: FaceLandmarker | null = null;
  private loading: Promise<void> | null = null;
  private raf = 0;
  private lastRun = 0;
  private lastSeen = 0;
  private frame = 0;
  private gain = 1;
  private skin = 'rgb(200,160,140)';
  // smoothed alignment
  private sm: { cx: number; cy: number; k: number; roll: number } | null = null;
  /** which cartoon face to show while no face is in view */
  fallbackStyle = 'classic';
  /** incremented every time the packed canvas is redrawn */
  version = 0;

  constructor() {
    this.canvas.width = FACE_SIZE * 2;
    this.canvas.height = FACE_SIZE;
    this.ctx = this.canvas.getContext('2d')!;
    this.cut.width = this.cut.height = FACE_SIZE;
    this.cutCtx = this.cut.getContext('2d', { willReadFrequently: false })!;
    this.probe.width = this.probe.height = 8;
    this.video.muted = true;
    this.video.playsInline = true;
    this.paintFallback(0);
  }

  /** bumped by stop(): a permission prompt that resolves after stop() must not turn the camera back on */
  private gen = 0;

  get on() { return faceStore.get().state === 'on'; }

  async start(): Promise<boolean> {
    const st = faceStore.get().state;
    if (st === 'on' || st === 'starting') return true;
    if (!navigator.mediaDevices?.getUserMedia) {
      faceStore.set({ state: 'unsupported', mode: 'basic', tracking: false, message: 'This browser has no camera access (HTTPS is required).' });
      return false;
    }
    faceStore.set({ state: 'starting', mode: 'track', tracking: false });
    const gen = this.gen;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false });
      if (gen !== this.gen) { stream.getTracks().forEach((t) => t.stop()); return false; } // the player left while the prompt was open
      this.camStream = stream;
    } catch (e) {
      if (gen !== this.gen) return false;
      const denied = (e as DOMException)?.name === 'NotAllowedError' || (e as DOMException)?.name === 'SecurityError';
      faceStore.set({ state: denied ? 'denied' : 'error', mode: 'track', tracking: false, message: denied ? 'Camera permission was declined.' : 'No camera could be started.' });
      return false;
    }
    this.video.srcObject = this.camStream;
    try { await this.video.play(); } catch { /* will play on next gesture */ }
    if (gen !== this.gen || !this.camStream) return false; // stopped while the video was starting
    this.camStream.getVideoTracks()[0]?.addEventListener('ended', () => this.stop());
    faceStore.set({ state: 'on', mode: 'track', tracking: false });
    this.loading ??= this.loadModel();
    this.sm = null;
    this.lastSeen = 0;
    cancelAnimationFrame(this.raf);
    this.loop();
    return true;
  }

  stop() {
    this.gen++;
    cancelAnimationFrame(this.raf);
    this.camStream?.getTracks().forEach((t) => t.stop());
    this.camStream = null;
    this.video.srcObject = null;
    this.paintFallback(0);
    if (faceStore.get().state === 'on' || faceStore.get().state === 'starting') faceStore.set({ state: 'off', mode: 'track', tracking: false });
  }

  /** The processed face as a MediaStream for WebRTC (created lazily, stays valid across camera toggles). */
  getStream(): MediaStream {
    if (!this.outStream) this.outStream = this.canvas.captureStream(15);
    return this.outStream;
  }

  private async loadModel() {
    try {
      const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      const make = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/mediapipe/face_landmarker.task', delegate },
        runningMode: 'VIDEO', numFaces: 1,
      });
      try { this.landmarker = await make('GPU'); } catch { this.landmarker = await make('CPU'); }
    } catch (e) {
      console.warn('Face tracking model unavailable, using basic oval crop', e);
      this.landmarker = null;
      if (this.on) faceStore.set({ ...faceStore.get(), mode: 'basic' });
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    if (now - this.lastRun < 40) return; // ~24 fps is plenty for a face
    const v = this.video;
    if (!this.camStream || v.readyState < 2 || !v.videoWidth) return;
    this.lastRun = now;
    this.frame++;

    let pts: { x: number; y: number }[] | null = null;
    let eyes: [{ x: number; y: number }, { x: number; y: number }] | null = null;
    const basic = faceStore.get().mode === 'basic';
    if (this.landmarker) {
      try {
        const res = this.landmarker.detectForVideo(v, now);
        const lm = res.faceLandmarks?.[0];
        if (lm) {
          const W = v.videoWidth;
          const H = v.videoHeight;
          pts = OVAL.map((i) => ({ x: lm[i].x * W, y: lm[i].y * H }));
          eyes = [{ x: lm[33].x * W, y: lm[33].y * H }, { x: lm[263].x * W, y: lm[263].y * H }];
        }
      } catch (e) {
        console.warn('face detect failed', e);
      }
    } else if (basic) {
      // no model: a fixed oval in the middle of the picture
      const W = v.videoWidth;
      const H = v.videoHeight;
      const ry = Math.min(W, H) * 0.36;
      const rx = ry * 0.76;
      pts = Array.from({ length: 36 }, (_, i) => {
        const a = -Math.PI / 2 + (i / 36) * Math.PI * 2;
        return { x: W / 2 + Math.cos(a) * rx, y: H / 2 + Math.sin(a) * ry };
      });
      eyes = [{ x: W / 2 - 1, y: H / 2 }, { x: W / 2 + 1, y: H / 2 }];
    }

    if (pts && eyes) {
      this.lastSeen = now;
      this.paintFace(pts, eyes);
      if (!faceStore.get().tracking) faceStore.set({ ...faceStore.get(), tracking: true });
    } else if (now - this.lastSeen > 1200) {
      this.paintFallback(now / 1000);
      if (faceStore.get().tracking) faceStore.set({ ...faceStore.get(), tracking: false });
      this.sm = null;
    }
  };

  private paintFace(pts: { x: number; y: number }[], eyes: [{ x: number; y: number }, { x: number; y: number }]) {
    const S = FACE_SIZE;
    const v = this.video;
    // alignment: centre of the contour, upright (eye line horizontal), contour height fills ~86% of the square
    let cx = 0, cy = 0, minY = Infinity, maxY = -Infinity;
    for (const p of pts) { cx += p.x; cy += p.y; }
    cx /= pts.length;
    cy /= pts.length;
    const roll = Math.atan2(eyes[1].y - eyes[0].y, eyes[1].x - eyes[0].x);
    const cos = Math.cos(-roll), sin = Math.sin(-roll);
    for (const p of pts) { const y = (p.x - cx) * sin + (p.y - cy) * cos; minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const k = (S * 0.86) / Math.max(20, maxY - minY);
    const a = this.sm ? 0.45 : 1; // temporal smoothing kills landmark jitter
    const sm = (this.sm ??= { cx, cy, k, roll });
    sm.cx += (cx - sm.cx) * a;
    sm.cy += (cy - sm.cy) * a;
    sm.k += (k - sm.k) * a;
    sm.roll += (roll - sm.roll) * a;

    const align = (c: CanvasRenderingContext2D, ox: number, shrink: number) => {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.translate(ox + S / 2, S / 2);
      c.scale(-shrink, shrink); // mirrored, like a mirror
      c.rotate(-sm.roll);
      c.scale(sm.k, sm.k);
      c.translate(-sm.cx, -sm.cy);
    };
    const contour = (c: CanvasRenderingContext2D) => {
      c.beginPath();
      // smooth closed curve through the contour points
      const n = pts.length;
      c.moveTo((pts[n - 1].x + pts[0].x) / 2, (pts[n - 1].y + pts[0].y) / 2);
      for (let i = 0; i < n; i++) {
        const q = pts[(i + 1) % n];
        c.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + q.x) / 2, (pts[i].y + q.y) / 2);
      }
      c.closePath();
    };

    // 1) cut the face out of the camera frame (everything outside the contour is discarded on-device)
    const cc = this.cutCtx;
    cc.setTransform(1, 0, 0, 1, 0, 0);
    cc.globalCompositeOperation = 'source-over';
    cc.clearRect(0, 0, S, S);
    if ('filter' in cc) cc.filter = `brightness(${this.gain.toFixed(2)})`;
    align(cc, 0, 1);
    cc.drawImage(v, 0, 0);
    if ('filter' in cc) cc.filter = 'none';
    cc.globalCompositeOperation = 'destination-in';
    align(cc, 0, 1.03);
    contour(cc);
    cc.fillStyle = '#fff';
    cc.fill();
    cc.globalCompositeOperation = 'source-over';

    // 2) auto exposure + skin tone probe (cheap: 8x8 px, every few frames)
    if (this.frame % 8 === 1) {
      const pc = this.probe.getContext('2d', { willReadFrequently: true })!;
      pc.clearRect(0, 0, 8, 8);
      pc.drawImage(this.cut, S * 0.25, S * 0.25, S * 0.5, S * 0.5, 0, 0, 8, 8);
      const d = pc.getImageData(0, 0, 8, 8).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      if (n) {
        r /= n; g /= n; b /= n;
        this.skin = `rgb(${r | 0},${g | 0},${b | 0})`;
        const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255 / this.gain;
        const want = Math.min(1.7, Math.max(0.75, 0.6 / Math.max(0.05, luma)));
        this.gain += (want - this.gain) * 0.25;
      }
    }

    // 3) packed frame: colour (padded with the sampled skin tone so codec edges stay clean) + feathered matte
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.shadowBlur = 0;
    c.fillStyle = this.skin;
    c.fillRect(0, 0, S, S);
    c.drawImage(this.cut, 0, 0);
    c.fillStyle = '#000';
    c.fillRect(S, 0, S, S);
    c.save();
    c.beginPath();
    c.rect(S, 0, S, S);
    c.clip();
    align(c, S, 0.9);
    contour(c);
    c.shadowColor = '#fff';
    c.shadowBlur = S * 0.055; // feather (works in every browser, unlike canvas filters)
    c.fillStyle = '#fff';
    c.fill();
    c.restore();
    c.shadowBlur = 0;
    this.version++;
  }

  private rgba = document.createElement('canvas');
  private paintFallback(t: number) {
    const S = FACE_SIZE;
    this.rgba.width = this.rgba.height = S;
    drawDefaultFace(this.rgba.getContext('2d')!, S, this.fallbackStyle, 'idle', Math.sin(t * 1.3) > 0.97 ? 1 : 0, t);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    packInto(this.ctx, this.rgba, this.scratch, S, '#2b1b4e');
    this.version++;
  }
}

export const faceCam = new FaceCam();
