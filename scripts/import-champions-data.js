/*
 * Refreshes pokemon-champions/data.json: every Pokémon, move, item and ability
 * that's usable in Pokémon Champions under the current regulation.
 *
 *   npm run champions:import
 *
 * Source: Pokémon Showdown's public Champions data (MIT). Like skills:import,
 * the operator runs this by hand and checks the JSON in. The live site only
 * ever reads the file.
 *
 * PP comes from Showdown's Champions rules, data/mods/champions/scripts.ts in
 * smogon/pokemon-showdown: base PP is capped at 20, and calculatePP returns
 * `move.noPPBoosts ? move.pp : (move.pp / 5 + 1) * 4`. The import stops if that
 * rule is gone or different. Serebii's Champions move pages are the second
 * source: all 525 moves agreed with them on 2026-12-26.
 *
 * Run it after every regulation change, and add the new regulation's dates to
 * REGULATIONS below first; the import refuses to write data it can't date.
 */
const fs = require('fs');
const path = require('path');
const calc = require('../pokemon-champions/calc.js');

const PLAY = 'https://play.pokemonshowdown.com/data';
const REPO = 'https://raw.githubusercontent.com/smogon/pokemon-showdown/master';
const OUTPUT_PATH = path.resolve(__dirname, '..', 'pokemon-champions', 'data.json');

// Dates from serebii.net/pokemonchampions/rankedbattle.shtml and
// victoryroad.pro/champions-regulations, checked 2026-12-24.
const REGULATIONS = {
  'M-D': { start: '2026-12-02', end: '2027-03-03' }
};

// Floors, not expectations: anything below these means a truncated fetch or a
// changed file format, and overwriting good data with it would gut the tools.
const MIN_SPECIES = 350;
const MIN_MOVES = 450;
const MIN_ITEMS = 140;

const toId = (value) => String(value ?? '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
}

// Reads Showdown's rule rather than assuming it, without running their code.
// Returns null where the rule gives no whole number, and the page then says the
// PP isn't confirmed.
function ppFrom(scripts) {
  const code = String(scripts).replace(/\s+/g, '');
  const cap = "if(this.data.Moves[i].pp>20){this.modData('Moves',i).pp=20;}";
  const rule = 'calculatePP(move,ppUps){returnmove.noPPBoosts?move.pp:(move.pp/5+1)*4;}';
  if (!code.includes(cap) || !code.includes(rule)) {
    throw new Error('The Champions PP rule in Showdown\'s scripts.ts is missing or has changed. Read it and update ppFrom before importing.');
  }
  return (move) => {
    const base = Math.min(move.pp, 20);
    const pp = move.noPPBoosts ? base : (base / 5 + 1) * 4;
    return Number.isInteger(pp) ? pp : null;
  };
}

// Showdown's text files are plain string tables, so read them as text and never
// run them. A `champions` block overrides the main series wording.
function parseText(source) {
  const out = {};
  for (const match of source.matchAll(/^\t"?([a-z0-9]+)"?: \{\r?\n([\s\S]*?)^\t\},/gm)) {
    const grab = (key, block, tabs) => block.match(new RegExp(`^\\t{${tabs}}${key}: ("(?:[^"\\\\]|\\\\.)*")`, 'm'))?.[1];
    const champions = match[2].match(/^\t\tchampions: \{\r?\n([\s\S]*?)^\t\t\},/m)?.[1];
    const text = (champions && (grab('shortDesc', champions, 3) || grab('desc', champions, 3)))
      || grab('shortDesc', match[2], 2) || grab('desc', match[2], 2);
    if (text) out[match[1]] = JSON.parse(text);
  }
  return out;
}

function parseTables(source) {
  const start = source.indexOf("JSON.parse('");
  if (start < 0) throw new Error('Showdown changed its teambuilder table format.');
  const body = source.slice(start + 12, source.lastIndexOf("')"))
    .replace(/\\(.)/g, (match, char) => (char === "'" || char === '\\' ? char : match));
  const tables = JSON.parse(body).champions;
  if (!tables?.learnsets || !tables.overrideTier) throw new Error('No Champions tables in the Showdown data.');
  return tables;
}

function parseItems(source, tables, text) {
  const items = {};
  const heads = [...source.matchAll(/(?:^|[{,])([a-z0-9]+):\{name:"((?:[^"\\]|\\.)*)"/g)];
  heads.forEach((head, index) => {
    const chunk = source.slice(head.index, heads[index + 1]?.index);
    const override = tables.overrideItemData[head[1]];
    const nonstandard = override && 'isNonstandard' in override
      ? override.isNonstandard
      : chunk.match(/isNonstandard:"(\w+)"/)?.[1];
    if (nonstandard) return;
    const stone = chunk.match(/megaStone:\{([^}]*)\}/)?.[1] || '';
    const megaOf = [...stone.matchAll(/"?([^:,"]+)"?:"([^"]+)"/g)].map((pair) => [pair[1], pair[2]]);
    items[head[1]] = { name: JSON.parse(`"${head[2]}"`), desc: text[head[1]] || '', ...(megaOf.length && { megaOf }) };
  });
  return items;
}

