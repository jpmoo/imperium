import { fromFile, toFile, fileName } from '../web/js/engine/savefile.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, UNITS } from '../web/js/engine/game.js';
import { RULES } from '../web/js/engine/defs.js';
import { playTurn } from '../web/js/engine/ai.js';
import { RNG } from '../web/js/engine/rng.js';

// the guns of cities are off except where they are the thing being tested
const FLAK = { ...RULES.flak }, guns = (on) => { for (const k in FLAK) RULES.flak[k] = on === true ? FLAK[k] : on || 0; }; guns(false);
/** A hand-drawn board: # land, . sea, A/B the sides' cities, n a neutral city. */
function board(rows) {
  const g = Game.create({ seed: 5, size: 'moon' }), h = rows.length, w = rows[0].length;
  Object.assign(g, { w, h, land: Uint8Array.from(rows.join('').split(''), (c) => +(c !== '.')), units: new Map(), cities: [], rng: new RNG(1) });
  rows.forEach((r, y) => [...r].forEach((c, x) => {
    if (!'ABn'.includes(c)) return;
    const port = [-1, 0, 1].some((b) => [-1, 0, 1].some((a) => rows[y + b]?.[x + a] === '.'));
    g.cities.push({ id: g.cities.length, x, y, port, name: c, owner: c === 'A' ? 0 : c === 'B' ? 1 : -1, prod: null, rally: { air: null, army: null } });
  }));
  g.sides.forEach((s) => { s.seen = new Uint8Array(w * h); s.known = {}; s.rate = 1; });
  g.index(); g.high.fill(0); g.wood.fill(0); g.dead.fill(0); g.cities.forEach((c) => { if (c.owner >= 0) { g.setProduction(c, 'army'); g.look(c.owner, c.x, c.y); } });
  return g;
}
const day = (g) => { g.endTurn(); g.startTurn(); g.endTurn(); g.startTurn(); };

