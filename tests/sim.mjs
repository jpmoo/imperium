// Computer against computer: node tests/sim.mjs [games] [size] [world] [level]
import { Game } from '../web/js/engine/game.js';
import { playTurn } from '../web/js/engine/ai.js';
const [n = 6, size = 'planet', world = 'temperate', level = 8] = process.argv.slice(2);
let wins = [0, 0, 0];
for (let s = 1; s <= n; s++) {
  const g = Game.create({ seed: s * 1013, size, world, level: +level }); const t = Date.now(), made = {}, trace = []; let fights = 0;
  while (!g.over && g.day <= 600) {
    playTurn(g); g.endTurn();
    for (const e of g.drain()) { if (e.t === 'built') made[e.type] = (made[e.type] || 0) + 1; if (e.t === 'fight') fights++; }
    if (g.side === 0 && [20, 40, 80, 120, 200, 300].includes(g.day)) trace.push(`d${g.day}:${g.mine(0).length}-${g.mine(1).length}`);
  }
  wins[g.over ? g.over.winner : 2]++;
  console.log(`#${s} cities ${g.cities.length} | ${g.over ? 'side ' + g.over.winner + ' day ' + g.over.day : 'UNFINISHED'} | ${trace.join(' ')} | fights ${fights} | ${JSON.stringify(made)} | ${Date.now() - t}ms`);
}
console.log('wins', wins);