async function runImport() {
  console.log('Fetching Pokémon Champions data from Pokémon Showdown...');
  const [dexText, moveText, itemText, tableText, movesTs, itemsTs, abilitiesTs, formats, scripts] = await Promise.all([
    get(`${PLAY}/pokedex.json`), get(`${PLAY}/moves.json`), get(`${PLAY}/items.js`), get(`${PLAY}/teambuilder-tables.js`),
    get(`${REPO}/data/text/moves.ts`), get(`${REPO}/data/text/items.ts`), get(`${REPO}/data/text/abilities.ts`),
    get(`${REPO}/config/formats.ts`), get(`${REPO}/data/mods/champions/scripts.ts`)
  ]);
  const championsPP = ppFrom(scripts);

  const regulation = formats.match(/\[Gen 9 Champions\] VGC \d+ Reg (M-[A-Z])/)?.[1];
  if (!REGULATIONS[regulation]) {
    throw new Error(`Showdown is on Regulation ${regulation || 'unknown'}, which has no dates in REGULATIONS. Look them up and add them first.`);
  }

  const tables = parseTables(tableText);
  const dex = {};
  for (const [id, entry] of Object.entries(JSON.parse(dexText))) dex[id] = { ...entry, ...tables.overrideSpeciesData[id] };
  const isLegal = (id) => !!tables.overrideTier[id] && !/Illegal|CAP/.test(tables.overrideTier[id]);
  const isMega = (entry) => /Mega/.test(entry.forme || '');

  const generation = calc.Generations.get(0); // 0 is Champions in the Smogon calculator
  const moveDesc = parseText(movesTs);
  const moves = {};
  for (const [id, entry] of Object.entries(JSON.parse(moveText))) {
    const move = { ...entry, ...tables.overrideMoveData[id] };
    if (move.isNonstandard) continue;
    moves[id] = {
      name: move.name, type: move.type, category: move.category, power: move.basePower,
      accuracy: move.accuracy === true ? 0 : move.accuracy, pp: championsPP(move), priority: move.priority,
      target: move.target, desc: moveDesc[id] || '', ...(move.flags?.contact && { contact: 1 }),
      // The calculator needs these for the few moves it doesn't list itself.
      ...(!generation.moves.get(id) && { flags: move.flags || {} })
    };
  }

  // Megas and in battle forms learn nothing of their own; they share the moves
  // of the form that's actually on the team.
  function learnset(entry) {
    const battleOnly = Array.isArray(entry.battleOnly) ? entry.battleOnly[0] : entry.battleOnly;
    const from = isMega(entry) || entry.battleOnly ? dex[toId(battleOnly || entry.changesFrom || entry.baseSpecies)] || entry : entry;
    for (const id of [toId(from.name), toId(from.changesFrom), toId(from.baseSpecies)]) {
      if (tables.learnsets[id]) return Object.keys(tables.learnsets[id]).filter((move) => moves[move]).sort();
    }
    return [];
  }

  const species = {};
  const usedAbilities = new Set();
  for (const [id, entry] of Object.entries(dex)) {
    if (!isLegal(id)) continue;
    if (!entry.baseStats) continue; // cosmetic patterns; the base form lists them in `cosmetic`
    const abilities = [...new Set(Object.values(entry.abilities || {}))];
    abilities.forEach((ability) => usedAbilities.add(ability));
    species[id] = {
      name: entry.name, num: entry.num, types: entry.types,
      stats: ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map((stat) => entry.baseStats[stat]),
      abilities, weight: entry.weightkg, moves: learnset(entry),
      ...(entry.baseSpecies && { base: entry.baseSpecies }),
      ...(isMega(entry) && { mega: 1 }),
      ...(entry.battleOnly && { battleOnly: 1 }),
      ...(entry.cosmeticFormes && { cosmetic: entry.cosmeticFormes })
    };
  }

  const abilityDesc = parseText(abilitiesTs);
  const abilities = {};
  for (const name of [...usedAbilities].sort()) abilities[toId(name)] = { name, desc: abilityDesc[toId(name)] || '' };

  const items = parseItems(itemText, tables, parseText(itemsTs));

  const typeNames = [...generation.types].map((type) => type.name).filter((name) => !/\?|Stellar/.test(name));
  const typeChart = {};
  for (const attacking of typeNames) {
    typeChart[attacking] = {};
    for (const defending of typeNames) {
      const effect = generation.types.get(toId(attacking)).effectiveness[defending];
      if (effect !== 1) typeChart[attacking][defending] = effect;
    }
  }
  const natures = {};
  for (const nature of generation.natures) {
    natures[nature.name] = nature.plus && nature.plus !== nature.minus ? [nature.plus, nature.minus] : [];
  }

  const counts = [Object.keys(species).length, Object.keys(moves).length, Object.keys(items).length];
  if (counts[0] < MIN_SPECIES || counts[1] < MIN_MOVES || counts[2] < MIN_ITEMS) {
    throw new Error(`Refusing to overwrite data.json: got ${counts.join(' / ')} Pokémon / moves / items, expected at least ${MIN_SPECIES} / ${MIN_MOVES} / ${MIN_ITEMS}.`);
  }
  const unlearned = Object.values(species).filter((entry) => !entry.moves.length).map((entry) => entry.name);
  if (unlearned.length) throw new Error(`No learnset found for: ${unlearned.join(', ')}`);

  // One record per line keeps a refresh readable as a diff.
  const table = (object) => `{\n${Object.entries(object).map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`).join(',\n')}\n}`;
  const meta = { regulation: { id: regulation, ...REGULATIONS[regulation] }, updated: new Date().toISOString().slice(0, 10) };
  fs.writeFileSync(OUTPUT_PATH, `{"meta":${JSON.stringify(meta)},\n"types":${table(typeChart)},\n"natures":${JSON.stringify(natures)},\n"species":${table(species)},\n"moves":${table(moves)},\n"items":${table(items)},\n"abilities":${table(abilities)}}\n`);
  console.log(`Regulation ${regulation}: wrote ${counts[0]} Pokémon and forms, ${counts[1]} moves, ${counts[2]} items, ${Object.keys(abilities).length} abilities.`);
}

module.exports = { ppFrom };

if (require.main === module) {
  runImport().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
