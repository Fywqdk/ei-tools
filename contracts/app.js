/* Missing Contracts – logic ported from wasmegg-carpet/egg (past-contracts, eicoop), MIT licence; see README.md and LICENSE-wasmegg in the repository. */
'use strict';

const CLIENT_VERSION = 72;
const APP_VERSION = '1.35.7';
const APP_BUILD = '111343';
const PLATFORM_STRING = 'IOS';
const PLATFORM_IOS = 1;
const DAY = 86400;
const ORIGINAL_VALID = 21 * DAY; // from past-contracts/contracts.ts
const LEGGACY_VALID = 7 * DAY;

const RT = { CASH: 1, GOLD: 2, SOUL_EGGS: 3, PE: 4, EPIC: 5, PIGGY_FILL: 6, PIGGY_MULT: 7, PIGGY_LVL: 8, BOOST: 9,
  BOOST_TOKEN: 10, ARTIFACT: 11, ARTIFACT_CASE: 12, CHICKEN: 13, SHELL_SCRIPT: 14, VIRTUE_GEM: 15 };
const GRADES = { 1: 'C', 2: 'B', 3: 'A', 4: 'AA', 5: 'AAA' };

const EPIC_NAMES = { hold_to_hatch: 'Hold to Hatch', epic_hatchery: 'Epic Hatchery', epic_internal_incubators: 'Epic Int. Hatcheries',
  video_doubler_time: 'Video Doubler Time', epic_clucking: 'Epic Clucking', epic_multiplier: 'Epic Multiplier',
  cheaper_contractors: 'Cheaper Contractors', bust_unions: 'Bust Unions', cheaper_research: 'Lab Upgrade',
  silo_capacity: 'Silo Capacity', int_hatch_sharing: 'Internal Hatchery Sharing', int_hatch_calm: 'Internal Hatchery Calm',
  accounting_tricks: 'Accounting Tricks', soul_eggs: 'Soul Food', prestige_bonus: 'Prestige Bonus', drone_rewards: 'Drone Rewards',
  epic_egg_laying: 'Epic Comfy Nests', transportation_lobbyist: 'Transportation Lobbyists', prophecy_bonus: 'Prophecy Bonus',
  hold_to_research: 'Hold to Research', afx_mission_time: 'FTL Drive Upgrades' };
const BOOST_NAMES = { jimbos_blue: "Jimbo's excellent (2x 1h)", jimbos_blue_v2: "Jimbo's excellent (3x 20m)", jimbos_blue_big: "Jimbo's excellent (3x 4h)",
  jimbos_purple: "Jimbo's premium (10x 30m)", jimbos_purple_v2: "Jimbo's premium (10x 15m)", jimbos_purple_big: "Jimbo's premium (10x 3h)",
  jimbos_orange: "Jimbo's best (50x 10m)", jimbos_orange_big: "Jimbo's best (50x 2h)", subsidy_application: 'Subsidy application',
  blank_check: 'Blank check', money_printer: 'Money printer', tachyon_prism_blue: 'Tachyon prism (10x 30m)',
  tachyon_prism_blue_v2: 'Tachyon prism (10x 10m)', tachyon_prism_blue_big: 'Large tachyon prism (10x 4h)',
  tachyon_prism_purple: 'Powerful tachyon prism (100x 20m)', tachyon_prism_purple_v2: 'Powerful tachyon prism (100x 10m)',
  tachyon_prism_purple_big: 'Epic tachyon prism (100x 2h)', tachyon_prism_orange: 'Legendary tachyon prism (1000x 10m)',
  tachyon_prism_orange_big: 'Supreme tachyon prism (1000x 1h)', soul_beacon_blue: 'Soul beacon (5x 1h)', soul_beacon_blue_v2: 'Soul beacon (5x 30m)',
  soul_beacon_purple: 'Epic soul beacon (50x 30m)', soul_beacon_purple_v2: 'Epic soul beacon (50x 20m)', soul_beacon_orange: 'Legendary soul beacon (500x 10m)',
  boost_beacon_blue: 'Boost beacon (2x 30m)', boost_beacon_purple: 'Epic boost beacon (10x 10m)', boost_beacon_blue_big: 'Large boost beacon (5x 1h)',
  boost_beacon_orange: 'Legendary boost beacon (50x 10m)', soul_mirror_blue: 'Soul mirror (10m)', soul_mirror_purple: 'Epic soul mirror (1h)',
  soul_mirror_orange: 'Legendary soul mirror (1d)', quantum_bulb: 'Quantum warming bulb', dilithium_bulb: 'Dilithium warming bulb' };

// Epic research: id -> [max level, golden eggs for the last level]. Reward levels beyond the max pay that price each
// (wiki, Contracts, "Reward Types"). The wiki only gives the total price; prices rise evenly per level, which gives the last one.
const EPIC_LAST_PRICE = { hold_to_hatch: [15, 500], epic_hatchery: [20, 1000], epic_internal_incubators: [20, 10000],
  video_doubler_time: [12, 5000], epic_clucking: [20, 10000], epic_multiplier: [100, 10000], cheaper_contractors: [10, 4000],
  bust_unions: [10, 4000], cheaper_research: [10, 8000], silo_capacity: [20, 2000], int_hatch_sharing: [10, 2500],
  int_hatch_calm: [20, 10000], accounting_tricks: [20, 10000], soul_eggs: [140, 5000], prestige_bonus: [20, 20000],
  drone_rewards: [20, 2000], epic_egg_laying: [20, 50000], transportation_lobbyist: [30, 5000], prophecy_bonus: [5, 1000000],
  hold_to_research: [20, 20000], afx_mission_time: [60, 200000], afx_mission_capacity: [10, 1000000] };

// Demo mode (?demo): shows a saved snapshot of one account instead of a lookup.
const DEMO = new URLSearchParams(location.search).has('demo');
const DATA_URL = { contracts: '../data/contracts.json', customEggs: '../data/customeggs.json', seasons: '../data/seasons.json' }; // served and cached by server.py
const DEMO_SNAPSHOT = 'demo-snapshot.json';

let ROOT = null;   // protobuf root
let CATALOG = null; // { byId: Map<id, {latest, offerings:[{start,end}]}> }

// ---------- protobuf helpers ----------
const b64ToBytes = s => Uint8Array.from(atob(s.trim()), c => c.charCodeAt(0));
function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const toObj = (T, msg) => T.toObject(msg, { longs: Number, enums: Number, defaults: false, arrays: true });

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function decode(typeName, b64, authenticated) {
  let bytes = b64ToBytes(b64);
  if (authenticated) {
    const wrap = toObj(ROOT.lookupType('ei.AuthenticatedMessage'), ROOT.lookupType('ei.AuthenticatedMessage').decode(bytes));
    if (!wrap.message) throw new Error('Empty response from the server.');
    bytes = wrap.compressed ? await inflate(wrap.message) : wrap.message;
  }
  const T = ROOT.lookupType(typeName);
  return toObj(T, T.decode(bytes));
}

function encode(typeName, obj) {
  const T = ROOT.lookupType(typeName);
  return bytesToB64(T.encode(T.fromObject(obj)).finish());
}

const basicRequestInfo = eid => ({ eiUserId: eid, clientVersion: CLIENT_VERSION, version: APP_VERSION, build: APP_BUILD, platform: PLATFORM_STRING });

async function api(endpoint, payloadB64) {
  const resp = await fetch('../api' + endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(payloadB64),
  });
  const text = await resp.text();
  if (!resp.ok) throw new Error(`${endpoint}: HTTP ${resp.status} ${text.slice(0, 200)}`);
  return text;
}

