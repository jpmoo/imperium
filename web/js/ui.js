// The panels. Each function draws one from the game; main.js handles what is clicked.
import { UNITS, TYPES, WORLDS, SIZES, enemyRate } from './engine/defs.js';
import { Game } from './engine/game.js';
import { iconSVG } from './gfx/icons.js';

const $ = (s) => document.querySelector(s), esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** What a carrier has aboard: "4 infantry, 1 APC (2 inside)". */
export function aboard(g, u) {
  const L = g.cargo(u); if (!L.length) return 'Empty';
  return TYPES.filter((t) => L.some((v) => v.type === t)).map((t) => { const n = L.filter((v) => v.type === t), in_ = n.reduce((k, v) => k + g.cargo(v).length, 0), D = UNITS[t], name = n.length === 1 ? D.name : D.plural; return `${n.length} ${t === 'apc' ? name : name.toLowerCase()}${in_ ? ` with ${in_} infantry inside` : ''}`; }).join(', ');
}
export const plural = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;
const ORDER = { sleep: 'Asleep', goto: 'On the move', patrol: 'On patrol', explore: 'Exploring', load: 'Loading' };

/** Today's weather, or what is on its way. Click it for the climate's rules. */
function sky(g) {
  if (!g.climate) return ''; const s = g.spell(), t = !s ? 'Desert heat: aircraft carry less fuel' : s.on ? `${s.name}, ${s.left > 1 ? `${s.left} days left` : 'last day'}` : s.until <= 2 ? `${s.name} ${s.until === 1 ? 'tomorrow' : 'in 2 days'}` : `${WORLDS[g.world].name} climate, clear`;
  return `<button class="sky ${s?.on || !s ? 'on' : ''}" data-act="climate">${t}</button>`;
}
export function drawTop(g, set) {
  const us = g.mine(0).length, k = g.sides[0].known, them = Object.values(k).filter((o) => o === 1).length;
  $('#top').innerHTML = `<div class="title"><b>${esc(g.planet)}, day ${g.day}</b><span class="us">${plural(us, 'city', 'cities')} held</span><span>, </span><span class="them">${them ? plural(them, 'enemy city', 'enemy cities') + ' found' : 'enemy not yet found'}</span>${sky(g)}</div>
  <div class="tools"><button data-act="cities">Cities<kbd>C</kbd></button><button data-act="whole">Whole map<kbd>V</kbd></button><button data-act="grid" class="${set.grid ? 'on' : ''}">Grid<kbd>I</kbd></button><button data-act="help">Help<kbd>?</kbd></button><button data-act="pause">Menu</button></div>`;
}

