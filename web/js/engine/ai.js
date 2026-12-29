// The computer commander. It plays through the same step() a person does and reads only what
// its side has seen: `known` for cities, `spotted` for pieces, `seen` for ground.
import { UNITS, N8, dist } from './game.js';
import { components } from './mapgen.js';

const sea = (t) => UNITS[t].domain === 'sea';
const land = (t) => UNITS[t].domain === 'land';
const WARSHIPS = ['destroyer', 'submarine', 'battleship'];
const LAST = ['tank', 'artillery', 'apc', 'army'];      // the order in which a load is dropped on a city
const PREY = { transport: 6, airlift: 6, nuke: 9, bomber: 5, carrier: 4, apc: 4, tank: 3, artillery: 4, army: 3, submarine: 3, fighter: 2, destroyer: 1.5, battleship: 1 };

class Commander {
  constructor(g, side) {
    this.g = g; this.side = side; const S = g.sides[side]; this.S = S;
    this.con = components(g.w, g.h, (i) => S.seen[i] && (g.land[i] || g.ice[i]) && !g.dead[i]).id;
    this.mine = g.mine(side);
    this.targets = g.cities.filter((c) => !c.ruin && S.known[c.id] !== undefined && S.known[c.id] !== side);
    this.enemyCities = this.targets.filter((c) => S.known[c.id] === 1 - side);
    this.foes = g.force(1 - side).filter((u) => g.visible(side, u));
    this.force = g.force(side);
    this.conOf = (o) => this.con[g.cell(o.x, o.y)];
    this.cache = new Map(); this.scouts = {};
    this.frontier = this.unknownEdges();
  }
  unknownEdges() {
    const { g, S } = this, land = {}, water = [];
    for (let i = 0; i < S.seen.length; i++) {
      if (!S.seen[i]) continue; const x = i % g.w, y = (i / g.w) | 0;
      if (!N8.some(([a, b]) => g.inside(x + a, y + b) && !S.seen[(y + b) * g.w + x + a])) continue;
      if (g.land[i] || g.ice[i]) (land[this.con[i]] ||= []).push([x, y]); if (!g.land[i]) water.push([x, y]);
    }
    return { land, water };
  }
  field(key, domain, targets, opts = { charted: true }) {
    if (!this.cache.has(key)) this.cache.set(key, targets.length ? this.g.field(this.side, domain, targets, opts) : null);
    return this.cache.get(key);
  }
  /** Move down a field while moves last; attack or capture on arrival if `strike`. */
  follow(u, d, strike = false) {
    const g = this.g; if (!d) return false;
    let moved = false;
    while (g.units.has(u.id) && u.moves > 0 && d[g.cell(u.x, u.y)] > 0) {
      const to = g.downhill(u, d, (p) => p.act === 'move' || p.act === 'board' || (strike && (p.act === 'capture' || p.act === 'attack')));
      if (!to) break;
      const r = g.step(u, to[0], to[1], true); if (!r.act) break;
      moved = true; if (r.act !== 'move') break;
    }
    return moved;
  }

