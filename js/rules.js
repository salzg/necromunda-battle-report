// N26 rules data used by the tracker. Only names and short paraphrases are
// kept here; see the rulebooks for the full text.

export const SCENARIOS = {
  king_of_the_hive: {
    name: 'King of the Hive',
    objectives: ['Centre'],
    vpToWin: 3,
    help: 'Controller of the centre objective scores 1 VP in each End phase.',
  },
  turf_wars: {
    name: 'Turf Wars',
    objectives: ['Centre (9")'],
    vpToWin: null,
    help: 'From round 3, a gang that alone has non-Seriously Injured models within 9" of the centre wins.',
  },
  tunnel_clash: {
    name: 'Tunnel Clash',
    objectives: ['Centre', 'Placed by A', 'Placed by B'],
    vpToWin: 3,
    help: 'Controlling two objectives in an End phase scores 1 VP.',
  },
  object_lesson: {
    name: 'Object Lesson',
    objectives: [],
    vpToWin: 10,
    help: 'VP for each enemy taken Out of Action: +1 for Leader/Champion/Brute, +1 if by Fight, Coup de Grâce or Sabotage.',
  },
  flank_em: {
    name: "Flank 'em",
    objectives: ['Attacker edge', 'Defender edge'],
    vpToWin: 3,
    help: 'Controlling both objectives in an End phase scores 1 VP.',
  },
  burn_them_out: {
    name: 'Burn Them Out',
    // Three objectives in each side's deployment zone (zone = that side).
    objectives: [],
    perSideZone: 3,
    vpToWin: 2,
    help: "Controlling an objective in the opponent's deployment zone scores 1 VP and removes it. "
      + 'Objectives in your own zone cannot be controlled by you, only denied to the enemy.',
  },
  custom: {
    name: 'Custom / other',
    objectives: ['Objective 1'],
    vpToWin: null,
    help: 'Track objective control only; no VP are computed.',
  },
};

// Deployment table (D6, rolled by the challenger).
export const DEPLOYMENTS = {
  '': { name: 'Not set', help: '' },
  sniping_range: { d6: 1, name: 'Sniping Range', help: 'Opposite battlefield edges, zones up to 12" from the centre line.' },
  face_off: { d6: 2, name: 'Face Off', help: 'Opposite battlefield edges, zones up to 9" from the centre line.' },
  stand_off: { d6: 3, name: 'Stand Off', help: 'Opposite battlefield edges, zones up to 6" from the centre line.' },
  ambush: { d6: 4, name: 'Ambush', help: 'Defender within 6" of the centre; attacker at least 12" from the centre.' },
  free_for_all: { d6: 5, name: 'Free for All', help: 'Opposite battlefield quarters, at least 9" from the centre.' },
  chance_encounter: {
    d6: 6, name: 'Chance Encounter',
    help: 'Two opposite corners each (within 9"); split the starting crew as evenly as possible between them.',
  },
  custom: { name: 'Custom / other', help: '' },
};

// Crew table (D6, rolled by the challenged player). Per gang:
//   chosen - Custom Selection (X) or the X of Hybrid Selection (X+Y)
//   random - Random Selection (X) or the Y of Hybrid Selection (X+Y)
//   reinforcements, perRound - Reinforcements (X), arriving each round from round 1
// Numbers are fixed; 'D3' must be rolled. `defender` applies to the defender
// if given, otherwise `gang` applies to both gangs.
export const CREW_TABLE = {
  escalating_engagement: {
    d6: 1, name: 'Escalating Engagement',
    gang: { chosen: 3, random: 'D3', reinforcements: 5, perRound: 'D3' },
  },
  hold_nothing_back: { d6: 2, name: 'Hold Nothing Back!', gang: { chosen: 10 } },
  patrol: { d6: 3, name: 'Patrol', gang: { chosen: 3, random: 4 } },
  surprise_attack: {
    d6: 4, name: 'Surprise Attack',
    gang: { chosen: 4, random: 4 },
    defender: { chosen: 3, reinforcements: 7, perRound: 'D3' },
  },
  strike_force: { d6: 5, name: 'Strike Force', gang: { chosen: 5 } },
  scouting_force: { d6: 6, name: 'Scouting Force', gang: { chosen: 'D3', random: 5 } },
  free: { name: 'Other (set the numbers yourself)', gang: { chosen: '?', random: '?', reinforcements: '?', perRound: '?' } },
};

