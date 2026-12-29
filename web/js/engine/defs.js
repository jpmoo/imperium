// The pieces and the numbers behind them. Everything that needs tuning is in this file.
// Costs follow the production screens pictured in the Strategic Conquest manual, which are
// quicker than the costs in its text (Fighter 8 against 10, Battleship 20 against 25, ...).
// size: places taken aboard ship (1 unless given). cap: places a carrier has.
export const UNITS = {
  army:       { name: 'Infantry',   plural: 'Infantry',    str: 1,  move: 1,  cost: 4,  domain: 'land', linger: 2 },
  apc:        { name: 'APC',        plural: 'APCs',        str: 2,  move: 2,  cost: 6,  domain: 'land', linger: 2, size: 2, cap: 2, carries: ['army'] },
  tank:       { name: 'Tank',       plural: 'Tanks',       str: 3,  move: 2,  cost: 8,  domain: 'land', linger: 2, size: 2, reach: 2 },
  artillery:  { name: 'Artillery',  plural: 'Artillery',   str: 1,  move: 1,  cost: 8,  domain: 'land', linger: 2, size: 2, range: 4, shots: 2 },
  fighter:    { name: 'Fighter',    plural: 'Fighters',    str: 1,  move: 20, cost: 8,  domain: 'air',  linger: 3, fuel: 20 },
  bomber:     { name: 'Bomber',     plural: 'Bombers',     str: 2,  move: 10, cost: 20, domain: 'air',  linger: 3, fuel: 30 },
  nuke:       { name: 'Nuclear Bomber', plural: 'Nuclear Bombers', str: 2, move: 10, cost: 60, domain: 'air', linger: 3, fuel: 30 },
  airlift:    { name: 'Airlifter',  plural: 'Airlifters',  str: 2,  move: 10, cost: 14, domain: 'air',  linger: 3, fuel: 30, cap: 4, carries: ['army', 'apc', 'tank', 'artillery'] },
  transport:  { name: 'Transport',  plural: 'Transports',  str: 3,  move: 3,  cost: 10, domain: 'sea',  linger: 0, cap: 8, carries: ['army', 'apc', 'tank', 'artillery'] },
  destroyer:  { name: 'Destroyer',  plural: 'Destroyers',  str: 3,  move: 4,  cost: 8,  domain: 'sea',  linger: 0 },
  submarine:  { name: 'Submarine',  plural: 'Submarines',  str: 3,  move: 2,  cost: 11, domain: 'sea',  linger: 0 },
  carrier:    { name: 'Carrier',    plural: 'Carriers',    str: 8,  move: 3,  cost: 15, domain: 'sea',  linger: 0, cap: 10, carries: ['fighter'] },
  battleship: { name: 'Battleship', plural: 'Battleships', str: 15, move: 3,  cost: 20, domain: 'sea',  linger: 0 },
};
export const TYPES = Object.keys(UNITS);

export const RULES = {
  captureChance: 0.6,      // an army against a city with nobody in it; the army is spent either way
  drawChance: 0.1,         // each round of a battle, the chance that the defender breaks it off
  maxRounds: 10,
  droneRange: 2, droneStrength: 0.5,      // infantry's drones: this turn and the next are spent flying them
  iceShelter: 9,           // where the sea freezes: this many of the 25 sectors around must be land
  sight: 2,                // sectors seen over open ground; one more from high ground
  footing: 2,              // attack is multiplied by this for higher ground or for coming out of forest, and divided for the reverse
  // a city's guns fire once a day at each enemy aircraft that comes beside it or attacks it: the chance of bringing it down
  flak: { fighter: 0.2, bomber: 0.2, airlift: 0.2, nuke: 0.1 },
  repairDays: 2,           // a damaged piece that ends its day in a city of its side stays there this many days, and is then as good as new
  bomberStepDays: 100,     // every so many days a bomber costs more and its blast grows by a sector
  bomberStepCost: 5,
};

export const WORLDS = {
  temperate: { name: 'Temperate', land: 0.34, blurb: 'Forest continents, broad seas.' },
  ocean:     { name: 'Ocean',     land: 0.22, blurb: 'Scattered islands. Fleets decide it.' },
  arid:      { name: 'Arid',      land: 0.47, blurb: 'Vast deserts, narrow seas. A land war.' },
  ice:       { name: 'Glacial',   land: 0.36, blurb: 'Snowfields and black water.' },
};
// What each climate does to the war. A spell of weather comes about every two weeks, lasts three or four days
// and hits both sides alike; the desert has none, but its heat never lets up.
export const CLIMATE = {
  temperate: { spell: 'Heavy rain', effect: 'Tanks and APCs move 1 sector a day.', slow: { tank: 1, apc: 1 } },
  ocean:     { spell: 'Gale', effect: 'Ships move at half speed.', gale: true },
  arid:      { heat: 0.75 },
  ice:       { spell: 'Blizzard', effect: 'Everyone sees 1 sector less.', blind: 1, ice: true },
};
export const SPELL = { every: 14, from: 4, spread: 7, days: 3 };      // in each run of `every` days, one starts `from` to `from + spread - 1` days in

export const SIZES = {
  moon:   { name: 'Moon',   w: 60,  h: 36 },
  planet: { name: 'Planet', w: 80,  h: 48 },
  giant:  { name: 'Giant',  w: 100, h: 60 },
};

// The enemy plays by your rules and sees only what it has scouted. The level (1 to 15)
// changes one thing: how fast its cities build. Level 8 is an even fight.
export const enemyRate = (level) => level <= 8 ? 0.4 + (level - 1) * (0.6 / 7) : 1 + (level - 8) * 0.1;
