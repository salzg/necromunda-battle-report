// Turns a battle into a round-by-round report in Markdown.

import {
  SCENARIOS, OOA_CAUSES, SI_CAUSES, DEPLOYMENTS, CREW_TABLE, crewMethodName, isPet, isSpyrer,
  CAMPAIGN_PHASES, ESCAPE_RESULTS, territoryOf,
} from './rules.js';
import {
  replay, fighterName, sideJobDef, crewSpec, petsOf, sidesOf, sideName, gangsOfSide, battleTitle, gangOf,
} from './battle.js';
import { aftermath } from './aftermath.js';

const RECOVERY = {
  recovered: 'recovered and is back in the fight',
  stays: 'remains Seriously Injured',
  out_of_action: 'succumbed and went Out of Action',
  enemy_adjacent: 'was within 1" of an enemy and went Out of Action',
};

export function describeEvent(battle, ev) {
  const g = battle.gangs[ev.gang];
  const who = ev.fighterId ? `**${fighterName(battle, ev.gang, ev.fighterId)}** (${g.name})` : '';
  const by = ev.byFighterId ? ` by ${fighterName(battle, gangOf(battle, ev.byFighterId), ev.byFighterId)}` : '';
  const note = (ev.note ? ` (${ev.note})` : '')
    + (ev.mentorBy ? ` [Mentor: ${fighterName(battle, gangOf(battle, ev.mentorBy), ev.mentorBy)}]` : '');
  switch (ev.type) {
    case 'serious_injury': {
      const cause = ev.cause && ev.cause !== 'other' ? ` [${SI_CAUSES[ev.cause]}]` : '';
      return `${who} was Seriously Injured${by}${cause}${note}`;
    }
    case 'out_of_action': {
      const cause = ev.cause && ev.cause !== 'other' ? ` [${OOA_CAUSES[ev.cause]}]` : '';
      const lasting = ev.lasting ? `, Lasting Injury: ${ev.lasting}` : '';
      return `${who} was taken Out of Action${by}${cause}${lasting}${note}`;
    }
    case 'recovery': {
      const how = [ev.treatAlly && 'Treat Ally',
        ev.assistedBy ? `assisted by ${fighterName(battle, ev.gang, ev.assistedBy)}` : ev.assisted && 'assisted']
        .filter(Boolean).join(', ');
      return `${who} made a Recovery test${how ? ` (${how})` : ''} and ${RECOVERY[ev.result]}${note}`;
    }
    case 'arrival': {
      const how = ev.reinforcement ? ` as a Reinforcement${ev.random ? ' (drawn at random)' : ''}` : '';
      const pets = petsOf(g, ev.fighterId).map((p) => p.name);
      return `${who} arrived on the battlefield${how}${pets.length ? `, with ${pets.join(', ')}` : ''}${note}`;
    }
    case 'flee':
      return `${who} fled the battlefield${note}`;
    case 'side_job': {
      const job = g.sideJobs.find((j) => j.id === ev.sideJobId);
      return `**${g.name}** completed the Side Job *${sideJobDef(job?.key)?.name ?? '?'}*${note}`;
    }
    case 'note':
      return ev.note || '';
    default:
      return JSON.stringify(ev);
  }
}