async function fetchBackup(eid) {
  const payload = encode('ei.EggIncFirstContactRequest', {
    rinfo: basicRequestInfo(''), eiUserId: eid, deviceId: 'missing-contracts', clientVersion: CLIENT_VERSION, platform: PLATFORM_IOS,
  });
  const resp = await decode('ei.EggIncFirstContactResponse', await api('/ei/bot_first_contact', payload), false);
  if (resp.errorCode || !resp.backup) throw new Error(resp.errorMessage || 'No backup found for this ID.');
  return resp.backup;
}

async function fetchArchive(eid) {
  const payload = encode('ei.BasicRequestInfo', basicRequestInfo(eid));
  return decode('ei.ContractsArchive', await api('/ei_ctx/get_contracts_archive', payload), true);
}

// ---------- active co-ops (as in wasmegg-carpet/egg eicoop) ----------
const COOP_TRACKER = 'https://eicoop-carpet.netlify.app';

async function fetchCoopStatus(eid, contractId, coopCode) {
  const payload = encode('ei.ContractCoopStatusRequest', {
    rinfo: basicRequestInfo(eid), contractIdentifier: contractId, coopIdentifier: coopCode, userId: eid,
    clientVersion: CLIENT_VERSION, clientTimestamp: Date.now() / 1000,
  });
  // /ei/coop_status_bot requires an approved bot ID; the regular endpoint works for members of the co-op.
  const text = await api('/ei/coop_status', payload);
  try { return await decode('ei.ContractCoopStatusResponse', text, true); }
  catch { return decode('ei.ContractCoopStatusResponse', text, false); }
}

// Expected completion time calculated as in eicoop (CoopStatus/ContractLeagueStatus):
// total rate = sum of contributionRate; "offline adjusted" adds each player's eggs
// since their last sync (at most 30 h), like the tracker's default view.
function coopEta(cs, goals) {
  const contributors = cs.contributors || [];
  const eggsPerHour = contributors.reduce((s, c) => s + (c.contributionRate || 0) * 3600, 0);
  const laid = cs.totalAmount || 0;
  const offline = contributors.reduce((s, c) => {
    const secs = -(c.farmInfo?.timestamp ?? 0);
    return s + (c.contributionRate || 0) * 3600 * Math.min(Math.max(secs, 0) / 3600, 30);
  }, 0);
  const target = goals[goals.length - 1]?.targetAmount || 0;
  const adjusted = Math.min(laid + offline, target);
  const remaining = cs.secondsRemaining ?? 0;
  const at = Date.now(); // when this status was measured
  if (cs.allGoalsAchieved || adjusted >= target) return { done: true, remaining, at };
  const eta = eggsPerHour > 0 ? ((target - adjusted) / eggsPerHour) * 3600 : Infinity;
  return { done: false, eta, remaining, onTrack: remaining > 0 && eta <= remaining, expired: remaining <= 0, at };
}

async function loadCoops(eid, active, grade) {
  const out = new Map();
  await Promise.all(active.map(async lc => {
    const id = lc.contract?.identifier ?? lc.contractIdentifier;
    const code = lc.coopIdentifier;
    if (!id) return;
    const info = { url: code ? `${COOP_TRACKER}/${encodeURIComponent(id)}/${encodeURIComponent(code)}/` : null, code };
    out.set(id, info);
    if (!code) return;
    try {
      const cs = await fetchCoopStatus(eid, id, code);
      if (cs.responseStatus && cs.responseStatus !== 0) throw new Error(`status ${cs.responseStatus}`);
      const goals = goalsFor(lc.contract || CATALOG.byId.get(id)?.latest || {}, cs.grade || lc.grade || grade);
      if (goals.length) info.status = coopEta(cs, goals);
    } catch (err) { console.warn(`coop_status ${id}/${code}:`, err); }
  }));
  return out;
}

// ---------- contract catalogue (as in past-contracts/contracts.ts) ----------
async function loadCatalog() {
  const raw = await (await fetch(DATA_URL.contracts)).json();
  const T = ROOT.lookupType('ei.Contract');
  const list = raw.filter(c => c.proto).map(c => toObj(T, T.decode(b64ToBytes(c.proto))))
    .filter(c => c.identifier && !c.debug)
    .sort((a, b) => a.expirationTime - b.expirationTime);
  const byId = new Map();
  for (const c of list) {
    let e = byId.get(c.identifier);
    const first = !e;
    if (!e) byId.set(c.identifier, (e = { latest: c, offerings: [] }));
    const start = c.startTime || c.expirationTime - (first ? ORIGINAL_VALID : LEGGACY_VALID);
    e.offerings.push({ start, end: c.expirationTime });
    e.latest = c;
  }
  return { byId };
}

function goalsFor(contract, grade) {
  if (contract.gradeSpecs?.length) {
    const g = contract.gradeSpecs[(grade > 0 ? grade : 1) - 1]?.goals;
    if (g?.length) return g;
  }
  if (contract.goalSets?.length) return contract.goalSets[0].goals; // elite
  return contract.goals || [];
}

// ---------- colleggtibles (as in wasmegg-carpet/egg lib/collegtibles.ts) ----------
// A colleggtible's tier is set by the largest farm reached on any contract with that
// custom egg: 10M, 100M, 1B and 10B chickens give tiers 1–4.
const FARM_SIZE_TIERS = [1e7, 1e8, 1e9, 1e10];
const FARM_SIZE_LABELS = ['10M', '100M', '1B', '10B'];
const DIMENSION_NAMES = { 1: 'Earnings', 2: 'Away earnings', 3: 'Internal hatchery rate', 4: 'Egg laying rate',
  5: 'Shipping capacity', 6: 'Hab capacity', 7: 'Vehicle cost', 8: 'Hab cost', 9: 'Research cost' };
let CUSTOM_EGGS = null; // Map<eggId, { name, effect, values: [t1..t4] }>

async function loadCustomEggs() {
  const raw = await (await fetch(DATA_URL.customEggs)).json();
  const T = ROOT.lookupType('ei.CustomEgg');
  const map = new Map();
  for (const b64 of raw) {
    const e = toObj(T, T.decode(b64ToBytes(b64)));
    if (!e.identifier || !e.buffs?.length) continue;
    map.set(e.identifier, { name: titleCase(e.name || e.identifier), effect: DIMENSION_NAMES[e.buffs[0].dimension] || '?', values: e.buffs.map(b => b.value) });
  }
  return map;
}

const tierFor = farm => FARM_SIZE_TIERS.findLastIndex(t => farm >= t) + 1; // 0–4
function buffText(effect, value) {
  const pct = Math.round((value - 1) * 1000) / 10;
  return `${effect} ${pct >= 0 ? '+' : '−'}${Math.abs(pct)}%`;
}
const customEggOf = id => CATALOG.byId.get(id)?.latest.customEggId;

// ---------- rotation model (Magma & Sudomeapizza's contract predictor, automated) ----------
// Magma's sheet predicts re-runs as weekly queues. With Magma's blessing the same rules
// are computed here straight from the contract list:
//  * Contracts without PE (incl. seasonal ones) return one per Wednesday, in the
//    order they were last seen.
//  * PE contracts return on Fridays in two queues – one for contracts whose last run
//    was Ultra, one for those that weren't – one from each queue per week. A queue
//    keeps its spacing and its oldest contract takes the next free Friday. Ultra
//    alternates, so a contract that last ran as Ultra is expected back without it.
//  * Players without Ultra get an Ultra contract at its run after that: once it has
//    run as Ultra it joins the end of the other Friday queue.
//  * Contracts drop at 09:00 Pacific time on the slot day.
const WED = 3, FRI = 5;
const DROP_TZ = 'America/Los_Angeles', DROP_HOUR = 9;
let SCHEDULE = null; // Map<contractId, { date: sec, ultra: bool, plainDate?: sec }>
let PLAIN_SHIFT = null; // days from an Ultra run to the same contract's next non-Ultra run