// Selection method name as used in the rules, e.g. "Hybrid (3+D3)".
export function crewMethodName(spec) {
  const { chosen, random } = spec;
  if (chosen && random) return `Hybrid (${chosen}+${random})`;
  if (random) return `Random (${random})`;
  if (chosen) return `Custom (${chosen})`;
  return 'Any';
}

// target: which fighter a Side Job is tied to, if any.
//   'own'   - one of your fighters, 'enemy' - one enemy model, 'both' - one each
export const SIDE_JOBS = [
  { key: 'stitch_em_up', name: "Stitch 'em Up!", table: 'core', d6: 1 },
  { key: 'the_package', name: 'The Package', table: 'core', d6: 2, target: 'own' },
  { key: 'settle_a_score', name: 'Settle a Score', table: 'core', d6: 3, target: 'enemy' },
  { key: 'crippling_strike', name: 'Crippling Strike', table: 'core', d6: 4 },
  { key: 'spread_unrest', name: 'Spread Unrest', table: 'core', d6: 5 },
  { key: 'protect_the_future', name: 'Protect the Future', table: 'core', d6: 6, target: 'own' },

  { key: 'chemical_reign', name: 'Chemical Reign', table: 'escher', d6: 1 },
  { key: 'maiden_mother_matriarch', name: 'Maiden, Mother, Matriarch', table: 'escher', d6: 2 },
  { key: 'hunt_together', name: 'Hunt Together', table: 'escher', d6: 3 },
  { key: 'cut_off_the_head', name: 'Cut Off the Head', table: 'escher', d6: 4 },
  { key: 'experimental_chem', name: 'Experimental Chem', table: 'escher', d6: 5, target: 'own' },
  { key: 'murder_run', name: 'Murder Run', table: 'escher', d6: 6 },

  { key: 'pit_fight', name: 'Pit Fight', table: 'goliath', d6: 1, target: 'own' },
  { key: 'personal_vendetta', name: 'Personal Vendetta', table: 'goliath', d6: 2, target: 'both' },
  { key: 'wreck_the_place', name: 'Wreck the Place!', table: 'goliath', d6: 3 },
  { key: 'maximum_force', name: 'Maximum Force', table: 'goliath', d6: 4 },
  { key: 'hold_the_forge', name: 'Hold the Forge!', table: 'goliath', d6: 5 },
  { key: 'prove_your_worth', name: 'Prove Your Worth!', table: 'goliath', d6: 6 },
];

export const SIDE_JOB_TABLES = { core: 'Core', escher: 'House Escher', goliath: 'House Goliath' };

// Gang-specific tables a gang type may use instead of the core table.
export function sideJobTablesFor(gangType = '') {
  const t = gangType.toLowerCase();
  const tables = ['core'];
  if (t.includes('escher')) tables.push('escher');
  if (t.includes('goliath')) tables.push('goliath');
  return tables;
}

export const OOA_CAUSES = {
  shooting: 'Shooting',
  fight: 'Fight',
  coup_de_grace: 'Coup de Grâce',
  sabotage: 'Sabotage',
  fall: 'Fall (more than 6")',
  escape: 'Desperate Escape',
  bottle: 'Fled (Bottle check)',
  recovery: 'Failed Recovery test',
  recovery_enemy: 'Enemy within 1" at Recovery test',
  other: 'Other',
};

