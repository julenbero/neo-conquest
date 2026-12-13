// Verifica que todas las regiones de vehicle_grid.png, al escalarse con
// scale = VEHICLE_VISIBLE_WIDTH / bbox.width, producen un ancho de
// pantalla de ~80 px (sin distorsión).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const grid = new URL('../public/assets/sprites/vehicle_grid.png', import.meta.url).pathname;
const TARGET_WIDTH = 80;

// Regiones de VEHICLE_GRID_REGIONS en src/systems/TextureGenerator.ts
const regions = [
  [72, 180, 187, 290], [282, 180, 297, 290], [597, 180, 328, 290], [938, 180, 287, 290], [1248, 180, 176, 290], [1442, 180, 275, 290], [1721, 180, 307, 290], [2036, 180, 302, 290], [2340, 180, 297, 290],
  [72, 690, 181, 252], [282, 690, 302, 252], [597, 690, 328, 252], [939, 690, 286, 252], [1248, 690, 171, 252], [1442, 690, 271, 252], [1721, 690, 302, 252], [2036, 690, 295, 252], [2340, 690, 286, 252],
  [72, 1180, 181, 238], [282, 1180, 297, 238], [597, 1180, 328, 238], [944, 1180, 281, 238], [1248, 1180, 176, 238], [1442, 1180, 271, 238], [1722, 1180, 301, 238], [2041, 1180, 291, 238], [2340, 1180, 286, 238],
];

function alphaBounds(x, y, w, h) {
  const args = ['-v', 'error', '-i', grid, '-vf', `crop=${w}:${h}:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'];
  const out = execFileSync('ffmpeg', args, { maxBuffer: 500000 });
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      if (out[(yy * w + xx) * 4 + 3] > 16) {
        if (xx < minX) minX = xx;
        if (xx > maxX) maxX = xx;
        if (yy < minY) minY = yy;
        if (yy > maxY) maxY = yy;
      }
    }
  }
  if (maxX < 0) return null;
  return { width: maxX - minX + 1, height: maxY - minY + 1 };
}

let failed = 0;
for (let i = 0; i < regions.length; i++) {
  const [x, y, w, h] = regions[i];
  const b = alphaBounds(x, y, w, h);
  if (!b || b.width <= 0) { console.error(`region ${i}: vacía`); failed++; continue; }
  const scale = TARGET_WIDTH / b.width;
  const displayWidth = w * scale;
  const ok = Math.abs(displayWidth - TARGET_WIDTH) < 1;
  console.log(`region ${i}: bbox=${b.width}x${b.height} display=${displayWidth.toFixed(1)}x${(h * scale).toFixed(1)} ${ok ? 'OK' : 'FAIL'}`);
  if (!ok) failed++;
}
console.log(failed === 0 ? 'ALL OK' : `${failed} FAILURES`);
process.exit(failed === 0 ? 0 : 1);