const dayNum = sec => Math.floor(sec / DAY);
const weekday = d => new Date(d * DAY * 1000).getUTCDay();
const onOrAfter = (d, wd) => d + ((wd - weekday(d) + 7) % 7); // first day >= d on weekday wd
const ptDateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: DROP_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const ptHourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: DROP_TZ, hour: 'numeric', hourCycle: 'h23' });
const ptDay = sec => dayNum(Date.parse(ptDateFmt.format(new Date(sec * 1000))) / 1000); // calendar day in Pacific time
// 09:00 Pacific on day d (16:00 UTC in summer time, 17:00 UTC in winter)
const slotTime = d => { const t = d * DAY + 16 * 3600; return t + (DROP_HOUR - +ptHourFmt.format(new Date(t * 1000))) * 3600; };
const plainAfter = ultraDay => PLAIN_SHIFT == null ? null : slotTime(onOrAfter(ultraDay + PLAIN_SHIFT, FRI));
const hasPE = c => [...(c.gradeSpecs || []).flatMap(g => g.goals || []), ...(c.goals || []),
  ...(c.goalSets || []).flatMap(s => s.goals || [])].some(g => g.rewardType === RT.PE);

function buildSchedule(catalog, nowSec) {
  const today = ptDay(nowSec);
  const all = [...catalog.byId].map(([id, e]) => ({
    id, pe: hasPE(e.latest), ultra: !!e.latest.ccOnly, seen: dayNum(e.offerings.at(-1).start) }));
  const out = new Map();
  // first free slot: on/after today and after the latest release on that weekday
  const firstSlot = (q, wd) => {
    const runs = q.filter(r => weekday(r.seen) === wd).map(r => r.seen);
    return onOrAfter(Math.max(today, runs.length ? Math.max(...runs) + 1 : today), wd);
  };
  const bySeen = (a, b) => a.seen - b.seen || (a.id < b.id ? -1 : 1);

  const plain = all.filter(r => !r.pe).sort(bySeen);
  let d = firstSlot(plain, WED);
  for (const r of plain) { out.set(r.id, { date: slotTime(d), ultra: false }); d += 7; }

  PLAIN_SHIFT = null;
  for (const lastUltra of [true, false]) { // the non-Ultra queue first: its spacing sets PLAIN_SHIFT
    const q = all.filter(r => r.pe && r.ultra === lastUltra).sort(bySeen);
    if (!q.length) continue;
    const shift = firstSlot(q, FRI) - q[0].seen;
    if (lastUltra) PLAIN_SHIFT = shift;
    for (const r of q) {
      const day = onOrAfter(r.seen + shift, FRI);
      out.set(r.id, lastUltra ? { date: slotTime(day), ultra: false } : { date: slotTime(day), ultra: true, plainDate: plainAfter(day) });
    }
  }
  return out;
}

// ---------- prediction ----------
function predict(entry, nowSec) {
  const offs = entry.offerings;
  const last = offs[offs.length - 1];
  // a live or announced Ultra run: players without Ultra get it at the run after
  const ultraNote = d => { const p = plainAfter(ptDay(d)); return { plainDate: p, note: p ? ` · Ultra only – without Ultra ~${fmtDate(p)}` : ' · Ultra only' }; };
  if (last.end > nowSec && last.start <= nowSec) {
    const u = entry.latest.ccOnly ? ultraNote(last.start) : { note: '' };
    return { status: 'now', date: last.end, ultra: !!entry.latest.ccOnly, plainDate: u.plainDate, text: `Available now – expires on this date${u.note}` };
  }
  if (last.start > nowSec) {
    const u = entry.latest.ccOnly ? ultraNote(last.start) : { note: '' };
    return { status: 'soon', date: last.start, ultra: !!entry.latest.ccOnly, plainDate: u.plainDate, text: `Announced${u.note}` };
  }
  const s = SCHEDULE?.get(entry.latest.identifier);
  if (!s) return { status: 'unknown', date: null, text: 'No estimate' };
  const queue = hasPE(entry.latest) ? 'PE rotation, Fridays' : 'Rotation, Wednesdays';
  const ultra = s.ultra ? ` · expected as Ultra${s.plainDate ? ` – without Ultra ~${fmtDate(s.plainDate)}` : ''}` : '';
  // the slot has passed but the contract list doesn't show the release yet
  const late = s.date <= nowSec ? ' · should be out now – the contract list isn’t updated yet' : '';
  return { status: 'predicted', date: s.date, ultra: s.ultra, plainDate: s.plainDate, text: `${queue}${ultra}${late}` };
}

// ---------- contract seasons (as in wasmegg-carpet/egg lib/contract_seasons.ts) ----------
// Since Winter 2025 the season's contracts hold no PE; instead the season gives one at a set contract score (CS), which
// depends on the grade the player started the season in. It can still be earned later, when the contracts return.
const SEASON_CONTRACTS = 13; // one a week
let SEASONS = new Map(); // id -> { id, name, start, goals: Map<grade, { cxp, amount }> }, oldest first

async function loadSeasons() {
  const raw = await (await fetch(DATA_URL.seasons)).json();
  const T = ROOT.lookupType('ei.ContractSeasonInfo');
  return new Map(raw.map(s => toObj(T, T.decode(b64ToBytes(s.proto)))).filter(s => s.id).sort((a, b) => a.startTime - b.startTime).map(s => {
    const goals = new Map();
    for (const g of s.gradeGoals || []) {
      const goal = (g.goals || []).find(x => x.rewardType === RT.PE);
      if (goal) goals.set(g.grade, { cxp: goal.cxp || 0, amount: goal.rewardAmount || 0 });
    }
    return [s.id, { id: s.id, name: s.name || s.id, start: s.startTime || 0, goals }];
  }));
}

// Score per season: Map<season id, { grade, score, given }>, or null if no contract has a score. The game's backup no
// longer holds the season totals (lastCpi), so they are added up from the contracts: the best score of each, and the
// grade of the first one played, which sets the season's goals. The game's own numbers are used if they are there.
function seasonScores(contracts, official) {
  if (official?.length) return new Map(official.map(s => [s.seasonId, { grade: s.startingGrade, score: s.totalCxp, given: s.cxpLastRewardGiven }]));
  const best = new Map(); // contract id -> its best score
  const out = new Map();
  for (const lc of contracts) {
    const id = lc.contract?.identifier ?? lc.contractIdentifier, cxp = lc.evaluation?.cxp;
    const season = lc.contract?.seasonId || CATALOG.byId.get(id)?.latest.seasonId;
    if (!(cxp > 0)) continue;
    const before = best.get(id) || 0;
    best.set(id, Math.max(before, cxp));
    if (!season) continue;
    const s = out.get(season) || { score: 0, first: Infinity };
    s.score += best.get(id) - before;
    const at = lc.timeAccepted || Infinity, grade = lc.grade || lc.evaluation.grade;
    if (grade && (!s.grade || at < s.first)) { s.grade = grade; s.first = at; }
    out.set(season, s);
  }
  return best.size ? out : null;
}

