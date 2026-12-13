// Battle model. A battle is stored as setup data plus an ordered event log
// per round; every status, VP total and hint is derived by replaying it
// (see replay()), so editing or deleting an event never leaves stale state.
//
// A battle has two sides (0 and 1), each with one or more gangs (gang.side).
// Scenario matters (attacker, deployment zones, objectives, VP, the winner)
// are per side; crews, Side Jobs, Bottle checks, XP and rewards per gang.
// Fighter ids are unique across all gangs.

import {
  SCENARIOS, SIDE_JOBS, CREW_TABLE, MELEE_OOA_CAUSES, OOA_CAUSES, OOA_RULES, SI_CAUSES, SI_RULES,
  isPriorityTarget, isPet, isSpyrer, territoryOf,
} from './rules.js';

// Lasting Injury/Damage results that matter after the battle (the event
// stores e.g. "Memorable Death (66)").
const LASTING_KILL = /^(Memorable Death|Catastrophic Explosion!?) \(/;
const LESSON_LEARNT = /^Lesson Learnt \(/;
export const CAPTURED = /^Captured \(/;

export const uid = () => Math.random().toString(36).slice(2, 10);

// REMOVED: taken off the battlefield without going Out of Action (Pets of
// an owner who went Out of Action). FLED: left after a failed Bottle check or
// when the gang fled voluntarily (not Out of Action).
export const STATUS = {
  RESERVE: 'reserve', ACTIVE: 'active', SI: 'seriously_injured', OOA: 'out_of_action', REMOVED: 'removed', FLED: 'fled',
};
export const onBattlefield = (st) => st === STATUS.ACTIVE || st === STATUS.SI;

// crew: starting crew (no Pets), randomCrew: the part of it dealt at random,
// extraCrew: the part added by other rules (not counted against the limit),
// reinforcements: the Reinforcements deck, rolls: dice results for the Crew
// table ('D3') or numbers set by hand ('?'), keyed like the CREW_TABLE spec.
// agitator: the gang declared it uses its Agitator for this battle.
export function emptyGang(label, side) {
  return {
    name: label, type: '', player: '', side, source: null, fighters: [],
    crew: [], randomCrew: [], extraCrew: [], reinforcements: [], rolls: {}, sideJobs: [], agitator: false,
  };
}

export const GANG_LETTERS = 'ABCDEFGH';
export const gangLabel = (gi) => `Gang ${GANG_LETTERS[gi] ?? gi + 1}`;

// campaign: phase decides the rewards ('none' for a one-off battle);
// territory: the Territory Staked on the battle ({ name, id } from the
// campaign, or typed in).
export function newBattle() {
  return {
    version: 1,
    id: uid(),
    title: '',
    date: new Date().toISOString().slice(0, 10),
    scenario: scenarioSetup('king_of_the_hive'),
    deployment: '',
    crewTable: 'free',
    attacker: null,
    sides: 2,
    campaign: { phase: 'none', cycle: null, territory: null, challengeId: null },
    gangs: [emptyGang(gangLabel(0), 0), emptyGang(gangLabel(1), 1)],
    rounds: [],
    result: { winner: null, notes: '' },
    aftermath: emptyAftermath(),
  };
}

// After the battle: Wrap-up (succumbing, Escape table), territory and rewards.
//   succumb[fighterId]  = { result: 'survived' | 'succumbed', lasting }
//   captured[fighterId] = { by: gang index, result: 'executed' | 'ransomed' | 'escaped' | '', ransom }
//   rolls[gang][key]    = dice result entered for a reward
//   other[gang]         = [{ label, credits, reputation }]
//   territoryTo         = gang index that takes the staked Territory
export function emptyAftermath() {
  return { succumb: {}, captured: {}, rolls: {}, other: {}, territoryTo: null };
}

// Objectives of a scenario; per-side zone objectives (Burn Them Out) for
// every side, labelled by side letter.
export function scenarioSetup(key, sides = 2) {
  const s = SCENARIOS[key];
  const objectives = s.objectives.map((o) =>
    typeof o === 'string' ? { id: uid(), label: o, zone: null } : { id: uid(), label: o.label, zone: o.zone });
  for (let side = 0; s.perSideZone && side < sides; side++) {
    for (let k = 1; k <= s.perSideZone; k++) objectives.push({ id: uid(), label: `${GANG_LETTERS[side]} zone #${k}`, zone: side });
  }
  return { key, objectives };
}

// objectives: per objective, the side controlling it; holders: the Fighter
// considered to control it (for XP); mentors: the Fighter whose Mentor check
// gave the holder +1 XP; bottles: per gang, 'passed' / 'failed' / 'failed12'
// (natural 12: two models flee); fledGangs: gangs that fled voluntarily.
export function newRound(battle) {
  return {
    n: battle.rounds.length + 1, priority: null, events: [], objectives: {}, holders: {}, mentors: {},
    bottles: {}, fledGangs: [], notes: '',
  };
}

// Fills in fields added after a battle was saved or exported.
export function upgrade(b) {
  b.deployment ??= '';
  b.crewTable ??= 'free';
  b.attacker ??= null;
  b.campaign ??= { phase: 'none', cycle: null, territory: null, challengeId: null };
  b.aftermath ??= emptyAftermath();
  b.gangs.forEach((g, gi) => {
    g.side ??= gi === 0 ? 0 : 1;
  });
  b.sides = Math.max(b.sides ?? 2, 2, ...b.gangs.map((g) => g.side + 1));
  b.gangs.forEach((g) => {
    g.randomCrew ??= [];
    g.extraCrew ??= [];
    g.reinforcements ??= [];
    g.rolls ??= {};
    g.agitator ??= false;
  });
  for (const r of b.rounds) {
    r.holders ??= {};
    r.mentors ??= {};
    r.bottles ??= {};
    r.fledGangs ??= [];
  }
  return b;
}

// ---- sides ------------------------------------------------------------------

// A battle has battle.sides sides (2 or more), each with one or more gangs.
export const sidesOf = (battle) => [...Array(battle.sides ?? 2).keys()];
export const gangsOfSide = (battle, side) => battle.gangs.map((g, gi) => gi).filter((gi) => battle.gangs[gi].side === side);
// Gangs on the same side as gang gi (itself included): their models are friendly.
export const alliedGangs = (battle, gi) => gangsOfSide(battle, battle.gangs[gi].side);
export const enemyGangs = (battle, gi) => battle.gangs.map((g, i) => i).filter((i) => battle.gangs[i].side !== battle.gangs[gi].side);
export const sideName = (battle, side) => gangsOfSide(battle, side).map((gi) => battle.gangs[gi].name).join(' & ') || `Side ${side + 1}`;
export const battleTitle = (b) => b.title || sidesOf(b).map((s) => sideName(b, s)).join(' vs ');

// Crew selection numbers for one gang: { chosen, random, reinforcements,
// perRound }, each a number, null (not used) or the dice/'?' still to set.
export function crewSpec(battle, gi) {
  const row = CREW_TABLE[battle.crewTable] ?? CREW_TABLE.free;
  const isDefender = battle.attacker !== null && battle.gangs[gi].side !== battle.attacker;
  const spec = (isDefender && row.defender) || row.gang;
  const rolls = battle.gangs[gi].rolls;
  const out = { needsAttacker: Boolean(row.defender) && battle.attacker === null };
  for (const k of ['chosen', 'random', 'reinforcements', 'perRound']) {
    const v = spec[k] ?? null;
    out[k] = typeof v === 'string' ? (Number.isInteger(rolls[k]) ? rolls[k] : v) : v;
    if (typeof v === 'string') out[`${k}Dice`] = v; // shown as "D3" / editable
  }
  return out;
}

export const petsOf = (g, ownerId) => g.fighters.filter((f) => isPet(f) && f.owner === ownerId);
export const inStartingCrew = (g, f) => g.crew.includes(isPet(f) && f.owner ? f.owner : f.id);

// Burn Them Out: an objective in a side's own deployment zone (zone = that
// side) can only be controlled by the other side; the owner can only keep
// them from controlling it.
export const canHold = (objective, side) => objective.zone === null || objective.zone === undefined || objective.zone !== side;

// The gang a fighter belongs to (fighter ids are unique across gangs).
export const gangOf = (battle, id) => battle.gangs.findIndex((g) => g.fighters.some((f) => f.id === id));
export const fighter = (battle, gang, id) =>
  battle.gangs[gang]?.fighters.find((f) => f.id === id) ?? battle.gangs[gangOf(battle, id)]?.fighters.find((f) => f.id === id);
export const fighterName = (battle, gang, id) => fighter(battle, gang, id)?.name ?? '(unknown fighter)';
export const sideJobDef = (key) => SIDE_JOBS.find((j) => j.key === key);
export const hasSubtype = (f, subtype) => (f.subtypes || []).some((s) => s.toLowerCase() === subtype.toLowerCase());

// Status of a fighter in a snapshot, whatever their gang.
export const statusIn = (battle, snap, id) => snap.status[gangOf(battle, id)]?.[id];

// ---- replay ---------------------------------------------------------------

// Returns one snapshot per round, describing the state at the end of that
// round, plus `initial` (state before round 1), `xp` and `income` (credits
// owed by special rules).
export function replay(battle) {
  const n = battle.gangs.length;
  const perGang = (make) => Array.from({ length: n }, make);
  const status = perGang(() => ({}));
  battle.gangs.forEach((g, gi) => {
    for (const f of g.fighters) status[gi][f.id] = inStartingCrew(g, f) ? STATUS.ACTIVE : STATUS.RESERVE;
  });
  const SIDES = sidesOf(battle);
  const vp = SIDES.map(() => 0); // per side
  const ooaTotal = perGang(() => 0);
  const crewLost = perGang(() => 0); // Out of Action or fled, without Pets: the "a third of the crew" hint
  const ooaLog = perGang(() => []); // { fighterId, cause, by, byGang, round }
  const fledSI = []; // { gang, fighterId }: fled while Seriously Injured (Wrap-up)
  const lasting = perGang(() => []); // { fighterId, lasting, round, by, byGang }
  const sideJobsDone = new Map(); // sideJob id -> round number
  const removedObjectives = new Map(); // objective id -> { round, side } that scored it
  const snapshots = [];
  const scenario = battle.scenario.key;
  const territory = territoryOf(battle.campaign?.territory?.name);
  const initial = { status: structuredClone(status) };

  // XP per gang: { fighterId, xp, reason, round }, plus D3 rolls owed (Lesson
  // Learnt) and Spyrer Kill Count. income: per gang, special-rule credits.
  const xp = { log: perGang(() => []), dice: perGang(() => []), kills: perGang(() => ({})) };
  const income = { cadaver: perGang(() => 0), corpseFarm: perGang(() => 0), chemArena: perGang(() => 0) };
  const tookPart = perGang(() => new Set());
  const objectiveXp = perGang(() => new Set());
  battle.gangs.forEach((g, gi) => {
    for (const f of g.fighters) if (status[gi][f.id] === STATUS.ACTIVE) tookPart[gi].add(f.id);
  });
  const award = (gi, fighterId, points, reason, round, eventId) =>
    xp.log[gi].push({ fighterId, xp: points, reason, round, eventId });
  // Mentor: +1 XP to the model that just gained XP, from a friendly Fighter
  // (same gang or an allied gang on the same side) who passed their
  // Leadership check.
  const mentor = (gi, fighterId, mentorId, round, eventId, warnings) => {
    if (!mentorId || mentorId === fighterId) return;
    const mg = gangOf(battle, mentorId);
    if (mg < 0 || battle.gangs[mg].side !== battle.gangs[gi].side) {
      warnings.push(`${fighterName(battle, mg, mentorId)} is not friendly to ${fighterName(battle, gi, fighterId)} (no Mentor XP).`);
      return;
    }
    award(gi, fighterId, 1, `Mentor (${fighterName(battle, gi, mentorId)})`, round, eventId);
  };
  // Pets are removed along with their owner.
  const removePets = (gi, ownerId, to = STATUS.REMOVED) => {
    for (const p of petsOf(battle.gangs[gi], ownerId)) if (onBattlefield(status[gi][p.id])) status[gi][p.id] = to;
  };

  for (const round of battle.rounds) {
    const ooaThisRound = perGang(() => []);
    const bottleThisRound = perGang(() => false);
    const siThisRound = perGang(() => new Set());
    const warnings = [];
    const vpGained = SIDES.map(() => 0);
    const deferred = []; // flee and arrival events, resolved in the End phase

    for (const ev of round.events) {
      if (ev.type === 'arrival' || ev.type === 'flee') {
        deferred.push(ev);
        continue;
      }
      const g = ev.gang;
      if (!status[g]) continue;
      const cur = ev.fighterId ? status[g][ev.fighterId] : null;
      const name = ev.fighterId ? fighterName(battle, g, ev.fighterId) : '';
      const f = ev.fighterId ? fighter(battle, g, ev.fighterId) : null;
      // Checks a Serious Injury / Out of Action cause against the rules and
      // returns the enemy model that gains XP for it ({ gi, id } or null).
      const attackerFor = (rules, labels, cause) => {
        const rule = rules[cause] ?? { from: ['active', 'si'], by: 'optional' }; // events from before causes were checked
        const label = labels[cause] ?? 'This';
        const st = cur === STATUS.ACTIVE ? 'active' : cur === STATUS.SI ? 'si' : null;
        if (st && !rule.from.includes(st))
          warnings.push(`${name}: ${label} needs a ${rule.from.includes('si') ? 'Seriously Injured' : 'non-Seriously Injured'} model.`);
        if (rule.target === 'fighter' && f?.isVehicle) warnings.push(`${name}: ${label} cannot be used against a Vehicle.`);
        if (rule.target === 'vehicle' && f && !f.isVehicle) warnings.push(`${name}: ${label} can only be used against a Vehicle.`);
        if (rule.by === 'none') return null;
        const by = ev.byFighterId ?? null;
        if (!by) {
          if (rule.by === 'required') warnings.push(`${name}: no attacker recorded for ${label}, so nobody gains XP.`);
          return null;
        }
        const ag = gangOf(battle, by);
        if (ag < 0 || battle.gangs[ag].side === battle.gangs[g].side) {
          warnings.push(`${fighterName(battle, ag, by)} is not an enemy of ${name} (no XP).`);
          return null;
        }
        const attacker = fighter(battle, ag, by);
        if (rule.byFighter && attacker?.isVehicle) warnings.push(`${label} can only be performed by a Fighter, not ${attacker.name}.`);
        // Simultaneous attacks can leave the attacker Seriously Injured or
        // Out of Action already, so only a model that never arrived is wrong.
        if (status[ag][by] === STATUS.RESERVE) {
          warnings.push(`${attacker?.name} is not on the battlefield, so cannot have caused this (no XP).`);
          return null;
        }
        return { gi: ag, id: by };
      };
      // Fighting Pit: +1 XP for injuries caused in close combat.
      const pitBonus = (atk, what) => {
        if (territory?.key === 'fighting_pit' && ev.cause === 'fight')
          award(atk.gi, atk.id, 1, `${what} in close combat (Fighting Pit)`, round.n, ev.id);
      };
      const takeOutOfAction = (cause) => {
        status[g][ev.fighterId] = STATUS.OOA;
        ooaTotal[g]++;
        if (!f || !isPet(f)) crewLost[g]++;
        removePets(g, ev.fighterId);
        const atk = attackerFor(OOA_RULES, OOA_CAUSES, cause);
        ooaLog[g].push({ fighterId: ev.fighterId, cause, by: atk?.id ?? null, byGang: atk?.gi ?? null, round: round.n });
        if (ev.lasting) lasting[g].push({ fighterId: ev.fighterId, lasting: ev.lasting, round: round.n, by: atk?.id ?? null, byGang: atk?.gi ?? null });
        if (ev.lasting && LESSON_LEARNT.test(ev.lasting)) xp.dice[g].push({ fighterId: ev.fighterId, dice: 'D3', reason: 'Lesson Learnt' });
        if (atk) {
          // Seriously Injured and taken Out of Action by the same model in
          // one activation: only the Out of Action XP counts; its Mentor
          // bonus (same event) goes too.
          if (ev.sameActivation) {
            const si = xp.log[atk.gi].findLast((x) => x.fighterId === atk.id && x.round === round.n
              && x.reason === `Seriously Injured ${name}`);
            if (si) xp.log[atk.gi] = xp.log[atk.gi].filter((x) => x.eventId !== si.eventId);
          }
          const bonus = f && (isPriorityTarget(f) || f.isVehicle) ? 1 : 0;
          award(atk.gi, atk.id, 2 + bonus, `took ${name} Out of Action${bonus ? ' (Leader/Champion/Brute/Vehicle)' : ''}`, round.n, ev.id);
          mentor(atk.gi, atk.id, ev.mentorBy, round.n, ev.id, warnings);
          pitBonus(atk, 'Out of Action');
          if (ev.lasting && LASTING_KILL.test(ev.lasting)) award(atk.gi, atk.id, 1, `${ev.lasting.replace(/ \(.*/, '')} of ${name}`, round.n, ev.id);
          const killer = fighter(battle, atk.gi, atk.id);
          if (killer && isSpyrer(killer) && !f?.isVehicle) xp.kills[atk.gi][atk.id] = (xp.kills[atk.gi][atk.id] ?? 0) + 1;
          if (territory?.key === 'corpse_farm') income.corpseFarm[atk.gi]++;
        }
        // Cadaver Merchant: an enemy Fighter going Out of Action while a
        // friendly Cadaver Merchant is on the battlefield (not Seriously
        // Injured) earns D3x5 credits.
        if (f && !f.isVehicle) {
          for (const eg of enemyGangs(battle, g)) {
            if (battle.gangs[eg].fighters.some((m) => /cadaver merchant/i.test(m.type) && status[eg][m.id] === STATUS.ACTIVE))
              income.cadaver[eg]++;
          }
        }
        // Fleeing (recorded before the Bottle check rework) is not going Out
        // of Action: no new Bottle check, no Object Lesson VP.
        if (cause === 'bottle') return;
        // Chem Arena: each model taken Out of Action earns the opposing gang
        // 5 credits (the attacker's gang, or the only enemy gang).
        if (territory?.key === 'chem_arena') {
          const enemies = enemyGangs(battle, g);
          const to = atk?.gi ?? (enemies.length === 1 ? enemies[0] : null);
          if (to !== null) income.chemArena[to]++;
        }
        ooaThisRound[g].push(ev.fighterId);
        if (!f || !isPet(f)) bottleThisRound[g] = true; // a Pet going Out of Action does not
        // Object Lesson VP go to the attacker's side (with two sides, the
        // other side also when nobody is recorded).
        if (scenario === 'object_lesson') {
          let points = 1;
          if (f && isPriorityTarget(f)) points++;
          if (MELEE_OOA_CAUSES.has(cause)) points++;
          const side = atk ? battle.gangs[atk.gi].side : SIDES.length === 2 ? 1 - battle.gangs[g].side : null;
          if (side === null) warnings.push(`${name}: no attacker recorded, so no side scores the Object Lesson VP.`);
          else vpGained[side] += points;
        }
      };

      switch (ev.type) {
        case 'serious_injury':
          if (cur === STATUS.OOA) warnings.push(`${name} is already Out of Action.`);
          else if (cur === STATUS.SI) warnings.push(`${name} is already Seriously Injured (no effect).`);
          else if (!onBattlefield(cur)) warnings.push(`${name} is not on the battlefield.`);
          else {
            const atk = attackerFor(SI_RULES, SI_CAUSES, ev.cause);
            status[g][ev.fighterId] = STATUS.SI;
            siThisRound[g].add(ev.fighterId);
            if (atk) {
              award(atk.gi, atk.id, 1, `Seriously Injured ${name}`, round.n, ev.id);
              mentor(atk.gi, atk.id, ev.mentorBy, round.n, ev.id, warnings);
              pitBonus(atk, 'Seriously Injured');
            }
          }
          break;
        case 'out_of_action':
          if (cur === STATUS.OOA) warnings.push(`${name} is already Out of Action.`);
          else if (!onBattlefield(cur)) warnings.push(`${name} is not on the battlefield.`);
          else takeOutOfAction(ev.cause);
          break;
        case 'recovery':
          if (cur !== STATUS.SI) warnings.push(`${name} made a Recovery test but is not Seriously Injured.`);
          if (cur === STATUS.SI) {
            // Assistance: a friendly Fighter (own gang or an allied gang on
            // the same side) within 1", neither Engaged nor Seriously
            // Injured; Vehicles can neither assist nor be assisted. The XP
            // goes to the helper's own gang.
            let helper = ev.assistedBy ?? null;
            const hg = helper ? gangOf(battle, helper) : -1;
            if (helper && f?.isVehicle) {
              warnings.push(`${name} is a Vehicle and cannot be assisted (no XP).`);
              helper = null;
            } else if (helper && (hg < 0 || battle.gangs[hg].side !== battle.gangs[g].side
              || status[hg][helper] !== STATUS.ACTIVE || fighter(battle, hg, helper)?.isVehicle)) {
              warnings.push(`${fighterName(battle, hg, helper)} cannot assist: they must be a friendly Active Fighter (no XP).`);
              helper = null;
            }
            if (ev.result === 'recovered' && helper) {
              award(hg, helper, 1, `assisted ${name}'s Recovery`, round.n, ev.id);
              mentor(hg, helper, ev.mentorBy, round.n, ev.id, warnings);
            }
            if (ev.result === 'recovered') status[g][ev.fighterId] = STATUS.ACTIVE;
            else if (ev.result === 'out_of_action') takeOutOfAction('recovery');
            else if (ev.result === 'enemy_adjacent') takeOutOfAction('recovery_enemy');
          }
          break;
        case 'side_job':
          if (sideJobsDone.has(ev.sideJobId)) warnings.push('This Side Job was already completed.');
          else sideJobsDone.set(ev.sideJobId, round.n);
          break;
      }
    }

    // State at the end of the action phases, before the End phase.
    const live = structuredClone(status);

    // End phase 1: Bottle checks. A failed check makes one model flee (two on
    // a natural 12); fleeing is not going Out of Action. A gang can also flee
    // voluntarily once a third of its starting crew is lost.
    const fledNow = perGang(() => []);
    const flee = (gi, id) => {
      if (!onBattlefield(status[gi][id])) {
        warnings.push(`${fighterName(battle, gi, id)} is not on the battlefield and cannot flee.`);
        return;
      }
      if (status[gi][id] === STATUS.SI) fledSI.push({ gang: gi, fighterId: id });
      status[gi][id] = STATUS.FLED;
      fledNow[gi].push(id);
      const f = fighter(battle, gi, id);
      if (!f || !isPet(f)) crewLost[gi]++;
      removePets(gi, id, STATUS.FLED);
    };
    const bottle = battle.gangs.map((g, gi) => {
      const result = round.bottles?.[gi] ?? null;
      const needed = result === 'failed12' ? 2 : result === 'failed' ? 1 : 0;
      if (result && !bottleThisRound[gi]) warnings.push(`${g.name} recorded a Bottle check without losing a model this round.`);
      return { required: bottleThisRound[gi], result, needed, fled: [] };
    });
    for (const ev of deferred.filter((e) => e.type === 'flee')) {
      const gi = ev.gang;
      if (!bottle[gi] || (!bottle[gi].needed && !round.fledGangs?.includes(gi))) {
        warnings.push(`${fighterName(battle, gi, ev.fighterId)} fled, but ${battle.gangs[gi]?.name} did not fail a Bottle check.`);
      }
      flee(gi, ev.fighterId);
      bottle[gi]?.fled.push(ev.fighterId);
    }
    for (const gi of round.fledGangs ?? []) {
      for (const f of battle.gangs[gi]?.fighters ?? []) if (onBattlefield(status[gi][f.id])) flee(gi, f.id);
    }

    // End phase 2: Check for Victory (objectives controlled by a side).
    const control = battle.scenario.objectives
      .filter((o) => !removedObjectives.has(o.id))
      .map((o) => {
        let side = round.objectives[o.id] ?? null;
        if (side !== null && !canHold(o, side)) {
          warnings.push(`${sideName(battle, side)} cannot control ${o.label}, it is in their own deployment zone (ignored).`);
          side = null;
        }
        return { objective: o, side };
      });
    const removedBefore = battle.scenario.objectives
      .filter((o) => removedObjectives.has(o.id))
      .map((o) => ({ objective: o, ...removedObjectives.get(o.id) }));
    // One Fighter per held objective gains 1 XP, once per battle.
    for (const c of control) {
      const id = c.side === null ? null : round.holders?.[c.objective.id];
      if (!id) continue;
      const hg = gangOf(battle, id);
      if (hg < 0 || battle.gangs[hg].side !== c.side) continue;
      c.holder = id;
      if (objectiveXp[hg].has(id)) continue;
      objectiveXp[hg].add(id);
      c.holderXp = true;
      award(hg, id, 1, `controlled ${c.objective.label}`, round.n);
      mentor(hg, id, round.mentors?.[c.objective.id], round.n, undefined, warnings);
    }
    const scoring = control.filter((c) => !c.objective.xpOnly);
    const held = SIDES.map((s) => scoring.filter((c) => c.side === s).length);
    const removedNow = [];
    if (scenario === 'king_of_the_hive') {
      for (const c of scoring) if (c.side !== null) vpGained[c.side]++;
    } else if (scenario === 'tunnel_clash') {
      SIDES.forEach((s) => { if (held[s] >= 2) vpGained[s]++; });
    } else if (scenario === 'flank_em') {
      SIDES.forEach((s) => { if (scoring.length && held[s] === scoring.length) vpGained[s]++; });
    } else if (scenario === 'burn_them_out') {
      for (const c of scoring) {
        if (c.side !== null && c.objective.zone !== null && c.objective.zone !== undefined && c.objective.zone !== c.side) {
          vpGained[c.side]++;
          removedObjectives.set(c.objective.id, { round: round.n, side: c.side });
          removedNow.push(c.objective.id);
        }
      }
    }
    SIDES.forEach((s) => { vp[s] += vpGained[s]; });

    // End phase 3: Reinforcements arrive (with their Pets) and are on the
    // battlefield from the next round.
    const arrivedNow = perGang(() => []);
    for (const ev of deferred.filter((e) => e.type === 'arrival')) {
      const gi = ev.gang;
      if (status[gi]?.[ev.fighterId] !== STATUS.RESERVE) {
        warnings.push(`${fighterName(battle, gi, ev.fighterId)} is already on the battlefield or was removed.`);
        continue;
      }
      status[gi][ev.fighterId] = STATUS.ACTIVE;
      arrivedNow[gi].push(ev.fighterId);
      tookPart[gi].add(ev.fighterId);
      for (const p of petsOf(battle.gangs[gi], ev.fighterId)) {
        if (status[gi][p.id] === STATUS.RESERVE) status[gi][p.id] = STATUS.ACTIVE;
        arrivedNow[gi].push(p.id);
        tookPart[gi].add(p.id);
      }
    }

    const onTable = battle.gangs.map((g, gi) => Object.values(status[gi]).filter(onBattlefield).length);
    const snap = {
      round: round.n,
      live,
      status: structuredClone(status),
      ooaThisRound,
      bottleThisRound,
      bottle,
      fledNow,
      arrivedNow,
      siThisRound: siThisRound.map((s) => [...s]),
      ooaTotal: [...ooaTotal],
      crewLost: [...crewLost],
      ooaLog: ooaLog.map((l) => [...l]),
      vp: [...vp],
      vpGained,
      control,
      removedNow,
      removedBefore,
      sideJobsDone: new Map(sideJobsDone),
      onTable,
      warnings,
    };
    snap.hints = hints(battle, snap, round);
    snapshots.push(snap);
  }
  battle.gangs.forEach((g, gi) => {
    for (const id of tookPart[gi]) xp.log[gi].unshift({ fighterId: id, xp: 1, reason: 'took part in the battle', round: null });
  });
  const final = snapshots.at(-1)?.status ?? initial.status;
  return { initial, rounds: snapshots, xp, income, lasting, fledSI, final, ooaLog };
}

// Rule reminders for the End phase. These are suggestions only: the players
// decide, and the tool never records anything on its own.
function hints(battle, snap, round) {
  const out = [];
  const gName = (gi) => battle.gangs[gi].name;
  const sc = SCENARIOS[battle.scenario.key];
  const SIDES = sidesOf(battle);

  battle.gangs.forEach((g, gi) => {
    const b = snap.bottle[gi];
    if (b.required && !b.result) out.push(`${gName(gi)} must take a Bottle check (record it below).`);
    if (b.needed > b.fled.length) out.push(`${gName(gi)} failed their Bottle check: pick ${b.needed - b.fled.length} more model${b.needed - b.fled.length === 1 ? '' : 's'} to flee (Engaged models only if every model is Engaged).`);
    const crew = g.crew.length;
    const third = Math.ceil(crew / 3);
    if (crew && snap.crewLost[gi] >= third && !round.fledGangs?.includes(gi))
      out.push(`${gName(gi)} has lost at least a third of their starting crew and may voluntarily flee at the start of the Check for Victory step.`);
  });

  if (sc.vpToWin) {
    const reached = SIDES.filter((s) => snap.vp[s] >= sc.vpToWin);
    if (reached.length > 1) out.push(`${reached.length} sides have reached ${sc.vpToWin} VP: the battle may be a draw.`);
    else if (reached.length === 1) out.push(`${sideName(battle, reached[0])} reached ${sc.vpToWin} VP and win${gangsOfSide(battle, reached[0]).length > 1 ? '' : 's'}.`);
  }
  if (battle.scenario.key === 'turf_wars' && snap.round >= 3) {
    const c = snap.control[0];
    if (c && c.side !== null) out.push(`${sideName(battle, c.side)} alone hold the centre and win (Turf Wars).`);
  }
  const sideOnTable = (s) => gangsOfSide(battle, s).reduce((n, gi) => n + snap.onTable[gi], 0);
  const sideHadCrew = (s) => gangsOfSide(battle, s).some((gi) => battle.gangs[gi].crew.length);
  // Only one side with models left wins; none left is a draw.
  const fielded = SIDES.filter(sideHadCrew);
  const left = fielded.filter((s) => sideOnTable(s) > 0);
  if (fielded.length > 1 && left.length === 0) out.push('No side has models left on the battlefield: the battle is a draw.');
  else if (fielded.length > 1 && left.length === 1) out.push(`${sideName(battle, left[0])} are the only ones left on the battlefield and win.`);

  // Side Jobs that can be checked from the tracked events.
  battle.gangs.forEach((g, gi) => {
    const enemies = enemyGangs(battle, gi);
    const enemyOoa = enemies.flatMap((eg) => snap.ooaLog[eg]);
    for (const job of g.sideJobs) {
      if (snap.sideJobsDone.has(job.id)) continue;
      const def = sideJobDef(job.key);
      const label = `${g.name}: ${def?.name}`;
      switch (job.key) {
        case 'settle_a_score': {
          const st = job.enemyTarget && statusIn(battle, snap, job.enemyTarget);
          if (st && st !== STATUS.ACTIVE && st !== STATUS.SI && st !== STATUS.RESERVE)
            out.push(`${label} target was taken Out of Action or left the battlefield, so the Side Job is complete.`);
          break;
        }
        case 'murder_run': {
          const hit = new Set(enemies.flatMap((eg) => [...snap.ooaThisRound[eg], ...snap.siThisRound[eg]]));
          if (hit.size >= 3) out.push(`${label}: ${hit.size} enemy fighters were Seriously Injured or taken Out of Action this round.`);
          break;
        }
        case 'cut_off_the_head': {
          const bosses = enemies.flatMap((eg) => battle.gangs[eg].fighters
            .filter((f) => hasSubtype(f, 'Leader') || hasSubtype(f, 'Champion')).map((f) => snap.status[eg][f.id]));
          if (bosses.every((st) => st !== STATUS.ACTIVE))
            out.push(`${label}: no enemy Leader or Champion is Active on the battlefield.`);
          break;
        }
        case 'personal_vendetta':
          if (job.ownTarget && job.enemyTarget && enemyOoa.some((o) => o.fighterId === job.enemyTarget && o.by === job.ownTarget))
            out.push(`${label}: the chosen fighter took their rival Out of Action.`);
          break;
        case 'maximum_force': {
          const n = enemyOoa.filter((o) => o.cause === 'fight' && o.byGang === gi).length;
          if (n >= 3) out.push(`${label}: ${n} enemy fighters taken Out of Action by Fight actions.`);
          break;
        }
        case 'protect_the_future':
          if (job.ownTarget && ![STATUS.ACTIVE, STATUS.SI].includes(snap.status[gi][job.ownTarget]))
            out.push(`${label} is failed because the protected fighter is no longer on the battlefield.`);
          break;
      }
    }
  });
  // Reinforcements step.
  battle.gangs.forEach((g, gi) => {
    const spec = crewSpec(battle, gi);
    if (!g.reinforcements.length) return;
    const left = g.reinforcements.filter((id) => snap.status[gi][id] === STATUS.RESERVE).length;
    if (!left) return;
    const n = spec.perRoundDice ?? spec.perRound ?? '?';
    const spyrers = g.fighters.some(isSpyrer) ? ' Threat Assessment: at most half of them (rounded up) may be Spyrers.' : '';
    out.push(`Reinforcements: ${gName(gi)} draws ${n} at random from their Reinforcements deck (${left} left), `
      + `starting with the gang that has Priority. D6 3+: deploy on any edge 9" from enemies, 1-2: 12".${spyrers}`);
  });
  if (round.priority === null) out.unshift('Priority not recorded for this round.');
  return out;
}

// ---- persistence ----------------------------------------------------------

const KEY = 'nbr.battles';

export function loadAll() {
  try {
    return (JSON.parse(localStorage.getItem(KEY)) || []).map(upgrade);
  } catch {
    return [];
  }
}

export function saveAll(battles) {
  localStorage.setItem(KEY, JSON.stringify(battles));
}

export function validateImport(json) {
  const b = typeof json === 'string' ? JSON.parse(json) : json;
  if (!b || b.version !== 1 || !Array.isArray(b.gangs) || b.gangs.length < 2 || !Array.isArray(b.rounds))
    throw new Error('Not a battle report file.');
  return upgrade(b);
}