/** Everything free in the sector, as switches: lit pieces move together. */
function stackBar(g, ui) {
  const u = ui.cur, L = u.on == null ? g.here(u.x, u.y).filter((v) => v.side === 0 && v.on == null) : []; if (L.length < 2) return '';
  const n = L.filter((v) => ui.team.has(v.id)).length, free = L.filter((v) => v.moves > 0), pace = Math.min(...L.filter((v) => ui.team.has(v.id)).map((v) => v.moves));
  return `<div class="stack"><button data-act="stack" class="${n > 1 ? 'on' : ''}" ${free.length < 2 ? 'disabled' : ''}>${n > 1 ? 'Split up' : 'Stack all'}<kbd>M</kbd></button>${L.map((v) => `<button data-act="team" data-id="${v.id}" class="chip ${ui.team.has(v.id) ? 'on' : ''}" ${v.moves > 0 ? '' : 'disabled'} title="${UNITS[v.type].name}, ${plural(v.moves, 'move')} left" aria-label="${UNITS[v.type].name}" aria-pressed="${ui.team.has(v.id)}">${iconSVG(v.type)}<i>${v.moves}</i></button>`).join('')}<span>${n > 1 ? `${n} move together, ${plural(pace, 'sector')} today` : 'Pick the pieces to move together'}</span></div>`;
}
/** Your pieces by sector, those with anyone waiting for orders first: [{ x, y, waiting, units }]. What is aboard follows its carrier. */
export function roster(g) {
  const at = new Map(); for (const u of g.force(0)) { const k = g.cell(u.x, u.y); if (!at.has(k)) at.set(k, { x: u.x, y: u.y, waiting: 0, units: [] }); const s = at.get(k); s.units.push(u); if (g.needsOrders(u)) s.waiting++; }
  const band = (s) => Math.floor(s.x / 10), tree = (s, on) => s.units.filter((u) => u.on === on).sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || a.id - b.id).flatMap((u) => [u, ...tree(s, u.id)]);
  return [...at.values()].map((s) => ({ ...s, units: tree(s, null) })).sort((a, b) => !a.waiting - !b.waiting || band(a) - band(b) || a.y - b.y || a.x - b.x);
}
const place = (g, x, y) => { const c = g.city(x, y); if (c) return c.name; let b = null, d = 7; for (const q of g.cities) if (!q.ruin && g.sides[0].known[q.id] !== undefined) { const e = Math.max(Math.abs(q.x - x), Math.abs(q.y - y)); if (e < d) { d = e; b = q; } } return b ? `Near ${b.name}` : `Sector ${x}, ${y}`; };
/** What a piece has been told to do. */
export function doing(g, u) {
  const o = u.order, P = (x, y) => place(g, x, y).replace(/^[NS](ear|ector)/, (t) => t.toLowerCase());
  if (u.fix != null) return `Under repair, ${plural(u.fix + 1, 'day')} left`; if (u.drone) return 'Flying drones'; if (o?.k === 'goto') return `Going to ${P(o.x, o.y)}`; if (o?.k === 'patrol') return `Patrol to ${P(o.bx, o.by)}`; if (o && !(u.on != null && o.k === 'sleep')) return ORDER[o.k];
  if (g.needsOrders(u)) return 'Waiting'; return u.on != null ? 'Aboard' : u.done ? 'Skipped today' : 'Moved, no orders';
}
/** The list of every piece, opened from between Previous and Next. */
function drawUnits(g, ui) {
  let el = $('#units'); if (!el) { el = document.createElement('div'); el.id = 'units'; document.body.insertBefore(el, $('#toast')); }
  if (!ui.list || ui.enemy) { el.className = ''; el.innerHTML = ''; return; }
  const R = roster(g), all = g.force(0), wait = all.filter((u) => g.needsOrders(u)).length, told = all.filter((u) => u.order && u.on == null || u.drone || u.fix != null).length, deep = (u) => { let n = 0, v = u; while (v.on != null) { n++; v = g.units.get(v.on); } return n; }; let part = null, h = '';
  for (const s of R) {
    const p = s.waiting ? 'Waiting for orders' : 'Nothing needed today'; if (p !== part) { h += `<h3>${p}</h3>`; part = p; }
    const loose = s.units.filter((u) => u.on == null), ready = loose.filter((u) => g.needsOrders(u)).length;
    h += `<section class="${loose.length > 1 ? 'pile' : ''}"><div class="where"><span>${esc(place(g, s.x, s.y))}${loose.length > 1 ? `, stack of ${loose.length}` : ''}</span>${ready > 1 ? `<button data-act="pile" data-x="${s.x}" data-y="${s.y}">Order together</button>` : ''}</div>${s.units.map((u) => { const w = g.needsOrders(u); return `<button class="opt ${ui.cur === u ? 'on' : ''} ${w ? 'waits' : ''}" data-act="pick" data-id="${u.id}" style="margin-left:${deep(u) * 18}px;width:calc(100% - ${deep(u) * 18}px)">${iconSVG(u.type)}<span>${UNITS[u.type].name}</span><small>${esc(doing(g, u))}${UNITS[u.type].str > 1 && u.hp < UNITS[u.type].str ? `, ${u.hp}/${UNITS[u.type].str}` : ''}</small></button>`; }).join('')}</section>`;
  }
  const top = el.className ? el.querySelector('.scroll')?.scrollTop : 0;
  el.innerHTML = `<div class="head"><div><b>${plural(all.length, 'unit')}</b><span>${wait} waiting, ${told} with orders</span></div><button data-act="units" aria-label="Close">×</button></div><div class="scroll">${h || '<p>You have no units yet. Your cities are building them.</p>'}</div>`; el.className = 'open';
  const over = $('#bar').getBoundingClientRect().top - 6; el.style.bottom = `${innerHeight - over}px`; el.style.maxHeight = `${Math.min(560, over - 12)}px`; const sc = el.querySelector('.scroll'); if (top) sc.scrollTop = top; else el.querySelector('.opt.on')?.scrollIntoView({ block: 'nearest' });
}
export function drawBar(g, ui, set) {
  const u = ui.cur, left = ui.waiting, bar = $('#bar'), others = left - (u && g.units.has(u.id) && g.needsOrders(u) ? 1 : 0); let h = '';
  const b = (act, t, k, o = {}) => `<button data-act="${act}" class="${o.on ? 'on' : ''}" ${o.off ? 'disabled' : ''}>${t}${k ? `<kbd>${k}</kbd>` : ''}</button>`;
  if (g.over) h = `<div class="who"><div><b>${g.over.winner === 0 ? 'Victory' : 'Defeat'}</b><span>The war ended on day ${g.over.day}</span></div></div><div class="orders">${b('results', 'Results')}${b('again', 'Play this planet again')}${b('home', 'Choose another planet')}</div>`;
  else if (ui.enemy) h = '<div class="who"><div><b>Enemy move</b><span>Watching the front</span></div></div>';
  else if (u && g.units.has(u.id)) {
    const D = UNITS[u.type], n = g.cargo(u).length, base = D.fuel ? g.baseDist(u, u.x, u.y) : 0, low = D.fuel && base >= u.fuel - 1 && base > 0;
    h = `<div class="who">${iconSVG(u.type)}<div><b>${D.name}</b><span>${D.range ? plural(u.attacks, 'shot') + ', ' : ''}${plural(u.moves, 'move')}, strength ${u.hp}${u.hp < D.str ? ` of ${D.str}` : ''}</span>${D.fuel ? `<span class="${low ? 'warn' : ''}">Fuel ${u.fuel}, ${base ? `base ${base} away` : 'at base'}</span>` : D.cap ? `<span>${aboard(g, u)}</span><span>${g.used(u)} of ${D.cap} places taken</span>` : u.alert ? `<span class="warn">${u.alert}</span>` : ''}${u.order || u.drone || u.fix != null ? `<span>${esc(doing(g, u))}</span>` : g.damaged(u) ? `<span class="warn">${g.docked(u) ? 'End the day here to repair it: 2 days' : `Damaged. Repairs take 2 days in ${D.domain === 'sea' ? 'port' : 'a city'}`}</span>` : ''}</div></div>
    <div class="orders">${b('goto', 'Go to', 'G', { on: ui.mode === 'goto' })}${b('patrol', 'Patrol', 'P', { on: ui.mode === 'patrol' })}${b('explore', 'Explore', 'X')}${u.type === 'army' ? b('drone', 'Drones', 'D', { on: ui.mode === 'drone', off: u.on != null }) : ''}${D.cap ? b('load', 'Load', 'T') + b('wake', 'Wake cargo', 'W', { off: !n }) + (u.type === 'airlift' && !g.grounded(u) ? b('drop', 'Drop', 'R', { on: ui.mode === 'drop', off: !n }) : g.firm(u.x, u.y) && u.on == null ? b('unload', 'Unload', 'R', { off: !n }) : '') : ''}${['artillery', 'fighter', 'bomber', 'nuke'].includes(u.type) ? b('strike', 'Attack sector', 'D', { on: ui.mode === 'strike', off: u.on != null }) : ''}${u.order ? b('clear', 'Cancel orders') : ''}${b('sleep', 'Sleep', 'S')}${b('skip', 'Skip', 'Space')}${stackBar(g, ui)}</div>`;
  } else h = `<div class="who"><div><b>${left ? plural(left, 'piece') + ' waiting' : 'All orders given'}</b><span>${left ? 'Pick one with Next, or from the list' : 'End the day when you are ready'}</span></div></div>`;
  const nav = ui.enemy || g.over ? '' : `<div class="nav"><button data-act="prev" ${others ? '' : 'disabled'} title="Previous unit waiting for orders (Shift+Tab)">‹ Previous</button><button data-act="units" class="${ui.list ? 'on' : ''}" aria-expanded="${!!ui.list}" title="All units and their orders (A)">All units${left ? `, ${left} waiting` : ''}<kbd>A</kbd></button><button data-act="following" ${others ? '' : 'disabled'} title="Next unit waiting for orders (Tab)">Next ›</button></div>`;
  bar.innerHTML = `${nav}<div class="body">${h}</div>`; drawUnits(g, ui);
  let e = $('#end'); if (!e) { e = document.createElement('div'); e.id = 'end'; document.body.insertBefore(e, $('#toast')); }
  e.hidden = !!g.over; e.innerHTML = `<label><input type="checkbox" data-act="auto" ${set.auto ? 'checked' : ''}> End day automatically</label><button data-act="end" class="big ${left || u ? '' : 'go'}" ${ui.enemy ? 'disabled' : ''}>End day<kbd>Enter</kbd></button>`;
}

