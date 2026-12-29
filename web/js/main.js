// Imperium. Joins the rules (engine/), the picture (gfx/) and the panels.
import { Game, UNITS, dist } from './engine/game.js';
import { playTurn, wantsToYield } from './engine/ai.js';
import { fileName, toFile, fromFile } from './engine/savefile.js';
import { Stage } from './gfx/stage.js';
import { Markers } from './gfx/markers.js';
import { PALETTES } from './gfx/shared.js';
import { Sound } from './audio.js';
import * as UI from './ui.js';

const $ = (s) => document.querySelector(s), SAVE = 'imperium.save', PREFS = 'imperium.prefs';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const set = { grid: true, auto: false, quality: 'medium', hours: 'hours', fx: 0.8, amb: 0.6, muted: false, ...read(PREFS) }, keep = () => { try { localStorage.setItem(PREFS, JSON.stringify(set)); } catch { /* private window */ } };
const NAMES = ['Tarsis', 'Ophir Minor', 'Vesper', 'Kaldris', 'Aurelia', 'Nerith', 'Corvane', 'Halcyon', 'Bellatrix IV', 'Sundara', 'Oriel', 'Tethys Reach', 'Maravel', 'Iskander'];
const setup = { world: 'temperate', size: 'planet', level: 8, planet: NAMES[Math.floor(Math.random() * NAMES.length)] };

const stage = new Stage($('#world'), set.quality), marks = (stage.hours = set.hours, new Markers($('#marks'), stage));
const sound = (stage.sound = new Sound()); sound.vol = { fx: set.fx, amb: set.amb }; sound.muted = set.muted;
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => sound.wake(), true);
document.addEventListener('visibilitychange', () => { if (sound.c) document.hidden ? sound.c.suspend() : sound.c.resume(); });
const here = (e) => stage.earshot(stage.X(e.x), stage.Z(e.y));
/** One cue for each kind of news, however much there is of it. */
function cue(events) {
  const first = (f) => events.find(f), a = first((e) => e.t === 'capture' && e.side === 0 && e.won), b = first((e) => e.t === 'capture' && e.side === 1 && e.was === 0 && e.won), s = first((e) => e.t === 'spotted' && e.by === 0 && !events.some((q) => q.t === 'die' && q.id === e.id)), r = first((e) => e.t === 'built' && e.side === 0);
  if (b) sound.play('fallen', { gain: 0.55 }, { delay: 1.1 }); else if (a) sound.play('taken', { gain: 0.55 }, { delay: 1 }); else if (s) sound.play('spotted', { gain: 0.6 }); else if (r) sound.play('ready', { gain: 0.5 });
  const t = first((e) => e.t === 'move' && e.side === 0 && e.type === 'transport' && g.city(e.fx, e.fy)); if (t) sound.play('horn', here({ x: t.fx, y: t.fy }));
}
let g = null, demo = false, busy = false, warned = '', offered = false;
const ui = { cur: null, sel: null, hover: null, moves: [], lines: [], mode: null, team: new Set(), enemy: false, waiting: 0 };
const NEAR = { h: [-1, 0], l: [1, 0], k: [0, -1], j: [0, 1], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1], 4: [-1, 0], 6: [1, 0], 8: [0, -1], 2: [0, 1], 7: [-1, -1], 9: [1, -1], 1: [-1, 1], 3: [1, 1] };

/** The pieces that move together: the current one, and any stacked with it. */
const team = () => { const u = ui.cur; return u ? [u, ...g.here(u.x, u.y).filter((v) => v !== u && v.side === 0 && v.on == null && u.on == null && ui.team.has(v.id) && v.moves > 0)] : []; };
// ---- keeping the panels true --------------------------------------------------------------------
function refresh() {
  if (!g || demo) return;
  const wait = g.force(0).filter((u) => g.needsOrders(u)); ui.waiting = wait.length;
  ui.moves = []; const u = ui.cur; if (u && g.units.has(u.id)) ui.team = new Set(team().map((v) => v.id));
  if (u && g.units.has(u.id) && !ui.mode) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { if (!a && !b) continue; const p = g.probeStack(team(), u.x + a, u.y + b); if (p.act) ui.moves.push({ x: u.x + a, y: u.y + b, act: p.act, hot: p.hot || p.doom }); }
  if (u && ui.mode === 'strike') for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) { const p = g.aimStrike(u, u.x + a, u.y + b); if (p.act) ui.moves.push({ x: u.x + a, y: u.y + b, act: p.act }); }
  if (u && ui.mode === 'drop') for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const p = g.cargo(u).map((v) => g.aimDrop(v, u.x + a, u.y + b)).find((q) => q.act); if (p) ui.moves.push({ x: u.x + a, y: u.y + b, act: 'drop', hot: p.hot }); }
  if (u && g.units.has(u.id) && (ui.mode === 'drone' || ((UNITS[u.type].range || UNITS[u.type].reach) && !ui.mode))) { const R = 4; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const x = u.x + a, y = u.y + b, p = g.aim(u, x, y); if (p.act && !ui.moves.some((m) => m.x === x && m.y === y)) ui.moves.push({ x, y, act: p.act }); } }
  drawLines(); UI.drawTop(g, set); UI.drawBar(g, ui, set); UI.drawSector(g, ui); mapDirty = true;
}
let mapDirty = true;
function drawLines(to = null) {
  ui.lines = []; const from = ui.mode?.startsWith('rally') ? ui.sel : ui.cur; if (to && from) ui.lines.push({ pts: [[from.x, from.y], [to.x, to.y]], tone: ui.mode?.startsWith('rally') ? '#7fd4ff' : '#ffcf4a' });
  const focus = ui.cur?.order ? [ui.cur] : ui.sel ? g.here(ui.sel.x, ui.sel.y).filter((u) => u.side === 0 && u.order) : [];
  for (const u of focus) { const o = u.order; if (o.k === 'goto') ui.lines.push({ pts: [[u.x, u.y], [o.x, o.y]], tone: '#ffe3a1' }); if (o.k === 'patrol') ui.lines.push({ pts: [[o.ax, o.ay], [o.bx, o.by]], tone: '#a7e8b0' }); }
  const c = ui.sel && g.city(ui.sel.x, ui.sel.y); if (c?.owner === 0) for (const r of [c.rally.army, c.rally.air]) if (r) ui.lines.push({ pts: [[c.x, c.y], [r.x, r.y]], tone: '#7fd4ff' });
}

