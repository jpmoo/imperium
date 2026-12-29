// Every model in the game, built from simple solids. A soldier is about 0.55 units tall and a
// sector is 10 across. All face +Z. Per-vertex extras:
//   aTeam  how much of the side's colour a surface takes
//   aGlow  how much light it gives off (lamps, windows, engines)
//   aLimb  x: how far it swings when walking, y: the height it swings from
//   aWin   1 on walls that carry windows
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { fogged } from './shared.js';

const col = new THREE.Color();
/** A box with its edges taken off. The bevels shade smoothly from face to face, so edges catch the light. */
function cham(w, h, d, b = Math.min(0.03, Math.min(w, h, d) * 0.24)) {
  const P = [], N = [], X = w / 2, Y = h / 2, Z = d / 2, v = (a, sx, sy, sz) => [[sx * (a === 0 ? X : X - b), sy * (a === 1 ? Y : Y - b), sz * (a === 2 ? Z : Z - b)], [a === 0 ? sx : 0, a === 1 ? sy : 0, a === 2 ? sz : 0]];
  const tri = (a, c, e) => { const [p, q, r] = [a[0], c[0], e[0]], u = q.map((k, i) => k - p[i]), t = r.map((k, i) => k - p[i]), n = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]]; const out = n[0] * (p[0] + q[0] + r[0]) + n[1] * (p[1] + q[1] + r[1]) + n[2] * (p[2] + q[2] + r[2]); for (const k of out < 0 ? [a, e, c] : [a, c, e]) { P.push(...k[0]); N.push(...k[1]); } };
  const quad = (a, c, e, f) => { tri(a, c, e); tri(a, e, f); }, U = [-1, 1];
  for (const s of U) { quad(v(0, s, -1, -1), v(0, s, 1, -1), v(0, s, 1, 1), v(0, s, -1, 1)); quad(v(1, -1, s, -1), v(1, 1, s, -1), v(1, 1, s, 1), v(1, -1, s, 1)); quad(v(2, -1, -1, s), v(2, 1, -1, s), v(2, 1, 1, s), v(2, -1, 1, s)); }
  for (const s of U) for (const t of U) { quad(v(0, s, t, -1), v(0, s, t, 1), v(1, s, t, 1), v(1, s, t, -1)); quad(v(0, s, -1, t), v(0, s, 1, t), v(2, s, 1, t), v(2, s, -1, t)); quad(v(1, -1, s, t), v(1, 1, s, t), v(2, 1, s, t), v(2, -1, s, t)); }
  for (const x of U) for (const y of U) for (const z of U) tri(v(0, x, y, z), v(1, x, y, z), v(2, x, y, z));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return g;
}
class Kit {
  constructor() { this.parts = []; }
  add(geo, color, { at = [0, 0, 0], rot = [0, 0, 0], team = 0, glow = 0, limb = [0, 0], win = 0 } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo; if (!g.attributes.normal) g.computeVertexNormals(); g.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...at);
    const n = g.attributes.position.count, fill = (k, f) => { const a = new Float32Array(n * k); for (let i = 0; i < n; i++) f(a, i); return new THREE.BufferAttribute(a, k); };
    col.set(color);
    const o = new THREE.BufferGeometry(); o.setAttribute('position', g.attributes.position); o.setAttribute('normal', g.attributes.normal);
    o.setAttribute('color', fill(3, (a, i) => { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }));
    o.setAttribute('aTeam', fill(1, (a, i) => { a[i] = team; })); o.setAttribute('aGlow', fill(1, (a, i) => { a[i] = glow; }));
    o.setAttribute('aLimb', fill(2, (a, i) => { a[i * 2] = limb[0]; a[i * 2 + 1] = limb[1]; })); o.setAttribute('aWin', fill(1, (a, i) => { a[i] = win; }));
    this.parts.push(o); return this;
  }
  box(w, h, d, x, y, z, c, o = {}) { return this.add(cham(w, h, d), c, { ...o, at: [x, y, z] }); }
  cyl(r1, r2, h, x, y, z, c, o = {}, seg = 14) { return this.add(new THREE.CylinderGeometry(r1, r2, h, seg), c, { ...o, at: [x, y, z] }); }
  /** A barrel or fuselage lying along Z. */
  rod(r1, r2, len, x, y, z, c, o = {}, seg = 8) { return this.add(new THREE.CylinderGeometry(r1, r2, len, seg), c, { ...o, rot: [Math.PI / 2, 0, 0], at: [x, y, z] }); }
  ball(r, x, y, z, c, o = {}, a = 8, b = 6) { return this.add(new THREE.SphereGeometry(r, a, b), c, { ...o, at: [x, y, z] }); }
  /** A limb: a rounded tube between two points. */
  limb(a, b, r, c, o = {}) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), D = B.clone().sub(A), g = new THREE.CapsuleGeometry(r, D.length(), 2, 7); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.normalize())); const m = A.add(B).multiplyScalar(0.5); return this.add(g, c, { ...o, at: [m.x, m.y, m.z] });
  }
  /** A body turned on a lathe and laid along Z: [z, radius] points, squashed by sx and sy. */
  turned(pts, x, y, z, c, o = {}, sx = 1, sy = 1, seg = 14) { const g = new THREE.LatheGeometry(pts.map(([a, r]) => new THREE.Vector2(Math.max(0.0001, r), a)), seg).rotateX(Math.PI / 2).scale(sx, sy, 1); return this.add(g, c, { ...o, at: [x, y, z] }); }
  /** A profile of [z, y] points, w wide: tracks, hull sides, sloped armour. */
  prism(pts, w, x, c, o = {}, bev = 0.015) { const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(-a, b))), g = new THREE.ExtrudeGeometry(s, { depth: w - bev * 2, bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelSegments: 1 }).translate(0, 0, -(w - bev * 2) / 2).rotateY(Math.PI / 2); g.deleteAttribute('uv'); return this.add(toCreasedNormals(g, 0.7), c, { ...o, at: [x, 0, 0] }); }
  /** A flat plate from [x, z] points, `t` thick: wings and tails. */
  plate(pts, t, x, y, z, c, o = {}) {
    const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, -b))), g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }).rotateX(-Math.PI / 2);
    g.deleteAttribute('uv'); return this.add(g, c, { ...o, at: [x, y, z] });
  }
  /** A ship's hull from cross-sections [z, half beam at deck, half beam at keel, deck height], faired
   *  into curves, flared at the bow, with a dark boot-top and red below the water. */
  hull(sec, keel, c, deck, o = {}) {
    const n = 30, at = (u) => { const f = u * (sec.length - 1), i = Math.min(sec.length - 2, Math.floor(f)), t = f - i, p = (k) => sec[Math.max(0, Math.min(sec.length - 1, k))]; return [0, 1, 2, 3].map((q) => { const [a, b, d, e] = [p(i - 1)[q], p(i)[q], p(i + 1)[q], p(i + 2)[q]]; const v = 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t); return q === 0 ? v : Math.max(q === 3 ? -9 : 0.002, Math.min(Math.max(b, d) * 1.04, v)); }); };
    const S = Array.from({ length: n + 1 }, (_, i) => at(i / n)), X = ([, b, w, h], y) => { const u = Math.max(0, Math.min(1, (y - keel) / (h - keel))); return w + (b - w) * Math.pow(u, 1.25); };
    const mk = (rows, cc, oo) => {
      const A = [], T = (a, b, d) => A.push(...a, ...b, ...d), Q = (a, b, d, e) => { T(a, b, d); T(a, d, e); };
      for (let i = 0; i < n; i++) for (let k = 0; k < rows.length - 1; k++) { const y = (s, r) => (r === 'top' ? s[3] : Math.min(r, s[3])), p = (s, r, m) => [m * X(s, y(s, r)), y(s, r), s[0]], [a, b] = [S[i], S[i + 1]], [hi, lo] = [rows[k], rows[k + 1]]; Q(p(a, hi, 1), p(b, hi, 1), p(b, lo, 1), p(a, lo, 1)); Q(p(a, hi, -1), p(a, lo, -1), p(b, lo, -1), p(b, hi, -1)); if (i === 0) Q(p(a, hi, 1), p(a, lo, 1), p(a, lo, -1), p(a, hi, -1)); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(A, 3)); this.add(toCreasedNormals(g, 0.75), cc, oo);
    };
    const wet = keel < 0; if (wet) { mk(['top', (sec[1][3] + 0.1) * 0.55, 0.1], c, o); mk([0.1, 0.03], '#1c2023', {}); mk([0.03, keel * 0.5, keel], '#6b2a24', {}); } else mk(['top', keel], c, o);
    const D = []; for (let i = 0; i < n; i++) { const [a, b] = [S[i], S[i + 1]]; D.push(-a[1], a[3], a[0], b[1], b[3], b[0], a[1], a[3], a[0], -a[1], a[3], a[0], -b[1], b[3], b[0], b[1], b[3], b[0]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(D, 3)); return this.add(g, deck, {});
  }
  done() { return mergeGeometries(this.parts); }
}
const K = () => new Kit();