const ground = (g, s) => { const k = g.cell(s.x, s.y); if (g.dead[k]) return 'Wasteland'; const h = ['', 'hills', 'mountains'][g.high[k]]; return g.wood[k] ? (h ? `Forest on ${h}` : 'Forest') : h ? h[0].toUpperCase() + h.slice(1) : 'Open ground'; };
const lay = (g, s) => { const k = g.cell(s.x, s.y), o = [], r = g.cities.find((c) => c.ruin && c.x === s.x && c.y === s.y); if (g.dead[k]) return `${r ? `${esc(r.name)} stood here. ` : ''}Any ground force that enters is destroyed. Aircraft can fly over.`; if (g.high[k]) o.push('Attacks downhill are stronger, uphill weaker. It hides what is behind it, and from the top you see one sector farther.'); if (g.wood[k]) o.push('Troops here go unseen until entered or until they fire, and fight better out of it than others do into it. It hides what is behind it.'); return o.join(' '); };
const row = (g, u, ui) => `<button class="opt ${ui.cur === u ? 'on' : ''}" data-act="take" data-id="${u.id}">${iconSVG(u.type)}<span>${UNITS[u.type].name}${UNITS[u.type].cap && g.cargo(u).length ? `<em>${aboard(g, u)}</em>` : ''}</span><small>${u.fix != null ? 'Under repair' : u.on != null ? 'Aboard' : u.drone ? 'Flying drones' : u.order ? ORDER[u.order.k] : u.moves > 0 ? 'Ready' : 'Moved'}${UNITS[u.type].str > 1 ? `, ${u.hp}/${UNITS[u.type].str}` : ''}</small></button>`;
export function drawSector(g, ui) {
  const el = $('#sector'), s = ui.sel; if (!s) { el.classList.remove('open'); return; }
  const seen = g.sides[0].seen[g.cell(s.x, s.y)], c = seen && g.city(s.x, s.y), own = c && g.sides[0].known[c.id], here = g.here(s.x, s.y).filter((u) => g.visible(0, u)), mine = here.filter((u) => u.side === 0), foe = here.filter((u) => u.side === 1); let h = '<button class="x" data-act="close" aria-label="Close">×</button>';
  if (c) {
    h += `<h2>${esc(c.name)}</h2><p class="sub">${own === 0 ? 'Yours' : own === 1 ? 'Enemy city' : 'Unclaimed'}${c.port ? ', a port' : ', inland'}</p>`;
    if (own === 0) {
      const p = c.prod, to = (r) => (r ? g.city(r.x, r.y)?.name || `${r.x}, ${r.y}` : null);
      h += `<div class="meter"><i style="width:${Math.min(100, p.done / p.cost * 100)}%"></i></div><h3>${UNITS[p.type].name} ready in ${plural(g.daysLeft(c), 'day')}</h3>`;
      h += TYPES.filter((t) => g.canBuild(c, t)).map((t) => `<button class="opt ${p.type === t ? 'on' : ''}" data-act="build" data-id="${c.id}" data-t="${t}">${iconSVG(t)}<span>${UNITS[t].name}</span><small>${g.costNow(t)} days</small></button>`).join('');
      h += `<h3>Send new pieces on</h3><div class="pair"><button data-act="rally" data-t="army" class="${ui.mode === 'rally:army' ? 'on' : ''}">${c.rally.army ? `Ground to ${esc(to(c.rally.army))}` : 'Ground stays'}</button><button data-act="rally" data-t="air" class="${ui.mode === 'rally:air' ? 'on' : ''}">${c.rally.air ? `Aircraft to ${esc(to(c.rally.air))}` : 'Aircraft stay'}</button></div>`;
    }
  } else h += `<h2>${!seen ? 'Unexplored' : g.isLand(s.x, s.y) ? ground(g, s) : g.ice[g.cell(s.x, s.y)] ? 'Pack ice' : 'Open water'}</h2><p class="sub">Sector ${s.x}, ${s.y}</p>${seen && g.isLand(s.x, s.y) ? `<p class="sub">${lay(g, s)}</p>` : seen && g.ice[g.cell(s.x, s.y)] ? '<p class="sub">Ground forces can cross it. A ship that breaks into it can go no farther that day. A nuclear strike melts it.</p>' : ''}`;
  if (mine.length) h += `<h3>${plural(mine.length, 'piece')} here</h3>${mine.length > 1 ? '<div class="pair" style="margin-bottom:6px"><button data-act="wakeall">Wake all</button><button data-act="sleepall">Sleep all</button></div>' : ''}${mine.map((u) => row(g, u, ui)).join('')}`;
  if (foe.length) h += `<h3>Enemy sighted</h3>${[...new Set(foe.map((u) => u.type))].map((t) => `<div class="opt" style="color:var(--red)">${iconSVG(t)}<span>${UNITS[t].name}</span><small>Numbers unknown</small></div>`).join('')}`;
  const top = el.scrollTop; el.innerHTML = h; el.classList.add('open'); el.scrollTop = top;
}

