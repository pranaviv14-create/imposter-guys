// Pre-compresses the built site once at build time (brotli + gzip), so the game server can send
// small files without spending CPU on every request. The JS shrinks ~4x, the face model wasm ~3.5x.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const ROOT = process.argv[2] ?? 'dist';
const OK = /\.(js|mjs|css|html|svg|json|webmanifest|wasm|task|txt)$/;
let before = 0, after = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    if (statSync(file).isDirectory()) { walk(file); continue; }
    if (!OK.test(name) || statSync(file).size < 1024) continue;
    const raw = readFileSync(file);
    const big = raw.length > 2_000_000;
    const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: big ? 9 : 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
    const gz = gzipSync(raw, { level: 9 });
    if (br.length < raw.length * 0.9) writeFileSync(`${file}.br`, br);
    if (gz.length < raw.length * 0.9) writeFileSync(`${file}.gz`, gz);
    before += raw.length; after += Math.min(br.length, raw.length);
  }
}
walk(ROOT);
console.log(`compressed ${ROOT}: ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB (brotli)`);