/** What came of every attack this side made, suffered or saw. */
function outcomes(events) {
  const out = [], N = (t) => UNITS[t].name.toLowerCase(), S = (t) => UNITS[t].name, count = (L) => Object.entries(L.reduce((o, t) => ({ ...o, [t]: (o[t] || 0) + 1 }), {})).map(([t, n]) => `${n} ${n > 1 && t !== 'army' ? UNITS[t].plural.toLowerCase() : N(t)}`).join(', ');
  const place = (x, y) => { const c = g.cities.find((q) => q.x === x && q.y === y); return c ? ` at ${c.name}` : ''; }, shots = new Map();
  events.forEach((e, i) => {
    const us = e.side === 0, add = (icon, title, text, tone) => out.push({ icon, title, text, tone, x: e.x, y: e.y });
    if (e.t === 'fight') {
      const me = us ? e.type : e.foeType, them = us ? e.foeType : e.type, [mine, theirs] = us ? e.hurt : [e.hurt[1], e.hurt[0]], won = e.result !== 'draw' && (e.result === 'won') === us, text = `${us ? `Your ${N(me)} attacked` : `Enemy ${N(them)} attacked your ${N(me)}`}${place(e.x, e.y)}. `;
      if (e.result === 'draw') add(me, us ? 'Attack driven off' : 'Attack beaten back', `${text}You lost ${mine} strength, the enemy ${theirs}.`, '');
      else if (won) add(me, `Enemy ${N(them)} destroyed`, `${text}${mine ? `It cost ${mine} strength.` : 'It cost you nothing.'}`, 'good');
      else add(me, `Your ${N(me)} was destroyed`, `${text}The enemy lost ${theirs} strength.`, 'bad');
    }
    if (e.t === 'shot') { const k = [e.id, e.x, e.y, e.how, e.foe].join(); let s = shots.get(k); if (!s) { shots.set(k, (s = { e, hits: 0, n: 0, killed: false })); out.push(s); } s.n++; s.hits += e.hit; s.killed ||= e.killed; }
    if (e.t === 'capture' && (us || e.was === 0)) { const c = g.cities[e.city].name; if (us) add('army', e.won ? `${c} taken` : `Assault on ${c} failed`, e.won ? 'The infantry stays as its garrison.' : 'The infantry was lost.', e.won ? 'good' : 'bad'); else add('army', e.won ? `${c} has fallen` : `${c} held`, e.won ? 'Enemy infantry took the city.' : 'An enemy assault was beaten off.', e.won ? 'bad' : 'good'); }
    if (e.t === 'weather' && !e.soon) out.push({ act: 'climate', title: e.on ? e.name : `The ${e.name.toLowerCase()} has passed`, text: e.on ? `${e.effect} It should last ${UI.plural(e.left, 'day')}.` : 'Everything moves and sees as usual again.', tone: '' });
    if (e.t === 'flak' && e.hit) add(e.type, us ? `Your ${N(e.type)} was shot down` : `Enemy ${N(e.type)} shot down`, `The guns of ${g.cities[e.city].name} brought it down.`, us ? 'bad' : 'good');
    if (e.t === 'bomb') {
      const dead = [[], []], razed = []; for (const q of events.slice(i + 1)) { if (['move', 'fight', 'shot', 'capture', 'bomb', 'drop', 'flak', 'built'].includes(q.t)) break; if (q.t === 'die' && q.id !== e.id) dead[q.side].push(q.type); if (q.t === 'razed') razed.push(q); }
      const hurt = dead[0].length || razed.some((q) => q.was === 0); if (!us && !hurt && !stage.sight?.[g.cell(e.x, e.y)]) return;
      const names = razed.map((q) => g.cities[q.city].name).join(', '), lost = [dead[1].length && `Enemy losses: ${count(dead[1])}.`, dead[0].length && `Your losses: ${count(dead[0])}.`].filter(Boolean).join(' ') || 'No pieces were destroyed.';
      add(e.nuke ? 'nuke' : 'bomber', e.nuke ? `${us ? 'Nuclear' : 'Enemy nuclear'} strike${names ? ` on ${names}` : ''}` : names ? `${names} bombed` : us ? 'Sector bombed' : 'Enemy bombing', `${lost} ${e.nuke ? 'The land around is wasteland.' : razed.length ? 'The city is nobody\'s now, and open to capture.' : ''}`, us && !dead[0].length ? 'good' : hurt ? 'bad' : '');
    }
  });
  return out.map((s) => {
    if (!s.e) return s; const { e, hits, n } = s, us = e.side === 0, by = { shell: 'artillery', drone: 'drones', strafe: 'fighter', gun: N(e.type), drop: N(e.type) }[e.how], who = `${us ? 'Your' : 'Enemy'} ${by}`, foe = e.foe != null && `${us ? 'Enemy' : 'Your'} ${N(e.foeType)}`, at = place(e.x, e.y), base = { icon: e.type, x: e.x, y: e.y };
    if (!foe && e.city == null) return { ...base, title: 'Nothing was there', text: `${who} attacked the sector and hit nothing.`, tone: '' };
    if (!foe) return { ...base, title: hits ? `Production set back${at}` : `No effect${at}`, text: `${who} struck the city. Nothing was defending it.`, tone: hits ? (us ? 'good' : 'bad') : '' };
    return { ...base, title: s.killed ? `${foe} destroyed` : hits ? `${foe} hit` : `${who} missed`, text: `${who} fired on ${us ? 'an enemy' : 'your'} ${N(e.foeType)}${at}: ${hits} of ${UI.plural(n, 'shot')} hit.`, tone: !hits ? '' : us ? 'good' : 'bad' };
  });
}
/** Show the results once the fighting has been seen, not before. */
async function announce(events) { const list = outcomes(events), of = g; if (!list.length) return; await settle(7000); if (events.some((e) => e.t === 'bomb')) await pause(events.some((e) => e.nuke) ? 3500 : 900); if (g === of) UI.results(list); }
/** Say what happened, from this side of the war. */
function tell(events, day = g.day) {
  const out = [], near = (x, y) => { let b = null, d = 9; for (const c of g.cities) { if (g.sides[0].known[c.id] === undefined) continue; const q = dist(x, y, c.x, c.y); if (q < d) { d = q; b = c; } } return b ? (d ? ` near ${b.name}` : ` at ${b.name}`) : ''; }, N = (t) => UNITS[t].name.toLowerCase();
  for (const e of events) {
    const at = near(e.x, e.y), add = (text, tone, more) => out.push({ text, tone, x: e.x, y: e.y, ...more });
    if (e.t === 'built' && e.side === 0) add(`${UNITS[e.type].name} ready${at}`, 'own');
    if (e.t === 'spotted' && e.by === 0 && !events.some((q) => q.t === 'die' && q.id === e.id) && !out.some((q) => q.id === e.id)) {
      // it may have gone on after it was seen: report where it is now, or the last place it was in sight
      const u = g.units.get(e.id), p = u && g.visible(0, u) ? u : events.findLast((q) => q.t === 'move' && q.id === e.id && q.seen) || e; add(`Enemy ${N(e.type)} sighted${near(p.x, p.y)}`, 'bad', { id: e.id, type: e.type, x: p.x, y: p.y });
    }
    if (e.t === 'fight') { const mine = e.side === 0, me = N(mine ? e.type : e.foeType), them = N(mine ? e.foeType : e.type), won = (e.result === 'won') === mine; add(e.result === 'draw' ? (mine ? `Enemy ${them} drove off your ${me}${at}` : `Your ${me} drove off an enemy ${them}${at}`) : won ? `Your ${me} destroyed an enemy ${them}${at}` : `Enemy ${them} destroyed your ${me}${at}`, e.result === 'draw' ? '' : won ? 'good' : 'bad'); }
    if (e.t === 'drone' && e.side === 0) add(`Drones over ${e.x}, ${e.y}${at}`, 'own');
    if (e.t === 'drop' && (e.side === 0 || stage.sight?.[g.cell(e.x, e.y)])) add(`${e.side ? 'Enemy' : 'Your'} ${N(e.type)} dropped${at}`, e.side ? 'bad' : 'own');
    if (e.t === 'bomb' && e.nuke) add(e.side ? `Enemy nuclear strike${at}` : `Nuclear strike${at}`, e.side ? 'bad' : 'own');
    if (e.t === 'fallout') add(`${e.side ? 'Enemy' : 'Your'} ${N(e.type)} died in the wasteland${at}`, e.side ? 'good' : 'bad');
    if (e.t === 'flak' && e.hit) add(`${e.side ? 'Enemy' : 'Your'} ${N(e.type)} shot down by ${g.cities[e.city].name}`, e.side ? 'good' : 'bad');
    if (e.t === 'shot') { const by = { shell: 'artillery', drone: 'drones', strafe: 'fighter', gun: N(e.type), drop: N(e.type) }[e.how], many = by === 'drones', us = e.side === 0, who = `${us ? 'Your' : 'Enemy'} ${by}`; add(!e.foe ? (e.city == null ? `${who} hit an empty sector${at}` : `${who} set back production${at}`) : e.killed ? `${who} destroyed ${us ? 'an enemy' : 'your'} ${N(e.foeType)}${at}` : e.hit ? `${who} hit ${us ? 'an enemy' : 'your'} ${N(e.foeType)}${at}` : `${who} missed ${us ? 'an enemy' : 'your'} ${N(e.foeType)}${at}`, !e.hit ? '' : us ? 'good' : 'bad'); }
    if (e.t === 'capture') { const c = g.cities[e.city].name; if (e.side === 0) add(e.won ? `${c} taken` : `Assault on ${c} failed`, e.won ? 'good' : 'bad'); else if (e.was === 0) add(e.won ? `${c} has fallen` : `${c} held against an assault`, e.won ? 'bad' : 'good'); }
    if (e.t === 'razed' && (e.was === 0 || stage.sight?.[g.cell(e.x, e.y)] || g.sides[0].known[e.city] !== undefined)) add(e.nuke ? `${g.cities[e.city].name} is gone, and the land around it with it` : `${g.cities[e.city].name} bombed to ruins`, e.was === 0 ? 'bad' : 'good');
    if (e.t === 'weather') add(e.soon ? `${e.name} expected tomorrow` : e.on ? `${e.name}: ${e.effect[0].toLowerCase()}${e.effect.slice(1, -1)}` : `The ${e.name.toLowerCase()} has passed`, e.on ? 'bad' : '', { act: 'climate' });
    if (e.t === 'repaired' && e.side === 0) add(`${UNITS[e.type].name} repaired${at}`, 'good');
    if (e.t === 'crash' && e.side === 0) add(`${UNITS[e.type].name} out of fuel, lost${at}`, 'bad');
  }
  if (out.length) UI.report(out, day); announce(events);
}
function flush() { const e = g.drain(); stage.play(e); tell(e); cue(e); return e; }
const save = () => { if (g && !demo && !g.over && !ui.enemy) try { localStorage.setItem(SAVE, JSON.stringify(g)); } catch { UI.toast('This browser will not store the save.', true); } };

