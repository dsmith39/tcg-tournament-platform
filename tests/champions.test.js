// Pokémon Champions rules and math, tested against the shipped data.json and calc.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const data = require('../pokemon-champions/data.json');
const calc = require('../pokemon-champions/calc.js');
const core = require('../pokemon-champions/core.js')(data);

const set = (species, extra = {}) => ({ ...core.emptySet(), species, ...extra });
const LEGAL = `Rillaboom @ Assault Vest
Ability: Grassy Surge
Level: 50
EVs: 32 HP / 15 Atk / 6 SpD / 13 Spe
Adamant Nature
- Fake Out
- Grassy Glide
- Wood Hammer
- High Horsepower

Heatran (M) @ Heatranite
Ability: Flash Fire
EVs: 32 HP / 32 SpA / 2 SpD
Modest Nature
- Heat Wave
- Earth Power
- Flash Cannon
- Protect

Kitty (Incineroar) (M) @ Sitrus Berry
Ability: Intimidate
EVs: 32 HP / 17 Def / 17 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Throat Chop
- Parting Shot

Garchomp @ Choice Scarf
Ability: Rough Skin
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Dragon Claw
- Earthquake
- Rock Slide
- Stomping Tantrum`;
const team = (paste, format = 'doubles') => core.cleanTeam({ name: 'Test', format, sets: core.parsePaste(paste).sets });

test('data is complete and dated', () => {
  assert.match(data.meta.regulation.id, /^M-[A-Z]$/);
  assert.ok(data.meta.regulation.start < data.meta.regulation.end);
  for (const species of Object.values(data.species)) {
    assert.equal(species.stats.length, 6, species.name);
    assert.ok(species.moves.length && species.abilities.length && species.types.length, species.name);
    for (const move of species.moves) assert.ok(data.moves[move], `${species.name} ${move}`);
    for (const ability of species.abilities) assert.ok(core.findAbility(ability), `${species.name} ${ability}`);
    if (species.mega) assert.ok(core.stoneFor(species), `${species.name} has no stone`);
  }
});

test('level 50 stats match the Smogon calculator for every Pokémon', () => {
  const generation = calc.Generations.get(0);
  for (const species of Object.values(data.species)) {
    core.STATS.forEach((stat, index) => {
      for (const [points, nature] of [[0, 'Serious'], [32, 'Adamant'], [17, 'Jolly'], [32, 'Timid'], [5, 'Bold'], [9, 'Calm']]) {
        assert.equal(core.calcStat(index, species.stats[index], points, nature),
          calc.calcStat(generation, stat, species.stats[index], 31, points, 50, nature), `${species.name} ${stat} ${points} ${nature}`);
      }
    });
  }
});

test('a legal team passes, and survives paste and share round trips', () => {
  const legal = team(LEGAL);
  const report = core.checkTeam(legal);
  assert.deepEqual([report.status, report.errors, report.todo], ['legal', [], []]);
  assert.equal(legal.sets[2].species, 'Incineroar');
  assert.deepEqual(core.parsePaste(core.formatPaste(legal)).sets, legal.sets.slice(0, 4));
  assert.deepEqual(core.decodeTeam(core.encodeTeam(legal)), legal);
});

