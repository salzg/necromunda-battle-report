// User interface. The whole view is re-rendered from the battle data after
// every change; text fields write straight into the data without a re-render
// so typing never loses focus.

import {
  SCENARIOS, SIDE_JOBS, SIDE_JOB_TABLES, sideJobTablesFor, OOA_CAUSES, LASTING_INJURIES, LASTING_DAMAGE,
  OOA_RULES, SI_CAUSES, SI_RULES, causesFor,
  DEPLOYMENTS, CREW_TABLE, crewMethodName, isPet, isSupport, isSpyrer, isSpyreHunters, spyrerLimit,
  TERRITORIES, TERRITORY_GROUPS, territoryOf, isHouse, isStakeable, CAMPAIGN_PHASES, ESCAPE_RESULTS,
} from './rules.js';
import {
  uid, STATUS, newBattle, scenarioSetup, newRound, replay, sideJobDef, loadAll, saveAll, validateImport,
  crewSpec, petsOf, inStartingCrew, canHold, sidesOf, gangsOfSide, enemyGangs, alliedGangs, sideName, battleTitle, gangOf,
  emptyGang, gangLabel, hasSubtype, onBattlefield,
} from './battle.js';
import { aftermath, outcomeOf } from './aftermath.js';
import { describeEvent, toMarkdown, markdownToHtml, toDiscord, DISCORD_LIMIT } from './report.js';
import {
  getBaseUrl, setBaseUrl, extractId, campaignDataUrl, gangDataUrl, fetchCampaign, fetchGang,
  normaliseCampaign, normaliseGang, savedCampaigns, savedCampaign, saveCampaign, forgetCampaign,
} from './mundamanager.js';

let battles = loadAll();
// discord: Discord export shown; copied: indices of Discord messages copied.
const ui = { battleId: null, tab: 'setup', round: null, form: null, dlg: null, discord: false, copied: new Set() };

const battle = () => battles.find((b) => b.id === ui.battleId);

function save() {
  try {
    saveAll(battles);
  } catch (e) {
    toast(`Could not save: ${e.message}`);
  }
}
function commit() {
  save();
  render();
}

// ---- helpers --------------------------------------------------------------

