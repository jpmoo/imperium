// The rules of planetary conquest. No graphics and no browser in here: the same code runs in
// the page, in the tests and in computer-against-computer simulations.
import { RNG } from './rng.js';
import { UNITS, RULES, WORLDS, CLIMATE, SPELL, enemyRate } from './defs.js';
import { generateMap } from './mapgen.js';
import { terrainOf } from './terrain.js';

export const N8 = [[0,-1],[1,0],[0,1],[-1,0],[1,-1],[1,1],[-1,1],[-1,-1]];
export const dist = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

export class Game {
  // ---- making, saving, loading ------------------------------------------------------------
  static create({ seed, size = 'planet', world = 'temperate', level = 8, planet = 'Unnamed' }) {
    const m = generateMap({ seed, size, world }), g = new Game();
    Object.assign(g, {
      v: 1, seed, size, world, level, planet, climate: true, w: m.w, h: m.h, land: m.land,
      rng: new RNG(seed ^ 0x5bd1e995), day: 1, side: 0, tick: 0, nextId: 1, over: null, units: new Map(),
      cities: m.cities.map((c) => ({ ...c, owner: -1, prod: null, rally: { air: null, army: null } })),
      sides: [0, 1].map((s) => ({ rate: s ? enemyRate(level) : 1, seen: new Uint8Array(m.w * m.h), known: {}, built: 0, lost: 0, killed: 0 })),
    });
    g.index(); if (CLIMATE[world].ice) g.freeze();
    m.starts.forEach((id, s) => { const c = g.cities[id]; c.owner = s; g.setProduction(c, 'army'); g.look(s, c.x, c.y); });
    g.history = [[1, 1, 1]]; g.events.length = 0;
    return g;
  }
  toJSON() {
    const { v, seed, size, world, level, planet, climate, w, h, day, side, tick, nextId, over, history, cities } = this;
    return { v, seed, size, world, level, planet, climate, w, h, day, side, tick, nextId, over, history, cities, rng: this.rng.s,
      land: this.land.join(''), dead: this.dead.join(''), ice: this.ice.join(''), units: [...this.units.values()], sides: this.sides.map((s) => ({ ...s, seen: s.seen.join('') })) };
  }
  static load(o) {
    const g = new Game(), bits = (s) => Uint8Array.from(s, Number);
    Object.assign(g, o, { rng: new RNG(o.rng), land: bits(o.land), dead: bits(o.dead || ''), ice: bits(o.ice || ''), units: new Map(o.units.map((u) => [u.id, u])), sides: o.sides.map((s) => ({ ...s, seen: bits(s.seen) })) });
    if (typeof g.level !== 'number') g.level = Math.round(g.sides[1].rate > 1 ? 8 + (g.sides[1].rate - 1) * 10 : 1 + (g.sides[1].rate - 0.4) * 7 / 0.6);      // saves from the day the terrain overwrote it
    g.index(); return g;
  }
  index() {
    if (this.dead?.length !== this.w * this.h) this.dead = new Uint8Array(this.w * this.h);        // wasteland: deadly to ground forces for good
    if (this.ice?.length !== this.w * this.h) this.ice = new Uint8Array(this.w * this.h);           // sea frozen hard enough to walk on
    Object.assign(this, terrainOf(this)); this.views = new Map(); this.dead.forEach((d, i) => { if (d) this.wood[i] = 0; });
    this.events = []; this.at = Array.from({ length: this.w * this.h }, () => []); this.cityIx = new Int16Array(this.w * this.h).fill(-1);
    this.cities.forEach((c) => { if (!c.ruin) this.cityIx[c.y * this.w + c.x] = c.id; });
    for (const u of this.units.values()) this.at[u.y * this.w + u.x].push(u);
  }

  // ---- asking about the board -------------------------------------------------------------
  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  cell(x, y) { return y * this.w + x; }
  isLand(x, y) { return this.land[y * this.w + x] === 1; }
  /** Ground that troops can stand on: land, or pack ice. */
  firm(x, y) { const k = y * this.w + x; return this.land[k] === 1 || this.ice[k] === 1; }

  // ---- climate ------------------------------------------------------------------------------
  /** Pack ice lies in bays and straits, wherever land closes in on the sea, but never against a port. */
  freeze() {
    const { w, h } = this, near = (x, y, r, f) => { let n = 0; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (this.inside(x + a, y + b) && f(x + a, y + b)) n++; return n; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!this.isLand(x, y) && near(x, y, 2, (a, b) => this.isLand(a, b)) >= RULES.iceShelter && !near(x, y, 1, (a, b) => this.city(a, b)?.port)) this.ice[this.cell(x, y)] = 1;
  }
  /** This climate's spell of weather: { name, effect, on, left } while it blows, or on: false and the days until it does. Null where there is none. */
  spell(day = this.day) {
    const C = this.climate && CLIMATE[this.world]; if (!C || !C.spell) return null;
    for (let n = Math.floor(day / SPELL.every); ; n++) {
      const r = new RNG((this.seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0); r.next(); const start = n * SPELL.every + SPELL.from + Math.floor(r.next() * SPELL.spread), end = start + SPELL.days + (r.next() < 0.5 ? 1 : 0);
      if (day < end) return { name: C.spell, effect: C.effect, on: day >= start, left: end - day, until: Math.max(0, start - day) };
    }
  }
  /** The rules of the weather in force today, or an empty object. */
  weather() { return this.spell()?.on ? CLIMATE[this.world] : {}; }
  /** A full tank. Desert heat thins the air. */
  fuelOf(type) { return Math.round(UNITS[type].fuel * ((this.climate && CLIMATE[this.world].heat) || 1)); }

  city(x, y) { const i = this.cityIx[y * this.w + x]; return i < 0 ? null : this.cities[i]; }
  here(x, y) { return this.at[y * this.w + x]; }
  cargo(u) { return this.here(u.x, u.y).filter((v) => v.on === u.id); }
  /** Everything aboard, and everything aboard that: a transport's APCs bring their own infantry. */
  hold(u) { return UNITS[u.type].cap ? this.cargo(u).flatMap((v) => [v, ...this.hold(v)]) : []; }
  /** Places taken aboard. An APC takes two on a transport, with or without its own passengers. */
  used(u) { return UNITS[u.type].cap ? this.cargo(u).reduce((n, v) => n + (UNITS[v.type].size || 1), 0) : 0; }
  hasRoom(v, u) { const D = UNITS[v.type]; return v !== u && v.side === u.side && v.on == null && u.fix == null && !!D.carries?.includes(u.type) && (D.domain === 'land' || u.type === 'fighter' || this.grounded(v)) && this.used(v) + (UNITS[u.type].size || 1) <= D.cap; }
  spotted(u) { return u.spot >= this.tick; }
  visible(side, u) { return u.side === side || (u.on == null && this.spotted(u)); }
  foes(side, x, y) { return this.here(x, y).filter((u) => u.side !== side && u.on == null); }
  damaged(u) { return u.hp < UNITS[u.type].str; }
  /** Out in a city of its own side, where it can be repaired. */
  docked(u) { return u.on == null && this.city(u.x, u.y)?.owner === u.side; }
  crippled(u) { const s = UNITS[u.type].str; return s > 1 && u.hp <= s / 2; }
  maxMoves(u) { const D = UNITS[u.type], W = this.weather(), m = W.slow?.[u.type] ?? (W.gale && D.domain === 'sea' ? Math.ceil(D.move / 2) : D.move); return this.crippled(u) ? Math.ceil(m / 2) : m; }
  attacksOf(u) { return UNITS[u.type].shots || (UNITS[u.type].move > 1 && !this.crippled(u) ? 2 : 1); }
  mine(side) { return this.cities.filter((c) => c.owner === side); }
  force(side) { return [...this.units.values()].filter((u) => u.side === side); }
  /** Ships and airlifters take troops aboard only in one of their own cities. */
  grounded(v) { return this.city(v.x, v.y)?.owner === v.side; }
  /** The airlifter a piece is flying in, however deep inside, or null. */
  aloft(u) { let v = u; while (v.on != null) v = this.units.get(v.on); return v !== u && UNITS[v.type].domain === 'air' && !this.grounded(v) ? v : null; }
  carrierWithRoom(u, x, y) {
    return this.here(x, y).find((v) => this.hasRoom(v, u));
  }
  /** What a side's own pieces and cities can see right now (1) as against remember (0). */
  sight(side) {
    const out = new Uint8Array(this.w * this.h);
    const open = (x, y, u) => { for (const k of this.view(x, y, u)) out[k] = 1; };
    for (const u of this.units.values()) if (u.side === side) { if (u.on == null) open(u.x, u.y, u); if (u.drone) open(u.drone.x, u.drone.y, 'air'); }
    for (const c of this.cities) if (c.owner === side) open(c.x, c.y);
    return out;
  }

  emit(e) { this.events.push(e); return e; }
  /** The renderer and the dispatches take what has happened since they last asked. */
  drain() { const e = this.events; this.events = []; return e; }

  /** The sectors in view from a place. High ground hides what is beyond it, and so does a forest, unless
   *  you look down on it. Aircraft (and drones) see over everything. */
  view(x, y, u = null) {
    const air = u === 'air' || (u && UNITS[u.type].domain === 'air'), i = this.cell(x, y), far = RULES.sight - (this.weather().blind || 0), key = (i * 2 + (air ? 1 : 0)) * 4 + far; let L = this.views.get(key); if (L) return L;
    const { high: H, wood: F } = this, me = H[i], r = far + (me && !air ? 1 : 0); L = [];
    for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
      if (!this.inside(x + a, y + b)) continue; const d = Math.max(Math.abs(a), Math.abs(b)); let clear = true;
      if (!air) for (let s = 1; s < d && clear; s++) { const k = this.cell(x + Math.round(a * s / d), y + Math.round(b * s / d)); if (H[k] > me || (F[k] && H[k] >= me)) clear = false; }
      if (clear) L.push(this.cell(x + a, y + b));
    }
    this.views.set(key, L); return L;
  }
  /** The enemy pieces and cities that have a sector in view. */
  watchers(side, x, y) {
    const k = this.cell(x, y), r = RULES.sight + 1, out = []; let city = false;
    for (let b = y - r; b <= y + r; b++) for (let a = x - r; a <= x + r; a++) {
      if (!this.inside(a, b)) continue; const c = this.city(a, b); if (c && c.owner === side && this.view(a, b).includes(k)) city = true;
      for (const v of this.here(a, b)) if (v.side === side && v.on == null && this.view(a, b, v).includes(k)) out.push(v);
    }
    return { eyes: out, city };
  }