  // ---- what to build ----------------------------------------------------------------------
  build() {
    const { g, side } = this, n = this.mine.length, have = {}, armies = {};
    for (const u of this.force) { have[u.type] = (have[u.type] || 0) + 1; if (u.type === 'army') { const c = this.conOf(u); armies[c] = (armies[c] || 0) + 1; } }
    for (const c of this.mine) if (!c.fresh && c.prod) { have[c.prod.type] = (have[c.prod.type] || 0) + 1; if (c.prod.type === 'army') armies[this.conOf(c)] = (armies[this.conOf(c)] || 0) + 1; }
    const war = this.enemyCities.length > 0 || this.foes.length > 0;
    for (const c of this.mine) {
      const con = this.conOf(c), raided = this.foes.some((f) => land(f.type) && this.conOf(f) === con);
      // an invasion on this continent overrides whatever was planned here
      const urgent = raided && !land(c.prod.type) && c.prod.done < c.prod.cost * 0.6;
      if (!c.fresh && !urgent) continue;
      c.fresh = false;
      const targets = this.targets.filter((t) => this.conOf(t) === con).length, home = this.mine.filter((m) => this.conOf(m) === con).length;
      const need = Math.ceil(targets * 2) + (this.frontier.land[con] ? 2 : 0) + (raided ? home * 2 + 2 : 0), got = armies[con] || 0;
      let pick;
      if (raided && got >= home && g.rng.next() < 0.25) pick = 'tank';
      else if (got < need) pick = targets > 1 && got >= 3 && (have.apc || 0) < home / 3 ? 'apc' : 'army';
      else if (!have.fighter && n >= 2) pick = 'fighter';
      else if (c.port && (have.transport || 0) < 1 + Math.floor(n / 4)) pick = 'transport';
      else {
        const w = { army: got < 8 + home ? 6 : 1.5, tank: (have.tank || 0) < 1 + n / 4 ? (war ? 2 : 1) : 0.1, apc: (have.apc || 0) < n / 4 ? 1 : 0.1, artillery: war && (have.artillery || 0) < 1 + n / 6 ? 1.2 : 0.05, fighter: (have.fighter || 0) < n / 3 ? 2 : 0.4 };
        if (c.port) { w.destroyer = (have.destroyer || 0) < 1 + n / 5 ? 2 : 0.4; w.submarine = war ? 1 : 0.2; w.battleship = war && n > 6 ? 1 : 0; }
        if (this.enemyCities.length && n > 5) w.bomber = 0.7;
        // a side that is losing badly turns to ruining what it cannot take
        if (g.day > 60 && n > 2 && this.enemyCities.length > n * 1.4 && !have.nuke) w.nuke = 0.8;
        if (this.targets.length && n > 4 && (have.airlift || 0) < 1 + n / 10) w.airlift = 0.9;
        let t = g.rng.next() * Object.values(w).reduce((a, b) => a + b, 0);
        pick = Object.keys(w).find((k) => (t -= w[k]) <= 0) || 'army';
      }
      g.setProduction(c, pick);
      have[pick] = (have[pick] || 0) + 1; if (pick === 'army') armies[con] = got + 1;
    }
  }

  // ---- ground forces -----------------------------------------------------------------------------
  army(u) {
    const { g, side } = this, con = this.conOf(u), city = g.city(u.x, u.y), near = this.foes.some((f) => g.units.has(f.id) && dist(f.x, f.y, u.x, u.y) <= 6 && f.type !== 'submarine');
    // hit what is next to us
    for (const [a, b] of N8) {
      const x = u.x + a, y = u.y + b; if (!g.inside(x, y)) continue;
      const p = g.probe(u, x, y); if (p.act === 'capture') { g.step(u, x, y); return; }
      if (p.act !== 'attack' || !g.firm(x, y)) continue;
      const alone = city && g.here(u.x, u.y).filter((v) => land(v.type) && v.on == null).length < 2;
      if (!alone) { g.step(u, x, y); return; }
    }
    for (let f; u.type === 'tank' && u.attacks > 0 && u.moves > 0 && (f = this.foes.find((q) => g.units.has(q.id) && g.aim(u, q.x, q.y).act === 'gun'));) { g.fire(u, f.x, f.y); if (!g.units.has(u.id)) return; }
    if (city && near && g.here(u.x, u.y).filter((v) => land(v.type) && v.on == null).length < 2) {   // hold the city, and send drones at whoever is outside
      const f = u.type === 'army' && this.foes.find((q) => g.units.has(q.id) && dist(q.x, q.y, u.x, u.y) <= 2 && g.aim(u, q.x, q.y).act === 'drone'); if (f) g.fire(u, f.x, f.y);
      return;
    }
    const raiders = this.foes.filter((f) => land(f.type) && g.units.has(f.id) && this.conOf(f) === con);
    if (raiders.length && this.follow(u, this.field('raid' + con, 'land', raiders.map((f) => [f.x, f.y])), true)) return;
    const goals = this.targets.filter((t) => this.conOf(t) === con && t.owner !== side);
    if (goals.length && this.follow(u, this.field('take' + con, 'land', goals.map((t) => [t.x, t.y])), true)) return;
    if (this.frontier.land[con] && (this.scouts[con] = (this.scouts[con] || 0) + 1) <= 4 && this.follow(u, this.field('look' + con, 'land', this.frontier.land[con]))) return;
    // otherwise gather where the ships load
    const ports = this.mine.filter((c) => c.port && this.conOf(c) === con);
    const waiting = ports.filter((c) => g.here(c.x, c.y).some((v) => v.type === 'transport' && v.ai?.go !== true));
    const muster = waiting.length ? waiting : ports;
    this.follow(u, this.field('muster' + con + (waiting.length ? 'w' : ''), 'land', muster.map((c) => [c.x, c.y])));
  }