/** The game as a file for the player to keep, move or share. */
function saveFile() {
  if (!g || demo || g.over) return; if (busy || ui.enemy) { UI.toast('Wait until the enemy has moved.', true); return; }
  const a = document.createElement('a'), link = URL.createObjectURL(new Blob([toFile(g)], { type: 'application/json' })); a.href = link; a.download = fileName(g); a.click(); setTimeout(() => URL.revokeObjectURL(link), 10000); UI.screen(''); refresh(); UI.toast(`Saved as ${a.download}`);
}
let incoming = null;
function pickFile() { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = () => i.files[0] && readFile(i.files[0]); i.click(); }
async function readFile(f) {
  try {
    if (f.size > 2e7) throw new Error('That is not an Imperium save.'); const o = fromFile(await f.text()); Game.load(structuredClone(o));
    const now = demo ? read(SAVE) : g.over ? null : g; if (!now) { openSave(o); return; }
    incoming = o; UI.replaceScreen(o, now, !demo && !busy);
  } catch (err) { console.warn(err); UI.toast(err instanceof TypeError || err instanceof RangeError ? 'This Imperium save is damaged and cannot be opened.' : err.message, true); }
}
function openSave(o) { load(() => Game.load(o)).then(save); }

// ---- the day ------------------------------------------------------------------------------------
function show(u, force = false) { if (force || !stage.inView(u.x, u.y)) stage.look(u.x, u.y); }
function take(u, look = true) { ui.list = false; ui.cur = u; ui.team = new Set(u ? [u.id] : []); ui.mode = null; warned = ''; if (u && look) show(u); refresh(); }
/** Step through the pieces waiting for orders, in the order the list shows them: 1 for the next, -1 for the one before. */
function cycle(by) {
  const all = UI.roster(g).flatMap((s) => s.units), n = all.length, at = all.indexOf(ui.cur); if (busy) return;
  for (let i = 1; i <= n; i++) { const u = all[((at < 0 && by < 0 ? 0 : at) + by * i + n * 2) % n]; if (u !== ui.cur && g.needsOrders(u)) { take(u); return; } }
}
function next(from = ui.cur) {
  const L = g.force(0).filter((u) => g.needsOrders(u)); if (!L.length) { take(null); if (set.auto && !busy && !g.over) setTimeout(() => { if (!ui.waiting && !ui.cur && !busy) endDay(); }, 500); return; }
  const o = from || L[0]; L.sort((a, b) => dist(a.x, a.y, o.x, o.y) - dist(b.x, b.y, o.x, o.y) || (a.on == null) - (b.on == null) || a.id - b.id); take(L[0]);
}
function morning() {
  g.startTurn(); const list = g.force(0).filter((u) => u.order && u.order.k !== 'sleep').sort((a, b) => (a.order.k === 'load') - (b.order.k === 'load'));
  for (const u of list) g.run(u);
  const e = flush(); ui.enemy = false; busy = false; save(); if (over()) return; captured(e); next();
}
/** A newly taken city asks what it should build. */
function captured(events) { const e = events.findLast((q) => q.t === 'capture' && q.side === 0 && q.won); if (e) { ui.sel = { x: e.x, y: e.y }; refresh(); } }
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function settle(max) { const t = performance.now(); await pause(60); while (stage.busy && performance.now() - t < max) await pause(50); }
async function endDay() {
  if (busy || g.over || demo) return; busy = true; ui.cur = null; ui.mode = null; ui.list = false; sound.play('day', { gain: 0.6 }); await settle(1500);
  g.endTurn(); flush(); ui.enemy = true; refresh(); if (over()) return; await pause(30);
  playTurn(g); const e = g.drain(), hit = e.find((q) => ['fight', 'capture', 'bomb', 'shot', 'drop', 'flak'].includes(q.t) && (q.t !== 'flak' || q.hit) && (q.side === 0 || q.t === 'flak' || q.t === 'shot' || (q.t === 'drop' && stage.sight[g.cell(q.x, q.y)]) || q.was === 0 || q.t === 'fight' || (q.t === 'bomb' && g.sides[0].seen[g.cell(q.x, q.y)])));
  if (hit) stage.look(hit.x, hit.y, Math.min(stage.goal.dist, 130)); stage.play(e); tell(e); cue(e); await settle(hit ? 4500 : 1400); if (e.some((q) => q.t === 'bomb' && q.nuke)) await pause(8000);
  g.endTurn(); flush(); if (over()) return;
  if (!offered && wantsToYield(g, 1)) { offered = true; morning(); UI.askScreen('The enemy asks for terms', 'Its last cities cannot hold. Accept its surrender and the planet is yours today, or fight on to the end.', 'Accept surrender', 'accept', 'Fight on'); return; }
  morning();
}
function over() {
  if (!g.over) return false; busy = true; Object.assign(ui, { enemy: false, cur: null, sel: null, mode: null, list: false }); refresh(); localStorage.removeItem(SAVE);
  const it = g; setTimeout(async () => {      // let the last blow land, then lift the fog and rise to see the whole planet
    await settle(6000); if (g !== it) return; g.reveal(); stage.clear = true; stage.refog(); Object.assign(stage.goal, { x: 0, z: 0, dist: stage.far(), yaw: 0, tilt: 0 }); refresh();
    sound.play(g.over.winner === 0 ? 'victory' : 'defeat', { gain: 0.6 }); await pause(1800); if (g === it) UI.overScreen(g.outcome());
  }, 900); return true;
}