  // ---- seeing -----------------------------------------------------------------------------
  /** Side s looks out from a sector; `by` is the piece looking, if any. Returns what is new. */
  look(s, x, y, by = null) {
    const S = this.sides[s], fresh = { foes: [], cities: [] };
    for (const k of this.view(x, y, by)) {
      const a = k % this.w, b = (k / this.w) | 0; S.seen[k] = 1;
      const c = this.city(a, b);
      if (c && S.known[c.id] !== c.owner) { if (S.known[c.id] === undefined && c.owner !== s) fresh.cities.push(c); S.known[c.id] = c.owner; }
      for (const u of this.foes(s, a, b)) {
        if (u.type === 'submarine' && (by?.type !== 'destroyer' || dist(a, b, x, y) > 1)) continue;
        if (this.wood[k]) continue;          // nobody shows under the trees
        if (this.spot(u)) fresh.foes.push(u);
      }
    }
    return fresh;
  }
  spot(u) {
    const was = this.spotted(u);
    u.spot = this.tick + 1 + 2 * UNITS[u.type].linger;
    if (!was) this.emit({ t: 'spotted', id: u.id, type: u.type, by: 1 - u.side, x: u.x, y: u.y });
    return !was;
  }
  /** After a piece has come to rest in a sector: it looks out, and is looked at. */
  sightings(u) {
    const fresh = this.look(u.side, u.x, u.y, u), { eyes, city } = this.watchers(1 - u.side, u.x, u.y);
    const seen = u.type === 'submarine' ? eyes.some((v) => v.type === 'destroyer' && dist(v.x, v.y, u.x, u.y) <= 1) : !this.wood[this.cell(u.x, u.y)] && (eyes.length > 0 || city);
    if (seen && this.spot(u)) for (const v of eyes) for (const q of [v, ...this.here(v.x, v.y)]) this.rouse(q, 'Enemy sighted');
    return fresh;
  }
  /** Something happened next to this piece: it drops its standing order and asks for a new one. */
  rouse(u, why) { if (u.order) { u.order = null; u.alert = why; } }

  // ---- production -------------------------------------------------------------------------
  costNow(type) { return UNITS[type].cost + (type === 'bomber' ? RULES.bomberStepCost * this.blastNow() : 0); }
  blastNow() { return Math.floor((this.day - 1) / RULES.bomberStepDays); }
  canBuild(c, type) { return UNITS[type].domain !== 'sea' || c.port; }
  /** Changing production scraps the piece under way, unless the change is undone the same day. */
  setProduction(c, type) {
    if (!this.canBuild(c, type)) return false;
    if (c.prod?.type === type) return true;
    const old = c.prod, scrap = old?.scrap?.day === this.day ? old.scrap : old ? { ...old, scrap: undefined, day: this.day } : null;
    c.prod = scrap && scrap.type === type ? { ...scrap } : { type, done: 0, cost: this.costNow(type), blast: this.blastNow(), scrap };
    return true;
  }
  daysLeft(c) { return Math.max(1, Math.ceil((c.prod.cost - c.prod.done) / this.sides[c.owner].rate)); }
  add(type, side, x, y, extra = {}) {
    const D = UNITS[type];
    const u = { id: this.nextId++, type, side, x, y, hp: D.str, moves: D.move, attacks: D.shots || (D.move > 1 ? 2 : 1), order: null, on: null, spot: -1, ...extra };
    if (D.fuel) u.fuel = this.fuelOf(type); u.moves = this.maxMoves(u);
    this.units.set(u.id, u); this.here(x, y).push(u); this.sides[side].built++;
    return u;
  }

