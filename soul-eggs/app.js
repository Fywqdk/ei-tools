/* Soul Egg Calculator – page logic. The model is in sim.js; game data from wasmegg-carpet/egg, see README.md. */
'use strict';

const CLIENT_VERSION = 72;
const APP_VERSION = '1.35.7';
const APP_BUILD = '111343';
const PLATFORM_STRING = 'IOS';
const PLATFORM_IOS = 1;
const STORE_KEY = 'soul-egg-calculator-v1';
const FARM_SIZE_TIERS = [1e7, 1e8, 1e9, 1e10];

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// epic research: setting -> [label, max level, id in the save]
const EPIC = {
  soulFood: ['Soul Food', 140, 'soul_eggs'], prophecy: ['Prophecy Bonus', 5, 'prophecy_bonus'], prestige: ['Prestige Bonus', 20, 'prestige_bonus'],
  multiplier: ['Epic Multiplier', 100, 'epic_multiplier'], hatchery: ['Epic Int. Hatcheries', 20, 'epic_internal_incubators'], calm: ['Internal Hatchery Calm', 20, 'int_hatch_calm'],
  laying: ['Epic Comfy Nests', 20, 'epic_egg_laying'], lobby: ['Transportation Lobbyists', 30, 'transportation_lobbyist'],
};
const DEFAULTS = {
  se: '500Q', pe: 150, te: 30, permit: 'pro', coll: 'max', gear: 'legendary', budget: '125000', prestigeEvent: '1', earningsEvent: '1',
  dili: true, longer: false, video: true, rebuild: 90, hatchDelay: 40, rcbUptime: 95, rcbRamp: 20, trains: 10, ihrSet: true,
  ...Object.fromEntries(Object.entries(EPIC).map(([k, v]) => [k, v[1]])),
  // custom choices; artifacts are { a: 'family:tier:rarity' or '', s: ['stone:tier' or '', …] }, null until first used
  customColl: null, customPrestige: null, customHatchery: null, customDili: null,
};
let DATA = null, ROOT = null, PLAYER = null, SETTINGS = { ...DEFAULTS }, RESULTS = [], OPEN = null;