// ---- on land ---------------------------------------------------------------------------------
/** True human proportions: long legs, and a head about an eighth of the height. */
function human(g) {
  const p = g.attributes.position, l = g.attributes.aLimb; for (let i = 0; i < p.count; i++) { let y = p.getY(i); if (y > 0.445) { p.setX(i, p.getX(i) * 0.72); p.setZ(i, p.getZ(i) * 0.72); y = 0.505 + (y - 0.445) * 0.74; } else if (y > 0.25) y = 0.3125 + (y - 0.25) * 0.987; else y *= 1.25; p.setY(i, y * 0.98); if (l.getX(i)) l.setY(i, 0.33); }
  g.computeBoundingSphere(); return g;
}
function soldier() {
  const cloth = '#6f6d4d', web = '#494a36', dark = '#26272a', boot = '#2d261f', skin = '#b98a68', k = K();
  for (const s of [-1, 1]) {
    const L = { limb: [s, 0.27] };
    k.limb([s * 0.042, 0.25, 0], [s * 0.05, 0.15, 0.014], 0.036, cloth, L).limb([s * 0.05, 0.14, 0.014], [s * 0.052, 0.06, -0.004], 0.028, cloth, L).box(0.052, 0.042, 0.115, s * 0.053, 0.024, 0.016, boot, L).box(0.05, 0.034, 0.03, s * 0.05, 0.145, 0.036, web, L);
  }
  k.add(new THREE.CapsuleGeometry(0.066, 0.1, 3, 9).scale(1.22, 1, 0.82), cloth, { at: [0, 0.345, 0], team: 0.1 }).box(0.176, 0.125, 0.128, 0, 0.352, 0.002, web).box(0.15, 0.03, 0.11, 0, 0.265, 0, '#33302a');
  for (const x of [-0.055, 0, 0.055]) k.box(0.044, 0.05, 0.026, x, 0.318, 0.072, '#5a5a42');
  k.box(0.128, 0.15, 0.07, 0, 0.36, -0.092, '#44452f').add(new THREE.CapsuleGeometry(0.026, 0.1, 2, 7), '#6b664a', { rot: [0, 0, Math.PI / 2], at: [0, 0.448, -0.092] }).box(0.045, 0.06, 0.03, 0.07, 0.27, -0.07, web);
  // rifle held across the body, a hand on the grip and one under the barrel
  k.limb([0.1, 0.41, 0], [0.112, 0.33, 0.035], 0.029, cloth).limb([0.112, 0.33, 0.035], [0.04, 0.318, 0.105], 0.024, cloth).ball(0.022, 0.034, 0.318, 0.112, skin, {}, 6, 4);
  k.limb([-0.1, 0.41, 0], [-0.105, 0.34, 0.06], 0.029, cloth).limb([-0.105, 0.34, 0.06], [-0.005, 0.338, 0.18], 0.024, cloth).ball(0.022, 0.006, 0.338, 0.19, skin, {}, 6, 4);
  for (const s of [-1, 1]) k.add(new THREE.SphereGeometry(0.033, 8, 6).scale(0.85, 1.15, 1), cloth, { at: [s * 0.1, 0.4, 0], team: 1 });
  k.cyl(0.03, 0.034, 0.05, 0, 0.44, 0.002, skin, {}, 8).add(new THREE.SphereGeometry(0.05, 10, 8).scale(0.92, 1.1, 1), skin, { at: [0, 0.486, 0.008] }).box(0.018, 0.02, 0.02, 0, 0.48, 0.055, skin);
  k.add(new THREE.SphereGeometry(0.067, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.54).scale(1, 0.95, 1.12), '#5c6044', { at: [0, 0.499, 0], team: 0.07 }).cyl(0.071, 0.076, 0.012, 0, 0.497, 0.004, '#4d5139', { team: 0.07 }, 12).box(0.09, 0.02, 0.014, 0, 0.525, 0.066, dark);
  k.box(0.02, 0.034, 0.2, 0.02, 0.35, 0.16, dark).rod(0.007, 0.007, 0.17, 0.02, 0.356, 0.33, dark, {}, 6).box(0.016, 0.055, 0.03, 0.02, 0.313, 0.17, dark).box(0.017, 0.045, 0.09, 0.02, 0.343, 0.035, '#4a3a28').box(0.012, 0.022, 0.05, 0.02, 0.378, 0.15, dark);
  return human(k.done());
}
function tank() {
  const a = '#7c7955', b = '#605f43', m = '#3c3c34', d = '#24251f', k = K();
  const path = [[-0.62, 0.02], [0.52, 0.02], [0.78, 0.17], [0.82, 0.25], [0.74, 0.33], [-0.72, 0.33], [-0.83, 0.25], [-0.8, 0.16]];
  for (const s of [-1, 1]) {
    k.prism(path, 0.2, s * 0.42, '#1d1d1a');
    // track links, laid round the run
    let run = 0; for (let i = 0; i < path.length; i++) { const [z0, y0] = path[i], [z1, y1] = path[(i + 1) % path.length], l = Math.hypot(z1 - z0, y1 - y0), an = Math.atan2(y1 - y0, z1 - z0); for (; run < l; run += 0.075) { const f = run / l; k.add(new THREE.BoxGeometry(0.225, 0.026, 0.05), m, { rot: [-an, 0, 0], at: [s * 0.42, y0 + (y1 - y0) * f, z0 + (z1 - z0) * f] }); } run -= l; }
    for (let i = 0; i < 6; i++) { const z = -0.58 + i * 0.225, q = { rot: [0, 0, Math.PI / 2], at: [s * 0.515, 0.13, z] }; k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 14), '#2a2a26', q).add(new THREE.CylinderGeometry(0.076, 0.084, 0.05, 14), '#57563f', q).add(new THREE.CylinderGeometry(0.025, 0.03, 0.07, 8), '#6f6d52', q); }
    for (const z of [0.73, -0.73]) k.add(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 12), '#4d4c39', { rot: [0, 0, Math.PI / 2], at: [s * 0.51, 0.24, z] });
    k.box(0.26, 0.022, 1.66, s * 0.43, 0.365, -0.01, a, { team: 0.06 }); for (let i = 0; i < 5; i++) k.box(0.022, 0.13, 0.29, s * 0.553, 0.305, -0.62 + i * 0.3, b, { team: i === 2 ? 0.55 : 0.08 });
    k.box(0.16, 0.08, 0.3, s * 0.42, 0.415, -0.2 + s * 0.12, b).box(0.14, 0.06, 0.2, s * 0.43, 0.405, 0.42, '#6d6a4a');
  }
  k.prism([[-0.8, 0.14], [0.6, 0.12], [0.86, 0.26], [0.42, 0.42], [-0.78, 0.42]], 0.64, 0, a, { team: 0.06 });
  k.box(0.6, 0.03, 0.46, 0, 0.43, -0.54, b); for (let i = 0; i < 7; i++) k.box(0.52, 0.018, 0.026, 0, 0.45, -0.72 + i * 0.06, d); for (const s of [-1, 1]) k.rod(0.045, 0.045, 0.2, s * 0.2, 0.33, -0.86, '#4a3529').box(0.05, 0.05, 0.05, s * 0.18, 0.2, 0.8, d);
  k.box(0.17, 0.03, 0.15, 0.15, 0.415, 0.36, b); for (let i = 0; i < 3; i++) k.rod(0.012, 0.012, 0.34, -0.1 - i * 0.045, 0.375 + 0.03 * i, 0.55, '#3d3a30', { rot: [0.35, 0, 0] }, 5);
  // turret: a rounded casting with a bustle, hatches, launchers and stowage
  k.cyl(0.3, 0.32, 0.05, 0, 0.445, 0.03, d, {}, 20).prism([[-0.42, 0.47], [0.28, 0.47], [0.42, 0.56], [0.2, 0.66], [-0.34, 0.67], [-0.46, 0.6]], 0.5, 0, a, { team: 0.06 }, 0.05);
  for (const s of [-1, 1]) { k.add(cham(0.12, 0.15, 0.56, 0.035), a, { rot: [0, s * 0.2, 0], at: [s * 0.27, 0.56, 0], team: 0.06 }); for (let i = 0; i < 3; i++) k.rod(0.018, 0.018, 0.07, s * (0.33 + i * 0.02), 0.6, 0.2 - i * 0.05, d, { rot: [-0.5, 0, 0] }, 6); }
  k.box(0.46, 0.13, 0.17, 0, 0.56, -0.52, b).box(0.4, 0.04, 0.15, 0, 0.64, -0.52, '#8a8462').add(new THREE.CapsuleGeometry(0.04, 0.3, 2, 8), '#6e6848', { rot: [0, 0, Math.PI / 2], at: [0, 0.67, -0.47] }).box(0.36, 0.012, 0.28, 0, 0.678, -0.2, b, { team: 1 });
  k.cyl(0.09, 0.1, 0.06, 0.13, 0.69, 0.04, b, {}, 14).cyl(0.075, 0.075, 0.02, 0.13, 0.725, 0.04, a, {}, 14).cyl(0.07, 0.07, 0.025, -0.13, 0.68, 0.06, b, {}, 14).box(0.07, 0.06, 0.08, -0.12, 0.69, 0.22, d).rod(0.011, 0.011, 0.34, 0.13, 0.775, 0.2, d, {}, 6).box(0.04, 0.05, 0.13, 0.13, 0.77, 0, d);
  k.box(0.22, 0.15, 0.13, 0, 0.56, 0.4, b).rod(0.04, 0.048, 0.3, 0, 0.565, 0.56, '#5b5a42', {}, 12).rod(0.028, 0.034, 0.72, 0, 0.565, 0.98, '#5b5a42', {}, 12).rod(0.043, 0.043, 0.14, 0, 0.565, 0.96, '#4f4e3a', {}, 12).rod(0.04, 0.04, 0.09, 0, 0.565, 1.37, d, {}, 12);
  k.cyl(0.004, 0.009, 0.6, -0.2, 0.96, -0.4, d, {}, 5).cyl(0.004, 0.008, 0.45, 0.2, 0.88, -0.44, d, {}, 5).ball(0.03, 0.33, 0.4, 0.8, '#fff2c8', { glow: 1 }, 8, 6).ball(0.03, -0.33, 0.4, 0.8, '#fff2c8', { glow: 1 }, 8, 6);
  for (const s of [-1, 1]) k.box(0.05, 0.03, 0.012, s * 0.36, 0.34, -0.845, '#ff3a26', { glow: 0.7 });
  return k.done();
}
/** The same two seen from high up, where a track link is smaller than a pixel. */
function soldierFar() {
  const c = '#6f6d4d', k = K(), B = (w, h, d, x, y, z, q, o = {}) => k.add(new THREE.BoxGeometry(w, h, d), q, { at: [x, y, z], ...o }); for (const s of [-1, 1]) B(0.065, 0.25, 0.08, s * 0.048, 0.125, 0, c, { limb: [s, 0.27] });
  B(0.2, 0.2, 0.13, 0, 0.35, 0, '#5a5940'); B(0.13, 0.15, 0.07, 0, 0.36, -0.09, '#44452f'); B(0.24, 0.05, 0.08, 0, 0.41, 0, c, { team: 1 }); B(0.03, 0.04, 0.36, 0.02, 0.35, 0.18, '#26272a'); return human(k.add(new THREE.SphereGeometry(0.07, 6, 5), '#5c6044', { at: [0, 0.49, 0], team: 0.07 }).done());
}
function tankFar() {
  const a = '#7c7955', b = '#605f43', d = '#22221e', k = K(); for (const s of [-1, 1]) k.box(0.23, 0.31, 1.62, s * 0.42, 0.175, 0, d).box(0.26, 0.03, 1.66, s * 0.43, 0.36, 0, a).box(0.022, 0.13, 1.45, s * 0.553, 0.305, 0, b, { team: 0.2 });
  return k.prism([[-0.8, 0.14], [0.6, 0.12], [0.86, 0.26], [0.42, 0.42], [-0.78, 0.42]], 0.64, 0, a, { team: 0.06 }).box(0.52, 0.02, 0.4, 0, 0.44, -0.54, d).prism([[-0.42, 0.44], [0.28, 0.44], [0.42, 0.56], [0.2, 0.66], [-0.34, 0.67], [-0.46, 0.6]], 0.62, 0, a, { team: 0.06 }, 0.05).box(0.46, 0.14, 0.17, 0, 0.56, -0.52, b).box(0.36, 0.012, 0.28, 0, 0.678, -0.2, b, { team: 1 }).rod(0.032, 0.045, 1, 0, 0.565, 0.9, '#5b5a42', {}, 7).done();
}
/** An eight-wheeled carrier: boat-shaped hull, small gun turret, open roof hatches behind it. */
function apc() {
  const a = '#7c7955', b = '#605f43', d = '#24251f', k = K();
  // hull, wider at the shoulder than at the floor
  k.prism([[-0.92, 0.2], [0.62, 0.2], [0.98, 0.36], [0.94, 0.42], [-0.96, 0.42]], 0.62, 0, b, { team: 0.05 }).prism([[-0.96, 0.4], [0.97, 0.4], [0.52, 0.64], [-0.9, 0.64]], 0.86, 0, a, { team: 0.06 }, 0.05);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) { const z = 0.66 - i * 0.44, q = { rot: [0, 0, Math.PI / 2], at: [s * 0.42, 0.165, z] }; k.add(new THREE.CylinderGeometry(0.165, 0.165, 0.15, 20), '#1c1c1a', q).add(new THREE.CylinderGeometry(0.172, 0.172, 0.05, 20), '#232320', q).add(new THREE.CylinderGeometry(0.09, 0.1, 0.17, 12), '#5b5a42', q).add(new THREE.CylinderGeometry(0.032, 0.036, 0.19, 8), '#77745a', q).box(0.13, 0.025, 0.36, s * 0.43, 0.365, z, b); }
    k.box(0.02, 0.15, 0.32, s * 0.452, 0.51, -0.22, b, { team: 1 }).box(0.03, 0.05, 0.62, s * 0.455, 0.44, -0.5, '#6d6a4a').box(0.1, 0.09, 0.26, s * 0.42, 0.68, -0.72, '#8a8462');
    for (let i = 0; i < 3; i++) k.box(0.022, 0.05, 0.09, s * 0.45, 0.555, 0.3 - i * 0.19, d);
    k.ball(0.034, s * 0.32, 0.44, 0.93, '#fff2c8', { glow: 1 }, 8, 6).box(0.05, 0.03, 0.014, s * 0.35, 0.52, -0.985, '#ff3a26', { glow: 0.7 }).cyl(0.004, 0.008, 0.6, s * 0.36, 0.93, -0.88, d, {}, 5);
  }
  // driver's vision blocks, trim vane, exhaust, rear door
  k.box(0.2, 0.05, 0.12, -0.2, 0.62, 0.56, b).box(0.17, 0.028, 0.02, -0.2, 0.63, 0.625, '#1d3547').add(cham(0.6, 0.018, 0.24), b, { rot: [0.49, 0, 0], at: [0, 0.54, 0.76] }).rod(0.035, 0.035, 0.5, 0.47, 0.6, 0.1, '#4a3529').box(0.46, 0.3, 0.03, 0, 0.48, -0.97, b).box(0.03, 0.08, 0.03, 0.14, 0.48, -0.995, d);
  // the roof opening the squad stands in
  k.box(0.56, 0.02, 0.5, 0, 0.655, -0.45, d); for (const s of [-1, 1]) k.add(cham(0.02, 0.17, 0.46), a, { rot: [0, 0, -s * 0.25], at: [s * 0.31, 0.73, -0.45], team: 0.06 });
  // turret with an autocannon
  k.cyl(0.23, 0.25, 0.04, 0, 0.665, 0.12, d, {}, 18).prism([[-0.1, 0.68], [0.3, 0.68], [0.36, 0.75], [0.24, 0.85], [-0.07, 0.85]], 0.34, 0, a, { team: 0.06 }, 0.035).box(0.22, 0.012, 0.16, 0, 0.862, 0.06, b, { team: 1 }).box(0.13, 0.09, 0.1, 0, 0.77, 0.36, b).rod(0.02, 0.026, 0.56, 0, 0.775, 0.64, '#4b4a37', {}, 10).rod(0.03, 0.03, 0.08, 0, 0.775, 0.93, d, {}, 10).box(0.06, 0.07, 0.08, 0.12, 0.89, 0.18, d);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.rod(0.016, 0.016, 0.07, s * 0.2, 0.8, 0.2 - i * 0.05, d, { rot: [-0.5, 0, 0] }, 6);
  return k.done();
}
function apcFar() {
  const a = '#7c7955', b = '#605f43', d = '#22221e', k = K();
  for (const s of [-1, 1]) { for (let i = 0; i < 4; i++) k.add(new THREE.CylinderGeometry(0.165, 0.165, 0.15, 8), d, { rot: [0, 0, Math.PI / 2], at: [s * 0.42, 0.165, 0.66 - i * 0.44] }); k.box(0.02, 0.15, 0.32, s * 0.452, 0.51, -0.22, b, { team: 1 }); }
  return k.prism([[-0.92, 0.2], [0.62, 0.2], [0.98, 0.36], [0.94, 0.42], [-0.96, 0.42]], 0.62, 0, b).prism([[-0.96, 0.4], [0.97, 0.4], [0.52, 0.64], [-0.9, 0.64]], 0.86, 0, a, { team: 0.06 }, 0.05).box(0.56, 0.02, 0.5, 0, 0.655, -0.45, d).box(0.34, 0.17, 0.4, 0, 0.765, 0.12, a).box(0.22, 0.012, 0.16, 0, 0.862, 0.06, b, { team: 1 }).rod(0.022, 0.028, 0.6, 0, 0.775, 0.62, '#4b4a37', {}, 6).done();
}
/** A towed howitzer in its firing position: spread trails, shield, long barrel. */
function artillery() {
  const a = '#7c7955', b = '#605f43', m = '#54533d', d = '#24251f', k = K(), up = -0.5, on = (l, r) => [0, 0.42 + r + Math.sin(-up) * l, 0.08 + Math.cos(up) * l];
  for (const s of [-1, 1]) {
    const q = { rot: [0, 0, Math.PI / 2], at: [s * 0.4, 0.21, 0] }; k.add(new THREE.CylinderGeometry(0.21, 0.21, 0.13, 22), '#1c1c1a', q).add(new THREE.CylinderGeometry(0.12, 0.13, 0.15, 14), m, q).add(new THREE.CylinderGeometry(0.035, 0.04, 0.18, 8), '#77745a', q);
    k.limb([s * 0.16, 0.26, -0.08], [s * 0.52, 0.07, -1.05], 0.045, b).add(cham(0.2, 0.16, 0.05), m, { rot: [0.35, s * -0.35, 0], at: [s * 0.54, 0.06, -1.09] });
    k.add(cham(0.33, 0.42, 0.02), a, { rot: [-0.16, s * 0.16, 0], at: [s * 0.27, 0.53, 0.2], team: 0.06 }).box(0.16, 0.1, 0.012, s * 0.28, 0.56, 0.232, b, { team: 1 }).limb([s * 0.13, 0.33, 0.02], [s * 0.1, 0.62, 0.24], 0.022, m);
  }
  k.rod(0.035, 0.035, 0.72, 0, 0.21, 0, d, { }, 8).box(0.34, 0.12, 0.3, 0, 0.27, -0.02, b).box(0.1, 0.24, 0.24, 0, 0.42, -0.02, m);
  const tube = (r1, r2, l, at, r, c) => k.add(new THREE.CylinderGeometry(r1, r2, l, 14), c, { rot: [Math.PI / 2 + up, 0, 0], at: on(at, r) });
  tube(0.034, 0.05, 1.35, 0.72, 0.03, '#5b5a42'); tube(0.058, 0.062, 0.5, 0.18, 0.03, m); tube(0.03, 0.03, 0.72, 0.3, 0.115, b); tube(0.03, 0.03, 0.62, 0.26, -0.05, b); tube(0.056, 0.056, 0.14, 1.42, 0.03, d); k.add(cham(0.15, 0.16, 0.17), d, { rot: [up, 0, 0], at: on(-0.14, 0.03) });
  // ready rounds and their crate
  k.box(0.36, 0.13, 0.22, -0.72, 0.075, -0.62, '#6e6848'); for (let i = 0; i < 4; i++) k.cyl(0.03, 0.034, 0.17, -0.85 + i * 0.085, 0.09, -0.4, '#4d5139', {}, 9).add(new THREE.ConeGeometry(0.03, 0.09, 9), '#b98a34', { at: [-0.85 + i * 0.085, 0.22, -0.4] });
  return k.done();
}
function artilleryFar() {
  const b = '#605f43', d = '#22221e', k = K(); for (const s of [-1, 1]) k.add(new THREE.CylinderGeometry(0.21, 0.21, 0.13, 9), d, { rot: [0, 0, Math.PI / 2], at: [s * 0.4, 0.21, 0] }).limb([s * 0.16, 0.26, -0.08], [s * 0.52, 0.07, -1.05], 0.05, b).box(0.32, 0.42, 0.03, s * 0.25, 0.53, 0.2, '#7c7955', { team: 0.15 }).box(0.16, 0.1, 0.012, s * 0.28, 0.56, 0.226, b, { team: 1 });
  return k.box(0.34, 0.16, 0.3, 0, 0.28, -0.02, b).add(new THREE.CylinderGeometry(0.038, 0.058, 1.65, 7), '#5b5a42', { rot: [Math.PI / 2 - 0.5, 0, 0], at: [0, 0.72, 0.62] }).done();
}
/** An infantry drone: four rotors on arms, a camera slung beneath. */
function drone() {
  const d = '#26282b', k = K(); k.box(0.15, 0.06, 0.24, 0, 0, 0, '#4a4d45').box(0.09, 0.03, 0.14, 0, 0.045, 0, d, { team: 1 }).ball(0.035, 0, -0.05, 0.1, '#14181c').box(0.03, 0.02, 0.02, 0, 0.01, -0.13, '#ff4a3a', { glow: 1.6 });
  for (const s of [-1, 1]) for (const z of [-1, 1]) k.limb([s * 0.05, 0, z * 0.08], [s * 0.22, 0.02, z * 0.22], 0.014, d).cyl(0.022, 0.026, 0.05, s * 0.22, 0.04, z * 0.22, d, {}, 8).cyl(0.13, 0.13, 0.004, s * 0.22, 0.072, z * 0.22, '#5d6266', {}, 16).box(0.016, 0.1, 0.016, s * 0.07, -0.06, z * 0.05, d);
  return k.done();
}
// ---- in the air ------------------------------------------------------------------------------
function fighter() {
  const a = '#8f979c', b = '#6d757b', d = '#22262a', k = K();
  k.turned([[-0.82, 0.13], [-0.6, 0.165], [-0.1, 0.175], [0.35, 0.155], [0.75, 0.1], [1.05, 0.045], [1.2, 0]], 0, 0, 0, a).prism([[-0.55, -0.1], [0.36, -0.12], [0.42, -0.04], [0.34, 0.07], [-0.55, 0.07]], 0.44, 0, b, {}, 0.03).rod(0.008, 0.012, 0.26, 0, 0, 1.3, d, {}, 6).box(0.012, 0.012, 0.9, 0, 0.17, -0.25, d);
  for (const s of [-1, 1]) k.box(0.02, 0.13, 0.03, s * 0.2, -0.025, 0.385, d).box(0.05, 0.02, 0.05, s * 1.1, 0.03, -0.42, s > 0 ? '#5dff8a' : '#ff4a3a', { glow: 1.6 });
  k.add(new THREE.SphereGeometry(0.12, 14, 9).scale(0.8, 0.9, 2.3), '#1d3547', { at: [0, 0.12, 0.48], glow: 0.05 });
  k.plate([[0.1, 0.5], [1.12, -0.5], [1.12, -0.72], [0.1, -0.66]], 0.035, 0, 0, 0, a).plate([[-0.1, 0.5], [-0.1, -0.66], [-1.12, -0.72], [-1.12, -0.5]], 0.035, 0, 0, 0, a);
  k.plate([[0.72, -0.1], [1.12, -0.5], [1.12, -0.72], [0.72, -0.69]], 0.045, 0, 0, 0, a, { team: 1 }).plate([[-0.72, -0.1], [-0.72, -0.69], [-1.12, -0.72], [-1.12, -0.5]], 0.045, 0, 0, 0, a, { team: 1 });
  for (const s of [-1, 1]) {
    k.plate(s > 0 ? [[0.12, -0.68], [0.52, -1], [0.52, -1.12], [0.12, -1.02]] : [[-0.12, -0.68], [-0.12, -1.02], [-0.52, -1.12], [-0.52, -1]], 0.03, 0, 0, 0, b);
    k.add(cham(0.03, 0.42, 0.34), a, { rot: [-0.35, 0, -s * 0.28], at: [s * 0.22, 0.24, -0.76], team: 0.8 });
    k.rod(0.085, 0.1, 0.24, s * 0.1, 0, -0.86, d).rod(0.07, 0.03, 0.12, s * 0.1, 0, -0.99, '#ffa552', { glow: 2.4 });
    k.rod(0.025, 0.025, 0.5, s * 0.62, -0.06, -0.2, '#dfe3e6').rod(0.02, 0.02, 0.36, s * 1.13, 0.02, -0.52, d);
  }
  return k.done();
}
function bomber() {
  // the conventional one: a long swept-wing jet, engines in pairs, bay doors along the belly
  const a = '#6f7a78', b = '#555f5e', d = '#22262a', k = K();
  k.turned([[-1.75, 0.03], [-1.3, 0.13], [-0.6, 0.2], [0.8, 0.21], [1.35, 0.17], [1.68, 0.08], [1.78, 0]], 0, 0, 0, a, {}, 1, 1.05, 18).box(0.2, 0.03, 1.1, 0, -0.2, 0, d);
  k.add(new THREE.SphereGeometry(0.13, 12, 8).scale(0.95, 0.6, 1.4), '#17293a', { at: [0, 0.13, 1.32], glow: 0.05 });
  for (const s of [-1, 1]) {
    k.plate(s > 0 ? [[0.1, 0.75], [2.4, -0.62], [2.4, -0.85], [0.1, -0.1]] : [[-0.1, 0.75], [-0.1, -0.1], [-2.4, -0.85], [-2.4, -0.62]], 0.06, 0, 0.05, 0, a).plate(s > 0 ? [[1.9, -0.32], [2.4, -0.62], [2.4, -0.85], [1.9, -0.69]] : [[-1.9, -0.32], [-1.9, -0.69], [-2.4, -0.85], [-2.4, -0.62]], 0.07, 0, 0.05, 0, a, { team: 1 });
    k.plate(s > 0 ? [[0, -1.25], [0.85, -1.6], [0.85, -1.76], [0, -1.62]] : [[0, -1.25], [0, -1.62], [-0.85, -1.76], [-0.85, -1.6]], 0.04, 0, 0.05, 0, a);
    for (const [x, z] of [[0.72, 0.42], [1.36, 0.02]]) { k.box(0.05, 0.12, 0.3, s * x, -0.01, z - 0.05, b); for (const e of [-1, 1]) k.rod(0.07, 0.06, 0.46, s * x + e * 0.075, -0.11, z, b, {}, 10).rod(0.05, 0.05, 0.02, s * x + e * 0.075, -0.11, z + 0.23, d, {}, 10).rod(0.045, 0.045, 0.02, s * x + e * 0.075, -0.11, z - 0.235, '#ff9d4a', { glow: 1.8 }, 8); }
  }
  k.prism([[-1.78, 0.85], [-1.55, 0.85], [-1.05, 0.15], [-1.68, 0.1]], 0.05, 0, a, {}, 0.01).prism([[-1.77, 0.83], [-1.57, 0.83], [-1.42, 0.64], [-1.74, 0.64]], 0.06, 0, a, { team: 1 }, 0.008);
  return k.done();
}
function bomb() { const k = K(), a = '#4b5140'; k.turned([[-0.34, 0.02], [-0.2, 0.06], [0.05, 0.085], [0.24, 0.07], [0.34, 0]], 0, 0, 0, a, {}, 1, 1, 12).rod(0.076, 0.082, 0.03, 0, 0, 0.17, '#d9b13a', {}, 12); for (const [x, y] of [[1, 0], [0, 1]]) k.box(x ? 0.24 : 0.012, y ? 0.24 : 0.012, 0.12, 0, 0, -0.3, a); return k.done(); }
/** The nuclear one: a dark flying wing with a sawtooth trailing edge and no tail. */
function nuke() {
  const a = '#33373c', b = '#272a2e', k = K();
  k.plate([[0, 1.15], [2.75, -0.62], [2.52, -0.92], [1.78, -0.44], [1.12, -0.98], [0.62, -0.55], [0, -1.08], [-0.62, -0.55], [-1.12, -0.98], [-1.78, -0.44], [-2.52, -0.92], [-2.75, -0.62]], 0.07, 0, 0, 0, a);
  k.add(new THREE.SphereGeometry(0.4, 22, 12).scale(0.95, 0.5, 2.1), a, { at: [0, 0.06, 0.12] }).add(new THREE.SphereGeometry(0.16, 14, 8).scale(1.5, 0.62, 1.05), '#4a3a18', { at: [0, 0.21, 0.63], glow: 0.03 });
  for (const s of [-1, 1]) { k.add(new THREE.SphereGeometry(0.22, 16, 9).scale(1.05, 0.62, 2.1), b, { at: [s * 0.6, 0.07, 0.02] }).add(cham(0.26, 0.05, 0.05), '#0f1113', { rot: [0, s * 0.5, 0], at: [s * 0.6, 0.13, 0.4] }).box(0.22, 0.018, 0.1, s * 0.6, 0.085, -0.5, '#5b4a3c', { glow: 0.12 }).box(0.018, 0.012, 0.018, s * 2.6, 0.08, -0.75, '#ff4a3a', { glow: 1.2 }); k.plate(s > 0 ? [[2.2, -0.27], [2.75, -0.62], [2.52, -0.92], [2.2, -0.71]] : [[-2.2, -0.27], [-2.2, -0.71], [-2.52, -0.92], [-2.75, -0.62]], 0.08, 0, 0, 0, a, { team: 0.75 }); }
  return k.done();
}
/** A four-engined cargo aircraft: deep fuselage, high wing, tall tail, ramp under it. */
function airlift() {
  const a = '#8a8f88', b = '#6c726c', d = '#24282b', k = K();
  k.turned([[-1.9, 0.05], [-1.5, 0.17], [-0.95, 0.3], [-0.5, 0.36], [0.9, 0.36], [1.25, 0.31], [1.5, 0.2], [1.62, 0.06], [1.65, 0]], 0, 0, 0, a, { team: 0.03 }, 1, 1, 20);
  k.prism([[-0.95, -0.3], [0.75, -0.36], [0.85, -0.28], [0.75, -0.18], [-0.75, -0.18]], 0.78, 0, b, {}, 0.05).add(cham(0.5, 0.03, 0.95), b, { rot: [0.24, 0, 0], at: [0, -0.2, -1.12] });
  k.add(new THREE.SphereGeometry(0.2, 14, 8).scale(1.1, 0.55, 0.8), '#17293a', { at: [0, 0.17, 1.27], glow: 0.05 });
  k.plate([[0, 0.55], [2.75, 0.12], [2.75, -0.12], [0, -0.3]], 0.07, 0, 0.32, 0, a).plate([[0, 0.55], [0, -0.3], [-2.75, -0.12], [-2.75, 0.12]], 0.07, 0, 0.32, 0, a);
  k.plate([[0, -1.45], [1, -1.7], [1, -1.92], [0, -1.9]], 0.045, 0, 0.2, 0, a).plate([[0, -1.45], [0, -1.9], [-1, -1.92], [-1, -1.7]], 0.045, 0, 0.2, 0, a);
  k.prism([[-1.98, 1.02], [-1.7, 1.02], [-1.15, 0.24], [-1.85, 0.12]], 0.06, 0, a, {}, 0.01).prism([[-1.96, 1], [-1.72, 1], [-1.56, 0.78], [-1.93, 0.78]], 0.072, 0, a, { team: 1 }, 0.008);
  for (const s of [-1, 1]) {
    k.plate([[s * 2.1, 0.225], [s * 2.75, 0.12], [s * 2.75, -0.12], [s * 2.1, -0.17]].sort((p, q) => 0), 0.08, 0, 0.32, 0, a, { team: 1 });
    for (const x of [0.92, 1.72]) { k.turned([[-0.42, 0.03], [-0.2, 0.1], [0.3, 0.125], [0.5, 0.09]], s * x, 0.27, 0.3, b).ball(0.055, s * x, 0.27, 0.82, d).cyl(0.36, 0.36, 0.006, s * x, 0.27, 0.84, '#777c7e', { rot: [Math.PI / 2, 0, 0] }, 24); for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2 + x; k.add(cham(0.05, 0.36, 0.012), d, { rot: [0, 0, an], at: [s * x - Math.sin(an) * 0.18, 0.27 + Math.cos(an) * 0.18, 0.85] }); } }
    k.box(0.05, 0.03, 0.06, s * 2.75, 0.35, 0, s > 0 ? '#5dff8a' : '#ff4a3a', { glow: 1.6 }).cyl(0.075, 0.075, 0.07, s * 0.34, -0.4, 0.05, d, { rot: [0, 0, Math.PI / 2] }, 12); for (let i = 0; i < 5; i++) k.box(0.012, 0.05, 0.05, s * 0.355, 0.08, 0.7 - i * 0.32, '#1d3547');
  }
  return k.done();
}
/** A cargo parachute: gored canopy, open underneath, on its lines. Hangs from its own origin. */
function chute() {
  const k = K(), n = 16; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; k.add(new THREE.SphereGeometry(1, 3, 8, a, Math.PI * 2 / n, 0.12, Math.PI * 0.42).scale(1, 0.62, 1), i % 2 ? '#c9c3ac' : '#aeb394', { at: [0, 1.75, 0], team: i % 4 === 0 ? 0.8 : 0 }); if (i % 2) k.limb([0, 0, 0], [Math.cos(a) * 0.95, 1.9, Math.sin(a) * 0.95], 0.007, '#54564c'); }
  const g = new THREE.SphereGeometry(0.98, 20, 8, 0, Math.PI * 2, 0.12, Math.PI * 0.42).scale(1, 0.62, 1), ix = g.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; g.computeVertexNormals(); return k.add(g, '#77796a', { at: [0, 1.75, 0] }).done();
}
/** A guard rail round a deck: posts and two wires through [z, x, y] points. */
function rail(k, pts, s) { const c = '#aab3b8'; for (let i = 0; i < pts.length - 1; i++) { const [z0, x0, y0] = pts[i], [z1, x1, y1] = pts[i + 1], n = Math.max(1, Math.round((z1 - z0) / 0.34)); for (let q = 0; q < n; q++) { const f = q / n; k.add(new THREE.BoxGeometry(0.01, 0.11, 0.01), c, { at: [s * (x0 + (x1 - x0) * f), y0 + (y1 - y0) * f + 0.05, z0 + (z1 - z0) * f] }); } for (const h of [0.06, 0.105]) { const l = Math.hypot(z1 - z0, x1 - x0, y1 - y0); k.add(new THREE.BoxGeometry(0.007, 0.007, l), c, { rot: [-Math.atan2(y1 - y0, z1 - z0), Math.atan2(s * (x1 - x0), z1 - z0), 0], at: [s * (x0 + x1) / 2, (y0 + y1) / 2 + h, (z0 + z1) / 2] }); } } }
/** A row of lit portholes. */
function ports(k, s, x, y, n, z0, z1) { for (let i = 0; i < n; i++) k.add(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 8), '#ffd890', { rot: [0, 0, Math.PI / 2], at: [s * x, y, z0 + (z1 - z0) * i / (n - 1)], glow: 0.7 }); }
// ---- at sea ----------------------------------------------------------------------------------
const GREY = '#7f8990', DECK = '#5b5f5e', RED = '#5d2c28';
function gun(k, x, y, z, n, s, dir = 1) {
  k.prism([[-0.23, 0], [0.2, 0], [0.26, 0.05], [0.14, 0.17], [-0.2, 0.18], [-0.25, 0.12]].map(([a, b]) => [z + a * s * dir, y + b * s]), 0.36 * s, x, '#717b82', { team: 0.12 }, 0.02 * s); k.cyl(0.17 * s, 0.19 * s, 0.1 * s, x, y - 0.02 * s, z, '#565f66', {}, 18).box(0.05 * s, 0.04 * s, 0.07 * s, x + 0.09 * s, y + 0.19 * s, z - 0.08 * s * dir, '#4c555b');
  for (let i = 0; i < n; i++) k.rod(0.026 * s, 0.034 * s, 0.6 * s, x + (i - (n - 1) / 2) * 0.1 * s, y + 0.1 * s, z + dir * 0.46 * s, '#3b4247', {}, 6);
}
function destroyer() {
  const k = K(); k.hull([[-2.7, 0.36, 0.26, 0.4], [-1.6, 0.44, 0.34, 0.4], [0.8, 0.44, 0.34, 0.44], [1.9, 0.26, 0.14, 0.56], [2.9, 0.02, 0, 0.7]], -0.3, GREY, DECK, { team: 0.05 });
  k.box(0.56, 0.3, 1.1, 0, 0.6, 0.35, '#939da3', { win: 0 }).box(0.5, 0.24, 0.5, 0, 0.86, 0.5, '#a3adb3').box(0.52, 0.06, 0.05, 0, 0.9, 0.76, '#16232c').box(0.34, 0.14, 0.4, 0, 1.03, 0.42, '#8a949a', { team: 1 });
  k.cyl(0.02, 0.05, 1, 0, 1.5, 0.3, '#50585e', {}, 5).box(0.5, 0.03, 0.03, 0, 1.55, 0.3, '#50585e').box(0.3, 0.14, 0.05, 0, 1.75, 0.33, '#50585e').ball(0.04, 0, 2.02, 0.3, '#ff5040', { glow: 2 }, 5, 4);
  k.cyl(0.13, 0.17, 0.5, 0, 0.72, -0.5, '#6b757b').box(0.44, 0.24, 0.8, 0, 0.5, -0.75, '#8b959b').cyl(0.125, 0.125, 0.08, 0, 0.98, -0.5, '#1d2225');
  gun(k, 0, 0.55, 1.55, 1, 0.95); gun(k, 0, 0.5, -1.55, 1, 0.85, -1); k.box(0.5, 0.02, 0.62, 0, 0.42, -2.2, '#4b504f').box(0.04, 0.025, 0.4, 0, 0.43, -2.2, '#fff', { team: 1 });
  for (const s of [-1, 1]) k.box(0.1, 0.1, 0.34, s * 0.34, 0.5, -1.05, '#d8d4c6').rod(0.05, 0.05, 0.42, s * 0.3, 0.52, -0.05, '#3f474c');
  for (const s of [-1, 1]) { rail(k, [[-2.6, 0.35, 0.42], [-1.6, 0.42, 0.42], [0.8, 0.42, 0.46], [1.9, 0.25, 0.58], [2.6, 0.08, 0.66]], s); ports(k, s, 0.285, 0.55, 5, -0.05, 0.62); k.limb([s * 0.34, 0.62, -1.3], [s * 0.34, 0.62, -1.0], 0.06, '#e07b33'); }
  k.box(0.3, 0.02, 0.3, 0, 0.99, 0.5, '#6d777e').cyl(0.1, 0.1, 0.12, 0, 1.17, 0.42, '#c9ced1').box(0.22, 0.16, 0.24, 0, 0.7, -1.1, '#7b858b').box(0.02, 0.34, 0.02, 0, 0.6, -2.62, '#ddd').box(0.012, 0.16, 0.24, 0, 0.7, -2.75, '#fff', { team: 1 });
  return k.done();
}
function battleship() {
  const k = K(); k.hull([[-3.9, 0.46, 0.3, 0.55], [-2.6, 0.72, 0.58, 0.52], [0.6, 0.8, 0.66, 0.54], [2.2, 0.56, 0.4, 0.66], [4.1, 0.03, 0, 0.98]], -0.35, '#747e85', '#8a7856', { team: 0.04 });
  k.hull([[-1.7, 0.5, 0.52, 0.86], [0.2, 0.54, 0.56, 0.86], [0.95, 0.3, 0.32, 0.86]], 0.5, '#86909a', '#6d757a');
  gun(k, 0, 0.7, 2.25, 3, 1.35); gun(k, 0, 1, 1.35, 3, 1.35); gun(k, 0, 0.62, -2.35, 3, 1.35, -1);
  k.box(0.62, 0.44, 0.7, 0, 1.08, 0.42, '#97a1a8').box(0.5, 0.4, 0.5, 0, 1.48, 0.38, '#a3adb3', { team: 0.1 }).box(0.52, 0.07, 0.05, 0, 1.55, 0.64, '#16232c').box(0.36, 0.36, 0.36, 0, 1.86, 0.32, '#8f999f', { team: 1 }).box(0.75, 0.1, 0.14, 0, 2.05, 0.32, '#6a747a');
  k.cyl(0.02, 0.05, 1, 0, 2.55, 0.22, '#50585e', {}, 5).box(0.6, 0.03, 0.03, 0, 2.6, 0.22, '#50585e').ball(0.05, 0, 3.07, 0.22, '#ff5040', { glow: 2 }, 5, 4);
  k.cyl(0.2, 0.25, 0.85, 0, 1.2, -0.38, '#6b757b', { rot: [0, 0, 0] }).cyl(0.19, 0.19, 0.08, 0, 1.64, -0.38, '#1d2225').cyl(0.17, 0.22, 0.75, 0, 1.15, -0.98, '#6b757b').cyl(0.16, 0.16, 0.08, 0, 1.54, -0.98, '#1d2225').box(0.4, 0.4, 0.4, 0, 1.02, -1.5, '#8f999f');
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { k.box(0.17, 0.13, 0.2, s * 0.6, 0.66, -1.35 + i * 0.55, '#6d777e').rod(0.02, 0.025, 0.24, s * 0.7, 0.68, -1.25 + i * 0.55, '#3b4247', { }, 5); }
  for (const s of [-1, 1]) { rail(k, [[-3.8, 0.45, 0.57], [-2.6, 0.7, 0.54], [0.6, 0.78, 0.56], [2.2, 0.54, 0.68], [3.6, 0.13, 0.9]], s); ports(k, s, 0.315, 1.1, 5, 0.12, 0.72); k.limb([s * 0.5, 0.95, -1.35], [s * 0.5, 0.95, -0.95], 0.07, '#e8e4d6').box(0.1, 0.1, 0.1, s * 0.3, 1.36, 0.5, '#6d777e').rod(0.01, 0.01, 0.2, s * 0.3, 1.4, 0.62, '#333', {}, 5); }
  k.box(0.012, 0.22, 0.34, 0, 1.05, -4.05, '#fff', { team: 1 }).box(0.02, 0.5, 0.02, 0, 0.85, -3.86, '#ddd').cyl(0.16, 0.16, 0.1, 0, 2.15, 0.32, '#c9ced1');
  return k.done();
}
function transport() {
  const k = K(); k.hull([[-3, 0.66, 0.55, 0.6], [-2.2, 0.76, 0.66, 0.6], [1.8, 0.76, 0.66, 0.6], [2.5, 0.52, 0.34, 0.76], [3.1, 0.06, 0, 0.9]], -0.35, '#4c5b61', '#6e6a5a', { team: 0.35 });
  k.box(1.5, 0.12, 4, 0, 0.62, -0.2, '#59625f').box(1.3, 0.02, 3.3, 0, 0.69, 0.15, '#77725f');
  k.box(1.2, 0.7, 0.66, 0, 1.02, -2.25, '#dcd8ca').box(1, 0.3, 0.5, 0, 1.5, -2.22, '#e8e4d6').box(1.02, 0.09, 0.05, 0, 1.54, -1.96, '#16232c').box(1.4, 0.06, 0.4, 0, 1.38, -2.18, '#c9c5b6', { team: 1 });
  k.cyl(0.15, 0.19, 0.5, 0, 1.75, -2.45, '#4b4f4c', { team: 0.8 }).cyl(0.02, 0.03, 0.9, 0.3, 1.95, -2.15, '#666', {}, 5);
  for (const z of [-0.9, 1.7]) k.cyl(0.05, 0.07, 1.2, 0, 1.25, z, '#c7a13f', {}, 6).add(cham(0.05, 0.05, 1.2), '#c7a13f', { rot: [-0.5, 0, 0], at: [0, 1.55, z + 0.45] });
  for (const s of [-1, 1]) { rail(k, [[-2.9, 0.64, 0.62], [-2.2, 0.74, 0.62], [1.8, 0.74, 0.62], [2.5, 0.5, 0.78], [2.95, 0.18, 0.88]], s); ports(k, s, 0.605, 1.05, 4, -2.45, -2.02); for (let i = 0; i < 3; i++) k.box(0.1, 0.12, 0.3, s * 0.68, 0.72, -1.3 + i * 1.1, '#8b8570'); k.limb([s * 0.52, 1.44, -2.6], [s * 0.52, 1.44, -2.25], 0.055, '#e07b33'); }
  return k.done();
}
function carrier() {
  const k = K(); k.hull([[-4.2, 0.72, 0.5, 0.62], [-3, 0.86, 0.66, 0.62], [2, 0.8, 0.6, 0.62], [3.3, 0.5, 0.26, 0.66], [4.3, 0.1, 0, 0.7]], -0.38, '#6f7a81', '#50575b', { team: 0.04 });
  k.plate([[-0.75, 4.2], [0.75, 4.2], [0.95, 2.4], [1.25, 1.2], [1.25, -3.4], [0.95, -4.3], [-1, -4.3], [-1.2, -3.2], [-1.5, -0.8], [-1.5, 1.4], [-0.95, 2.8]], 0.13, 0, 0.72, 0, '#43484b');
  const y = 0.862; for (let i = 0; i < 12; i++) k.box(0.05, 0.012, 0.36, -0.28, y, -3.8 + i * 0.66, '#e9e6da');
  k.add(cham(0.045, 0.012, 6.4), '#e9e6da', { rot: [0, 0.17, 0], at: [-0.72, y, -1.1] }).add(cham(0.045, 0.012, 6.4), '#e9e6da', { rot: [0, 0.17, 0], at: [-0.02, y, -1.2] }).box(1.4, 0.012, 0.09, 0, y, 3.9, '#fff', { team: 1 }).box(1.7, 0.012, 0.09, -0.1, y, -4.05, '#fff', { team: 1 });
  k.box(0.34, 0.7, 1.15, 1.02, 1.2, 0.3, '#939da3').box(0.38, 0.3, 0.7, 1.02, 1.66, 0.42, '#a3adb3').box(0.4, 0.07, 0.72, 1.02, 1.72, 0.44, '#16232c').box(0.3, 0.12, 0.6, 1.02, 1.88, 0.35, '#8a949a', { team: 1 }).cyl(0.02, 0.06, 0.95, 1.02, 2.4, 0.2, '#50585e', {}, 5).box(0.42, 0.18, 0.04, 1.02, 2.4, 0.26, '#50585e').ball(0.05, 1.02, 2.9, 0.2, '#ff5040', { glow: 2 }, 5, 4);
  return k.done();
}
function submarine() {
  const c = '#2f3b44', k = K();
  k.add(new THREE.SphereGeometry(0.42, 22, 12).scale(1, 0.95, 5.4), c, { at: [0, 0, 0] }).box(0.26, 0.55, 0.85, 0, 0.55, 0.55, '#36434d', { team: 0.12 }).box(0.9, 0.05, 0.26, 0, 0.58, 0.62, c).box(0.27, 0.07, 0.5, 0, 0.72, 0.52, c, { team: 1 });
  k.cyl(0.018, 0.018, 0.55, 0.04, 1.05, 0.62, '#59656d', {}, 5).cyl(0.025, 0.025, 0.36, -0.04, 0.98, 0.44, '#59656d', {}, 5).box(0.05, 0.62, 0.32, 0, 0.32, -2.05, c).box(1, 0.05, 0.3, 0, 0.05, -2, c);
  return k.done();
}
// ---- cities: unit-sized pieces, scaled into place --------------------------------------------
const roofs = (k, y, seed) => { const f = (n) => { const v = Math.sin(seed * 91.7 + n * 47.3) * 43758.5; return v - Math.floor(v); }; k.box(0.26, 0.1, 0.3, -0.22 + f(1) * 0.44, y + 0.05, -0.2 + f(2) * 0.2, '#8a8d8e').box(0.13, 0.05, 0.13, 0.28 - f(3) * 0.2, y + 0.03, 0.26, '#9aa0a3').box(0.1, 0.05, 0.1, -0.3 + f(4) * 0.2, y + 0.03, 0.28, '#9aa0a3'); if (f(5) > 0.5) k.cyl(0.09, 0.09, 0.13, 0.27, y + 0.09, -0.28, '#6e5a48', {}, 10).add(new THREE.ConeGeometry(0.1, 0.06, 10), '#55473b', { at: [0.27, y + 0.18, -0.28] }); return k; };
const block = (c, roof, seed) => roofs(K().add(cham(1, 0.98, 1, 0.012), c, { at: [0, 0.49, 0], win: 1 }).box(1.05, 0.03, 1.05, 0, 0.985, 0, roof, { team: 0.4 }).box(0.94, 0.012, 0.94, 0, 1.002, 0, '#5a5c5d').box(1.04, 0.07, 1.04, 0, 0.035, 0, '#5d5a55').box(0.5, 0.012, 0.1, 0, 0.115, 0.54, '#fff', { team: 0.8 }), 1, seed).done();
const tower = () => K().add(cham(1, 0.6, 1, 0.012), '#8d98a3', { at: [0, 0.3, 0], win: 1 }).box(1.03, 0.012, 1.03, 0, 0.605, 0, '#6c747b').add(cham(0.78, 0.24, 0.78, 0.012), '#a0abb5', { at: [0, 0.73, 0], win: 1 }).box(0.81, 0.01, 0.81, 0, 0.853, 0, '#6c747b').add(cham(0.54, 0.09, 0.54, 0.012), '#a9b4bd', { at: [0, 0.9, 0], win: 1 }).box(0.57, 0.012, 0.57, 0, 0.947, 0, '#fff', { team: 1, glow: 0.35 }).cyl(0.012, 0.03, 0.17, 0, 1.03, 0, '#777', {}, 6).ball(0.02, 0, 1.12, 0, '#ff4a3a', { glow: 2.2 }, 6, 4).box(0.14, 0.02, 0.14, 0.4, 0.62, 0.4, '#8a8d8e').box(1.04, 0.05, 1.04, 0, 0.025, 0, '#4f5459').done();
const glass = () => K().add(new THREE.CylinderGeometry(0.5, 0.5, 0.94, 20), '#7fa0b4', { at: [0, 0.47, 0], win: 3 }).cyl(0.53, 0.53, 0.02, 0, 0.945, 0, '#fff', { team: 1, glow: 0.3 }, 20).cyl(0.4, 0.42, 0.03, 0, 0.965, 0, '#6b7176', {}, 20).cyl(0.56, 0.58, 0.05, 0, 0.025, 0, '#5b5f63', {}, 20).cyl(0.008, 0.02, 0.14, 0.1, 1.04, 0, '#888', {}, 5).done();
const shed = () => { const k = K().box(1, 0.7, 1, 0, 0.35, 0, '#948b7d').add(new THREE.CylinderGeometry(0.52, 0.52, 1.02, 20, 1, false, Math.PI / 2, Math.PI), '#7b868c', { rot: [Math.PI / 2, 0, 0], at: [0, 0.66, 0], team: 0.25 }).box(0.44, 0.46, 0.03, 0, 0.23, 0.505, '#33383c').box(0.5, 0.05, 0.05, 0, 0.49, 0.51, '#fff', { team: 1 }); for (let i = 0; i < 7; i++) k.box(1.03, 0.02, 0.02, 0, 0.12 + i * 0.09, 0.5, '#7f776a'); for (let i = 0; i < 3; i++) k.cyl(0.05, 0.05, 0.08, 0, 1.2, -0.3 + i * 0.3, '#5c6468', {}, 8); return k.done(); };
const stack = () => { const k = K().add(new THREE.LatheGeometry([[0.27, 0], [0.225, 0.2], [0.185, 0.5], [0.165, 0.8], [0.175, 1]].map(([a, b]) => new THREE.Vector2(a, b)), 20), '#a8968a').cyl(0.18, 0.176, 0.08, 0, 0.87, 0, '#fff', { team: 1 }, 20).cyl(0.182, 0.178, 0.03, 0, 0.77, 0, '#fff', { team: 1 }, 20).cyl(0.16, 0.16, 0.02, 0, 0.985, 0, '#121212', {}, 20); for (let i = 0; i < 12; i++) k.box(0.05, 0.006, 0.006, 0, 0.08 + i * 0.07, 0.235 - i * 0.005, '#555'); return k.done(); };
const dome = () => { const k = K().add(new THREE.SphereGeometry(1, 22, 11, 0, Math.PI * 2, 0, Math.PI / 2), '#a8cbd8', { glow: 0.1, win: 4 }).cyl(1.06, 1.1, 0.16, 0, 0.08, 0, '#8d97a0', { team: 0.6 }, 22); for (let i = 0; i < 6; i++) k.add(new THREE.TorusGeometry(1.005, 0.014, 5, 18, Math.PI), '#dfe6ea', { rot: [0, i * Math.PI / 6, 0] }); return k.done(); };
const plaza = () => K().add(new THREE.BoxGeometry(1, 1, 1), '#8a8a85', { at: [0, 0.5, 0], win: 2 }).done();
const car = () => { const k = K().box(0.13, 0.045, 0.27, 0, 0.045, 0, '#fff', { team: 1 }).box(0.11, 0.045, 0.14, 0, 0.085, -0.015, '#10181d').box(0.1, 0.008, 0.11, 0, 0.109, -0.015, '#fff', { team: 1 }); for (const a of [-1, 1]) { for (const b of [-1, 1]) k.add(new THREE.CylinderGeometry(0.024, 0.024, 0.02, 8), '#111', { rot: [0, 0, Math.PI / 2], at: [a * 0.063, 0.026, b * 0.085] }); k.box(0.028, 0.014, 0.008, a * 0.042, 0.05, 0.135, '#fff6d8', { glow: 1.4 }).box(0.028, 0.014, 0.008, a * 0.042, 0.052, -0.135, '#ff2a18', { glow: 1 }); } return k.done(); };
const lamp = () => K().cyl(0.008, 0.012, 0.52, 0, 0.26, 0, '#4a4e50', {}, 6).box(0.14, 0.01, 0.016, 0.06, 0.52, 0, '#4a4e50').box(0.06, 0.012, 0.03, 0.12, 0.512, 0, '#ffe2a8', { glow: 1.5 }).done();
const crate = () => { const k = K().box(0.24, 0.24, 0.6, 0, 0.12, 0, '#fff', { team: 1 }); for (let i = 0; i < 9; i++) for (const a of [-1, 1]) k.add(new THREE.BoxGeometry(0.012, 0.19, 0.022), '#d5d5d5', { team: 0.8, at: [a * 0.12, 0.12, -0.24 + i * 0.06] }); return k.done(); };
// ---- the country ----
const farm = () => K().box(0.8, 0.42, 0.55, 0, 0.21, 0, '#c9bfa9').prism([[-0.36, 0.4], [0.36, 0.4], [0, 0.72]], 0.92, 0, '#6e4335').box(0.1, 0.3, 0.1, 0.25, 0.68, 0, '#7a5a4a').box(0.13, 0.25, 0.02, 0, 0.13, 0.28, '#4a3426').box(0.13, 0.12, 0.02, -0.24, 0.24, 0.28, '#ffcf80', { glow: 0.12 }).box(0.13, 0.12, 0.02, 0.24, 0.24, 0.28, '#ffcf80', { glow: 0.12 })
  .add(cham(0.7, 0.5, 1.1), '#8a3b2c', { at: [1.35, 0.25, -0.2] }).add(new THREE.CylinderGeometry(0.37, 0.37, 1.16, 6, 1, false, Math.PI / 2, Math.PI), '#595450', { rot: [Math.PI / 2, 0, 0], at: [1.35, 0.46, -0.2] }).box(0.36, 0.4, 0.02, 1.35, 0.2, 0.36, '#d9d2c2').cyl(0.19, 0.19, 0.95, 1.95, 0.47, 0.05, '#aeb4b7', {}, 16).add(new THREE.SphereGeometry(0.19, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#c4c9cb', { at: [1.95, 0.95, 0.05] }).add(new THREE.CylinderGeometry(0.13, 0.13, 0.24, 12), '#b99a52', { rot: [0, 0, Math.PI / 2], at: [0.45, 0.13, -0.75] }).add(new THREE.CylinderGeometry(0.13, 0.13, 0.24, 12), '#b99a52', { rot: [0, 0.5, Math.PI / 2], at: [0.75, 0.13, -0.85] }).done();
const mill = () => K().cyl(0.045, 0.075, 2.5, 0, 1.25, 0, '#e4e6e6', {}, 12).box(0.12, 0.12, 0.3, 0, 2.52, 0.04, '#dfe2e2').done();
const rotor = () => { const k = K().ball(0.06, 0, 0, 0.02, '#e4e6e6', {}, 10, 8); for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; k.add(cham(0.07, 1, 0.018).translate(0, 0.52, 0), '#eceeee', { rot: [0, 0.12, a] }); } return k.done(); };
const truck = () => { const k = K().box(0.2, 0.15, 0.16, 0, 0.13, 0.2, '#5d6248').box(0.18, 0.06, 0.02, 0, 0.16, 0.285, '#141c20').prism([[-0.24, 0.09], [0.1, 0.09], [0.1, 0.24], [0.06, 0.29], [-0.2, 0.29], [-0.24, 0.24]], 0.22, 0, '#6d7053', { team: 0.25 }).box(0.16, 0.03, 0.56, 0, 0.065, 0, '#1e1f1c'); for (const a of [-1, 1]) { for (const z of [0.19, -0.05, -0.17]) k.add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10), '#141414', { rot: [0, 0, Math.PI / 2], at: [a * 0.095, 0.05, z] }); k.box(0.035, 0.025, 0.01, a * 0.07, 0.09, 0.285, '#fff3cf', { glow: 1.4 }).box(0.03, 0.02, 0.01, a * 0.08, 0.09, -0.285, '#ff2a18', { glow: 1 }); } return k.done(); };
const bird = () => { const k = K(), tri = (p, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...p, ...p.slice(0, 3), ...p.slice(6, 9), ...p.slice(3, 6)], 3)); k.add(g, c, { win: 6 }); }; for (const s of [-1, 1]) { tri([0, 0, 0.05, s * 0.17, 0, 0.03, 0, 0, -0.04], '#e9ebec'); tri([s * 0.17, 0, 0.03, s * 0.34, 0, -0.06, s * 0.12, 0, -0.02], '#8d9498'); } return k.add(new THREE.SphereGeometry(0.035, 7, 5).scale(1, 0.9, 3), '#f1f1ee').done(); };
const fire = () => { const k = K(); for (let i = 0; i < 4; i++) k.add(new THREE.CylinderGeometry(0.02, 0.025, 0.3, 6), '#2b2019', { rot: [0.95, i * 1.57, 0], at: [Math.sin(i * 1.57) * 0.06, 0.07, Math.cos(i * 1.57) * 0.06] }); for (let i = 0; i < 7; i++) k.add(new THREE.DodecahedronGeometry(0.04), '#5d5a55', { at: [Math.cos(i * 0.9) * 0.19, 0.02, Math.sin(i * 0.9) * 0.19] }); return k.done(); };
const park = () => { const k = K().box(1.1, 0.03, 1.05, 0, 0.015, 0, '#55732f').box(0.12, 0.034, 1.05, 0.05, 0.018, 0, '#b8a988'); for (const [x, z, q] of [[-0.3, -0.3, 0.2], [-0.32, 0.25, 0.17], [0.34, -0.22, 0.19], [0.33, 0.3, 0.15]]) k.cyl(0.02, 0.028, 0.16, x, 0.08, z, '#4a3524', {}, 6).add(jitter(new THREE.IcosahedronGeometry(q, 2), 0.16, x), '#466327', { at: [x, 0.16 + q * 0.8, z] }).add(jitter(new THREE.IcosahedronGeometry(q * 0.65, 1), 0.16, z), '#587a30', { at: [x + q * 0.4, 0.2 + q * 1.3, z + 0.03] }); return k.done(); };
const crane = () => K().box(0.08, 1.3, 0.08, -0.25, 0.65, 0, '#d59a2e').box(0.08, 1.3, 0.08, 0.25, 0.65, 0, '#d59a2e').box(0.62, 0.08, 0.1, 0, 1.3, 0, '#d59a2e').box(0.1, 0.1, 1.9, 0, 1.38, 0.35, '#d59a2e').box(0.22, 0.2, 0.26, 0, 1.24, -0.2, '#e8e4d6').box(0.02, 0.6, 0.02, 0, 1.05, 1.1, '#333').done();
const slab = () => K().box(1, 1, 1, 0, 0.5, 0, '#7d7f7c').done();
const flag = () => K().cyl(0.025, 0.035, 2.4, 0, 1.2, 0, '#d8d8d0', {}, 6).ball(0.05, 0, 2.42, 0, '#e8c860', {}, 8, 6).add(new THREE.BoxGeometry(0.012, 0.5, 0.9, 1, 1, 10), '#fff', { at: [0, 2.1, 0.47], team: 1, glow: 0.1, win: 5 }).done();