export function drawMap(g, stage, pal) {
  const cv = $('#map canvas'), W = 216, H = Math.round(216 * g.h / g.w), d = Math.min(devicePixelRatio || 1, 2); if (cv.width !== W * d || cv.height !== Math.round(H * d)) { cv.width = W * d; cv.height = Math.round(H * d); cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
  const c = cv.getContext('2d'), k = cv.width / g.w, S = g.sides[0]; c.fillStyle = '#1b2632'; c.fillRect(0, 0, cv.width, cv.height);
  const land = pal.a.clone().lerp(pal.b, 0.5).getStyle(), sea = pal.deep.clone().lerp(pal.shallow, 0.35).getStyle();
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (S.seen[y * g.w + x]) { c.fillStyle = g.land[y * g.w + x] ? land : g.ice[y * g.w + x] ? '#8fb3c4' : sea; c.fillRect(x * k, y * k, k + 0.6, k + 0.6); }
  for (const u of g.units.values()) if (u.on == null && g.visible(0, u)) { c.fillStyle = u.side ? '#ff5b70' : '#ffe09a'; c.fillRect((x => x * k)(u.x) + k * 0.15, u.y * k + k * 0.15, k * 0.7, k * 0.7); }
  for (let i = 0; i < g.dead.length; i++) if (g.dead[i] && S.seen[i]) { c.fillStyle = '#1b1a17'; c.fillRect((i % g.w) * k, ((i / g.w) | 0) * k, k + 0.6, k + 0.6); }
  for (const q of g.cities) { const o = S.known[q.id]; if (o === undefined || q.ruin) continue; c.fillStyle = '#0c1219'; c.fillRect((q.x - 0.4) * k, (q.y - 0.4) * k, k * 1.8, k * 1.8); c.fillStyle = o < 0 ? '#dfe7ee' : o ? '#e02f4a' : '#f0b02c'; c.fillRect((q.x - 0.1) * k, (q.y - 0.1) * k, k * 1.2, k * 1.2); }
  c.strokeStyle = '#fff'; c.lineWidth = 1.5 * d; c.beginPath(); let n = 0; for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const p = stage.ground(a * stage.w, Math.max(b, 0.02) * stage.h); if (!p) continue; const x = (p.x / 10 + g.w / 2) * k, y = (p.z / 10 + g.h / 2) * k; n++ ? c.lineTo(x, y) : c.moveTo(x, y); } c.closePath(); c.stroke();
}