// The player's standing in every season with a PE, newest first, or null if the scores are unknown (the demo).
// t and tFree: when the PE is expected with and without Ultra, if the player plays the season's contracts as they
// come and scores as usual (typicalCS) on each; null if the contracts left aren't enough.
function seasonStatus(state, now) {
  if (!state.seasons) return null;
  const out = [];
  for (const s of SEASONS.values()) {
    if (!s.goals.size || s.start > now) continue;
    const own = state.seasons.get(s.id) || {}, goal = s.goals.get(own.grade || state.detectedGrade);
    if (!goal) continue;
    const score = own.score || 0, contracts = [...CATALOG.byId].filter(([, e]) => e.latest.seasonId === s.id);
    const row = { id: s.id, name: s.name, goal, score, played: contracts.filter(([id]) => state.scored.has(id)).length,
      earned: (own.given ?? score) >= goal.cxp, reached: score >= goal.cxp, t: null, tFree: null };
    out.push(row);
    if (row.earned) continue;
    if (row.reached) { row.t = row.tFree = now; continue; }
    const runs = contracts.filter(([id]) => !state.scored.has(id)).map(([id, e]) => {
      const p = predict(e, now);
      const t = state.coops.has(id) || p.status === 'now' ? now : p.date ? Math.max(p.date, now) : Infinity;
      return { t, tFree: !p.ultra ? t : p.plainDate ? Math.max(p.plainDate, now) : Infinity };
    });
    for (let i = contracts.length; i < SEASON_CONTRACTS; i++) { // the current season's coming contracts
      const t = s.start + i * 7 * DAY;
      if (t > now) runs.push({ t, tFree: t });
    }
    row.left = runs.length;
    row.need = state.typicalCS ? Math.ceil((goal.cxp - score) / state.typicalCS) : Infinity;
    for (const k of ['t', 'tFree']) {
      const t = runs.map(r => r[k]).sort((a, b) => a - b)[row.need - 1];
      row[k] = isFinite(t) ? t : null;
    }
  }
  return out.reverse();
}

// ---------- analysis ----------
function analyze(backup, archive) {
  const active = backup.contracts?.contracts || [];
  const past = archive?.archive || backup.contracts?.archive || [];
  const played = new Map();
  for (const lc of [...past, ...active]) {
    const id = lc.contract?.identifier ?? lc.contractIdentifier;
    if (!id) continue;
    const prev = played.get(id);
    if (!prev || (lc.numGoalsAchieved || 0) >= (prev.numGoalsAchieved || 0)) played.set(id, lc);
  }
  const graded = past.filter(c => c.grade).sort((a, b) => (b.timeAccepted || 0) - (a.timeAccepted || 0));
  const detectedGrade = graded[0]?.grade || 5;
  const running = active.filter(lc => lc.accepted && !lc.cancelled);
  const eggFarm = new Map(); // custom egg id -> largest farm reached
  for (const lc of [...past, ...active]) {
    const id = lc.contract?.identifier ?? lc.contractIdentifier;
    const egg = lc.contract?.customEggId || (id && customEggOf(id));
    if (egg) eggFarm.set(egg, Math.max(eggFarm.get(egg) || 0, lc.maxFarmSizeReached || 0));
  }
  const g = backup.game || {};
  const currentPE = g.eggsOfProphecy != null ? (g.eggsOfProphecy || 0) + (g.unclaimedEggsOfProphecy || 0) : null;
  const epic = g.epicResearch ? new Map(g.epicResearch.map(r => [r.id, r.level || 0])) : null;
  const seasons = seasonScores([...past, ...active], backup.contracts?.lastCpi?.seasonProgress);
  const evaluated = past.filter(lc => lc.evaluation?.cxp > 0).sort((a, b) => (b.timeAccepted || 0) - (a.timeAccepted || 0));
  const scored = new Set(evaluated.map(lc => lc.contract?.identifier ?? lc.contractIdentifier));
  const recent = evaluated.slice(0, 20).map(lc => lc.evaluation.cxp).sort((a, b) => a - b);
  const typicalCS = recent[Math.floor(recent.length / 2)] || 0; // median
  return { played, detectedGrade, name: backup.userName, active: running, coops: new Map(), eggFarm, currentPE, epic, seasons, scored, typicalCS };
}

function colleggtibleFor(c, state) {
  const def = c.customEggId && CUSTOM_EGGS?.get(c.customEggId);
  if (!def) return null;
  const tier = tierFor(state.eggFarm.get(c.customEggId) || 0);
  return { ...def, id: c.customEggId, tier, maxed: tier >= FARM_SIZE_TIERS.length };
}

function buildRows(state, grade) {
  const now = Date.now() / 1000;
  const rows = [];
  for (const [id, entry] of CATALOG.byId) {
    const c = entry.latest;
    const goals = goalsFor(c, grade);
    if (!goals.length) continue;
    const lc = state.played.get(id);
    const done = lc ? lc.numGoalsAchieved || 0 : 0;
    if (lc && done >= goals.length) continue;
    rows.push({
      id, contract: c, kind: lc ? 'incomplete' : 'never', coop: state.coops.get(id) || null, cegg: colleggtibleFor(c, state),
      done, goals, missingGoals: goals.slice(done),
      prediction: predict(entry, now), offerings: entry.offerings.length,
    });
  }
  return rows;
}

