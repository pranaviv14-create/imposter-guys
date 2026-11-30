import * as THREE from 'three';

export type Expr = 'idle' | 'happy' | 'nervous' | 'sus' | 'sad' | 'shock' | 'talk' | 'think';
const INK = '#2b1b4e';

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Paints the built-in cartoon face (used when the camera is off) on a transparent square.
 * `s` is the square size in px, `blink` 0..1 (1 = eyes closed), `t` seconds for mouth motion.
 */
export function drawDefaultFace(ctx: CanvasRenderingContext2D, s: number, style: string, expr: Expr, blink: number, t: number) {
  ctx.clearRect(0, 0, s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const ex = 0.17 * s; // eye offset from centre
  const ey = 0.43 * s;
  const cx = s / 2;
  let rx = 0.062 * s;
  let ry = 0.088 * s;
  let lookX = 0;
  let lookY = 0;
  if (expr === 'shock') { rx *= 1.25; ry *= 1.3; }
  if (expr === 'nervous') { rx *= 0.8; ry *= 0.8; lookX = Math.sin(t * 3) * 0.02 * s; }
  if (expr === 'sus') lookX = Math.sin(t * 1.5) * 0.03 * s;
  if (expr === 'think') { lookX = 0.02 * s; lookY = -0.025 * s; }

  // cheeks
  ctx.fillStyle = 'rgba(255,105,150,0.55)';
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + d * 0.29 * s, 0.56 * s, 0.06 * s, 0.04 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const arcEyes = expr === 'happy' || expr === 'sad';
  for (const d of [-1, 1]) {
    const x = cx + d * ex + lookX;
    const y = ey + lookY;
    const wink = style === 'cheeky' && d === 1 && expr !== 'shock';
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineWidth = 0.035 * s;
    if (arcEyes || wink || blink > 0.6) {
      ctx.beginPath();
      if (expr === 'sad' && !wink) ctx.arc(x, y - ry * 0.6, rx * 1.1, Math.PI * 0.15, Math.PI * 0.85);
      else if (blink > 0.6 && !arcEyes && !wink) { ctx.moveTo(x - rx, y); ctx.lineTo(x + rx, y); }
      else ctx.arc(x, y + ry * 0.5, rx * 1.1, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      continue;
    }
    if (style === 'star') {
      ctx.fillStyle = '#ffb703';
      ctx.strokeStyle = INK;
      star(ctx, x, y, ry * 1.25);
      ctx.lineWidth = 0.018 * s;
      ctx.stroke();
      continue;
    }
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    // glossy highlights
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x - rx * 0.3, y - ry * 0.38, rx * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + rx * 0.3, y + ry * 0.35, rx * 0.16, 0, Math.PI * 2);
    ctx.fill();
    // lids
    const lid = style === 'sleepy' ? 0.5 : expr === 'sus' ? 0.42 : 0;
    if (lid) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillRect(x - rx * 1.3, y - ry * 1.2, rx * 2.6, ry * 2.2 * lid);
      ctx.restore();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.028 * s;
      ctx.beginPath();
      const ly = y - ry * 1.2 + ry * 2.2 * lid;
      ctx.moveTo(x - rx * 1.15, ly);
      ctx.lineTo(x + rx * 1.15, ly);
      ctx.stroke();
    }
  }

  // mouth
  const my = 0.62 * s;
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = 0.032 * s;
  ctx.beginPath();
  if (expr === 'happy') {
    ctx.moveTo(cx - 0.09 * s, my - 0.01 * s);
    ctx.quadraticCurveTo(cx, my + 0.13 * s, cx + 0.09 * s, my - 0.01 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff6b8f';
    ctx.beginPath();
    ctx.ellipse(cx, my + 0.055 * s, 0.035 * s, 0.02 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expr === 'shock') {
    ctx.ellipse(cx, my + 0.03 * s, 0.04 * s, 0.055 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expr === 'talk') {
    const open = 0.012 * s + Math.abs(Math.sin(t * 9)) * 0.04 * s;
    ctx.ellipse(cx, my + 0.02 * s, 0.05 * s, open, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expr === 'sad') {
    ctx.moveTo(cx - 0.07 * s, my + 0.05 * s);
    ctx.quadraticCurveTo(cx, my - 0.02 * s, cx + 0.07 * s, my + 0.05 * s);
    ctx.stroke();
  } else if (expr === 'nervous') {
    ctx.moveTo(cx - 0.08 * s, my + 0.02 * s);
    for (let i = 1; i <= 4; i++) ctx.lineTo(cx - 0.08 * s + i * 0.04 * s, my + 0.02 * s + (i % 2 ? -0.02 : 0.02) * s);
    ctx.stroke();
    ctx.fillStyle = '#7fd6ff';
    ctx.beginPath();
    ctx.ellipse(cx + 0.33 * s, 0.33 * s, 0.025 * s, 0.04 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expr === 'sus') {
    ctx.moveTo(cx - 0.06 * s, my + 0.025 * s);
    ctx.lineTo(cx + 0.06 * s, my + 0.015 * s);
    ctx.stroke();
  } else if (expr === 'think') {
    ctx.arc(cx + 0.03 * s, my + 0.02 * s, 0.022 * s, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(cx - 0.07 * s, my);
    ctx.quadraticCurveTo(cx, my + 0.075 * s, cx + 0.07 * s, my);
    ctx.stroke();
    if (style === 'cheeky') {
      ctx.fillStyle = '#ff6b8f';
      ctx.beginPath();
      ctx.ellipse(cx + 0.025 * s, my + 0.055 * s, 0.028 * s, 0.035 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Writes an RGBA square into the "packed" layout: colour on the left half, alpha mask on the right. */
export function packInto(dst: CanvasRenderingContext2D, rgba: HTMLCanvasElement, scratch: HTMLCanvasElement, size: number, backdrop: string) {
  dst.globalCompositeOperation = 'source-over';
  dst.fillStyle = backdrop;
  dst.fillRect(0, 0, size, size);
  dst.drawImage(rgba, 0, 0, size, size);
  const m = scratch.getContext('2d')!;
  scratch.width = scratch.height = size;
  m.fillStyle = '#fff';
  m.fillRect(0, 0, size, size);
  m.globalCompositeOperation = 'destination-in';
  m.drawImage(rgba, 0, 0, size, size);
  m.globalCompositeOperation = 'source-over';
  dst.fillStyle = '#000';
  dst.fillRect(size, 0, size, size);
  dst.drawImage(scratch, size, 0);
}

export interface FaceMaterial extends THREE.MeshPhysicalMaterial {
  userData: { uPacked: { value: number } };
}

/**
 * The face surface material. It is a normal lit PBR material (so the face picks up the
 * scene's lighting and shadows like the rest of the suit) whose albedo comes from either
 *   - a "packed" live face frame: colour in the left half, soft matte in the right half, or
 *   - the RGBA cartoon face canvas.
 * Alpha is feathered, so the face melts into whatever suit colour/pattern is underneath.
 */
export function makeFaceMaterial(): FaceMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.5, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }) as FaceMaterial;
  const uPacked = { value: 0 };
  mat.userData.uPacked = uPacked;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPacked = uPacked;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uPacked;')
      .replace(
        '#include <map_fragment>',
        `
        #ifdef USE_MAP
          vec2 fuv = vMapUv;
          float fm;
          vec3 fc;
          if (uPacked > 0.5) {
            fc = texture2D(map, vec2(clamp(fuv.x, 0.01, 0.99) * 0.5, fuv.y)).rgb;
            // the matte travels through the video codec as luma; undo the sRGB decode
            fm = pow(texture2D(map, vec2(0.5 + clamp(fuv.x, 0.01, 0.99) * 0.5, fuv.y)).g, 1.0 / 2.2);
            // a firm edge: video compression softens the matte, which let the white suit show through the face
            fm = smoothstep(0.18, 0.55, fm);
            // gentle grade so webcam footage sits in the candy-coloured world
            float l = dot(fc, vec3(0.299, 0.587, 0.114));
            fc = mix(vec3(l), fc, 1.12) * 1.04;
          } else {
            vec4 t = texture2D(map, fuv);
            fc = t.rgb; fm = t.a;
          }
          diffuseColor = vec4(fc, fm * opacity);
        #endif
        `,
      )
      // a touch of self-illumination keeps faces readable when the character turns from the sun
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * (uPacked > 0.5 ? 0.22 : 0.12);');
  };
  mat.customProgramCacheKey = () => 'ig-face-v1';
  return mat;
}