test('a city builds an army in four days and keeps going', () => {
  const g = board(['A####', '....B']); for (let i = 0; i < 4; i++) { g.startTurn(); g.endTurn(); g.startTurn(); g.endTurn(); }
  assert.equal(g.force(0).length, 1); assert.equal(g.cities[0].prod.done, 0);
});
test('changing production scraps the work, unless undone the same day', () => {
  const g = board(['A####', '....B']), c = g.cities[0]; c.prod.done = 3;
  g.setProduction(c, 'fighter'); assert.equal(c.prod.done, 0); g.setProduction(c, 'destroyer'); g.setProduction(c, 'army'); assert.equal(c.prod.done, 3);
});
test('ships are built only in ports', () => {
  const g = board(['A########', '#########', '####A####', '#########', '........B']);
  assert.equal(g.setProduction(g.cities[1], 'destroyer'), false); assert.equal(g.setProduction(g.cities[2], 'destroyer'), true);
});
test('only infantry takes cities, and it is spent either way', () => {
  let won = 0; for (let s = 0; s < 300; s++) {
    const g = board(['A#n#B']); g.rng = new RNG(s * 77); const f = g.add('fighter', 0, 1, 0), a = g.add('army', 0, 1, 0);
    assert.equal(g.probe(f, 2, 0).act, null); g.step(a, 2, 0); assert.ok(!g.units.has(a.id)); won += g.cities[1].owner === 0;
  } assert.ok(won > 150 && won < 210, String(won));
});
test('a defended city must be cleared before it can be taken', () => {
  const g = board(['A#B##']); g.add('army', 1, 2, 0); const a = g.add('army', 0, 1, 0); g.sightings(a); assert.equal(g.probe(a, 2, 0).act, 'attack');
});
test('transports load only in port, eight places at most, and unload anywhere at once', () => {
  const g = board(['A##..##B']), t = g.add('transport', 0, 3, 0), a = g.add('army', 0, 2, 0); assert.equal(g.probe(a, 3, 0).act, null, 'not from a beach'); t.order = { k: 'load' }; g.run(t); assert.equal(g.cargo(t).length, 0);
  const h = board(['A..##B', '......']), u = h.add('transport', 0, 0, 0), as = Array.from({ length: 9 }, () => h.add('army', 0, 0, 0)); u.order = { k: 'load' }; h.run(u); assert.equal(h.cargo(u).length, 8); assert.equal(h.embark(as.find((v) => v.on == null), u), false);
  h.step(u, 1, 0); h.step(u, 2, 0); const m = h.cargo(u)[0]; assert.equal(m.x, 2); assert.equal(h.step(m, 3, 0).act, 'move', 'ashore the same day'); assert.equal(m.on, null); h.kill(u); assert.equal(h.force(0).length, 2, 'cargo goes down with the ship');
});
test('an APC carries two infantry, and getting on or off takes their day', () => {
  const g = board(['A######B']), c = g.add('apc', 0, 2, 0), as = [0, 1, 2].map(() => g.add('army', 0, 1, 0));
  for (const a of as) g.step(a, 2, 0); assert.equal(g.cargo(c).length, 2, 'a third stands beside it'); assert.equal(as[0].moves, 0);
  g.step(c, 3, 0); g.step(c, 4, 0); assert.equal(as[1].x, 4); assert.equal(as[2].x, 2); assert.equal(g.step(as[0], 5, 0).act, null);
  day(g); assert.equal(g.step(as[0], 5, 0).act, 'move'); assert.equal(as[0].on, null); assert.equal(g.unload(c), 1); assert.equal(as[1].moves, 0); assert.equal(as[1].on, null);
  day(g); c.order = { k: 'load' }; g.run(c); assert.equal(g.cargo(c).length, 2); g.kill(c); assert.equal(g.force(0).length, 1, 'passengers are lost with it');
});
test('infantry marching past an APC does not climb in; sent to it, it does', () => {
  const g = board(['A######B']), c = g.add('apc', 0, 2, 0), a = g.add('army', 0, 1, 0), b = g.add('army', 0, 1, 0); g.sides[0].seen.fill(1);
  a.order = { k: 'goto', x: 4, y: 0 }; g.run(a); assert.equal(a.on, null); assert.equal(a.x, 2); b.order = { k: 'goto', x: 2, y: 0 }; g.run(b); assert.equal(b.on, c.id);
});
test('an APC takes two places on a transport, and its two infantry ride free', () => {
  const g = board(['A..##B', '......']), t = g.add('transport', 0, 0, 0), cs = [0, 1, 2, 3].map(() => g.add('apc', 0, 0, 0)), as = cs.flatMap((c) => [0, 1].map(() => { const a = g.add('army', 0, 0, 0); g.embark(a, c); return a; }));
  cs.forEach((c, i) => { assert.ok(g.embark(c, t)); assert.equal(g.used(t), 2 * i + 2); }); assert.equal(g.hold(t).length, 12); assert.equal(g.embark(g.add('army', 0, 0, 0), t), false, 'full'); assert.equal(g.embark(g.add('tank', 0, 0, 0), t), false);
  g.step(t, 1, 0); g.step(t, 2, 0); assert.ok(as.every((a) => a.x === 2)); g.step(cs[0], 3, 0); assert.equal(as[1].x, 3); assert.equal(cs[0].on, null); assert.equal(g.used(t), 6);
  assert.equal(JSON.stringify(Game.load(JSON.parse(JSON.stringify(g)))), JSON.stringify(g)); g.kill(t); assert.equal(g.force(0).length, 5, 'one APC and its two ashore, and the two left behind');
});
test('an APC fights better than infantry and worse than a tank, and neither vehicle takes cities', () => {
  const wins = (type) => { let n = 0; for (let s = 0; s < 400; s++) { const g = board(['A####B']); g.rng = new RNG(s * 31); const u = g.add(type, 0, 2, 0); g.add('tank', 1, 3, 0); g.sightings(u); if (g.step(u, 3, 0).result === 'won') n++; } return n; }, [i, c, t] = ['army', 'apc', 'tank'].map(wins);
  assert.ok(i < c && c < t, `${i} ${c} ${t}`); const g = board(['A#n#B']); for (const k of ['apc', 'tank']) assert.equal(g.probe(g.add(k, 0, 1, 0), 2, 0).act, null);
});
test('drones scout or strike two sectors out, on foot only, and cost this turn and the next', () => {
  const g = board(['A########B', '##########', '##########']), a = g.add('army', 0, 3, 1), c = g.add('apc', 0, 3, 2), b = g.add('army', 0, 3, 2); g.embark(b, c); b.moves = 1;
  assert.equal(g.aim(b, 5, 1).act, null); assert.equal(g.aim(a, 6, 1).act, null, 'out of range'); assert.equal(g.aim(a, 5, 1).act, 'scout');
  const e = g.add('army', 1, 6, 1); g.fire(a, 5, 1); assert.ok(g.visible(0, e)); assert.equal(g.sides[0].seen[g.cell(6, 0)], 1); assert.equal(a.moves, 0); assert.equal(g.sight(0)[g.cell(6, 1)], 1);
  day(g); assert.equal(a.moves, 0, 'the next turn is spent too'); day(g); assert.equal(a.moves, 1); assert.equal(a.drone, undefined);
  let n = 0; for (let s = 0; s < 600; s++) { const g = board(['A########B']), a = g.add('army', 0, 3, 0), e = g.add('army', 1, 5, 0); g.rng = new RNG(s * 91); g.spot(e); g.fire(a, 5, 0); assert.ok(g.units.has(a.id)); n += !g.units.has(e.id); }
  assert.ok(n > 200 && n < 295, `weaker than an even fight: ${n} of 600`);
});
test('artillery hits what is in sight up to four sectors out, twice a day, unanswered', () => {
  const g = board(['A########B', '##########']), a = g.add('artillery', 0, 1, 0), e = g.add('tank', 1, 5, 0);
  assert.equal(g.aim(a, 5, 0).act, null, 'not seen yet'); g.spot(e); assert.equal(g.aim(a, 5, 0).act, 'shell'); g.fire(a, 5, 0); assert.equal(a.moves, 1); g.fire(a, 5, 0); assert.equal(g.fire(a, 5, 0).act, null); assert.equal(a.hp, 1); assert.ok(g.visible(1, a), 'firing gives it away');
  const h = board(['A####B####']), q = h.add('artillery', 0, 1, 0); h.cities[1].prod.done = 3; assert.equal(h.aim(q, 5, 0).act, null); h.add('fighter', 0, 4, 0); h.look(0, 4, 0); assert.equal(h.aim(q, 5, 0).act, 'shell'); h.fire(q, 5, 0); assert.equal(h.cities[1].prod.done, 2); assert.equal(h.cities[1].owner, 1);
});
test('strafing weakens a city without taking or razing it', () => {
  let hurt = 0, lost = 0; for (let s = 0; s < 400; s++) { const g = board(['A##B#']), f = g.add('fighter', 0, 2, 0), t = g.add('tank', 1, 3, 0); g.rng = new RNG(s * 57); g.sightings(f); assert.equal(g.step(f, 3, 0).act, 'strafe'); hurt += t.hp < 3; lost += !g.units.has(f.id); assert.equal(g.cities[1].owner, 1); assert.ok(t.hp >= 1); }
  assert.ok(hurt > 180 && hurt < 280 && lost === 0, `${hurt} ${lost}`);
});
test('ships bombard land beside them at half strength; submarines cannot', () => {
  const g = board(['A##', '...', '##B']), d = g.add('destroyer', 0, 1, 1), s = g.add('submarine', 0, 0, 1), e = g.add('army', 1, 1, 2); g.sightings(d); assert.equal(g.probe(d, 1, 2).act, 'attack'); assert.equal(g.attack(d, e), 1.5); assert.equal(g.probe(s, 1, 2).act, null);
});
/** An airlifter over open ground at x, with these aboard and rested. */
const lift = (g, x, y, ...kinds) => { const u = g.add('airlift', 0, x, y); return [u, ...kinds.map((k) => { const v = g.add(k.replace('+', ''), 0, x, y); v.on = u.id; if (k.endsWith('+')) for (let i = 0; i < 2; i++) g.add('army', 0, x, y).on = v.id; return v; })]; };
test('an airlifter loads in a city, holds four places, and has no weapons', () => {
  const g = board(['A#####B', '#######']), u = g.add('airlift', 0, 0, 0), c = [0, 1].map(() => { const v = g.add('apc', 0, 0, 0); for (let i = 0; i < 2; i++) g.embark(g.add('army', 0, 0, 0), v); return v; }), t = g.add('tank', 0, 0, 0), a = g.add('army', 0, 0, 0);
  u.order = { k: 'load' }; g.run(u); assert.equal(g.cargo(u).length, 2); assert.equal(g.hold(u).length, 6); assert.equal(t.on, null); assert.equal(a.on, null); assert.equal(c[0].on, u.id);
  assert.equal(UNITS.airlift.fuel, UNITS.bomber.fuel); g.step(u, 1, 0); assert.equal(g.probe(c[0], 2, 0).act, 'drop'); assert.equal(g.carrierWithRoom(t, 1, 0), undefined);
  const e = g.add('army', 1, 2, 0); g.spot(e); assert.equal(g.probe(u, 2, 0).act, null);
});
test('drops land anywhere on land, but never on the sea or on aircraft', () => {
  const g = board(['A..#####B', '...######']), [u, t] = lift(g, 2, 0, 'tank'); assert.equal(g.probe(t, 1, 0).act, null); assert.equal(g.probe(t, 3, 0).act, 'drop'); assert.equal(g.aimDrop(t, 2, 0).act, null, 'sea below'); assert.equal(g.aimDrop(t, 4, 0).act, null, 'too far');
  const f = g.add('fighter', 1, 3, 0); g.spot(f); assert.equal(g.probe(t, 3, 0).act, null); g.kill(f); g.step(t, 3, 0); assert.equal(t.x, 3); assert.equal(t.on, null); assert.equal(t.moves, 0); assert.ok(g.units.has(u.id));
  const h = board(['A..#####B']), [, c] = lift(h, 3, 0, 'apc+'); const r = h.cargo(c)[0]; assert.equal(h.probe(r, 4, 0).act, null, 'infantry drops with its APC'); assert.equal(h.drop(c, 3, 0).result, 'landed'); assert.equal(h.step(r, 4, 0).act, 'move');
});
test('dropped on an enemy, a vehicle fights for the ground', () => {
  const seen = {}; for (let s = 0; s < 300; s++) { const g = board(['A########B', '##########']), [, t] = lift(g, 4, 0, 'tank'), e = g.add('army', 1, 5, 0); g.rng = new RNG(s * 41); g.spot(e); const r = g.step(t, 5, 0).result; seen[r] = (seen[r] || 0) + 1; if (r === 'won') assert.equal(t.x, 5); if (r === 'draw') { assert.ok(g.units.has(e.id)); assert.ok(!g.foes(0, t.x, t.y).length); } if (r === 'lost') assert.ok(!g.units.has(t.id)); }
  assert.ok(seen.won > 220 && seen.draw > 5 && seen.lost > 0, JSON.stringify(seen));
});
test('a drop into a city is an assault on it: loaded APCs can take it, tanks alone cannot', () => {
  let won = 0; for (let s = 0; s < 300; s++) { const g = board(['A####B##', '########']), [, c] = lift(g, 4, 0, 'apc+'); g.rng = new RNG(s * 67); g.look(0, 5, 0); const r = g.step(c, 5, 0); assert.equal(r.act, 'drop'); if (g.cities[1].owner === 0) { won++; assert.equal(c.x, 5); assert.equal(g.over?.winner, 0); } else { assert.ok(!g.city(c.x, c.y)); assert.equal(g.cargo(c).length, 0); } }
  assert.ok(won > 225 && won < 275, `two tries at six in ten: ${won} of 300`);
  const g = board(['A####B##', '########']), [, t] = lift(g, 4, 0, 'tank'); g.cities[1].prod.done = 2; g.look(0, 5, 0); g.step(t, 5, 0); assert.equal(g.cities[1].owner, 1); assert.equal(g.cities[1].prod.done, 1); assert.ok(g.units.has(t.id) && !g.city(t.x, t.y));
});
test('a stack moves as far as its slowest piece, then splits so the rest can go on', () => {
  const g = board(['A#########B']), a = g.add('army', 0, 1, 0), t = g.add('tank', 0, 1, 0), c = g.add('apc', 0, 1, 0), L = [a, t, c];
  assert.equal(g.stepStack(L, 2, 0).act, 'move'); assert.ok(L.every((v) => v.x === 2 && v.on == null)); assert.equal(g.stepStack(L, 3, 0).act, null); assert.equal(g.stepStack([t, c], 3, 0).act, 'move'); assert.equal(a.x, 2); assert.equal(t.x, 3);
  const h = board(['A#########B']), M = ['army', 'tank'].map((k) => h.add(k, 0, 1, 0)); assert.equal(h.march(M, 4, 0), null); assert.ok(M.every((v) => v.x === 2)); h.run(M[1]); assert.equal(M[1].x, 2, 'the tank waits');
  for (let i = 0; i < 2; i++) { day(h); for (const v of M) if (v.order) h.run(v); assert.ok(M.every((v) => v.x === 3 + i)); } assert.ok(M.every((v) => v.order === null));
});
test('against an enemy only one piece of a stack goes in; ships cannot stack at sea', () => {
  const g = board(['A####B']), L = [g.add('tank', 0, 1, 0), g.add('army', 0, 1, 0)], e = g.add('army', 1, 2, 0); g.spot(e); const r = g.stepStack(L, 2, 0); assert.equal(r.by, L[0]); assert.equal(L[1].x, 1); assert.equal(L[1].moves, 1);
  const h = board(['A..B']), S = [0, 1].map(() => h.add('destroyer', 0, 0, 0)); assert.equal(h.stepStack(S, 1, 0).act, null); assert.equal(h.stepStack([S[0]], 1, 0).act, 'move');
});
test('high ground and forest block the view, and troops in a forest go unseen', () => {
  const g = board(['A########B', '##########', '##########']), at = (x, y) => g.cell(x, y), sees = (x, y, t) => { const u = g.add(t, 0, x, y), v = new Set(g.view(x, y, u)); g.kill(u); g.views.clear(); return (a, b) => v.has(at(a, b)); };
  assert.ok(sees(3, 1, 'army')(5, 1)); assert.ok(!sees(3, 1, 'army')(6, 1)); g.high[at(4, 1)] = 1; assert.ok(sees(3, 1, 'army')(4, 1)); assert.ok(!sees(3, 1, 'army')(5, 1)); assert.ok(sees(3, 1, 'fighter')(5, 1)); assert.ok(sees(4, 1, 'army')(7, 1), 'farther from a hill');
  g.high.fill(0); g.wood[at(4, 1)] = g.wood[at(5, 1)] = 1; g.views.clear(); assert.ok(sees(3, 1, 'army')(4, 1)); assert.ok(!sees(3, 1, 'army')(5, 1));
  const a = g.add('army', 0, 3, 1), e = g.add('army', 1, 4, 1); g.sightings(a); g.sightings(e); assert.ok(!g.visible(0, e)); assert.ok(g.visible(1, a)); assert.equal(g.step(a, 4, 1).act, 'attack', 'walking in finds it'); assert.ok(g.visible(0, e) || !g.units.has(e.id));
  const h = board(['A########B', '##########']); h.wood[h.cell(5, 0)] = 1; h.views.clear(); const s = h.add('army', 0, 3, 0), q = h.add('army', 1, 5, 0); h.fire(s, 5, 0); assert.ok(h.visible(0, q), 'a drone overhead sees it');
  const k = board(['A########B', '##########']); k.wood[k.cell(5, 0)] = 1; const v = k.add('army', 0, 4, 0), w = k.add('artillery', 1, 5, 0); k.sightings(v); assert.ok(!k.visible(0, w)); k.spot(v); k.fire(w, 4, 0); assert.ok(k.visible(0, w), 'firing gives it away');
});
test('attacks from high ground or forest are stronger, uphill or into forest weaker', () => {
  const g = board(['A########B']), a = g.add('army', 0, 3, 0), b = g.add('army', 1, 4, 0), o = () => g.odds(a, b); assert.equal(o(), 0.5); g.high[3] = 1; assert.ok(o() > 0.58); g.high[4] = 2; assert.ok(o() < 0.42); g.high.fill(0); g.wood[4] = 1; assert.ok(o() < 0.42); g.wood[3] = 1; assert.equal(o(), 0.5); g.wood[4] = 0; assert.ok(o() > 0.58);
});
test('tanks fire two sectors with a clear view; infantry and APCs reach only one', () => {
  const g = board(['A########B', '##########']), t = g.add('tank', 0, 3, 0), c = g.add('apc', 0, 3, 0), i = g.add('army', 0, 3, 0), e = g.add('army', 1, 5, 0); g.sightings(t); assert.ok(g.visible(0, e));
  assert.equal(g.probe(t, 5, 0).act, 'gun'); assert.equal(g.probe(c, 5, 0).act, null); assert.equal(g.probe(i, 5, 0).act, null); g.wood[4] = 1; g.views.clear(); assert.equal(g.probe(t, 5, 0).act, null); g.wood[4] = 0; g.views.clear(); g.step(t, 5, 0); assert.equal(t.attacks, 1); assert.equal(t.hp, 3); assert.equal(t.x, 3);
  let hurt = 0; for (let s = 0; s < 200; s++) { const h = board(['A########B', '##########']), p = h.add('tank', 0, 3, 0), q = h.add('tank', 1, 5, 0); h.rng = new RNG(s * 13); h.spot(q); h.step(p, 5, 0); hurt += p.hp < 3; } assert.ok(hurt > 60 && hurt < 140, 'another tank shoots back');
});
test('aircraft burn fuel, refuel at base, and crash when dry', () => {
  const g = board(['A' + '.'.repeat(28) + 'B']), f = g.add('fighter', 0, 0, 0);
  for (let x = 1; x <= 10; x++) g.step(f, x, 0); assert.equal(f.fuel, 10); for (let x = 9; x >= 0; x--) g.step(f, x, 0); assert.equal(f.fuel, 20);
  f.moves = 20; for (let x = 1; x <= 20; x++) g.step(f, x, 0); g.endTurn(); assert.ok(!g.units.has(f.id));
});
test('fighters land on carriers and travel with them', () => {
  const g = board(['A......B']), c = g.add('carrier', 0, 3, 0), f = g.add('fighter', 0, 2, 0); f.fuel = 1;
  g.step(f, 3, 0); assert.equal(f.on, c.id); assert.equal(f.fuel, 20); g.step(c, 4, 0); assert.equal(f.x, 4);
});
test('submarines are hidden from all but destroyers', () => {
  const g = board(['A.......B', '.........']), s = g.add('submarine', 1, 4, 0), b = g.add('battleship', 0, 3, 0);
  g.sightings(b); assert.equal(g.visible(0, s), false); const d = g.add('destroyer', 0, 3, 1); g.sightings(d); assert.equal(g.visible(0, s), true);
});
test('running into an unseen submarine is a battle', () => {
  const g = board(['A.......B']), s = g.add('submarine', 1, 4, 0), b = g.add('battleship', 0, 3, 0); g.sightings(b);
  assert.equal(g.probe(b, 4, 0).act, 'move'); assert.equal(g.step(b, 4, 0).act, 'attack'); assert.ok(g.visible(0, s) || !g.units.has(s.id));
});
test('a sighted army stays in view for two more days', () => {
  const g = board(['A####' + '#'.repeat(20) + 'B']), a = g.add('army', 0, 3, 0), e = g.add('army', 1, 4, 0); g.sightings(a); g.kill(a);
  assert.ok(g.visible(0, e)); day(g); assert.ok(g.visible(0, e)); day(g); assert.ok(g.visible(0, e)); day(g); assert.ok(!g.visible(0, e));
});
test('a bomber razes a city, its garrison and itself', () => {
  const g = board(['A##B#B']), b = g.add('bomber', 0, 2, 0, { blast: 0 }); g.add('army', 1, 3, 0); g.sightings(b); g.step(b, 3, 0);
  assert.equal(g.cities[1].owner, -1); assert.equal(g.force(1).length, 0); assert.equal(g.force(0).length, 0);
});
test('a nuclear bomb destroys the sector and closes it and the land around it for good', () => {
  const g = board(['A######.', '####n###', '######B#', '########']), c = g.cities.find((q) => q.x === 4), n = g.add('nuke', 0, 2, 1), e = g.add('army', 1, 3, 2); g.own(c, 1); g.setProduction(c, 'army'); g.add('tank', 1, 4, 1); n.x === 2 && g.step(n, 3, 1); g.look(0, 3, 1);
  assert.equal(g.step(n, 4, 1).act, 'bomb'); assert.equal(g.city(4, 1), null); assert.ok(c.ruin); assert.equal(g.here(4, 1).length, 0); assert.ok(!g.units.has(n.id)); assert.equal(g.dead.reduce((a, b) => a + b, 0), 9); assert.equal(g.cities.filter((q) => q.owner === 1).length, 1);
  assert.ok(!g.units.has(e.id), 'nothing on the ground survives in the ring'); const a = g.add('army', 0, 2, 1), b = g.add('army', 0, 2, 1), c2 = g.add('apc', 0, 2, 1), f = g.add('fighter', 0, 2, 1); g.embark(b, c2); g.sides[0].seen.fill(1);
  assert.equal(g.step(f, 3, 0).act, 'move'); assert.ok(g.units.has(f.id), 'aircraft fly over'); g.cities.forEach((q) => { if (!q.ruin) g.sides[0].known[q.id] = q.owner; }); a.order = { k: 'goto', x: 5, y: 3 }; for (let i = 0; i < 9 && a.order; i++) { g.run(a); day(g); } assert.deepEqual([a.x, a.y], [5, 3], 'marches go round'); const w = g.add('army', 0, 2, 1); w.order = { k: 'goto', x: 3, y: 1 }; g.run(w); assert.ok(g.units.has(w.id), 'never by an order from afar'); c2.moves = 2;
  assert.ok(g.probe(c2, 3, 1).doom); g.step(c2, 3, 1); assert.ok(!g.units.has(c2.id) && !g.units.has(b.id), 'going in is fatal, passengers too'); const [, t] = lift(g, 3, 1, 'tank'); assert.equal(g.aimDrop(t, 4, 1).act, null);
  const h = board(['A######B', '########', '########']), z = h.add('nuke', 0, 3, 1); h.high[h.cell(4, 1)] = 2; h.wood.fill(1); h.bomb(z, 4, 1); assert.equal(h.wood[h.cell(4, 1)], 0, 'woods burn'); assert.equal(h.wood[h.cell(5, 2)], 0); assert.equal(h.wood[h.cell(1, 1)], 1); assert.equal(h.high[h.cell(4, 1)], 2, 'hills stay');
  const twin = Game.load(JSON.parse(JSON.stringify(g))); assert.equal(twin.city(4, 1), null); assert.equal(JSON.stringify(twin), JSON.stringify(g)); assert.equal(twin.level, 8, 'the difficulty is saved, not the hills'); assert.ok(UNITS.nuke.cost >= 3 * UNITS.bomber.cost);
});
test('bombers cost more and hit wider every hundred days', () => { const g = board(['A##B']); g.day = 302; assert.equal(g.costNow('bomber'), 35); assert.equal(g.blastNow(), 3); });
test('a damaged piece that ends its day in a city is laid up two days, then as good as new', () => {
  const g = board(['A...B', '#####']), b = g.add('battleship', 0, 0, 0), k = g.add('tank', 0, 2, 1), w = g.add('tank', 0, 0, 0); b.hp = 5; k.hp = 1; w.hp = 2;
  day(g); assert.equal(b.hp, 5); assert.equal(b.moves, 0); assert.equal(b.attacks, 0); assert.ok(!g.needsOrders(b)); assert.equal(k.moves, 1, 'crippled, but not in a city'); assert.equal(k.fix, undefined);
  const t = g.add('transport', 0, 0, 0); assert.ok(!g.hasRoom(t, w), 'not aboard while under repair'); const h = Game.load(JSON.parse(JSON.stringify(g)));
  day(g); assert.equal(b.moves, 0); g.drain(); day(g); assert.equal(b.hp, 15); assert.equal(b.moves, 3); assert.equal(w.hp, 3); assert.equal(b.fix, undefined); assert.equal(g.drain().filter((e) => e.t === 'repaired').length, 2); assert.equal(k.hp, 1);
  day(h); day(h); assert.equal(h.units.get(b.id).hp, 15, 'through a save'); day(g); assert.equal(b.moves, 3, 'and only once');
});
test('taking the last city wins', () => {
  for (let s = 0; ; s++) { const g = board(['A#B']), a = g.add('army', 0, 1, 0); g.rng = new RNG(s); g.step(a, 2, 0); if (g.cities[1].owner === 0) { assert.equal(g.over.winner, 0); assert.equal(g.outcome().how, 'conquest'); break; } }
});
test('goto carries out a march over several days', () => { const g = board(['A########', '#######.B']), a = g.add('army', 0, 0, 0); a.order = { k: 'goto', x: 3, y: 0 }; for (let i = 0; i < 3; i++) { g.run(a); day(g); } assert.equal(a.x, 3); assert.equal(a.order, null); });