  // ---- the day ----------------------------------------------------------------------------
  startTurn() {
    const s = this.side; this.falling = null;
    const now = this.spell(), was = now && this.spell(this.day - 1); if (now && s === 0 && now.on !== was.on) this.emit({ t: 'weather', name: now.name, effect: now.effect, on: now.on, left: now.left });
    else if (now && s === 0 && now.until === 1) this.emit({ t: 'weather', name: now.name, effect: now.effect, soon: true });
    for (const u of this.units.values()) {
      if (u.side !== s) continue;
      const idle = u.fix > 0 && this.docked(u); if (idle) u.fix--; else if (u.fix != null) { if (this.docked(u)) { u.hp = UNITS[u.type].str; this.emit({ t: 'repaired', id: u.id, type: u.type, side: s, x: u.x, y: u.y }); } delete u.fix; }
      u.moves = this.maxMoves(u); u.attacks = this.attacksOf(u); u.done = false; delete u.flak;
      if (idle) { u.moves = 0; u.attacks = 0; }
      if (u.drone) { if (u.drone.left-- > 0) { u.moves = 0; u.attacks = 0; } else delete u.drone; }
    }
    // pieces that stay put keep watching
    for (const u of this.force(s)) if (u.on == null) { this.sightings(u); if (u.drone) this.overfly(s, u.drone.x, u.drone.y); }
    for (const c of this.cities) {
      if (c.owner !== s) continue;
      this.look(s, c.x, c.y);
      const p = c.prod; p.done += this.sides[s].rate; delete p.scrap;
      if (p.done + 1e-9 < p.cost) continue;
      const u = this.add(p.type, s, c.x, c.y, p.type === 'bomber' ? { blast: p.blast } : {});
      c.prod = { type: p.type, done: Math.max(0, p.done - p.cost), cost: this.costNow(p.type), blast: this.blastNow() }; c.fresh = true;
      this.applyRally(u, c);
      this.emit({ t: 'built', id: u.id, type: u.type, side: s, city: c.id, x: c.x, y: c.y });
      this.sightings(u);
    }
  }
  applyRally(u, c) {
    const to = UNITS[u.type].domain === 'air' ? c.rally.air : UNITS[u.type].domain === 'land' ? c.rally.army : null;
    if (to) u.order = { k: 'goto', x: to.x, y: to.y };
  }
  endTurn() {
    const s = this.side;
    for (const u of [...this.units.values()]) {
      if (u.side === s && u.fuel != null && u.fuel <= 0 && u.on == null && !this.base(u, u.x, u.y)) {
        this.emit({ t: 'crash', id: u.id, type: u.type, side: s, x: u.x, y: u.y }); this.kill(u);
      }
      if (u.side === s) { u.alert = null; u.done = false; if (u.fix == null && this.damaged(u) && this.docked(u)) u.fix = RULES.repairDays; }
    }
    this.checkOver();
    this.side = 1 - s; this.tick++;
    if (this.side === 0) { this.day++; this.chronicle(); }
  }
  /** Cities held by each side, day by day, for the account at the end. */
  chronicle() { const H = (this.history ||= []), now = [this.day, this.mine(0).length, this.mine(1).length]; if (H.at(-1)?.[0] === this.day) H.pop(); H.push(now); }
  checkOver() {
    if (this.over) return;
    for (const s of [1 - this.side, this.side]) if (!this.cities.some((c) => c.owner === s)) { this.over = { winner: 1 - s, how: 'conquest', day: this.day }; this.emit({ t: 'over', ...this.over }); return; }
  }
  surrender(s) { this.over = { winner: 1 - s, how: 'surrender', day: this.day }; this.emit({ t: 'over', ...this.over }); }
  /** The war is over: nothing is hidden any more. */
  reveal() { const s = this.sides[0]; s.seen.fill(1); for (const c of this.cities) if (!c.ruin) s.known[c.id] = c.owner; for (const u of this.units.values()) u.spot = Infinity; }
  /** How the war went, for the last screen. */
  outcome() {
    this.chronicle();
    return { planet: this.planet, world: this.world, size: this.size, seed: this.seed, level: this.level, ...this.over,
      cities: this.mine(0).length, cityCount: this.cities.length, survivors: this.force(0).reduce((o, u) => ({ ...o, [u.type]: (o[u.type] || 0) + 1 }), {}),
      built: this.sides[0].built, lost: this.sides[0].lost, killed: this.sides[0].killed,
      enemy: { cities: this.mine(1).length, built: this.sides[1].built, lost: this.sides[1].lost }, ruins: this.cities.filter((c) => c.ruin).length, history: this.history };
  }

  // ---- moving -----------------------------------------------------------------------------
  /** Somewhere this aircraft can refuel. */
  base(u, x, y) {
    return this.city(x, y)?.owner === u.side || (u.type === 'fighter' && this.here(x, y).some((v) => v.type === 'carrier' && v.side === u.side));
  }
  /** What stepping into an adjacent sector would do, as far as the mover can tell.
   *  Infantry stepping onto an APC in the open climbs in, unless it is only passing through. */
  probe(u, x, y, passing = false) {
    const no = (why) => ({ act: null, why });
    if (!this.inside(x, y)) return no('That is the edge of the theater.');
    if (UNITS[u.type].reach && dist(u.x, u.y, x, y) === UNITS[u.type].reach) return this.aim(u, x, y);
    if (dist(u.x, u.y, x, y) !== 1) return no('Not an adjacent sector.');
    if (this.aloft(u)) return this.aimDrop(u, x, y);
    if (u.moves <= 0) return no('No moves left today.');
    const D = UNITS[u.type], c = this.city(x, y), land = D.domain === 'land' ? this.firm(x, y) : this.isLand(x, y), foes = this.foes(u.side, x, y).filter((v) => this.spotted(v));
    if (D.domain === 'land' && land && this.dead[this.cell(x, y)]) return { act: 'move', doom: true };      // allowed, and fatal
    const hostile = c && c.owner !== u.side;
    if (hostile || foes.length) {
      if (u.type === 'airlift') return no('Airlifters have no weapons. Drop what is aboard instead.');
      if (D.fuel && u.fuel <= 0) return no('Out of fuel.');
      if (u.attacks <= 0) return no('No attacks left today.');
      const ship = foes.some((v) => UNITS[v.type].domain === 'sea'), air = foes.some((v) => UNITS[v.type].domain === 'air');
      if (u.type === 'artillery') return this.aim(u, x, y);
      if (u.type === 'fighter' && hostile && c.owner >= 0) return { act: 'strafe' };
      if (D.domain === 'land') {
        if (!land && !this.firm(u.x, u.y)) return no('Troops aboard ship can only attack the land.');
        if (!this.isLand(x, y) && foes.every((v) => v.type === 'submarine' || UNITS[v.type].domain === 'air')) return no('Ground forces cannot reach that.');
        if (hostile && !foes.length && u.type !== 'army') return no('Only infantry can take a city.');
        return { act: hostile && !foes.length ? 'capture' : 'attack' };
      }
      if (u.type === 'submarine') return ship ? { act: 'attack' } : no('Submarines can only attack ships.');
      if (u.type === 'nuke') return { act: 'bomb' };
      if (u.type === 'bomber') return { act: !hostile && air && !ship && !foes.some((v) => UNITS[v.type].domain === 'land') ? 'attack' : 'bomb' };
      return foes.length ? { act: 'attack' } : no('Only infantry can take a city.');
    }
    if (D.domain === 'air') return u.fuel > 0 ? { act: 'move' } : no('Out of fuel.');
    if (D.domain === 'land') {
      if (land) return { act: !passing && !c && this.carrierWithRoom(u, x, y) ? 'board' : 'move' };
      return no(this.here(x, y).some((v) => v.type === 'transport' && v.side === u.side) ? 'Transports load only in port.' : 'Ground forces need a transport to cross water. It loads in port.');
    }
    if (land) return c && c.port ? { act: 'move' } : no('Ships cannot go ashore.');
    if (this.here(x, y).some((v) => v.side === u.side && UNITS[v.type].domain === 'sea')) return no('Another ship is in that sector.');
    return { act: 'move' };
  }
  // ---- dropping from the air ----------------------------------------------------------------
  /** Can a piece be dropped from its airlifter onto this sector, the one below or one beside it? */
  aimDrop(v, x, y) {
    const no = (why) => ({ act: null, why }), plane = this.units.get(v.on), c = this.inside(x, y) && this.city(x, y);
    if (!this.inside(x, y)) return no('That is the edge of the theater.');
    if (!plane || UNITS[plane.type].domain !== 'air') return no('It drops with its APC.');
    if (this.grounded(plane)) return no('The airlifter is on the ground. Unload instead.');
    if (dist(plane.x, plane.y, x, y) > 1) return no('Fly closer: drops reach the sector below and those beside it.');
    if (!this.firm(x, y)) return no('Nothing can be dropped on open water.');
    if (this.dead[this.cell(x, y)]) return no('That is wasteland. Nothing dropped there would survive.');
    if (v.moves <= 0) return no('It has used its day. It can be dropped tomorrow.');
    const foes = this.foes(v.side, x, y).filter((f) => this.spotted(f));
    if (!c && foes.length && !foes.some((f) => UNITS[f.type].domain === 'land')) return no('Nothing can be dropped on aircraft.');
    if (c && c.owner < 0 && v.type !== 'army' && !this.cargo(v).length) return no('Only infantry can take a city. Drop infantry or a loaded APC.');
    return { act: 'drop', hot: foes.length > 0 || (!!c && c.owner !== v.side) };
  }
  /** Drop it. On an enemy it fights until it is destroyed, driven off, or alone there; its infantry then storms the city. */
  drop(v, x, y) {
    const p = this.aimDrop(v, x, y); if (!p.act) return p;
    if (this.flak(this.units.get(v.on))) return { act: 'drop', result: 'lost' };
    const c = this.city(x, y), from = { x: v.x, y: v.y }; let result = 'landed', fought = false;
    v.on = null; v.order = null; v.moves = 0; v.attacks = 0;
    this.emit({ t: 'drop', id: v.id, type: v.type, side: v.side, fx: v.x, fy: v.y, x, y, hot: p.hot });
    const foes = () => this.foes(v.side, x, y); this.falling = v.id;
    if (foes().length) {
      fought = true; if (!c && !foes().some((f) => UNITS[f.type].domain === 'land')) { foes().forEach((f) => this.spot(f)); return { act: 'drop', result: this.beside(v, x, y, from) ? 'beside' : 'lost' }; }
      while (foes().length) { result = this.fight(v, x, y); if (result === 'lost') return { act: 'drop', result }; if (result === 'draw') return { act: 'drop', result: this.beside(v, x, y, from) ? 'draw' : 'lost' }; }
    }
    if (c && c.owner !== v.side) {
      if (v.type === 'army') return { act: 'drop', result: this.capture(v, c) === 'won' ? 'taken' : 'held' };       // spent either way
      const squad = this.cargo(v).filter((a) => a.moves > 0);
      for (const a of squad) if (c.owner !== v.side) { a.on = null; result = this.capture(a, c) === 'won' ? 'taken' : 'held'; }
      if (c.owner !== v.side) {
        if (!squad.length && !fought) this.hit(v, x, y, 'drop', 0);        // tanks loose in the streets: a day's work lost
        return { act: 'drop', result: this.beside(v, x, y, from) ? result : 'lost' };
      }
    }
    this.shift(v, x, y); return { act: 'drop', result, fresh: this.sightings(v) };
  }
  /** Pull back from a drop that could not hold its ground, toward where it came from. Nowhere to go: lost. */
  beside(v, x, y, from) {
    const open = N8.map(([a, b]) => [x + a, y + b]).filter(([a, b]) => this.inside(a, b) && this.firm(a, b) && !this.dead[this.cell(a, b)] && !this.foes(v.side, a, b).length && (!this.city(a, b) || this.city(a, b).owner === v.side))
      .sort((p, q) => dist(...p, from.x, from.y) - dist(...q, from.x, from.y))[0];
    if (!open) { this.kill(v); return false; }
    this.shift(v, ...open); this.sightings(v); return true;
  }