/** A tuft of three bent, tapering blades, 0.25 tall. */
export function bladeGeometry() {
  const P = []; for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4, c = Math.cos(a), s = Math.sin(a), w = 0.013, ox = c * 0.045, oz = s * 0.045, h = 0.25 - i * 0.045, L = 0.1; const V = (t, side) => [ox + c * L * t * t - s * w * side * (1 - t * 0.85), h * t, oz + s * L * t * t + c * w * side * (1 - t * 0.85)]; P.push(...V(0, -1), ...V(0, 1), ...V(0.55, 1), ...V(0, -1), ...V(0.55, 1), ...V(0.55, -1), ...V(0.55, -1), ...V(0.55, 1), ...V(1, 0)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); return g;
}
const strip = (g) => { for (const a of ['aTeam', 'aGlow', 'aLimb', 'aWin']) g.deleteAttribute(a); return g; };
const leafy = (f) => { const k = K(); f(k); return strip(k.done()); };
const jitter = (g, a, seed) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const h = Math.sin(p.getX(i) * 91.7 + p.getY(i) * 47.3 + p.getZ(i) * 71.1 + seed) * 0.5; p.setXYZ(i, p.getX(i) * (1 + h * a), p.getY(i) * (1 + h * a * 0.7), p.getZ(i) * (1 - h * a)); } return g; };
/** One sheet for all foliage: a spray of leaves on the left, a needled branch on the right, solid along the bottom. */
export function leafTexture() {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); let q = 7; const R = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  const line = (a, b, d, e, w, t) => { x.strokeStyle = `rgb(${t},${t},${t * 0.92})`; x.lineWidth = w; x.beginPath(); x.moveTo(a, b); x.lineTo(d, e); x.stroke(); }; x.lineCap = 'round';
  // left: a spray of twigs, each carrying small pointed leaves, darker beneath and brighter on top
  const leaf = (X, Y, a, l, t) => { x.save(); x.translate(X, Y); x.rotate(a); x.fillStyle = `rgb(${t},${t},${t * 0.86})`; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(l * 0.5, -l * 0.42, l, 0); x.quadraticCurveTo(l * 0.5, l * 0.42, 0, 0); x.fill(); x.restore(); };
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < 30; i++) { const a = R() * 6.283, L = 120 + R() * 95; let X = 256, Y = 240, b = a; for (let k = 0; k < 12; k++) { const X1 = X + Math.cos(b) * L / 12, Y1 = Y + Math.sin(b) * L / 12; line(X, Y, X1, Y1, 2.5, 95); X = X1; Y = Y1; b += (R() - 0.5) * 0.35; if (k > 2) for (const s of [-1, 1]) leaf(X, Y, b + s * (0.6 + R() * 0.7), 15 + R() * 13, 105 + pass * 38 + R() * 62); } }
  // right: a conifer bough, needles along every side shoot
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 26; i++) { const f = i / 26, s = i % 2 ? 1 : -1, l = (1 - f * 0.78) * 178 * (0.75 + R() * 0.35), y = 486 - f * 462, dx = s * l, dy = -52 - R() * 34; line(768, y, 768 + dx, y + dy, 3, 88); const n = Math.round(l / 5.5); for (let k = 0; k < n; k++) { const t = k / n, X = 768 + dx * t, Y = y + dy * t; for (const e of [-1, 1]) { const a = Math.atan2(dy, dx) + e * (0.65 + R() * 0.3), z = 11 + R() * 7; line(X, Y, X + Math.cos(a) * z, Y + Math.sin(a) * z, 2.2, 110 + pass * 55 + R() * 70); } } }
  x.fillStyle = '#fff'; x.fillRect(0, 488, W, 24);
  const d = x.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] < 8) d.data[i] = d.data[i + 1] = d.data[i + 2] = 150;
  const t = new THREE.DataTexture(d.data, W, H, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
const SOLID = [0.5, 0.98];
/** Foliage built from cards: add(solid geometry) for wood, card(...) for leaves. */
class Crown {
  constructor(seed) { this.P = []; this.N = []; this.C = []; this.U = []; this.q = seed; }
  r() { return (this.q = (this.q * 16807) % 2147483647) / 2147483647; }
  solid(g, c) { g = g.index ? g.toNonIndexed() : g; col.set(c); const p = g.attributes.position; for (let i = 0; i < p.count; i++) this.C.push(col.r, col.g, col.b), this.U.push(...SOLID); this.P.push(...p.array); this.N.push(...g.attributes.normal.array); return this; }
  /** A quad from its corners; `half` 0 is leaves and 1 needles (whose tip is at the far end); normals point out of the crown. */
  card(a, b, c, d, half, tone, mid, up = 0.35) {
    const u0 = half * 0.5 + 0.01, u1 = half * 0.5 + 0.49, uv = [[u0, 0.94], [u1, 0.94], [u1, 0.01], [u0, 0.01]], v = [a, b, c, d]; col.set(tone);
    for (const i of [0, 1, 2, 0, 2, 3]) { const p = v[i], n = new THREE.Vector3(p.x - mid[0], p.y - mid[1], p.z - mid[2]).normalize(); n.y += up; n.normalize(); this.P.push(p.x, p.y, p.z); this.N.push(n.x, n.y, n.z); const k = 0.62 + 0.45 * Math.min(1, Math.max(0, (p.y - mid[1]) * 1.1 + 0.5)); this.C.push(col.r * k, col.g * k, col.b * k); this.U.push(...uv[i]); }
  }
  /** A clump of leaf sprays spread over a ball. */
  clump(x, y, z, r, n, tone, mid, size = 0.3) {
    const e = new THREE.Euler(), o = new THREE.Object3D(); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, ph = Math.acos(1 - 1.75 * t), th = i * 2.4 + this.r(); o.position.set(x + Math.sin(ph) * Math.cos(th) * r * 0.82, y + Math.cos(ph) * r * 0.78, z + Math.sin(ph) * Math.sin(th) * r * 0.82); o.lookAt(o.position.x * 2 - x + (this.r() - 0.5) * r, o.position.y * 2 - y + (this.r() - 0.2) * r, o.position.z * 2 - z + (this.r() - 0.5) * r); o.rotateZ(this.r() * 6.3); o.updateMatrix(); const s = size * (0.8 + this.r() * 0.45), V = (a, b) => new THREE.Vector3(a * s, b * s, 0).applyMatrix4(o.matrix); this.card(V(-1, -1), V(1, -1), V(1, 1), V(-1, 1), 0, tone, mid); } return this;
  }
  done() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2)); return g; }
}
const trunk = (r0, r1, h, x = 0, z = 0, lean = 0) => new THREE.CylinderGeometry(r1, r0, h, 6, 1, true).translate(0, h / 2, 0).rotateZ(lean).translate(x, 0, z);
const broad = (seed, lobes, tone, tone2) => {
  const k = new Crown(seed), mid = [0, 0.95, 0]; k.solid(trunk(0.085, 0.045, 0.85), '#5a4632').solid(trunk(0.035, 0.018, 0.5, 0.02, 0, -0.6).translate(0, 0.45, 0), '#5a4632').solid(trunk(0.035, 0.018, 0.5, 0, 0.02, 0.6).translate(0, 0.45, 0), '#5a4632');
  for (const [x, y, z, r] of lobes) { k.solid(new THREE.IcosahedronGeometry(r * 0.62, 1).translate(x, y, z), '#3c4433'); k.clump(x, y, z, r, Math.round(16 + r * 44), k.r() > 0.5 ? tone : tone2, mid, 0.23); }
  return { near: k.done(), far: leafy((q) => { q.cyl(0.05, 0.09, 0.7, 0, 0.35, 0, '#4a3524', {}, 5); for (const [x, y, z, r] of lobes) q.add(jitter(new THREE.IcosahedronGeometry(r * 1.06, 1), 0.2, x), y > 1.1 ? '#8f9c7a' : '#75836a', { at: [x, y, z] }); }) };
};
const LOBES = [[[0, 1, 0, 0.44], [0.3, 0.84, 0.14, 0.31], [-0.27, 0.9, -0.16, 0.32], [0.03, 1.27, -0.05, 0.28], [-0.05, 0.85, 0.3, 0.27]], [[0, 1.15, 0, 0.36], [0.16, 0.86, 0.12, 0.33], [-0.18, 0.92, -0.06, 0.3], [0.02, 1.48, 0.02, 0.26]]];
const conifer = (snow, seed) => {
  const k = new Crown(seed), H = 1.95; k.solid(trunk(0.075, 0.015, H * 0.95), '#4c3a2a'); k.solid(new THREE.ConeGeometry(0.3, H * 0.8, 7, 1, true).translate(0, 0.3 + H * 0.4, 0), '#27332a');
  for (let t = 0; t < 9; t++) { const f = t / 9, y = 0.36 + f * (H - 0.4), len = 0.6 * (1 - f * 0.86) + 0.05, n = 7 - Math.floor(f * 3); for (let i = 0; i < n; i++) { const a = (i / n + t * 0.38 + k.r() * 0.08) * 6.283, l = len * (0.85 + k.r() * 0.3), w = l * 0.62, c = Math.cos(a), s = Math.sin(a), V = (o, side, dy) => new THREE.Vector3(c * o - s * side, y + dy, s * o + c * side); k.card(V(0, -w, 0.1), V(0, w, 0.1), V(l, w, -l * 0.42), V(l, -w, -l * 0.42), 1, snow && k.r() < 0.62 ? '#ffffff' : snow ? '#4d6a58' : t % 2 ? '#8c9d8c' : '#7b8d80', [0, y - 0.3, 0], 0.5); } }
  k.card(new THREE.Vector3(-0.09, H - 0.28, 0), new THREE.Vector3(0.09, H - 0.28, 0), new THREE.Vector3(0.09, H + 0.1, 0), new THREE.Vector3(-0.09, H + 0.1, 0), 1, '#8c9d8c', [0, 1, 0]);
  if (snow) { const a = k.C; for (let i = 0; i < a.length; i += 3) if (a[i] > 0.6) { a[i] *= 1.25; a[i + 1] *= 1.28; a[i + 2] *= 1.36; } }
  return { near: k.done(), far: leafy((q) => { q.cyl(0.05, 0.08, 0.4, 0, 0.2, 0, '#3a2a1c', {}, 5); [[0.54, 0.8, 0.68], [0.42, 0.75, 1.1], [0.28, 0.75, 1.52]].forEach(([r, h, y], i) => { q.add(new THREE.ConeGeometry(r, h, 8), snow ? '#4a6554' : i === 2 ? '#7f907e' : '#6d7f72', { at: [0, y, 0] }); if (snow) q.add(new THREE.ConeGeometry(r * 0.72, h * 0.6, 8), '#ffffff', { at: [0, y + h * 0.24, 0] }); }); }) };
};
const palm = (seed) => {
  const k = new Crown(seed), top = [0.16, 1.5, 0]; for (let i = 0; i < 5; i++) { const f = i / 5, x = f * f * 0.16; k.solid(new THREE.CylinderGeometry(0.042 - f * 0.012, 0.052 - f * 0.012, 0.32, 7, 1, true).rotateZ(-f * 0.2).translate(x, 0.15 + i * 0.3, 0), i % 2 ? '#8d7658' : '#7d684c'); }
  for (let i = 0; i < 13; i++) { const a = i * 2.4, c = Math.cos(a), s = Math.sin(a), lift = 0.1 + 0.3 * k.r(), l = 0.5 + k.r() * 0.16, V = (o, side, dy) => new THREE.Vector3(top[0] + c * o - s * side, top[1] + dy, top[2] + s * o + c * side), t = i % 3 ? '#8fa262' : '#a3a45e'; k.card(V(0, -0.15, 0), V(0, 0.15, 0), V(l * 1.1, 0.2, lift - 0.12), V(l * 1.1, -0.2, lift - 0.12), 1, t, [0.16, 1.1, 0], 0.7); k.card(V(l * 0.55, -0.17, lift * 0.55 - 0.02), V(l * 0.55, 0.17, lift * 0.55 - 0.02), V(l * 1.75, 0.1, lift - 0.62), V(l * 1.75, -0.1, lift - 0.62), 1, t, [0.16, 1.1, 0], 0.7); }
  for (let i = 0; i < 3; i++) k.solid(new THREE.SphereGeometry(0.045, 7, 5).translate(top[0] + Math.cos(i * 2.1) * 0.06, 1.42, Math.sin(i * 2.1) * 0.06), '#6a4a2a');
  return { near: k.done(), far: leafy((q) => { q.cyl(0.035, 0.06, 1.5, 0.05, 0.75, 0, '#7a6246', {}, 5); for (let i = 0; i < 8; i++) { const a = i * 0.785; q.add(new THREE.BoxGeometry(0.2, 0.02, 0.78).translate(0, 0, 0.38).rotateX(0.35 + (i % 2) * 0.25), '#86985e', { rot: [0, a, 0], at: [0.12, 1.5, 0] }); } }) };
};
/** A boulder split along flat faces: a ball cut by a dozen planes. */
const rock = () => { const g = leafy((k) => { [[0.42, 0, 0.12, 0, 3], [0.27, 0.45, 0.06, 0.18, 5], [0.18, -0.4, 0.04, 0.28, 9]].forEach(([r, x, y, z, q]) => {
  const s = new THREE.IcosahedronGeometry(1, 4), p = s.attributes.position, v = new THREE.Vector3(), cuts = []; let n = q * 7919; const R = () => ((n = (n * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 13; i++) { const a = R() * 6.283, u = R() * 1.7 - 0.6, w = Math.sqrt(Math.max(0, 1 - u * u)); cuts.push([new THREE.Vector3(Math.cos(a) * w, u, Math.sin(a) * w), 0.6 + R() * 0.26]); }
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [c, d] of cuts) { const e = v.dot(c) - d; if (e > 0) v.addScaledVector(c, -e); } p.setXYZ(i, v.x * r * 1.35, v.y * r * 0.95, v.z * r * 1.1); }
  s.deleteAttribute('normal'); s.computeVertexNormals(); k.add(toCreasedNormals(s, 0.3), '#8d877f', { at: [x, y, z] }); }); }); return { near: g, far: g, solid: true }; };
