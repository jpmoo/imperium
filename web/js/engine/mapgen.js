import { RNG, fbm } from './rng.js';
import { WORLDS, SIZES } from './defs.js';

const N8 = [[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];

export function components(w, h, inside) {
  const id = new Int16Array(w * h).fill(-1), sizes = [];
  for (let s = 0; s < w * h; s++) {
    if (id[s] >= 0 || !inside(s)) continue;
    const n = sizes.length, stack = [s]; id[s] = n; let size = 0;
    while (stack.length) {
      const c = stack.pop(), x = c % w, y = (c / w) | 0; size++;
      for (const [dx, dy] of N8) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx; if (id[k] < 0 && inside(k)) { id[k] = n; stack.push(k); }
      }
    }
    sizes.push(size);
  }
  return { id, sizes };
}

const A = ['Ar','Vel','Kor','Tha','Mir','Os','Cal','Dre','Sol','Ny','Ber','Hal','Ix','Jun','Lor','Pra','Quil','Ras','Sev','Tor','Um','Vash','Wyn','Zer','Eri','Fal','Gar','Ond'];
const B = ['a','e','i','o','ari','en','ova','un','ist','','ama','or'];
const C = ['dis','ne','th','ra','gate','mar','port','hold','sk','lon','x','reach','va','tis','grad','mere'];

function attempt(seed, w, h, landFrac) {
  const rng = new RNG(seed), N = w * h, f = new Float32Array(N), sc = 8.5;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
    f[y * w + x] = edge < 2 ? -9 : fbm(x / sc, y / sc, seed, 4) - Math.max(0, 5 - edge) * 0.035;
  }
  const cut = Float32Array.from(f).sort()[Math.floor(N * (1 - landFrac))];
  const land = new Uint8Array(N);
  for (let i = 0; i < N; i++) land[i] = f[i] > cut ? 1 : 0;
  // every ocean sector must be reachable from every other: lakes become land; specks of land go
  const sea = components(w, h, (i) => !land[i]);
  let main = 0; sea.sizes.forEach((s, i) => { if (s > sea.sizes[main]) main = i; });
  for (let i = 0; i < N; i++) if (!land[i] && sea.id[i] !== main) land[i] = 1;
  let con = components(w, h, (i) => land[i]);
  for (let i = 0; i < N; i++) if (land[i] && con.sizes[con.id[i]] < 5) land[i] = 0;
  con = components(w, h, (i) => land[i]);

  const isPort = (i) => { const x = i % w, y = (i / w) | 0; return N8.some(([a, b]) => !land[(y + b) * w + x + a]); };
  const byCon = con.sizes.map(() => []);
  for (let i = 0; i < N; i++) if (land[i]) byCon[con.id[i]].push(i);
  const cities = [], used = new Set();
  const name = () => { for (;;) { const n = rng.pick(A) + rng.pick(B) + rng.pick(C); if (!used.has(n) && n.length < 11) { used.add(n); return n; } } };
  byCon.forEach((cells, c) => {
    const want = Math.max(1, Math.round(cells.length / 30 + rng.next() * 0.6 - 0.3));
    const pool = rng.shuffle(cells.slice()); let made = 0;
    for (const spacing of [3.6, 2.9]) for (const i of pool) {
      if (made >= want) break;
      const x = i % w, y = (i / w) | 0, port = isPort(i);
      if (!port && made % 5 < 3) continue;       // about three in five are ports
      if (cities.some((q) => Math.hypot(q.x - x, q.y - y) < spacing)) continue;
      cities.push({ x, y, port, con: c, name: name() }); made++;
    }
  });

  // two fair starts: different continents, similar prospects, far apart
  const count = byCon.map((_, c) => cities.filter((q) => q.con === c).length);
  let best = null;
  for (const a of cities) for (const b of cities) {
    if (!a.port || !b.port || a.con >= b.con || count[a.con] < 3 || count[b.con] < 3) continue;
    const d = Math.hypot(a.x - b.x, a.y - b.y); if (d < w * 0.33) continue;
    const score = d / w * 3 - Math.abs(count[a.con] - count[b.con]) - Math.abs(byCon[a.con].length - byCon[b.con].length) / 40 + Math.min(count[a.con], count[b.con], 6) * 0.5;
    if (!best || score > best.score) best = { score, a, b };
  }
  if (!best || Math.abs(count[best.a.con] - count[best.b.con]) > 3 || cities.length < 10) return null;
  const starts = rng.next() < 0.5 ? [best.a, best.b] : [best.b, best.a];
  return { land, cities: cities.map(({ con: _c, ...q }, id) => ({ id, ...q })), starts: starts.map((s) => cities.indexOf(s)) };
}

export function generateMap({ seed, size, world }) {
  const { w, h } = SIZES[size];
  for (let i = 0; i < 400; i++) {
    const m = attempt((seed + i * 7919) >>> 0, w, h, WORLDS[world].land);
    if (m) return { w, h, ...m };
  }
  throw new Error('No playable map from this seed');
}