  // ---- stacks -------------------------------------------------------------------------------
  /** What a stack stepping into an adjacent sector would do. Together they only move; against an
   *  enemy one piece goes in, the first in the list that can. */
  probeStack(list, x, y) {
    if (list.length === 1) return { ...this.probe(list[0], x, y), by: list[0] };
    const ps = list.map((v) => this.probe(v, x, y, true)), i = ps.findIndex((p) => ['attack', 'capture', 'strafe', 'shell', 'gun'].includes(p.act)); if (i >= 0) return { ...ps[i], by: list[i], alone: true };
    const bad = ps.find((p) => p.act !== 'move' && p.act !== 'board'); if (bad) return { act: null, why: bad.why || 'The whole stack cannot go there. Split it first.' };
    if (list.filter((v) => UNITS[v.type].domain === 'sea').length > 1 && !this.city(x, y)) return { act: null, why: 'Ships cannot share a sector at sea. Split the stack first.' };
    if (ps.some((p) => p.act === 'board') && list.reduce((n, v) => n + (UNITS[v.type].size || 1), 0) > Math.max(0, ...this.here(x, y).map((v) => (v.on == null && UNITS[v.type].cap && v.side === list[0].side ? UNITS[v.type].cap - this.used(v) : 0)))) return { act: null, why: 'There is not room aboard for the whole stack. Split it first.' };
    return { act: ps.some((p) => p.act === 'board') ? 'board' : 'move', doom: ps.some((p) => p.doom) };
  }
  stepStack(list, x, y) {
    const p = this.probeStack(list, x, y); if (!p.act) return p;
    if (list.length === 1) return this.step(list[0], x, y);
    if (p.alone) return { ...this.step(p.by, x, y), by: p.by };
    const fresh = { foes: [], cities: [] }; let last = p;
    for (const v of list) { last = this.step(v, x, y, true); if (last.fresh) { fresh.foes.push(...last.fresh.foes); fresh.cities.push(...last.fresh.cities); } if (last.act !== 'move' && last.act !== 'board') break; }
    return { ...last, fresh };
  }
  /** Send a stack somewhere at the pace of its slowest piece, over as many days as it takes. */
  march(list, x, y) {
    const D = new Set(list.map((v) => UNITS[v.type].domain));
    if (D.has('sea') && D.has('land')) return 'Ships and ground forces cannot travel as one stack.';
    if (D.has('air') && D.size > 1 && dist(list[0].x, list[0].y, x, y) > Math.min(...list.map((v) => v.moves))) return 'Aircraft can only keep a slower stack company for a day. Split them off.';
    if (list.filter((v) => UNITS[v.type].domain === 'sea').length > 1) return 'Ships cannot share a sector at sea. Split the stack first.';
    const w = this.nextId++; for (const v of list) { v.order = { k: 'goto', x, y, with: w }; v.alert = null; v.last = null; }
    this.run(list[0]); return null;
  }
  marchStep(u) {
    const o = u.order, L = this.here(u.x, u.y).filter((v) => v.on == null && v.order?.with === o.with), end = (why) => { for (const v of L) if (this.units.has(v.id) && v.order?.with === o.with) { v.order = null; if (why) v.alert = why; } return false; };
    if (u.x === o.x && u.y === o.y) return end();
    if (L.some((v) => v.moves <= 0)) return false;           // the slowest has done its day; the rest wait for it
    const lead = L.find((v) => UNITS[v.type].domain !== 'air') || u, t = [o.x, o.y];
    const to = dist(u.x, u.y, ...t) === 1 ? t : this.downhill(lead, this.field(u.side, UNITS[lead.type].domain, [t]), undefined, o); if (!to) return end('The way is blocked');
    const p = this.probeStack(L, ...to); if (p.doom) return end('Wasteland ahead. Nothing on the ground survives it'); if (p.act !== 'move' && p.act !== 'board') return end(p.act ? 'Enemy ahead' : p.why);
    const r = this.stepStack(L, ...to); if (r.act !== 'move') return end(r.act === 'board' ? null : r.why || 'Enemy ahead');
    if (r.fresh.foes.length) return end('Enemy sighted');
    if (r.fresh.cities.length && UNITS[lead.type].domain === 'land') return end('City sighted');
    return u.x === o.x && u.y === o.y ? end() : true;
  }

