// Games as files: what goes into one, and whether one that comes in is fit to play. No browser code.
import { UNITS, WORLDS, SIZES } from './defs.js';

const int = Number.isInteger, list = Array.isArray;
export const fileName = (g) => `Imperium ${g.planet.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'planet'} day ${g.day}.json`;
export const toFile = (g) => JSON.stringify({ game: 'imperium', ...g.toJSON() });

/** Read a file's text. Returns the saved game, or throws an Error that says what is wrong in words for the player. */
export function fromFile(text) {
  let o; const no = (why = 'This Imperium save is damaged and cannot be opened.') => { throw new Error(why); };
  // names from a file end up on the page: nothing in them may read as markup
  try { o = JSON.parse(text, (k, v) => (k === '__proto__' ? undefined : typeof v === 'string' ? v.replace(/[<>"]/g, '') : v)); } catch { no('That is not an Imperium save.'); }
  if (!o || typeof o !== 'object' || o.game !== 'imperium') no('That is not an Imperium save.');
  if (o.v !== 1) no('That save comes from a newer version of Imperium.');
  const z = Object.hasOwn(SIZES, o.size) && SIZES[o.size], n = z && z.w * z.h, bits = (s) => typeof s === 'string' && s.length === n && /^[01]+$/.test(s), side = (s) => s === 0 || s === 1, on = (p) => p && int(p.x) && int(p.y) && p.x >= 0 && p.y >= 0 && p.x < z.w && p.y < z.h;
  if (!z || o.w !== z.w || o.h !== z.h || !Object.hasOwn(WORLDS, o.world) || typeof o.planet !== 'string' || o.over || o.side !== 0) no();
  if (![o.seed, o.level, o.day, o.tick, o.nextId, o.rng].every(int) || o.day < 1 || !bits(o.land) || !(o.dead == null || o.dead === '' || bits(o.dead)) || !(o.ice == null || o.ice === '' || bits(o.ice))) no();
  if (!list(o.sides) || o.sides.length !== 2 || !o.sides.every((s) => s && bits(s.seen) && Number.isFinite(s.rate) && s.rate > 0 && s.known && typeof s.known === 'object' && [s.built, s.lost, s.killed].every(int))) no();
  const type = (t) => Object.hasOwn(UNITS, t);
  if (!list(o.cities) || !o.cities.length || !o.cities.every((c, i) => c && c.id === i && on(c) && typeof c.name === 'string' && [-1, 0, 1].includes(c.owner) && (c.owner < 0 || (c.prod && type(c.prod.type) && [c.prod.done, c.prod.cost].every(Number.isFinite))) && c.rally && [c.rally.air, c.rally.army].every((r) => r == null || on(r)))) no();
  if (!list(o.units) || o.units.length > 5000 || !o.units.every((u) => u && int(u.id) && u.id < o.nextId && type(u.type) && side(u.side) && on(u) && int(u.hp) && u.hp > 0 && u.hp <= UNITS[u.type].str && Number.isFinite(u.moves))) no();
  const by = new Map(o.units.map((u) => [u.id, u])); if (by.size !== o.units.length) no();
  for (const u of o.units) for (let v = u, deep = 0; v.on != null; deep++) { const c = by.get(v.on); if (deep > 3 || !c || c.side !== v.side || c.x !== v.x || c.y !== v.y || !UNITS[c.type].carries?.includes(v.type)) no(); v = c; }
  const orders = { sleep: () => true, explore: () => true, load: () => true, goto: on, patrol: (q) => on({ x: q.ax, y: q.ay }) && on({ x: q.bx, y: q.by }) };
  if (!o.units.every((u) => u.order == null || (Object.hasOwn(orders, u.order.k) && orders[u.order.k](u.order)))) no();
  if (o.history != null && !(list(o.history) && o.history.every((h) => list(h) && h.length === 3 && h.every(int)))) no();
  delete o.game; return o;
}