// Markdown special characters in names typed by players (Discord and most
// renderers would otherwise turn "_" or "*" into formatting).
const mdEscape = (s) => String(s ?? '').replace(/[\\*_~`|>]/g, '\\$&');

// A copy of the battle with every name and label escaped for Markdown.
function escaped(battle) {
  const b = structuredClone(battle);
  b.title = mdEscape(b.title);
  for (const g of b.gangs) {
    for (const k of ['name', 'type', 'player']) g[k] = mdEscape(g[k]);
    for (const f of g.fighters) f.name = mdEscape(f.name);
  }
  for (const o of b.scenario.objectives) o.label = mdEscape(o.label);
  if (b.campaign?.territory) b.campaign.territory.name = mdEscape(b.campaign.territory.name);
  for (const list of Object.values(b.aftermath?.other ?? {})) for (const o of list) o.label = mdEscape(o.label);
  return b;
}

export function toMarkdown(raw) {
  const battle = escaped(raw);
  const { rounds } = replay(battle);
  const sc = SCENARIOS[battle.scenario.key];
  const out = [];
  out.push(`# ${battleTitle(battle)}`, '');
  const setup = [`*${battle.date}*`, `Scenario: **${sc.name}**`];
  if (battle.deployment) setup.push(`Deployment: **${DEPLOYMENTS[battle.deployment]?.name}**`);
  if (battle.crewTable !== 'free') setup.push(`Crew: **${CREW_TABLE[battle.crewTable]?.name}**`);
  if (battle.attacker !== null) setup.push(`Attacker: **${sideName(battle, battle.attacker)}**`);
  out.push(setup.join(' · '), '');
  const c = battle.campaign;
  if (c && (c.phase !== 'none' || c.cycle || c.territory)) {
    const t = c.territory && territoryOf(raw.campaign.territory.name);
    const phase = c.phase !== 'none' && CAMPAIGN_PHASES[c.phase]?.name;
    out.push([phase && (c.cycle ? `${phase}, cycle ${c.cycle}` : phase), !phase && c.cycle && `Cycle ${c.cycle}`,
      c.territory && `Territory Staked: **${c.territory.name}**`].filter(Boolean).join(' · '));
    if (t) out.push('', `*${t.effect}*`);
    out.push('');
  }

  for (const [gi, g] of battle.gangs.entries()) {
    const name = (id) => fighterName(battle, gi, id);
    const withPets = (id) => {
      const pets = petsOf(g, id).map((p) => p.name);
      return name(id) + (pets.length ? ` (with ${pets.join(', ')})` : '');
    };
    const chosen = g.crew.filter((id) => !g.randomCrew.includes(id) && !g.extraCrew.includes(id)).map(withPets);
    const random = g.randomCrew.map(withPets);
    const extra = g.extraCrew.map(withPets);
    const pets = g.fighters.filter((f) => isPet(f) && g.crew.includes(f.owner)).length;
    const spec = crewSpec(battle, gi);
    const method = battle.crewTable === 'free' ? '' : crewMethodName(spec)
      + (spec.reinforcements !== null ? `, Reinforcements (${spec.reinforcements})` : '');
    const jobs = g.sideJobs.map((j) => {
      const def = sideJobDef(j.key);
      const targets = [
        j.ownTarget && fighterName(battle, gi, j.ownTarget),
        j.enemyTarget && `target: ${fighterName(battle, gangOf(battle, j.enemyTarget), j.enemyTarget)}`,
      ].filter(Boolean);
      return def.name + (targets.length ? ` (${targets.join(', ')})` : '');
    });
    const sideNote = battle.gangs.length > sidesOf(battle).length ? ` [side ${g.side + 1}]` : '';
    out.push(`## ${g.name}${g.type ? ` (${g.type})` : ''}${g.player ? `, ${g.player}` : ''}${sideNote}`);
    if (method) out.push(`- Crew selection: ${method}`);
    out.push(`- Starting crew (${g.crew.length}${pets ? ` + ${pets} Pet${pets === 1 ? '' : 's'}` : ''}): ${
      random.length || extra.length
        ? [`chosen: ${chosen.join(', ') || 'none'}`, random.length && `random: ${random.join(', ')}`,
          extra.length && `extra: ${extra.join(', ')}`].filter(Boolean).join('; ')
        : chosen.join(', ') || 'n/a'}`);
    if (g.reinforcements.length) out.push(`- Reinforcements deck (${g.reinforcements.length}): ${g.reinforcements.map(withPets).join(', ')}`);
    out.push(`- Side Job${jobs.length === 1 ? '' : 's'}: ${jobs.join('; ') || 'none'}`);
    if (g.agitator) out.push('- Using their Agitator to spread word of victory');
    out.push('');
  }

  const BOTTLE = { passed: 'passed', failed: 'failed', failed12: 'failed (natural 12)' };
  battle.rounds.forEach((round, i) => {
    const snap = rounds[i];
    const prio = round.priority === null ? '' : `, Priority: ${battle.gangs[round.priority]?.name}`;
    out.push(`## Round ${round.n}${prio}`, '');
    const events = round.events.filter((e) => !['side_job', 'flee', 'arrival'].includes(e.type));
    if (events.length) for (const ev of events) out.push(`- ${describeEvent(battle, ev)}`);
    else out.push('- Nothing to report.');
    out.push('');

    out.push('**End phase**', '');
    battle.gangs.forEach((g, gi) => {
      const bt = snap.bottle[gi];
      if (bt.result) out.push(`- ${g.name} ${BOTTLE[bt.result]} their Bottle check`);
      else if (bt.required) out.push(`- ${g.name} had to take a Bottle check (result not recorded)`);
      if (round.fledGangs?.includes(gi)) out.push(`- **${g.name} fled the battle**`);
    });
    for (const ev of round.events.filter((e) => e.type === 'flee')) out.push(`- ${describeEvent(battle, ev)}`);
    for (const c of snap.control) {
      const holder = c.side === null ? 'nobody' : sideName(battle, c.side)
        + (c.holder ? ` (${fighterName(battle, gangOf(battle, c.holder), c.holder)})` : '');
      const burnt = snap.removedNow.includes(c.objective.id) ? ', scored and removed' : '';
      out.push(`- ${c.objective.label}${c.objective.xpOnly ? ' (XP only)' : ''}: held by ${holder}${burnt}`);
    }
    if (sc.vpToWin) out.push(`- VP: ${sidesOf(battle).map((s) => `${sideName(battle, s)} ${snap.vp[s]}`).join(', ')}`);
    for (const ev of round.events.filter((e) => e.type === 'arrival')) out.push(`- ${describeEvent(battle, ev)}`);
    for (const ev of round.events.filter((e) => e.type === 'side_job')) out.push(`- ${describeEvent(battle, ev)}`);
    if (round.notes) out.push('', round.notes);
    out.push('');
  });

  const last = rounds.at(-1);
  out.push('## Result', '');
  const w = battle.result.winner;
  out.push(w === null || w === undefined ? 'Undecided.' : w === 'draw' ? 'The battle ended in a **draw**.'
    : `**${sideName(battle, w)}** won.`);
  if (last) {
    out.push('');
    for (const [gi, g] of battle.gangs.entries()) {
      const done = g.sideJobs.filter((j) => last.sideJobsDone.has(j.id)).map((j) => sideJobDef(j.key).name);
      out.push(`- ${g.name}: ${last.ooaTotal[gi]} Out of Action` +
        (done.length ? `, Side Job completed: ${done.join(', ')}` : ', no Side Job completed'));
    }
  }
  if (battle.result.notes) out.push('', battle.result.notes);
  out.push('');
  out.push(...afterTheBattle(battle), ...experience(battle));
  return out.join('\n').trimEnd() + '\n';
}

// The Post-battle Sequence as Markdown: Wrap-up, Lasting Injuries,
// Territory and rewards.
function afterTheBattle(battle) {
  const am = aftermath(battle);
  const name = (id) => fighterName(battle, gangOf(battle, id), id);
  const out = [];
  const wrap = am.wrapUp.map((x) => {
    const e = x.entry;
    const res = !e ? 'not rolled yet' : e.result === 'survived' ? 'survived'
      : `succumbed${e.lasting ? `, Lasting Injury: ${e.lasting}` : ''}`;
    return `- ${name(x.fighterId)} (${battle.gangs[x.gang].name}, ${x.reason}): ${res}`;
  });
  const captured = am.captured.map((c) => {
    const by = c.by === null || c.by === undefined ? 'unknown gang' : battle.gangs[c.by].name;
    const r = c.entry.result ? ESCAPE_RESULTS[c.entry.result].name : 'Escape table not rolled yet';
    const ransom = c.entry.result === 'ransomed' && c.entry.ransom ? ` (${c.entry.ransom} credits)` : '';
    return `- ${name(c.fighterId)} (${battle.gangs[c.gang].name}) captured by ${by}: ${r}${ransom}`;
  });
  if (wrap.length || captured.length) {
    out.push('## Wrap-up', '');
    if (wrap.length) out.push('**Succumbing to injuries**', '', ...wrap, '');
    if (captured.length) out.push('**Captured**', '', ...captured, '');
  }
  const lasting = battle.gangs.map((g, gi) => am.lasting[gi].length
    ? [`**${g.name}**`, '', ...am.lasting[gi].map((x) => `- ${name(x.fighterId)}: ${x.lasting} (${x.source}${x.by ? `, by ${name(x.by)}` : ''})`), '']
    : []).flat();
  if (lasting.length) out.push('## Lasting Injuries', '', ...lasting);
  const t = am.territory;
  if (t && battle.result.winner !== null && battle.result.winner !== undefined) {
    out.push('## Territory', '');
    if (t.draw) out.push(`${t.name} does not change hands (draw).`, '');
    else out.push(`${t.name} goes to **${t.to === null ? sideName(battle, battle.result.winner) : battle.gangs[t.to].name}**.`, '');
  }
  const rewards = am.rewards.filter((r) => r.lines.length).map((r) => {
    const lines = r.lines.map((l) => {
      const credits = l.credits === null ? `${l.dice}${l.times !== 1 ? `×${l.times}` : ''} credits (to roll)` : l.credits ? `${l.credits} credits` : '';
      const rep = l.reputation === null ? `+${l.dice} Reputation (to roll)` : l.reputation ? `${l.reputation > 0 ? '+' : ''}${l.reputation} Reputation` : '';
      return `- ${l.label}: ${[credits, rep].filter(Boolean).join(', ')}`;
    });
    return [`**${battle.gangs[r.gang].name}**: ${r.credits} credits, ${r.reputation > 0 ? '+' : ''}${r.reputation} Reputation${r.open ? ` (${r.open} still to roll)` : ''}`,
      '', ...lines, ''];
  }).flat();
  if (rewards.length) out.push(`## Rewards${am.phase.win ? ` (${am.phase.name})` : ''}`, '', ...rewards);
  return out;
}

// XP earned in the battle per fighter, as Markdown lines.
export function experience(battle) {
  const { xp } = replay(battle);
  const out = ['## Experience', ''];
  for (const [gi, g] of battle.gangs.entries()) {
    const per = new Map();
    for (const x of xp.log[gi]) {
      if (!per.has(x.fighterId)) per.set(x.fighterId, []);
      per.get(x.fighterId).push(x);
    }
    for (const d of xp.dice[gi]) if (!per.has(d.fighterId)) per.set(d.fighterId, []);
    out.push(`**${g.name}**`, '');
    if (!per.size) out.push('- Nobody took part.');
    for (const f of g.fighters.filter((x) => per.has(x.id))) {
      const items = per.get(f.id);
      const total = items.reduce((n, x) => n + x.xp, 0);
      const dice = xp.dice[gi].filter((d) => d.fighterId === f.id).map((d) => ` + ${d.dice} (${d.reason})`).join('');
      const why = items.map((x) => `${x.xp} ${x.reason}${x.round ? ` (round ${x.round})` : ''}`).join(', ');
      const kills = isSpyrer(f) && xp.kills[gi][f.id] ? `; Kill Count +${xp.kills[gi][f.id]}` : '';
      out.push(`- ${f.name}: **${total} XP**${dice}${why ? `: ${why}` : ''}${kills}`);
    }
    out.push('');
  }
  return out;
}

// ---- Discord ----------------------------------------------------------------

export const DISCORD_LIMIT = 2000;

// Splits Markdown into messages of at most `limit` characters. Sections
// (starting at "#"/"##" headings) are kept whole where they fit, several to a
// message. A section longer than that is filled in line by line, starting in
// the current message if a fair part of it fits there, and continues under
// its heading marked "(cont.)". Only a line longer than a message is cut, at
// a space.
export function splitMessages(md, limit = DISCORD_LIMIT) {
  const sections = [];
  let cur = [];
  for (const line of md.trimEnd().split('\n')) {
    if (/^#{1,2} /.test(line) && cur.length) {
      sections.push(cur);
      cur = [];
    }
    cur.push(line);
  }
  if (cur.length) sections.push(cur);

  const messages = [];
  let msg = '';
  const add = (text) => (msg ? `${msg}\n${text}` : text);
  const flush = () => {
    if (msg.trim()) messages.push(msg.trim());
    msg = '';
  };
  for (const sec of sections) {
    const text = sec.join('\n').trim();
    const sep = msg ? '\n\n' : '';
    if (msg.length + sep.length + text.length <= limit) {
      msg += sep + text;
      continue;
    }
    if (text.length <= limit || limit - msg.length < limit / 4) flush();
    if (text.length <= limit) {
      msg = text;
      continue;
    }
    if (msg) msg += '\n';
    const head = /^#{1,3} /.test(sec[0]) ? `${sec[0]} (cont.)` : null;
    for (const line of sec) {
      for (const piece of cutLine(line, limit - (head?.length ?? 0) - 1)) {
        if (add(piece).length > limit) {
          flush();
          if (head) msg = head;
        }
        msg = add(piece);
      }
    }
  }
  flush();
  return messages;
}

function cutLine(line, max) {
  const out = [];
  let rest = line;
  while (rest.length > max) {
    let at = rest.lastIndexOf(' ', max);
    if (at < max / 2) at = max;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).trimStart();
  }
  out.push(rest);
  return out;
}

export const toDiscord = (battle) => splitMessages(toMarkdown(battle));

// Minimal Markdown to HTML for the preview (headings, lists, emphasis,
// backslash escapes).
export function markdownToHtml(md) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s) => {
    const kept = [];
    const t = s.replace(/\\([\\*_~`|>])/g, (m, c) => `\u0000${kept.push(c) - 1}\u0000`);
    return esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\u0000(\d+)\u0000/g, (m, i) => esc(kept[i]));
  };
  const html = [];
  let inList = false;
  for (const line of md.split('\n')) {
    const li = line.match(/^- (.*)/);
    if (!li && inList) { html.push('</ul>'); inList = false; }
    const h = line.match(/^(#{1,3}) (.*)/);
    if (h) html.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
    else if (li) {
      if (!inList) { html.push('<ul>'); inList = true; }
      html.push(`<li>${inline(li[1])}</li>`);
    } else if (line.trim()) html.push(`<p>${inline(line)}</p>`);
  }
  if (inList) html.push('</ul>');
  return html.join('\n');
}