test('aircraft told to explore always get home', () => {
  for (const type of ['fighter', 'bomber']) {
    const g = Game.create({ seed: 21, size: 'moon' }), c = g.mine(0)[0], f = g.add(type, 0, c.x, c.y);
    for (let i = 0; i < 40; i++) { f.order = { k: 'explore' }; g.run(f); g.endTurn(); g.startTurn(); g.endTurn(); g.startTurn(); assert.ok(g.units.has(f.id), `${type} lost on day ${g.day}`); }
    assert.ok(g.sides[0].seen.reduce((a, b) => a + b, 0) > 200);
  }
});

test('artillery, fighters and bombers can attack a sector they cannot see into', () => {
  const set = (type, x) => { const g = board(['A########B', '##########']); g.wood[g.cell(5, 0)] = 1; const u = g.add(type, 0, x, 0), e = g.add('tank', 1, 5, 0); g.drain(); return { g, u, e }; };
  let hits = 0; for (let s = 0; s < 200; s++) { const { g, u, e } = set('artillery', 2); g.rng = new RNG(s * 31 + 3); assert.equal(g.aim(u, 5, 0).act, null, 'not in sight'); assert.equal(g.strike(u, 5, 0).act, 'shell'); hits += e.hp < 3; assert.ok(g.visible(0, e), 'fire reveals it'); } assert.ok(hits > 30 && hits < 130, `${hits}`);
  { const { g, u } = set('artillery', 2); assert.equal(g.strike(u, 4, 1).result, 'missed'); assert.equal(u.attacks, 1, 'spent on nothing'); const ev = g.drain().find((q) => q.t === 'shot'); assert.equal(ev.foe, null); g.strike(u, 4, 1); assert.equal(g.strike(u, 4, 1).act, null); assert.equal(set('artillery', 0).g.aimStrike(u, 9, 0).act, null); }
  { const { g, u, e } = set('bomber', 4); assert.ok(!g.visible(0, e)); g.strike(u, 5, 0); assert.ok(!g.units.has(e.id) && !g.units.has(u.id)); }
  { const { g, u, e } = set('fighter', 4), n = u.fuel; assert.equal(g.aimStrike(u, 7, 0).act, null); g.strike(u, 5, 0); assert.ok(g.visible(0, e)); assert.equal(u.fuel, n - 1); g.add('army', 0, 3, 0); assert.equal(g.aimStrike(u, 3, 0).act, null, 'not on your own'); }
  assert.equal(set('tank', 4).g.aimStrike(set('tank', 4).u, 5, 0).act, null);
});
test('enemy cities shoot at aircraft beside them, once a day each', () => {
  for (const type of ['fighter', 'bomber', 'airlift', 'nuke']) {
    guns(true); let lost = 0; for (let s = 0; s < 500; s++) { const g = board(['A####B', '######']), u = g.add(type, 0, 3, 0); g.rng = new RNG(s * 91 + 7); g.step(u, 4, 0); lost += !g.units.has(u.id); } assert.ok(Math.abs(lost / 500 - FLAK[type]) < 0.06, `${type} ${lost}`);
    guns(1e-9); const g = board(['A####B', '######']), u = g.add(type, 0, 3, 0), shots = () => g.drain().filter((e) => e.t === 'flak').length; g.step(u, 4, 0); assert.equal(shots(), 1); g.step(u, 4, 1); assert.equal(shots(), 0, 'one try a day'); day(g); g.drain(); g.step(u, 4, 0); assert.equal(shots(), 1);
  }
  guns(1); const g = board(['A####B', '#n####']), b = g.add('bomber', 0, 4, 0), t = g.add('tank', 1, 5, 0); g.step(b, 5, 0); assert.ok(!g.units.has(b.id) && g.units.has(t.id), 'shot down before it bombs'); assert.equal(g.cities[2] ? g.cities.find((c) => c.name === 'B').owner : 1, 1);
  const f = g.add('fighter', 0, 2, 0); g.step(f, 1, 0); assert.ok(g.units.has(f.id), 'neutral cities have no guns, nor do your own fire on you');
  const [plane, v] = lift(g, 4, 0, 'apc+'); assert.equal(g.drop(v, 5, 0).result, 'lost'); assert.ok(!g.units.has(plane.id) && !g.units.has(v.id)); const a = g.add('tank', 0, 3, 0); g.step(a, 4, 0); assert.ok(g.units.has(a.id), 'only aircraft'); guns(false);
});
test('whole games: nothing breaks, and a saved game replays the same', () => {
  guns(true);
  for (const world of ['temperate', 'ocean', 'arid']) {
    let g = Game.create({ seed: 99, size: 'moon', world, level: 8 });
    for (let i = 0; i < 120 && !g.over; i++) {
      playTurn(g); g.endTurn();
      for (const u of g.units.values()) {
        assert.ok(g.here(u.x, u.y).includes(u) && u.hp > 0);
        const land = g.isLand(u.x, u.y), c = g.city(u.x, u.y), dom = UNITS[u.type].domain;
        if (dom === 'sea') assert.ok(!land || c?.port, 'ship ashore');
        if (dom === 'land') { assert.ok(u.on != null || !g.dead[g.cell(u.x, u.y)], 'alive in the wasteland'); let v = u; while (v.on != null) { v = g.units.get(v.on); assert.ok(v && v.x === u.x && v.y === u.y, 'left behind by its carrier'); } assert.ok(land || v.type === 'transport' || v.type === 'airlift', 'troops swimming'); if (UNITS[u.type].cap) assert.ok(g.used(u) <= UNITS[u.type].cap, 'overloaded'); };
        if (c) assert.equal(c.owner, u.side, 'enemy inside a city');
      }
      g.at.forEach((a, i) => { if (!g.land[i]) assert.ok(a.filter((u) => UNITS[u.type].domain === 'sea').length < 2, 'two ships in a sector'); assert.ok(new Set(a.map((u) => u.side)).size < 2, 'both sides in one sector'); });
    }
    const twin = Game.load(JSON.parse(JSON.stringify(g)));
    for (let i = 0; i < 10 && !g.over; i++) for (const q of [g, twin]) { playTurn(q); q.endTurn(); }
    assert.equal(JSON.stringify(twin), JSON.stringify(g));
  }
});

