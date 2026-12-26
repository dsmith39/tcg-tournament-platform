/*
 * Pokémon Champions rules and math. No DOM in here, so the browser page
 * (champions.js) and the Node tests share one implementation.
 *
 *   const core = createChampionsCore(data);   // data is data.json
 *
 * A set is { species, item, ability, nature, sp: [hp, atk, def, spa, spd, spe], moves: [] }
 * with display names as strings. A team is { id, name, format, sets: [six sets] }.
 *
 * Champions isn't Scarlet and Violet. Stat Points replace EVs (66 total, 32 at
 * most in one stat, 1 point is 1 stat at level 50), IVs are always perfect, and
 * everything battles at level 50.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.createChampionsCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const STAT_LABELS = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'];
  const STAT_ALIASES = {
    hp: 0, atk: 1, attack: 1, def: 2, defense: 2, spa: 3, spatk: 3, specialattack: 3,
    spd: 4, spdef: 4, specialdefense: 4, spe: 5, speed: 5
  };
  const SP_TOTAL = 66;
  const SP_MAX = 32;
  const TEAM_SIZE = 6;
  const FORMATS = { doubles: { label: 'Doubles', bring: 4 }, singles: { label: 'Singles', bring: 3 } };
  const TYPE_IMMUNITIES = {
    levitate: 'Ground', eartheater: 'Ground', flashfire: 'Fire', wellbakedbody: 'Fire', waterabsorb: 'Water',
    stormdrain: 'Water', dryskin: 'Water', voltabsorb: 'Electric', lightningrod: 'Electric', motordrive: 'Electric',
    sapsipper: 'Grass'
  };

  const toId = (value) => String(value ?? '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
  const clampSp = (value) => Math.max(0, Math.min(SP_MAX, Math.floor(Number(value)) || 0));
  const emptySet = () => ({ species: '', item: '', ability: '', nature: '', sp: [0, 0, 0, 0, 0, 0], moves: ['', '', '', ''] });

  return function createChampionsCore(data) {
    const aliases = {};
    for (const [id, species] of Object.entries(data.species)) {
      for (const name of species.cosmetic || []) aliases[toId(name)] ??= id;
    }
    const REGIONS = { alolan: 'alola', galarian: 'galar', hisuian: 'hisui', paldean: 'paldea' };
    const typeNames = Object.keys(data.types);
    const natureIds = Object.fromEntries(Object.keys(data.natures).map((name) => [toId(name), name]));

    function findSpecies(name) {
      const id = toId(name);
      if (!id) return null;
      const words = String(name).toLowerCase().trim().split(/[\s-]+/);
      const tries = [id, aliases[id]];
      if (words[0] === 'mega') {
        const last = words[words.length - 1];
        tries.push(/^[xyz]$/.test(last) ? `${toId(words.slice(1, -1).join(''))}mega${last}` : `${toId(words.slice(1).join(''))}mega`);
      }
      if (REGIONS[words[0]]) tries.push(toId(words.slice(1).join('')) + REGIONS[words[0]]);
      if (words[1] === 'rotom') tries.push(`rotom${words[0]}`);
      return tries.map((key) => (Object.hasOwn(data.species, key ?? '') ? data.species[key] : null)).find(Boolean) || null;
    }
    const finder = (table) => (name) => (Object.hasOwn(table, toId(name)) ? table[toId(name)] : null);
    const findMove = finder(data.moves);
    const findItem = finder(data.items);
    const findAbility = finder(data.abilities);
    const findNature = (name) => natureIds[toId(name)] || null;

    // What players call a form, where that isn't how its name is written:
    // "Mega Charizard X", "Alolan Ninetales", "Wash Rotom".
    function spokenNames(name) {
      let match;
      if ((match = name.match(/^(.+)-Mega(?:-([XYZ]))?$/))) return [['mega', `mega${toId(match[1])}${toId(match[2])}`]];
      if ((match = name.match(/^Rotom-(.+)$/))) return [['', `${toId(match[1])}rotom`]];
      for (const [word, region] of Object.entries(REGIONS)) {
        const parts = name.split('-');
        if (parts.some((part) => toId(part) === region)) return [[word, word + toId(parts.filter((part) => toId(part) !== region).join(''))]];
      }
      return [];
    }
    // Does a search box's text mean this Pokémon? Any part of its name counts.
    function matchesName(species, text) {
      const id = toId(text);
      if (!id || findSpecies(text) === species) return true;
      if ([species.name, ...(species.cosmetic || [])].some((name) => toId(name).includes(id))) return true;
      return spokenNames(species.name).some(([word, spoken]) => id.startsWith(word) && spoken.startsWith(id));
    }
    // The Pokédex list. Forms that only exist mid battle stay out, except Megas,
    // unless one is asked for by name.
    const dexShows = (species, text = '', megas = true) =>
      (species.mega ? megas : !species.battleOnly || findSpecies(text) === species) && matchesName(species, text);
    // Speed Tiers: forms with the same Speed share a row, named for the one searched for.
    function speedRows(text = '') {
      const rows = new Map();
      for (const species of Object.values(data.species)) {
        const key = `${species.num}|${species.stats[5]}`;
        rows.set(key, [...(rows.get(key) || []), species]);
      }
      const exact = findSpecies(text);
      return [...rows.values()]
        .map((forms) => (forms.includes(exact) ? exact : forms.find((species) => matchesName(species, text))))
        .filter(Boolean);
    }

    function calcStat(index, base, points = 0, nature = '') {
      if (index === 0) return base + points + 75;
      const [plus, minus] = data.natures[nature] || [];
      const percent = STATS[index] === plus ? 110 : STATS[index] === minus ? 90 : 100;
      return Math.floor(((base + points + 20) * percent) / 100);
    }
    const statsOf = (species, sp = [], nature = '') => species.stats.map((base, index) => calcStat(index, base, sp[index], nature));
    const spTotal = (sp) => sp.reduce((total, points) => total + points, 0);

    // The Mega a set turns into, or null when its item isn't a stone for it.
    function megaOf(set) {
      const species = findSpecies(set.species);
      const stone = findItem(set.item)?.megaOf;
      if (!species || !stone) return null;
      const pair = stone.find(([from]) => toId(from) === toId(species.name)) || stone.find(([from]) => toId(from) === toId(species.base));
      return pair ? findSpecies(pair[1]) : null;
    }
    const stoneFor = (mega) => Object.values(data.items).find((item) => item.megaOf?.some(([, to]) => to === mega.name)) || null;
    // Every item a species can use: the ordinary ones, plus only its own stones.
    const itemsFor = (species) => Object.values(data.items)
      .filter((item) => !item.megaOf || !species || item.megaOf.some(([from]) => [species.name, species.base].includes(from)));
    const speedOf = (set) => {
      const species = findSpecies(set.species);
      if (!species) return null;
      const speed = calcStat(5, species.stats[5], set.sp[5], set.nature);
      return toId(set.item) === 'choicescarf' ? Math.floor(speed * 1.5) : speed;
    };

    // ---------- Teams ----------
    // Accepts anything (localStorage, a shared link) and returns a safe team.
    function cleanTeam(input) {
      const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
      const sets = (Array.isArray(input?.sets) ? input.sets : []).slice(0, TEAM_SIZE).map((raw) => ({
        species: text(raw?.species, 40), item: text(raw?.item, 40), ability: text(raw?.ability, 40), nature: text(raw?.nature, 20),
        sp: STATS.map((_, index) => clampSp(raw?.sp?.[index])),
        moves: [0, 1, 2, 3].map((index) => text(raw?.moves?.[index], 40))
      }));
      while (sets.length < TEAM_SIZE) sets.push(emptySet());
      return {
        id: text(input?.id, 40), name: text(input?.name, 60) || 'My team',
        format: Object.hasOwn(FORMATS, input?.format) ? input.format : 'doubles', sets
      };
    }

    function parsePaste(source) {
      const problems = [];
      const chunks = String(source).replace(/\r/g, '').trim().split(/\n\s*\n/).filter((chunk) => chunk.trim() && !/^===/.test(chunk.trim()));
      const sets = chunks.map((chunk) => {
        const lines = chunk.split('\n').map((line) => line.trim()).filter(Boolean);
        const at = lines[0].split(/\s+@\s+/);
        const head = at[0].replace(/\s*\((M|F)\)\s*$/, '');
        const nickname = head.match(/\(([^()]+)\)\s*$/);
        const typed = (nickname ? nickname[1] : head).trim();
        const set = { ...emptySet(), species: findSpecies(typed)?.name || typed, item: findItem(at[1])?.name || (at[1] || '').trim(), moves: [] };
        for (const line of lines.slice(1)) {
          let match;
          if ((match = line.match(/^Ability:\s*(.+)$/i))) set.ability = findAbility(match[1])?.name || match[1].trim();
          else if ((match = line.match(/^(?:EVs|SPs|Stat Points):\s*(.+)$/i))) {
            for (const part of match[1].split('/')) {
              const piece = part.trim().match(/^(\d+)\s+(.+)$/);
              const index = piece ? STAT_ALIASES[toId(piece[2])] : undefined;
              if (index === undefined) problems.push(`${set.species}: can't read the Stat Points "${part.trim()}".`);
              else set.sp[index] = Number(piece[1]);
            }
          } else if ((match = line.match(/^(\w+) Nature$/i))) set.nature = findNature(match[1]) || match[1];
          else if ((match = line.match(/^[-–]\s*(.+)$/))) set.moves.push(findMove(match[1])?.name || match[1].trim());
          else if (!/^(Level|Shiny|Gender|IVs|Happiness|Tera Type):/i.test(line)) problems.push(`${set.species}: skipped the line "${line}".`);
        }
        if (set.sp.some((points) => points > SP_MAX)) {
          problems.push(`${set.species}: ${set.sp.join(' / ')} looks like EVs from another game, so the Stat Points were cleared. Champions allows ${SP_MAX} per stat and ${SP_TOTAL} in total.`);
          set.sp = [0, 0, 0, 0, 0, 0];
        }
        if (set.moves.length > 4) problems.push(`${set.species}: only the first 4 moves were kept.`);
        return set;
      });
      if (sets.length > TEAM_SIZE) problems.push(`Only the first ${TEAM_SIZE} Pokémon were kept.`);
      return { sets: sets.slice(0, TEAM_SIZE), problems };
    }

    const formatSp = (sp) => sp.map((points, index) => (points ? `${points} ${STAT_LABELS[index]}` : '')).filter(Boolean).join(' / ');
    const formatPaste = (team) => team.sets.filter((set) => set.species).map((set) => [
      set.species + (set.item ? ` @ ${set.item}` : ''),
      set.ability && `Ability: ${set.ability}`,
      'Level: 50',
      spTotal(set.sp) && `EVs: ${formatSp(set.sp)}`,
      set.nature && `${set.nature} Nature`,
      ...set.moves.filter(Boolean).map((move) => `- ${move}`)
    ].filter(Boolean).join('\n')).join('\n\n');

    // Share links carry the whole team, so nothing is stored on a server.
    function encodeTeam(team) {
      const compact = [team.name, team.format, team.sets.filter((set) => set.species)
        .map((set) => [set.species, set.item, set.ability, set.nature, set.sp, set.moves.filter(Boolean)])];
      const bytes = new TextEncoder().encode(JSON.stringify(compact));
      return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function decodeTeam(code) {
      try {
        const binary = atob(String(code).replace(/-/g, '+').replace(/_/g, '/'));
        const [name, format, sets] = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))));
        if (!Array.isArray(sets) || !sets.length) return null;
        return cleanTeam({ name, format, sets: sets.map(([species, item, ability, nature, sp, moves]) => ({ species, item, ability, nature, sp, moves })) });
      } catch (error) {
        return null;
      }
    }

    // errors break a rule, todo is what's still missing, notes are legal but worth a look.
    function checkTeam(team) {
      const errors = [], todo = [], notes = [];
      const sets = team.sets.filter((set) => set.species);
      const { bring } = FORMATS[team.format];
      const seenSpecies = {}, seenItems = {};
      let stones = 0;

      for (const set of sets) {
        const error = (message) => errors.push(`${set.species}: ${message}`);
        const species = findSpecies(set.species);
        if (!species) { error("isn't available in this regulation."); continue; }
        if (species.mega || species.battleOnly) { error('add the normal form. It changes during the battle.'); continue; }
        if (seenSpecies[species.num]) error(`same species as ${seenSpecies[species.num]}. A team can't repeat one.`);
        seenSpecies[species.num] ||= set.species;

        if (!set.ability) todo.push(`${set.species}: pick an Ability.`);
        else if (!species.abilities.some((ability) => toId(ability) === toId(set.ability))) error(`can't have ${set.ability}.`);

        if (!set.item) notes.push(`${set.species} has no item.`);
        else {
          const item = findItem(set.item);
          if (!item) error(`${set.item} isn't available in Champions.`);
          else {
            if (seenItems[item.name]) error(`${item.name} is already on ${seenItems[item.name]}. A team can't repeat an item.`);
            seenItems[item.name] ||= set.species;
            if (item.megaOf) {
              stones += 1;
              if (!megaOf(set)) error(`${item.name} doesn't Mega Evolve it.`);
            }
          }
        }

        const total = spTotal(set.sp);
        if (total > SP_TOTAL) error(`${total} Stat Points. The limit is ${SP_TOTAL}.`);
        else if (total < SP_TOTAL) notes.push(`${set.species} has ${SP_TOTAL - total} Stat Points left to spend.`);
        set.sp.forEach((points, index) => { if (points > SP_MAX) error(`${points} points in ${STAT_LABELS[index]}. The limit per stat is ${SP_MAX}.`); });
        if (!set.nature) notes.push(`${set.species} has no Stat Alignment.`);
        else if (!findNature(set.nature)) error(`there's no Stat Alignment called ${set.nature}.`);

        const moves = set.moves.filter(Boolean);
        if (!moves.length) todo.push(`${set.species}: pick at least one move.`);
        else if (moves.length < 4) notes.push(`${set.species} knows only ${moves.length} ${moves.length === 1 ? 'move' : 'moves'}.`);
        if (new Set(moves.map(toId)).size !== moves.length) error('has the same move twice.');
        for (const name of moves) {
          const move = findMove(name);
          if (!move) error(`${name} isn't available in Champions.`);
          else if (!species.moves.includes(toId(move.name))) error(`can't learn ${move.name} in Champions.`);
          else if (toId(set.item) === 'assaultvest' && move.category === 'Status') error(`Assault Vest blocks ${move.name}.`);
        }
      }

      if (sets.length < bring) todo.unshift(`${FORMATS[team.format].label} needs at least ${bring} Pokémon. You have ${sets.length}.`);
      else if (sets.length < TEAM_SIZE) notes.push(`${TEAM_SIZE - sets.length} of ${TEAM_SIZE} slots are open.`);
      if (stones > 1) notes.push(`${stones} Mega Stones. Only one Pokémon can Mega Evolve per battle.`);
      return { status: errors.length ? 'illegal' : todo.length ? 'unfinished' : 'legal', errors, todo, notes };
    }

    // ---------- Types ----------
    const effectiveness = (attacking, defending) => defending.reduce((total, type) => total * (data.types[attacking]?.[type] ?? 1), 1);
    const damageTaken = (attacking, types, ability) => (TYPE_IMMUNITIES[toId(ability)] === attacking ? 0 : effectiveness(attacking, types));

    function coverage(team) {
      const members = team.sets.map((set) => ({ set, species: findSpecies(set.species) })).filter((entry) => entry.species);
      const defense = typeNames.map((type) => {
        const taken = members.map(({ set, species }) => damageTaken(type, species.types, set.ability));
        const megas = members.map(({ set }) => { const mega = megaOf(set); return mega ? damageTaken(type, mega.types, mega.abilities[0]) : null; });
        const weak = taken.filter((value) => value > 1).length, resist = taken.filter((value) => value < 1).length;
        return { type, taken, megas, weak, resist, gap: weak >= 3 && resist < 2 };
      });
      const attacks = [...new Set(members.flatMap(({ set }) => set.moves.map(findMove)).filter((move) => move && move.category !== 'Status').map((move) => move.type))];
      const holes = typeNames.filter((type) => !attacks.some((attack) => effectiveness(attack, [type]) > 1));
      return { members, defense, attacks, holes };
    }

    // ---------- Damage ----------
    // `calc` is the bundled Smogon calculator (calc.js). Generation 0 is Champions.
    // Sides are sets plus { boosts: [6], status, hpPercent, fallen }.
    function damage(calc, attacker, defender, moveName, field = {}) {
      const generation = calc.Generations.get(0);
      const notes = [];
      const move = findMove(moveName);
      if (!move || move.category === 'Status') return null;

      const build = (side) => {
        const species = findSpecies(side.species);
        if (!species) return null;
        const item = findItem(side.item)?.name;
        const ability = side.ability || species.abilities[0];
        if (item && !generation.items.get(toId(item))) notes.push(`The calculator doesn't know ${item}, so its effect isn't counted.`);
        if (!generation.abilities.get(toId(ability))) notes.push(`The calculator doesn't know ${ability}, so its effect isn't counted.`);
        const byStat = (values = []) => Object.fromEntries(STATS.map((stat, index) => [stat, values[index] || 0]));
        const { hp, ...boosts } = byStat(side.boosts);
        const options = {
          level: 50, nature: side.nature || 'Serious', evs: byStat(side.sp), item, ability, boosts, status: side.status || '',
          alliesFainted: side.fallen || 0,
          overrides: { types: species.types, baseStats: byStat(species.stats), weightkg: species.weight }
        };
        if (!generation.species.get(toId(species.name))) options.overrides.name = species.name;
        const pokemon = new calc.Pokemon(generation, species.name, options);
        const percent = side.hpPercent ?? 100;
        if (percent < 100) pokemon.originalCurHP = Math.max(1, Math.floor((pokemon.maxHP() * percent) / 100));
        return pokemon;
      };
      const source = build(attacker), target = build(defender);
      if (!source || !target) return null;

      // The engine counts fainted allies for Supreme Overlord but not for Last
      // Respects, so its power is worked out here. Five is the most a team can lose.
      let power = move.power;
      let raised = '';
      const fallen = Math.max(0, Math.min(5, Math.floor(Number(attacker.fallen)) || 0));
      if (toId(move.name) === 'lastrespects' && fallen) {
        power = move.power * (1 + fallen);
        raised = `${power} power, ${fallen} fainted ${fallen === 1 ? 'ally' : 'allies'}`;
      }

      const known = generation.moves.get(toId(move.name));
      const options = { isCrit: !!field.crit };
      if (!known) {
        options.overrides = { name: move.name, basePower: move.power, type: move.type, category: move.category, flags: move.flags || {}, priority: move.priority, target: move.target };
        notes.push(`The calculator doesn't know ${move.name}, so this is its plain power and type only.`);
      } else if (power > 1 && known.basePower !== power) options.overrides = { basePower: power };

      const result = calc.calculate(generation, source, target, new calc.Move(generation, move.name, options), new calc.Field({
        gameType: field.format === 'singles' ? 'Singles' : 'Doubles',
        weather: field.weather || undefined, terrain: field.terrain || undefined,
        attackerSide: { isHelpingHand: !!field.helpingHand, isTailwind: !!field.tailwind },
        defenderSide: { isReflect: !!field.reflect, isLightScreen: !!field.lightScreen, isAuroraVeil: !!field.auroraVeil, isFriendGuard: !!field.friendGuard }
      }));
      const [low, high] = result.range();
      const maxHp = target.maxHP();
      const percent = (value) => Math.floor((value / maxHp) * 1000) / 10;
      return {
        move, raised, low, high, maxHp, lowPercent: percent(low), highPercent: percent(high),
        ko: high > 0 ? result.kochance(false).text : '', summary: high > 0 ? result.fullDesc('%', false) : '',
        spread: field.format !== 'singles' && ['allAdjacent', 'allAdjacentFoes'].includes(move.target), notes: [...new Set(notes)]
      };
    }

    return {
      data, STATS, STAT_LABELS, SP_TOTAL, SP_MAX, TEAM_SIZE, FORMATS, typeNames, toId, clampSp, emptySet,
      findSpecies, matchesName, dexShows, speedRows, findMove, findItem, findAbility, findNature, calcStat, statsOf, spTotal, formatSp, megaOf, stoneFor, itemsFor, speedOf,
      cleanTeam, parsePaste, formatPaste, encodeTeam, decodeTeam, checkTeam, effectiveness, damageTaken, coverage, damage
    };
  };
});