  /** Shell whatever is in range, the most valuable first; otherwise move up with the rest. */
  artillery(u) {
    const { g } = this;
    while (g.units.has(u.id) && u.attacks > 0 && u.moves > 0) {
      const f = this.foes.filter((q) => g.units.has(q.id) && dist(q.x, q.y, u.x, u.y) <= UNITS.artillery.range && g.aim(u, q.x, q.y).act === 'shell').sort((a, b) => PREY[b.type] / g.defence(b) - PREY[a.type] / g.defence(a))[0]; if (!f) break;
      g.fire(u, f.x, f.y);
    }
    if (u.attacks === UNITS.artillery.shots) this.army(u);
  }
  /** Pick up infantry in a city, drive to the nearest city worth taking, and send them in. */
  apc(u) {
    const { g, side } = this, con = this.conOf(u), goals = this.targets.filter((t) => this.conOf(t) === con && t.owner !== side), take = goals.length ? this.field('take' + con, 'land', goals.map((t) => [t.x, t.y])) : null;
    const spare = (c) => g.here(c.x, c.y).filter((v) => v.type === 'army' && v.on == null && v.moves > 0);
    if (take && !g.cargo(u).length) {
      if (g.city(u.x, u.y)?.owner !== side || !spare(u).length) {
        const from = this.mine.filter((c) => this.conOf(c) === con && spare(c).length);
        if (from.length) this.follow(u, this.field('fares' + from.map((c) => c.id), 'land', from.map((c) => [c.x, c.y])));
      }
      if (g.city(u.x, u.y)?.owner === side) for (const v of spare(u)) g.embark(v, u);
    }
    const riders = g.cargo(u); if (!take || !riders.length) return this.army(u);
    let moved = false; while (u.moves > 0 && take[g.cell(u.x, u.y)] > 1) { const to = g.downhill(u, take, (p) => p.act === 'move'); if (!to || !g.step(u, ...to, true).act) break; moved = true; }
    if (take[g.cell(u.x, u.y)] === 1 || (!moved && u.moves > 0)) for (const v of riders) if (v.moves > 0) this.army(v);
  }