export const SI_CAUSES = {
  shooting: 'Shooting',
  fight: 'Fight',
  fall: 'Fall (3" to 6")',
  other: 'Other',
};

// When a cause can apply and who can cause it:
//   from   - statuses the target may have ('active', 'si')
//   target - 'fighter' / 'vehicle' if only that kind of model can suffer it
//   by     - 'required': an enemy model's action (it gains the XP),
//            'optional': only if an enemy caused it (e.g. knocked off a ledge),
//            'none': nobody (no XP)
//   byFighter - the enemy must be a Fighter (not a Vehicle)
//   help   - shown in the form
const ACTIVE = ['active'];
const SI = ['si'];
const ANY = ['active', 'si'];
export const OOA_RULES = {
  shooting: { from: ANY, by: 'required' },
  fight: { from: ACTIVE, by: 'required', help: 'Seriously Injured models cannot be Engaged; use Coup de Grâce.' },
  coup_de_grace: { from: SI, target: 'fighter', by: 'required', byFighter: true },
  sabotage: { from: SI, target: 'vehicle', by: 'required', byFighter: true },
  fall: { from: ANY, by: 'optional', help: 'Pick the enemy only if their action made the model fall.' },
  escape: { from: SI, by: 'none', help: 'Not caused by the enemy, so nobody gains XP. D6: 1-2 roll on the Lasting table, otherwise Out Cold.' },
  // Fleeing is recorded with the Bottle check in the End phase; kept for
  // battles recorded before that.
  bottle: { from: ANY, by: 'none', internal: true },
  recovery: { from: SI, by: 'none', internal: true },
  recovery_enemy: { from: SI, by: 'none', internal: true },
  other: { from: ANY, by: 'optional' },
};
export const SI_RULES = {
  shooting: { from: ACTIVE, by: 'required' },
  fight: { from: ACTIVE, by: 'required' },
  fall: { from: ACTIVE, by: 'optional', help: 'Pick the enemy only if their action made the model fall.' },
  other: { from: ACTIVE, by: 'optional' },
};

// Causes that make sense for this model in this status ('active' / 'si').
export function causesFor(rules, fighter, status) {
  return Object.keys(rules).filter((k) => {
    const r = rules[k];
    if (r.internal || !r.from.includes(status)) return false;
    if (r.target === 'fighter' && fighter.isVehicle) return false;
    if (r.target === 'vehicle' && !fighter.isVehicle) return false;
    return true;
  });
}

// Causes that score the extra Object Lesson VP.
export const MELEE_OOA_CAUSES = new Set(['fight', 'coup_de_grace', 'sabotage']);

export const LASTING_INJURIES = [
  ['11', 'Lesson Learnt'], ['12', 'Eternal Enmity'], ['13', 'Bitter Enmity'],
  ['14', 'Personal Enmity'], ['15', 'Horrid Scars'], ['16', 'Impressive Scars'],
  ['21-26', 'Out Cold'], ['31-46', 'Grievous Wound'], ['51', 'Eye Injury'],
  ['52', 'Hand Injury'], ['53', 'Hobbled'], ['54', 'Spinal Injury'],
  ['55', 'Enfeebled'], ['56', 'Head Injury'], ['61-62', 'Captured'],
  ['63-65', 'Critical Injury'], ['66', 'Memorable Death'],
];

export const LASTING_DAMAGE = [
  ['11', 'Lesson Learnt'], ['12', 'Eternal Enmity'], ['13', 'Bitter Enmity'],
  ['14', 'Personal Enmity'], ['15-16', 'Percussive Repair'], ['21-26', 'Superficial Damage'],
  ['31-46', 'Major Damage'], ['51-52', 'Busted Sights'], ['53', 'Drive System Fault'],
  ['54', 'Buckled Frame'], ['55-56', 'Engine Fracture'], ['61-62', 'Captured'],
  ['63-65', 'Critical Damage'], ['66', 'Catastrophic Explosion!'],
];

