/*
 * Pokémon Champions section: hub, Pokédex, team builder, damage calculator and
 * Speed tiers, all under /champions. No login and no API: the data ships as
 * data.json, the rules live in core.js, and teams stay in this browser.
 *
 * tcg-frontend.js owns the router and calls Champions.render() whenever the
 * section becomes active. Everything in here renders into #champions-root.
 */
window.Champions = (function () {
    const ASSETS = '/pokemon-champions';
    const STORAGE_KEY = 'champions-teams';
    const VIEWS = [
        ['/champions', 'Overview'], ['/champions/teams', 'Team Builder'], ['/champions/damage', 'Damage Calculator'],
        ['/champions/speed', 'Speed Tiers'], ['/champions/dex', 'Pokédex']
    ];
    const WEATHER_ABILITIES = { drizzle: 'Rain', drought: 'Sun', sandstream: 'Sand', snowwarning: 'Snow' };
    const TERRAIN_ABILITIES = { grassysurge: 'Grassy', electricsurge: 'Electric', psychicsurge: 'Psychic', mistysurge: 'Misty' };

    let core = null;
    let corePromise = null;
    let calcPromise = null;
    let path = '/champions';
    let store = null;       // { teams: [], current: id }
    let slot = 0;           // selected slot in the team builder
    let pasteOpen = false;
    const dex = { show: 'pokemon', text: '', type: '', knows: '', sort: 'name', megas: true };
    const speed = { mine: '', tailwind: false, text: '' };
    const newSide = (species) => ({ ...core.emptySet(), species, ability: core.findSpecies(species).abilities[0], boosts: [0, 0, 0, 0, 0, 0], status: '', hpPercent: 100, fallen: 0 });
    let battle = null;      // { atk, def, move, field }

    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const root = () => document.getElementById('champions-root');
    const $ = (id) => document.getElementById(id);
    const by = (key) => (a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
    const chip = (type) => `<span class="champ-type champ-type-${type.toLowerCase()}">${type}</span>`;
    const option = (value, label, selected) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
    const link = (to, label, className = '') => `<a href="${esc(to)}" class="${className}" data-champ-link>${label}</a>`;
    const dexPath = (species) => `/champions/dex/${core.toId(species.name)}`;
    const speciesList = (filter = () => true) => Object.values(core.data.species).filter(filter).sort(by('name'));
    const onTeam = (species) => !species.mega && !species.battleOnly;
    const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

    // ---------- Loading ----------
    function loadCore() {
        corePromise ||= fetch(`${ASSETS}/data.json`).then((response) => {
            if (!response.ok) throw new Error(`data.json answered ${response.status}`);
            return response.json();
        }).then((data) => { core = createChampionsCore(data); loadStore(); }).catch((error) => { corePromise = null; throw error; });
        return corePromise;
    }
    // The calculator is about 860 KB before compression, so only the damage page loads it.
    function loadCalc() {
        calcPromise ||= new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = `${ASSETS}/calc.js`;
            script.onload = () => (window.ChampionsCalc ? resolve(window.ChampionsCalc) : reject(new Error('calc.js did not load')));
            script.onerror = () => reject(new Error('calc.js did not load'));
            document.head.appendChild(script);
        }).catch((error) => { calcPromise = null; throw error; });
        return calcPromise;
    }

    // ---------- Saved teams ----------
    const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const blankTeam = (name) => ({ ...core.cleanTeam({ name }), id: newId() });
    function loadStore() {
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (error) { saved = null; }
        const teams = (Array.isArray(saved?.teams) ? saved.teams : []).map(core.cleanTeam).map((team) => ({ ...team, id: team.id || newId() }));
        if (!teams.length) teams.push(blankTeam('Team 1'));
        store = { teams, current: teams.some((team) => team.id === saved?.current) ? saved.current : teams[0].id };
    }
    function saveStore() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (error) {
            addNotification("This browser wouldn't save your team. Copy it as text to keep it.", 'warning');
        }
    }
    const team = () => store.teams.find((entry) => entry.id === store.current);
    function addTeam(entry) {
        const added = { ...entry, id: newId() };
        store.teams.push(added);
        store.current = added.id;
        slot = 0;
        saveStore();
    }

    // ---------- Shared set editor ----------
    function setEditor(prefix, set, options = {}) {
        const species = core.findSpecies(set.species);
        const names = (list) => list.map((name) => `<option value="${esc(name)}"></option>`).join('');
        const field = (key, label, control) => `<div class="champ-field"><label for="${prefix}-${key}">${label}</label>${control}</div>`;
        const input = (key, value, list, placeholder) => `<input type="text" id="${prefix}-${key}" data-set="${prefix}" data-key="${key}" value="${esc(value)}" list="${list}" placeholder="${placeholder}" autocomplete="off" spellcheck="false">`;
        const abilities = species ? species.abilities : [];
        const abilityOptions = [...new Set([...abilities, ...(set.ability ? [set.ability] : [])])];
        const natures = Object.entries(core.data.natures).map(([name, [plus, minus]]) => {
            const label = (stat) => core.STAT_LABELS[core.STATS.indexOf(stat)];
            return option(name, plus ? `${name} (up ${label(plus)}, down ${label(minus)})` : `${name} (neutral)`, set.nature);
        }).join('');
        const moves = species ? species.moves.map((id) => core.data.moves[id].name).sort() : [];
        return `
            <div class="champ-editor">
                ${field('species', 'Pokémon', input('species', set.species, options.all ? 'champ-dl-all' : 'champ-dl-team', 'Start typing a name'))}
                <div class="champ-types" id="${prefix}-types">${species ? species.types.map(chip).join('') : ''}</div>
                <div class="champ-row">
                    ${field('ability', 'Ability', `<select id="${prefix}-ability" data-set="${prefix}" data-key="ability"><option value="">Pick one</option>${abilityOptions.map((name) => option(name, name, set.ability)).join('')}</select>`)}
                    ${field('item', 'Item', input('item', set.item, `${prefix}-dl-items`, 'None'))}
                </div>
                ${field('nature', 'Stat Alignment', `<select id="${prefix}-nature" data-set="${prefix}" data-key="nature"><option value="">None picked</option>${natures}</select>`)}
                <fieldset class="champ-sp">
                    <legend>Stat Points <span id="${prefix}-sp-left"></span></legend>
                    ${core.STAT_LABELS.map((label, index) => `
                        <div class="champ-sp-row">
                            <label for="${prefix}-sp-${index}">${label}</label>
                            <input type="range" min="0" max="32" value="${set.sp[index]}" data-set="${prefix}" data-sp="${index}" id="${prefix}-sp-${index}">
                            <input type="number" min="0" max="32" value="${set.sp[index]}" data-set="${prefix}" data-sp="${index}" id="${prefix}-spn-${index}" aria-label="${label} Stat Points">
                            <output id="${prefix}-stat-${index}"></output>
                        </div>`).join('')}
                </fieldset>
                ${options.moves ? `<div class="champ-moves" role="group" aria-label="Moves">${[0, 1, 2, 3].map((index) => `<input type="text" id="${prefix}-move-${index}" data-set="${prefix}" data-move="${index}" value="${esc(set.moves[index])}" list="${prefix}-dl-moves" placeholder="Move ${index + 1}" aria-label="Move ${index + 1}" autocomplete="off" spellcheck="false">`).join('')}</div>` : ''}
                <datalist id="${prefix}-dl-items">${names(core.itemsFor(species).map((item) => item.name).sort())}</datalist>
                <datalist id="${prefix}-dl-moves">${names(moves)}</datalist>
            </div>`;
    }
    function updateStats(prefix, set) {
        const species = core.findSpecies(set.species);
        const stats = species ? core.statsOf(species, set.sp, set.nature) : [];
        core.STATS.forEach((_, index) => { const output = $(`${prefix}-stat-${index}`); if (output) output.textContent = stats[index] ?? ''; });
        const left = core.SP_TOTAL - core.spTotal(set.sp);
        const label = $(`${prefix}-sp-left`);
        if (label) {
            label.textContent = left < 0 ? `${-left} over the limit of ${core.SP_TOTAL}` : `${left} of ${core.SP_TOTAL} left`;
            label.classList.toggle('champ-bad', left < 0);
        }
    }
    const datalists = () => `
        <datalist id="champ-dl-team">${speciesList(onTeam).map((species) => `<option value="${esc(species.name)}"></option>`).join('')}</datalist>
        <datalist id="champ-dl-all">${speciesList().map((species) => `<option value="${esc(species.name)}"></option>`).join('')}</datalist>`;

    // Applies one edited field to a set. Returns true when the whole editor has to redraw.
    function applyField(set, el) {
        const value = el.value.trim();
        if (el.dataset.sp !== undefined) { set.sp[el.dataset.sp] = core.clampSp(value); return false; }
        if (el.dataset.move !== undefined) { set.moves[el.dataset.move] = core.findMove(value)?.name || value; el.value = set.moves[el.dataset.move]; return false; }
        if (el.dataset.key === 'item') { set.item = core.findItem(value)?.name || value; el.value = set.item; return false; }
        if (el.dataset.key !== 'species') { set[el.dataset.key] = value; return false; }
        const species = core.findSpecies(value);
        const name = species?.name || value;
        if (name === set.species) { el.value = name; return false; }
        Object.assign(set, core.emptySet(), { species: name, ability: species?.abilities.length === 1 ? species.abilities[0] : '' });
        return true;
    }
    // Leaving a field by pressing a button commits the field first. Redrawing right
    // then would replace the button mid press and lose the click, so a commit waits
    // for the press to finish, then puts focus back by id.
    let pressing = false;
    const waiting = [];
    function redraw(draw) {
        const run = () => {
            if (!root().querySelector('#champ-view')) return;
            const id = document.activeElement?.id;
            draw();
            if (id && document.activeElement?.id !== id) $(id)?.focus();
        };
        if (pressing) waiting.push(run); else setTimeout(run, 0);
    }
    function onPressEnd() {
        pressing = false;
        setTimeout(() => waiting.splice(0).forEach((run) => run()), 0);
    }
    const mirrorSp = (el) => {
        const value = core.clampSp(el.value);
        [`${el.dataset.set}-sp-${el.dataset.sp}`, `${el.dataset.set}-spn-${el.dataset.sp}`].forEach((id) => { const other = $(id); if (other && other !== el) other.value = value; });
    };

    // ---------- Hub ----------
    function hub() {
        const card = (to, title, text) => link(to, `<h3>${title}</h3><p>${text}</p>`, 'champ-card');
        return `
            <p class="champ-lead">Free tools built on the Champions rules, not Scarlet and Violet's. No account needed.</p>
            <div class="champ-cards">
                ${card('/champions/teams', 'Team Builder', 'Build six, see right away if the team is legal, find shared weaknesses, and send it to a friend with one link.')}
                ${card('/champions/damage', 'Damage Calculator', 'Pick two Pokémon and see every attack ranked, with weather, terrain, boosts, and Mega Evolutions.')}
                ${card('/champions/speed', 'Speed Tiers', 'Type your Speed and see who you beat, who ties you, and who moves first.')}
                ${card('/champions/dex', 'Pokédex', 'Every Pokémon, move, item, and Ability you can use right now, with the Champions text.')}
            </div>
            <h2>What's different in Champions</h2>
            <ul class="champ-facts">
                <li><strong>Stat Points, not EVs.</strong> Each Pokémon gets 66, with 32 at most in one stat. One point is one stat at level 50.</li>
                <li><strong>Everyone is level 50</strong> with perfect IVs.</li>
                <li><strong>Doubles brings 4, singles brings 3,</strong> from a team of up to 6.</li>
                <li><strong>No repeats.</strong> One of each species and one of each item per team.</li>
                <li><strong>One Mega Evolution per battle.</strong> There's no Terastallization in the current rules.</li>
                <li><strong>Movepools changed.</strong> Incineroar can't learn Knock Off here, for example, so check before you copy an old set.</li>
            </ul>`;
    }

    // ---------- Team builder ----------
    function teamsView() {
        const current = team();
        return `
            ${datalists()}
            <div class="champ-toolbar">
                <div class="champ-field"><label for="champ-team-select">Team</label><select id="champ-team-select">${store.teams.map((entry) => option(entry.id, entry.name, store.current)).join('')}</select></div>
                <div class="champ-field"><label for="champ-team-name">Name</label><input type="text" id="champ-team-name" maxlength="60" value="${esc(current.name)}"></div>
                <div class="champ-field"><label for="champ-team-format">Format</label><select id="champ-team-format">${Object.entries(core.FORMATS).map(([key, { label, bring }]) => option(key, `${label} (bring ${bring})`, current.format)).join('')}</select></div>
            </div>
            <div class="champ-actions">
                <button type="button" class="btn" data-act="share">Copy Share Link</button>
                <button type="button" class="btn secondary" data-act="copy">Copy as Text</button>
                <button type="button" class="btn secondary" data-act="paste" aria-expanded="${pasteOpen}">Import Text</button>
                <button type="button" class="btn secondary" data-act="new-team">New Team</button>
                <button type="button" class="btn secondary" data-act="delete-team">Delete Team</button>
            </div>
            <div class="champ-panel" id="champ-paste" ${pasteOpen ? '' : 'hidden'}>
                <label for="champ-paste-text">Paste a team in Showdown format. It opens as a new team.</label>
                <textarea id="champ-paste-text" rows="8" spellcheck="false"></textarea>
                <button type="button" class="btn" data-act="import">Import Team</button>
            </div>
            <div class="champ-slots" id="champ-slots">${current.sets.map((_, index) => `<button type="button" class="champ-slot" data-slot="${index}"></button>`).join('')}</div>
            <div class="champ-columns">
                <div class="champ-panel" id="champ-team-editor"></div>
                <div id="champ-team-report"></div>
            </div>
            <p class="champ-note">Teams save in this browser only. Use the share link to move one to another device.</p>`;
    }
    function drawTeamEditor() {
        const set = team().sets[slot];
        $('champ-team-editor').innerHTML = setEditor('team', set, { moves: true }) + (set.species ? `
            <div class="champ-actions">
                <button type="button" class="btn secondary" data-act="calc-team">Open in Damage Calculator</button>
                <button type="button" class="btn secondary" data-act="clear-slot">Clear Slot</button>
            </div>` : '');
        updateTeam();
    }
    function updateTeam() {
        const current = team();
        updateStats('team', current.sets[slot]);
        document.querySelectorAll('#champ-slots .champ-slot').forEach((button, index) => {
            const set = current.sets[index];
            button.innerHTML = set.species ? `<strong>${esc(set.species)}</strong><span>${esc(set.item || 'No item')}</span>` : `<strong>Slot ${index + 1}</strong><span>Empty</span>`;
            button.setAttribute('aria-pressed', String(index === slot));
        });
        $('champ-team-report').innerHTML = teamReport(current);
    }
    function teamReport(current) {
        const report = core.checkTeam(current);
        const list = (items, className) => (items.length ? `<ul class="${className}">${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>` : '');
        const headline = { legal: `Legal in Regulation ${core.data.meta.regulation.id}`, unfinished: 'Not finished yet', illegal: `${report.errors.length} ${report.errors.length === 1 ? 'problem' : 'problems'} to fix` }[report.status];
        const { members, defense, attacks, holes } = core.coverage(current);
        const cell = (value) => {
            if (value === null || value === 1) return '<td></td>';
            const text = { 0: '0', 0.25: '¼', 0.5: '½', 2: '2×', 4: '4×' }[value] ?? `${value}×`;
            return `<td class="${value > 1 ? 'champ-weak' : 'champ-resist'}">${text}</td>`;
        };
        const megas = members.map(({ set }) => core.megaOf(set));
        const columns = members.flatMap(({ species }, index) => [[species.name, (row) => row.taken[index]], ...(megas[index] ? [[megas[index].name, (row) => row.megas[index]]] : [])]);
        const speeds = members.flatMap(({ set, species }, index) => {
            const mega = megas[index];
            return [[species.name + (core.toId(set.item) === 'choicescarf' ? ' with Choice Scarf' : ''), core.speedOf(set)],
                ...(mega ? [[mega.name, core.calcStat(5, mega.stats[5], set.sp[5], set.nature)]] : [])];
        }).sort((a, b) => b[1] - a[1]);
        return `
            <div class="champ-panel" id="champ-legality" data-status="${report.status}" role="status">
                <h3 class="champ-status champ-status-${report.status}">${headline}</h3>
                ${list(report.errors, 'champ-errors')}${list(report.todo, 'champ-todo')}${list(report.notes, 'champ-notes')}
            </div>
            ${members.length ? `
            <div class="champ-panel">
                <h3>Speed order</h3>
                <ol class="champ-speeds">${speeds.map(([name, value]) => `<li><span>${esc(name)}</span><strong>${value}</strong></li>`).join('')}</ol>
            </div>
            <div class="champ-panel">
                <h3>Type matchups</h3>
                <p>${attacks.length ? (holes.length ? `Nothing here hits these for super effective damage: ${holes.join(', ')}.` : 'Your attacks hit every type for super effective damage.') : 'Add some attacks to see what your team can hit.'}</p>
                <div class="table-wrap"><table class="champ-table champ-matchups">
                    <thead><tr><th scope="col">Hit by</th>${columns.map(([name]) => `<th scope="col">${esc(name)}</th>`).join('')}<th scope="col">Weak</th></tr></thead>
                    <tbody>${defense.map((row) => `<tr${row.gap ? ' class="champ-gap"' : ''}><th scope="row">${chip(row.type)}</th>${columns.map(([, read]) => cell(read(row))).join('')}<td>${row.weak || ''}</td></tr>`).join('')}</tbody>
                </table></div>
                <p class="champ-note">Marked rows have three or more weak Pokémon and fewer than two that resist. Counts use the normal forms, with Ability immunities.</p>
            </div>` : ''}`;
    }

    // ---------- Damage ----------
    function damageView() {
        if (!battle) battle = { atk: newSide('Garchomp'), def: newSide('Heatran'), move: 'Earthquake', field: { format: 'doubles', weather: '', terrain: '' } };
        const { field } = battle;
        const saved = store.teams.flatMap((entry) => entry.sets.map((set, index) => ({ entry, set, index })))
            .filter(({ set }) => core.findSpecies(set.species));
        const loader = (side) => (saved.length ? `<div class="champ-field"><label for="champ-load-${side}">Load from your teams</label><select id="champ-load-${side}" data-load="${side}"><option value="">Pick a Pokémon</option>${saved.flatMap(({ entry, set, index }) => {
            const mega = core.megaOf(set);
            return [option(`${entry.id}|${index}`, `${set.species} (${entry.name})`), ...(mega ? [option(`${entry.id}|${index}|mega`, `${mega.name} (${entry.name})`)] : [])];
        }).join('')}</select></div>` : '');
        const check = (key, label) => `<label class="champ-check"><input type="checkbox" data-field="${key}" ${field[key] ? 'checked' : ''}> ${label}</label>`;
        return `
            ${datalists()}
            <div class="champ-panel champ-result" id="champ-result" role="status">Loading the calculator...</div>
            <div class="champ-columns champ-columns-even">
                <div class="champ-panel"><h3>Attacker</h3>${loader('atk')}<div id="champ-atk"></div></div>
                <div class="champ-panel"><h3>Defender</h3>${loader('def')}<div id="champ-def"></div></div>
            </div>
            <div class="champ-actions"><button type="button" class="btn secondary" data-act="swap">Swap Sides</button></div>
            <div class="champ-panel">
                <h3>Field</h3>
                <div class="champ-row">
                    <div class="champ-field"><label for="champ-f-format">Format</label><select id="champ-f-format" data-field="format">${Object.entries(core.FORMATS).map(([key, { label }]) => option(key, label, field.format)).join('')}</select></div>
                    <div class="champ-field"><label for="champ-f-weather">Weather</label><select id="champ-f-weather" data-field="weather">${option('', 'None', field.weather)}${['Sun', 'Rain', 'Sand', 'Snow'].map((name) => option(name, name, field.weather)).join('')}</select></div>
                    <div class="champ-field"><label for="champ-f-terrain">Terrain</label><select id="champ-f-terrain" data-field="terrain">${option('', 'None', field.terrain)}${['Grassy', 'Electric', 'Psychic', 'Misty'].map((name) => option(name, name, field.terrain)).join('')}</select></div>
                </div>
                <div class="champ-checks">${check('crit', 'Critical hit')}${check('helpingHand', 'Helping Hand')}${check('tailwind', "Attacker's Tailwind")}${check('reflect', 'Reflect')}${check('lightScreen', 'Light Screen')}${check('auroraVeil', 'Aurora Veil')}${check('friendGuard', 'Friend Guard')}</div>
            </div>
            <div class="champ-panel" id="champ-move-list"></div>`;
    }
    function drawSide(side) {
        const state = battle[side];
        const stages = (index) => `<div class="champ-field"><label for="${side}-boost-${index}">${core.STAT_LABELS[index]} stage</label><select id="${side}-boost-${index}" data-side="${side}" data-boost="${index}">${Array.from({ length: 13 }, (_, i) => 6 - i).map((stage) => `<option value="${stage}"${stage === state.boosts[index] ? ' selected' : ''}>${stage > 0 ? `+${stage}` : stage < 0 ? `−${-stage}` : 'None'}</option>`).join('')}</select></div>`;
        const moves = (core.findSpecies(state.species)?.moves || []).map((id) => core.data.moves[id]).filter((move) => move.category !== 'Status').map((move) => move.name).sort();
        $(`champ-${side}`).innerHTML = `
            ${setEditor(side, state, { all: true })}
            <div class="champ-row">
                ${side === 'atk' ? `<div class="champ-field"><label for="champ-move">Move</label><select id="champ-move">${moves.map((name) => option(name, name, battle.move)).join('')}</select></div>` : ''}
                ${(side === 'atk' ? [1, 3] : [2, 4]).map(stages).join('')}
                <div class="champ-field"><label for="${side}-hp">HP left (%)</label><input type="number" id="${side}-hp" data-side="${side}" data-extra="hpPercent" min="1" max="100" value="${state.hpPercent}"></div>
                <div class="champ-field"><label for="${side}-status">Status</label><select id="${side}-status" data-side="${side}" data-extra="status">${[['', 'Healthy'], ['brn', 'Burned'], ['par', 'Paralyzed'], ['psn', 'Poisoned'], ['tox', 'Badly poisoned'], ['slp', 'Asleep'], ['frz', 'Frozen']].map(([value, label]) => option(value, label, state.status)).join('')}</select></div>
                ${side === 'atk' ? `<div class="champ-field"><label for="atk-fallen">Fainted allies</label><input type="number" id="atk-fallen" data-side="atk" data-extra="fallen" min="0" max="5" value="${state.fallen}"></div>` : ''}
            </div>`;
        updateStats(side, state);
    }
    // Keeps the picked move valid: hold the current one, else the first of the set's own attacks.
    function settleMove() {
        const species = core.findSpecies(battle.atk.species);
        const attacks = (species?.moves || []).map((id) => core.data.moves[id]).filter((move) => move.category !== 'Status').map((move) => move.name).sort();
        if (!attacks.includes(battle.move)) battle.move = battle.atk.moves.find((name) => attacks.includes(name)) || attacks[0] || '';
        if ($('champ-move')) $('champ-move').value = battle.move;
    }
    function settleMega(state) {
        const species = core.findSpecies(state.species);
        if (species && !state.ability) state.ability = species.abilities[0];
        if (species?.mega && !state.item) state.item = core.stoneFor(species)?.name || '';
    }
    async function drawDamage() {
        let calc;
        try { calc = await loadCalc(); } catch (error) {
            if ($('champ-result')) $('champ-result').textContent = "The calculator didn't load. Check your connection and refresh the page.";
            return;
        }
        if (!$('champ-result')) return; // the player left while it loaded
        const attacker = core.findSpecies(battle.atk.species), defender = core.findSpecies(battle.def.species);
        if (!attacker || !defender) {
            $('champ-result').textContent = `Pick ${attacker ? 'a defender' : 'an attacker'} that's in Champions.`;
            $('champ-move-list').innerHTML = '';
            return;
        }
        const run = (move) => core.damage(calc, battle.atk, battle.def, move, battle.field);
        const range = (result) => (result.high ? `${result.lowPercent.toFixed(1)}% to ${result.highPercent.toFixed(1)}%` : 'No damage');
        const result = run(battle.move);
        const hints = [battle.atk, battle.def].flatMap((side) => {
            const id = core.toId(side.ability);
            const weather = WEATHER_ABILITIES[id], terrain = TERRAIN_ABILITIES[id];
            return [weather && battle.field.weather !== weather && `${side.species}'s ${side.ability} sets ${weather}. Pick it under Field if it's up.`,
                terrain && battle.field.terrain !== terrain && `${side.species}'s ${side.ability} sets ${terrain} Terrain. Pick it under Field if it's up.`].filter(Boolean);
        });
        const over = [battle.atk, battle.def].filter((side) => core.spTotal(side.sp) > core.SP_TOTAL).map((side) => `${side.species} has more than ${core.SP_TOTAL} Stat Points, so this set isn't legal.`);
        const badItems = [battle.atk, battle.def].filter((side) => side.item && !core.findItem(side.item)).map((side) => `${side.item} isn't a Champions item, so it isn't counted.`);
        $('champ-result').innerHTML = result ? `
            <p class="champ-matchup">${esc(battle.atk.species)}'s ${esc(battle.move)} into ${esc(battle.def.species)}</p>
            <p class="champ-damage">${range(result)}</p>
            <p>${result.high ? `${result.low} to ${result.high} of ${result.maxHp} HP${result.ko ? `, ${esc(result.ko)}` : ''}.${result.spread ? ' Includes the spread damage cut.' : ''}` : `${esc(battle.def.species)} takes nothing from this.`}</p>
            ${[...over, ...badItems, ...hints, ...result.notes].map((note) => `<p class="champ-note">${esc(note)}</p>`).join('')}` : 'Pick a move that does damage.';
        const rows = attacker.moves.map(run).filter(Boolean).sort((a, b) => b.high - a.high || by('name')(a.move, b.move));
        $('champ-move-list').innerHTML = `
            <h3>Every attack ${esc(battle.atk.species)} can learn</h3>
            <div class="table-wrap"><table class="champ-table">
                <thead><tr><th scope="col">Move</th><th scope="col">Type</th><th scope="col">Damage</th><th scope="col">Knockout chance</th></tr></thead>
                <tbody>${rows.map((row) => `<tr${row.move.name === battle.move ? ' class="champ-picked"' : ''}><th scope="row"><button type="button" class="user-link" data-pick-move="${esc(row.move.name)}">${esc(row.move.name)}</button></th><td>${chip(row.move.type)}</td><td>${range(row)}</td><td>${esc(row.ko)}</td></tr>`).join('')}</tbody>
            </table></div>`;
    }

    // ---------- Speed ----------
    function speedView() {
        const members = store.teams.flatMap((entry) => core.coverage(entry).members.flatMap(({ set, species }) => {
            const mega = core.megaOf(set);
            return [[core.speedOf(set), `${species.name}, ${core.speedOf(set)} (${entry.name})`],
                ...(mega ? [[core.calcStat(5, mega.stats[5], set.sp[5], set.nature), `${mega.name}, ${core.calcStat(5, mega.stats[5], set.sp[5], set.nature)} (${entry.name})`]] : [])];
        }));
        return `
            <div class="champ-toolbar">
                <div class="champ-field"><label for="champ-speed-mine">Your Speed</label><input type="number" id="champ-speed-mine" min="1" max="999" value="${esc(speed.mine)}" placeholder="e.g. 169"></div>
                ${members.length ? `<div class="champ-field"><label for="champ-speed-team">Or use one of yours</label><select id="champ-speed-team"><option value="">Pick a Pokémon</option>${members.map(([value, label]) => `<option value="${value}">${esc(label)}</option>`).join('')}</select></div>` : ''}
                <div class="champ-field"><label for="champ-speed-text">Find a Pokémon</label><input type="text" id="champ-speed-text" value="${esc(speed.text)}" placeholder="Name" autocomplete="off"></div>
            </div>
            <div class="champ-checks"><label class="champ-check"><input type="checkbox" id="champ-speed-tailwind" ${speed.tailwind ? 'checked' : ''}> They have Tailwind (doubles their Speed)</label></div>
            <p id="champ-speed-summary" role="status"></p>
            <div class="table-wrap"><table class="champ-table" id="champ-speed-table"></table></div>`;
    }
    function drawSpeed() {
        const mine = Number(speed.mine) || 0;
        const seen = new Set();
        const all = Object.values(core.data.species).filter((species) => {
            const key = `${species.num}|${species.stats[5]}`; // forms with the same Speed share a row
            return !seen.has(key) && seen.add(key);
        }).map((species) => {
            const base = species.stats[5];
            const values = [core.calcStat(5, base, 0, 'Brave'), core.calcStat(5, base), core.calcStat(5, base, 32), core.calcStat(5, base, 32, 'Jolly')];
            values.push(species.mega ? null : Math.floor(values[3] * 1.5));
            return { species, base, values: values.map((value) => (value === null ? null : value * (speed.tailwind ? 2 : 1))) };
        }).sort((a, b) => b.base - a.base || by('name')(a.species, b.species));
        const mark = (value) => {
            if (value === null) return '<td></td>';
            if (!mine) return `<td>${value}</td>`;
            const [className, sign, words] = value < mine ? ['champ-resist', '✓', 'you move first'] : value === mine ? ['champ-tie', '=', 'Speed tie'] : ['champ-weak', '✕', 'they move first'];
            return `<td class="${className}" title="${words}">${sign} ${value}</td>`;
        };
        const rows = all.filter(({ species }) => core.toId(species.name).includes(core.toId(speed.text)));
        const beaten = all.filter(({ values }) => values[3] < mine).length;
        $('champ-speed-summary').textContent = mine ? `At ${mine} you move before ${beaten} of ${all.length} Pokémon even at their fastest without a Choice Scarf. ✓ means you move first, = is a tie, ✕ means they do.` : 'Enter your Speed to compare. Every number is at level 50.';
        $('champ-speed-table').innerHTML = `
            <thead><tr><th scope="col">Pokémon</th><th scope="col">Base</th><th scope="col">Slowest</th><th scope="col">0 SP</th><th scope="col">32 SP</th><th scope="col">Fastest</th><th scope="col">Fastest with Scarf</th></tr></thead>
            <tbody>${rows.map(({ species, base, values }) => `<tr><th scope="row">${link(dexPath(species), esc(species.name))}</th><td>${base}</td>${values.map(mark).join('')}</tr>`).join('') || '<tr><td colspan="7">No Pokémon by that name.</td></tr>'}</tbody>`;
    }

    // ---------- Pokédex ----------
    function dexView() {
        const id = path.match(/^\/champions\/dex\/([^/?#]+)/)?.[1];
        if (id) return dexEntry(core.findSpecies(decodeURIComponent(id)));
        const learnable = [...Object.values(core.data.moves), ...Object.values(core.data.abilities)].map((entry) => entry.name).sort();
        const tab = (key, label) => `<button type="button" class="format-btn${dex.show === key ? ' active' : ''}" data-dex="${key}" aria-pressed="${dex.show === key}">${label}</button>`;
        return `
            <div class="format-selector champ-tabs">${tab('pokemon', 'Pokémon')}${tab('moves', 'Moves')}${tab('items', 'Items')}${tab('abilities', 'Abilities')}</div>
            <div class="champ-toolbar">
                <div class="champ-field"><label for="champ-dex-text">Search</label><input type="text" id="champ-dex-text" value="${esc(dex.text)}" placeholder="Name" autocomplete="off"></div>
                ${['pokemon', 'moves'].includes(dex.show) ? `<div class="champ-field"><label for="champ-dex-type">Type</label><select id="champ-dex-type">${option('', 'Any type', dex.type)}${core.typeNames.map((type) => option(type, type, dex.type)).join('')}</select></div>` : ''}
                ${dex.show === 'pokemon' ? `
                <div class="champ-field"><label for="champ-dex-knows">Has move or Ability</label><input type="text" id="champ-dex-knows" value="${esc(dex.knows)}" list="champ-dl-knows" placeholder="e.g. Fake Out" autocomplete="off"><datalist id="champ-dl-knows">${learnable.map((name) => `<option value="${esc(name)}"></option>`).join('')}</datalist></div>
                <div class="champ-field"><label for="champ-dex-sort">Sort by</label><select id="champ-dex-sort">${option('name', 'Name', dex.sort)}${core.STAT_LABELS.map((label, index) => option(String(index), `Highest ${label}`, dex.sort)).join('')}</select></div>` : ''}
            </div>
            ${dex.show === 'pokemon' ? `<div class="champ-checks"><label class="champ-check"><input type="checkbox" id="champ-dex-megas" ${dex.megas ? 'checked' : ''}> Show Mega Evolutions</label></div>` : ''}
            <p id="champ-dex-count" role="status"></p>
            <div class="table-wrap"><table class="champ-table" id="champ-dex-table"></table></div>`;
    }
    const moveCells = (move) => `<td>${chip(move.type)}</td><td>${move.category}</td><td>${move.power > 1 ? move.power : ''}</td><td>${move.accuracy ? `${move.accuracy}%` : 'Never misses'}</td><td>${move.pp}</td><td>${esc(move.desc)}</td>`;
    const MOVE_HEAD = '<thead><tr><th scope="col">Move</th><th scope="col">Type</th><th scope="col">Kind</th><th scope="col">Power</th><th scope="col">Accuracy</th><th scope="col">PP</th><th scope="col">What it does</th></tr></thead>';
    function drawDex() {
        const table = $('champ-dex-table');
        if (!table) return;
        const text = core.toId(dex.text);
        const named = (entry) => core.toId(entry.name).includes(text);
        let count, words;
        if (dex.show === 'pokemon') {
            const move = core.findMove(dex.knows), ability = core.findAbility(dex.knows);
            const knows = (species) => !dex.knows.trim() || (move && species.moves.includes(core.toId(move.name))) || (ability && species.abilities.includes(ability.name));
            // Forms that only exist mid battle stay out of the list, except Megas.
            const list = speciesList((species) => (species.mega ? dex.megas : !species.battleOnly)
                && (named(species) || (species.cosmetic || []).some((name) => core.toId(name).includes(text)))
                && (!dex.type || species.types.includes(dex.type)) && knows(species));
            if (dex.sort !== 'name') list.sort((a, b) => b.stats[dex.sort] - a.stats[dex.sort]);
            count = list.length; words = ['Pokémon and form', 'Pokémon and forms'];
            table.innerHTML = `<thead><tr><th scope="col">Pokémon</th><th scope="col">Type</th><th scope="col">Abilities</th>${core.STAT_LABELS.map((label) => `<th scope="col">${label}</th>`).join('')}</tr></thead>
                <tbody>${list.map((species) => `<tr><th scope="row">${link(dexPath(species), esc(species.name))}</th><td>${species.types.map(chip).join(' ')}</td><td>${species.abilities.map(esc).join(', ')}</td>${species.stats.map((value) => `<td>${value}</td>`).join('')}</tr>`).join('')}</tbody>`;
        } else if (dex.show === 'moves') {
            const list = Object.values(core.data.moves).filter((move) => named(move) && (!dex.type || move.type === dex.type)).sort(by('name'));
            count = list.length; words = ['move', 'moves'];
            table.innerHTML = `${MOVE_HEAD}<tbody>${list.map((move) => `<tr><th scope="row"><button type="button" class="user-link" data-knows="${esc(move.name)}" title="See who learns it">${esc(move.name)}</button></th>${moveCells(move)}</tr>`).join('')}</tbody>`;
        } else {
            const abilities = dex.show === 'abilities';
            const list = Object.values(core.data[dex.show]).filter(named).sort(by('name'));
            count = list.length; words = abilities ? ['Ability', 'Abilities'] : ['item', 'items'];
            table.innerHTML = `<thead><tr><th scope="col">${abilities ? 'Ability' : 'Item'}</th><th scope="col">What it does</th></tr></thead><tbody>${list.map((entry) => `<tr><th scope="row">${abilities ? `<button type="button" class="user-link" data-knows="${esc(entry.name)}" title="See who has it">${esc(entry.name)}</button>` : esc(entry.name)}</th><td>${esc(entry.desc)}</td></tr>`).join('')}</tbody>`;
        }
        $('champ-dex-count').textContent = count ? `${count} ${words[count === 1 ? 0 : 1]}` : "Nothing matches. If you're sure of the name, it isn't usable in this regulation.";
    }
    function dexEntry(species) {
        const back = `<p>${link('/champions/dex', '← All Pokémon')}</p>`;
        if (!species) return `${back}<div class="empty-state">That Pokémon isn't available in this regulation.</div>`;
        const ability = species.abilities.length === 1 ? species.abilities[0] : '';
        const groups = {};
        for (const type of core.typeNames) (groups[core.damageTaken(type, species.types, ability)] ||= []).push(type);
        const matchup = (value, label) => (groups[value] ? `<div class="champ-matchup-row"><span>${label}</span><div>${groups[value].map(chip).join(' ')}</div></div>` : '');
        const forms = speciesList((other) => other.num === species.num && other !== species);
        const stone = species.mega && core.stoneFor(species);
        const total = species.stats.reduce((sum, value) => sum + value, 0);
        return `
            ${back}
            <h2>${esc(species.name)}</h2>
            <p>${species.types.map(chip).join(' ')} ${stone ? `Needs ${esc(stone.name)}.` : ''}</p>
            <div class="champ-actions">
                ${onTeam(species) ? `<button type="button" class="btn" data-act="add-to-team" data-species="${esc(species.name)}">Add to Team</button>` : ''}
                <button type="button" class="btn secondary" data-act="as-atk" data-species="${esc(species.name)}">Attack With It</button>
                <button type="button" class="btn secondary" data-act="as-def" data-species="${esc(species.name)}">Defend With It</button>
            </div>
            <div class="champ-columns champ-columns-even">
                <div class="champ-panel">
                    <h3>Base stats (${total} total)</h3>
                    ${species.stats.map((value, index) => `<div class="champ-bar"><span>${core.STAT_LABELS[index]}</span><strong>${value}</strong><div><i style="width:${Math.min(100, value / 1.8)}%"></i></div><small>${core.calcStat(index, value)} to ${core.calcStat(index, value, 32, { 1: 'Adamant', 2: 'Bold', 3: 'Modest', 4: 'Calm', 5: 'Jolly' }[index])}</small></div>`).join('')}
                    <p class="champ-note">The range is level 50 with 0 Stat Points, up to 32 with a helpful Stat Alignment.</p>
                </div>
                <div class="champ-panel">
                    <h3>Damage taken</h3>
                    ${matchup(4, '4×')}${matchup(2, '2×')}${matchup(0.5, '½')}${matchup(0.25, '¼')}${matchup(0, 'None')}
                    <h3>${species.abilities.length === 1 ? 'Ability' : 'Abilities'}</h3>
                    ${species.abilities.map((name) => `<p><strong>${esc(name)}.</strong> ${esc(core.findAbility(name).desc)}</p>`).join('')}
                    ${forms.length ? `<h3>Other forms</h3><p>${forms.map((form) => link(dexPath(form), esc(form.name))).join(', ')}</p>` : ''}
                </div>
            </div>
            <h3>${species.moves.length} moves in Champions</h3>
            <div class="table-wrap"><table class="champ-table">${MOVE_HEAD}<tbody>${species.moves.map((id) => core.data.moves[id]).sort(by('name')).map((move) => `<tr><th scope="row">${esc(move.name)}</th>${moveCells(move)}</tr>`).join('')}</tbody></table></div>`;
    }

    // ---------- Rendering ----------
    function shell(body) {
        const { regulation, updated } = core.data.meta;
        const ended = new Date().toISOString().slice(0, 10) >= regulation.end;
        const active = (to) => (to === '/champions' ? path === to : path.startsWith(to));
        return `
            <h1>Pokémon Champions</h1>
            <p class="champ-regulation${ended ? ' champ-ended' : ''}">${ended
                ? `Heads up: this is still Regulation ${regulation.id}, which ended ${day(regulation.end)}. Check anything new in the game until we update.`
                : `Regulation ${regulation.id}, through ${day(regulation.end)}. Data updated ${day(updated)}.`}</p>
            <nav class="champ-nav" aria-label="Pokémon Champions tools">${VIEWS.map(([to, label]) => `<a href="${to}" data-champ-link${active(to) ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
            <div id="champ-view">${body}</div>
            <p class="champ-credits">Data from <a href="https://pokemonshowdown.com" rel="noopener" target="_blank">Pokémon Showdown</a> and damage math from the <a href="https://github.com/smogon/damage-calc" rel="noopener" target="_blank">Smogon damage calculator</a>, both open source under the MIT license. The Duel Club is a fan site. It isn't affiliated with or endorsed by Nintendo, Creatures, GAME FREAK, or The Pokémon Company.</p>`;
    }
    function takeSharedTeam() {
        const code = window.location.hash.match(/^#team=(.+)$/)?.[1];
        if (!code) return;
        window.history.replaceState({}, '', '/champions/teams');
        const shared = core.decodeTeam(code);
        if (!shared) { addNotification("That share link is broken or incomplete, so there's no team to open.", 'warning'); return; }
        const same = store.teams.find((entry) => core.encodeTeam(entry) === core.encodeTeam(shared));
        if (same) store.current = same.id; else addTeam(shared);
        addNotification(`Opened ${shared.name}.`, 'success');
    }
    async function render() {
        if (!core) {
            root().innerHTML = '<div class="empty-state">Loading Pokémon Champions data...</div>';
            try { await loadCore(); } catch (error) {
                root().innerHTML = '<div class="empty-state">The Pokémon data didn\'t load. Check your connection and refresh the page.</div>';
                return;
            }
        }
        root().style.setProperty('--champ-header', `${document.querySelector('header').offsetHeight}px`);
        const view = path.split(/[?#]/)[0].split('/')[2] || '';
        if (view === 'teams') {
            takeSharedTeam();
            root().innerHTML = shell(teamsView());
            drawTeamEditor();
        } else if (view === 'damage') {
            root().innerHTML = shell(damageView());
            drawSide('atk'); drawSide('def'); settleMove();
            drawDamage();
        } else if (view === 'speed') {
            root().innerHTML = shell(speedView());
            drawSpeed();
        } else if (view === 'dex') {
            root().innerHTML = shell(dexView());
            drawDex();
        } else root().innerHTML = shell(hub());
        // Phones can't fit every tab, so bring the current one into view.
        const nav = root().querySelector('.champ-nav');
        const tab = nav?.querySelector('[aria-current]');
        if (tab) nav.scrollLeft = tab.offsetLeft - nav.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
    }
    function go(to) {
        path = to;
        updateBrowserUrl(to);
        window.scrollTo(0, 0);
        return render();
    }
    // Used by the site nav and landing page, where another section is active.
    function open(to = '/champions') {
        path = to;
        switchSection('champions');
        window.scrollTo(0, 0);
    }
    function setPathFromLocation() {
        path = window.location.pathname.replace(/\/+$/, '') || '/champions';
    }

    // ---------- Events ----------
    async function copy(text, done) {
        try { await navigator.clipboard.writeText(text); addNotification(done, 'success'); } catch (error) {
            window.prompt('Copy this:', text);
        }
    }
    function loadSide(side, set, mega) {
        const target = mega || core.findSpecies(set.species);
        battle[side] = { ...newSide(target.name), ...structuredClone(set), species: target.name, ability: mega ? mega.abilities[0] : set.ability || target.abilities[0] };
        if (side === 'atk') battle.move = '';
    }
    const actions = {
        share() { copy(`${window.location.origin}/champions/teams#team=${core.encodeTeam(team())}`, 'Share link copied.'); },
        copy() { copy(core.formatPaste(team()), 'Team copied as text.'); },
        paste() { pasteOpen = !pasteOpen; $('champ-paste').hidden = !pasteOpen; document.querySelector('[data-act="paste"]').setAttribute('aria-expanded', String(pasteOpen)); if (pasteOpen) $('champ-paste-text').focus(); },
        import() {
            const { sets, problems } = core.parsePaste($('champ-paste-text').value);
            if (!sets.some((set) => core.findSpecies(set.species))) { addNotification("There's no Champions Pokémon in that text.", 'warning'); return; }
            addTeam(core.cleanTeam({ name: `Imported team ${store.teams.length + 1}`, format: team().format, sets }));
            pasteOpen = false;
            render();
            addNotification(problems.length ? problems.join(' ') : 'Team imported.', problems.length ? 'warning' : 'success');
        },
        'new-team'() { addTeam(blankTeam(`Team ${store.teams.length + 1}`)); render(); $('champ-team-name').select(); },
        'delete-team'() {
            if (!confirm(`Delete ${team().name}? This can't be undone.`)) return;
            store.teams = store.teams.filter((entry) => entry.id !== store.current);
            if (!store.teams.length) store.teams.push(blankTeam('Team 1'));
            store.current = store.teams[0].id;
            slot = 0;
            saveStore();
            render();
        },
        'clear-slot'() { team().sets[slot] = core.emptySet(); saveStore(); drawTeamEditor(); },
        'calc-team'() {
            const set = team().sets[slot];
            if (!core.findSpecies(set.species)) return;
            battle ||= { atk: null, def: newSide('Heatran'), move: '', field: { weather: '', terrain: '' } };
            battle.field.format = team().format;
            loadSide('atk', set, null);
            go('/champions/damage');
        },
        'add-to-team'(el) {
            const index = team().sets.findIndex((set) => !set.species);
            if (index < 0) { addNotification(`${team().name} already has six Pokémon.`, 'warning'); return; }
            const species = core.findSpecies(el.dataset.species);
            team().sets[index] = { ...core.emptySet(), species: species.name, ability: species.abilities.length === 1 ? species.abilities[0] : '' };
            slot = index;
            saveStore();
            go('/champions/teams');
        },
        'as-atk'(el) { sideFromDex('atk', el.dataset.species); },
        'as-def'(el) { sideFromDex('def', el.dataset.species); },
        swap() {
            [battle.atk, battle.def] = [battle.def, battle.atk];
            battle.move = '';
            render();
        }
    };
    function sideFromDex(side, name) {
        battle ||= { atk: newSide('Garchomp'), def: newSide('Heatran'), move: '', field: { format: 'doubles', weather: '', terrain: '' } };
        battle[side] = newSide(name);
        settleMega(battle[side]);
        if (side === 'atk') battle.move = '';
        go('/champions/damage');
    }

    function onClick(event) {
        const anchor = event.target.closest('[data-champ-link]');
        if (anchor) {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return;
            event.preventDefault();
            go(anchor.getAttribute('href'));
            return;
        }
        const el = event.target.closest('button');
        if (!el) return;
        if (el.dataset.act) actions[el.dataset.act](el);
        else if (el.dataset.slot) { slot = Number(el.dataset.slot); drawTeamEditor(); }
        else if (el.dataset.pickMove) { battle.move = el.dataset.pickMove; settleMove(); drawDamage(); }
        else if (el.dataset.dex) { dex.show = el.dataset.dex; dex.text = ''; render(); }
        else if (el.dataset.knows) { Object.assign(dex, { show: 'pokemon', text: '', type: '', knows: el.dataset.knows }); render(); }
    }

    function commit(el) {
        const prefix = el.dataset.set;
        const set = prefix === 'team' ? team().sets[slot] : battle[prefix];
        const wholeEditor = applyField(set, el);
        if (el.dataset.sp !== undefined) el.value = set.sp[el.dataset.sp];
        if (prefix === 'team') {
            saveStore();
            redraw(() => { if ($('champ-team-editor')) (wholeEditor ? drawTeamEditor : updateTeam)(); });
            return;
        }
        if (wholeEditor) settleMega(set);
        redraw(() => {
            if (!$(`champ-${prefix}`)) return;
            if (wholeEditor) { drawSide(prefix); settleMove(); } else updateStats(prefix, set);
            drawDamage();
        });
    }

    function onInput(event) {
        const el = event.target;
        if (el.dataset.sp !== undefined) {
            const set = el.dataset.set === 'team' ? team().sets[slot] : battle[el.dataset.set];
            set.sp[el.dataset.sp] = core.clampSp(el.value);
            mirrorSp(el);
            if (el.dataset.set === 'team') { saveStore(); updateTeam(); } else { updateStats(el.dataset.set, set); drawDamage(); }
        } else if (el.dataset.set && el.list && (!event.inputType || event.inputType === 'insertReplacementText')) {
            // Picked from the suggestion list, so don't wait for the field to lose focus.
            commit(el);
        } else if (el.id === 'champ-team-name') {
            team().name = el.value.trim() || 'My team';
            $('champ-team-select').selectedOptions[0].textContent = team().name;
            saveStore();
        } else if (el.id === 'champ-speed-mine') { speed.mine = el.value; drawSpeed(); }
        else if (el.id === 'champ-speed-text') { speed.text = el.value; drawSpeed(); }
        else if (el.id === 'champ-dex-text') { dex.text = el.value; drawDex(); }
        else if (el.id === 'champ-dex-knows') { dex.knows = el.value; drawDex(); }
    }

    function onChange(event) {
        const el = event.target;
        if (el.dataset.set) commit(el);
        else if (el.dataset.load) {
            const [id, index, mega] = el.value.split('|');
            const set = store.teams.find((entry) => entry.id === id)?.sets[index];
            if (!set) return;
            loadSide(el.dataset.load, set, mega ? core.megaOf(set) : null);
            drawSide(el.dataset.load);
            settleMove();
            drawDamage();
        } else if (el.dataset.boost) { battle[el.dataset.side].boosts[el.dataset.boost] = Number(el.value); drawDamage(); }
        else if (el.dataset.extra) {
            const limits = { hpPercent: [1, 100], fallen: [0, 5] }[el.dataset.extra];
            if (limits) el.value = Math.max(limits[0], Math.min(limits[1], Math.round(Number(el.value)) || limits[0]));
            battle[el.dataset.side][el.dataset.extra] = limits ? Number(el.value) : el.value;
            drawDamage();
        } else if (el.dataset.field) { battle.field[el.dataset.field] = el.type === 'checkbox' ? el.checked : el.value; drawDamage(); }
        else if (el.id === 'champ-move') { battle.move = el.value; drawDamage(); }
        else if (el.id === 'champ-team-select') { store.current = el.value; slot = 0; saveStore(); render(); }
        else if (el.id === 'champ-team-format') { team().format = el.value; saveStore(); updateTeam(); }
        else if (el.id === 'champ-speed-team') { if (el.value) { speed.mine = el.value; $('champ-speed-mine').value = el.value; drawSpeed(); } }
        else if (el.id === 'champ-speed-tailwind') { speed.tailwind = el.checked; drawSpeed(); }
        else if (el.id === 'champ-dex-type') { dex.type = el.value; drawDex(); }
        else if (el.id === 'champ-dex-sort') { dex.sort = el.value; drawDex(); }
        else if (el.id === 'champ-dex-megas') { dex.megas = el.checked; drawDex(); }
    }

    root().addEventListener('click', onClick);
    root().addEventListener('input', onInput);
    root().addEventListener('change', onChange);
    root().addEventListener('pointerdown', (event) => { pressing = !!event.target.closest('button, a'); });
    document.addEventListener('pointerup', onPressEnd);
    document.addEventListener('pointercancel', onPressEnd);

    return { render, open, setPathFromLocation, currentPath: () => path };
})();