  /** What a piece could do to a sector from where it stands: shells for artillery, drones for infantry. */
  aim(u, x, y) {
    const no = (why) => ({ act: null, why }), D = UNITS[u.type], gun = !!D.range, reach = gun ? D.range : RULES.droneRange, d = dist(u.x, u.y, x, y);
    if (!this.inside(x, y)) return no('That is the edge of the theater.');
    if (D.reach) {
      if (u.on != null || u.moves <= 0 || u.attacks <= 0) return no('No attacks left today.');
      if (d !== D.reach || !this.targets(u, x, y).some((v) => this.spotted(v))) return no('There is no enemy in sight there.');
      return this.view(u.x, u.y, u).includes(this.cell(x, y)) ? { act: 'gun' } : no('High ground or forest is in the way.');
    }
    if (!gun && u.type !== 'army') return no('Only infantry carries drones.');
    if (u.on != null) return no(gun ? 'Artillery cannot fire from aboard.' : 'Infantry must be on foot to fly drones.');
    if (u.moves <= 0 || u.attacks <= 0) return no('It has used its day.');
    if (!d || d > reach) return no(`Out of range: ${reach} sectors at most.`);
    const c = this.city(x, y), foe = c && c.owner === 1 - u.side && this.sides[u.side].known[c.id] === c.owner;
    if (this.targets(u, x, y).some((v) => this.spotted(v))) return { act: gun ? 'shell' : 'drone' };
    if (!gun) return { act: 'scout' };
    return foe && this.sees(u.side, x, y) ? { act: 'shell' } : no('There is no enemy in sight there.');
  }
  /** Drones look around, and straight down through the trees below them. */
  overfly(s, x, y) { const f = this.look(s, x, y, 'air'); for (const u of this.foes(s, x, y)) if (u.type !== 'submarine' && this.spot(u)) f.foes.push(u); return f; }
  /** Has this side a piece, a city or a drone looking at a sector right now? */
  sees(side, x, y) {
    const w = this.watchers(side, x, y), k = this.cell(x, y);
    return w.city || w.eyes.length > 0 || this.force(side).some((v) => v.drone && this.view(v.drone.x, v.drone.y, 'air').includes(k));
  }
  /** What shells and bombs from afar can hit: nothing under water, and aircraft only on the ground. */
  targets(u, x, y) { const c = this.city(x, y); return this.foes(u.side, x, y).filter((v) => v.type !== 'submarine' && (c || UNITS[v.type].domain !== 'air')); }
  /** Act on what aim() allows. */
  fire(u, x, y) {
    const p = this.aim(u, x, y); if (!p.act) return p;
    if (p.act === 'shell') { u.attacks--; if (u.attacks <= 0) u.moves = 0; this.spot(u); return { ...p, result: this.hit(u, x, y, 'shell', 1) }; }
    if (p.act === 'gun') {        // one round at two sectors; only another tank can answer it
      u.attacks--; u.moves--; if (u.attacks <= 0) u.moves = 0; this.spot(u);
      const foe = this.targets(u, x, y).sort((a, b) => this.defence(b) - this.defence(a))[0], r = this.hit(u, x, y, 'gun', u.hp);
      if (foe && this.units.has(foe.id) && UNITS[foe.type].reach) { this.hit(foe, u.x, u.y, 'gun', foe.hp, { back: true }); if (this.units.has(u.id) && this.crippled(u)) { u.attacks = 0; u.moves = 0; } }
      return { ...p, result: r };
    }
    u.moves = 0; u.attacks = 0; u.order = null; u.drone = { x, y, left: 1 };
    if (p.act === 'drone') this.spot(u); this.emit({ t: 'drone', id: u.id, side: u.side, x, y, fx: u.x, fy: u.y });
    if (p.act === 'drone') p.result = this.hit(u, x, y, 'drone', RULES.droneStrength);
    p.fresh = this.overfly(u.side, x, y); return p;
  }
  /** Artillery, fighters and bombers attack a place, not a piece: whatever is there can be hit, seen or not, and
   *  the attack is spent all the same if nothing is. */
  aimStrike(u, x, y) {
    const no = (why) => ({ act: null, why }), D = UNITS[u.type], gun = !!D.range, bomber = u.type === 'bomber' || u.type === 'nuke', d = dist(u.x, u.y, x, y);
    if (!gun && !bomber && u.type !== 'fighter') return no('Only artillery, fighters and bombers can attack a sector they cannot see into.');
    if (!this.inside(x, y)) return no('That is the edge of the theater.');
    if (u.on != null) return no(gun ? 'Artillery cannot fire from aboard.' : 'It has to take off first.');
    if (u.moves <= 0 || u.attacks <= 0) return no('No attacks left today.');
    if (D.fuel && u.fuel <= 0) return no('Out of fuel.');
    if (gun ? !d || d > D.range : d > 1 || (!d && !bomber)) return no(gun ? `Out of range: ${D.range} sectors at most.` : bomber ? 'Fly closer: it can bomb the sector below and those beside it.' : 'Fly closer: it can strafe the sectors beside it.');
    const c = this.city(x, y); if (c?.owner === u.side) return no('That is your own city.');
    const own = this.here(x, y).some((v) => v.side === u.side && v !== u);
    if (!bomber && own) return no('Your own pieces are there.');
    if (!bomber && c && c.owner < 0) return no('That city is nobody\'s. There is nothing to hit.');
    return { act: bomber ? 'bomb' : gun ? 'shell' : 'strafe', own };
  }
  strike(u, x, y) {
    const p = this.aimStrike(u, x, y); if (!p.act) return p;
    u.attacks--; if (p.act !== 'shell') { u.moves--; if (u.fuel != null) u.fuel--; } if (u.attacks <= 0) u.moves = 0;
    if (this.flak(u)) return { ...p, result: 'lost' };
    if (p.act === 'bomb') { this.bomb(u, x, y); return p; }
    this.spot(u); return { ...p, result: p.act === 'shell' ? this.hit(u, x, y, 'shell', 1) : this.strafe(u, x, y) };
  }
  /** One shot that the target cannot answer. With nobody home, a city's work is set back a day. */
  hit(u, x, y, how, strength, note = {}) {
    const v = this.targets(u, x, y).sort((a, b) => this.defence(b) - this.defence(a))[0], c = this.city(x, y), e = { t: 'shot', how, id: u.id, type: u.type, side: u.side, fx: u.x, fy: u.y, x, y, foe: v?.id ?? null, foeType: v?.type ?? null, city: c ? c.id : null, hit: false, killed: false, ...note };
    if (!v) { if (c?.prod) { c.prod.done = Math.max(0, c.prod.done - 1); e.hit = true; } this.emit(e); return e.hit ? 'hit' : 'missed'; }
    const a = Math.sqrt(strength * (how === 'drone' ? 1 : this.footing(u, v))), d = Math.sqrt(this.defence(v)); this.spot(v);
    if (this.rng.next() < a / (a + d)) { v.hp--; e.hit = true; e.killed = v.hp <= 0; }
    this.emit(e);
    if (e.killed) { this.sides[u.side].killed++; this.kill(v); } else this.rouse(v, 'Under fire');
    return e.killed ? 'won' : e.hit ? 'hit' : 'missed';
  }
  /** The enemy cities whose guns reach a sector, as far as `side` knows. */
  guns(side, x, y) { return this.cities.filter((c) => !c.ruin && c.owner === 1 - side && this.sides[side].known[c.id] === c.owner && dist(c.x, c.y, x, y) <= 1); }
  /** Enemy cities in reach fire on an aircraft, each once a day. True if it was shot down, with all aboard. */
  flak(u) {
    if (UNITS[u.type].domain !== 'air' || u.on != null || this.base(u, u.x, u.y)) return false;
    for (const c of this.cities) {
      if (c.ruin || c.owner !== 1 - u.side || dist(c.x, c.y, u.x, u.y) > 1 || u.flak?.includes(c.id)) continue;
      (u.flak ||= []).push(c.id); const hit = this.rng.next() < RULES.flak[u.type];
      this.emit({ t: 'flak', id: u.id, type: u.type, side: u.side, city: c.id, was: c.owner, hit, x: u.x, y: u.y, fx: c.x, fy: c.y });
      if (hit) { this.sides[c.owner].killed++; this.kill(u); return true; }
    }
    return false;
  }
  /** A fighter's run over an enemy city: two passes at the strongest defender. */
  strafe(u, x, y) {
    let result = 'missed'; this.spot(u);
    for (let i = 0; i < 2; i++) {
      const held = this.targets(u, x, y).length > 0, r = this.hit(u, x, y, 'strafe', u.hp, { pass: i }); if (r !== 'missed') result = r;
      if (!held) break;
    }
    return result;
  }
  shift(u, x, y) {
    const from = this.here(u.x, u.y), fx = u.x, fy = u.y, riders = this.hold(u);
    for (const v of [u, ...riders]) { from.splice(from.indexOf(v), 1); v.x = x; v.y = y; this.here(x, y).push(v); }
    this.emit({ t: 'move', id: u.id, side: u.side, type: u.type, fx, fy, x, y, seen: u.side === 0 || this.spotted(u) });
  }
  /** Do it. Returns { act, why?, fresh?, result? }; act is null if nothing happened. */
  step(u, x, y, passing = false) {
    let p = this.probe(u, x, y, passing);
    if (!p.act) return p;
    // running into something unseen (a submarine) turns the move into a battle
    if (p.act === 'move' && this.foes(u.side, x, y).length) {
      for (const v of this.foes(u.side, x, y)) this.spot(v);
      if (UNITS[u.type].domain === 'air') { u.moves--; u.fuel--; return { act: 'blocked', why: 'Enemy found there, hidden until now.' }; }
      this.spot(u); p = this.probe(u, x, y, passing);
      if (!p.act || p.act === 'move') { u.moves--; return { act: 'blocked', why: 'Something is in the way.' }; }
    }
    if (p.act === 'capture' && this.foes(u.side, x, y).length) p = { act: 'attack' };
    if (p.doom) { u.on = null; this.shift(u, x, y); this.emit({ t: 'fallout', id: u.id, type: u.type, side: u.side, x, y }); this.kill(u); return { ...p, result: 'lost' }; }
    if (p.act === 'move' || p.act === 'board') {
      u.on = null; this.shift(u, x, y); u.moves--; if (UNITS[u.type].domain === 'sea' && this.ice[this.cell(x, y)]) u.moves = 0;      // breaking through takes the rest of the day
      if (u.fuel != null) u.fuel--;
      if (p.act === 'board') { u.on = this.carrierWithRoom(u, x, y).id; u.order = { k: 'sleep' }; u.moves = 0; }
      if (u.fuel != null && this.base(u, x, y)) {
        u.fuel = this.fuelOf(u.type);
        if (u.type === 'fighter' && !this.city(x, y)) { const cv = this.carrierWithRoom(u, x, y); if (cv) u.on = cv.id; }
      }
      const fresh = this.sightings(u);
      // troops aboard wake when their ship or APC comes up to something worth landing for
      if (UNITS[u.type].domain !== 'air' && UNITS[u.type].carries?.includes('army') && (fresh.foes.length || N8.some(([a, b]) => { const c = this.inside(x + a, y + b) && this.city(x + a, y + b); return c && c.owner !== u.side; })))
        for (const v of this.cargo(u)) this.rouse(v, 'Landing ground');
      const e = this.events.findLast((q) => q.t === 'move' && q.id === u.id); if (e && this.spotted(u)) e.seen = true;
      if (this.flak(u)) return { ...p, fresh, result: 'lost' };
      return { ...p, fresh };
    }
    if (p.act === 'shell' || p.act === 'gun') return this.fire(u, x, y);
    if (p.act === 'drop') return this.drop(u, x, y);
    u.attacks--; u.moves--; if (u.fuel != null) u.fuel--;
    if (u.attacks <= 0) u.moves = 0;
    if (this.flak(u)) return { ...p, result: 'lost' };          // shot down on the way in
    if (p.act === 'capture') return { ...p, result: this.capture(u, this.city(x, y)) };
    if (p.act === 'strafe') return { ...p, result: this.strafe(u, x, y) };
    if (p.act === 'bomb') { this.bomb(u, x, y); return p; }
    return { ...p, result: this.fight(u, x, y) };
  }