// Pets start and arrive with their owner and do not count against crew or
// Reinforcements limits.
export const isPet = (fighter) => (fighter.subtypes || []).includes('Pet');

// Support fighters can always join the starting crew and do not count against
// the crew limit.
export const isSupport = (fighter) => (fighter.subtypes || []).includes('Support');

// Spyre Hunters, Threat Assessment: when selecting starting crews or
// Reinforcements, at most half the number of models allowed (rounded up) may
// be Spyrers. Applied to each number on its own (both parts of Hybrid (X+Y),
// the Reinforcements deck and each round's arrivals).
export const isSpyrer = (fighter) => (fighter.subtypes || []).includes('Spyrer');
export const isSpyreHunters = (gangType = '') => /spyre\s*hunter/i.test(gangType);
export const spyrerLimit = (n) => Math.ceil(n / 2);

// Object Lesson bonus VP: Leader, Champion or Brute Subtype.
export function isPriorityTarget(fighter) {
  const text = [fighter.type, ...(fighter.subtypes || [])].join(' ').toLowerCase();
  return /\b(leader|champion|brute)\b/.test(text);
}

// ---- campaign ---------------------------------------------------------------

// Campaign phases (Core Rulebook campaign): rewards after each battle.
// Dice are rolled by the players and entered; 'x10' multiplies the roll.
export const CAMPAIGN_PHASES = {
  none: { name: 'No campaign / one-off battle' },
  occupation: {
    name: 'Occupation (cycles 1-3)',
    win: { dice: '2D3', times: 10, reputation: 1 },
    loss: { dice: 'D3', times: 10 },
    draw: { dice: 'D3', times: 10 },
    sideJob: { dice: 'D3', times: 10 },
  },
  downtime: { name: 'Downtime (cycle 4)' },
  takeover: {
    name: 'Takeover (cycles 5-7)',
    win: { dice: '2D6', times: 10, reputation: 2 },
    loss: { dice: 'D6', times: 10 },
    draw: { dice: 'D6', times: 10 },
    sideJob: { dice: 'D6', times: 10 },
    territoryLostReputation: -1,
  },
};
// Default phase for a cycle number (the Arbitrator may change the lengths).
export const phaseForCycle = (cycle) => (!cycle ? 'none' : cycle <= 3 ? 'occupation' : cycle === 4 ? 'downtime' : 'takeover');

// Escape table (D6) for Captured models, rolled in the Wrap-up.
export const ESCAPE_RESULTS = {
  executed: { d6: '1', name: 'Executed', help: 'Dies or is destroyed and is deleted from the roster.' },
  ransomed: { d6: '2-4', name: 'Ransomed', help: 'Owner pays the captors D6x10 credits in the next Update Roster step, or the model is deleted; if paid, it goes into Recovery.' },
  escaped: { d6: '5-6', name: 'Daring Escape', help: 'Escapes and goes into Recovery.' },
};