// ---------- formatting ----------
const UNITS = ['', 'K', 'M', 'B', 'T', 'q', 'Q', 's', 'S', 'o', 'N', 'd', 'U', 'D', 'Td', 'qd', 'Qd', 'sd', 'Sd', 'Od', 'Nd'];
function fmt(v) {
  if (!isFinite(v)) return String(v);
  if (Math.abs(v) < 1000) return String(Math.round(v * 100) / 100);
  const i = Math.min(Math.floor(Math.log10(Math.abs(v)) / 3), UNITS.length - 1);
  return (v / 10 ** (i * 3)).toFixed(3).replace(/\.?0+$/, '') + UNITS[i];
}
const titleCase = s => s.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, m => m.toUpperCase());
function rewardText(g) {
  const sub = g.rewardSubType || '';
  const amt = g.rewardAmount ?? 0;
  switch (g.rewardType) {
    case RT.GOLD: return `${fmt(amt)} Golden eggs`;
    case RT.SOUL_EGGS: return `${fmt(amt)} Soul eggs`;
    case RT.PE: return `${fmt(amt)} Egg of Prophecy`;
    case RT.EPIC: return `${fmt(amt)}× ${EPIC_NAMES[sub] || sub}`;
    case RT.PIGGY_FILL: return `Piggy +${fmt(amt)}`;
    case RT.PIGGY_MULT: return `Piggy ×${fmt(amt)}`;
    case RT.PIGGY_LVL: return `Piggy level +${fmt(amt)}`;
    case RT.BOOST: return `${fmt(amt)}× ${BOOST_NAMES[sub] || sub}`;
    case RT.BOOST_TOKEN: return `${fmt(amt)} Boost token`;
    case RT.ARTIFACT_CASE: return `${fmt(amt)}× Artifact case`;
    case RT.ARTIFACT: return `${fmt(amt)}× Artifact ${sub}`;
    case RT.SHELL_SCRIPT: return `${fmt(amt)} Tickets`;
    case RT.VIRTUE_GEM: return `${fmt(amt)} Virtue gem`;
    case RT.CASH: return `${fmt(amt)} Cash`;
    default: return `${fmt(amt)} ${sub || 'Unknown'}`;
  }
}
// Golden eggs for `amount` reward levels of an epic research: only the levels beyond the max count.
// Without known levels (the demo), everything counts as maxed.
function epicGold(sub, amount) {
  const [max, price] = Object.hasOwn(EPIC_LAST_PRICE, sub) ? EPIC_LAST_PRICE[sub] : [0, 0];
  const left = STATE.epic ? Math.max(0, max - (STATE.epic.get(sub) || 0)) : 0;
  return Math.max(0, amount - left) * price;
}
// What the summary tiles don't spell out: which boosts and epic research, and rarer rewards, added up per kind.
const TILE_TYPES = [RT.GOLD, RT.PE, RT.ARTIFACT_CASE, RT.SHELL_SCRIPT, RT.PIGGY_FILL, RT.PIGGY_LVL]; // have their own tile
const OTHER_GROUPS = [['Boosts', [RT.BOOST]], ['Epic research', [RT.EPIC]], ['Other', null]];
function otherRewards(goals) {
  const kinds = new Map();
  for (const g of goals) {
    if (TILE_TYPES.includes(g.rewardType) || !g.rewardAmount) continue;
    const mult = g.rewardType === RT.PIGGY_MULT; // multipliers can't be added up, so count them instead
    const key = `${g.rewardType}|${g.rewardSubType || ''}|${mult ? g.rewardAmount : ''}`;
    const k = kinds.get(key) || { type: g.rewardType, sub: g.rewardSubType || '', amount: 0, mult: mult ? g.rewardAmount : 0 };
    k.amount += mult ? 1 : g.rewardAmount;
    kinds.set(key, k);
  }
  const listed = OTHER_GROUPS.flatMap(([, types]) => types || []);
  return OTHER_GROUPS.map(([label, types]) => [label, [...kinds.values()].filter(k => (types ? types.includes(k.type) : !listed.includes(k.type)))
    .sort((a, b) => b.amount - a.amount)]).filter(([, list]) => list.length);
}
function otherName({ type, sub, mult }) {
  switch (type) {
    case RT.BOOST: return BOOST_NAMES[sub] || sub;
    case RT.EPIC: return EPIC_NAMES[sub] || sub;
    case RT.SOUL_EGGS: return 'Soul eggs';
    case RT.PIGGY_MULT: return `Piggy ×${fmt(mult)}`;
    case RT.BOOST_TOKEN: return 'Boost tokens';
    case RT.ARTIFACT: return `Artifact ${sub}`;
    case RT.VIRTUE_GEM: return 'Virtue gems';
    case RT.CASH: return 'Cash';
    default: return sub || 'Unknown';
  }
}
// Egg icons from the asset host used by Wasmegg-Carpet (lib/eggs.ts eggIconPath / lib/utils.ts iconURL).
const EGG_ICON_HOST = 'https://eggincassets.pages.dev/64/egginc/';
const EGG_ICON_FALLBACK = EGG_ICON_HOST + 'egg_unknown.png';
const EGG_ICON_EXCEPTIONS = { MEDICAL: 'medical2', IMMORTALITY: 'crispr', NEBULA: 'vision' };
function eggIcon(c) {
  if (c.customEggId) return `${EGG_ICON_HOST}egg_${c.customEggId.replace(/[-_]/g, '')}.png`;
  const name = ROOT.lookupEnum('ei.Egg').valuesById[c.egg];
  if (!name) return EGG_ICON_FALLBACK;
  return `${EGG_ICON_HOST}egg_${EGG_ICON_EXCEPTIONS[name] || name.toLowerCase().replace(/_/g, '')}.png`;
}
const eggName = (c) => c.customEggId ? titleCase(c.customEggId) : (ROOT.lookupEnum('ei.Egg').valuesById[c.egg] ? titleCase(ROOT.lookupEnum('ei.Egg').valuesById[c.egg]) : '?');
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDate = s => (s ? dateFmt.format(new Date(s * 1000)) : '–');
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// ---------- UI ----------
const $ = sel => document.querySelector(sel);
let STATE = null;
const STATUS_ORDER = { now: 0, soon: 1, overdue: 2, predicted: 3, unknown: 4 };

