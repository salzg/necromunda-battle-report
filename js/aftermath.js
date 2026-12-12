// After the battle (Post-battle Sequence): Wrap-up, Lasting Injuries,
// Reassign Territory and rewards. Everything is derived from the battle and
// the dice results the players entered in battle.aftermath.

import { CAMPAIGN_PHASES, territoryOf, territoryReputation } from './rules.js';
import {
  replay, STATUS, CAPTURED, enemyGangs, gangsOfSide, sideName, fighterName,
} from './battle.js';

// 'win' / 'loss' / 'draw' / null (undecided) for a gang.
export function outcomeOf(battle, gi) {
  const w = battle.result.winner;
  if (w === null || w === undefined) return null;
  if (w === 'draw') return 'draw';
  return battle.gangs[gi].side === w ? 'win' : 'loss';
}

export function aftermath(battle) {
  const r = replay(battle);
  const a = battle.aftermath;
  const final = r.final;

  // 1. Wrap-up: Seriously Injured at the end, or fled while Seriously Injured:
  // D6, 1-2 succumbs (Lasting Injury roll).
  const wrapUp = [];
  battle.gangs.forEach((g, gi) => {
    for (const f of g.fighters) {
      if (final[gi]?.[f.id] === STATUS.SI) wrapUp.push({ gang: gi, fighterId: f.id, reason: 'Seriously Injured at the end of the battle' });
    }
  });
  for (const x of r.fledSI) wrapUp.push({ ...x, reason: 'fled while Seriously Injured' });
  for (const w of wrapUp) w.entry = a.succumb[w.fighterId] ?? null;

  // Lasting Injuries: from the battle and from succumbing.
  const lasting = battle.gangs.map((g, gi) => [
    ...r.lasting[gi].map((x) => ({ ...x, source: `round ${x.round}` })),
    ...wrapUp.filter((w) => w.gang === gi && w.entry?.result === 'succumbed' && w.entry.lasting)
      .map((w) => ({ fighterId: w.fighterId, lasting: w.entry.lasting, source: 'succumbed (Wrap-up)', by: null, byGang: null })),
  ]);

  // Captured models (Lasting 61-62): roll on the Escape table.
  const captured = [];
  lasting.forEach((list, gi) => {
    for (const x of list.filter((l) => CAPTURED.test(l.lasting))) {
      const entry = a.captured[x.fighterId] ?? {};
      const enemies = enemyGangs(battle, gi);
      const by = entry.by ?? (x.byGang ?? (enemies.length === 1 ? enemies[0] : null));
      captured.push({ gang: gi, fighterId: x.fighterId, by, entry });
    }
  });

  // 2. Reassign Territory: the winner takes the Staked Territory.
  const t = battle.campaign?.territory ?? null;
  const tdef = territoryOf(t?.name);
  const w = battle.result.winner;
  let territory = null;
  if (t?.name) {
    const winners = typeof w === 'number' ? gangsOfSide(battle, w) : [];
    const to = a.territoryTo ?? (winners.length === 1 ? winners[0] : null);
    const owner = t.ownerGangId ? battle.gangs.findIndex((g) => g.source?.gangId === t.ownerGangId) : -1;
    territory = { name: t.name, def: tdef, winners, to, owner: owner >= 0 ? owner : null, draw: w === 'draw' };
  }

  // 3. Rewards per gang.
  const phase = CAMPAIGN_PHASES[battle.campaign?.phase] ?? CAMPAIGN_PHASES.none;
  const last = r.rounds.at(-1);
  const rewards = battle.gangs.map((g, gi) => {
    const rolls = a.rolls[gi] ?? {};
    const lines = [];
    const dice = (key, label, spec, extra = {}) => {
      const roll = rolls[key];
      lines.push({
        key, label, dice: spec.dice, times: spec.times ?? 1,
        credits: Number.isFinite(roll) ? roll * (spec.times ?? 1) : null, ...extra,
      });
    };
    const fixed = (key, label, credits, reputation = 0, note = '') => lines.push({ key, label, credits, reputation, note });
    const outcome = outcomeOf(battle, gi);
    if (outcome && phase[outcome]) {
      const label = { win: 'Won the battle', loss: 'Lost the battle', draw: 'Draw' }[outcome];
      dice('outcome', label, phase[outcome], { reputation: phase[outcome].reputation ?? 0 });
    }
    for (const job of g.sideJobs.filter((j) => last?.sideJobsDone.has(j.id))) {
      if (phase.sideJob) dice(`sj-${job.id}`, `Side Job completed`, phase.sideJob);
      if (tdef?.key === 'fence_hangout') dice(`fence-${job.id}`, 'Side Job bonus (Fence Hangout)', { dice: 'D3', times: 10 });
    }
    if (r.income.corpseFarm[gi]) {
      const k = r.income.corpseFarm[gi];
      fixed('corpse', `${k} enemy model${k === 1 ? '' : 's'} taken Out of Action (Corpse Farm)`, k * 10);
    }
    if (r.income.chemArena[gi]) {
      const k = r.income.chemArena[gi];
      fixed('chem-arena', `${k} enemy model${k === 1 ? '' : 's'} taken Out of Action (Chem Arena)`, k * 5);
    }
    if (r.income.cadaver[gi]) {
      const k = r.income.cadaver[gi];
      dice('cadaver', `Cadaver Merchant: ${k} enemy Fighter${k === 1 ? '' : 's'} taken Out of Action`, { dice: `${k}×D3`, times: 5 });
    }
    // Agitator (declared before the battle): win +D3 Reputation; loss -1
    // and the opponents +1.
    if (g.agitator && outcome === 'win') {
      const roll = rolls.agitator;
      lines.push({ key: 'agitator', label: 'Agitator: won the battle', dice: 'D3', repDice: true, credits: 0, reputation: Number.isFinite(roll) ? roll : null });
    }
    if (g.agitator && outcome === 'loss') fixed('agitator', 'Agitator: lost the battle', 0, -1);
    // A losing Agitator gives the winners +1 Reputation.
    if (outcome === 'win') {
      for (const eg of enemyGangs(battle, gi)) {
        if (battle.gangs[eg].agitator && outcomeOf(battle, eg) === 'loss') fixed(`agitator-${eg}`, `${battle.gangs[eg].name}'s Agitator lost`, 0, 1);
      }
    }
    // Territory: Boon Reputation moves with it (a House Boon only for a gang
    // of that House); in the Takeover phase losing control of a Territory
    // costs 1 Reputation.
    if (territory && !territory.draw && territory.to !== null) {
      const rep = territoryReputation(tdef, g.type);
      if (territory.to === gi && territory.owner !== gi && rep) fixed('territory-boon', `${t.name}: Reputation Boon`, 0, rep);
      if (territory.owner === gi && territory.to !== gi) {
        if (rep) fixed('territory-boon-lost', `${t.name}: Reputation Boon lost`, 0, -rep);
        if (phase.territoryLostReputation) fixed('territory-lost', `Lost control of ${t.name}`, 0, phase.territoryLostReputation);
      }
    }
    // Ransom owed to this gang for a captive (paid in the Update Roster step).
    for (const c of captured.filter((x) => x.by === gi && x.entry.result === 'ransomed')) {
      lines.push({ key: `ransom-${c.fighterId}`, label: `Ransom for ${fighterName(battle, c.gang, c.fighterId)} (if paid)`,
        credits: Number.isFinite(c.entry.ransom) ? c.entry.ransom : null, dice: 'D6', times: 10, ransom: true });
    }
    for (const [i, o] of (a.other[gi] ?? []).entries()) {
      lines.push({ key: `other-${i}`, label: o.label || 'Other', credits: Number(o.credits) || 0, reputation: Number(o.reputation) || 0, other: i });
    }
    const credits = lines.reduce((n, l) => n + (l.credits ?? 0), 0);
    const reputation = lines.reduce((n, l) => n + (l.reputation ?? 0), 0);
    const open = lines.filter((l) => l.credits === null || l.reputation === null).length;
    return { gang: gi, outcome, lines, credits, reputation, open };
  });

  return { replay: r, wrapUp, lasting, captured, territory, rewards, phase };
}

export const winnerName = (battle) => {
  const w = battle.result.winner;
  if (w === null || w === undefined) return null;
  return w === 'draw' ? 'Draw' : sideName(battle, w);
};