test('every kind of mistake is caught', () => {
  const errorsFor = (...sets) => core.checkTeam(core.cleanTeam({ sets })).errors.join('\n');
  assert.match(errorsFor(set('Koraidon')), /isn't available/);
  assert.match(errorsFor(set('Garchomp'), set('Garchomp')), /same species/);
  assert.match(errorsFor(set('Garchomp', { item: 'Life Orb' }), set('Rillaboom', { item: 'Life Orb' })), /already on Garchomp/);
  assert.match(errorsFor(set('Garchomp', { item: 'Heatranite' })), /doesn't Mega Evolve it/);
  assert.match(errorsFor(set('Garchomp', { item: 'Booster Energy' })), /isn't available/);
  assert.match(errorsFor(set('Garchomp', { ability: 'Intimidate' })), /can't have Intimidate/);
  assert.match(errorsFor(set('Garchomp', { sp: [32, 32, 32, 0, 0, 0] })), /96 Stat Points/);
  assert.match(errorsFor(set('Incineroar', { moves: ['Knock Off'] })), /can't learn Knock Off/);
  assert.match(errorsFor(set('Incineroar', { moves: ['Fake Out', 'Fake Out'] })), /same move twice/);
  assert.match(errorsFor(set('Rillaboom', { item: 'Assault Vest', moves: ['Protect'] })), /Assault Vest blocks/);
  assert.match(errorsFor(set('Heatran-Mega')), /normal form/);
});

test('singles needs 3 and doubles needs 4', () => {
  const three = LEGAL.split('\n\n').slice(0, 3).join('\n\n');
  assert.equal(core.checkTeam(team(three, 'singles')).status, 'legal');
  assert.equal(core.checkTeam(team(three, 'doubles')).status, 'unfinished');
});

test('Scarlet and Violet EVs are cleared with a warning', () => {
  const { sets, problems } = core.parsePaste('Garchomp @ Life Orb\nEVs: 252 Atk / 4 SpD / 252 Spe\nJolly Nature\n- Earthquake');
  assert.deepEqual(sets[0].sp, [0, 0, 0, 0, 0, 0]);
  assert.match(problems[0], /EVs from another game/);
});

test('names resolve the way players type them', () => {
  assert.equal(core.findSpecies('Mega Charizard Y').name, 'Charizard-Mega-Y');
  assert.equal(core.findSpecies('Alolan Ninetales').name, 'Ninetales-Alola');
  assert.equal(core.findSpecies('Wash Rotom').name, 'Rotom-Wash');
  assert.equal(core.findSpecies('Vivillon-Polar').name, 'Vivillon');
  assert.equal(core.findSpecies('constructor'), null);
});

test('broken share links and saved data never throw', () => {
  for (const bad of ['', '%%%', 'bm90IGpzb24', btoa('[1,2,3]'), btoa('["a","b",[[1]]]')]) core.decodeTeam(bad);
  assert.equal(core.decodeTeam('%%%'), null);
  assert.equal(core.cleanTeam({ format: '__proto__', sets: [null, { sp: 'x', moves: 5 }] }).sets.length, 6);
});

test('type math counts abilities, Megas and shared weaknesses', () => {
  assert.equal(core.damageTaken('Fire', ['Steel', 'Fire'], 'Flash Fire'), 0);
  assert.equal(core.damageTaken('Ground', ['Fire', 'Steel'], ''), 4);
  const report = core.coverage(team(LEGAL));
  assert.equal(report.defense.find((row) => row.type === 'Ground').taken[1], 4);
  assert.ok(report.attacks.includes('Ground') && !report.holes.includes('Fire'));
  assert.equal(core.megaOf(team(LEGAL).sets[1]).name, 'Heatran-Mega');
});

// Expected numbers come from pokemon/tools/pkc.mjs, the Pokémon team's own
// calculator command line, on 2026-12-24 (library/meta-doubles.md).
test('damage matches the known results', () => {
  const regidrago = set('Regidrago', { item: 'Dragon Fang', ability: "Dragon's Maw", nature: 'Timid', sp: [2, 0, 0, 32, 0, 32] });
  const sneasler = set('Sneasler', { item: 'White Herb', nature: 'Adamant', sp: [2, 32, 0, 0, 0, 32] });
  const rillaboom = set('Rillaboom', { item: 'Assault Vest', ability: 'Grassy Surge', nature: 'Adamant', sp: [32, 32, 0, 0, 0, 2] });
  const heatran = set('Heatran', { item: 'Shuca Berry', ability: 'Flash Fire', nature: 'Modest', sp: [32, 0, 0, 32, 0, 2] });
  const run = (...args) => { const r = core.damage(calc, ...args); return [r.lowPercent, r.highPercent]; };
  const near = (actual, expected) => expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) <= 0.11, `${actual} vs ${expected}`));
  near(run(regidrago, sneasler, 'Dragon Energy'), [109.6, 129.9]);
  near(run(regidrago, rillaboom, 'Dragon Energy'), [61.4, 72.9]);
  near(run(regidrago, heatran, 'Dragon Energy'), [34.8, 40.9]);
  near(run(rillaboom, heatran, 'High Horsepower', { terrain: 'Grassy' }), [56.6, 66.7]);
  near(run(sneasler, heatran, 'Close Combat'), [109.1, 128.3]);
  assert.equal(core.damage(calc, regidrago, set('Whimsicott'), 'Dragon Energy').high, 0);
  assert.equal(core.damage(calc, regidrago, sneasler, 'Protect'), null);
});

test('every damaging move runs for every Pokémon without throwing', () => {
  const target = set('Garchomp');
  for (const species of Object.values(data.species)) {
    for (const move of species.moves.slice(0, 12)) core.damage(calc, set(species.name), target, move);
  }
  for (const id of Object.keys(data.moves)) core.damage(calc, set('Garchomp'), set('Rillaboom'), id);
});

// Last Respects is 50 power, plus 50 for every fainted ally. The expected rolls
// come from the published damage formula written out here, not from the engine.
test('Last Respects gains 50 power for every fainted ally', () => {
  const user = set('Basculegion'), target = set('Rillaboom');
  const attack = core.statsOf(core.findSpecies('Basculegion'))[1];
  const defense = core.statsOf(core.findSpecies('Rillaboom'))[2];
  const halfDown = (value) => Math.ceil(value - 0.5);
  const expected = (power) => {
    const base = Math.floor(Math.floor((22 * power * attack) / defense) / 50) + 2;
    return [85, 100].map((roll) => halfDown((Math.floor((base * roll) / 100) * 6144) / 4096));
  };
  assert.deepEqual(expected(50), [34, 42]);
  for (const [fallen, power] of [[0, 50], [1, 100], [2, 150], [3, 200], [5, 300]]) {
    const result = core.damage(calc, { ...user, fallen }, target, 'Last Respects');
    assert.deepEqual([result.low, result.high], expected(power), `${fallen} fainted`);
    if (fallen) assert.match(result.notes.join(' '), new RegExp(`${power} power`), `${fallen} fainted`);
    else assert.deepEqual(result.notes, []);
  }
});

test('fainted allies changes nothing but Last Respects and Supreme Overlord', () => {
  const target = set('Garchomp');
  // Recorded from main before the Last Respects fix.
  [[61, 73], [67, 81], [73, 87], [79, 94], [85, 102], [93, 109]].forEach((expected, fallen) => {
    const result = core.damage(calc, set('Kingambit', { ability: 'Supreme Overlord', fallen }), target, 'Iron Head');
    assert.deepEqual([result.low, result.high], expected, `Supreme Overlord, ${fallen} fainted`);
  });
  const rolls = (move, fallen) => {
    const result = core.damage(calc, set('Basculegion', { fallen }), target, move);
    return result && [result.low, result.high];
  };
  for (const id of Object.keys(data.moves)) {
    if (id !== 'lastrespects') assert.deepEqual(rolls(id, 5), rolls(id, 0), id);
  }
});

// The Pokédex and Speed Tiers searches, as the page runs them.
const species = Object.values(data.species);
const dexNames = (text, megas) => species.filter((entry) => core.dexShows(entry, text, megas)).map((entry) => entry.name);
const speedNames = (text) => core.speedRows(text).map((entry) => entry.name);

test('both searches find every Pokémon by its exact name', () => {
  for (const entry of species) {
    assert.ok(dexNames(entry.name).includes(entry.name), `Pokédex: ${entry.name}`);
    const row = core.speedRows(entry.name).find((shown) => shown.name === entry.name);
    assert.ok(row, `Speed Tiers: ${entry.name}`);
    assert.equal(row.stats[5], entry.stats[5], entry.name);
  }
});

test('both searches understand the names players use, and part of a name', () => {
  for (const [typed, name] of [['Mega Garchomp', 'Garchomp-Mega'], ['Alolan Ninetales', 'Ninetales-Alola'], ['Wash Rotom', 'Rotom-Wash'],
    ['Hisuian Arcanine', 'Arcanine-Hisui'], ['mega charizard y', 'Charizard-Mega-Y'], ['mega charizard', 'Charizard-Mega-X'], ['galarian slow', 'Slowking-Galar'], ['garch', 'Garchomp']]) {
    assert.ok(dexNames(typed).includes(name), `Pokédex: ${typed}`);
    assert.ok(speedNames(typed).includes(name), `Speed Tiers: ${typed}`);
  }
  assert.deepEqual(dexNames('Alolan Ninetales'), ['Ninetales-Alola']);
  assert.deepEqual(speedNames('Wash Rotom'), ['Rotom-Wash']);
  for (const nothing of ['Koraidon', 'Mega Koraidon', 'qqqq', 'constructor']) {
    assert.deepEqual([dexNames(nothing), speedNames(nothing)], [[], []], nothing);
  }
});

test('search keeps the Mega filter and the shared Speed rows', () => {
  assert.ok(!dexNames('Mega Garchomp', false).length);
  assert.ok(!dexNames('').some((name) => name === 'Aegislash-Blade'), 'battle only forms stay out until asked for by name');
  const all = core.speedRows('');
  assert.equal(all.length, new Set(species.map((entry) => `${entry.num}|${entry.stats[5]}`)).size);
  assert.ok(all.some((entry) => entry.name === 'Rotom') && !all.some((entry) => entry.name === 'Rotom-Wash'));
});

// PP as Champions shows it. The values are Serebii's Champions move pages, read
// 2026-12-26; the 32 moves are the ones QA compared in the live review.
const SEREBII_PP = 'Growth 20, Screech 20, Crabhammer 12, Rock Slide 12, Slash 20, Bone Rush 12, Steel Wing 20, Metal Sound 20, Iron Head 16, Crush Grip 8, Frost Breath 12, Night Daze 12, Moonblast 16, First Impression 12, Spirit Shackle 12, Fire Lash 16, Trop Kick 16, Beak Blast 8, Snipe Shot 16, Snap Trap 16, Apple Acid 12, Grav Apple 12, Meteor Assault 8, Dire Claw 16, Psyshield Bash 12, Mountain Gale 12, Infernal Parade 16, Make It Rain 8, Syrup Bomb 12, Hard Press 12, Last Respects 12, Protect 8, Revival Blessing 1, Struggle 1, King\'s Shield 8, Forest\'s Curse 20';

test('PP matches the Champions move pages', () => {
  for (const pair of SEREBII_PP.split(', ')) {
    const [, name, pp] = pair.match(/^(.+) (\d+)$/);
    assert.equal(core.findMove(name).pp, Number(pp), name);
  }
  for (const move of Object.values(data.moves)) {
    assert.ok([1, 8, 12, 16, 20, null].includes(move.pp), `${move.name} ${move.pp}`);
  }
});

const SHOWDOWN_RULES = `
  init() {
    for (const i in this.data.Moves) {
      if (this.data.Moves[i].pp > 20) {
        this.modData('Moves', i).pp = 20;
      }
    }
  },
  calculatePP(move, ppUps) {
    return move.noPPBoosts ? move.pp : (move.pp / 5 + 1) * 4;
  },`;

test('the import works out PP from the Showdown rule, and stops if the rule moves', () => {
  const { ppFrom } = require('../scripts/import-champions-data.js');
  const pp = ppFrom(SHOWDOWN_RULES);
  assert.deepEqual([5, 10, 15, 20, 40].map((base) => pp({ pp: base })), [8, 12, 16, 20, 20]);
  assert.equal(pp({ pp: 1, noPPBoosts: true }), 1);
  assert.equal(pp({ pp: 1 }), null, 'the rule has no whole answer, so nothing is guessed');
  for (const changed of ['', SHOWDOWN_RULES.replace('* 4', '* 5'), SHOWDOWN_RULES.replace('pp > 20', 'pp > 30'), SHOWDOWN_RULES.replace('calculatePP', 'oldPP')]) {
    assert.throws(() => ppFrom(changed), /PP rule/);
  }
});