  // ---- fighting ---------------------------------------------------------------------------
  defence(v) {
    if (v.type === 'bomber' || v.type === 'nuke' || v.type === 'airlift') return v.hp / 8;
    return UNITS[v.type].domain === 'sea' && this.isLand(v.x, v.y) ? v.hp / 8 : v.hp;
  }
  attack(u, v) {
    const ship = UNITS[v.type].domain === 'sea', air = UNITS[v.type].domain === 'air', me = UNITS[u.type].domain;
    if (u.type === 'submarine') return u.hp * 2;
    if (u.type === 'fighter' && air) return u.hp * 2;
    if (u.type === 'destroyer' && v.type === 'submarine') return u.hp * 2;
    if (u.type === 'bomber') return u.hp / 2;
    if (me === 'land' && ship) return u.hp / 2;
    if (me === 'sea' && this.isLand(v.x, v.y)) return u.hp / 2;
    return u.hp;
  }
  /** Strength knocked off by one hit. */
  punch(u, v, attacking) {
    if (attacking && u.type === 'submarine') return 3;
    if (attacking && u.type === 'fighter' && UNITS[v.type].domain === 'air') return 2;
    return u.type === 'battleship' ? 2 : 1;
  }
  /** What the ground does for an attack on troops: higher, or out of a forest, is better; uphill or into one is worse. */
  footing(u, v) {
    if (UNITS[v.type].domain !== 'land' || (UNITS[u.type].domain === 'air')) return 1;
    const a = this.cell(u.x, u.y), b = this.cell(v.x, v.y), dropped = this.falling === u.id;
    const n = dropped ? -this.wood[b] : Math.sign(this.high[a] - this.high[b]) + this.wood[a] - this.wood[b]; return RULES.footing ** n;
  }
  /** The attacker's chance of landing each hit. Square roots, so a weak piece is never hopeless. */
  odds(u, v) { const a = Math.sqrt(this.attack(u, v) * this.footing(u, v)), d = Math.sqrt(this.defence(v)); return a / (a + d); }
  /** The best defender in a sector answers for all of it. */
  defender(u, x, y) {
    let f = this.foes(u.side, x, y);
    if (u.type === 'submarine') f = f.filter((v) => UNITS[v.type].domain === 'sea');
    if (UNITS[u.type].domain === 'land' && !this.isLand(x, y)) f = f.filter((v) => v.type !== 'submarine' && UNITS[v.type].domain !== 'air');
    return f.sort((a, b) => this.defence(b) - this.defence(a))[0];
  }
  fight(u, x, y) {
    const v = this.defender(u, x, y), hp0 = [u.hp, v.hp];
    this.spot(u); this.spot(v);
    let result = 'draw';
    for (let i = 0; i < RULES.maxRounds; i++) {
      if (this.rng.next() < RULES.drawChance) break;
      if (this.rng.next() < this.odds(u, v)) v.hp -= this.punch(u, v, true); else u.hp -= this.punch(v, u, false);
      if (v.hp <= 0) { result = 'won'; break; }
      if (u.hp <= 0) { result = 'lost'; break; }
    }
    this.emit({ t: 'fight', id: u.id, foe: v.id, type: u.type, foeType: v.type, side: u.side, fx: u.x, fy: u.y, x, y, result, hurt: [hp0[0] - Math.max(0, u.hp), hp0[1] - Math.max(0, v.hp)] });
    if (result === 'won') { this.sides[u.side].killed++; this.kill(v); }
    if (result === 'lost') { this.sides[v.side].killed++; this.kill(u); }
    if (result !== 'won') this.rouse(v, 'Attacked');
    if (this.units.has(u.id) && this.crippled(u)) { u.attacks = 0; u.moves = 0; }
    return result;
  }
  kill(u) {
    for (const v of [u, ...this.hold(u)]) {
      if (!this.units.delete(v.id)) continue;
      const a = this.here(v.x, v.y); a.splice(a.indexOf(v), 1); this.sides[v.side].lost++;
      this.emit({ t: 'die', id: v.id, type: v.type, side: v.side, x: v.x, y: v.y, rider: v !== u });
    }
  }
  capture(u, c) {
    const won = this.rng.next() < RULES.captureChance, was = c.owner;
    this.spot(u);
    this.emit({ t: 'capture', id: u.id, side: u.side, city: c.id, was, won, fx: u.x, fy: u.y, x: c.x, y: c.y });
    this.kill(u);
    if (won) {
      this.sides[u.side].lost--;           // it garrisons the city: spent, not lost
      this.own(c, u.side); this.setProduction(c, 'army'); c.fresh = true; this.look(u.side, c.x, c.y);
    }
    return won ? 'won' : 'lost';
  }
  own(c, side) {
    const was = c.owner; c.owner = side; c.prod = null; c.rally = { air: null, army: null };
    for (const s of [0, 1]) if (s === was || s === side || this.sides[s].known[c.id] !== undefined && side === -1) this.sides[s].known[c.id] = side;
    this.checkOver();
  }
  bomb(u, x, y) {
    const r = u.type === 'bomber' ? u.blast || 0 : 0, nuke = u.type === 'nuke';
    this.emit({ t: 'bomb', nuke, id: u.id, side: u.side, x, y, r, fx: u.x, fy: u.y });
    this.kill(u);
    for (let b = y - r; b <= y + r; b++) for (let a = x - r; a <= x + r; a++) {
      if (!this.inside(a, b)) continue;
      const c = this.city(a, b);
      for (const v of [...this.here(a, b)]) if (this.units.has(v.id) && v.on == null && (UNITS[v.type].domain !== 'air' || c)) { if (v.side !== u.side) this.sides[u.side].killed++; this.kill(v); }
      if (c && c.owner >= 0) { const was = c.owner; this.own(c, -1); this.emit({ t: 'razed', city: c.id, was, nuke, x: a, y: b }); }
    }
    if (nuke) this.poison(x, y);
  }