function render() {
  if (!STATE) return;
  const grade = Number($('#grade').value);
  const showNever = $('#f-never').checked, showInc = $('#f-incomplete').checked;
  const peOnly = $('#f-pe').checked;
  const allRows = buildRows(STATE, grade);
  const seasons = seasonStatus(STATE, Date.now() / 1000);
  renderPEChart(allRows, seasons);
  renderSeasons(seasons);
  const openSeasons = new Set((seasons || []).filter(s => !s.earned).map(s => s.id));
  let rows = allRows.filter(r => (r.kind === 'never' ? showNever : showInc));
  if (peOnly) rows = rows.filter(r => r.missingGoals.some(g => g.rewardType === RT.PE));
  const ceggFilter = $('#f-cegg')?.value || 'all';
  if (ceggFilter === 'any') rows = rows.filter(r => r.cegg);
  if (ceggFilter === 'notmax') rows = rows.filter(r => r.cegg && !r.cegg.maxed);
  const seasonFilter = $('#f-season').value;
  if (seasonFilter === 'open') rows = rows.filter(r => openSeasons.has(r.contract.seasonId));
  else if (seasonFilter !== 'all') rows = rows.filter(r => r.contract.seasonId === seasonFilter);
  const sort = $('#sort').value;
  rows.sort((a, b) => {
    if (sort === 'pe') return pe(b) - pe(a);
    if (sort === 'name') return a.contract.name.localeCompare(b.contract.name);
    if (!!a.coop !== !!b.coop) return a.coop ? -1 : 1; // active co-ops first
    const sa = STATUS_ORDER[a.prediction.status], sb = STATUS_ORDER[b.prediction.status];
    return sa - sb || (a.prediction.date ?? Infinity) - (b.prediction.date ?? Infinity);
  });

  const goals = rows.flatMap(r => r.missingGoals);
  const other = otherRewards(goals);
  const epicGE = other.flatMap(([, list]) => list).reduce((s, k) => s + (k.type === RT.EPIC ? epicGold(k.sub, k.amount) : 0), 0);
  const total = type => goals.reduce((s, g) => s + (g.rewardType === type ? g.rewardAmount || 0 : 0), 0);
  const tile = (type, label, extra = 0) => `<div class="stat"><b>${fmt(total(type) + extra)}</b><span>${label}</span></div>`;
  $('#summary').innerHTML = `
    <div class="stat"><b>${rows.length}</b><span>contracts missing</span></div>
    <div class="stat"><b>${rows.filter(r => r.kind === 'never').length}</b><span>never played</span></div>
    <div class="stat"><b>${rows.filter(r => r.kind === 'incomplete').length}</b><span>incomplete</span></div>
    ${tile(RT.PE, 'Eggs of Prophecy')}${tile(RT.GOLD, `Golden eggs${epicGE ? `, incl. ${fmt(epicGE)} ${STATE.epic ? 'from maxed epic research' : 'if epic research is maxed'}` : ''}`, epicGE)}
    <div class="stat" title="${esc(ceggSummaryTitle())}"><b>${ceggMaxedCount()}/${CUSTOM_EGGS?.size ?? 0}</b><span>colleggtibles maxed</span></div>
    ${tile(RT.BOOST, 'boosts')}${tile(RT.ARTIFACT_CASE, 'artifact cases')}${tile(RT.SHELL_SCRIPT, 'tickets')}
    ${tile(RT.EPIC, 'epic research levels')}${tile(RT.PIGGY_FILL, 'piggy bank eggs')}${tile(RT.PIGGY_LVL, 'piggy levels')}`;

  $('#other-rewards').hidden = !other.length;
  $('#other-list').innerHTML = other.map(([label, list]) =>
    `<dt>${label}</dt><dd>${list.map(k => `<span><b>${fmt(k.amount)}</b> ${esc(otherName(k))}${k.type === RT.EPIC && epicGold(k.sub, k.amount) ? ` <span class="sub">= ${fmt(epicGold(k.sub, k.amount))} golden eggs</span>` : ''}</span>`).join('')}</dd>`).join('');

  $('#rows').innerHTML = rows.map(r => {
    const c = r.contract, p = r.prediction;
    const coop = c.maxCoopSize > 1 ? `Co-op (${c.maxCoopSize})` : 'Solo';
    return `<tr>
      <td><div class="name"><img class="egg" src="${esc(eggIcon(c))}" alt="" title="${esc(eggName(c))}" width="28" height="28" loading="lazy">${esc(c.name)}${c.ccOnly ? ' <span class="tag" title="Latest release required Ultra">Last Ultra</span>' : ''}</div>
          <div class="sub">${esc(r.id)} · ${esc(eggName(c))} · ${coop}</div>${seasonTag(c.seasonId, seasons)}${r.cegg ? ceggTag(r.cegg) : ''}</td>
      <td><span class="tag ${r.kind}">${r.kind === 'never' ? 'Never played' : `${r.done}/${r.goals.length} goals`}</span>${r.coop ? coopTag(r.coop) : ''}</td>
      <td><ul class="rewards">${r.missingGoals.map(g => `<li class="${g.rewardType === RT.PE ? 'pe' : ''}">${esc(rewardText(g))}${STATE.epic && g.rewardType === RT.EPIC && epicGold(g.rewardSubType, g.rewardAmount) ? ` <span class="sub">= ${fmt(epicGold(g.rewardSubType, g.rewardAmount))} golden eggs</span>` : ''}</li>`).join('')}</ul></td>
      <td>${r.coop ? coopCell(r.coop) : `<div class="pred ${p.status}">${p.date ? fmtDate(p.date) : '–'}</div>
          <div class="sub">${esc(p.text)} · ${r.offerings}× released</div>`}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="4" class="empty">No missing contracts with the selected filters 🎉</td></tr>';
  $('#results').hidden = false;
}
// Dates far outside the calendar (a co-op that is hardly producing) would throw in format().
const fmtDateTime = ms => (Math.abs(ms) < 8.64e15 ? dateTimeFmt.format(ms) : '–');
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtDur = s => {
  const m = Math.round(s / 60), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`;
};
function ceggTag(e) {
  const next = e.maxed ? 'maxed' : `next tier at a ${FARM_SIZE_LABELS[e.tier]} farm (${buffText(e.effect, e.values[e.tier])})`;
  const have = e.tier ? `tier ${e.tier}/4 (${buffText(e.effect, e.values[e.tier - 1])})` : 'not started';
  return `<div><span class="tag cegg ${e.maxed ? 'maxed' : ''}" title="Colleggtible ${esc(e.name)}: ${esc(have)}; ${esc(next)}">`
    + `Colleggtible · ${esc(e.effect)} · ${e.maxed ? 'maxed ✓' : `${e.tier}/4`}</span></div>`;
}
function seasonTag(id, seasons) {
  if (!id) return '';
  const name = SEASONS.get(id)?.name || titleCase(id), s = seasons?.find(x => x.id === id);
  if (!s) return `<div><span class="tag season">${esc(name)}</span></div>`;
  return `<div><span class="tag season${s.earned ? '' : ' open'}" title="${esc(s.earned ? 'You have this season’s Egg of Prophecy' : `Counts towards this season’s Egg of Prophecy: ${fmt(s.score)} of ${fmt(s.goal.cxp)} CS`)}">`
    + `${esc(name)} · ${s.earned ? 'PE ✓' : 'PE missing'}</span></div>`;
}
function renderSeasons(seasons) {
  const sel = $('#f-season'), old = sel.value;
  const options = [['all', 'All contracts'], ...(seasons ? [['open', 'Season PE missing']] : []), ...[...SEASONS.values()].reverse().map(s => [s.id, s.name])];
  sel.innerHTML = options.map(([v, text]) => `<option value="${esc(v)}">${esc(text)}</option>`).join('');
  sel.value = options.some(([v]) => v === old) ? old : 'all';
  $('#seasons').hidden = DEMO && !seasons;
  if (!seasons?.length) {
    $('#season-head').textContent = 'Season Eggs of Prophecy';
    $('#season-list').innerHTML = `<p class="sub">${seasons ? 'The season list could not be loaded. Try again later.' : 'No contract scores in the data from the game, so the season status is unknown.'}</p>`;
    return;
  }
  const earned = seasons.filter(s => s.earned), open = seasons.filter(s => !s.earned);
  $('#season-head').textContent = `Season Eggs of Prophecy: ${earned.length} of ${seasons.length} earned`;
  $('#season-list').innerHTML = open.map(s => {
    const toGo = s.goal.cxp - s.score;
    const when = !s.t && !s.tFree ? null : s.t === s.tFree ? `expected ${fmtDate(s.t)}` : `expected ${s.t ? fmtDate(s.t) : '–'}, without Ultra ${s.tFree ? fmtDate(s.tFree) : '–'}`;
    const plan = s.reached ? 'Reached – collect it in the game'
      : !STATE.typicalCS ? `${fmt(toGo)} CS to go`
      : `${fmt(toGo)} CS to go, about ${s.need} contract${s.need === 1 ? '' : 's'} · ${when || (s.left ? `only ${s.left} left to play, so you also need higher scores or replays` : 'all played, so it takes replays with a higher score')}`;
    return `<div class="season-row"><b>${esc(s.name)}</b><span class="meter"><i style="width:${Math.min(100, 100 * s.score / s.goal.cxp).toFixed(1)}%"></i></span>
      <span>${fmt(s.score)} / ${fmt(s.goal.cxp)} CS</span><span class="sub">${s.played}/${SEASON_CONTRACTS} contracts played · ${plan}</span></div>`;
  }).join('') + (earned.length ? `<p class="sub">Earned: ${earned.map(s => esc(s.name)).join(', ')}</p>` : '')
    + (open.length && STATE.typicalCS ? `<p class="sub">Estimated from your usual score of ${fmt(STATE.typicalCS)} CS per contract (median of your latest 20), counting contracts you haven't played yet.</p>` : '')
    + '<p class="sub">Season scores are added up from your contracts and may differ slightly from the game.</p>';
}
function ceggMaxedCount() {
  if (!CUSTOM_EGGS || !STATE) return 0;
  return [...CUSTOM_EGGS.keys()].filter(id => tierFor(STATE.eggFarm.get(id) || 0) >= FARM_SIZE_TIERS.length).length;
}
function ceggSummaryTitle() {
  if (!CUSTOM_EGGS || !STATE) return '';
  return [...CUSTOM_EGGS].map(([id, d]) => `${d.name}: ${tierFor(STATE.eggFarm.get(id) || 0)}/4`).join('\n');
}
function coopTag(coop) {
  const label = coop.code ? `Active · ${esc(coop.code)}` : 'Active';
  return coop.url
    ? `<a class="tag active" href="${esc(coop.url)}" target="_blank" rel="noopener" title="Open in Wasmegg-Carpet's coop tracker">${label} ↗</a>`
    : `<span class="tag active">${label}</span>`;
}
function coopCell(coop) {
  const s = coop.status;
  const link = coop.url ? `<a href="${esc(coop.url)}" target="_blank" rel="noopener">Coop tracker ↗</a>` : 'Solo';
  if (!s) return `<div class="pred now">Active</div><div class="sub">Completion time unknown · ${link}</div>`;
  if (s.done) return `<div class="pred now">All goals reached</div><div class="sub">${link}</div>`;
  const at = s.at ?? Date.now();
  const ends = at + s.remaining * 1000;
  if (s.expired) return `<div class="pred overdue">Time has run out</div><div class="sub">${link}</div>`;
  if (!isFinite(s.eta)) return `<div class="pred overdue">No production</div><div class="sub">Expires ${fmtDateTime(ends)} · ${link}</div>`;
  if (s.eta > 365 * DAY) return `<div class="pred overdue">Too slow to finish</div><div class="sub">Expires ${fmtDateTime(ends)} · ${link}</div>`;
  const cls = s.onTrack ? 'now' : 'overdue';
  return `<div class="pred ${cls}">${fmtDateTime(at + s.eta * 1000)}</div>
    <div class="sub">Expected to finish in ${fmtDur(s.eta)} · ${s.onTrack ? 'on track' : `won't make it – expires ${fmtDateTime(ends)}`} · ${link}</div>`;
}
const pe = r => r.missingGoals.filter(g => g.rewardType === RT.PE).reduce((a, g) => a + g.rewardAmount, 0);

// ---------- expected PE chart ----------
// Each missing PE reward is counted on the day its contract is expected (an active
// co-op counts now). "Without Ultra" counts a contract expected as Ultra-only at its
// next non-Ultra run instead. A season's PE counts when enough of its contracts have returned. Events: { t, amount, all, free } – which lines they add to.
function peEvents(rows, seasons, nowSec) {
  const ev = [];
  for (const s of seasons || []) {
    const e = { amount: s.goal.amount, name: `${s.name} season` };
    if (s.t && s.t === s.tFree) ev.push({ ...e, t: s.t, all: true, free: true });
    else {
      if (s.t) ev.push({ ...e, t: s.t, all: true, free: false, name: `${e.name} (Ultra)` });
      if (s.tFree) ev.push({ ...e, t: s.tFree, all: false, free: true, name: `${e.name} (without Ultra)` });
    }
  }
  for (const r of rows) {
    const amount = pe(r);
    if (!amount) continue;
    const p = r.prediction, name = r.contract.name;
    let t;
    if (r.coop || p.status === 'now') t = nowSec;
    else if (p.date) t = Math.max(p.date, nowSec);
    else continue;
    if (!p.ultra) { ev.push({ t, amount, all: true, free: true, name }); continue; }
    ev.push({ t, amount, all: true, free: false, name: `${name} (Ultra)` });
    if (p.plainDate) ev.push({ t: Math.max(p.plainDate, nowSec), amount, all: false, free: true, name: `${name} (without Ultra)` });
  }
  return ev.sort((a, b) => a.t - b.t);
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit' });
const yearFmt = new Intl.DateTimeFormat('en-GB', { year: 'numeric' });

function renderPEChart(rows, seasons) {
  const box = $('#pe-chart');
  if (!box) return;
  const now = Date.now() / 1000;
  const ev = peEvents(rows, seasons, now);
  const base = STATE.currentPE ?? 0;
  const yLabel = STATE.currentPE != null ? 'Eggs of Prophecy' : 'PE gained';
  if (!ev.length) { box.innerHTML = `<h2>Expected ${yLabel}</h2><p class="empty">No missing PE at this grade 🎉</p>`; return; }

  // cumulative steps for both series
  const steps = [{ t: now, all: base, free: base, names: [] }];
  for (const e of ev) {
    const last = steps.at(-1);
    const s = (Math.abs(e.t - last.t) < DAY / 2 && last.names.length) ? last : (steps.push({ t: e.t, all: last.all, free: last.free, names: [] }), steps.at(-1));
    if (e.all) s.all += e.amount;
    if (e.free) s.free += e.amount;
    s.names.push(`${e.name} +${e.amount}`);
  }
  const end = steps.at(-1);

  const W = 520, H = 230, M = { l: 40, r: 92, t: 12, b: 26 };
  const t0 = now, t1 = Math.max(end.t, now + 30 * DAY) + 14 * DAY;
  const yMin = base, yMax = end.all;
  const x = t => M.l + (t - t0) / (t1 - t0) * (W - M.l - M.r);
  const niceStep = span => { const raw = span / 4, p = 10 ** Math.floor(Math.log10(raw || 1)); return [1, 2, 5, 10].map(m => m * p).find(s => s >= raw) || p * 10; };
  const yStep = niceStep(yMax - yMin);
  const yLo = Math.floor(yMin / yStep) * yStep, yHi = Math.max(Math.ceil(yMax / yStep) * yStep, yLo + yStep);
  const y = v => M.t + (1 - (v - yLo) / (yHi - yLo)) * (H - M.t - M.b);
  const path = key => steps.map((s, i) => (i ? `H${x(s.t).toFixed(1)}V${y(s[key]).toFixed(1)}` : `M${x(s.t).toFixed(1)},${y(s[key]).toFixed(1)}`)).join('') + `H${x(t1).toFixed(1)}`;

  // x ticks: month starts, thinned to at most 6
  const ticks = [];
  const d0 = new Date(t0 * 1000), spanMonths = (t1 - t0) / (30.4 * DAY);
  const every = spanMonths > 30 ? 12 : spanMonths > 15 ? 6 : spanMonths > 7 ? 3 : 1;
  for (let m = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1)); m / 1000 < t1; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1)))
    if (m.getUTCMonth() % every === 0) ticks.push(m / 1000);
  const tickLabel = t => (every === 12 ? yearFmt : monthFmt).format(new Date(t * 1000));

  // direct labels at the right edge, nudged apart if they collide
  let ya = y(end.all), yf = y(end.free);
  if (Math.abs(ya - yf) < 14) { const mid = (ya + yf) / 2; ya = mid - 7; yf = mid + 7; }

  const yTicks = []; for (let v = yLo; v <= yHi + 1e-9; v += yStep) yTicks.push(v);
  box.innerHTML = `
    <div class="chart-head"><h2>Expected ${yLabel}</h2>
      <div class="legend"><span><i class="sw s1"></i>With Ultra</span><span><i class="sw s2"></i>Without Ultra</span></div></div>
    <div class="chart-body">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Expected ${yLabel} over time: ${fmt(end.all)} with Ultra and ${fmt(end.free)} without Ultra by ${fmtDate(end.t)}">
      <g class="grid">${yTicks.map(v => `<line x1="${M.l}" x2="${W - M.r}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}</g>
      <g class="axis">${yTicks.map(v => `<text x="${M.l - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('')}
        ${ticks.map(t => `<text x="${x(t)}" y="${H - 8}" text-anchor="middle">${tickLabel(t)}</text>`).join('')}
        <line class="base" x1="${M.l}" x2="${W - M.r}" y1="${H - M.b}" y2="${H - M.b}"/></g>
      <path class="line s1" d="${path('all')}"/>
      <path class="halo" d="${path('free')}"/>
      <path class="line s2" d="${path('free')}"/>
      <text class="dl" x="${W - M.r + 6}" y="${ya + 4}">${fmt(end.all)} <tspan class="muted">Ultra</tspan></text>
      <text class="dl" x="${W - M.r + 6}" y="${yf + 4}">${fmt(end.free)} <tspan class="muted">no Ultra</tspan></text>
      <line class="cross" y1="${M.t}" y2="${H - M.b}" visibility="hidden"/>
      <circle class="dot s1" r="4" visibility="hidden"/><circle class="dot s2" r="4" visibility="hidden"/>
      <rect class="hit" x="${M.l}" y="0" width="${W - M.l - M.r}" height="${H}" fill="transparent"/>
    </svg>
    <div class="tip" hidden></div></div>`;

  const svg = box.querySelector('svg'), tip = box.querySelector('.tip');
  const cross = svg.querySelector('.cross'), d1 = svg.querySelector('.dot.s1'), d2 = svg.querySelector('.dot.s2');
  const show = clientX => {
    const r = svg.getBoundingClientRect();
    const sx = (clientX - r.left) / r.width * W;
    const t = t0 + (sx - M.l) / (W - M.l - M.r) * (t1 - t0);
    let i = 0; while (i + 1 < steps.length && steps[i + 1].t <= t) i++;
    const s = steps[i], cx = x(Math.max(t, t0));
    for (const el of [cross, d1, d2]) el.setAttribute('visibility', 'visible');
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx);
    d1.setAttribute('cx', cx); d1.setAttribute('cy', y(s.all)); d2.setAttribute('cx', cx); d2.setAttribute('cy', y(s.free));
    const recent = s.names.length ? `<div class="sub">${fmtDate(s.t)}: ${s.names.slice(0, 3).map(esc).join('<br>')}${s.names.length > 3 ? `<br>+${s.names.length - 3} more` : ''}</div>` : '';
    tip.innerHTML = `<b>${fmtDate(t)}</b><div><i class="sw s1"></i>With Ultra <b>${fmt(s.all)}</b></div><div><i class="sw s2"></i>Without Ultra <b>${fmt(s.free)}</b></div>${recent}`;
    tip.hidden = false;
    const left = (cx / W) * r.width, tw = tip.offsetWidth;
    tip.style.left = `${left + 12 + tw <= r.width ? left + 12 : Math.max(left - 12 - tw, 0)}px`; // right of the cursor, or left if no room
  };
  const hide = () => { for (const el of [cross, d1, d2]) el.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  const hit = svg.querySelector('.hit');
  hit.addEventListener('pointermove', e => show(e.clientX));
  hit.addEventListener('pointerdown', e => show(e.clientX));
  hit.addEventListener('pointerleave', hide);
}

async function run(e) {
  e?.preventDefault();
  const eid = $('#eid').value.trim();
  if (!/^EI\d{16}$/.test(eid)) return setStatus('Enter a valid Egg, Inc. ID (EI followed by 16 digits).', true);
  try { localStorage.setItem('eid', eid); } catch {}
  $('#go').disabled = true;
  try {
    await loadShared();
    setStatus('Fetching player data…');
    const [backup, archive] = await Promise.all([fetchBackup(eid), fetchArchive(eid).catch(() => null)]);
    STATE = analyze(backup, archive);
    $('#grade').value = String(STATE.detectedGrade);
    if (STATE.active.length) {
      setStatus('Fetching status for active co-ops…');
      STATE.coops = await loadCoops(eid, STATE.active, STATE.detectedGrade);
    }
    setStatus(`${STATE.name ? esc(STATE.name) + ' – ' : ''}${STATE.played.size} contracts played. Grade detected as ${GRADES[STATE.detectedGrade]}.${archive ? '' : ' (Could not fetch the archive – using backup.)'}`);
    render();
  } catch (err) {
    console.error(err);
    setStatus(`Error: ${esc(err.message)}`, true);
  } finally {
    $('#go').disabled = false;
  }
}
async function loadShared() {
  setStatus('Loading contract data…');
  if (!ROOT) ROOT = await protobuf.load('../shared/ei.proto');
  if (!CATALOG) CATALOG = await loadCatalog();
  if (!CUSTOM_EGGS) {
    try { CUSTOM_EGGS = await loadCustomEggs(); } catch (err) { console.warn('custom eggs:', err); CUSTOM_EGGS = new Map(); }
  }
  if (!SEASONS.size) {
    try { SEASONS = await loadSeasons(); } catch (err) { console.warn('seasons:', err); }
  }
  SCHEDULE = buildSchedule(CATALOG, Date.now() / 1000);
}

// Demo snapshot: only what the page needs (contracts played with goals reached,
// grade, active co-op status) – not the player's backup.
async function runDemo() {
  try {
    await loadShared();
    const snap = await (await fetch(DEMO_SNAPSHOT)).json();
    STATE = {
      name: snap.name, detectedGrade: snap.grade, active: [],
      played: new Map(snap.played.map(([id, goals]) => [id, { numGoalsAchieved: goals }])),
      coops: new Map(snap.coops.map(c => [c.id, { ...c, status: c.status && { ...c.status, eta: c.status.eta ?? Infinity } }])),
      eggFarm: new Map(snap.eggFarm || []), currentPE: snap.pe ?? null, epic: snap.epic ? new Map(snap.epic) : null,
      seasons: snap.seasons ? new Map(snap.seasons) : null, scored: new Set(snap.scored || []), typicalCS: snap.typicalCS || 0,
    };
    $('#grade').value = String(STATE.detectedGrade);
    const taken = new Date(snap.takenAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    setStatus(`<b>Demo</b> – snapshot of ${esc(STATE.name)}'s account taken ${esc(taken)} (${STATE.played.size} contracts played, grade ${GRADES[STATE.detectedGrade]}). Expected dates are calculated live; co-op times are as of the snapshot.`);
    render();
  } catch (err) {
    console.error(err);
    setStatus(`Error: ${esc(err.message)}`, true);
  }
}

// Run exportSnapshot() in the console after a live lookup to make a new demo-snapshot.json.
window.exportSnapshot = () => JSON.stringify({
  takenAt: new Date().toISOString(), name: STATE.name, grade: STATE.detectedGrade,
  played: [...STATE.played].map(([id, lc]) => [id, lc.numGoalsAchieved || 0]),
  coops: [...STATE.coops].map(([id, c]) => ({ id, code: c.code, url: c.url, status: c.status ? { ...c.status, eta: isFinite(c.status.eta) ? c.status.eta : null } : null })),
  eggFarm: [...STATE.eggFarm], pe: STATE.currentPE, epic: STATE.epic && [...STATE.epic],
  seasons: STATE.seasons && [...STATE.seasons], scored: [...STATE.scored], typicalCS: STATE.typicalCS,
});

function setStatus(html, isError = false) { const s = $('#status'); s.innerHTML = html; s.classList.toggle('error', isError); }

document.addEventListener('DOMContentLoaded', () => {
  if (DEMO) {
    $('#form').hidden = true;
    $('#demo-note').hidden = false;
  } else {
    try { const saved = localStorage.getItem('eid'); if (saved) $('#eid').value = saved; } catch {}
    $('#form').addEventListener('submit', run);
  }
  // Unknown/missing egg icons fall back to the generic egg.
  document.addEventListener('error', e => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.classList.contains('egg') && img.src !== EGG_ICON_FALLBACK) img.src = EGG_ICON_FALLBACK;
  }, true);
  for (const id of ['#grade', '#sort', '#f-never', '#f-incomplete', '#f-pe', '#f-cegg', '#f-season']) $(id)?.addEventListener('change', render);
  if (DEMO) runDemo();
});