  // ---- transports -------------------------------------------------------------------------
  /** Coastal waters off a continent worth landing on, nearest cities first. */
  beaches() {
    if (this._beach !== undefined) return this._beach;
    const { g } = this, held = {}, goals = [];
    for (const c of this.mine) held[this.conOf(c)] = true;
    // neutral cities on ground we already hold are the local army's job
    const pick = this.targets.filter((t) => this.S.known[t.id] === 1 - this.side || !held[this.conOf(t)]);
    for (const t of pick) for (let y = t.y - 2; y <= t.y + 2; y++) for (let x = t.x - 2; x <= t.x + 2; x++) {
      if (!g.inside(x, y) || g.isLand(x, y) || !this.S.seen[g.cell(x, y)]) continue;
      if (N8.some(([a, b]) => g.inside(x + a, y + b) && g.firm(x + a, y + b) && this.con[g.cell(x + a, y + b)] === this.conOf(t) && !g.foes(this.side, x + a, y + b).some((v) => g.visible(this.side, v)))) goals.push([x, y]);
    }
    return (this._beach = goals);
  }
  transport(u) {
    const { g, side } = this, m = (u.ai ||= { go: false, wait: 0 });
    let load = g.cargo(u);
    if (!load.length) m.go = false;
    if (g.crippled(u) && !load.length) m.go = false;
    if (!m.go) {
      const idle = this.mine.filter((c) => c.port).map((c) => [c, g.here(c.x, c.y).filter((v) => land(v.type) && v.on == null).length]);
      const best = Math.max(0, ...idle.map(([, n]) => n)), here = g.city(u.x, u.y);
      const atPort = here?.owner === side;
      if (!atPort || (best >= 4 && !g.here(u.x, u.y).some((v) => land(v.type)) && !load.length)) {
        const goals = idle.filter(([, n]) => best < 2 || n >= Math.max(2, best / 2)).map(([c]) => [c.x, c.y]);
        this.follow(u, this.field('port' + goals.map(String).join('|'), 'sea', goals, {}));
      }
      if (g.city(u.x, u.y)?.owner === side) {
        // loaded APCs first, then infantry, and no more than one tank to clear the beach
        const rank = (v) => (v.type === 'apc' ? (g.cargo(v).length ? 0 : 3) : v.type === 'army' ? 1 : 2);
        for (const v of g.here(u.x, u.y).filter((q) => land(q.type) && q.on == null).sort((a, b) => rank(a) - rank(b))) { if (rank(v) > 1 && load.some((q) => q.type === v.type)) continue; if (g.embark(v, u)) load.push(v); }
        m.wait++; const full = load.some((v) => v.type === 'army' || v.type === 'apc') ? g.used(u) : 0;      // no use landing without infantry
        if (full >= 7 || (full >= 4 && m.wait > 5) || (full >= 2 && m.wait > 12)) { m.go = true; m.wait = 0; }
      }
      if (!m.go) return;
    }
    const b = this.beaches(), d = b.length ? this.field('beach', 'sea', b, {}) : null;
    if (d && d[g.cell(u.x, u.y)] >= 0) {
      this.follow(u, d); if (!g.units.has(u.id)) return;
      if (d[g.cell(u.x, u.y)] === 0) this.land(u);
      else if (u.moves > 0 && d[g.cell(u.x, u.y)] <= 2) this.land(u);   // the exact spot is taken
    } else {
      this.follow(u, this.field('waters', 'sea', this.frontier.water, {}));
      if (g.units.has(u.id) && !this.frontier.water.length) m.go = false;
    }
  }
  land(u) {
    const { g } = this;
    for (const v of g.cargo(u)) {
      let best = null, bs = Infinity;
      for (const [a, b] of N8) {
        const x = u.x + a, y = u.y + b; if (!g.inside(x, y) || !g.firm(x, y)) continue;
        const p = g.probe(v, x, y, true); if (!p.act || p.doom) continue;
        const near = Math.min(99, ...this.targets.filter((t) => t.owner !== this.side).map((t) => dist(t.x, t.y, x, y)));
        const s = p.act === 'capture' ? -1 : near + (p.act === 'attack' ? 0.5 : 0); if (s < bs) { bs = s; best = [x, y]; }
      }
      if (best) { v.order = null; g.step(v, ...best, true); }
    }
  }

  // ---- warships ---------------------------------------------------------------------------
  strikeAdjacent(u, want) {
    const { g } = this;
    for (let n = 0; n < 2 && g.units.has(u.id) && u.attacks > 0 && u.moves > 0; n++) {
      let best = null, bs = 0;
      for (const [a, b] of N8) {
        const x = u.x + a, y = u.y + b; if (!g.inside(x, y) || g.probe(u, x, y).act !== 'attack') continue;
        const v = g.defender(u, x, y); if (!v || !g.spotted(v)) continue; const s = want(v); if (s > bs) { bs = s; best = [x, y]; }
      }
      if (!best) return; g.step(u, ...best);
    }
  }
  worth(u, v) {
    const p = this.g.odds(u, v), edge = p * u.hp * (u.type === 'submarine' ? 3 : 1) / ((1 - p) * this.g.defence(v) + 0.01);
    return edge > 0.8 ? edge * PREY[v.type] : 0;
  }
  warship(u) {
    const { g, side } = this;
    if (g.crippled(u)) { this.follow(u, this.field('dock', 'sea', this.mine.filter((c) => c.port).map((c) => [c.x, c.y]), {})); return; }
    this.strikeAdjacent(u, (v) => this.worth(u, v)); if (!g.units.has(u.id) || !u.moves) return;
    if (g.city(u.x, u.y)?.owner === side && u.hp < UNITS[u.type].str) return;
    const prey = this.foes.filter((f) => g.units.has(f.id) && sea(f.type) && !g.isLand(f.x, f.y) && dist(f.x, f.y, u.x, u.y) < 16 && this.worth(u, f) > 0);
    if (prey.length && this.follow(u, this.field('hunt' + u.type, 'sea', prey.map((f) => [f.x, f.y]), {}), true)) { if (g.units.has(u.id)) this.strikeAdjacent(u, (v) => this.worth(u, v)); return; }
    if (u.type === 'destroyer' && this.frontier.water.length && this.follow(u, this.field('waters', 'sea', this.frontier.water, {}))) return;
    // blockade: stand off the enemy's ports
    const off = [];
    for (const c of this.enemyCities) if (c.port) for (const [a, b] of N8) if (g.inside(c.x + a * 2, c.y + b * 2) && !g.isLand(c.x + a * 2, c.y + b * 2)) off.push([c.x + a * 2, c.y + b * 2]);
    if (off.length) { this.follow(u, this.field('blockade', 'sea', off, {})); if (g.units.has(u.id)) this.strikeAdjacent(u, (v) => this.worth(u, v)); } else if (this.frontier.water.length) this.follow(u, this.field('waters', 'sea', this.frontier.water, {}));
  }