  /** What a nuclear bomb leaves: its sector and all the land around it are wasteland forever, and a city under
   *  it is gone. Woods and fields burn away; hills keep their height. Any ground force there, or that ever
   *  goes in, dies. Everyone sees it. */
  poison(x, y) {
    for (let b = y - 1; b <= y + 1; b++) for (let a = x - 1; a <= x + 1; a++) if (this.inside(a, b) && this.firm(a, b)) {
      const k = this.cell(a, b); if (this.ice[k]) this.ice[k] = 0; else this.dead[k] = 1;      // ice melts under the troops on it
       this.wood[k] = 0; for (const S of this.sides) S.seen[k] = 1;
      for (const v of [...this.here(a, b)]) if (v.on == null && UNITS[v.type].domain === 'land' && this.units.has(v.id)) this.kill(v);
    }
    this.views.clear();
    const c = this.city(x, y); if (!c) return;
    c.ruin = true; c.owner = -1; c.prod = null; this.cityIx[this.cell(x, y)] = -1; for (const S of this.sides) S.known[c.id] = -1; this.checkOver();
  }

  // ---- finding the way --------------------------------------------------------------------
  /** Steps from every sector to the nearest target, by what this side knows of the map. */
  field(side, domain, targets, { through = false, charted = false } = {}) {
    const { w, h } = this, seen = this.sides[side].seen, known = this.sides[side].known, d = new Int16Array(w * h).fill(-1), q = [];
    for (const [x, y] of targets) { const i = y * w + x; if (d[i] < 0) { d[i] = 0; q.push(i); } }
    for (let n = 0; n < q.length; n++) {
      const i = q[n], x = i % w, y = (i / w) | 0;
      for (const [a, b] of N8) {
        const nx = x + a, ny = y + b; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx; if (d[k] >= 0) continue;
        if (seen[k]) {
          if (domain === 'land' && this.dead[k]) continue;
          const ci = this.cityIx[k], own = ci >= 0 && known[ci] === side;
          if (domain === 'land' ? !this.land[k] && !this.ice[k] : domain === 'sea' ? this.land[k] && !(own && this.cities[ci].port) : false) continue;
          if (!through && ((ci >= 0 && !own) || this.at[k].some((v) => v.side !== side && this.visible(side, v)))) continue;
        } else if (charted) continue;         // otherwise the unknown counts as passable until proved wrong
        d[k] = d[i] + 1; q.push(k);
      }
    }
    return d;
  }
  /** The best next sector down a field, or null. Sidesteps ships in the way. */
  downhill(u, d, ok = (p) => p.act === 'move' || p.act === 'board', aim = null) {
    const here = d[this.cell(u.x, u.y)]; let best = null, bs = Infinity;
    for (const [a, b] of N8) {
      const x = u.x + a, y = u.y + b; if (!this.inside(x, y)) continue;
      const v = d[this.cell(x, y)]; if (v < 0 || (here >= 0 && v > here) || (v === here && u.last === this.cell(x, y))) continue;
      // of two ways as short, aircraft take the one out of reach of enemy guns
      const s = v * 100 + Math.min(99, (aim ? Math.hypot(aim.x - x, aim.y - y) : Math.abs(a) + Math.abs(b)) + (UNITS[u.type].domain === 'air' && this.guns(u.side, x, y).length ? 30 : 0)); if (s >= bs) continue;
      if (!ok(this.probe(u, x, y, true))) continue;
      best = [x, y]; bs = s;
    }
    if (best) u.last = this.cell(u.x, u.y);
    return best;
  }

