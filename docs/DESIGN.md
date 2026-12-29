# Imperium: design notes

## The shape of the game

One planet, two sides, one city each. A war ends when a side holds no cities or surrenders.

- `Game.create({ seed, size, world, level, planet })` makes a planet; the same five values always make the same one.
- `game.outcome()` returns the result: winner, how it ended, days taken, cities held, surviving pieces by type, pieces built, lost and destroyed on each side, and the cities each side held day by day (`game.history`). When the war is over, `game.reveal()` lifts the fog.
- `engine/savefile.js` turns a game into a file and checks one that comes in: every number, position and order, and nothing in a name that could read as markup.

## What follows the manual

Pieces with the manual's strength, movement and fuel; one piece at a time per city; ships only from ports; infantry alone takes cities and is spent doing it; eight infantry to a transport and ten fighters to a carrier; two attacks a day, one when crippled; ships in port defending at an eighth; doubled attacks for submarines, for fighters against aircraft and for destroyers against submarines; submarines hidden from all but destroyers; sighted armies staying visible two more days, aircraft three; bombers that cost more and hit wider every hundred days; sleep, wake, destination, patrol, load, stack move, skip; air rally points; the enemy offering surrender.

## Where it differs, and why

- **Build times.** The manual's text and its pictured screens disagree. The screens are quicker, so those are used (Fighter 8 days, Transport 10, Battleship 20).
- **Combat odds.** The manual gives no formula. Each round the attacker hits with chance √attack / (√attack + √defense), using the manual's multipliers; one round in ten the defender breaks it off for a draw. A submarine's torpedo takes 3 strength; a battleship's shell, 2; a fighter's hit on aircraft, 2.
- **Taking a city** succeeds six times in ten. The manual gives no figure.
- **Explore** replaces random movement. Aircraft on it keep enough fuel to get home.
- **Ground forces have rally points too**, not only aircraft.
- **Four ground pieces instead of one.** The manual has a single army. Here it is Infantry (strength 1, 1 move, 4 days), the APC (2, 2 moves, 6 days) the Tank (3, 2 moves, 8 days) and Artillery (1, 1 move, 8 days). Only infantry takes cities. An APC carries two infantry; getting aboard or off takes the infantry its day, as with a transport. A transport has eight places: an infantry takes one, a tank, an APC or artillery two, and infantry inside an APC rides free.
- **Moves that could only fail are refused** (a ship onto rocks, a submarine against land). Flights beyond fuel are warned about once, then allowed, as in the manual.
- **Enemy level** changes one thing: how fast enemy cities build, from 40% of your speed at level 1, to even at 8, to 170% at 15. New games start at 8. The enemy sees only what it has scouted.
- **Strikes from a distance** (not in the manual). Each shot takes at most 1 strength and cannot be answered. Artillery fires twice a day, up to four sectors, at what its side can see, with a fighter's strength (1). Infantry on foot sends drones up to two sectors, to scout or to strike at strength 0.5, and spends that turn and the next on it; it still defends itself. A fighter strafes an enemy city in two passes at its own strength, and each miss carries a one in four chance of being shot down. Shelling or strafing an undefended enemy city sets its production back a day.
- **Terrain counts** (`engine/terrain.js`; the picture is drawn from the same numbers). Each land sector is low ground, hills or mountains, and may be forest. Troops attacking from higher ground or out of a forest have their strength doubled for the attack; uphill or into a forest, halved. Movement is not affected.
- **Sight** is 2 sectors, 3 from high ground (the manual: 1). Higher ground blocks the view beyond it, and so does forest, except from above. Troops in a forest are hidden until their sector is entered or they fire.
- **Tanks reach 2 sectors** with a clear view: one round per attack, which only another tank can answer.
- **Airlifters** (strength 2, 10 moves, fuel 30, 14 days, unarmed) have four places (1 for infantry on foot, 2 for a tank, artillery or an APC, whose own infantry rides free), load in any city of yours and drop on any land below or beside them. A drop on an enemy is fought to a finish; a drop on a city ends with infantry storming it, dropped on foot or in an APC. A piece driven off lands in the nearest free sector.
- **Transports load only in port**, at no cost in moves, and unload onto any shore the same day.
- **Nuclear bombers** (60 days, otherwise as bombers) destroy everything in one sector and turn it and the land around it into wasteland for good; a city hit is gone. Woods and fields burn away, but the ground keeps its height. Ground forces in the ring, or that ever enter it, are destroyed. Aircraft can cross, and ships are unaffected. The enemy builds them only when it is losing badly.
- **Attacks on a sector.** Artillery, fighters and bombers may attack any sector in reach, seen or not. Something hidden there can be hit and is revealed; an empty sector costs the attack. The computer does not yet fire blind.
- **Climates** (not in the manual; numbers in `CLIMATE` and `SPELL`). Temperate: heavy rain holds tanks and APCs to 1 sector a day. Ocean: gales halve ships' moves. Arid: aircraft always carry a quarter less fuel. Glacial: pack ice in bays and straits carries ground forces and ends the day of any ship that enters it, never beside a port; blizzards cut sight by 1. Spells come about every 14 days for 3 or 4 days, worked out from the seed and the day, and hit both sides alike. Games saved before climates existed go on without them.
- **Anti-aircraft guns.** An enemy city fires once a day at each aircraft that comes beside it or attacks it: 1 in 5 for fighters, bombers and airlifters (with all aboard), 1 in 10 for nuclear bombers. Neutral cities have none. This replaces the old risk on a strafing pass that missed. Aircraft under orders prefer an equally short way out of reach.
- **Damage and repair.** Damage shows: a tank unit is drawn as three tanks and an APC unit as two vehicles, one for each point of strength, and those lost are left burning where they were hit; ships and large aircraft scorch, smoke, burn and list. A damaged unit that ends its day in a city of its side (a port, for a ship) stays there 2 days (`RULES.repairDays`) and is then at full strength. The manual mends a ship a point a day.
- **Stacks** move at the pace of the slowest piece and can be split at any time. Only one piece of a stack attacks at a time. Ground pieces and ships cannot march as one stack, and aircraft only within a day's move of it.
