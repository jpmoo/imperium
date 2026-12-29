// The flat layer over the map: counters when the camera is high, names, paths and brackets.
import { UNITS } from '../engine/game.js';
import { ICONS } from './icons.js';
import { S } from './shared.js';

const P = Object.fromEntries(Object.entries(ICONS).map(([k, d]) => [k, new Path2D(d)]));
const FACE = [{ bg: '#f0b02c', ink: '#1a1405' }, { bg: '#d3294a', ink: '#fff1ee' }, { bg: '#c9d2da', ink: '#1c2329' }];
const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const RANK = ['battleship', 'carrier', 'transport', 'airlift', 'destroyer', 'submarine', 'nuke', 'bomber', 'tank', 'artillery', 'apc', 'army', 'fighter'];

export class Markers {
  constructor(canvas, stage) { this.c = canvas; this.x = canvas.getContext('2d'); this.stage = stage; }
  resize() { const d = Math.min(devicePixelRatio || 1, 2); this.d = d; this.c.width = innerWidth * d; this.c.height = innerHeight * d; }
  counter(px, py, size, icon, face, { n = 0, hurt = 0, round = 3, dim = 1 } = {}) {
    const c = this.x, w = size * 1.42, h = size; c.globalAlpha = this.alpha * dim;
    c.fillStyle = 'rgba(8,12,18,.55)'; c.beginPath(); c.roundRect(px - w / 2 - 1.5, py - h / 2 - 0.5, w + 3, h + 4, round + 1); c.fill();
    c.fillStyle = face.bg; c.beginPath(); c.roundRect(px - w / 2, py - h / 2, w, h, round); c.fill();
    c.save(); const k = w * 0.8 / 24; c.translate(px - 12 * k, py - 8 * k); c.scale(k, k); c.fillStyle = face.ink; c.fill(P[icon]); c.restore();
    if (hurt) { c.fillStyle = '#0d1218'; c.fillRect(px - w / 2, py + h / 2 - 2.5, w, 2.5); c.fillStyle = '#7ee08a'; c.fillRect(px - w / 2, py + h / 2 - 2.5, w * hurt, 2.5); }
    if (n > 1 && size > 13) { c.font = `700 ${Math.round(size * 0.52)}px Saira`; const t = String(n), tw = c.measureText(t).width + 6; c.fillStyle = '#0d1218'; c.beginPath(); c.roundRect(px + w / 2 - tw * 0.6, py - h / 2 - size * 0.3, tw, size * 0.58, 3); c.fill(); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, px + w / 2 - tw * 0.1, py - h / 2 + 0.5); }
  }
  draw(ui) {
    const st = this.stage, g = st.g, c = this.x, D = st.cam.dist, known = g.sides[0].known; c.setTransform(this.d, 0, 0, this.d, 0, 0); c.clearRect(0, 0, st.w, st.h);
    const high = ss(68, 88, D), cellPx = S * st.h / (2 * Math.tan(st.camera.fov * Math.PI / 360) * D), size = Math.max(11, Math.min(25, cellPx * 0.6)), cityS = Math.max(12, Math.min(25, cellPx * 0.68));
    const at = (x, y, h = 1) => st.project(st.X(x), Math.max(h, st.world.height(st.X(x), st.Z(y)) + 0.6), st.Z(y)), on = (p) => p && p.x > -40 && p.y > -40 && p.x < st.w + 40 && p.y < st.h + 40;
    this.path(ui, at);
    for (const q of g.cities) {
      const own = known[q.id]; if (own === undefined || q.ruin) continue; const p = at(q.x, q.y, 1.5); if (!on(p)) continue; const f = FACE[own < 0 ? 2 : own], mine = own === 0 ? g.here(q.x, q.y).filter((u) => u.on == null).length : 0;
      if (high > 0.01) { this.alpha = high; this.counter(p.x, p.y, cityS, 'city', f, { n: mine, round: cityS * 0.5 }); }
      if (cellPx > 15) { const y = high > 0.5 ? p.y + cityS * 0.5 + 12 : at(q.x, q.y + 0.62, 1)?.y ?? p.y; c.globalAlpha = ss(15, 24, cellPx) * 0.95; c.font = `600 ${cellPx > 60 ? 15 : 12}px Saira`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3.5; c.lineJoin = 'round'; c.strokeStyle = 'rgba(8,12,18,.8)'; c.strokeText(q.name, p.x, y); c.fillStyle = own < 0 ? '#e6ecf1' : own ? '#ff8d9c' : '#ffd377'; c.fillText(q.name, p.x, y); }
    }
    this.alpha = 1; const cells = new Map();
    for (const u of g.units.values()) { if (u.on != null || !g.visible(0, u)) continue; const k = g.cell(u.x, u.y); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(u); }
    for (const list of cells.values()) {
      const u = list.reduce((a, b) => (RANK.indexOf(b.type) < RANK.indexOf(a.type) ? b : a)); if (g.city(u.x, u.y) && u.side === 0 && !list.includes(ui.cur)) { continue; }
      const v = st.vis.get(u.id); if (!v) continue; const p = st.project(v.x, (v.y || 0) + 1, v.z); if (!on(p)) continue; const show = list.includes(ui.cur) ? ui.cur : u, load = u.side === 0 ? g.hold(u).length : 0, full = UNITS[show.type].str;
      if (high > 0.01) { this.alpha = high; const inTown = !!g.city(u.x, u.y); this.counter(p.x, p.y - (inTown ? cityS : 0), size, show.type, FACE[show.side], { n: u.side ? 0 : load || (inTown ? 0 : list.length), hurt: show.hp < full ? show.hp / full : 0, dim: u.side === 0 && u.moves <= 0 && !u.order ? 0.72 : 1 }); }
      else { const q = st.project(v.x, (v.y || 0) + (UNITS[u.type].domain === 'sea' ? 4 : 1.9), v.z); if (q) { c.globalAlpha = 0.9; c.fillStyle = FACE[u.side].bg; c.beginPath(); c.moveTo(q.x, q.y + 5); c.lineTo(q.x - 5, q.y - 2); c.lineTo(q.x + 5, q.y - 2); c.fill(); if (u.side === 0 && (load || list.length > 1)) { c.font = '700 13px Saira'; c.textAlign = 'center'; c.lineWidth = 3; c.strokeStyle = 'rgba(8,12,18,.8)'; c.strokeText(load || list.length, q.x, q.y - 11); c.fillText(load || list.length, q.x, q.y - 11); } if (show.hp < full) { c.fillStyle = 'rgba(8,12,18,.8)'; c.fillRect(q.x - 17, q.y - 7, 34, 4); c.fillStyle = '#7ee08a'; c.fillRect(q.x - 16, q.y - 6, 32 * show.hp / full, 2); } } }
    }
    // where an enemy that has slipped away was last seen
    const G = ui.ghost, gp = G && G.until > st.time && at(G.x, G.y, 1.5); if (on(gp)) { this.alpha = Math.min(1, G.until - st.time); this.counter(gp.x, gp.y, Math.max(size, 22), G.type, FACE[1], { dim: 0.6 }); c.globalAlpha = this.alpha; c.font = '700 14px Saira'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3.5; c.strokeStyle = 'rgba(8,12,18,.85)'; c.strokeText('Last seen here', gp.x, gp.y + 28); c.fillStyle = '#ff8d9c'; c.fillText('Last seen here', gp.x, gp.y + 28); }
    c.globalAlpha = 1; this.cursor(ui, at);
  }
  quad(x, y, inset = 0) { const st = this.stage, X = st.X(x), Z = st.Z(y), r = S / 2 - inset; return [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b]) => st.project(X + a, Math.max(0.1, st.world.height(X + a, Z + b)), Z + b)); }
  outline(q, len) { const c = this.x; if (q.some((p) => !p)) return; c.beginPath(); q.forEach((p, i) => { const n = q[(i + 1) % 4], b = q[(i + 3) % 4]; c.moveTo(p.x + (b.x - p.x) * len, p.y + (b.y - p.y) * len); c.lineTo(p.x, p.y); c.lineTo(p.x + (n.x - p.x) * len, p.y + (n.y - p.y) * len); }); c.stroke(); }
  cursor(ui, at) {
    const c = this.x, g = this.stage.g; c.lineCap = 'round';
    for (const m of ui.moves || []) { const q = this.quad(m.x, m.y, 1); if (q.some((p) => !p)) continue; c.globalAlpha = m.hot ? 0.3 : 0.055; c.fillStyle = ['attack', 'capture', 'bomb', 'strafe', 'shell', 'drone', 'gun'].includes(m.act) || m.hot ? '#ff4d5e' : ['board', 'scout', 'drop'].includes(m.act) ? '#7fd4ff' : '#ffffff'; if (m.act !== 'move') c.globalAlpha += 0.24; c.beginPath(); q.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); c.fill(); }
    if (ui.hover) { c.globalAlpha = 0.6; c.lineWidth = 1.2; c.strokeStyle = '#fff'; this.outline(this.quad(ui.hover.x, ui.hover.y, 0.2), 0.5); }
    if (ui.sel) { c.globalAlpha = 0.95; c.lineWidth = 2; c.strokeStyle = '#d8e4ee'; this.outline(this.quad(ui.sel.x, ui.sel.y, 0.1), 0.24); }
    if (ui.cur && g.units.has(ui.cur.id)) { const t = 0.5 + 0.5 * Math.sin(this.stage.time * 6); c.globalAlpha = 1; c.lineWidth = 3; c.strokeStyle = '#ffcf4a'; c.shadowColor = '#ffb000'; c.shadowBlur = 12; this.outline(this.quad(ui.cur.x, ui.cur.y, 0.5 - t * 0.9), 0.26); c.shadowBlur = 0; }
    c.globalAlpha = 1;
  }
  path(ui, at) {
    const c = this.x, line = (pts, tone, dash = [7, 6]) => { c.beginPath(); let pen = false; for (const [x, y] of pts) { const p = at(x, y, 1.2); if (!p) { pen = false; continue; } pen ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); pen = true; } c.setLineDash(dash); c.lineDashOffset = -this.stage.time * 18; c.lineWidth = 4.5; c.strokeStyle = 'rgba(8,12,18,.6)'; c.stroke(); c.lineWidth = 2.2; c.strokeStyle = tone; c.stroke(); c.setLineDash([]); };
    c.globalAlpha = 1; for (const l of ui.lines || []) line(l.pts, l.tone);
  }
}