  // ---- standing orders --------------------------------------------------------------------
  needsOrders(u) {
    if (u.side !== this.side || u.order || u.done) return false;
    if (u.type === 'airlift' && !this.grounded(u) && this.cargo(u).some((v) => v.moves > 0)) return true;      // it can still drop
    const plane = this.aloft(u); if (plane) return u.on === plane.id && u.moves > 0;
    return u.moves > 0 && !(u.on != null && !this.nearShore(u));
  }
  nearShore(u) { return UNITS[u.type].domain === 'air' || N8.some(([a, b]) => this.inside(u.x + a, u.y + b) && this.firm(u.x + a, u.y + b)); }
  /** Carry out a standing order for as long as it runs today. */
  run(u) {
    let steps = 0;
    while (this.units.has(u.id) && u.order && u.moves > 0 && steps++ < 60) if (!this.runStep(u)) break;
  }
  runStep(u) {
    const o = u.order, D = UNITS[u.type], halt = (why) => { u.order = null; u.alert = why; return false; };
    if (o.k === 'sleep') return false;
    if (o.k === 'load') return this.loadStep(u);
    if (o.with != null) return this.marchStep(u);
    let to, last = false;       // last: this step ends at the place it was sent to
    if (o.k === 'explore') {
      to = this.exploreStep(u);
      if (!to) { if (D.fuel && this.base(u, u.x, u.y) && !this.unseenInRange(u)) return halt('Nothing left to explore in range'); if (!D.fuel) return halt('Nothing left to explore from here'); return false; }
    } else {
      const t = o.k === 'patrol' ? (o.leg ? { x: o.ax, y: o.ay } : { x: o.bx, y: o.by }) : o;
      if (u.x === t.x && u.y === t.y) {
        if (o.k === 'patrol') { o.leg = !o.leg; return true; }
        return this.arrive(u);
      }
      if (dist(u.x, u.y, t.x, t.y) === 1) {
        const p = this.probe(u, t.x, t.y);
        if (p.act === 'capture' && o.k === 'goto') { this.step(u, t.x, t.y); return false; }
        if (p.doom) return halt('Wasteland ahead. Nothing on the ground survives it');
        if (!p.act || !['move', 'board'].includes(p.act)) return halt(p.why || 'Enemy ahead');
        to = [t.x, t.y]; last = o.k === 'goto';
      } else to = this.downhill(u, this.field(u.side, D.domain, [[t.x, t.y]]), undefined, t);
      if (!to) return halt('The way is blocked');
    }
    const r = this.step(u, to[0], to[1], !last);
    if (!r.act || r.act === 'blocked') return halt(r.why);
    if (r.act === 'board' || !this.units.has(u.id)) return false;
    if (r.fresh?.foes.length) return halt('Enemy sighted');
    if (r.fresh?.cities.length && (D.domain === 'land' || u.type === 'transport')) return halt('City sighted');
    if (o.k === 'goto' && u.order === o && u.x === o.x && u.y === o.y) return this.arrive(u);
    return true;
  }
  /** End of a march. Aircraft landing in a city with an air rally point are sent on from there. */
  arrive(u) {
    u.order = null; const c = this.city(u.x, u.y), to = c?.owner === u.side && UNITS[u.type].domain === 'air' ? c.rally.air : null;
    if (to && !(to.x === u.x && to.y === u.y)) this.applyRally(u, c);
    return !!u.order;
  }
  baseDist(u, x, y) {
    let b = 999; for (const c of this.cities) if (c.owner === u.side) b = Math.min(b, dist(x, y, c.x, c.y)); return b;
  }
  /** Where an aircraft should look next: near, still able to get home, and well into the unknown. */
  unseenInRange(u) {
    const seen = this.sides[u.side].seen; let best = null, bd = Infinity;
    for (let i = 0; i < seen.length; i++) {
      if (seen[i]) continue; const x = i % this.w, y = (i / this.w) | 0, d = dist(u.x, u.y, x, y);
      if (d > u.fuel || d - 5.4 >= bd || d + this.baseDist(u, x, y) > u.fuel) continue;
      let fresh = 0; for (let b = y - 1; b <= y + 1; b++) for (let a = x - 1; a <= x + 1; a++) if (this.inside(a, b) && !seen[b * this.w + a]) fresh++;
      const s = d - fresh * 0.6 + Math.hypot(x - u.x, y - u.y) * 0.01; if (s < bd) { bd = s; best = [x, y]; }
    }
    return best;
  }
  exploreStep(u) {
    const D = UNITS[u.type], seen = this.sides[u.side].seen, only = (p) => p.act === 'move';
    if (D.fuel) {
      let t = this.unseenInRange(u);
      if (!t) { let bd = 999; for (const c of this.mine(u.side)) { const d = dist(u.x, u.y, c.x, c.y); if (d < bd) { bd = d; t = [c.x, c.y]; } } if (!bd) return null; }
      return t && this.downhill(u, this.field(u.side, 'air', [t]), only, { x: t[0], y: t[1] });
    }
    const goals = [];
    for (let i = 0; i < seen.length; i++) {
      if (!seen[i] || (D.domain === 'land' ? !this.land[i] && !this.ice[i] : this.land[i]) || (D.domain === 'land' && this.dead[i])) continue;
      const x = i % this.w, y = (i / this.w) | 0;
      if (N8.some(([a, b]) => this.inside(x + a, y + b) && !seen[(y + b) * this.w + x + a])) goals.push([x, y]);
    }
    const d = this.field(u.side, D.domain, goals); if (d[this.cell(u.x, u.y)] < 0) return null;
    return this.downhill(u, d, only);
  }
  /** Climb aboard something in the same sector. Getting into an APC takes the infantry's day; ships and
   *  airlifters load in port or city at no cost, so what is aboard can still get off the same day. */
  embark(v, u) {
    const apc = UNITS[u.type].domain === 'land'; if (!this.hasRoom(u, v) || v.on != null || (apc && v.moves <= 0)) return false;
    v.on = u.id; v.order = { k: 'sleep' }; if (apc) v.moves = 0; return true;
  }
  /** Set everyone down where the carrier stands, which must be land. Out of an APC, it takes their day. */
  unload(u) {
    if (!this.firm(u.x, u.y) || u.on != null || (UNITS[u.type].domain === 'air' && !this.grounded(u))) return 0;
    const apc = UNITS[u.type].domain === 'land'; let n = 0; for (const v of this.cargo(u)) if (!apc || v.moves > 0) { v.on = null; v.order = null; if (apc) v.moves = 0; n++; }
    if (n && u.order?.k === 'load') u.order = null;
    return n;
  }
  /** A carrier on Load takes aboard whatever it can from its own and adjacent sectors. */
  loadStep(u) {
    const D = UNITS[u.type]; if (u.on != null || (D.domain !== 'land' && u.type !== 'carrier' && !this.grounded(u))) { u.order = null; u.alert = u.type === 'transport' ? 'Transports load only in port' : 'It loads only in one of your cities'; return false; }
    for (let b = u.y - 1; b <= u.y + 1; b++) for (let a = u.x - 1; a <= u.x + 1; a++) {
      if (!this.inside(a, b)) continue;
      for (const v of this.here(a, b).slice().sort((p, q) => this.cargo(q).length - this.cargo(p).length || (D.domain === 'air' ? (UNITS[q.type].size || 1) - (UNITS[p.type].size || 1) : 0))) {      // loaded APCs first; aboard an airlifter, then other vehicles
        if (v.on != null || v.order?.k === 'goto' || !this.hasRoom(u, v)) continue;
        if (a === u.x && b === u.y) this.embark(v, u);
        else if (v.moves > 0 && UNITS[v.type].domain === 'land' && !this.city(u.x, u.y)) { if (this.step(v, u.x, u.y).act === 'board') v.on = u.id; }
      }
    }
    if (this.used(u) >= D.cap) { u.order = null; u.alert = 'Fully loaded'; }
    return false;
  }
}

export { UNITS, RULES, WORLDS, CLIMATE };