// ---- orders -------------------------------------------------------------------------------------
function after(u, list = [u]) {
  const e = flush(); if (over()) return; captured(e);
  // the stack stays picked as long as it can move; once the slowest is spent, the rest can go on
  const left = list.filter((v) => g.units.has(v.id) && v.moves > 0 && !v.order && v.on == null && (!g.units.has(u.id) || (v.x === u.x && v.y === u.y)));
  if (list.length > 1 && left.length) { const lead = left.includes(u) ? u : left[0]; take(lead); ui.team = new Set(left.map((v) => v.id)); if (left.length < list.length && !left.includes(u) || left.length < list.filter((v) => g.units.has(v.id)).length) UI.toast(`${UI.plural(left.length, 'piece')} can still move.`); refresh(); return; }
  if (!g.units.has(u.id) || !g.needsOrders(u)) { ui.cur = null; refresh(); const big = e.find((q) => q.t === 'bomb'); setTimeout(() => { if (!ui.cur && !busy) next(u); }, big ? (big.nuke ? 11000 : 4800) : g.units.has(u.id) ? 160 : 700); } else { take(u); }
}
function step(x, y) {
  const u = ui.cur; if (!u || busy || !g.units.has(u.id)) return; const list = team();
  if (u.type === 'nuke' && list.length === 1 && g.probe(u, x, y).act === 'bomb' && warned !== `nuke${u.id}:${x},${y}`) { warned = `nuke${u.id}:${x},${y}`; const c = g.city(x, y); UI.toast(`${c ? c.name : 'That sector'} and all the land around it will be wasteland for good. Click again to strike.`, true); return; }
  if (g.probeStack(list, x, y).doom && warned !== `doom${u.id}:${x},${y}`) { warned = `doom${u.id}:${x},${y}`; UI.toast('That is wasteland. Any ground force that enters is destroyed. Do it again to go in anyway.', true); return; }
  const r = g.stepStack(list, x, y);
  if (!r.act) { (sound.play("deny", { gain: 0.5 }), UI.toast(r.why, true)); return; } u.order = r.act === 'board' ? u.order : null; if (r.why) (sound.play("deny", { gain: 0.5 }), UI.toast(r.why, true)); after(u, list);
}
function order(o) {
  const u = ui.cur; if (!u) return; const all = team();
  if (o.k === 'goto' && all.length > 1) { const why = g.march(all, o.x, o.y); if (why) { sound.play('deny', { gain: 0.5 }); UI.toast(why, true); return; } sound.play('order', { gain: 0.5 }); if (u.alert && !u.order) UI.toast(u.alert); after(u, all); return; }
  for (const v of all) { v.order = { ...o }; v.alert = null; v.last = null; if (!['sleep', 'load'].includes(o.k) || o.k === 'load') g.run(v); }
  sound.play('order', { gain: 0.5 }); if (g.units.has(u.id) && !u.order && u.alert) UI.toast(u.alert); after(u, all);
}
function fire(to) {
  const u = ui.cur, list = team(), r = g.fire(u, to.x, to.y); ui.mode = null; if (!r.act) { sound.play('deny', { gain: 0.5 }); UI.toast(r.why, true); refresh(); return; }
  if (r.act === 'scout' || r.act === 'drone') UI.toast('The drones are up. This infantry will be busy with them until the day after tomorrow.'); after(u, list);
}
/** An attack on a sector, whatever may be in it. Bombs that would hit your own pieces, and nuclear ones, ask first. */
function strikeAt(to) {
  const u = ui.cur, p = g.aimStrike(u, to.x, to.y), key = `strike${u.id}:${to.x},${to.y}`; if (!p.act) { sound.play('deny', { gain: 0.5 }); UI.toast(p.why, true); return; }
  if ((u.type === 'nuke' || p.own) && warned !== key) { warned = key; UI.toast(`${u.type === 'nuke' ? 'This sector and all the land around it will be wasteland for good.' : 'Your own pieces there will be destroyed too.'} Click again to strike.`, true); return; }
  ui.mode = null; g.strike(u, to.x, to.y); u.order = null; after(u);
}
/** Everything aboard goes down on one sector: tanks first against an enemy, so they clear the way for the infantry. */
function dropAll(to) {
  const u = ui.cur, L = g.cargo(u).sort((a, b) => 'tank artillery apc army'.indexOf(a.type) - 'tank artillery apc army'.indexOf(b.type)); let why = '', n = 0; ui.mode = null;
  for (const v of L) { if (!g.units.has(v.id) || g.over) continue; const r = g.drop(v, to.x, to.y); if (r.act) n++; else why = r.why; }
  if (!n) { sound.play('deny', { gain: 0.5 }); UI.toast(why, true); refresh(); return; } after(u);
}
function send(to) {
  const u = ui.cur; if (!u || busy) return; if ((UNITS[u.type].range || UNITS[u.type].reach) && !ui.mode && g.aim(u, to.x, to.y).act) { fire(to); return; } if (to.x === u.x && to.y === u.y) return; const D = UNITS[u.type], key = `${u.id}:${to.x},${to.y}`, k = g.cell(to.x, to.y);
  if (g.sides[0].seen[k]) {       // refuse what the map already shows to be impossible
    const land = g.isLand(to.x, to.y), c = g.city(to.x, to.y);
    if (D.domain === 'sea' && land && !(c?.port && c.owner === 0)) { UI.toast(c ? 'Ships can only enter your own ports.' : 'Ships cannot go ashore.', true); return; }
    if (D.domain === 'land' && !g.firm(to.x, to.y)) { UI.toast('Ground forces need a transport to cross water. It loads in port.', true); return; }
  }
  if (D.fuel) { const d = dist(u.x, u.y, to.x, to.y), base = g.city(to.x, to.y)?.owner === 0 || g.here(to.x, to.y).some((v) => v.side === 0 && v.type === 'carrier'); if (d + (base ? 0 : g.baseDist(u, to.x, to.y)) > u.fuel && warned !== key) { warned = key; UI.toast(d > u.fuel ? 'It would run out of fuel on the way. Repeat the order to send it anyway.' : 'It could not get back from there. Repeat the order to send it anyway.', true); return; } }
  if (ui.mode === 'patrol') order({ k: 'patrol', ax: u.x, ay: u.y, bx: to.x, by: to.y, leg: false }); else order({ k: 'goto', x: to.x, y: to.y });
}
const ACT = {
  cities: () => UI.citiesScreen(g), help: () => UI.helpScreen(), pause: () => UI.pauseScreen({ ...set, level: g.level, over: !!g.over }), dismiss: () => { if (demo) return UI.homeScreen(setup, read(SAVE)); UI.screen(''); if (g.over) refresh(); else next(); },
  savefile: () => saveFile(), loadfile: () => pickFile(), replace: () => { const o = incoming; incoming = null; if (o) openSave(o); },
  results: () => { if (g.over) UI.overScreen(g.outcome()); }, again: () => { const { seed, size, world, level, planet } = g; load(() => Game.create({ seed, size, world, level, planet }), true); },
  world: (d) => { setup.world = d.v; UI.climateScreen(d.v, PALETTES[d.v], true); }, climate: () => UI.climateScreen(g.world, PALETTES[g.world]),
  whole: () => { if (stage.goal.dist > stage.far() * 0.9) { const u = ui.cur || g.mine(0)[0]; stage.look(u.x, u.y, 120); } else { Object.assign(stage.goal, { x: 0, z: 0, dist: stage.far(), yaw: 0, tilt: 0 }); } },
  grid: () => { set.grid = !set.grid; stage.grid = set.grid; keep(); refresh(); }, auto: () => { set.auto = !set.auto; keep(); if (set.auto && !ui.waiting && !ui.cur) endDay(); }, end: () => endDay(), next: () => next(),
  goto: () => { ui.mode = ui.mode === 'goto' ? null : 'goto'; if (ui.mode) UI.toast('Click where it should go.'); refresh(); }, patrol: () => { ui.mode = ui.mode === 'patrol' ? null : 'patrol'; if (ui.mode) UI.toast('Click the far end of the patrol.'); refresh(); },
  explore: () => order({ k: 'explore' }), sleep: () => order({ k: 'sleep' }), load: () => ui.cur && UNITS[ui.cur.type].cap && order({ k: 'load' }), skip: () => { if (ui.cur) { for (const v of team()) v.done = true; next(); } },
  stack: () => { const u = ui.cur; if (!u || u.on != null) return; ui.team = new Set(ui.team.size > 1 ? [u.id] : g.here(u.x, u.y).filter((v) => v.side === 0 && v.on == null && v.moves > 0).map((v) => v.id)); for (const v of g.here(u.x, u.y)) if (ui.team.has(v.id)) v.order = null; refresh(); },
  team: (d) => { const id = +d.id, v = g.units.get(id), T = new Set(ui.team); if (T.has(id)) { if (T.size === 1) return; T.delete(id); if (ui.cur.id === id) take(g.units.get([...T][0]), false); } else { T.add(id); v.order = null; v.done = false; } ui.team = T; refresh(); },
  drop: () => { const u = ui.cur; if (u?.type !== 'airlift') return; if (!g.cargo(u).length) { UI.toast('Nothing is aboard.', true); return; } ui.mode = ui.mode === 'drop' ? null : 'drop'; if (ui.mode) UI.toast('Click where everything aboard should land. To drop one piece, choose it in the panel instead.'); refresh(); },
  wake: () => { const u = ui.cur; if (!u || !UNITS[u.type].cap) return; for (const v of g.cargo(u)) v.order = null; const v = g.cargo(u).find((q) => q.moves > 0); if (v) take(v); else UI.toast('They have no moves left today. They will be ready tomorrow.'); },
  unload: () => { const u = ui.cur; if (!u || !UNITS[u.type].cap) return; const all = g.cargo(u).length, n = g.unload(u); UI.toast(n ? `${n} set down.${UNITS[u.type].domain === 'land' ? ' They can move tomorrow.' : ''}` : all ? 'They have used their day getting aboard. Unload them tomorrow.' : 'Nobody is aboard.', !n); refresh(); },
  drone: () => { const u = ui.cur; if (u?.type !== 'army') return; if (u.on != null) { UI.toast('Infantry must be on foot to fly drones.', true); return; } ui.mode = ui.mode === 'drone' ? null : 'drone'; if (ui.mode) UI.toast('Click a sector up to two away: blue to scout, red to strike.'); refresh(); },
  strike: () => { const u = ui.cur; if (!u || !['artillery', 'fighter', 'bomber', 'nuke'].includes(u.type) || u.on != null) return; ui.mode = ui.mode === 'strike' ? null : 'strike'; warned = ''; if (ui.mode) UI.toast('Click any marked sector. Whatever is there can be hit, whether you see it or not.'); refresh(); },
  prev: () => cycle(-1), following: () => cycle(1), units: () => { ui.list = !ui.list; refresh(); },
  // looking at a piece from the list leaves its orders alone; a new order or a step replaces them
  pick: (d) => { const u = g.units.get(+d.id); if (u) { ui.sel = null; take(u); show(u, true); } },
  pile: (d) => { const L = g.here(+d.x, +d.y).filter((u) => u.side === 0 && u.on == null && g.needsOrders(u)); if (!L.length) return; ui.sel = null; take(L[0]); ui.team = new Set(L.map((u) => u.id)); show(L[0], true); refresh(); },
  clear: () => { for (const v of team()) { v.order = null; v.alert = null; v.done = false; } refresh(); },
  close: () => { ui.sel = null; ui.mode = null; refresh(); }, take: (d) => { const u = g.units.get(+d.id); u.order = null; u.done = false; if (u.moves > 0 || g.needsOrders(u)) take(u); else { UI.toast('It has moved today. It will ask for orders tomorrow.'); refresh(); } },
  build: (d) => { g.setProduction(g.cities[d.id], d.t); refresh(); }, rally: (d) => { const m = 'rally:' + d.t; ui.mode = ui.mode === m ? null : m; if (ui.mode) UI.toast('Click where they should go. Click the city itself to cancel.'); refresh(); },
  wakeall: () => { for (const u of g.here(ui.sel.x, ui.sel.y)) if (u.side === 0) u.order = null; next(ui.sel); }, sleepall: () => { for (const u of g.here(ui.sel.x, ui.sel.y)) if (u.side === 0) u.order = { k: 'sleep' }; next(ui.sel); },
  city: (d) => { const c = g.cities[d.id]; UI.screen(''); ui.sel = { x: c.x, y: c.y }; stage.look(c.x, c.y, 90); refresh(); }, jump: (d) => {
    const u = d.id && g.units.get(+d.id); ui.ghost = null; if (!d.id) { stage.look(+d.x, +d.y); return; }
    if (u && g.visible(0, u)) { stage.look(u.x, u.y, Math.min(stage.goal.dist, 110)); ui.sel = { x: u.x, y: u.y }; refresh(); return; }
    stage.look(+d.x, +d.y, Math.min(stage.goal.dist, 110)); ui.ghost = { x: +d.x, y: +d.y, type: d.type, until: stage.time + 9 }; UI.toast('It is out of sight now. This is where it was last seen.');
  },
  hours: (d) => { set.hours = stage.hours = d.v; keep(); UI.pauseScreen({ ...set, level: g.level, over: !!g.over }); },
  quality: (d) => { set.quality = d.v; keep(); save(); location.reload(); }, home: () => { save(); home(); }, yield: () => UI.askScreen('Give up the planet?', 'The planet goes to the enemy, and this cannot be undone.', 'Surrender', 'yielded', 'Keep fighting'), yielded: () => { UI.screen(''); if (g.over) return; g.surrender(0); over(); }, accept: () => { UI.screen(''); if (g.over) return; g.surrender(1); over(); },
  sound: () => { set.muted = !set.muted; sound.mute(set.muted); keep(); UI.toast(set.muted ? 'Sound off' : 'Sound on'); if ($('#mute')) UI.pauseScreen({ ...set, level: g.level, over: !!g.over }); },
  set: (d) => { setup[d.k] = d.v; UI.homeScreen(setup, read(SAVE)); }, begin: () => { setup.planet = setup.planet.trim() || 'Unnamed'; load(() => Game.create({ ...setup, seed: (Math.random() * 2 ** 31) | 0 }), true); }, resume: () => load(() => Game.load(read(SAVE))),
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (!b || b.matches('input')) return; if (b.tagName === 'BUTTON') { b.blur(); sound.play('click', { gain: 0.5 }); } if (busy && !(g.over && ['results', 'again', 'home', 'cities', 'city'].includes(b.dataset.act)) && !['whole', 'grid', 'jump', 'help', 'climate', 'pause', 'dismiss', 'sound', 'hours', 'loadfile', 'replace'].includes(b.dataset.act)) return; ACT[b.dataset.act]?.(b.dataset); });
document.addEventListener('input', (e) => { const a = e.target.dataset.act; if (a === 'level') { setup.level = +e.target.value; $('#lvl').textContent = `Enemy level ${setup.level} of 15`; $('#lvn').textContent = UI.levelNote(setup.level); } if (a === 'name') setup.planet = e.target.value; if (a === 'auto') ACT.auto(); if (a === 'vol') { const k = e.target.dataset.k; set[k] = +e.target.value; sound.setVolume(k, set[k]); keep(); if (k === 'fx') sound.play('cannon', { gain: 0.5 }); } });

