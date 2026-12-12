// Client-side access to the public Mundamanager API
// (https://www.mundamanager.com/api-access).
//
// All calls are made from the browser: the API is rate-limited per IP
// (10 requests/minute), so routing them through our own server would make
// every user share one budget. To stay well within the limit the client
//   - serialises requests and spaces them out (sliding 60 s window),
//   - caches responses in localStorage (gangs for 10 minutes; campaigns are
//     kept until refreshed, as their gang list rarely changes),
//   - honours 429 + Retry-After.
//
// The response shapes are checked when normalised, because the API is not
// versioned. If a call is blocked (CORS, offline, rate limit), the user can
// open the URL themselves and paste the JSON into the import dialog; the
// same normalisers are used for pasted data.

const DEFAULT_BASE = 'https://www.mundamanager.com';
const LIMIT_PER_MINUTE = 8; // leave headroom below the documented 10/min
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_PREFIX = 'nbr.mm.';

let baseUrl = localStorage.getItem('nbr.mmBase') || DEFAULT_BASE;
export const getBaseUrl = () => baseUrl;
export function setBaseUrl(url) {
  baseUrl = url.replace(/\/+$/, '') || DEFAULT_BASE;
  localStorage.setItem('nbr.mmBase', baseUrl);
}

export const campaignDataUrl = (campaignId) =>
  `${baseUrl}/api/campaigns/${encodeURIComponent(campaignId)}/data?format=json`;
export const gangDataUrl = (gangId) =>
  `${baseUrl}/api/gangs/${encodeURIComponent(gangId)}/data?format=json`;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// Accept either a bare id or a Mundamanager page link (/campaigns/<id>,
// /gang/<id>). Returns '' if the input holds no usable id.
export function extractId(input, kind) {
  const s = String(input || '').trim();
  const m = s.match(new RegExp(`/${kind}s?/(${UUID.source})`, 'i'));
  if (m) return m[1];
  return s.includes('/') ? '' : (s.match(UUID)?.[0] ?? '');
}

// ---- rate limiter ---------------------------------------------------------