const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ENT[c]);
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
const opt = (value, label, selected = false) =>
  `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
const gangOpts = (b, selected, list = b.gangs.map((g, gi) => gi)) => list.map((gi) => opt(gi, b.gangs[gi].name, selected === gi)).join('');
const sideOpts = (b, selected, sides = sidesOf(b)) => sides.map((s) => opt(s, sideName(b, s), selected === s)).join('');
// Grid of one column per side.
const sidesGrid = (b, col) => `<div class="sides${b.sides > 2 ? ' many' : ''}" style="--n: ${b.sides}">${sidesOf(b).map(col).join('')}</div>`;
// Options for fighters of several gangs, grouped by gang when there are more than one.
function fighterOpts(b, gangs, filter, selected = null) {
  const groups = gangs.map((gi) => [gi, b.gangs[gi].fighters.filter((f) => filter(f, gi))]).filter(([, l]) => l.length);
  const list = (l) => l.map((f) => opt(f.id, f.name, f.id === selected)).join('');
  if (groups.length === 1) return list(groups[0][1]);
  return groups.map(([gi, l]) => `<optgroup label="${esc(b.gangs[gi].name)}">${list(l)}</optgroup>`).join('');
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  let o = obj;
  for (const k of keys) o = o[k];
  o[last] = value;
}

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 2500);
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fileSlug = (b) => `${b.date}-${battleTitle(b)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Models deployed at the start of the battle, Pets included (all fighters if
// no crew is set).
const crewOf = (b, gi) => {
  const g = b.gangs[gi];
  return g.crew.length ? g.fighters.filter((f) => inStartingCrew(g, f)) : g.fighters;
};

// Fighters in list order with each owner's Pets right after them; Pets
// without a (known) owner come last.
function withPets(g) {
  const out = [];
  for (const f of g.fighters) if (!isPet(f)) out.push(f, ...petsOf(g, f.id));
  return [...out, ...g.fighters.filter((f) => !out.includes(f))];
}

const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const rollDice = (dice) => (dice === 'D3' ? 1 + Math.floor(Math.random() * 3) : 1 + Math.floor(Math.random() * 6));

// A fighter's part in crew selection: 'chosen', 'random', 'extra',
// 'reinforcement' or ''. Pets have none; they go with their owner.
function roleOf(g, id) {
  if (g.randomCrew.includes(id)) return 'random';
  if (g.extraCrew.includes(id)) return 'extra';
  if (g.crew.includes(id)) return 'chosen';
  if (g.reinforcements.includes(id)) return 'reinforcement';
  return '';
}
function setRole(g, id, role) {
  g.crew = g.crew.filter((x) => x !== id);
  g.randomCrew = g.randomCrew.filter((x) => x !== id);
  g.extraCrew = g.extraCrew.filter((x) => x !== id);
  g.reinforcements = g.reinforcements.filter((x) => x !== id);
  if (role === 'chosen' || role === 'random' || role === 'extra') g.crew.push(id);
  if (role === 'random') g.randomCrew.push(id);
  if (role === 'extra') g.extraCrew.push(id);
  if (role === 'reinforcement') g.reinforcements.push(id);
}
// Fighters that can still be dealt: able to take part, no role yet and not a
// Pet (goes with its owner). Support fighters are left out of the random crew
// (they join outside the crew limit if the player wants) but are shuffled into
// the Reinforcements deck like everyone else.
const undealt = (g, key) => g.fighters.filter((f) => !isPet(f) && !f.unavailable?.length && !roleOf(g, f.id)
  && (key === 'reinforcements' || !isSupport(f)));

// Fighters counted against each limit; Pets, Support fighters (crew limit
// only) and Extras are not.
function crewCounts(g) {
  const byId = Object.fromEntries(g.fighters.map((f) => [f.id, f]));
  const support = (id) => byId[id] && isSupport(byId[id]);
  const ids = {
    chosen: g.crew.filter((id) => !g.randomCrew.includes(id) && !g.extraCrew.includes(id) && !support(id)),
    random: g.randomCrew.filter((id) => !support(id)),
    reinforcements: g.reinforcements,
  };
  const spyrers = (list) => list.filter((id) => byId[id] && isSpyrer(byId[id])).length;
  return {
    chosen: ids.chosen.length,
    random: ids.random.length,
    reinforcements: ids.reinforcements.length,
    spyrers: { chosen: spyrers(ids.chosen), random: spyrers(ids.random), reinforcements: spyrers(ids.reinforcements) },
    support: g.crew.filter((id) => !g.extraCrew.includes(id) && support(id)).length,
    extra: g.extraCrew.length,
  };
}

const hasSpyrers = (g) => g.fighters.some(isSpyrer);

// Whether a fighter appears anywhere in the recorded battle.
function isReferenced(b, gi, id) {
  const events = b.rounds.flatMap((r) => r.events);
  return events.some((e) => e.fighterId === id || e.byFighterId === id || e.assistedBy === id || e.mentorBy === id)
    || b.rounds.some((r) => Object.values(r.holders ?? {}).includes(id) || Object.values(r.mentors ?? {}).includes(id))
    || b.gangs.some((g) => g.sideJobs.some((j) => j.ownTarget === id || j.enemyTarget === id));
}

// Side Jobs whose target the rules select at random, from the models
// deployed at the start (the whole starting crew: chosen, random and extra).
const RANDOM_TARGET = {
  settle_a_score: {
    field: 'enemyTarget',
    pool: (b, gi) => enemyGangs(b, gi).flatMap((eg) => crewOf(b, eg)).filter((f) => !hasSubtype(f, 'Leader')),
    none: 'No enemy model other than the Leader in the starting crews.',
  },
  protect_the_future: {
    field: 'ownTarget',
    // A Prospect; if there is none a Ganger; if neither, generate a new Side Job.
    pool: (b, gi) => {
      const crew = crewOf(b, gi).filter((f) => !isPet(f));
      const prospects = crew.filter((f) => hasSubtype(f, 'Prospect'));
      return prospects.length ? prospects : crew.filter((f) => hasSubtype(f, 'Ganger'));
    },
    none: 'No Prospect or Ganger in the starting crew: generate a new Side Job instead.',
  },
  pit_fight: { field: 'ownTarget', pool: (b, gi) => crewOf(b, gi).filter((f) => !isPet(f)), none: 'No fighter in the starting crew.' },
};

const STATUS_LABEL = {
  [STATUS.FLED]: 'Fled',
  [STATUS.REMOVED]: 'Removed with owner',
  [STATUS.RESERVE]: 'Reserve',
  [STATUS.ACTIVE]: 'Active',
  [STATUS.SI]: 'Seriously Injured',
  [STATUS.OOA]: 'Out of Action',
};
// Arrivals and fleeing are recorded in the End phase.
const STATUS_ACTIONS = {
  [STATUS.RESERVE]: [],
  [STATUS.FLED]: [],
  [STATUS.ACTIVE]: [['serious_injury', 'Serious Injury'], ['out_of_action', 'Out of Action']],
  [STATUS.SI]: [['recovery', 'Recovery test'], ['out_of_action', 'Out of Action']],
  [STATUS.OOA]: [],
  [STATUS.REMOVED]: [],
};

function roundIndex(b) {
  if (!b.rounds.length) return -1;
  const i = ui.round ?? b.rounds.length - 1;
  return Math.min(Math.max(i, 0), b.rounds.length - 1);
}

// ---- views ----------------------------------------------------------------

function render() {
  const b = battle();
  document.getElementById('app').innerHTML = b ? battleView(b) : listView();
  document.getElementById('dialog').innerHTML = b && ui.dlg ? importDialog(b) : '';
  document.querySelector('#dialog [autofocus]')?.focus();
}

function listView() {
  const items = [...battles].sort((x, y) => (y.date || '').localeCompare(x.date || '')).map((b) => `
    <li class="card row">
      <a href="#/b/${b.id}/setup" class="grow">
        <strong>${esc(battleTitle(b))}</strong><br>
        <small class="muted">${esc(b.date)} · ${esc(SCENARIOS[b.scenario.key]?.name)} · ${b.rounds.length} round${b.rounds.length === 1 ? '' : 's'}</small>
      </a>
      <button class="danger" data-action="delete-battle" data-id="${esc(b.id)}">Delete</button>
    </li>`).join('');
  return `
    <header class="top"><h1>Necromunda Battle Report</h1></header>
    <section class="card">
      <p>Track Serious Injuries, Out of Action, Recovery tests, objectives and Side Jobs round by round,
        then export the battle report. Gangs can be imported from Mundamanager.
        Battles are stored in this browser only; export them to keep a copy.</p>
      <div class="row wrap">
        <button class="primary" data-action="new-battle">New battle</button>
        <label class="button">Import battle file<input type="file" accept=".json,application/json" data-change="import-file" hidden></label>
      </div>
    </section>
    ${items ? `<ul class="plain">${items}</ul>` : '<p class="muted center">No battles yet.</p>'}`;
}

function battleView(b) {
  const tabs = [['setup', 'Setup'], ['rounds', 'Battle'], ['after', 'After the battle'], ['report', 'Report']];
  const view = { rounds: roundsView, after: afterView, report: reportView }[ui.tab] ?? setupView;
  return `
    <header class="top">
      <a href="#/" class="back">← Battles</a>
      <h1>${esc(battleTitle(b))}</h1>
      <nav class="tabs">${tabs.map(([k, l]) =>
        `<a href="#/b/${b.id}/${k}"${ui.tab === k ? ' class="active" aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
    </header>
    ${view(b)}`;
}

// ---- setup ----

function setupView(b) {
  const sc = SCENARIOS[b.scenario.key];
  const custom = b.scenario.key === 'custom';
  const objs = b.scenario.objectives.map((o, i) => `
    <li class="row">
      <input class="grow" data-bind="scenario.objectives.${i}.label" value="${esc(o.label)}" aria-label="Objective name">
      ${o.xpOnly ? '<small class="muted">XP only</small>' : ''}
      ${custom ? `<button data-action="remove-objective" data-i="${i}" title="Remove objective">✕</button>` : ''}
    </li>`).join('');
  const sideCol = (s) => `
    <div class="side side${s}">
      <div class="row"><h2 class="side-title grow">${b.attacker === s ? 'Attacker' : b.attacker !== null ? 'Defender' : `Side ${s + 1}`}
        <small class="muted">${esc(sideName(b, s))}</small></h2>
        ${b.sides > 2 ? `<button data-action="remove-side" data-side="${s}" title="Remove this side and its gangs">Remove side</button>` : ''}</div>
      ${gangsOfSide(b, s).map((gi) => gangPanel(b, gi)).join('')}
      <button data-action="add-gang" data-side="${s}">Add a gang to this side</button>
    </div>`;
  return `
    <section class="card">
      <h2>Battle</h2>
      <div class="grid">
        <label>Title<input data-bind="title" data-rerender value="${esc(b.title)}" placeholder="${esc(battleTitle({ ...b, title: '' }))}"></label>
        <label>Date<input type="date" data-bind="date" value="${esc(b.date)}"></label>
        <label>Attacker<select data-change="set-attacker">${opt('', '—', b.attacker === null)}${sideOpts(b, b.attacker)}</select></label>
      </div>
      <div class="grid">
        <label>Scenario${tableSelect('set-scenario', SCENARIOS, b.scenario.key)}</label>
        <label>Deployment${tableSelect('set-deployment', DEPLOYMENTS, b.deployment)}</label>
        <label>Crew${tableSelect('set-crew-table', CREW_TABLE, b.crewTable)}</label>
      </div>
      <ul class="plain small help">
        <li><strong>${esc(sc.name)}:</strong> ${esc(sc.help)}${sc.vpToWin ? ` First to ${sc.vpToWin} VP wins.` : ''}</li>
        ${DEPLOYMENTS[b.deployment]?.help ? `<li><strong>${esc(DEPLOYMENTS[b.deployment].name)}:</strong> ${esc(DEPLOYMENTS[b.deployment].help)}</li>` : ''}
        ${b.crewTable !== 'free' ? `<li><strong>${esc(CREW_TABLE[b.crewTable].name)}:</strong> ${esc(crewSummary(b))}</li>` : ''}
      </ul>
      ${objs || custom ? `<h3>Objectives</h3><ul class="plain">${objs}</ul>` : ''}
      ${custom ? '<button data-action="add-objective">Add objective</button>' : ''}
    </section>
    ${campaignCard(b)}
    <div class="row wrap">
      <button class="primary" data-action="open-import">Import gangs from Mundamanager</button>
      <button data-action="add-side" title="For three-way (or larger) battles">Add a side</button>
    </div>
    ${sidesGrid(b, sideCol)}`;
}

// Campaign phase and cycle (they decide the rewards) and the Territory Staked
// on the battle with its Battlefield Effect.
// Campaign phase and cycle (they decide the rewards) and the Territory Staked
// on the battle with its Boons and Battlefield Effect. The Territories come
// from the campaign the gangs were imported from when it is saved, otherwise
// from the rules (core and gang-specific).
function campaignCard(b) {
  const c = b.campaign;
  const camp = campaignOf(b);
  const known = (camp?.territories ?? []).filter((x) => isStakeable(x.name));
  const t = c.territory;
  const tdef = territoryOf(t?.name);
  const holderName = (x) => camp?.gangs.find((g) => g.id === x.ownerGangId)?.name;
  let options;
  if (known.length) {
    const held = known.filter((x) => x.ownerGangId);
    const free = known.filter((x) => !x.ownerGangId);
    const list = (l) => l.map((x) => opt(x.name, x.ownerGangId ? `${x.name} · held by ${holderName(x) ?? 'another gang'}` : x.name, x.name === t?.name)).join('');
    options = (free.length ? `<optgroup label="Unclaimed">${list(free)}</optgroup>` : '') + (held.length ? `<optgroup label="Controlled">${list(held)}</optgroup>` : '');
  } else {
    options = Object.entries(TERRITORY_GROUPS).map(([k, label]) => `<optgroup label="${esc(label)}">${Object.values(TERRITORIES)
      .filter((x) => (x.house ?? 'core') === k && !x.unstakeable).map((x) => opt(x.name, x.name, x.name === t?.name)).join('')}</optgroup>`).join('');
  }
  if (t?.name && !options.includes(`value="${esc(t.name)}"`)) options += opt(t.name, t.name, true);
  const owner = t?.ownerGangId && (camp?.gangs.find((g) => g.id === t.ownerGangId) ?? null);
  const houseNote = (def) => {
    if (!def?.houseBoon) return '';
    const house = TERRITORY_GROUPS[def.house];
    const holders = b.gangs.filter((g) => isHouse(g.type, def.house)).map((g) => g.name);
    return `<li><strong>${esc(house)} Controlled Boon:</strong> ${esc(def.houseBoon)} <small class="muted">(only while a ${esc(house)} gang holds it${
      holders.length ? `; applies to ${esc(holders.join(', '))} if they take it` : ''})</small></li>`;
  };
  // Gangs imported from a campaign that is saved without its Territories
  // (saved before they were read): offer to load them.
  const campaignId = b.gangs.map((g) => g.source?.campaignId).find(Boolean);
  const reload = campaignId && !camp?.territories
    ? `<button data-action="load-territories" data-id="${esc(campaignId)}">Load the Territories from the campaign</button>` : '';
  return `
    <section class="card">
      <h2>Campaign</h2>
      <div class="grid">
        <label>Phase<select data-change="set-phase">${Object.entries(CAMPAIGN_PHASES).map(([k, p]) =>
          opt(k, p.cycles ? `${p.name} (${p.cycles} cycle${p.cycles === 1 ? '' : 's'})` : p.name, k === c.phase)).join('')}</select></label>
        <label>Cycle of this phase<input type="number" min="1" max="20" class="num" data-change="set-cycle" value="${c.cycle ?? ''}"
          placeholder="—"${c.phase === 'none' ? ' disabled' : ''}></label>
        <label>Territory Staked<select data-change="set-territory">${opt('', 'none', !t)}${options}</select></label>
      </div>
      ${c.phaseInferred ? `<p class="notice small">Phase inferred from the campaign's battles (${esc(c.phaseInferred)});
        Mundamanager does not report the phase. Change it above if it is wrong.</p>` : ''}
      ${reload ? `<div class="row wrap">${reload}</div>` : ''}
      ${tdef ? `<ul class="plain small help">
          <li><strong>${esc(tdef.name)}${tdef.house ? ` (${esc(TERRITORY_GROUPS[tdef.house])})` : ''}</strong>${owner ? `, held by ${esc(owner.name)}` : ''}</li>
          <li><strong>Battlefield Effect:</strong> ${esc(tdef.effect)}</li>
          <li><strong>Boon:</strong> ${esc(tdef.boon)}</li>${houseNote(tdef)}</ul>`
        : t ? `<p class="small muted">${owner ? `Held by ${esc(owner.name)}. ` : ''}No Boon or Battlefield Effect known for this Territory.</p>` : ''}
      ${tdef?.key === 'bounty_den' ? '<p class="notice small">Bounty Den: each player generates an additional Side Job.</p>' : ''}
      ${c.challengeId ? '<p class="small muted">Set up from a Mundamanager challenge.</p>' : ''}
    </section>`;
}

// The saved campaign the gangs were imported from, if any.
function campaignOf(b) {
  const id = b.gangs.map((g) => g.source?.campaignId).find(Boolean);
  return (id && savedCampaign(id)) || null;
}

// Territories of the campaign the gangs were imported from, if it is saved.
// Territories of the campaign the gangs were imported from, if it is saved.
function savedTerritories(b) {
  return (campaignOf(b)?.territories ?? []).filter((x) => isStakeable(x.name));
}

// Select for a rules table; entries with a D6 result show it.
const tableSelect = (action, table, value) => `<select data-change="${action}">${Object.entries(table)
  .map(([k, t]) => opt(k, t.d6 ? `${t.d6}. ${t.name}` : t.name, k === value)).join('')}</select>`;

function crewSummary(b) {
  const row = CREW_TABLE[b.crewTable];
  const text = (spec) => [crewMethodName(spec),
    spec.reinforcements && `Reinforcements (${spec.reinforcements}), ${spec.perRound} per round from round 1`]
    .filter(Boolean).join(', ');
  if (!row.defender) return `Both gangs: ${text(row.gang)}.`;
  return `Attacker: ${text(row.gang)}. Defender: ${text(row.defender)}.`
    + (b.attacker === null ? ' Set the attacker above.' : '');
}

// Crew selection numbers of one gang, with inputs for dice still to roll.
function crewPanel(b, gi) {
  const g = b.gangs[gi];
  const spec = crewSpec(b, gi);
  if (spec.needsAttacker) return '<p class="notice">Set the attacker to see how this gang selects its crew.</p>';
  const count = crewCounts(g);
  const field = (key, label) => {
    const dice = spec[`${key}Dice`];
    const value = spec[key];
    if (value === null && !dice) return '';
    // Reinforcements arriving per round are rolled each round, not once.
    if (key === 'perRound' && dice && dice !== '?') return `<span class="crew-count">${esc(dice)} arriving per round</span>`;
    let target = esc(value);
    if (dice) {
      target = `<input type="number" min="0" max="20" class="num" data-change="set-roll" data-gang="${gi}" data-key="${key}"
        value="${Number.isInteger(value) ? value : ''}" placeholder="${esc(dice)}" aria-label="${esc(label)}: number">`;
      if (dice !== '?') target += ` <button data-action="roll" data-gang="${gi}" data-key="${key}" data-dice="${esc(dice)}">Roll ${esc(dice)}</button>`;
    }
    if (key === 'perRound') return `<span class="crew-count">${label} ${target}</span>`;
    let spyrers = '';
    let over = Number.isInteger(value) && count[key] > value;
    if (hasSpyrers(g) && Number.isInteger(value)) {
      const max = spyrerLimit(value);
      const n = count.spyrers[key];
      over ||= n > max;
      spyrers = ` <small class="${n > max ? 'over' : 'muted'}" title="Threat Assessment">(Spyrers ${n} / ${max})</small>`;
    }
    return `<span class="crew-count${over ? ' over' : ''}">${label} <b>${count[key]}</b> / ${target}${spyrers}</span>`;
  };
  const uncounted = [count.support && `${count.support} Support`, count.extra && `${count.extra} Extra`].filter(Boolean);
  const deal = (key, action, label) => Number.isInteger(spec[key]) && count[key] < spec[key]
    ? `<button data-action="${action}" data-gang="${gi}">${label} (${spec[key] - count[key]})</button>` : '';
  const threat = hasSpyrers(g) ? `
    <p class="notice small">${isSpyreHunters(g.type) ? 'Spyre Hunters' : 'Spyrers in this gang'}: <strong>Threat Assessment</strong>
      allows only half of each number (rounded up) to be Spyrers, also for the Reinforcements arriving each round.
      Pets and Support fighters still do not count.</p>` : '';
  return `${threat}
    <p class="small muted">${esc(crewMethodName({ chosen: spec.chosenDice ?? spec.chosen, random: spec.randomDice ?? spec.random }))}${
      spec.reinforcements !== null ? `, Reinforcements (${esc(spec.reinforcementsDice ?? spec.reinforcements)})` : ''}</p>
    <div class="row wrap">
      ${field('chosen', 'Chosen')}${field('random', 'Random')}${field('reinforcements', 'Reinforcements')}${
        spec.reinforcements !== null ? field('perRound', 'Arriving per round') : ''}
      ${uncounted.length ? `<span class="crew-count muted" title="Not counted against the crew limit">+ ${uncounted.join(', ')}</span>` : ''}
    </div>
    <div class="row wrap">
      ${deal('random', 'deal-random', 'Deal random crew')}
      ${deal('reinforcements', 'deal-reinforcements', 'Deal Reinforcements')}
    </div>`;
}

function deal(b, gi, key, role) {
  const g = b.gangs[gi];
  const want = crewSpec(b, gi)[key];
  const have = crewCounts(g)[key];
  if (!Number.isInteger(want)) return;
  // Threat Assessment: once the Spyrers allowed are dealt, further Spyrer
  // cards are skipped.
  let spyrersLeft = hasSpyrers(g) ? spyrerLimit(want) - crewCounts(g).spyrers[key] : Infinity;
  const picked = [];
  for (const f of shuffle(undealt(g, key))) {
    if (picked.length >= want - have) break;
    if (isSpyrer(f)) {
      if (spyrersLeft <= 0) continue;
      spyrersLeft--;
    }
    picked.push(f);
  }
  for (const f of picked) setRole(g, f.id, role);
  commit();
  if (picked.length < want - have) {
    toast(spyrersLeft === 0 && undealt(g, key).some(isSpyrer)
      ? `Dealt ${picked.length}: Threat Assessment allows no more Spyrers and no other fighters are left.`
      : `Only ${picked.length} fighters were left to deal.`);
  }
}

// Territories a gang holds in the campaign (from the saved campaign data).
function heldTerritories(b, g) {
  const info = g.source?.gangId && campaignOf(b)?.gangs.find((x) => x.id === g.source.gangId);
  const list = info?.territories ?? [];
  if (!list.length) return '';
  return `<p class="small"><strong>Territories:</strong> ${list.map((n) => {
    const def = territoryOf(n);
    const extra = def?.houseBoon && isHouse(g.type, def.house) ? ' (House Boon)' : '';
    return `<span title="${esc(def ? `${def.boon}${def.houseBoon && isHouse(g.type, def.house) ? ` ${def.houseBoon}` : ''}` : '')}">${esc(n)}${extra}</span>`;
  }).join(', ')}</p>`;
}

// Extra: starts on the battlefield through some other rule, not counted.
const ROLE_LABEL = { '': '—', chosen: 'Chosen', random: 'Random', extra: 'Extra', reinforcement: 'Reinforcement' };

function gangPanel(b, gi) {
  const g = b.gangs[gi];
  const spec = crewSpec(b, gi);
  const roles = ['', 'chosen', 'random', 'extra', ...(spec.reinforcements !== null || g.reinforcements.length ? ['reinforcement'] : [])];
  const owners = g.fighters.filter((o) => !isPet(o));
  const rows = withPets(g).map((f) => {
    const i = g.fighters.indexOf(f);
    const pet = isPet(f);
    const notes = [...(f.subtypes || [])].filter((x) => x !== 'Pet').map(esc).join(', ');
    const badges = [f.isVehicle && 'Vehicle', ...(f.unavailable || [])].filter(Boolean)
      .map((x) => `<span class="badge">${esc(x)}</span>`).join(' ');
    const role = roleOf(g, f.id);
    const cell = pet
      ? `<small class="muted">${roleOf(g, f.owner) ? `with owner (${ROLE_LABEL[roleOf(g, f.owner)]})` : '—'}</small>`
      : `<select data-change="set-role" data-gang="${gi}" data-id="${esc(f.id)}" class="role r-${role || 'none'}"
          aria-label="${esc(f.name)}: crew selection"${f.unavailable?.length && !role ? ' disabled' : ''}>${
          roles.map((r) => opt(r, ROLE_LABEL[r], r === role)).join('')}</select>`;
    const owner = pet ? `<label class="inline small">Pet of <select data-change="set-owner" data-gang="${gi}" data-id="${esc(f.id)}">${
      opt('', '—', !f.owner)}${owners.map((o) => opt(o.id, o.name, o.id === f.owner)).join('')}</select></label>` : '';
    return `
      <tr class="${[f.unavailable?.length && 'unavailable', pet && 'pet'].filter(Boolean).join(' ')}">
        <td>${cell}</td>
        <td><input data-bind="gangs.${gi}.fighters.${i}.name" value="${esc(f.name)}" title="${esc(f.name)}" aria-label="Name"></td>
        <td><input data-bind="gangs.${gi}.fighters.${i}.type" value="${esc(f.type)}" title="${esc(f.type)}" aria-label="Type"></td>
        <td>${owner}${notes} ${badges}</td>
        <td><button data-action="remove-fighter" data-gang="${gi}" data-id="${esc(f.id)}" title="Remove fighter">✕</button></td>
      </tr>`;
  }).join('');

  const tables = sideJobTablesFor(g.type);
  const jobOptions = Object.entries(SIDE_JOB_TABLES).filter(([t]) => tables.includes(t)).map(([t, label]) =>
    `<optgroup label="${esc(label)}">${SIDE_JOBS.filter((j) => j.table === t).map((j) => opt(j.key, `${j.d6}. ${j.name}`)).join('')}</optgroup>`).join('');
  const own = crewOf(b, gi);
  const foe = enemyGangs(b, gi).flatMap((eg) => crewOf(b, eg));
  const jobs = g.sideJobs.map((job, ji) => {
    const def = sideJobDef(job.key);
    const target = (label, field, list) => `
      <label>${label}<select data-change="set-job-target" data-gang="${gi}" data-job="${ji}" data-field="${field}">
        ${opt('', '—')}${list.map((f) => opt(f.id, f.name, f.id === job[field])).join('')}
      </select></label>`;
    return `
      <li class="row wrap side-job">
        <strong class="grow">${esc(def?.name ?? job.key)}</strong>
        ${def?.target === 'own' || def?.target === 'both' ? target('Own fighter', 'ownTarget', own) : ''}
        ${def?.target === 'enemy' || def?.target === 'both' ? target('Enemy fighter', 'enemyTarget', foe) : ''}
        ${RANDOM_TARGET[job.key] ? `<button data-action="random-target" data-gang="${gi}" data-job="${ji}">Pick at random</button>` : ''}
        <button data-action="remove-job" data-gang="${gi}" data-job="${ji}" title="Remove Side Job">✕</button>
      </li>`;
  }).join('');

  const src = g.source
    ? `<p class="muted">Imported from Mundamanager on ${esc(new Date(g.source.at).toLocaleString())}.</p>` : '';
  // Agitator: declared in the Choose Crews step; affects Reputation after the battle.
  const agitator = g.fighters.some((f) => /agitator/i.test(f.type)) || g.agitator ? `
      <label class="check" title="Win: +D3 Reputation. Loss: -1 Reputation and the opponent +1.">
        <input type="checkbox" data-change="set-agitator" data-gang="${gi}"${g.agitator ? ' checked' : ''}> Using the Agitator to spread word of victory</label>` : '';
  const removable = gangsOfSide(b, g.side).length > 1;
  return `
    <section class="card gang g${g.side}">
      <div class="row"><h2 class="grow">${esc(gangLabel(gi))}</h2>${removable
        ? `<button data-action="remove-gang" data-gang="${gi}" title="Remove this gang from the battle">Remove gang</button>` : ''}</div>
      <div class="grid">
        <label>Name<input data-bind="gangs.${gi}.name" data-rerender value="${esc(g.name)}"></label>
        <label>Gang type<input data-bind="gangs.${gi}.type" data-rerender value="${esc(g.type)}" placeholder="e.g. House Escher"></label>
        <label>Player<input data-bind="gangs.${gi}.player" value="${esc(g.player)}"></label>
      </div>
      ${src}${heldTerritories(b, g)}${agitator}
      <h3>Fighters <small class="muted">${g.crew.length} in starting crew${
        g.reinforcements.length ? `, ${g.reinforcements.length} Reinforcements` : ''}</small></h3>
      ${g.fighters.length ? `
        ${crewPanel(b, gi)}
        <div class="scroll"><table class="fighters">
          <colgroup><col class="c-crew"><col class="c-name"><col class="c-type"><col><col class="c-remove"></colgroup>
          <thead><tr><th>Crew</th><th>Name</th><th>Type</th><th>Notes</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        <p class="muted small">Chosen, Random and Extra fighters start on the battlefield, Pets with their owner.
          Extra is for other rules that add fighters; like Pets and Support fighters, they do not count against
          the crew limit. Reinforcements form the deck drawn from during the battle.</p>
        <div class="row wrap">
          <button data-action="crew-all" data-gang="${gi}">Choose all available</button>
          <button data-action="crew-none" data-gang="${gi}">Clear crew</button>
        </div>` : '<p class="muted">No fighters yet. Import the gang or add fighters by hand.</p>'}
      <form class="row wrap" data-submit="add-fighter" data-gang="${gi}">
        <input name="name" placeholder="Fighter name" required aria-label="Fighter name">
        <input name="type" placeholder="Type, e.g. Champion" aria-label="Fighter type">
        <label class="check"><input type="checkbox" name="vehicle"> Vehicle</label>
        <button>Add fighter</button>
      </form>
      <h3>Side Jobs</h3>
      ${jobs ? `<ul class="plain">${jobs}</ul>` : ''}
      <select data-change="add-job" data-gang="${gi}" aria-label="Add Side Job">${opt('', 'Add Side Job…', true)}${jobOptions}</select>
    </section>`;
}

// ---- rounds ----

function roundsView(b) {
  const noCrew = b.gangs.some((g) => !g.crew.length)
    ? `<p class="notice">Select each gang's starting crew in <a href="#/b/${b.id}/setup">Setup</a> first, so the right fighters start on the battlefield.</p>` : '';
  if (!b.rounds.length)
    return `${noCrew}<section class="card"><p>No rounds yet.</p><button class="primary" data-action="add-round">Start round 1</button></section>`;

  const { rounds } = replay(b);
  const ri = roundIndex(b);
  const round = b.rounds[ri];
  const snap = rounds[ri];
  const sc = SCENARIOS[b.scenario.key];
  const chips = b.rounds.map((r, i) =>
    `<button class="chip${i === ri ? ' active' : ''}" data-action="select-round" data-i="${i}">Round ${r.n}</button>`).join('');
  return `
    ${noCrew}
    <nav class="row wrap round-nav">${chips}<button class="primary" data-action="add-round">+ Round ${b.rounds.length + 1}</button></nav>
    <section class="card">
      <div class="row wrap">
        <h2 class="grow">Round ${round.n}</h2>
        <label class="inline">Priority <select data-change="set-priority">${opt('', '—', round.priority === null)}${gangOpts(b, round.priority)}</select></label>
        ${sc.vpToWin ? `<span class="vp">${b.sides === 2
          ? `${esc(sideName(b, 0))} <b>${snap.vp[0]}</b> : <b>${snap.vp[1]}</b> ${esc(sideName(b, 1))}`
          : sidesOf(b).map((s) => `${esc(sideName(b, s))} <b>${snap.vp[s]}</b>`).join(' · ')} <small>VP</small></span>` : ''}
        ${ri === b.rounds.length - 1 ? '<button class="danger" data-action="delete-round">Delete round</button>' : ''}
      </div>
    </section>
    ${sidesGrid(b, (s) => `<div class="side">${gangsOfSide(b, s).map((gi) => statusPanel(b, ri, snap, gi)).join('')}</div>`)}
    <section class="card">
      <h3>Events</h3>
      ${eventsList(b, ri, snap)}
      <form class="row wrap" data-submit="add-note">
        <input class="grow" name="note" placeholder="Something else happened…" required aria-label="Note">
        <button>Add note</button>
      </form>
    </section>
    ${endPhase(b, ri, snap)}`;
}

// Fighters of one gang in a round. Buttons follow the state during the round
// (snap.live); the label shows the state after the End phase (fled,
// arriving Reinforcements).
function statusPanel(b, ri, snap, gi) {
  const g = b.gangs[gi];
  const groups = { onTable: [], arriving: [], reinforcements: [], reserve: [], out: [] };
  const byId = Object.fromEntries(g.fighters.map((f) => [f.id, f]));
  const arriving = new Set(snap.arrivedNow[gi]);
  for (const f of withPets(g)) {
    const live = snap.live[gi][f.id] ?? STATUS.RESERVE;
    const end = snap.status[gi][f.id] ?? STATUS.RESERVE;
    const pet = isPet(f);
    const open = ui.form && ui.form.round === ri && ui.form.gang === gi && ui.form.fighterId === f.id;
    const buttons = STATUS_ACTIONS[live].map(([type, label]) =>
      `<button class="${open && ui.form.type === type ? 'active ' : ''}${type}" data-action="event-form" data-type="${type}" data-gang="${gi}" data-id="${esc(f.id)}">${label}</button>`).join('');
    const role = roleOf(g, f.id);
    const tag = role === 'random' || role === 'extra' ? ` <span class="badge">${role}</span>`
      : pet && byId[f.owner] ? ` <small class="muted">· Pet of ${esc(byId[f.owner].name)}</small>` : '';
    const label = arriving.has(f.id) ? 'Arrives at the end of the round' : STATUS_LABEL[end];
    const li = `
      <li class="fighter s-${arriving.has(f.id) ? 'arriving' : end}${pet ? ' pet' : ''}">
        <div class="row">
          <span class="grow"><strong>${esc(f.name)}</strong> <small class="muted">${esc(f.type)}</small>${tag}</span>
          <span class="status">${label}</span>
        </div>
        ${buttons && end !== STATUS.FLED ? `<div class="row wrap actions">${buttons}</div>` : ''}
        ${open ? eventForm(b, snap, gi, f) : ''}
      </li>`;
    const deck = g.reinforcements.includes(pet ? f.owner : f.id);
    const group = arriving.has(f.id) ? 'arriving'
      : end === STATUS.RESERVE ? (deck ? 'reinforcements' : 'reserve')
        : onBattlefield(end) ? 'onTable' : 'out';
    groups[group].push(li);
  }
  const more = (label, items, open = false) => items.length
    ? `<details${open || items.some((x) => x.includes('event-form')) ? ' open' : ''}><summary>${label} (${items.length})</summary><ul class="plain">${items.join('')}</ul></details>` : '';
  return `
    <section class="card gang g${g.side}">
      <h3>${esc(g.name)} <small class="muted">${snap.onTable[gi]} on the battlefield · ${snap.ooaTotal[gi]} Out of Action</small></h3>
      ${groups.onTable.length ? `<ul class="plain">${groups.onTable.join('')}</ul>` : '<p class="muted">No fighters on the battlefield.</p>'}
      ${more('Arriving at the end of the round', groups.arriving, true)}
      ${more('Reinforcements deck', groups.reinforcements)}
      ${more(g.reinforcements.length ? 'Not taking part' : 'Reserve', groups.reserve)}
      ${more('Out of Action, fled or removed', groups.out)}
    </section>`;
}

// Mentor skill: when a model gains XP, a friendly Fighter with Mentor within
// 6" who passes a Leadership check gives it +1 XP. Skills are not imported,
// so any friendly Fighter on the battlefield can be picked.
const MENTOR_TITLE = 'A friendly Fighter with the Mentor skill within 6" passed a Leadership check: +1 XP';
function mentorSelect(b, snap, gangs, name, selected = null, exclude = null, attrs = '') {
  const opts = fighterOpts(b, gangs, (m, gi) => m.id !== exclude && !isPet(m) && !m.isVehicle && onBattlefield(snap.live[gi][m.id]), selected);
  return `<label title="${MENTOR_TITLE}">Mentor<select name="${name}"${attrs}>${opt('', '—', !selected)}${opts}</select></label>`;
}

function eventForm(b, snap, gi, f) {
  const t = ui.form.type;
  const st = snap.live[gi][f.id] === STATUS.SI ? 'si' : 'active';
  const lastingTable = f.isVehicle ? LASTING_DAMAGE : LASTING_INJURIES;
  const lasting = `<label>${f.isVehicle ? 'Lasting Damage' : 'Lasting Injury'}<select name="lasting">${opt('', 'not rolled')}${
    lastingTable.map(([d, n]) => opt(`${n} (${d})`, `${d} ${n}`)).join('')}</select></label>`;
  const note = '<label class="grow">Note<input name="note"></label>';
  let fields;
  let submit;
  if (t === 'serious_injury' || t === 'out_of_action') {
    // Cause first; it decides who can have caused it (and gains the XP).
    const ooa = t === 'out_of_action';
    const [rules, labels] = ooa ? [OOA_RULES, OOA_CAUSES] : [SI_RULES, SI_CAUSES];
    const causes = causesFor(rules, f, st);
    const cause = causes.includes(ui.form.cause) ? ui.form.cause : causes[0];
    const rule = rules[cause];
    const causeSelect = `<label>Cause<select name="cause" data-change="form-cause">${
      causes.map((k) => opt(k, labels[k], k === cause)).join('')}</select></label>`;
    let by = '';
    if (rule.by !== 'none') {
      const enemies = enemyGangs(b, gi);
      const able = fighterOpts(b, enemies, (e, eg) => snap.live[eg][e.id] === STATUS.ACTIVE && !(rule.byFighter && e.isVehicle));
      // Not enforced: an empty attacker only means nobody gains the XP (warned).
      by = `<label>By${rule.by === 'optional' ? ' <small class="muted">(if an enemy caused it)</small>' : ''}<select name="by"${
        rule.by === 'required' ? ' class="expected"' : ''}>${opt('', rule.by === 'required' ? 'unknown (no XP)' : '—')}${able}</select></label>`
        + mentorSelect(b, snap, enemies, 'mentorBy');
    }
    // XP: Seriously Injured and taken Out of Action in one activation by the
    // same model gives only the Out of Action XP.
    const same = ooa && st === 'si' && rule.by !== 'none' ? `
      <label class="check" title="Only the 2 XP for Out of Action count, not the 1 XP for the Serious Injury">
        <input type="checkbox" name="sameActivation" checked> Same activation as their Serious Injury</label>` : '';
    fields = causeSelect + by + (ooa ? lasting : '') + same + note;
    if (rule.help) fields += `<p class="small muted grow">${esc(rule.help)}</p>`;
    submit = `<button class="primary">Record ${ooa ? 'Out of Action' : 'Serious Injury'}</button>`;
  } else {
    // Recovery test. Vehicles can neither be assisted nor assist.
    // Friendly: own gang and allied gangs on the same side.
    const friends = alliedGangs(b, gi);
    const helpers = fighterOpts(b, friends, (h, hg) => h.id !== f.id && !h.isVehicle && snap.live[hg][h.id] === STATUS.ACTIVE);
    fields = `
      ${f.isVehicle ? '' : `<label>Assisted by<select name="assistedBy">${opt('', 'nobody')}${helpers}</select></label>
      ${mentorSelect(b, snap, friends, 'mentorBy', null, f.id)}
      <label class="check"><input type="checkbox" name="treatAlly"> Treat Ally / outside own activation</label>`}
      ${lasting}${note}`;
    submit = `
      <button class="primary" name="result" value="recovered">Recovered</button>
      <button name="result" value="stays">Stays Seriously Injured</button>
      <button class="danger" name="result" value="out_of_action">Out of Action</button>
      <button class="danger" name="result" value="enemy_adjacent" title="Within 1&quot; of an enemy that is not Seriously Injured: Out of Action without rolling">Enemy within 1": Out of Action</button>`;
  }
  return `
    <form class="event-form" data-submit="add-event">
      <div class="row wrap">${fields}</div>
      <div class="row wrap">${submit}<button type="button" data-action="cancel-form">Cancel</button></div>
    </form>`;
}

function eventsList(b, ri, snap) {
  // Fleeing and arrivals are shown with the End phase.
  const evs = b.rounds[ri].events.map((ev, i) => [ev, i]).filter(([ev]) => ev.type !== 'flee' && ev.type !== 'arrival');
  const warnings = snap.warnings.length
    ? `<ul class="warnings">${snap.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '';
  if (!evs.length) return `<p class="muted">Nothing recorded yet. Use the buttons next to each fighter.</p>${warnings}`;
  const items = evs.map(([ev, i], k) => `
    <li class="row">
      <span class="grow">${inline(describeEvent(b, ev))}</span>
      <button data-action="move-event" data-i="${i}" data-d="-1"${k === 0 ? ' disabled' : ''} title="Move up">↑</button>
      <button data-action="move-event" data-i="${i}" data-d="1"${k === evs.length - 1 ? ' disabled' : ''} title="Move down">↓</button>
      <button data-action="delete-event" data-i="${i}" title="Delete">✕</button>
    </li>`).join('');
  return `<ol class="events">${items}</ol>${warnings}`;
}

// End phase, in the order of the rules: Bottle checks, Check for Victory
// (objectives), Reinforcements. Side Jobs can be completed at any time.
function endPhase(b, ri, snap) {
  const round = b.rounds[ri];
  const sc = SCENARIOS[b.scenario.key];
  const events = round.events.map((ev, i) => [ev, i]);

  // 1. Bottle checks: result, then the models that flee on a failure.
  const bottles = b.gangs.map((g, gi) => {
    const bt = snap.bottle[gi];
    const third = g.crew.length && snap.crewLost[gi] >= Math.ceil(g.crew.length / 3);
    const fled = round.fledGangs?.includes(gi);
    if (!bt.required && !bt.result && !third && !fled) return '';
    const resultButton = (value, label) => `<button class="${bt.result === value ? 'active ' : ''}${value === 'passed' ? '' : 'danger'}"
      data-action="bottle" data-gang="${gi}" data-value="${value}">${label}</button>`;
    const fleeing = events.filter(([ev]) => ev.type === 'flee' && ev.gang === gi);
    let flee = '';
    if (bt.needed) {
      const able = withPets(g).filter((f) => !isPet(f) && onBattlefield(snap.live[gi][f.id]) && !fleeing.some(([ev]) => ev.fighterId === f.id));
      flee = `
        <p class="small">${bt.needed === 2 ? 'Natural 12: two models flee' : 'One model flees'} (Engaged models only if every model is Engaged).
          Fleeing is not going Out of Action; Seriously Injured models that flee roll to survive after the battle.</p>
        <ul class="plain">${fleeing.map(([ev, i]) => `<li class="row"><span class="grow">${esc(b.gangs[gi].fighters.find((f) => f.id === ev.fighterId)?.name)} flees</span>
          <button data-action="delete-event" data-i="${i}" title="Undo">✕</button></li>`).join('')}</ul>
        ${fleeing.length < bt.needed ? `<div class="row wrap">${able.map((f) => `<button data-action="flee" data-gang="${gi}" data-id="${esc(f.id)}">${esc(f.name)}${
          snap.live[gi][f.id] === STATUS.SI ? ' <small>(Seriously Injured)</small>' : ''} flees</button>`).join('')}</div>` : ''}`;
    }
    const voluntary = third && !bt.needed ? `<button data-action="flee-gang" data-gang="${gi}" class="${fled ? 'active ' : ''}danger"
      title="All models leave the battlefield and the gang loses the scenario">${fled ? 'Fled the battle (undo)' : 'Flee the battle voluntarily'}</button>` : '';
    return `
      <li class="bottle">
        <div class="row wrap"><strong class="grow">${esc(g.name)}${bt.required ? '' : ' <small class="muted">(no model taken Out of Action this round)</small>'}</strong>
          ${bt.required || bt.result ? `${resultButton('passed', 'Passed')}${resultButton('failed', 'Failed')}${resultButton('failed12', 'Failed, natural 12')}` : ''}
          ${voluntary}</div>
        ${flee}
      </li>`;
  }).join('');

  // 2. Check for Victory: objectives controlled by a side; for XP, one
  // Fighter (not a Pet or Vehicle) of that side is taken to control each.
  const holderSelect = (c) => {
    if (c.side === null) return '';
    const gangs = gangsOfSide(b, c.side);
    const able = fighterOpts(b, gangs, (f, gi) => !isPet(f) && !f.isVehicle && snap.status[gi][f.id] === STATUS.ACTIVE
      && !snap.arrivedNow[gi].includes(f.id), c.holder);
    const holder = `<select data-change="set-holder" data-obj="${esc(c.objective.id)}" aria-label="Fighter controlling ${esc(c.objective.label)} (XP)">
      ${opt('', 'Fighter for XP…', !c.holder)}${able}</select>`;
    // Mentor only matters when the holder gains the XP (once per battle).
    const hg = c.holder ? gangOf(b, c.holder) : -1;
    return holder + (c.holderXp ? mentorSelect(b, snap, alliedGangs(b, hg), 'mentor', round.mentors?.[c.objective.id], c.holder,
      ` data-change="set-mentor" data-obj="${esc(c.objective.id)}"`) : '');
  };
  // Burn Them Out: only the other side can control an objective in a side's zone.
  const zoneNote = (o) => (o.zone === null || o.zone === undefined ? ''
    : ` <small class="muted">in ${esc(sideName(b, o.zone))}'s zone, only ${esc(b.sides === 2 ? sideName(b, 1 - o.zone) : 'the other sides')} can control it</small>`);
  const objectives = snap.control.map((c) => `
    <li class="row wrap">
      <span class="grow">${esc(c.objective.label)}${c.objective.xpOnly ? ' <small class="muted">(XP only)</small>' : ''}${zoneNote(c.objective)}${
        snap.removedNow.includes(c.objective.id) ? ' <span class="badge ok">scored and removed</span>' : ''}</span>
      <select data-change="set-objective" data-obj="${esc(c.objective.id)}" aria-label="Held by">${opt('', 'Nobody', c.side === null)}${
        sideOpts(b, c.side, sidesOf(b).filter((s) => canHold(c.objective, s)))}</select>
      ${holderSelect(c)}
    </li>`).join('') + snap.removedBefore.map((r) => `
    <li class="row muted"><span class="grow">${esc(r.objective.label)}: scored by ${esc(sideName(b, r.side))} in round ${r.round}, removed</span></li>`).join('');

  // 3. Reinforcements arrive (from the deck at random, or any reserve model
  // for other rules) and are on the battlefield from the next round.
  const reinforcements = b.gangs.map((g, gi) => {
    const reserve = withPets(g).filter((f) => !isPet(f) && snap.live[gi][f.id] === STATUS.RESERVE);
    const arrived = events.filter(([ev]) => ev.type === 'arrival' && ev.gang === gi);
    if (!reserve.length && !arrived.length) return '';
    const deck = reserve.filter((f) => g.reinforcements.includes(f.id) && !arrived.some(([ev]) => ev.fighterId === f.id));
    const others = reserve.filter((f) => !g.reinforcements.includes(f.id) && !arrived.some(([ev]) => ev.fighterId === f.id));
    return `
      <li>
        <div class="row wrap"><strong class="grow">${esc(g.name)}</strong>
          ${deck.length ? `<button class="primary" data-action="draw-reinforcement" data-gang="${gi}">Draw from the deck at random (${deck.length} left)</button>` : ''}</div>
        <ul class="plain">${arrived.map(([ev, i]) => `<li class="row"><span class="grow">${esc(g.fighters.find((f) => f.id === ev.fighterId)?.name)} arrives${
          ev.random ? ' <small class="muted">(drawn at random)</small>' : ''}</span><button data-action="delete-event" data-i="${i}" title="Undo">✕</button></li>`).join('')}</ul>
        ${others.length ? `<details><summary>Other models arriving by special rules (${others.length})</summary><div class="row wrap">${
          others.map((f) => `<button data-action="arrive" data-gang="${gi}" data-id="${esc(f.id)}">${esc(f.name)} arrives</button>`).join('')}</div></details>` : ''}
      </li>`;
  }).join('');

  const jobs = b.gangs.flatMap((g, gi) => g.sideJobs.map((job) => {
    const done = snap.sideJobsDone.get(job.id);
    const name = `${esc(g.name)}: <em>${esc(sideJobDef(job.key)?.name)}</em>`;
    if (done === undefined)
      return `<li class="row"><span class="grow">${name}</span><button data-action="complete-job" data-gang="${gi}" data-job="${esc(job.id)}">Completed</button></li>`;
    if (done === round.n)
      return `<li class="row"><span class="grow">${name} <span class="badge ok">completed</span></span><button data-action="uncomplete-job" data-job="${esc(job.id)}">Undo</button></li>`;
    return `<li class="row muted"><span class="grow">${name}, completed in round ${done}</span></li>`;
  })).join('');

  const gained = sc.vpToWin && snap.vpGained.some(Boolean)
    ? `<p>VP this round: ${sidesOf(b).map((s) => `${esc(sideName(b, s))} +${snap.vpGained[s]}`).join(', ')}</p>` : '';
  return `
    <section class="card">
      <h3>End phase</h3>
      ${snap.hints.length ? `<ul class="hints">${snap.hints.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
      ${bottles ? `<h4>1. Bottle checks</h4><ul class="plain">${bottles}</ul>` : ''}
      ${objectives ? `<h4>2. Check for Victory: objectives held</h4><ul class="plain">${objectives}</ul>` : ''}
      ${gained}
      ${reinforcements ? `<h4>3. Reinforcements</h4><ul class="plain">${reinforcements}</ul>` : ''}
      ${jobs ? `<h4>Side Jobs</h4><ul class="plain">${jobs}</ul>` : ''}
      <label>Round notes<textarea data-bind="rounds.${ri}.notes" rows="2">${esc(round.notes)}</textarea></label>
    </section>`;
}

// ---- report ----

function reportView(b) {
  return `
    <section class="card">
      <div class="row wrap">
        <button class="primary" data-action="copy-md">Copy as Markdown</button>
        <button data-action="download-md">Download .md</button>
        <button data-action="export-json">Export battle (.json)</button>
        <button data-action="toggle-discord"${ui.discord ? ' class="active"' : ''}>For Discord</button>
      </div>
      ${ui.discord ? discordView(b) : ''}
      <article class="report">${markdownToHtml(toMarkdown(b))}</article>
    </section>`;
}

// ---- after the battle ----
//
// The Post-battle Sequence: result, Wrap-up (succumbing, captured models),
// Lasting Injuries, Reassign Territory and rewards.

const SUCCUMB = { '': 'not rolled', survived: 'Survived (3+)', succumbed: 'Succumbed (1-2)' };

function afterView(b) {
  const am = aftermath(b);
  const w = b.result.winner;
  const name = (id) => b.gangs[gangOf(b, id)]?.fighters.find((f) => f.id === id)?.name ?? '?';
  const lastingSelect = (f, action, value, id) => {
    const table = f?.isVehicle ? LASTING_DAMAGE : LASTING_INJURIES;
    return `<select data-change="${action}" data-id="${esc(id)}" aria-label="Lasting Injury">${opt('', 'not rolled', !value)}${
      table.map(([d, n]) => opt(`${n} (${d})`, `${d} ${n}`, value === `${n} (${d})`)).join('')}</select>`;
  };

  const wrapUp = am.wrapUp.map((x) => {
    const f = b.gangs[x.gang].fighters.find((m) => m.id === x.fighterId);
    const e = x.entry ?? {};
    return `
      <li class="row wrap">
        <span class="grow"><strong>${esc(f?.name)}</strong> <small class="muted">${esc(b.gangs[x.gang].name)}, ${esc(x.reason)}</small></span>
        <select data-change="set-succumb" data-id="${esc(x.fighterId)}" aria-label="D6 to survive">${
          Object.entries(SUCCUMB).map(([k, l]) => opt(k, l, (e.result ?? '') === k)).join('')}</select>
        ${e.result === 'succumbed' ? lastingSelect(f, 'set-succumb-lasting', e.lasting, x.fighterId) : ''}
      </li>`;
  }).join('');

  const captured = am.captured.map((c) => {
    const e = c.entry;
    return `
      <li class="row wrap">
        <span class="grow"><strong>${esc(name(c.fighterId))}</strong> <small class="muted">${esc(b.gangs[c.gang].name)}</small></span>
        <label class="inline">Captured by<select data-change="set-captor" data-id="${esc(c.fighterId)}">${opt('', '—', c.by === null)}${
          gangOpts(b, c.by, enemyGangs(b, c.gang))}</select></label>
        <label class="inline">Escape table<select data-change="set-escape" data-id="${esc(c.fighterId)}">${opt('', 'not rolled', !e.result)}${
          Object.entries(ESCAPE_RESULTS).map(([k, r]) => opt(k, `${r.d6} ${r.name}`, e.result === k)).join('')}</select></label>
        ${e.result === 'ransomed' ? `<label class="inline">D6 for the ransom<input type="number" min="1" max="6" class="num" data-change="set-ransom"
          data-id="${esc(c.fighterId)}" value="${Number.isFinite(e.ransom) ? e.ransom / 10 : ''}"></label>
          ${Number.isFinite(e.ransom) ? `<small>${e.ransom} credits</small>` : ''}` : ''}
        ${e.result ? `<p class="small muted grow">${esc(ESCAPE_RESULTS[e.result].help)}</p>` : ''}
      </li>`;
  }).join('');

  const lasting = b.gangs.map((g, gi) => am.lasting[gi].length ? `
    <h4>${esc(g.name)}</h4>
    <ul class="plain">${am.lasting[gi].map((x) => `<li>${esc(name(x.fighterId))}: <strong>${esc(x.lasting)}</strong>
      <small class="muted">(${esc(x.source)}${x.by ? `, by ${esc(name(x.by))}` : ''})</small></li>`).join('')}</ul>` : '').join('');

  const t = am.territory;
  let territory = '';
  if (t) {
    if (w === null) territory = `<p>${esc(t.name)}: set the winner first.</p>`;
    else if (t.draw) territory = `<p>Draw: ${esc(t.name)} does not change hands.</p>`;
    else territory = `<p class="row wrap"><span>${esc(t.name)} goes to</span>
      <select data-change="set-territory-to">${opt('', '—', t.to === null)}${gangOpts(b, t.to, t.winners)}</select></p>
      ${t.owner !== null ? `<p class="small muted">Controlled before by ${esc(b.gangs[t.owner].name)}.</p>` : ''}`;
  }

  const rewards = am.rewards.map((r) => {
    const g = b.gangs[r.gang];
    const rows = r.lines.map((l) => {
      let credits = l.credits === null ? '' : `${l.credits}`;
      if (l.dice && !l.repDice && !l.ransom) {
        const roll = b.aftermath.rolls[r.gang]?.[l.key];
        credits = `<input type="number" min="0" class="num" data-change="set-reward-roll" data-gang="${r.gang}" data-key="${esc(l.key)}"
          value="${Number.isFinite(roll) ? roll : ''}" placeholder="${esc(l.dice)}" aria-label="${esc(l.label)}: ${esc(l.dice)} roll">
          ${l.times !== 1 ? `×${l.times}` : ''} ${l.credits !== null ? `= ${l.credits}` : ''}`;
      }
      let rep = l.reputation ? (l.reputation > 0 ? `+${l.reputation}` : `${l.reputation}`) : '';
      if (l.repDice) {
        const roll = b.aftermath.rolls[r.gang]?.[l.key];
        rep = `+<input type="number" min="1" max="3" class="num" data-change="set-reward-roll" data-gang="${r.gang}" data-key="${esc(l.key)}"
          value="${Number.isFinite(roll) ? roll : ''}" placeholder="${esc(l.dice)}" aria-label="${esc(l.label)}: ${esc(l.dice)}">`;
      }
      if (l.other !== undefined) {
        const o = b.aftermath.other[r.gang][l.other];
        return `<tr>
          <td><input data-change="set-other" data-gang="${r.gang}" data-i="${l.other}" data-field="label" value="${esc(o.label)}" placeholder="e.g. Corpse Guild" aria-label="Source"></td>
          <td><input type="number" class="num" data-change="set-other" data-gang="${r.gang}" data-i="${l.other}" data-field="credits" value="${esc(o.credits)}" aria-label="Credits"></td>
          <td><input type="number" class="num" data-change="set-other" data-gang="${r.gang}" data-i="${l.other}" data-field="reputation" value="${esc(o.reputation)}" aria-label="Reputation"></td>
          <td><button data-action="remove-other" data-gang="${r.gang}" data-i="${l.other}" title="Remove">✕</button></td></tr>`;
      }
      return `<tr><td>${esc(l.label)}${l.note ? ` <small class="muted">${esc(l.note)}</small>` : ''}</td><td>${credits}</td><td>${rep}</td><td></td></tr>`;
    }).join('');
    const outcome = { win: 'won', loss: 'lost', draw: 'draw' }[r.outcome] ?? 'result not set';
    return `
      <section class="card gang g${g.side}">
        <h3>${esc(g.name)} <small class="muted">${esc(outcome)}</small></h3>
        <div class="scroll"><table class="rewards">
          <thead><tr><th>Source</th><th>Credits</th><th>Reputation</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="4" class="muted">No rewards yet.</td></tr>'}</tbody>
          <tfoot><tr><th>Total</th><th>${r.credits}</th><th>${r.reputation > 0 ? '+' : ''}${r.reputation}</th><th></th></tr></tfoot>
        </table></div>
        ${r.open ? `<p class="small muted">${r.open} dice still to roll.</p>` : ''}
        <button data-action="add-other" data-gang="${r.gang}">Add another source</button>
      </section>`;
  }).join('');

  return `
    <section class="card">
      <h2>Result</h2>
      <label class="inline">Winner <select data-change="set-winner">${opt('', 'Undecided', w === null)}${sideOpts(b, w)}${opt('draw', 'Draw', w === 'draw')}</select></label>
      <label>Notes<textarea data-bind="result.notes" data-rerender rows="3">${esc(b.result.notes)}</textarea></label>
    </section>
    <section class="card">
      <h2>1. Wrap-up</h2>
      <h3>Succumbing to injuries</h3>
      ${wrapUp ? `<p class="small muted">D6 for each: 3+ survives, 1-2 succumbs and rolls a Lasting Injury.</p><ul class="plain">${wrapUp}</ul>`
        : '<p class="muted">Nobody was Seriously Injured at the end or fled while Seriously Injured.</p>'}
      <h3>Captured</h3>
      ${captured ? `<ul class="plain">${captured}</ul>` : '<p class="muted">Nobody was Captured.</p>'}
    </section>
    <section class="card">
      <h2>Lasting Injuries</h2>
      ${lasting || '<p class="muted">No Lasting Injuries recorded.</p>'}
    </section>
    ${t ? `<section class="card"><h2>2. Reassign Territory</h2>${territory}</section>` : ''}
    <h2 class="section-title">3. Rewards <small class="muted">${esc(am.phase.name)}${
      b.campaign.phase !== 'none' && b.campaign.cycle ? `, cycle ${b.campaign.cycle}` : ''}</small></h2>
    ${b.campaign.phase === 'none' ? '<p class="muted small">Set the campaign phase in Setup for the credits and Reputation of the campaign.</p>' : ''}
    <div class="sides many" style="--n: ${Math.min(b.gangs.length, 3)}">${rewards}</div>
    <p class="small muted">Reputation gains are applied before losses; Reputation never drops below 1. XP is listed in the report.</p>`;
}

// The report split into Discord messages, each with its own copy button.
function discordView(b) {
  const msgs = toDiscord(b);
  const items = msgs.map((m, i) => `
    <li class="discord-msg">
      <div class="row">
        <strong class="grow">Message ${i + 1} of ${msgs.length}</strong>
        <small class="muted">${m.length} / ${DISCORD_LIMIT} characters</small>
        <button class="${ui.copied.has(i) ? '' : 'primary'}" data-action="copy-discord" data-i="${i}">${ui.copied.has(i) ? 'Copied ✓' : 'Copy'}</button>
      </div>
      <pre>${esc(m)}</pre>
    </li>`).join('');
  return `
    <div class="discord">
      <p class="muted small">Discord allows ${DISCORD_LIMIT} characters per message${msgs.length > 1
        ? `, so the report is split into ${msgs.length} messages. Copy and send them one after the other` : '. Copy and send it'}.</p>
      <ol class="plain">${items}</ol>
    </div>`;
}

// ---- Mundamanager import dialog ----
//
// Either load the campaign once (1 request, then saved until refreshed) and
// pick both gangs from it, or paste the two gang links directly. Each gang
// then costs 1 request.

function importDialog(b) {
  const d = ui.dlg;
  const busy = d.busy ? ' disabled' : '';
  const gangField = (gi) => {
    const label = `${gangLabel(gi)} <small class="muted">side ${b.gangs[gi].side + 1}, now: ${esc(b.gangs[gi].name)}</small>`;
    if (d.campaign) {
      const opts = d.campaign.gangs.map((x) =>
        opt(x.id, [x.name, x.type, x.player].filter(Boolean).join(' · '), x.id === d.picks[gi])).join('');
      return `<label>${label}<select name="gang${gi}" data-change="mm-pick" data-gang="${gi}">${opt('', '— keep as is —')}${opts}</select></label>`;
    }
    return `<label>${label}<input name="gang${gi}" data-change="mm-pick" data-gang="${gi}" value="${esc(d.picks[gi])}"
      placeholder="https://www.mundamanager.com/gang/…"></label>`;
  };
  const when = (at) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const saved = d.campaign ? [] : savedCampaigns();
  const savedList = saved.length ? `
      <p class="small muted">Saved campaigns (no request needed):</p>
      <ul class="plain">${saved.map((c) => `
        <li class="row"><button class="pick grow" data-action="mm-use-saved" data-id="${esc(c.id)}"${busy}>
          <strong>${esc(c.name || c.id)}</strong> <small class="muted">${c.gangs.length} gangs · loaded ${esc(when(c.at))}</small>
        </button><button data-action="mm-forget" data-id="${esc(c.id)}" title="Forget this campaign" aria-label="Forget ${esc(c.name)}">✕</button></li>`).join('')}
      </ul>` : '';
  const gangName = (id) => d.campaign?.gangs.find((x) => x.id === id)?.name ?? 'unknown gang';
  const challenges = d.campaign?.challenges ?? [];
  const challengeList = challenges.length ? `
      <p class="small muted">Open challenges: pick one to set up the gangs, sides, cycle and Territory.</p>
      <ul class="plain">${challenges.map((c) => `
        <li><button class="pick" data-action="mm-use-challenge" data-id="${esc(c.id)}"${busy}>
          <strong>${esc(c.participants.filter((p) => p.role === 'attacker').map((p) => gangName(p.gangId)).join(' & '))}</strong> vs
          <strong>${esc(c.participants.filter((p) => p.role !== 'attacker').map((p) => gangName(p.gangId)).join(' & '))}</strong>
          <small class="muted">${esc([c.scenario, c.territory?.name,
            c.phase ? `${CAMPAIGN_PHASES[c.phase.phase].name} cycle ${c.phase.cycle}` : c.cycle && `cycle ${c.cycle}`, c.date].filter(Boolean).join(' · '))}</small>
        </button></li>`).join('')}</ul>`
    : d.campaign && !d.campaign.challenges ? '<p class="small muted">Refresh the campaign to see its open challenges.</p>' : '';
  const source = d.campaign ? `
      <div class="row wrap"><span class="grow">Campaign <strong>${esc(d.campaign.name || d.campaignId)}</strong>,
        ${d.campaign.gangs.length} gangs <small class="muted">· loaded ${esc(when(d.campaign.at))}</small></span>
        <button data-action="mm-refresh"${busy} title="Load the campaign again from Mundamanager">Refresh</button>
        <button data-action="mm-back"${busy}>Other campaign or gang links</button></div>${challengeList}` : `${savedList}
      <form data-submit="mm-load-campaign" class="row wrap">
        <label class="grow">Campaign link or ID
          <input name="campaign" value="${esc(d.campaignInput)}" placeholder="https://www.mundamanager.com/campaigns/…" autofocus>
        </label>
        <button${busy}>Load campaign</button>
      </form>
      <p class="muted small">Or paste each gang's link below.</p>`;
  const status = d.busy ? `<p class="busy" role="status">${esc(d.busy)}</p>` : '';
  const error = d.error ? `
    <div class="error" role="alert">
      <p>${esc(d.error)}</p>
      ${d.pending ? `
        <p>You can open <a href="${esc(d.pending.url)}" target="_blank" rel="noopener">this link</a> yourself,
          copy the whole page and paste it here:</p>
        <form data-submit="mm-paste" class="stack">
          <textarea name="json" rows="4" required aria-label="Pasted JSON"></textarea>
          <div><button>Use pasted data</button></div>
        </form>` : ''}
    </div>` : '';
  return `
    <div class="backdrop" data-action="close-dialog">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-title">
        <div class="row">
          <h2 id="dlg-title" class="grow">Import gangs from Mundamanager</h2>
          <button data-action="close-dialog" aria-label="Close">✕</button>
        </div>
        ${source}
        <form data-submit="mm-import" class="stack">
          ${b.gangs.map((g, gi) => gangField(gi)).join('')}
          <div><button class="primary"${busy}>Import</button></div>
        </form>
        ${status}${error}
        <details>
          <summary>Settings</summary>
          <form data-submit="mm-base" class="row wrap">
            <label class="grow">API base URL<input name="base" value="${esc(getBaseUrl())}"></label>
            <button>Save</button>
          </form>
          <p class="muted small">Requests go directly from your browser to Mundamanager, are spaced out to stay
            below the API's rate limit and are cached for 10 minutes.</p>
        </details>
      </div>
    </div>`;
}

const waitHandler = (d) => (ms) => {
  d.busy = `Waiting ${Math.ceil(ms / 1000)} s for the Mundamanager rate limit…`;
  if (ui.dlg === d) render();
};

async function loadCampaign(d, input, force = false) {
  d.campaignInput = input;
  d.campaignId = extractId(input, 'campaign');
  d.error = null;
  d.pending = null;
  if (!d.campaignId) {
    d.error = 'That is not a Mundamanager campaign link or ID.';
    render();
    return;
  }
  d.busy = force ? 'Refreshing campaign…' : 'Loading campaign…';
  render();
  try {
    setCampaign(d, await fetchCampaign(d.campaignId, { force, onWait: waitHandler(d) }));
    if (force) toast('Campaign refreshed.');
  } catch (e) {
    d.error = e.message;
    d.pending = { kind: 'campaign', url: campaignDataUrl(d.campaignId) };
  }
  d.busy = '';
  if (ui.dlg === d) render();
}

function setCampaign(d, campaign) {
  d.campaign = campaign;
  // Keep picks that are gangs of this campaign; links typed before do not apply.
  d.picks = d.picks.map((id) => (campaign.gangs.some((x) => x.id === id) ? id : ''));
}

function startImport(d) {
  const b = battle();
  const todo = [];
  for (const gi of b.gangs.keys()) {
    const input = (d.picks[gi] ?? '').trim();
    if (!input) continue;
    const gangId = d.campaign ? input : extractId(input, 'gang');
    if (!gangId) {
      d.error = `${gangLabel(gi)}: that is not a Mundamanager gang link or ID.`;
      d.pending = null;
      render();
      return;
    }
    todo.push({ gi, gangId });
  }
  if (!todo.length) {
    d.error = 'Pick at least one gang.';
    render();
    return;
  }
  if (new Set(todo.map((x) => x.gangId)).size < todo.length) {
    d.error = 'The same gang is picked more than once.';
    render();
    return;
  }
  const replaced = todo.map(({ gi }) => b.gangs[gi]).filter((g) => g.fighters.length);
  if (replaced.length && !confirm(`Replace the fighters of ${replaced.map((g) => g.name).join(' and ')} with the imported ones?`)) return;
  d.queue = todo;
  d.imported = [];
  runImport(d);
}

// Imports the queued gangs one after the other. On failure the dialog offers
// to paste that gang's data; mm-paste then resumes the queue.
async function runImport(d) {
  d.error = null;
  d.pending = null;
  while (d.queue.length) {
    const { gi, gangId } = d.queue[0];
    d.busy = `Loading ${gangLabel(gi)}…`;
    render();
    let gang;
    try {
      gang = await fetchGang(gangId, { onWait: waitHandler(d) });
    } catch (e) {
      d.busy = '';
      d.error = `${gangLabel(gi)}: ${e.message}`;
      d.pending = { kind: 'gang', url: gangDataUrl(gangId) };
      if (ui.dlg === d) render();
      return;
    }
    if (ui.dlg !== d) return;
    applyGang(d, gi, gang);
  }
  finishImport(d);
}

function applyGang(d, gi, gang) {
  const b = battle();
  const g = b.gangs[gi];
  const info = d.campaign?.gangs.find((x) => x.id === gang.id) ?? {};
  // Keep fighters that are referenced by recorded events but missing from the import.
  const kept = g.fighters.filter((f) => isReferenced(b, gi, f.id) && !gang.fighters.some((n) => n.id === f.id));
  g.name = gang.name || info.name || g.name;
  g.type = gang.type || info.type || g.type;
  g.player = info.player || g.player;
  // Owners set by hand survive a re-import.
  for (const f of gang.fighters) {
    const old = g.fighters.find((o) => o.id === f.id);
    if (isPet(f) && old?.owner && gang.fighters.some((o) => o.id === old.owner)) f.owner = old.owner;
  }
  g.fighters = [...gang.fighters, ...kept];
  const known = (id) => g.fighters.some((f) => f.id === id && !isPet(f));
  g.crew = g.crew.filter(known);
  g.randomCrew = g.randomCrew.filter(known);
  g.reinforcements = g.reinforcements.filter(known);
  g.randomCrew = g.randomCrew.filter(known);
  g.extraCrew = g.extraCrew.filter(known);
  g.source = { campaignId: d.campaign?.id || undefined, gangId: gang.id, at: Date.now() };
  d.queue.shift();
  d.imported.push(`${gang.fighters.length} fighters of ${g.name}`);
  save();
}

function finishImport(d) {
  ui.dlg = null;
  commit();
  toast(`Imported ${d.imported.join(' and ')}. Now set the starting crew.`);
}

// Removes gang gi from the battle; gang indices after it shift down by one.
function removeGang(b, gi) {
  b.gangs.splice(gi, 1);
  const shift = (x) => (x > gi ? x - 1 : x);
  for (const r of b.rounds) {
    for (const e of r.events) e.gang = shift(e.gang);
    if (r.priority !== null) r.priority = r.priority === gi ? null : shift(r.priority);
    r.bottles = Object.fromEntries(Object.entries(r.bottles).filter(([k]) => +k !== gi).map(([k, v]) => [shift(+k), v]));
    r.fledGangs = r.fledGangs.filter((x) => x !== gi).map(shift);
  }
  const a = b.aftermath;
  for (const key of ['rolls', 'other']) a[key] = Object.fromEntries(Object.entries(a[key]).filter(([k]) => +k !== gi).map(([k, v]) => [shift(+k), v]));
  if (a.territoryTo !== null) a.territoryTo = a.territoryTo === gi ? null : shift(a.territoryTo);
  for (const c of Object.values(a.captured)) if (c.by !== undefined && c.by !== null) c.by = c.by === gi ? null : shift(c.by);
}

// Burn Them Out keeps three objectives per side. Changing the number of
// sides rebuilds them, which clears objective control recorded so far.
function resetZones(b) {
  if (!SCENARIOS[b.scenario.key].perSideZone) return true;
  const used = b.rounds.some((r) => Object.keys(r.objectives).length);
  return !used || confirm('Changing the number of sides rebuilds the Burn Them Out objectives and clears the objectives recorded so far. Continue?');
}
function rebuildZones(b) {
  if (!SCENARIOS[b.scenario.key].perSideZone) return;
  const xpOnly = b.scenario.objectives.filter((o) => o.xpOnly);
  b.scenario = scenarioSetup(b.scenario.key, b.sides);
  b.scenario.objectives.push(...xpOnly);
  for (const r of b.rounds) r.objectives = {};
}

// Bone Shrine Staked: the shrine counts as an objective for XP only.
function syncShrine(b) {
  const want = territoryOf(b.campaign.territory?.name)?.key === 'bone_shrine';
  const has = b.scenario.objectives.some((o) => o.xpOnly);
  if (want && !has) b.scenario.objectives.push({ id: uid(), label: 'Shrine', zone: null, xpOnly: true });
  if (!want && has) b.scenario.objectives = b.scenario.objectives.filter((o) => !o.xpOnly);
}

// Sets the battle up from a Mundamanager challenge: attackers on side 1,
// defenders on side 2, cycle, phase and the Staked Territory. The gangs are
// then imported as usual.
function useChallenge(b, d, id) {
  const c = d.campaign.challenges.find((x) => x.id === id);
  if (!c) return;
  const attackers = c.participants.filter((p) => p.role === 'attacker');
  const defenders = c.participants.filter((p) => p.role !== 'attacker');
  if (!attackers.length || !defenders.length) {
    d.error = 'This challenge has no attacker or no defender.';
    render();
    return;
  }
  const want = [...attackers.map((p) => ({ ...p, side: 0 })), ...defenders.map((p) => ({ ...p, side: 1 }))];
  if (b.rounds.some((r) => r.events.length) && b.gangs.length !== want.length) {
    d.error = 'The battle already has events; the number of gangs cannot change any more.';
    render();
    return;
  }
  while (b.gangs.length < want.length) b.gangs.push(emptyGang(gangLabel(b.gangs.length), 0));
  while (b.gangs.length > want.length && !b.gangs.at(-1).fighters.length) b.gangs.pop();
  want.forEach((p, gi) => { b.gangs[gi].side = p.side; });
  d.picks = b.gangs.map((g, gi) => want[gi]?.gangId ?? '');
  b.attacker = 0;
  // The API has no phase; it is inferred from the battles' cycles (see
  // inferPhases) and marked as such until the user sets it.
  if (c.phase) {
    b.campaign.phase = c.phase.phase;
    b.campaign.cycle = c.phase.cycle;
    b.campaign.phaseInferred = c.phase.reason;
  } else {
    b.campaign.cycle = c.cycle;
  }
  b.campaign.challengeId = c.id;
  if (c.territory) {
    const known = d.campaign.territories?.find((x) => x.id === c.territory.id || x.name === c.territory.name);
    b.campaign.territory = { name: c.territory.name, id: c.territory.id, ownerGangId: known?.ownerGangId || null };
  }
  const scenario = Object.keys(SCENARIOS).find((k) => SCENARIOS[k].name.toLowerCase() === c.scenario.toLowerCase());
  if (scenario && scenario !== b.scenario.key) b.scenario = scenarioSetup(scenario, b.sides);
  syncShrine(b);
  save();
  toast('Challenge set up. Now import the gangs.');
  render();
}

// ---- event handling ---------------------------------------------------------

const clickActions = {
  'new-battle'() {
    const b = newBattle();
    battles.push(b);
    save();
    location.hash = `#/b/${b.id}/setup`;
  },
  'delete-battle'(el) {
    const b = battles.find((x) => x.id === el.dataset.id);
    if (!b || !confirm(`Delete "${battleTitle(b)}"? This cannot be undone.`)) return;
    battles = battles.filter((x) => x !== b);
    commit();
  },
  'open-import'(el, b) {
    const campaignId = b.gangs.map((g) => g.source?.campaignId).find(Boolean) ?? '';
    const d = ui.dlg = {
      campaignInput: campaignId,
      campaignId,
      campaign: null,
      picks: b.gangs.map((g) => g.source?.gangId ?? ''),
      busy: '', error: null, pending: null, queue: [],
    };
    // Reopen the campaign used before if it is saved.
    const saved = campaignId && savedCampaign(campaignId);
    if (saved) setCampaign(d, saved);
    render();
  },
  'mm-use-saved'(el) {
    const d = ui.dlg;
    d.campaignId = d.campaignInput = el.dataset.id;
    d.error = null;
    d.pending = null;
    const saved = savedCampaign(el.dataset.id);
    if (saved) setCampaign(d, saved);
    render();
  },
  'mm-forget'(el) {
    forgetCampaign(el.dataset.id);
    render();
  },
  'mm-refresh'() {
    loadCampaign(ui.dlg, ui.dlg.campaignId, true);
  },
  'close-dialog'(el, b, e) {
    if (el.classList.contains('backdrop') && e.target !== el) return; // click inside the modal
    ui.dlg = null;
    render();
  },
  'mm-back'() {
    const d = ui.dlg;
    d.campaign = null;
    d.error = null;
    d.pending = null;
    d.picks = d.picks.map((id) => (id ? `${getBaseUrl()}/gang/${id}` : ''));
    render();
  },
  'remove-fighter'(el, b) {
    const gi = +el.dataset.gang;
    const id = el.dataset.id;
    if (isReferenced(b, gi, id)) {
      alert('This fighter appears in recorded events or Side Jobs. Remove those first.');
      return;
    }
    const g = b.gangs[gi];
    setRole(g, id, '');
    g.fighters = g.fighters.filter((f) => f.id !== id);
    for (const f of g.fighters) if (f.owner === id) f.owner = null;
    commit();
  },
  'crew-all'(el, b) {
    const g = b.gangs[+el.dataset.gang];
    for (const f of g.fighters) if (!isPet(f) && !f.unavailable?.length && !roleOf(g, f.id)) setRole(g, f.id, 'chosen');
    commit();
  },
  'crew-none'(el, b) {
    const g = b.gangs[+el.dataset.gang];
    g.crew = [];
    g.randomCrew = [];
    g.reinforcements = [];
    commit();
  },
  roll(el, b) {
    const g = b.gangs[+el.dataset.gang];
    const n = rollDice(el.dataset.dice);
    g.rolls[el.dataset.key] = n;
    commit();
    toast(`${g.name} rolled ${n} on ${el.dataset.dice}.`);
  },
  // Deal the missing random crew members / Reinforcements from the fighters
  // that can take part and have no role yet (rules: shuffle the Model Cards).
  'deal-random'(el, b) {
    deal(b, +el.dataset.gang, 'random', 'random');
  },
  'deal-reinforcements'(el, b) {
    deal(b, +el.dataset.gang, 'reinforcements', 'reinforcement');
  },
  // End phase, Reinforcements step: draw one card from the deck at random.
  'draw-reinforcement'(el, b) {
    const gi = +el.dataset.gang;
    const g = b.gangs[gi];
    const ri = roundIndex(b);
    const snap = replay(b).rounds[ri];
    const arrived = new Set(snap.arrivedNow[gi]);
    const deck = g.reinforcements.filter((id) => snap.live[gi][id] === STATUS.RESERVE && !arrived.has(id));
    if (!deck.length) return;
    const id = shuffle(deck)[0];
    b.rounds[ri].events.push({ id: uid(), type: 'arrival', gang: gi, fighterId: id, reinforcement: true, random: true });
    commit();
    toast(`Drawn: ${g.fighters.find((f) => f.id === id)?.name}.`);
  },
  arrive(el, b) {
    const gi = +el.dataset.gang;
    b.rounds[roundIndex(b)].events.push({ id: uid(), type: 'arrival', gang: gi, fighterId: el.dataset.id,
      reinforcement: b.gangs[gi].reinforcements.includes(el.dataset.id) });
    commit();
  },
  bottle(el, b) {
    const r = b.rounds[roundIndex(b)];
    const gi = +el.dataset.gang;
    r.bottles[gi] = r.bottles[gi] === el.dataset.value ? undefined : el.dataset.value;
    if (!r.bottles[gi]) delete r.bottles[gi];
    // A passed check (or fewer models to flee) leaves no flee events behind.
    const keep = r.bottles[gi] === 'failed12' ? 2 : r.bottles[gi] === 'failed' ? 1 : 0;
    let n = 0;
    r.events = r.events.filter((e) => !(e.type === 'flee' && e.gang === gi) || ++n <= keep);
    commit();
  },
  flee(el, b) {
    b.rounds[roundIndex(b)].events.push({ id: uid(), type: 'flee', gang: +el.dataset.gang, fighterId: el.dataset.id });
    commit();
  },
  'flee-gang'(el, b) {
    const r = b.rounds[roundIndex(b)];
    const gi = +el.dataset.gang;
    if (r.fledGangs.includes(gi)) r.fledGangs = r.fledGangs.filter((x) => x !== gi);
    else if (confirm(`${b.gangs[gi].name} flees the battle: all their models leave and they lose the scenario. Continue?`)) r.fledGangs.push(gi);
    commit();
  },
  'add-side'(el, b) {
    if (!resetZones(b)) return;
    b.sides++;
    b.gangs.push(emptyGang(gangLabel(b.gangs.length), b.sides - 1));
    rebuildZones(b);
    commit();
  },
  // Removes a side and its gangs (only before they appear in any event).
  'remove-side'(el, b) {
    const side = +el.dataset.side;
    const gangs = gangsOfSide(b, side);
    if (gangs.some((gi) => b.rounds.some((r) => r.events.some((e) => e.gang === gi))
      || b.gangs[gi].fighters.some((f) => isReferenced(b, gi, f.id)))) {
      alert('Gangs of this side appear in recorded events. Remove those first.');
      return;
    }
    if (!confirm(`Remove ${sideName(b, side)}${gangs.length ? ' and its gangs' : ''} from the battle?`)) return;
    if (!resetZones(b)) return;
    for (const gi of [...gangs].reverse()) removeGang(b, gi);
    const shift = (s) => (s > side ? s - 1 : s);
    for (const g of b.gangs) g.side = shift(g.side);
    if (b.attacker !== null) b.attacker = b.attacker === side ? null : shift(b.attacker);
    if (typeof b.result.winner === 'number') b.result.winner = b.result.winner === side ? null : shift(b.result.winner);
    for (const r of b.rounds) {
      r.objectives = Object.fromEntries(Object.entries(r.objectives)
        .filter(([, s]) => s !== side).map(([k, s]) => [k, s === null ? null : shift(s)]));
    }
    for (const o of b.scenario.objectives) if (o.zone !== null && o.zone !== undefined && !o.xpOnly) o.zone = o.zone === side ? -1 : shift(o.zone);
    b.sides--;
    rebuildZones(b);
    commit();
  },
  'add-gang'(el, b) {
    const side = +el.dataset.side;
    b.gangs.push(emptyGang(gangLabel(b.gangs.length), side));
    commit();
  },
  'remove-gang'(el, b) {
    const gi = +el.dataset.gang;
    const g = b.gangs[gi];
    if (g.fighters.some((f) => isReferenced(b, gi, f.id)) || b.rounds.some((r) => r.events.some((e) => e.gang === gi))) {
      alert('This gang appears in recorded events. Remove those first.');
      return;
    }
    if (!confirm(`Remove ${g.name} from this battle?`)) return;
    removeGang(b, gi);
    commit();
  },
  'add-other'(el, b) {
    const gi = +el.dataset.gang;
    (b.aftermath.other[gi] ??= []).push({ label: '', credits: 0, reputation: 0 });
    commit();
  },
  'remove-other'(el, b) {
    b.aftermath.other[+el.dataset.gang].splice(+el.dataset.i, 1);
    commit();
  },
  async 'load-territories'(el) {
    el.disabled = true;
    el.textContent = 'Loading…';
    try {
      await fetchCampaign(el.dataset.id, { force: true });
      toast('Territories loaded.');
    } catch (e) {
      toast(`Could not load the campaign: ${e.message}`);
    }
    render();
  },
  'mm-use-challenge'(el, b) {
    useChallenge(b, ui.dlg, el.dataset.id);
  },
  'remove-job'(el, b) {
    const g = b.gangs[+el.dataset.gang];
    const job = g.sideJobs[+el.dataset.job];
    const used = b.rounds.some((r) => r.events.some((e) => e.sideJobId === job.id));
    if (used && !confirm('This Side Job was marked as completed. Remove it and its completion?')) return;
    for (const r of b.rounds) r.events = r.events.filter((e) => e.sideJobId !== job.id);
    g.sideJobs.splice(+el.dataset.job, 1);
    commit();
  },
  'random-target'(el, b) {
    const gi = +el.dataset.gang;
    const job = b.gangs[gi].sideJobs[+el.dataset.job];
    const rule = RANDOM_TARGET[job.key];
    const pool = rule.pool(b, gi);
    if (!pool.length) {
      alert(rule.none);
      return;
    }
    job[rule.field] = pool[Math.floor(Math.random() * pool.length)].id;
    commit();
  },
  'add-objective'(el, b) {
    b.scenario.objectives.push({ id: uid(), label: `Objective ${b.scenario.objectives.length + 1}`, zone: null });
    commit();
  },
  'remove-objective'(el, b) {
    b.scenario.objectives.splice(+el.dataset.i, 1);
    commit();
  },
  'add-round'(el, b) {
    b.rounds.push(newRound(b));
    ui.round = b.rounds.length - 1;
    ui.form = null;
    commit();
  },
  'select-round'(el) {
    ui.round = +el.dataset.i;
    ui.form = null;
    render();
  },
  'delete-round'(el, b) {
    const r = b.rounds.at(-1);
    if (r.events.length && !confirm(`Delete round ${r.n} and its ${r.events.length} events?`)) return;
    b.rounds.pop();
    ui.round = null;
    ui.form = null;
    commit();
  },
  'event-form'(el, b) {
    const f = { round: roundIndex(b), type: el.dataset.type, gang: +el.dataset.gang, fighterId: el.dataset.id };
    if (f.type === 'arrival') {
      const ev = { id: uid(), type: 'arrival', gang: f.gang, fighterId: f.fighterId };
      if (b.gangs[f.gang].reinforcements.includes(f.fighterId)) ev.reinforcement = true;
      b.rounds[f.round].events.push(ev);
      ui.form = null;
      commit();
      return;
    }
    const same = ui.form && ['round', 'type', 'gang', 'fighterId'].every((k) => ui.form[k] === f[k]);
    ui.form = same ? null : f;
    render();
    document.querySelector('.event-form select, .event-form input')?.focus();
  },
  'cancel-form'() {
    ui.form = null;
    render();
  },
  'move-event'(el, b) {
    const evs = b.rounds[roundIndex(b)].events;
    const i = +el.dataset.i;
    const j = i + +el.dataset.d;
    if (j < 0 || j >= evs.length) return;
    [evs[i], evs[j]] = [evs[j], evs[i]];
    commit();
  },
  'delete-event'(el, b) {
    b.rounds[roundIndex(b)].events.splice(+el.dataset.i, 1);
    commit();
  },
  'complete-job'(el, b) {
    b.rounds[roundIndex(b)].events.push({ id: uid(), type: 'side_job', gang: +el.dataset.gang, sideJobId: el.dataset.job });
    commit();
  },
  'uncomplete-job'(el, b) {
    const r = b.rounds[roundIndex(b)];
    r.events = r.events.filter((e) => !(e.type === 'side_job' && e.sideJobId === el.dataset.job));
    commit();
  },
  'copy-md'(el, b) {
    navigator.clipboard.writeText(toMarkdown(b)).then(
      () => toast('Report copied to the clipboard.'),
      () => toast('Copying failed; use Download instead.'));
  },
  'toggle-discord'() {
    ui.discord = !ui.discord;
    ui.copied = new Set();
    render();
  },
  'copy-discord'(el, b) {
    const i = +el.dataset.i;
    navigator.clipboard.writeText(toDiscord(b)[i]).then(() => {
      ui.copied.add(i);
      render();
    }, () => toast('Copying failed; select the text and copy it by hand.'));
  },
  'download-md'(el, b) {
    download(`${fileSlug(b)}.md`, toMarkdown(b), 'text/markdown');
  },
  'export-json'(el, b) {
    download(`${fileSlug(b)}.json`, JSON.stringify(b, null, 2), 'application/json');
  },
};

const changeActions = {
  'form-cause'(el) {
    ui.form.cause = el.value;
    render();
    document.querySelector('.event-form select[name="by"], .event-form input')?.focus();
  },
  'mm-pick'(el) {
    ui.dlg.picks[+el.dataset.gang] = el.value; // survives re-renders while loading
  },
  'set-scenario'(el, b) {
    const used = b.rounds.some((r) => Object.keys(r.objectives).length);
    if (used && !confirm('Changing the scenario clears the objectives recorded so far. Continue?')) {
      render();
      return;
    }
    b.scenario = scenarioSetup(el.value, b.sides);
    for (const r of b.rounds) r.objectives = {};
    syncShrine(b);
    commit();
  },
  'set-agitator'(el, b) {
    b.gangs[+el.dataset.gang].agitator = el.checked;
    commit();
  },
  'set-cycle'(el, b) {
    const n = parseInt(el.value, 10);
    b.campaign.cycle = Number.isInteger(n) && n > 0 ? n : null;
    commit();
  },
  'set-phase'(el, b) {
    b.campaign.phase = el.value;
    delete b.campaign.phaseInferred;
    commit();
  },
  'set-territory'(el, b) {
    const known = savedTerritories(b).find((x) => x.name === el.value);
    b.campaign.territory = el.value ? { name: el.value, id: known?.id ?? null, ownerGangId: known?.ownerGangId || null } : null;
    syncShrine(b);
    commit();
  },
  'set-territory-to'(el, b) {
    b.aftermath.territoryTo = el.value === '' ? null : +el.value;
    commit();
  },
  'set-succumb'(el, b) {
    const s = b.aftermath.succumb;
    if (el.value) s[el.dataset.id] = { ...s[el.dataset.id], result: el.value };
    else delete s[el.dataset.id];
    if (s[el.dataset.id]?.result === 'survived') delete s[el.dataset.id].lasting;
    commit();
  },
  'set-succumb-lasting'(el, b) {
    b.aftermath.succumb[el.dataset.id].lasting = el.value || undefined;
    commit();
  },
  'set-captor'(el, b) {
    const c = (b.aftermath.captured[el.dataset.id] ??= {});
    c.by = el.value === '' ? null : +el.value;
    commit();
  },
  'set-escape'(el, b) {
    const c = (b.aftermath.captured[el.dataset.id] ??= {});
    c.result = el.value || '';
    if (c.result !== 'ransomed') delete c.ransom;
    commit();
  },
  'set-ransom'(el, b) {
    const n = parseInt(el.value, 10);
    const c = (b.aftermath.captured[el.dataset.id] ??= {});
    if (Number.isInteger(n) && n > 0) c.ransom = n * 10;
    else delete c.ransom;
    commit();
  },
  'set-reward-roll'(el, b) {
    const n = parseInt(el.value, 10);
    const rolls = (b.aftermath.rolls[+el.dataset.gang] ??= {});
    if (Number.isInteger(n) && n >= 0) rolls[el.dataset.key] = n;
    else delete rolls[el.dataset.key];
    commit();
  },
  'set-other'(el, b) {
    const o = b.aftermath.other[+el.dataset.gang][+el.dataset.i];
    o[el.dataset.field] = el.dataset.field === 'label' ? el.value : Number(el.value) || 0;
    commit();
  },
  'set-role'(el, b) {
    setRole(b.gangs[+el.dataset.gang], el.dataset.id, el.value);
    commit();
  },
  'set-owner'(el, b) {
    b.gangs[+el.dataset.gang].fighters.find((f) => f.id === el.dataset.id).owner = el.value || null;
    commit();
  },
  'set-roll'(el, b) {
    const n = parseInt(el.value, 10);
    const rolls = b.gangs[+el.dataset.gang].rolls;
    if (Number.isInteger(n) && n >= 0) rolls[el.dataset.key] = n;
    else delete rolls[el.dataset.key];
    commit();
  },
  'set-deployment'(el, b) {
    b.deployment = el.value;
    commit();
  },
  'set-crew-table'(el, b) {
    b.crewTable = el.value;
    for (const g of b.gangs) g.rolls = {};
    commit();
  },
  'set-attacker'(el, b) {
    b.attacker = el.value === '' ? null : +el.value;
    for (const g of b.gangs) g.rolls = {};
    commit();
  },
  'add-job'(el, b) {
    if (!el.value) return;
    b.gangs[+el.dataset.gang].sideJobs.push({ id: uid(), key: el.value, ownTarget: null, enemyTarget: null });
    commit();
  },
  'set-job-target'(el, b) {
    b.gangs[+el.dataset.gang].sideJobs[+el.dataset.job][el.dataset.field] = el.value || null;
    commit();
  },
  'set-priority'(el, b) {
    b.rounds[roundIndex(b)].priority = el.value === '' ? null : +el.value;
    commit();
  },
  'set-objective'(el, b) {
    const r = b.rounds[roundIndex(b)];
    r.objectives[el.dataset.obj] = el.value === '' ? null : +el.value;
    delete r.holders[el.dataset.obj];
    delete r.mentors[el.dataset.obj];
    commit();
  },
  'set-holder'(el, b) {
    const r = b.rounds[roundIndex(b)];
    if (el.value) r.holders[el.dataset.obj] = el.value;
    else delete r.holders[el.dataset.obj];
    delete r.mentors[el.dataset.obj];
    commit();
  },
  'set-mentor'(el, b) {
    const r = b.rounds[roundIndex(b)];
    if (el.value) r.mentors[el.dataset.obj] = el.value;
    else delete r.mentors[el.dataset.obj];
    commit();
  },
  'set-winner'(el, b) {
    b.result.winner = el.value === '' ? null : el.value === 'draw' ? 'draw' : +el.value;
    commit();
  },
  async 'import-file'(el) {
    const file = el.files[0];
    if (!file) return;
    try {
      const b = validateImport(await file.text());
      const existing = battles.findIndex((x) => x.id === b.id);
      if (existing >= 0) {
        if (!confirm(`"${battleTitle(b)}" already exists here. Replace it?`)) return;
        battles[existing] = b;
      } else battles.push(b);
      save();
      location.hash = `#/b/${b.id}/setup`;
    } catch (e) {
      alert(`Could not import: ${e.message}`);
    }
  },
};

const submitActions = {
  'add-fighter'(form, b, fd) {
    const g = b.gangs[+form.dataset.gang];
    g.fighters.push({
      id: uid(), name: fd.get('name').trim(), type: fd.get('type').trim(), subtypes: [],
      isVehicle: fd.get('vehicle') === 'on', unavailable: [],
    });
    commit();
    document.querySelector(`form[data-gang="${form.dataset.gang}"] input[name="name"]`)?.focus();
  },
  'add-event'(form, b, fd, e) {
    const f = ui.form;
    const ev = { id: uid(), type: f.type, gang: f.gang, fighterId: f.fighterId };
    if (fd.get('by')) ev.byFighterId = fd.get('by');
    if (fd.get('cause')) ev.cause = fd.get('cause');
    if (fd.get('lasting')) ev.lasting = fd.get('lasting');
    if (fd.get('note')) ev.note = fd.get('note').trim();
    if (f.type === 'out_of_action' && fd.get('sameActivation') === 'on') ev.sameActivation = true;
    if (fd.get('mentorBy')) ev.mentorBy = fd.get('mentorBy');
    if (f.type === 'recovery') {
      ev.result = e.submitter?.value || 'stays';
      ev.assistedBy = fd.get('assistedBy') || null;
      ev.assisted = Boolean(ev.assistedBy);
      ev.treatAlly = fd.get('treatAlly') === 'on';
      if (ev.result !== 'out_of_action' && ev.result !== 'enemy_adjacent') delete ev.lasting;
    }
    b.rounds[f.round].events.push(ev);
    ui.form = null;
    commit();
  },
  'add-note'(form, b, fd) {
    b.rounds[roundIndex(b)].events.push({ id: uid(), type: 'note', gang: 0, note: fd.get('note').trim() });
    commit();
  },
  'mm-load-campaign'(form, b, fd) {
    loadCampaign(ui.dlg, fd.get('campaign'));
  },
  'mm-import'(form, b, fd) {
    ui.dlg.picks = b.gangs.map((g, gi) => fd.get(`gang${gi}`) ?? '');
    startImport(ui.dlg);
  },
  'mm-paste'(form, b, fd) {
    const d = ui.dlg;
    let data;
    try {
      const json = JSON.parse(fd.get('json'));
      data = d.pending.kind === 'campaign' ? normaliseCampaign(json) : normaliseGang(json);
    } catch (e) {
      alert(e instanceof SyntaxError ? 'That is not valid JSON. Copy the whole page shown by the link.' : e.message);
      return;
    }
    if (d.pending.kind === 'campaign') {
      data.id ||= d.campaignId;
      setCampaign(d, saveCampaign(data));
      d.error = null;
      d.pending = null;
      render();
    } else {
      applyGang(d, d.queue[0].gi, data);
      runImport(d);
    }
  },
  'mm-base'(form, b, fd) {
    setBaseUrl(fd.get('base').trim());
    toast('Saved.');
    render();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = clickActions[el.dataset.action];
  if (!fn) return;
  if (el.tagName === 'BUTTON' && el.type === 'submit' && !el.form) e.preventDefault();
  fn(el, battle(), e);
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.change) changeActions[el.dataset.change]?.(el, battle(), e);
  else if (el.hasAttribute('data-rerender')) render();
});

document.addEventListener('input', (e) => {
  const el = e.target;
  const b = battle();
  if (!el.dataset.bind || !b) return;
  setPath(b, el.dataset.bind, el.value);
  save();
});

document.addEventListener('submit', (e) => {
  const form = e.target;
  const fn = submitActions[form.dataset.submit];
  if (!fn) return;
  e.preventDefault();
  fn(form, battle(), new FormData(form), e);
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (ui.dlg) ui.dlg = null;
  else if (ui.form) ui.form = null;
  else return;
  render();
});

// ---- routing ----------------------------------------------------------------

function route() {
  const m = location.hash.match(/^#\/b\/([^/]+)\/(\w+)/);
  const id = m && battles.some((b) => b.id === m[1]) ? m[1] : null;
  if (id !== ui.battleId) {
    ui.round = null;
    ui.dlg = null;
  }
  ui.battleId = id;
  ui.tab = ['setup', 'rounds', 'after', 'report'].includes(m?.[2]) ? m[2] : 'setup';
  ui.copied = new Set(); // the report may have changed
  ui.form = null;
  render();
  window.scrollTo(0, 0);
}

// Keep several open tabs in sync.
window.addEventListener('storage', (e) => {
  if (e.key !== 'nbr.battles') return;
  battles = loadAll();
  route();
});
window.addEventListener('hashchange', route);
route();