let timer; export function toast(t, bad = false) { const e = $('#toast'); e.textContent = t; e.className = 'show' + (bad ? ' bad' : ''); clearTimeout(timer); timer = setTimeout(() => (e.className = ''), 3200); }
const news = []; export function report(list, day) { for (const n of list) news.unshift({ ...n, day }); news.length = Math.min(news.length, 14); drawNews(); }
/** The outcome of attacks, on cards at the top of the screen. Each goes after a while; clicking one shows the place. */
export function results(list) {
  const box = $('#results'), life = 5500 + list.length * 900;
  for (const r of list.slice(0, 5)) {
    const e = document.createElement('button'); e.className = r.tone; Object.assign(e.dataset, { act: r.act || 'jump', x: r.x, y: r.y }); e.innerHTML = `${r.icon ? iconSVG(r.icon) : ''}<span><b>${esc(r.title)}</b>${esc(r.text)}</span>`;
    box.append(e); while (box.children.length > 5) box.firstChild.remove(); setTimeout(() => { e.classList.add('gone'); setTimeout(() => e.remove(), 400); }, life);
  }
  if (list.length > 5) toast(`${plural(list.length - 5, 'more result')} in the list on the left.`);
}
export function clearNews() { $('#results').innerHTML = ''; news.length = 0; drawNews(); }
function drawNews() { let d = null; $('#news').innerHTML = news.map((n) => { const h = n.day !== d ? `<div class="day">Day ${n.day}</div>` : ''; d = n.day; return `${h}<button class="${n.tone}" data-act="${n.act || 'jump'}" data-x="${n.x}" data-y="${n.y}" ${n.id ? `data-id="${n.id}" data-type="${n.type}"` : ''}>${esc(n.text)}</button>`; }).join(''); }