test('every action the stage queues has an animation to play it', async () => {
  const { readFileSync } = await import('node:fs'); const src = readFileSync(new URL('../web/js/gfx/stage.js', import.meta.url), 'utf8');
  for (const k of ['go', 'fight', 'storm', 'bomb', 'gun', 'drop', 'shell', 'sting', 'strafe', 'flak', 'die']) assert.equal(src.split(`if (q.k === '${k}') {`).length, 2, k);
});

test('an airlifter carries infantry on foot, empty APCs, tanks and artillery in any mix', () => {
  for (const [kinds, fits] of [[['army', 'army', 'army', 'army'], true], [['army', 'army', 'army', 'army', 'army'], false], [['apc', 'army', 'army'], true], [['tank', 'army', 'army'], true], [['artillery', 'apc'], true], [['tank', 'apc', 'army'], false]]) {
    const g = board(['A####B']), u = g.add('airlift', 0, 0, 0); assert.equal(kinds.map((k) => g.embark(g.add(k, 0, 0, 0), u)).every(Boolean), fits, kinds.join());
  }
  const g = board(['A..#####B']), [, a] = lift(g, 3, 0, 'army'); assert.equal(g.drop(a, 4, 0).result, 'landed'); assert.equal(a.x, 4); assert.equal(a.on, null); assert.equal(a.moves, 0);
});
test('infantry dropped on foot storms a city and is spent, taken or not', () => {
  for (const owner of [1, -1]) {
    let won = 0; for (let s = 0; s < 300; s++) { const g = board(['A####B#B', '########']), [u, a] = lift(g, 4, 0, 'army'); if (owner < 0) g.own(g.cities[1], -1); g.rng = new RNG(s * 59); g.look(0, 5, 0); const r = g.drop(a, 5, 0); if (!g.units.has(u.id)) continue; assert.equal(r.act, 'drop'); assert.ok(!g.units.has(a.id)); if (g.cities[1].owner === 0) { won++; assert.equal(r.result, 'taken'); } else assert.equal(r.result, 'held'); }
    assert.ok(won > 150 && won < 210, `six in ten: ${won} of 300`);
  }
});