const shrub = (seed) => { const k = new Crown(seed), L = [[0, 0.2, 0, 0.24], [0.2, 0.15, 0.1, 0.18], [-0.17, 0.14, 0.14, 0.17]]; for (const [x, y, z, r] of L) { k.solid(new THREE.IcosahedronGeometry(r * 0.7, 1).translate(x, y, z), '#4c4a34'); k.clump(x, y, z, r, 11, '#999c6c', [0, 0.1, 0], 0.15); } return { near: k.done(), far: leafy((q) => { for (const [x, y, z, r] of L) q.add(jitter(new THREE.IcosahedronGeometry(r, 1), 0.3, x), '#8b8f60', { at: [x, y, z] }); }) }; };
const lazy = (f) => { let v; return () => (v ||= f()); };
const KINDS = { temperate: lazy(() => [conifer(false, 11), broad(5, LOBES[0], '#8f9f74', '#7f8f6c'), broad(9, LOBES[1], '#97a06e', '#83926a')]), ocean: lazy(() => [palm(3), broad(5, LOBES[0], '#8f9f74', '#7f8f6c'), palm(8)]), arid: lazy(() => [shrub(3), rock(), shrub(8)]), ice: lazy(() => [conifer(true, 11), conifer(true, 23), rock()]) };
export const TREES = { get temperate() { return KINDS.temperate(); }, get ocean() { return KINDS.ocean(); }, get arid() { return KINDS.arid(); }, get ice() { return KINDS.ice(); } };