export function screen(html, cls = 'open') { const s = $('#screen'); s.className = html ? cls : ''; s.innerHTML = html || ''; if (html) (s.querySelector('button.go') || s.querySelector('input:not([type=range])'))?.focus({ preventScroll: true }); }
const SW = { temperate: ['#2f7f8b', '#6d8a3b'], ocean: ['#1d8fa0', '#a9bb58'], arid: ['#3a7d78', '#c78e50'], ice: ['#2b5b78', '#dfe8ee'] };
/** Each climate in the player's words: how it plays, then its rules. `seed` is a map typical of it. */
const ABOUT = {
  temperate: { seed: 372, lead: 'Balanced continents and seas, with plenty of forest to hide an ambush in.', rules: [['Heavy rain', 'Every two weeks or so, for 3 or 4 days, the ground turns to mud. Tanks and APCs move only 1 sector a day.']] },
  ocean: { seed: 403, lead: 'Small, scattered islands. Ships and airlifters decide it.', rules: [['Gales', 'Every two weeks or so, for 3 or 4 days, ships and submarines move at half speed.']] },
  arid: { seed: 682, lead: 'Big continents with little cover. Tanks and artillery rule the open ground.', rules: [['Desert heat', 'Always. Aircraft carry a quarter less fuel: 15 sectors for a fighter, 23 for a bomber or an airlifter.'], ['No bad weather', 'Nothing slows the ground war down.']] },
  ice: { seed: 713, lead: 'Continents much like the temperate ones, but the sea between them is not always a barrier.', rules: [['Pack ice', 'Bays and straits freeze over. Ground forces can walk across. A ship that breaks into the ice can go no farther that day. The water beside a port stays open.'], ['Blizzards', 'Every two weeks or so, for 3 or 4 days, everyone sees 1 sector less.']] },
};
/** A climate explained, over a sample map drawn from the game's own generator. */
export function climateScreen(world, pal, home) {
  const A = ABOUT[world], m = Game.create({ seed: A.seed, world }), n = m.w * m.h, land = Math.round(m.land.reduce((a, b) => a + b, 0) / n * 100), ice = Math.round(m.ice.reduce((a, b) => a + b, 0) / n * 100), css = (c) => c.getStyle(), low = css(pal.a.clone().lerp(pal.b, 0.5)), high = world === 'ice' ? '#7f8790' : css(pal.rock.clone()), wood = world === 'ice' ? '#3b6156' : css(pal.a.clone().multiplyScalar(0.45)), sea = css(pal.deep.clone().lerp(pal.shallow, 0.35)), frozen = '#8fb3c4', key = (c, t) => `<span><i style="background:${c}"></i>${t}</span>`;
  screen(`<div class="sheet climate"><h1>${WORLDS[world].name}</h1><p>${A.lead}</p><canvas role="img" aria-label="Sample ${WORLDS[world].name} map: ${land}% land, ${100 - land}% water"></canvas>
  <div class="split"><b style="width:${land}%;background:${low}"></b>${ice ? `<b style="width:${ice}%;background:${frozen}"></b>` : ''}<b style="flex:1;background:${sea}"></b></div>
  <div class="keys">${key(low, `Land ${land}%`)}${ice ? key(sea, `Open water ${100 - land - ice}%`) + key(frozen, `Pack ice ${ice}%`) : key(sea, `Water ${100 - land}%`)}${key(wood, 'Forest')}${key(high, 'Hills and mountains')}${key('#fff', `Cities, ${m.cities.length} here`)}</div>
  <p class="fine">A sample planet, 80 × 48. Yours will be laid out differently, in about the same proportions.</p>
  <h2>Rules of this climate</h2><table>${A.rules.map(([a, b]) => `<tr><td><b>${a}</b></td><td>${b}</td></tr>`).join('')}</table><p class="fine">They apply to you and the enemy alike.</p>
  <div class="foot"><button class="go" data-act="dismiss">${home ? `Use ${WORLDS[world].name}` : 'Back to the war'}</button></div></div>`);
  const cv = $('.climate canvas'), k = 12, c = cv.getContext('2d'); cv.width = m.w * k; cv.height = m.h * k; c.fillStyle = sea; c.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < n; i++) { const f = m.land[i] ? (m.wood[i] ? wood : m.high[i] ? high : low) : m.ice[i] ? frozen : null; if (f) { c.fillStyle = f; c.fillRect((i % m.w) * k, ((i / m.w) | 0) * k, k, k); } }
  for (const q of m.cities) { c.fillStyle = '#0c1219'; c.fillRect(q.x * k - 1, q.y * k - 1, k + 2, k + 2); c.fillStyle = '#fff'; c.fillRect(q.x * k + 2, q.y * k + 2, k - 4, k - 4); }
}
/** What an enemy level means, in words. */
export const levelNote = (level) => { const rate = enemyRate(level); return rate < 0.97 ? `Enemy cities build at ${Math.round(rate * 100)}% of your speed.` : rate > 1.03 ? `Enemy cities build ${Math.round((rate - 1) * 100)}% faster than yours.` : 'An even fight.'; };
export function homeScreen(o, saved) {
  screen(`<form onsubmit="return false"><h1>Imperium</h1><p class="lead">You hold one city on a world you cannot see. So does the enemy. Take the planet.</p>
  <div class="row"><span class="lab">World</span><div class="worlds">${Object.entries(WORLDS).map(([k, w]) => `<button type="button" data-act="world" data-v="${k}" title="Choose ${w.name} and read about it" class="${o.world === k ? 'on' : ''}"><i style="background:radial-gradient(ellipse at 34% 82%,${SW[k][1]} 38%,transparent 40%),radial-gradient(ellipse at 88% 12%,${SW[k][1]} 26%,transparent 28%),${SW[k][0]}"></i>${w.name}</button>`).join('')}</div><p class="note">${WORLDS[o.world].blurb}</p></div>
  <div class="row"><span class="lab">Size</span><div class="seg">${Object.entries(SIZES).map(([k, s]) => `<button type="button" data-act="set" data-k="size" data-v="${k}" class="${o.size === k ? 'on' : ''}">${s.name}, ${s.w} × ${s.h}</button>`).join('')}</div></div>
  <div class="row"><label for="lv" id="lvl">Enemy level ${o.level} of 15</label><input id="lv" type="range" min="1" max="15" value="${o.level}" data-act="level"><p class="note" id="lvn">${levelNote(o.level)}</p></div>
  <div class="row"><label for="pn">Planet name</label><input id="pn" type="text" maxlength="18" value="${esc(o.planet)}" data-act="name" autocomplete="off" spellcheck="false"></div>
  <div class="start"><button type="button" class="${saved ? '' : 'go'}" data-act="begin">Begin the landing</button>${saved ? `<button type="button" class="go" data-act="resume">Continue ${esc(saved.planet)}, day ${saved.day}</button>` : ''}<button type="button" data-act="loadfile">Load a saved game</button></div></form>`, 'home');
}
export function citiesScreen(g) {
  const L = g.mine(0).sort((a, b) => a.name.localeCompare(b.name));
  screen(`<div class="sheet"><h1>Your cities</h1><table><tr><th>City</th><th>Building</th><th>Ready</th><th>Port</th><th>Pieces</th></tr>${L.map((c) => `<tr data-act="city" data-id="${c.id}"><td><b>${esc(c.name)}</b></td><td>${UNITS[c.prod.type].name}</td><td>${plural(g.daysLeft(c), 'day')}</td><td>${c.port ? 'Yes' : 'No'}</td><td>${g.here(c.x, c.y).length}</td></tr>`).join('')}</table><div class="foot"><button class="go" data-act="dismiss">Close</button></div></div>`);
}
export function helpScreen() {
  const r = (a, b) => `<tr><td style="white-space:nowrap"><b>${a}</b></td><td>${b}</td></tr>`;
  screen(`<div class="sheet"><h1>How to play</h1>
  <p>Cities build pieces. Infantry takes cities. Take every enemy city and the planet is yours. You see only what is near your own pieces and cities; the rest is under cloud, or remembered from when you last passed.</p>
  <p>Start with infantry, spread out, and take the unclaimed cities on your continent. Build a fighter early to scout. Then load transports and go looking for the next shore.</p>
  <h2>Controls</h2><table>${r('Left click', 'Move or attack an adjacent sector; select a city or piece')}${r('Right click', 'Send the current piece there, over as many days as it takes')}${r('Drag', 'Pan the map. Drag from the current piece to give it a destination')}${r('Right drag, Q and E', 'Turn and tilt the view')}${r('Wheel', 'Zoom, from the whole theater down to a single soldier')}${r('H J K L Y U B N, number pad', 'Step the current piece in eight directions')}${r('Tab, Shift Tab', 'Next or previous piece waiting for orders')}${r('A', 'List of all units and their orders')}${r('F', 'Find the current piece')}${r('O', 'Sound on or off')}</table>
  <h2>Pieces</h2><table><tr><th>Piece</th><th>Strength</th><th>Moves</th><th>Days</th><th></th></tr>${TYPES.map((t) => { const D = UNITS[t], n = { army: 'The only piece that takes cities, and is spent doing it (six in ten succeed). On foot, it can send drones up to 2 sectors out to scout or strike; that uses this turn and the next.', apc: 'Carries 2 infantry at its own speed. Click it to climb in; getting in or out takes the infantry its day.', artillery: 'Fires twice a day at any enemy or enemy city in sight, up to 4 sectors out, and nothing can fire back. Click the target.', tank: 'The strongest thing on land. Hits enemies in plain view 2 sectors away, one round per attack; only another tank can answer that. Clears the way, but cannot take a city.', fighter: 'Fuel for 20 sectors. Must end up at a city or carrier. Doubled against aircraft. Strafes enemy cities: two passes to wear down whatever defends them.', bomber: 'Fuel for 30. Destroys everything in its blast, itself included. Grows every 100 days.', nuke: 'Fuel for 30. Destroys everything in its target sector, itself included, and turns that sector and all the land around it into wasteland, which kills any ground force in it or entering it, for good. Aircraft can fly over. A city it hits can never be taken or rebuilt.', airlift: 'Fuel for 30, no weapons. Has 4 places: 1 for each infantry, 2 for a tank, artillery or an APC. Infantry inside an APC rides free. Loads in your cities and drops on any land below or beside it, enemies and cities included.', transport: 'Loads only in port, unloads anywhere. Has 8 places: 1 for each infantry, 2 for a tank, an APC or artillery. Infantry inside an APC rides free. Nearly helpless.', destroyer: 'Fast. Can bombard land beside it at half strength. The only piece that sees submarines.', submarine: 'Unseen. Doubled attack, and its torpedoes hit three times as hard.', carrier: 'Carries 10 fighters and refuels any number.', battleship: 'Hits twice as hard as other ships, and bombards coasts.' }[t]; return `<tr><td style="white-space:nowrap">${D.name}</td><td>${D.str}</td><td>${D.move}</td><td>${D.cost}</td><td>${n}</td></tr>`; }).join('')}</table>
  <h2>Stacks</h2><p>Pieces in one sector can move as a stack. Press M to take them all, or switch pieces on and off in the bar. A stack goes as far as its slowest piece; whoever has moves left can then go on without it. Against an enemy, one piece of the stack goes in at a time.</p>
  <h2>Ground</h2><p>Pieces see 2 sectors, or 3 from high ground. Hills and mountains hide what is beyond them, and so does a forest unless you look down on it; aircraft see over both. Troops in a forest stay hidden until something enters their sector or flies over it, or until they fire. Attacking from higher ground or out of a forest doubles your strength for the attack; attacking uphill or into a forest halves it. Click any sector to see what it is.</p>
  <h2>Drops</h2><p>A piece dropped on an enemy fights until it wins, is driven off or is destroyed. Dropped on a city, it must clear the defenders, and then infantry storms it, whether it dropped on its own or in an APC. Tanks and artillery cannot take a city.</p>
  <h2>Attacking what you cannot see</h2><p>Artillery, fighters and bombers attack a sector, not a piece. Press D and click a sector in reach, such as a forest you suspect. Whatever hides there can be hit and is revealed by it; if nothing is there, the attack is spent.</p>
  <h2>Climate</h2><p>Each climate has rules of its own. The line under the planet's name shows the weather; click it to read them.</p>${Object.entries(ABOUT).map(([k, A]) => `<h3>${WORLDS[k].name}</h3>${A.rules.map(([a, b]) => `<p><b>${a}.</b> ${b}</p>`).join('')}`).join('')}
  <h2>Anti-aircraft guns</h2><p>Every enemy city fires on aircraft that come beside it or attack it, once a day at each. It brings down one in five fighters, bombers and airlifters, with everything aboard, and one in ten nuclear bombers. Your cities do the same. Neutral cities have no guns.</p>
  <h2>Fighting</h2><p>Pieces with more than one move can attack twice a day. You can see damage: a tank unit loses a tank for each point of strength and an APC unit a vehicle, while ships and large aircraft smoke, burn and list. At half strength or less a unit is crippled: half speed, and one attack. A damaged unit that ends its day in one of your cities (for a ship, a port) is repaired there: it stays put for 2 days and is then at full strength. Ships in port fight at an eighth of their strength. To take a defended city, first destroy everything in it. Shelling or strafing an enemy city with nothing in it sets its production back a day.</p>
  <div class="foot"><button class="go" data-act="dismiss">Close</button></div></div>`);
}
export function pauseScreen({ quality: q, fx, amb, muted, hours, level, over }) {
  const vol = (k, t, v) => `<div class="row"><label for="v-${k}">${t}</label><input id="v-${k}" type="range" min="0" max="1" step="0.05" value="${v}" data-act="vol" data-k="${k}" ${muted ? 'disabled' : ''}></div>`;
  screen(`<div class="sheet" style="width:min(430px,94vw)"><h1>Imperium</h1>${level ? `<p>Enemy level ${level} of 15. ${levelNote(level)}</p>` : ''}${over ? '' : '<p>The game saves itself in this browser as you play. Save it to a file to keep a copy or move it to another computer.</p>'}<div class="files">${over ? '' : '<button data-act="savefile">Save to a file</button>'}<button data-act="loadfile">Load from a file</button></div><div class="row"><h2>Graphics</h2><div class="seg">${['low', 'medium', 'high'].map((k) => `<button data-act="quality" data-v="${k}" class="${q === k ? 'on' : ''}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div></div><div class="row"><h2>Time of day</h2><div class="seg">${[['hours', 'Passing'], ['day', 'Day'], ['sunset', 'Sunset'], ['night', 'Night']].map(([k, t]) => `<button data-act="hours" data-v="${k}" class="${hours === k ? 'on' : ''}">${t}</button>`).join('')}</div></div><h2>Sound</h2>${vol('fx', 'Battle and alerts', fx)}${vol('amb', 'Background', amb)}<button id="mute" data-act="sound">${muted ? 'Turn sound on' : 'Turn sound off'}<kbd>O</kbd></button><div class="foot"><button class="go" data-act="dismiss">${over ? 'Back to the planet' : 'Back to the war'}</button><button data-act="home">Title screen</button>${over ? '<button data-act="results">Results</button>' : '<button data-act="yield">Surrender</button>'}</div></div>`);
}
/** Cities held, day by day: you in gold, the enemy in red. */
function warChart(H) {
  const W = 480, T = 110, first = H[0][0], last = H.at(-1)[0], top = Math.max(4, ...H.flatMap((h) => [h[1], h[2]])); if (last - first < 5) return '';
  const X = (d) => 26 + (d - first) / (last - first) * (W - 32), Y = (n) => 8 + (1 - n / top) * (T - 16), line = (k, c) => `<path d="${H.map((h, i) => `${i ? 'L' : 'M'}${X(h[0]).toFixed(1)} ${Y(h[k]).toFixed(1)}`).join('')}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>`;
  return `<h2>Cities held</h2><svg class="war" viewBox="0 0 ${W} ${T + 18}" role="img" aria-label="Cities held by each side over the war">${[0, top].map((n) => `<path d="M26 ${Y(n)}H${W - 6}" stroke="rgba(190,210,230,.2)"/><text x="20" y="${Y(n) + 4}" text-anchor="end">${n}</text>`).join('')}${line(2, '#ff5b70')}${line(1, '#f0b02c')}<text x="26" y="${T + 14}">Day ${first}</text><text x="${W - 6}" y="${T + 14}" text-anchor="end">Day ${last}</text></svg>`;
}
export function overScreen(o) {
  const won = o.winner === 0, name = esc(o.planet), quit = o.how === 'surrender', hard = o.level > 8 ? ` It was a harder fight than most: enemy level ${o.level} of 15.` : '';
  const end = won ? (quit ? `The enemy laid down its arms on day ${o.day}. Every city it still held is yours.` : `The enemy lost its last city on day ${o.day}. No one is left to contest the planet.`) + hard
    : quit ? `You surrendered on day ${o.day}, with ${plural(o.cities, 'city', 'cities')} still yours. The planet belongs to the enemy.` : `You lost your last city on day ${o.day}. The planet belongs to the enemy.`;
  const ash = o.ruins ? ` ${o.ruins === 1 ? 'One city is' : `${o.ruins} cities are`} gone for good, under nuclear wasteland.` : '', E = o.enemy, r = (t, a, b) => `<tr><td>${t}</td><td>${a}</td><td>${b}</td></tr>`;
  screen(`<div class="sheet over" style="width:min(540px,94vw)"><h1 class="${won ? 'won' : 'lost'}">${won ? `${name} is yours` : `${name} is lost`}</h1><p>${end}${ash}</p>${warChart(o.history)}<table><tr><th></th><th>You</th><th>Enemy</th></tr>${r(`Cities at the end, of ${o.cityCount}`, o.cities, E.cities)}${r('Units built', o.built, E.built)}${r('Units lost', o.lost, E.lost)}</table><div class="foot"><button class="go" data-act="home">Choose another planet</button><button data-act="again">Play this planet again</button><button data-act="dismiss">Look around</button></div></div>`);
}
export function replaceScreen(o, now, open) { screen(`<div class="sheet" style="width:min(460px,94vw)"><h1>Load ${esc(o.planet)}, day ${o.day}?</h1><p>It takes the place of your game on ${esc(now.planet)}, day ${now.day}.${open ? ' To keep that one, save it to a file first.' : ''}</p><div class="foot"><button class="go" data-act="replace">Load it</button>${open ? '<button data-act="savefile">Save the current game first</button>' : ''}<button data-act="dismiss">Cancel</button></div></div>`); }
export function askScreen(title, text, yes, act, no = 'Not yet') { screen(`<div class="sheet" style="width:min(440px,94vw)"><h1>${title}</h1><p>${text}</p><div class="foot"><button class="go" data-act="${act}">${yes}</button><button data-act="dismiss">${no}</button></div></div>`); }