  // ---- aircraft ---------------------------------------------------------------------------
  fly(u, x, y, near = 0) {
    const { g } = this, d = g.field(this.side, 'air', [[x, y]], { through: true });
    while (g.units.has(u.id) && u.moves > 0 && dist(u.x, u.y, x, y) > near) {
      const to = g.downhill(u, d, (p) => p.act === 'move', { x, y }); if (!to || !g.step(u, ...to).act) break;
    }
    return g.units.has(u.id) && dist(u.x, u.y, x, y) <= near;
  }
  home(u) { let b = null, bd = 999; for (const c of this.mine) if (c.owner === this.side) { const d = dist(u.x, u.y, c.x, c.y); if (d < bd) { bd = d; b = c; } } return b; }
  fighter(u) {
    const { g } = this;
    let best = null, bs = 0;
    for (const f of this.foes) {
      if (!g.units.has(f.id)) continue; const d = dist(u.x, u.y, f.x, f.y), back = g.baseDist(u, f.x, f.y);
      if (d + back + 1 > Math.min(u.fuel, u.moves)) continue;
      const p = g.odds(u, f), s = p * PREY[f.type] - (sea(f.type) && !g.isLand(f.x, f.y) && f.hp > 3 ? 2 : 0) + g.rng.next() * 0.4; if (s > 1.2 && s > bs) { bs = s; best = f; }
    }
    if (best) {
      if (this.fly(u, best.x, best.y, 1) && g.units.has(best.id)) { const p = g.probe(u, best.x, best.y); if (p.act === 'attack' || p.act === 'strafe') g.step(u, best.x, best.y); }
    } else {
      let n = 0; while (g.units.has(u.id) && u.moves > 0 && n++ < 24) { if (!g.unseenInRange(u)) break; const to = g.exploreStep(u); if (!to || !g.step(u, ...to).act) break; }
    }
    if (!g.units.has(u.id)) return;
    let h = this.home(u); if (!h) return;
    // stand by at the city nearest the front that is in range
    if (dist(u.x, u.y, h.x, h.y) === 0 && this.enemyCities.length) {
      const front = (c) => Math.min(...this.enemyCities.map((e) => dist(e.x, e.y, c.x, c.y)));
      const c = this.mine.filter((q) => q.owner === this.side && dist(q.x, q.y, u.x, u.y) <= Math.min(u.fuel, u.moves)).sort((a, b) => front(a) - front(b))[0]; if (c && front(c) > 0) h = c;
    }
    if (dist(u.x, u.y, h.x, h.y)) this.fly(u, h.x, h.y);
  }
  /** Take infantry, loaded APCs and a tank to a city that cannot be reached by road, drop them on it, and come home. */
  airlift(u) {
    const { g, side } = this, ready = () => g.cargo(u).filter((v) => v.moves > 0), full = () => g.cargo(u).some((v) => v.type === 'apc' && g.cargo(v).length) || g.cargo(u).filter((v) => v.type === 'army').length > 1;
    if (full() && ready().length) {
      const weight = (c) => g.foes(side, c.x, c.y).filter((v) => g.spotted(v)).reduce((n, v) => n + g.defence(v), 0) * 6 + dist(c.x, c.y, u.x, u.y);
      const t = this.targets.filter((c) => c.owner !== side && dist(c.x, c.y, u.x, u.y) <= u.moves + 1 && dist(c.x, c.y, u.x, u.y) + g.baseDist(u, c.x, c.y) <= u.fuel).sort((a, b) => weight(a) - weight(b))[0];
      if (t && this.fly(u, t.x, t.y, 1)) {
        for (const v of ready().sort((a, b) => LAST.indexOf(a.type) - LAST.indexOf(b.type))) if (g.units.has(v.id) && g.aimDrop(v, t.x, t.y).act) g.drop(v, t.x, t.y);      // the tank clears the way
        // whatever is left goes down beside it rather than riding home
      }
      if (!g.units.has(u.id)) return;
    }
    if (!g.grounded(u)) { const h = this.home(u); if (h) this.fly(u, h.x, h.y); return; }
    if (!full()) {
      const idle = (c, t) => g.here(c.x, c.y).filter((v) => v.type === t && v.on == null && v.moves > 0), apcs = (c) => idle(c, 'apc').filter((v) => g.cargo(v).length || idle(c, 'army').length > 1);
      for (const v of apcs(u)) { if (!g.hasRoom(u, v)) break; for (const a of idle(u, 'army').slice(1)) g.embark(a, v); if (g.cargo(v).length) g.embark(v, u); }
      if (g.cargo(u).length) { const tank = idle(u, 'tank')[0]; if (tank) g.embark(tank, u); }
      for (const a of idle(u, 'army').slice(1)) g.embark(a, u);         // on foot in whatever room is left, one staying as garrison
      if (full()) return;
      const c = this.mine.filter((q) => (apcs(q).length || idle(q, 'army').length > 2) && dist(q.x, q.y, u.x, u.y) <= u.fuel).sort((a, b) => dist(a.x, a.y, u.x, u.y) - dist(b.x, b.y, u.x, u.y))[0]; if (c) this.fly(u, c.x, c.y);
      return;
    }
    if (!this.targets.length) return;
    const front = (c) => Math.min(...this.targets.map((e) => dist(e.x, e.y, c.x, c.y))), c = this.mine.filter((q) => q.owner === side && dist(q.x, q.y, u.x, u.y) <= u.fuel).sort((a, b) => front(a) - front(b))[0];
    if (c && front(c) < front(u)) this.fly(u, c.x, c.y);
  }
  nuke(u) { this.bomber(u); }
  bomber(u) {
    const { g } = this, r = u.type === 'nuke' ? 2 : u.blast || 0;
    const t = this.enemyCities.filter((c) => c.owner !== this.side && dist(c.x, c.y, u.x, u.y) <= u.fuel - 1 && !this.mine.some((m) => dist(m.x, m.y, c.x, c.y) <= r))
      .sort((a, b) => dist(a.x, a.y, u.x, u.y) - dist(b.x, b.y, u.x, u.y))[0];
    if (t) { if (this.fly(u, t.x, t.y, 1) && u.moves > 0 && g.probe(u, t.x, t.y).act === 'bomb') g.step(u, t.x, t.y); return; }
    const front = (c) => Math.min(99, ...this.enemyCities.map((e) => dist(e.x, e.y, c.x, c.y)));
    const c = this.mine.filter((q) => dist(q.x, q.y, u.x, u.y) <= u.fuel).sort((a, b) => front(a) - front(b))[0] || this.home(u);
    if (c) this.fly(u, c.x, c.y);
  }

  play() {
    const order = ['fighter', 'bomber', 'nuke', 'airlift', ...WARSHIPS, 'transport', 'artillery', 'apc', 'tank', 'army'];
    this.build();
    for (const type of order) for (const u of this.force) {
      if (u.type !== type || !this.g.units.has(u.id) || u.moves <= 0 || this.g.over) continue;
      if (land(type)) { if (u.on == null) type === 'army' || type === 'tank' ? this.army(u) : this[type](u); } else if (WARSHIPS.includes(type)) this.warship(u); else this[type](u);
    }
  }
}

export function playTurn(g) { g.startTurn(); new Commander(g, g.side).play(); }
/** Would a sensible enemy give up? Only once, and only when it is hopeless. */
export function wantsToYield(g, side) {
  const a = g.mine(side).length, b = g.mine(1 - side).length;
  return g.day > 40 && b >= 6 && b >= a * 5 && g.force(1 - side).length > g.force(side).length * 3;
}