export const MODELS = { soldier, tank, soldierFar, tankFar, apc, apcFar, artillery, artilleryFar, drone, airlift, nuke, chute, bomb, fighter, bomber, destroyer, battleship, transport, carrier, submarine, block: () => block('#b3a48f', '#6d6f70', 1), block2: () => block('#979ca1', '#5c6063', 4), block3: () => block('#a87e69', '#5c5552', 7), farm, mill, rotor, truck, bird, fire, tower, glass, plaza, car, lamp, crate, park, shed, stack, dome, crane, slab, flag };

/** One draw call per model, refilled every frame. */
export class Pools {
  constructor(scene) {
    this.scene = scene; this.pools = {};
    const mat = fogged(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.1 }), {
      vertPars: 'attribute float aTeam,aGlow,aWin; attribute vec2 aLimb; attribute vec3 iTeam; attribute vec4 iAnim; varying vec3 vTeam; varying vec4 vX; varying vec3 vOP; varying vec3 vON; varying vec3 vLP; varying float vChar;',
      // iAnim: x walking phase, y stride, z light level, w burnt black
      vert: `vLP=position; vChar=iAnim.w; if(aLimb.x!=0.){ float an=sin(iAnim.x)*aLimb.x*iAnim.y; float y0=transformed.y-aLimb.y; transformed.z+=-y0*sin(an); transformed.y=aLimb.y+y0*cos(an); }
             if(aWin>5.5) transformed.y+=abs(position.x)*sin(iAnim.x)*.9; else if(aWin>4.5){ float q=position.z; transformed.x+=sin(uTime*5.+q*6.5)*.075*q; transformed.y+=sin(uTime*3.7+q*4.)*.03*q; }
             vTeam=iTeam; vX=vec4(aTeam,aGlow,aWin,iAnim.z); vOP=(instanceMatrix*vec4(transformed,1.)).xyz-(instanceMatrix*vec4(0.,0.,0.,1.)).xyz; vON=normal;`,
      fragPars: 'varying vec3 vTeam; varying vec4 vX; varying vec3 vOP; varying vec3 vON; varying vec3 vLP; varying float vChar; float gWin,gGlass,gPool;  float box2(vec2 q,vec2 c,vec2 h){ vec2 d=abs(q-c)-h; return max(d.x,d.y); }',
      frag: /* glsl */`
        gWin=0.; gGlass=0.; gPool=0.; float VD=length(vViewPosition), fine=1.-smoothstep(40.,130.,VD);
        // paint wears: broad fading, fine grime, dust thrown up from below
        vec4 g1=texture2D(uNoise,vLP.xz*.55+vLP.y*.31), g2=texture2D(uNoise,vLP.zy*1.9+vLP.x*.7); vec3 paint=mix(vColor.rgb,vTeam*.85,vX.x);
        float worn=vX.y>.05?0.:1.; diffuseColor.rgb=paint*mix(1.,(.78+.36*g1.g)*(.86+.28*g2.g),worn);
        if(vX.z>.5&&vX.z<1.5&&abs(vON.y)<.5||vX.z>2.5&&vX.z<3.5&&abs(vON.y)<.5){
          bool curt=vX.z>2.5; float hor=curt?atan(vOP.x,vOP.z)*1.1:(abs(vON.x)>.5?vOP.z:vOP.x); vec2 q=vec2(hor,vOP.y)*(curt?vec2(4.2,4.4):vec2(4.3,4.2)); vec2 c=floor(q),f=fract(q), aa=fwidth(q)*.7+.001;
          vec2 lo=curt?vec2(.06,.12):vec2(.24,.26), hi=curt?vec2(.94,.95):vec2(.76,.8); vec2 e=smoothstep(lo-aa,lo+aa,f)*(1.-smoothstep(hi-aa,hi+aa,f)); float w=e.x*e.y, far=clamp(VD/300.,0.,1.); w=mix(w,.32,far*far);
          float r=fract(sin(dot(c+floor(vTeam.rg*7.)+floor(vW.xz*.2),vec2(12.99,78.23)))*43758.5);
          diffuseColor.rgb*=.86+.14*smoothstep(.0,.1,abs(f.y-.08)); diffuseColor.rgb*=.8+.2*smoothstep(0.,1.2,vOP.y);      // a string course each floor, soot at street level
          diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.045,.07,.1),vec3(.2,.195,.175),step(.8,fract(r*7.7))*.6),w*.92); gGlass=w; gWin=w*step(mix(.95,.42,uNight),r)*vX.w*(.5+.8*fract(r*31.))*(.35+1.25*uNight); }
        else if(vX.z>3.5&&vX.z<4.5){ gGlass=.8; }
        else if(vX.z>1.5&&vX.z<2.5&&vON.y>.5){
          // a town's floor: asphalt streets between the lots, an avenue, and a paved yard for troops and aircraft
          vec2 q=vOP.xz; float gx=abs(fract((q.x+2.96)/1.48+.5)-.5)*1.48, gz=abs(fract((q.y+3.075)/1.35+.5)-.5)*1.35, av=abs(q.y-1.42), up=step(q.y,1.3);
          vec2 t=abs(fract(q*1.6)-.5); float joint=smoothstep(.47,.5,max(t.x,t.y))*fine; vec3 pave=vec3(.33,.325,.31)*(.8+.4*g2.g)*(.9+.2*g1.r)*(1.-.35*joint);
          float road=max(up*max(step(gx,.15),step(gz,.13)),step(av,.24)); vec4 rel=texture2D(uDet,q*.8); vec3 tar=vec3(.06,.062,.066)*(.6+.9*rel.g)*(.8+.4*g1.r); pave*=.8+.45*rel.g; float ldx=abs(fract((q.x+3.7)/1.48+.5)-.5)*1.48; gPool=exp(-(ldx*ldx+(q.y-1.62)*(q.y-1.62))*6.)*step(abs(q.x),4.3)+.3*up*exp(-min(gx,gz)*min(gx,gz)*20.);
          float dash=max(up*step(.13,gz)*step(gx,.009)*step(.5,fract(q.y*3.)),max(up*step(.15,gx)*step(gz,.009)*step(.5,fract(q.x*3.)),step(av,.01)*step(.4,fract(q.x*2.2)))); 
          float kerb=max(up*max(step(abs(gx-.16),.013)*step(.13,gz),step(abs(gz-.14),.013)*step(.15,gx))*step(.24,av),0.);
          float zebra=up*step(gz,.13)*0.+step(abs(q.y-1.1),.05)*step(gx,.14)*step(.5,fract(q.x*14.));
          vec3 c=mix(pave,tar,road); c=mix(c,vec3(.5),kerb*.6*fine); c=mix(c,vec3(.74,.72,.64),max(dash,zebra)*fine*.85);
          if(q.y>1.7){ float pad=box2(q,vec2(2.5,3.05),vec2(1.75,1.15)); c=mix(c,vec3(.105,.108,.112)*(.8+.4*g2.g),step(pad,0.)); c=mix(c,vec3(.8,.62,.14),step(abs(pad+.05),.014)*fine);
            c=mix(c,vec3(.8),step(pad,-.1)*step(abs(q.x-.88-1.62*floor((q.x-.88)/1.62+.5)),.012)*fine*.8); float bay=box2(q,vec2(-1.95,3.25),vec2(1.85,.95)); vec2 b=abs(fract((q-vec2(-3.8,2.3))/vec2(1.85,.95))-.5)*vec2(1.85,.95); 
            c=mix(c,vec3(.75),step(bay,0.)*step(.905,b.x+.0)*fine*.7); c=mix(c,c*.6,step(bay,0.)*smoothstep(.55,.75,g1.r)*.6); }
          float rim=max(abs(q.x),abs(q.y)); c=mix(c,vec3(.2,.17,.12),smoothstep(4.1,4.5,rim+(g1.g-.5)*.8)*.8); diffuseColor.rgb=c; }
        diffuseColor.rgb*=mix(1.,.09,vChar);`,
      normal: '',
    });
    const inner = mat.onBeforeCompile; mat.onBeforeCompile = (s) => { inner(s); s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(clamp(roughnessFactor+(g2.g-.5)*.3,.3,1.),.09,gGlass); roughnessFactor=mix(roughnessFactor,min(roughnessFactor,.32),uWet*.7);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=mix(metalnessFactor,.55,gGlass*.6);').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=(1.-vChar)*(paint*vX.y*(1.1+1.4*uNight)+vec3(1.,.66,.3)*gWin*.9)+diffuseColor.rgb*vec3(1.,.68,.34)*gPool*uNight*4.5;'); };
    this.mat = mat; this.d = new THREE.Object3D(); this.d.rotation.order = 'YXZ';
  }
  pool(name) {
    let p = this.pools[name]; if (p) return p;
    p = this.pools[name] = { geo: MODELS[name](), cap: 0, n: 0, mesh: null }; this.grow(p, 64); return p;
  }
  grow(p, cap) {
    const old = p.mesh, geo = p.geo.clone(), m = new THREE.InstancedMesh(geo, this.mat, cap);
    geo.setAttribute('iTeam', new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3)); geo.setAttribute('iAnim', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
    if (old) { m.instanceMatrix.array.set(old.instanceMatrix.array); geo.attributes.iTeam.array.set(old.geometry.attributes.iTeam.array); geo.attributes.iAnim.array.set(old.geometry.attributes.iAnim.array); this.scene.remove(old); old.geometry.dispose(); old.dispose(); }
    m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; p.mesh = m; p.cap = cap; this.scene.add(m);
  }
  begin() { for (const k in this.pools) this.pools[k].n = 0; }
  /** put(name, x, y, z, {yaw, pitch, roll, s, sx, sy, sz, team, phase, stride, lit}) */
  put(name, x, y, z, o) {
    if (this.view) for (const q of this.view.planes) if (q.normal.x * x + q.normal.y * y + q.normal.z * z + q.constant < -this.margin) return;       // out of sight, shadow and all
    const p = this.pool(name), d = this.d; if (p.n === p.cap) this.grow(p, p.cap * 2);
    const i = p.n++, s = o.s ?? 1; d.position.set(x, y, z); d.rotation.set(o.pitch || 0, o.yaw || 0, o.roll || 0); d.scale.set(s * (o.sx ?? 1), s * (o.sy ?? 1), s * (o.sz ?? 1)); d.updateMatrix(); p.mesh.setMatrixAt(i, d.matrix);
    const t = p.mesh.geometry.attributes.iTeam.array, a = p.mesh.geometry.attributes.iAnim.array; t[i * 3] = o.team.r; t[i * 3 + 1] = o.team.g; t[i * 3 + 2] = o.team.b;
    a[i * 4] = o.phase || 0; a[i * 4 + 1] = o.stride || 0; a[i * 4 + 2] = o.lit ?? 0; a[i * 4 + 3] = o.char || 0;
  }
  end() { for (const k in this.pools) { const p = this.pools[k], m = p.mesh; m.count = p.n; m.visible = p.n > 0; if (!p.n) continue; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.iTeam.needsUpdate = true; m.geometry.attributes.iAnim.needsUpdate = true; } }
}