test('airlifters take infantry aboard only in one of their own cities, port or not', () => {
  const g = board(['A####B##', '########']), at = (x, y) => { const u = g.add('airlift', 0, x, y), a = g.add('army', 0, x, y), r = g.embark(a, u); u.order = { k: 'load' }; g.run(u); const n = g.cargo(u).length; g.kill(a); g.kill(u); return [r, n]; };
  assert.deepEqual(at(2, 0), [false, 0], 'open ground'); assert.deepEqual(at(0, 0), [true, 1], 'own city'); g.cities[0].port = false; assert.deepEqual(at(0, 0), [true, 1], 'own city, no port'); g.own(g.cities[1], -1); assert.deepEqual(at(5, 0), [false, 0], 'neutral city');
});

/** A board with a climate, on a day when its weather is or is not blowing. */
const clime = (rows, world, on) => { const g = board(rows); Object.assign(g, { world, climate: true }); while (g.spell() && g.spell().on !== on) g.day++; g.views.clear(); return g; };
test('weather comes in spells of three or four days, about every two weeks, the same for both sides', () => {
  for (const world of ['temperate', 'ocean', 'ice']) for (let seed = 1; seed < 40; seed++) {
    const g = Game.create({ seed, size: 'moon', world }), D = Array.from({ length: 280 }, (_, i) => g.spell(i + 1)); assert.ok(!D.slice(0, 3).some((s) => s.on)); const runs = D.map((s) => (s.on ? 'x' : ' ')).join('').trim().split(/ +/); assert.ok(runs.length >= 19, runs.length); assert.ok(runs.slice(0, -1).every((r) => r.length === 3 || r.length === 4), runs.join());
    D.forEach((s, i) => { if (s.on && s.left > 1) assert.equal(D[i + 1]?.left ?? s.left - 1, s.left - 1); if (!s.on && s.until === 1 && D[i + 1]) assert.ok(D[i + 1].on); });
  }
  assert.equal(Game.create({ seed: 3, size: 'moon', world: 'arid' }).spell(), null);
});
test('rain slows vehicles, gales slow ships, desert heat costs fuel', () => {
  const m = (world, on, k) => { const g = clime(['A##..', '#####', '##B..'], world, on); return g.maxMoves(g.add(k, 0, 1, 1)); };
  for (const [k, dry, wet] of [['tank', 2, 1], ['apc', 2, 1], ['army', 1, 1], ['artillery', 1, 1], ['fighter', 20, 20]]) { assert.equal(m('temperate', false, k), dry); assert.equal(m('temperate', true, k), wet, k); }
  for (const [k, calm, gale] of [['destroyer', 4, 2], ['transport', 3, 2], ['submarine', 2, 1], ['tank', 2, 2]]) { assert.equal(m('ocean', false, k), calm); assert.equal(m('ocean', true, k), gale, k); }
  const g = clime(['A######', '#######', '######B'], 'arid'), f = g.add('fighter', 0, 1, 0), b = g.add('bomber', 0, 1, 0); assert.deepEqual([f.fuel, b.fuel], [15, 23]); g.step(f, 0, 0); assert.equal(f.fuel, 15);
});
test('a blizzard takes a sector off everyone\'s sight', () => {
  const rows = ['A#######B', '#########', '#########'], see = (on) => { const g = clime(rows, 'ice', on), u = g.add('army', 0, 4, 1); return Math.max(...g.view(4, 1, u).map((k) => Math.abs(k % g.w - 4))); }; assert.equal(see(false), 2); assert.equal(see(true), 1);
});
test('ground forces cross pack ice; ships break into it and stop; a nuclear strike melts it', () => {
  const g = clime(['A##....', '###....', '###...B'], 'ice', false); for (const y of [0, 1, 2]) g.ice[g.cell(3, y)] = 1; for (const s of g.sides) s.seen.fill(1);
  const a = g.add('army', 0, 2, 1); assert.equal(g.probe(a, 3, 1).act, 'move'); g.step(a, 3, 1); a.moves = 1; assert.equal(g.probe(a, 4, 1).act, null, 'open water'); assert.ok(g.field(0, 'land', [[3, 0]])[g.cell(1, 1)] > 0);
  const d = g.add('destroyer', 0, 5, 0); g.step(d, 4, 0); assert.ok(d.moves > 0); g.step(d, 3, 0); assert.equal(d.moves, 0); assert.equal(d.x, 3);
  const s = g.add('submarine', 1, 3, 2); g.spot(s); a.moves = 1; assert.equal(g.probe(a, 3, 2).act, null, 'not under the ice'); g.kill(s);
  const back = Game.load(JSON.parse(JSON.stringify(g))); assert.deepEqual([...back.ice], [...g.ice]); assert.equal(back.climate, true);
  g.poison(3, 1); assert.ok(!g.units.has(a.id)); assert.equal(g.ice[g.cell(3, 1)], 0); assert.equal(g.dead[g.cell(3, 1)], 0); assert.equal(g.dead[g.cell(2, 1)], 1);
});
test('pack ice never closes a port, and saves from before climates have none', () => {
  let n = 0; for (let seed = 1; seed < 12; seed++) { const g = Game.create({ seed, world: 'ice' }); for (let i = 0; i < g.ice.length; i++) if (g.ice[i]) { n++; assert.equal(g.land[i], 0); const x = i % g.w, y = (i / g.w) | 0; assert.ok(!g.cities.some((c) => c.port && Math.max(Math.abs(c.x - x), Math.abs(c.y - y)) <= 1)); } } assert.ok(n > 500);
  const o = JSON.parse(JSON.stringify(Game.create({ seed: 4, world: 'ice' }))); delete o.climate; delete o.ice; const g = Game.load(o); assert.equal(g.spell(), null); assert.ok(!g.ice.some(Boolean)); assert.equal(g.fuelOf('fighter'), 20);
});
test('the war keeps its history, and its end lifts the fog', () => {
  const g = board(['A##B', '####']); g.history = [[1, 1, 1]]; for (let i = 0; i < 3; i++) { g.startTurn(); g.endTurn(); g.startTurn(); g.endTurn(); } assert.deepEqual(g.history.map((h) => h[0]), [1, 2, 3, 4]);
  assert.deepEqual(Game.load(JSON.parse(JSON.stringify(g))).history, g.history); const q = g.add('army', 1, 2, 1); g.surrender(1); g.reveal(); assert.ok(g.visible(0, q)); assert.ok(g.sides[0].seen.every(Boolean));
  const o = g.outcome(); assert.equal(o.winner, 0); assert.equal(o.how, 'surrender'); assert.equal(o.enemy.cities, 1); assert.equal(o.history.at(-1)[0], g.day); assert.equal(g.outcome().history.length, o.history.length);
  const old = JSON.parse(JSON.stringify(g)); delete old.history; assert.ok(Game.load(old).outcome().history.length === 1);
});
test('a game goes to a file and back, and a bad file is refused', () => {
  const g = Game.create({ seed: 9, world: 'ice', size: 'moon', planet: 'Tarsis' }); for (let i = 0; i < 70 && !g.over; i++) { playTurn(g); g.endTurn(); } if (g.side) { playTurn(g); g.endTurn(); } g.drain(); assert.ok(!g.over);
  const text = toFile(g), a = Game.load(fromFile(text)), b = Game.load(JSON.parse(JSON.stringify(g))); assert.equal(fileName(g), `Imperium Tarsis day ${g.day}.json`); assert.equal(JSON.stringify(a), JSON.stringify(g));
  for (let i = 0; i < 12; i++) for (const q of [a, b]) { playTurn(q); q.endTurn(); q.drain(); } assert.equal(JSON.stringify(a), JSON.stringify(b), 'and plays on the same');
  const bad = (f, why = /damaged/) => { const o = JSON.parse(text); f(o); assert.throws(() => fromFile(JSON.stringify(o)), why); };
  for (const s of ['', 'hello', 'null', '[]', '{}', '{"game":"other"}']) assert.throws(() => fromFile(s), /not an Imperium/); bad((o) => { o.v = 2; }, /newer/);
  bad((o) => { o.land = o.land.slice(1); }); bad((o) => { o.units[0].type = 'constructor'; }); bad((o) => { o.units[0].x = 999; }); bad((o) => { o.units[0].on = 987654; }); bad((o) => { o.units[0].on = o.units[0].id; }); bad((o) => { o.cities[0].name = 5; }); bad((o) => { o.sides.pop(); }); bad((o) => { o.day = '<b>'; }); bad((o) => { o.size = 'toString'; }); bad((o) => { o.units.push(o.units[0]); });
  const o = JSON.parse(text); o.planet = '<img src=x onerror="alert(1)">'; assert.ok(!/[<>"]/.test(fromFile(JSON.stringify(o)).planet));
});