// ---------- numbers ----------
const UNITS = ['', 'K', 'M', 'B', 'T', 'q', 'Q', 's', 'S', 'o', 'N', 'd', 'U', 'D', 'Td', 'qd', 'Qd', 'sd', 'Sd', 'Od', 'Nd', 'V', 'uV', 'dV', 'tV', 'qV', 'QV', 'sV', 'SV', 'OV', 'NV', 'tT'];
function fmt(n, digits = 3) {
  if (!(n > 0)) return '0';
  let i = Math.max(0, Math.min(UNITS.length - 1, Math.floor(Math.log10(n) / 3)));
  let v = Number((n / 1000 ** i).toPrecision(digits));
  if (v >= 1000 && i < UNITS.length - 1) { v /= 1000; i++; }
  return v + UNITS[i];
}
function parse(text) { // case matters: q and Q, s and S differ
  const m = /^\s*(\d+(?:[.,]\d+)?(?:e\+?\d+)?)\s*([A-Za-z]*)\s*$/.exec(text);
  const i = m ? UNITS.indexOf(/^[kmbt]$/.test(m[2]) ? m[2].toUpperCase() : m[2]) : -1;
  return i < 0 ? null : Number(m[1].replace(',', '.')) * 1000 ** i;
}
const pct = v => `${v >= 0.1 ? (v * 100).toFixed(0) : Number((v * 100).toPrecision(2))}%`;
const time = s => (s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`).replace(' 0s', '');

// ---------- model input ----------
function inputs() {
  const s = SETTINGS, coll = { earnings: 1, away: 1, ihr: 1, elr: 1, ship: 1, hab: 1 };
  if (s.coll !== 'none') for (const e of DATA.eggs) {
    const tier = s.coll === 'player' ? PLAYER.eggTiers[e.id] ?? -1 : s.coll === 'custom' ? s.customColl[e.id] ?? -1 : e.values.length - 1;
    if (tier >= 0) coll[e.dim] *= e.values[tier];
  }
  const player = { se: parse(s.se) ?? 0, pe: s.pe, te: s.te, pro: s.permit === 'pro', coll, epic: Object.fromEntries(Object.keys(EPIC).map(k => [k, s[k]])) };
  let pool;
  if (s.gear === 'custom') pool = { fixed: { prestige: readSet(s.customPrestige, player.pro), hatchery: readSet(s.customHatchery, player.pro) } };
  else if (s.gear === 'mine') pool = Sim.inventoryPool(DATA, PLAYER.inventory);
  else if (s.gear === 'common') { pool = Sim.presetPool(DATA, 0, 4); pool.stones = []; }
  else pool = Sim.presetPool(DATA, s.gear === 'epic' ? 2 : 3, 4);
  const dili = !s.dili ? { mult: 1, stones: 0, used: {} } : pool.fixed ? customDilithium(s.customDili) : Sim.dilithium(pool, player.pro ? 4 : 2);
  const opts = { video: s.video, prestigeEvent: +s.prestigeEvent, earningsEvent: +s.earningsEvent, duration: dili.mult * (s.longer ? 2 : 1), rebuild: s.rebuild,
    hatchDelay: s.hatchDelay, rcbUptime: s.rcbUptime / 100, rcbRamp: s.rcbRamp, minAway: 60, minRun: 30, trains: s.trains, ihrSet: s.ihrSet };
  return { player, opts, pool, dili };
}

let job = 0;
async function calculate() {
  const id = ++job, { player, opts, pool, dili } = inputs();
  const eb = Sim.farm(DATA, player, opts, Sim.noEffects(), false, 17).eb(player.se);
  $('#eb').textContent = `Earnings bonus without artifacts: ${fmt(eb * 100, 4)}%`;
  const found = [];
  for (const st of Sim.STRATEGIES) {
    await new Promise(r => setTimeout(r)); // let the page breathe between strategies
    if (id !== job) return;
    const r = player.se > 0 && Sim.solve(DATA, player, opts, st, pool, Number(SETTINGS.budget));
    if (r) found.push(r);
  }
  RESULTS = found;
  render(player, opts, dili, eb);
}

// ---------- output ----------
const BOOSTS = { feed: '50× bird feed', soul: '500× soul beacon', prism: '1000× tachyon prism', beacon: '50× boost beacon', epic: '10× boost beacon' };
const boostText = b => Object.entries(BOOSTS).filter(([k]) => b[k]).map(([k, n]) => `${b[k]} × ${n}`);
const RARITY = ['C', 'R', 'E', 'L'];
const family = id => (DATA.artifacts.find(f => f.id === id) || DATA.stones.find(f => f.id === id)).name;
function setList(set) {
  const stones = new Map();
  for (const s of set.stones) { const k = `T${s.tier} ${family(s.family)}`; stones.set(k, (stones.get(k) || 0) + 1); }
  return `<ul>${set.artifacts.map(a => `<li>T${a.tier}${RARITY[a.rarity]} ${esc(family(a.family))}${a.slots ? ` <span class="muted">(${a.slots} slot${a.slots > 1 ? 's' : ''})</span>` : ''}</li>`).join('') || '<li>none</li>'}
    ${[...stones].map(([k, n]) => `<li>${n} × ${esc(k)}</li>`).join('')}</ul>`;
}

function details(r, opts) {
  const s = r.strategy;
  const fill = s.preload && !s.swap ? `<p class="small muted">First fill the habs with 1 × 1000× tachyon prism and 1 × 10× boost beacon (20K GE, included).</p>` : '';
  const swap = s.swap ? `<p class="small muted">Fill the habs with a prism first. While rebuilding, run 2 × 1000× tachyon prism instead of the feed and soul beacon.</p>` : '';
  const legs = r.legs.length > 1 ? [['1', r.legs[0]], [`2–${r.n}`.replace('2–2', '2'), r.legs[1]]] : [['1', r.legs[0]]];
  return `<div class="cols">
    <div><h3>Boosts</h3><ul>${boostText(r.boosts).map(t => `<li>${t}</li>`).join('')}</ul>${fill}${swap}
      ${r.ladder.length > 1 ? `<h3 style="margin-top:12px">Cheaper boosts, same artifacts</h3><table>${r.ladder.map(l => `<tr><td class="num">${fmt(l.cost, 4)} GE</td><td class="num">${fmt(l.total)}</td><td style="white-space:normal">${boostText(l.boosts).map(t => t.replace(/ × /, '×').replace('tachyon ', '')).join(', ')}</td></tr>`).join('')}</table>` : ''}</div>
    <div><h3>Prestige set</h3>${setList(r.set)}${SETTINGS.gear === 'custom' ? '' : `<button type="button" class="quiet" data-edit="${s.id}">Edit this set</button>`}${r.ihrSet ? `<h3 style="margin-top:12px">Hatchery set while rebuilding</h3>${setList(r.ihrSet)}` : ''}</div>
    <div><h3>${r.n > 1 ? `Plan: ${r.n} prestiges in ${time(r.T)}` : `Plan: one prestige after ${time(r.T)}`}</h3>
      <table><tr><th>Leg</th><th class="num">${s.away ? 'Offline' : 'Running chickens'}</th><th class="num">Chickens</th><th class="num">Soul eggs</th></tr>
      ${legs.map(([n, l]) => `<tr><td>${n}</td><td class="num">${time(l.seconds)}</td><td class="num">${fmt(l.start)} → ${fmt(l.end)}</td><td class="num">${fmt(l.se)}</td></tr>`).join('')}</table>
      ${r.n > 1 ? `<p class="small muted">Plus ${time(opts.rebuild)} to rebuild before each leg after the first.</p>` : ''}</div></div>`;
}

function render(player, opts, dili, eb) {
  const top = Math.max(...RESULTS.map(r => r.total));
  // swapped boosts ignore the limit, so they only count as best when they fit it
  const best = RESULTS.filter(r => !r.strategy.swap || r.cost <= Number(SETTINGS.budget)).reduce((a, b) => (b.total > (a?.total || 0) ? b : a), null);
  const T = 600 * opts.duration;
  const share = r => r.total / player.se;
  $('#summary').innerHTML = best ? `
    <div class="stat"><b>${fmt(best.total)}</b><span>soul eggs per boost set, ${esc(best.strategy.name.toLowerCase())}</span></div>
    <div class="stat"><b>${fmt(best.total / best.n)}</b><span>average per prestige, ${best.n} prestige${best.n > 1 ? 's' : ''}</span></div>
    <div class="stat"><b>+${pct(share(best))}</b><span>soul eggs and earnings bonus</span></div>
    <div class="stat"><b>${time(T)}</b><span>boost time${dili.stones ? `, ${dili.stones} dilithium stones` : ''}</span></div>` : '';
  const note = !best ? (player.se > 0 ? 'No boosts fit this limit.' : 'Enter your soul eggs to get an estimate.')
    : eb < 1e18 ? 'Below about 100Q% earnings bonus you may not be able to buy all research again on each leg, so the multistige numbers are too high for you.' : '';
  $('#note').textContent = note; $('#note').hidden = !note;
  $('#results tbody').innerHTML = RESULTS.map(r => {
    const open = OPEN === r.strategy.id;
    return `<tr data-id="${r.strategy.id}" class="${r === best ? 'best' : ''}"><td><button type="button" aria-expanded="${open}">${open ? '▾' : '▸'} ${esc(r.strategy.name)}</button></td>
      <td class="num"><b>${fmt(r.total)}</b><span class="bar"><i style="width:${(100 * r.total / top).toFixed(1)}%"></i></span></td>
      <td class="num">${r.n}</td><td class="num">${fmt(r.total / r.n)}</td>
      <td class="num">${fmt(r.slow.total)}</td><td class="num">+${pct(share(r))}</td><td class="num">${fmt(r.cost, 4)} GE</td><td class="num">${fmt(r.total / r.cost * 1e5)}</td></tr>
      ${open ? `<tr class="detail"><td colspan="8">${details(r, opts)}</td></tr>` : ''}`;
  }).join('');
  last = [player, opts, dili, eb];
}
let last = null;

// ---------- player lookup (as in egg-material-farming) ----------
const b64ToBytes = s => Uint8Array.from(atob(s.trim()), c => c.charCodeAt(0));
const bytesToB64 = b => btoa(Array.from(b, c => String.fromCharCode(c)).join(''));
const toObj = (T, msg) => T.toObject(msg, { longs: Number, enums: Number, defaults: false, arrays: true });

async function loadProto() {
  if (ROOT) return;
  ROOT = await protobuf.load('../shared/ei.proto');
}
async function fetchBackup(eid) {
  const Q = ROOT.lookupType('ei.EggIncFirstContactRequest'), T = ROOT.lookupType('ei.EggIncFirstContactResponse');
  const payload = bytesToB64(Q.encode(Q.fromObject({
    rinfo: { eiUserId: '', clientVersion: CLIENT_VERSION, version: APP_VERSION, build: APP_BUILD, platform: PLATFORM_STRING },
    eiUserId: eid, deviceId: 'soul-egg-calculator', clientVersion: CLIENT_VERSION, platform: PLATFORM_IOS,
  })).finish());
  const resp = await fetch('../api/ei/bot_first_contact', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(payload) });
  const text = await resp.text();
  if (!resp.ok) throw new Error(`HTTP ${resp.status} ${text.slice(0, 200)}`);
  const r = toObj(T, T.decode(b64ToBytes(text)));
  if (r.errorCode || !r.backup) throw new Error(r.errorMessage || 'No backup found for this ID.');
  return r.backup;
}

function applyBackup(b) {
  const g = b.game || {}, inventory = new Map(), eggTiers = {};
  const add = (spec, n) => { const k = `${spec.name ?? 0}:${spec.level ?? 0}:${spec.rarity ?? 0}`; inventory.set(k, (inventory.get(k) || 0) + n); };
  for (const it of b.artifactsDb?.inventoryItems || []) {
    if (!it.artifact?.spec) continue;
    add(it.artifact.spec, it.quantity ?? 1);
    for (const s of it.artifact.stones || []) add(s, it.quantity ?? 1); // slotted stones can be moved
  }
  for (const c of [...(b.contracts?.archive || []), ...(b.contracts?.contracts || [])]) {
    const egg = c.contract?.customEggId;
    if (egg) eggTiers[egg] = Math.max(eggTiers[egg] ?? -1, FARM_SIZE_TIERS.findLastIndex(t => (c.maxFarmSizeReached || 0) >= t));
  }
  PLAYER = { name: b.userName || '', inventory, eggTiers };
  const levels = new Map((g.epicResearch || []).map(r => [r.id, r.level || 0]));
  Object.assign(SETTINGS, {
    se: fmt(g.soulEggsD || 0, 6), pe: (g.eggsOfProphecy || 0) + (g.unclaimedEggsOfProphecy || 0), te: (b.virtue?.eovEarned || []).reduce((x, y) => x + y, 0),
    permit: g.permitLevel ? 'pro' : 'standard', coll: 'player', gear: 'mine', ...Object.fromEntries(Object.entries(EPIC).map(([k, v]) => [k, levels.get(v[2]) || 0])),
  });
}

async function lookup(e) {
  e.preventDefault();
  const eid = $('#eid').value.trim();
  const status = (t, bad = false) => { $('#status').textContent = t; $('#status').classList.toggle('error', bad); };
  if (!/^EI\d{16}$/.test(eid)) return status('Enter a valid Egg, Inc. ID (EI followed by 16 digits).', true);
  try { localStorage.setItem('eid', eid); } catch {}
  $('#go').disabled = true;
  try {
    status('Fetching player data…');
    await loadProto();
    applyBackup(await fetchBackup(eid));
    syncInputs(); changed();
    status(`${PLAYER.name ? PLAYER.name + ' – ' : ''}eggs, epic research, colleggtibles and artifacts loaded.`);
  } catch (err) { console.error(err); status(`Error: ${err.message}`, true); } finally { $('#go').disabled = false; }
}

// ---------- custom artifacts, stones and colleggtibles ----------
const stoneItem = key => { const [f, t] = key.split(':'); const i = DATA.stones.find(x => x.id === f)?.items.find(x => x.tier === +t); return i && { family: f, ...i }; };
const artifactItem = key => { const [f, t, r] = key.split(':'); const i = DATA.artifacts.find(x => x.id === f)?.items.find(x => x.tier === +t && x.rarity === +r); return i && { family: f, ...i }; };
function readSet(custom, pro) {
  const slots = custom.slice(0, pro ? 4 : 2);
  return { artifacts: slots.map(x => artifactItem(x.a)).filter(Boolean), stones: slots.flatMap(x => x.s.map(stoneItem)).filter(Boolean) };
}
function writeSet(set) { // stones are listed for the whole set; deal them out over the slots
  const left = set.stones.map(s => `${s.family}:${s.tier}`), out = set.artifacts.map(a => ({ a: `${a.family}:${a.tier}:${a.rarity}`, s: Array.from({ length: a.slots }, () => left.shift() || '') }));
  while (out.length < 4) out.push({ a: '', s: [] });
  return out;
}
function customDilithium(counts) {
  let mult = 1, stones = 0;
  for (const i of DATA.stones.find(f => f.id === 'dilithium-stone').items) { mult *= (1 + i.delta) ** (counts[i.tier] || 0); stones += counts[i.tier] || 0; }
  return { mult, stones, used: counts };
}
const isSet = c => Array.isArray(c) && c.length === 4 && c.every(x => typeof x?.a === 'string' && Array.isArray(x.s) && x.s.every(k => typeof k === 'string') && x.s.length === (artifactItem(x.a)?.slots || 0));

// First use of a custom choice starts from what is on screen (the best strategy, or the given one).
function startCustom(result, dili) {
  const r = result || RESULTS.reduce((a, b) => (b.total > (a?.total || 0) ? b : a), null);
  SETTINGS.customPrestige = writeSet(r?.set || { artifacts: [], stones: [] });
  const ihr = r?.ihrSet || RESULTS.find(x => x.ihrSet)?.ihrSet;
  if (ihr || !SETTINGS.customHatchery) SETTINGS.customHatchery = writeSet(ihr || { artifacts: [], stones: [] });
  SETTINGS.customDili = { 2: 0, 3: 0, 4: 0, ...dili?.used };
}
function startColl(from) {
  SETTINGS.customColl = Object.fromEntries(DATA.eggs.map(e => [e.id, from === 'none' ? -1 : from === 'player' ? PLAYER.eggTiers[e.id] ?? -1 : e.values.length - 1]));
}

const DIMS = { earnings: 'earnings', away: 'away earnings', ihr: 'internal hatchery rate', elr: 'egg laying rate', ship: 'shipping capacity', hab: 'hab capacity' };
const option = (value, text, selected, disabled) => `<option value="${esc(value)}"${selected ? ' selected' : ''}${disabled ? ' disabled' : ''}>${esc(text)}</option>`;
function renderCustom() {
  const s = SETTINGS, pro = s.permit === 'pro';
  $('#coll-card').hidden = s.coll !== 'custom';
  $('#gear-card').hidden = s.gear !== 'custom';
  if (s.coll === 'custom') $('#coll-edit').innerHTML = DATA.eggs.map(e => `<label>${esc(e.name)}, ${DIMS[e.dim]}<select id="egg-${esc(e.id)}" data-egg="${esc(e.id)}">
    ${option(-1, 'none', s.customColl[e.id] === -1)}${e.values.map((v, i) => option(i, `${['10M', '100M', '1B', '10B'][i]} farm: ${v >= 2 ? `${v}×` : `+${Math.round((v - 1) * 100)}%`}`, s.customColl[e.id] === i)).join('')}</select></label>`).join('');
  if (s.gear !== 'custom') return;
  $('#hatchery-wrap').hidden = !pro || !s.ihrSet;
  $('#dili-wrap').hidden = !s.dili;
  for (const [id, set] of [['prestige', s.customPrestige], ['hatchery', s.customHatchery]]) {
    const taken = set.map(x => x.a.split(':')[0]); // the game allows one of each artifact family
    $(`#edit-${id}`).innerHTML = set.slice(0, pro ? 4 : 2).map((x, n) => `<div><select id="${id}-${n}" data-set="${id}" data-slot="${n}" aria-label="Artifact ${n + 1}">${option('', 'no artifact', !x.a)}
      ${DATA.artifacts.map(f => `<optgroup label="${esc(f.name)}">${[...f.items].reverse().map(i => { const k = `${f.id}:${i.tier}:${i.rarity}`;
        return option(k, `T${i.tier}${RARITY[i.rarity]} ${f.name}: ${i.size}`, k === x.a, taken.some((t, j) => j !== n && t === f.id)); }).join('')}</optgroup>`).join('')}</select>
      ${x.s.length ? `<div class="stones">${x.s.map((k, m) => `<select id="${id}-${n}-${m}" data-set="${id}" data-slot="${n}" data-stone="${m}" aria-label="Artifact ${n + 1}, stone ${m + 1}">${option('', 'no stone', !k)}
        ${DATA.stones.map(f => [...f.items].reverse().map(i => option(`${f.id}:${i.tier}`, `T${i.tier} ${f.name}: ${i.size}`, `${f.id}:${i.tier}` === k)).join('')).join('')}</select>`).join('')}</div>` : ''}</div>`).join('');
  }
  const max = pro ? 12 : 6, total = Object.values(s.customDili).reduce((a, b) => a + b, 0);
  $('#edit-dili').innerHTML = [4, 3, 2].map(t => `<label>T${t} <input type="number" id="dili-${t}" data-dili="${t}" min="0" max="${max}" value="${s.customDili[t]}"></label>`).join('')
    + `<span class="small muted" id="dili-total">${diliText(total, max)}</span>`;
}
const diliText = (n, max) => (n > max ? `${n} stones, but only ${max} slots exist` : `boosts last ${Number(customDilithium(SETTINGS.customDili).mult.toFixed(2))}× as long`);

function customChanged(e) {
  const el = e.target, d = el.dataset, s = SETTINGS;
  if (d.egg) s.customColl[d.egg] = +el.value;
  else if (d.dili) {
    const v = Number(el.value), max = +el.max, total = Object.entries(s.customDili).reduce((a, [t, n]) => a + (t === d.dili ? v : n), 0);
    const ok = el.value !== '' && Number.isInteger(v) && v >= 0 && total <= max;
    el.classList.toggle('bad', !ok);
    if (!ok) { $('#dili-total').textContent = diliText(total > max ? total : 0, max); return; }
    s.customDili[d.dili] = v;
    $('#dili-total').textContent = diliText(total, max);
    document.querySelectorAll('[data-dili]').forEach(x => { x.classList.remove('bad'); x.value = s.customDili[x.dataset.dili]; });
  } else if (d.set) {
    const slot = s[d.set === 'prestige' ? 'customPrestige' : 'customHatchery'][d.slot];
    if (d.stone) slot.s[d.stone] = el.value;
    else {
      const fill = slot.s.at(-1) ?? ''; // extra slots get the same stone as the last one
      slot.a = el.value;
      slot.s = Array.from({ length: artifactItem(el.value)?.slots || 0 }, (_, i) => slot.s[i] ?? fill);
      renderCustom(); document.getElementById(el.id).focus();
    }
  } else return;
  changed();
}

// ---------- settings ----------
function syncInputs() {
  $('#gear [value=mine]').hidden = $('#coll [value=player]').hidden = !PLAYER;
  renderCustom();
  for (const [k, v] of Object.entries(SETTINGS)) { const el = document.getElementById(k); if (el) { if (el.type === 'checkbox') el.checked = v; else el.value = v; } }
}
let timer = 0;
function changed() {
  // the player's inventory isn't stored, so don't remember choices that need it
  const save = { ...SETTINGS, gear: SETTINGS.gear === 'mine' ? DEFAULTS.gear : SETTINGS.gear, coll: SETTINGS.coll === 'player' ? DEFAULTS.coll : SETTINGS.coll };
  try { localStorage.setItem(STORE_KEY, JSON.stringify(save)); } catch {}
  clearTimeout(timer); timer = setTimeout(calculate, 150);
}

async function start() {
  $('#epic').innerHTML = Object.entries(EPIC).map(([k, [name, max]]) => `<label>${name} <input type="number" id="${k}" min="0" max="${max}"> / ${max}</label>`).join('');
  try { DATA = await (await fetch('data/game.json')).json(); } catch (err) { $('#status').textContent = `Could not load the game data: ${err.message}`; return; }
  let saved0 = null;
  try { const saved = saved0 = JSON.parse(localStorage.getItem(STORE_KEY)); for (const k in DEFAULTS) if (DEFAULTS[k] !== null && typeof saved?.[k] === typeof DEFAULTS[k]) SETTINGS[k] = saved[k]; } catch {}
  // custom choices are only trusted if they still fit the game data
  const s = SETTINGS;
  if (saved0) {
    if (isSet(saved0.customPrestige) && isSet(saved0.customHatchery)) {
      s.customPrestige = saved0.customPrestige; s.customHatchery = saved0.customHatchery;
      s.customDili = Object.fromEntries([2, 3, 4].map(t => [t, Math.max(0, Math.min(12, Math.round(saved0.customDili?.[t]) || 0))]));
    }
    if (saved0.customColl && typeof saved0.customColl === 'object') s.customColl = Object.fromEntries(DATA.eggs.map(e => { const t = saved0.customColl[e.id]; return [e.id, Number.isInteger(t) && t >= -1 && t < e.values.length ? t : -1]; }));
  }
  if (s.gear === 'custom' && !s.customPrestige) s.gear = DEFAULTS.gear;
  if (s.coll === 'custom' && !s.customColl) s.coll = DEFAULTS.coll;
  syncInputs();
  for (const id of ['#coll-card', '#gear-card']) $(id).addEventListener('input', customChanged);
  document.querySelector('.grid2').addEventListener('input', e => {
    const el = e.target, k = el.id;
    if (!(k in SETTINGS)) return;
    if (el.type === 'checkbox') SETTINGS[k] = el.checked;
    else if (el.type === 'number') { const v = Number(el.value); if (el.value === '' || !(v >= +el.min && v <= +el.max)) return el.classList.add('bad'); el.classList.remove('bad'); SETTINGS[k] = Math.round(v); }
    else { if (k === 'se') { const ok = parse(el.value) !== null; el.classList.toggle('bad', !ok); if (!ok) return; }
      if (k === 'gear' && el.value === 'custom' && !SETTINGS.customPrestige) startCustom(null, last?.[2]);
      if (k === 'coll' && el.value === 'custom' && !SETTINGS.customColl) startColl(SETTINGS.coll);
      SETTINGS[k] = el.value;
    }
    if (['gear', 'coll', 'permit', 'dili', 'ihrSet'].includes(k)) renderCustom();
    changed();
  });
  $('#results').addEventListener('click', e => {
    const edit = e.target.closest('[data-edit]')?.dataset.edit;
    if (edit) {
      startCustom(RESULTS.find(r => r.strategy.id === edit), last[2]);
      SETTINGS.gear = 'custom'; syncInputs(); changed();
      return $('#gear-card').scrollIntoView({ block: 'start' });
    }
    const id = e.target.closest('tr[data-id]')?.dataset.id; if (!id) return;
    OPEN = OPEN === id ? null : id; render(...last);
    $(`#results tr[data-id="${id}"] button`).focus();
  });
  $('#form').addEventListener('submit', lookup);
  calculate();
  try { $('#eid').value = localStorage.getItem('eid') || ''; } catch {}
}
start();