// Territories (Core Rulebook): Boons while controlled and the Battlefield
// Effect when Staked, paraphrased. `reputation`: Boon Reputation, which
// changes hands with the Territory. The keys of effects the tool applies:
// corpse_farm (credits per enemy Out of Action), fence_hangout (Side Job
// credits), fighting_pit (close combat XP), bone_shrine (XP-only objective).
export const TERRITORIES = {
  // A gang's own base: never lost and never Staked.
  settlement: { name: 'Settlement', boon: '15 credits income, or recruit a Ganger 25 credits cheaper.', effect: 'Cannot be Staked.', unstakeable: true },
  spyrer_base_camp: { name: 'Spyrer Base Camp', house: 'spyre hunters', boon: '15 credits income; one Spyrer may clear their In Recovery box each Post-cycle Sequence.', effect: 'Cannot be Staked.', unstakeable: true },
  bullet_den: { name: 'Bullet Den', boon: '15 credits income, or a cheaper Ammo-Jack.', effect: 'Plentiful Ammo: each gang may Reload as a Free action once per round.' },
  rogue_doc_shop: { name: 'Rogue Doc Shop', boon: '15 credits income, or a cheaper Rogue Doc.', effect: 'Supplies Everywhere: Assistance adds two Injury dice instead of one.' },
  mess_shack: { name: 'Mess Shack', boon: '15 credits income, or a cheaper Slopper.', effect: 'Well Fed: all models +1 Leadership.' },
  drinking_hole: { name: 'Drinking Hole', boon: '15 credits income, or a cheaper Hive Watcher.', effect: 'Bar Brawl: no ranged weapons in the first round.' },
  fence_hangout: { name: 'Fence Hangout', boon: '15 credits income, or a cheaper Dome Runner.', effect: "Scrapper's Delight: +D3x10 credits for completing a Side Job." },
  bounty_den: { name: 'Bounty Den', boon: '25 credits income.', effect: 'Bounty Board: each player generates an additional Side Job.' },
  generatorium: { name: 'Generatorium', boon: '15 credits income, +1 Reputation while controlled.', reputation: 1, effect: 'Power Glow: the Visibility rule has no effect.' },
  corpse_farm: { name: 'Corpse Farm', boon: '25 credits income.', effect: 'Paid in Kind: 10 credits for each enemy model a gang takes Out of Action.' },
  tunnels: { name: 'Tunnels', boon: '20 credits income.', effect: 'Twisting Tunnels: the Tunnel Warfare rule is in effect.' },
  tech_bazaar: { name: 'Tech Bazaar', boon: '15 credits income; +1 TP and always access to the Trading Post.', effect: 'Mind the Merchandise!: no Blast or Template weapons in the first round.' },
  promethium_cache: { name: 'Promethium Cache', boon: '15 credits income, or three hazard suits.', effect: 'Plentiful Promethium: Blaze (X+) weapons improve X by 1.' },
  collapsed_dome: { name: 'Collapsed Dome', boon: '20 credits income.', effect: 'Dangerous Footing: a natural 1 on an Agility test also causes an automatic Str -, AP -, L1 hit, no saves.' },
  bone_shrine: { name: 'Bone Shrine', boon: '25 credits income.', effect: 'Revered Shrine: the defender places a shrine within 6" of the centre; controlling it gives XP like an objective.' },
  mine_workings: { name: 'Mine Workings', boon: '20 credits income, or two respirators.', effect: 'Mine Dust Clouds: Visibility (18").' },
  gambling_den: { name: 'Gambling Den', boon: '15 credits income, +1 Reputation while controlled.', reputation: 1, effect: 'Fortune Favours the Bold: each player may re-roll one dice once.' },
  synth_still: { name: 'Synth Still', boon: '20 credits income.', effect: 'Toxic Vats: Toxin (X+) weapons get +1 AP.' },
  old_ruins: { name: 'Old Ruins', boon: '20 credits income.', effect: 'Scattered Debris: models at Long Range and not in cover get +1 to their save.' },
  fighting_pit: { name: 'Fighting Pit', boon: '25 credits income.', effect: 'Playing to the Crowd: +1 XP for Seriously Injuring or taking an enemy Out of Action in close combat.' },

  // Gang-specific Territories (Underhive Journals). houseBoon only applies
  // while a gang of that House (or a variant) holds the Territory;
  // houseReputation likewise.
  phelynx_pen: { name: 'Phelynx Pen', house: 'escher', boon: '20 credits income.', houseBoon: 'Pets training may roll D6: 3+ gains 3 XP, otherwise 1 XP.', effect: 'Ambush Predators: a Fighter ending their activation 9" from all other models makes a Cool check or suffers a Str -, AP -, L1 Toxin (3+) hit.' },
  bio_lab: { name: 'Bio-lab', house: 'escher', boon: '15 credits income.', houseBoon: 'The first Fit Bionics each cycle costs 20 credits less.', effect: 'Horrors Not Meant to Be Seen: all models -1 Cool.' },
  wyld_den: { name: 'Wyld Den', house: 'escher', boon: '15 credits income.', houseBoon: 'Instead of income, recruit a Wyld Runner 20 credits cheaper.', effect: 'Traps: difficult terrain is also dangerous terrain.' },
  rogue_las_factoria: { name: 'Rogue Las Factoria', house: 'escher', boon: '20 credits income.', houseBoon: 'Instead of income, two lasguns.', effect: 'Faulty Machinery: at the start of each End phase a random Active Fighter of each gang becomes Suppressed.' },
  chem_arena: { name: 'Chem Arena', house: 'escher', boon: '15 credits income.', houseBoon: 'Instead of income, a Chem-alchemy Elixir.', effect: 'Adoring Masses: each model taken Out of Action earns the opposing gang 5 credits.' },
  shiwer_den: { name: 'Shiwer Den', house: 'escher', boon: '15 credits income.', houseBoon: '+1 Reputation while held.', houseReputation: 1, effect: 'Wyrd Suppression: any Fighter may try to disrupt Wyrd Powers.' },
  slug_house: { name: 'Slug House', house: 'goliath', boon: '20 credits income.', houseBoon: 'May re-roll randomly generated advancement skills.', effect: 'Discarded Cranial Slugs: before the first Priority roll each gang may give one starting Fighter a random skill, then an Intelligence check or Insanity.' },
  flesh_makers_theatre: { name: 'Flesh-Makers Theatre', house: 'goliath', boon: '15 credits income.', houseBoon: 'Instead of income, with fewer than three Forge Patchers recruit one 25 credits cheaper.', effect: 'Adrenal Cocktails: a Fighter may take +1" Movement for an activation; if Active at its end they become Suppressed.' },
  fight_arena: { name: 'Fight Arena', house: 'goliath', boon: '15 credits income.', houseBoon: 'Hive Scum cost 20 credits less in the Pre-battle Sequence.', effect: 'Discarded Weapons: all Fighters also count as armed with a fighting knife.' },
  amneo_vats: { name: 'Amneo-Vats', house: 'goliath', boon: '15 credits income.', houseBoon: '+10 credits income.', effect: 'Regrowth Treatments: once per gang, swap the two digits of a friendly Lasting Injury D66 roll.' },
  feasting_hall: { name: 'Feasting Hall', house: 'goliath', boon: '20 credits income.', houseBoon: 'Deleting a Leader or Champion gives a random friendly Fighter 2 XP.', effect: 'Feast of the Fallen: all Fighters +1 Cool.' },
  badzone_smelter: { name: 'Badzone Smelter', house: 'goliath', boon: '20 credits income.', houseBoon: 'An extra Fighter may Work the Territory.', effect: 'Toxic Air: Fighters without a respirator or hazard suit -1" Movement.' },
};

export const TERRITORY_GROUPS = { core: 'Core', escher: 'House Escher', goliath: 'House Goliath' };

// Whether a Territory (by name) can be Staked on a battle.
export const isStakeable = (name) => !territoryOf(name)?.unstakeable;

// Whether a gang type is of the House a gang-specific Territory belongs to
// (variants like "Escher (Venators)" included).
export const isHouse = (gangType, house) => Boolean(house) && String(gangType ?? '').toLowerCase().includes(house);

// Reputation a Territory's Boon gives the gang holding it.
export const territoryReputation = (def, gangType) =>
  (def?.reputation ?? 0) + (def?.houseReputation && isHouse(gangType, def.house) ? def.houseReputation : 0);

// Territory for a name as Mundamanager writes it ("Rogue Doc Shop (Underhive)").
export function territoryOf(name) {
  if (!name) return null;
  const base = String(name).replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase();
  const key = Object.keys(TERRITORIES).find((k) => TERRITORIES[k].name.toLowerCase() === base);
  return key ? { key, ...TERRITORIES[key] } : null;
}