const sent = []; // timestamps of requests in the last minute
let queue = Promise.resolve();
let blockedUntil = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function schedule(task, onWait) {
  const run = async () => {
    for (;;) {
      const now = Date.now();
      while (sent.length && now - sent[0] > 60_000) sent.shift();
      let wait = Math.max(0, blockedUntil - now);
      if (sent.length >= LIMIT_PER_MINUTE) wait = Math.max(wait, 60_000 - (now - sent[0]) + 50);
      if (!wait) break;
      onWait?.(wait);
      await sleep(wait);
    }
    sent.push(Date.now());
    return task();
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

export class MundamanagerError extends Error {
  constructor(message, url, cause) {
    super(message);
    this.url = url;
    this.cause = cause;
  }
}

async function getJson(url, { force = false, store = true, onWait } = {}) {
  const key = CACHE_PREFIX + url;
  if (!force) {
    try {
      const hit = JSON.parse(localStorage.getItem(key));
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
    } catch { /* ignore broken cache entries */ }
  }
  return schedule(async () => {
    let res;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' } });
    } catch (e) {
      // Network errors and CORS refusals look the same from here.
      throw new MundamanagerError(
        'Could not reach Mundamanager (offline or blocked by the browser). Open the link and paste the JSON instead.', url, e);
    }
    if (res.status === 429) {
      const retry = Number(res.headers.get('Retry-After')) || 60;
      blockedUntil = Date.now() + retry * 1000;
      throw new MundamanagerError(`Mundamanager rate limit reached, try again in ${retry} s.`, url);
    }
    if (res.status === 404) throw new MundamanagerError('Not found on Mundamanager: check the link, or the gang may be hidden.', url);
    if (!res.ok) throw new MundamanagerError(`Mundamanager answered ${res.status} ${res.statusText}.`, url);
    const data = await res.json();
    if (store) {
      try {
        localStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
      } catch { /* storage full: skip caching */ }
    }
    return data;
  }, onWait);
}

// ---- normalisers ----------------------------------------------------------
//
// Documented at https://www.mundamanager.com/api-access:
// campaign: { campaign: {id, campaign_name}, members: [{ user_info: {username}, gangs: [{id, name, type}] }],
//             available_territories: [{id, name, owning_gangs: [{id}]}],
//             battle_logs: [{id, status ('played' or 'challenge_…'), scenario, cycle, territory_name,
//                            campaign_territory_id, participants: JSON [{role, gang_id}]}] }
// gang:     { gang: {id, name, type}, fighters: [{id, name, type, subtypes, is_vehicle, killed, …}] }

const str = (v) => (v === undefined || v === null ? '' : String(v));

export function normaliseCampaign(json) {
  if (!Array.isArray(json?.members)) throw new Error('This is not Mundamanager campaign data.');
  const seen = new Set();
  const gangs = [];
  for (const m of json.members) {
    for (const g of m.gangs || []) {
      if (!g?.id || seen.has(g.id)) continue;
      seen.add(g.id);
      gangs.push({
        id: str(g.id), name: str(g.name), type: str(g.type), player: str(m.user_info?.username),
        territories: (g.territories || []).map((t) => str(t.name)).filter(Boolean),
      });
    }
  }
  gangs.sort((a, b) => a.name.localeCompare(b.name));
  const territories = (json.available_territories || []).map((t) => ({
    id: str(t.id), name: str(t.name), ownerGangId: str(t.owning_gangs?.[0]?.id ?? t.gang_id ?? ''),
  }));
  const phases = inferPhases(json.battle_logs || []);
  // Challenges not played yet; participants carry the attacker/defender roles.
  const challenges = (json.battle_logs || []).filter((l) => String(l.status ?? '').startsWith('challenge')).map((l) => {
    let participants = l.participants;
    if (typeof participants === 'string') {
      try { participants = JSON.parse(participants); } catch { participants = []; }
    }
    return {
      id: str(l.id),
      status: str(l.status),
      scenario: str(l.scenario_name || l.scenario),
      cycle: Number.isInteger(l.cycle) ? l.cycle : null,
      territory: l.territory_name ? { id: str(l.campaign_territory_id), name: str(l.territory_name) } : null,
      participants: (participants || []).map((p) => ({ role: str(p.role), gangId: str(p.gang_id) })).filter((p) => p.gangId),
      date: str(l.created_at).slice(0, 10),
      phase: phases.get(l) ?? null,
    };
  });
  return { id: str(json.campaign?.id), name: str(json.campaign?.campaign_name), gangs, territories, challenges };
}

const UNAVAILABLE = ['killed', 'retired', 'enslaved', 'recovery', 'captured', 'starved'];

// The API does not say who owns a Pet (only the owner's wargear lists the
// Pet's type, one request per fighter). Mundamanager lists Pets right after
// their owner, so the owner is taken to be the closest non-Pet fighter before
// it; the user can change it.
function assignPetOwners(fighters) {
  let owner = null;
  for (const f of fighters) {
    if (f.subtypes.includes('Pet')) f.owner = owner;
    else owner = f.id;
  }
  return fighters;
}

export function normaliseGang(json) {
  if (!json?.gang || !Array.isArray(json.fighters)) throw new Error('This is not Mundamanager gang data.');
  return {
    id: str(json.gang.id),
    name: str(json.gang.name),
    type: str(json.gang.type),
    fighters: assignPetOwners(json.fighters.map((f) => ({
      id: str(f.id),
      name: str(f.name),
      type: str(f.type),
      subtypes: (Array.isArray(f.subtypes) ? f.subtypes : []).map((x) => str(x?.name ?? x)).filter(Boolean),
      isVehicle: Boolean(f.is_vehicle),
      unavailable: UNAVAILABLE.filter((flag) => f[flag] === true), // reasons the fighter cannot take part in this battle
    }))),
  };
}

// The API has no campaign phase, only each battle's cycle. The phase is
// inferred from the cycles in date order (Core campaign: Occupation, Downtime
// without battles, Takeover):
//   - cycles counted per phase: a drop in the cycle number starts the next
//     phase with battles (Occupation -> Takeover);
//   - cycles counted across the campaign: a cycle above 3 without a drop
//     means 1-3 Occupation, 4 Downtime, 5-7 Takeover.
// Returns a Map from battle log to { phase, cycle, reason }.
// The API has no campaign phase, only each battle's cycle. Campaigns are
// expected to number cycles across the whole campaign in Mundamanager
// (Core campaign: 1-3 Occupation, 4 Downtime, 5-7 Takeover cycles 1-3), so a
// cycle above 3 gives the phase directly. Campaigns that count cycles per
// phase instead are still recognised while no cycle is above 3: a drop in
// the cycle number (in date order) starts the next phase with battles
// (Occupation -> Takeover, Downtime has none).
// Returns a Map from battle log to { phase, cycle, reason }.
export function inferPhases(logs) {
  const sorted = [...logs].filter((l) => Number.isInteger(l.cycle))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const out = new Map();
  const campaignWide = sorted.some((l) => l.cycle > 3);
  let restarts = 0;
  let prev = 0;
  for (const l of sorted) {
    if (campaignWide) {
      const phase = l.cycle <= 3 ? 'occupation' : l.cycle === 4 ? 'downtime' : 'takeover';
      const cycle = l.cycle <= 3 ? l.cycle : l.cycle === 4 ? 1 : l.cycle - 4;
      out.set(l, { phase, cycle, reason: `campaign cycle ${l.cycle} is ${phase} cycle ${cycle}` });
      continue;
    }
    if (l.cycle < prev) restarts++;
    prev = l.cycle;
    out.set(l, restarts === 0
      ? { phase: 'occupation', cycle: l.cycle, reason: `campaign cycle ${l.cycle}, no cycle above 3 yet` }
      : { phase: 'takeover', cycle: l.cycle, reason: 'the cycle count restarted after the Occupation battles' });
  }
  return out;
}

// ---- public API -----------------------------------------------------------

// ---- saved campaigns ------------------------------------------------------

const CAMPAIGNS_KEY = 'nbr.campaigns';

const readCampaigns = () => {
  try {
    return JSON.parse(localStorage.getItem(CAMPAIGNS_KEY)) || {};
  } catch {
    return {};
  }
};

// Saved campaigns, most recently loaded first: [{ id, name, gangs, at }].
export const savedCampaigns = () => Object.values(readCampaigns()).sort((a, b) => b.at - a.at);
export const savedCampaign = (id) => readCampaigns()[id] ?? null;

export function saveCampaign(campaign) {
  const all = readCampaigns();
  const saved = { ...campaign, at: Date.now() };
  all[campaign.id] = saved;
  localStorage.setItem(CAMPAIGNS_KEY, JSON.stringify(all));
  return saved;
}

export function forgetCampaign(id) {
  const all = readCampaigns();
  delete all[id];
  localStorage.setItem(CAMPAIGNS_KEY, JSON.stringify(all));
}

// A saved campaign is used as is unless `force` is set.
export async function fetchCampaign(campaignId, { force = false, onWait } = {}) {
  if (!force) {
    const saved = savedCampaign(campaignId);
    if (saved) return saved;
  }
  const campaign = normaliseCampaign(await getJson(campaignDataUrl(campaignId), { force: true, store: false, onWait }));
  campaign.id ||= campaignId;
  return saveCampaign(campaign);
}

export async function fetchGang(gangId, opts) {
  return normaliseGang(await getJson(gangDataUrl(gangId), opts));
}