// ---- pointer and keys ---------------------------------------------------------------------------
const C = $('#marks'); let drag = null;
C.addEventListener('contextmenu', (e) => e.preventDefault());
C.addEventListener('pointerdown', (e) => { const c = stage.pick(e.clientX, e.clientY), u = ui.cur; drag = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, b: e.button, moved: false, unit: !busy && e.button === 0 && !ui.mode && u && c && c.x === u.x && c.y === u.y }; C.setPointerCapture(e.pointerId); });
C.addEventListener('pointermove', (e) => {
  const c = stage.pick(e.clientX, e.clientY); ui.hover = c; for (const m of ui.moves) m.hot = c && m.x === c.x && m.y === c.y;
  if (!drag) { if (ui.mode && c) drawLines(c); return; } const dx = e.clientX - drag.px, dy = e.clientY - drag.py; if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) drag.moved = true; if (!drag.moved) return;
  if (drag.unit) { if (c) drawLines(c); } else if (drag.b === 0) stage.pan(dx, dy); else stage.turn(dx, dy); drag.px = e.clientX; drag.py = e.clientY;
});
C.addEventListener('pointerup', (e) => { const d = drag; drag = null; if (!d || demo) return; const c = stage.pick(e.clientX, e.clientY); if (!c) return; if (d.moved) { if (d.unit) send(c); return; } if (d.b === 2) { if (ui.cur) send(c); } else if (d.b === 0) click(c); });
C.addEventListener('pointerleave', () => { ui.hover = null; });
C.addEventListener('dblclick', (e) => { const c = stage.pick(e.clientX, e.clientY); if (c && g.city(c.x, c.y)) { ui.sel = c; refresh(); } });
addEventListener('wheel', (e) => { if (e.target !== C) return; stage.zoom(Math.exp(Math.sign(e.deltaY) * Math.min(80, Math.abs(e.deltaY)) * 0.0022), e.clientX, e.clientY); }, { passive: true });
function click(c) {
  if (busy) { ui.sel = c; refresh(); return; }
  if (ui.mode?.startsWith('rally')) { const q = g.city(ui.sel.x, ui.sel.y), k = ui.mode.slice(6); q.rally[k] = c.x === q.x && c.y === q.y ? null : { ...c }; ui.mode = null; refresh(); return; }
  if (ui.mode === 'drone') { fire(c); return; }
  if (ui.mode === 'drop') { dropAll(c); return; }
  if (ui.mode === 'strike') { strikeAt(c); return; }
  if (ui.mode) { const m = ui.mode; if (m === 'goto') ui.mode = null; send(c); if (warned && m !== 'goto') return; ui.mode = null; refresh(); return; }
  const u = ui.cur, city = g.city(c.x, c.y), known = city && g.sides[0].known[city.id] !== undefined, mine = g.here(c.x, c.y).filter((v) => v.side === 0);
  if (u && (UNITS[u.type].range || UNITS[u.type].reach) && g.aim(u, c.x, c.y).act) { fire(c); return; }
  if (u && dist(u.x, u.y, c.x, c.y) === 1) { const p = g.probe(u, c.x, c.y); if (p.act) { ui.sel = null; step(c.x, c.y); return; } if (!mine.length && !known) { (sound.play("deny", { gain: 0.5 }), UI.toast(p.why, true)); return; } }
  ui.sel = known || mine.length || g.foes(0, c.x, c.y).some((v) => g.spotted(v)) || !(ui.sel) ? c : null;
  const ready = mine.find((v) => v.moves > 0 && v.on == null && (!v.order || v.order.k !== 'sleep')); if (ready && ready !== u && !known) { ready.order = null; take(ready, false); return; } refresh();
}
const held = new Set();
addEventListener('keyup', (e) => held.delete(e.key));
addEventListener('blur', () => held.clear());
addEventListener('keydown', (e) => {
  if (e.target.matches('input[type=text]') || e.ctrlKey || e.metaKey || e.altKey || !g || demo) return; const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if ($('#screen').className) { if (k === 'Escape') ACT.dismiss(); return; }
  if (k.startsWith('Arrow') || k === 'q' || k === 'e') { held.add(e.key); e.preventDefault(); return; } const go = (f) => { e.preventDefault(); f(); };
  if (k === 'v') return go(ACT.whole); if (k === 'i') return go(ACT.grid); if (k === '?') return go(ACT.help); if (k === 'c') return go(ACT.cities); if (k === 'o') return go(ACT.sound); if (k === 'Escape') return go(() => { if (ui.list) ACT.units(); else if (ui.mode || ui.sel) ACT.close(); else ACT.pause(); });
  if (busy || e.repeat && k === 'Enter') return; if (k === 'Enter') return go(endDay); if (k === 'Tab') return go(() => cycle(e.shiftKey ? -1 : 1)); if (k === 'a') return go(ACT.units);
  if (!ui.cur) { if (k === 'n') next(); return; } if (NEAR[k]) return go(() => step(ui.cur.x + NEAR[k][0], ui.cur.y + NEAR[k][1]));
  const f = { g: 'goto', p: 'patrol', x: 'explore', s: 'sleep', ' ': 'skip', t: 'load', w: 'wake', r: 'unload', d: 'strike', m: 'stack' }[k]; if (f) return go(ACT[f === 'strike' && ui.cur.type === 'army' ? 'drone' : f === 'unload' && ui.cur.type === 'airlift' && !g.grounded(ui.cur) ? 'drop' : f]); if (k === 'f') go(() => show(ui.cur, true));
});
$('#map').addEventListener('pointerdown', (e) => { const m = (q) => { const r = $('#map canvas').getBoundingClientRect(); stage.look((q.clientX - r.left) / r.width * g.w - 0.5, (q.clientY - r.top) / r.height * g.h - 0.5); }; m(e); const up = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', up); }; addEventListener('pointermove', m); addEventListener('pointerup', up); });

// ---- starting -----------------------------------------------------------------------------------
async function load(make, isNew = false) {
  const el = document.createElement('div'); el.id = 'load'; el.textContent = isNew ? 'Surveying the planet' : 'Returning to the front'; document.body.append(el); await pause(40);
  try {
    g = make(); demo = false; busy = false; offered = false; Object.assign(ui, { cur: null, sel: null, mode: null, enemy: false }); UI.clearNews(); UI.screen(''); document.body.classList.remove('menu'); stage.clear = false; stage.setGame(g); stage.grid = set.grid;
    const c = g.mine(0)[0] || g.cities[0]; Object.assign(stage.goal, { yaw: 0, tilt: 0 }); stage.look(c.x, c.y, isNew ? 300 : 120); stage.jump(); stage.goal.dist = 78;
    if (isNew) { ui.sel = { x: c.x, y: c.y }; UI.toast('Choose what your first city builds, then end the day.'); save(); } refresh(); if (!isNew) next();
  } catch (err) { console.error(err); UI.toast('That planet could not be opened.', true); home(); }
  el.remove();
}
/** The title screen plays over a world at war: the computer against itself, with the sky clear. */
function home() {
  setup.level = 8;      // every visit to the start screen begins from an even fight
  g = Game.create({ seed: 4242, size: 'moon', world: 'temperate', level: 8 }); demo = true; busy = false; document.body.classList.add('menu'); for (let i = 0; i < 116 && !g.over; i++) { playTurn(g); g.endTurn(); } g.drain(); g.sides[0].seen.fill(1);
  stage.clear = true; stage.setGame(g); stage.grid = false; const c = g.cities.filter((q) => q.port && q.owner >= 0).sort((a, b) => Math.hypot(a.x - g.w / 2, a.y - g.h / 2) - Math.hypot(b.x - g.w / 2, b.y - g.h / 2))[0]; stage.look(c.x - 1.6, c.y, 46); stage.jump(); UI.homeScreen(setup, read(SAVE));
}
addEventListener('resize', () => { stage.resize(); marks.resize(); mapDirty = true; });
addEventListener('pagehide', () => { if (!busy) save(); });

let last = performance.now(), beat = 0, frames = 0, since = last;
function loop(now) {
  const dt = (now - last) / 1000; last = now; requestAnimationFrame(loop); if (!g) return; frames++; if (now - since > 1000) { stage.fps = Math.round(frames * 1000 / (now - since)); frames = 0; since = now; }
  if (demo) { stage.goal.yaw += dt * 0.025; if ((beat += dt) > 4 && !g.over) { beat = 0; playTurn(g); g.endTurn(); stage.play(g.drain()); } } else {
    const p = 620 * Math.min(dt, 0.1); if (held.has('ArrowLeft')) stage.pan(p, 0); if (held.has('ArrowRight')) stage.pan(-p, 0); if (held.has('ArrowUp')) stage.pan(0, p); if (held.has('ArrowDown')) stage.pan(0, -p); if (held.has('q')) stage.turn(-p * 0.5, 0); if (held.has('e')) stage.turn(p * 0.5, 0);
  }
  stage.pace(dt); stage.frame(dt); if (!demo) { marks.draw(ui); if (mapDirty || (beat += dt) > 0.12) { beat = 0; mapDirty = false; UI.drawMap(g, stage, PALETTES[g.world]); } }
}
window.imperium = { get g() { return g; }, ui, stage, ACT, step, send, endDay };    // for the console
document.fonts.load('600 14px Saira').finally(() => { marks.resize(); home(); requestAnimationFrame(loop); });
