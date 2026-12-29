// What the land is like, sector by sector: how high it stands and whether it is wooded. Worked out
// from the planet's seed, so it is never saved, and the picture is drawn from the same numbers.
import { fbm, noise2 } from './rng.js';

const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
/** How mountainous a point is, 0 to 1, before the coast is taken into account. */
export const upland = (x, y, seed) => ss(0.56, 0.74, fbm(x * 0.16, y * 0.16, (seed % 9973) + 31, 3));
/** How wooded a point is; woods stand where this passes the world's THICKET. */
export const woodiness = (x, y, seed) => fbm(x * 0.33, y * 0.33, (seed % 9973) + 90, 3) + (noise2(x * 2.2, y * 2.2, (seed % 9973) + 91) - 0.5) * 0.22;
export const THICKET = { temperate: 0.535, ocean: 0.53, arid: 0.655, ice: 0.58 };

/** high: 0 low ground, 1 hills, 2 mountains. wood: 1 where a forest stands. */
export function terrainOf({ w, h, land, seed, world, cities }) {
  const level = new Uint8Array(w * h), wood = new Uint8Array(w * h), at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : land[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!at(x, y)) continue; const i = y * w + x; let n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) n += at(x + a, y + b);
    const m = upland(x + 0.5, y + 0.5, seed) * ss(0.45, 1, n / 9); level[i] = m > 0.7 ? 2 : m > 0.28 ? 1 : 0;
    let q = 0; for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) q += woodiness(x + (a + 0.5) / 3, y + (b + 0.5) / 3, seed) > THICKET[world] ? 1 : 0;
    wood[i] = q >= 5 && level[i] < 2 ? 1 : 0;
  }
  for (const c of cities) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (at(c.x + a, c.y + b)) { wood[(c.y + b) * w + c.x + a] = 0; if (!a && !b) level[c.y * w + c.x] = 0; }
  return { high: level, wood };
}
