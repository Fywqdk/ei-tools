/* node test.js – checks the model against numbers published on the Egg, Inc. wiki. */
'use strict';
const assert = require('node:assert');
const S = require('./sim.js');
const data = require('./data/game.json');
const near = (got, want, tol, what) => { assert(Math.abs(got / want - 1) <= tol, `${what}: ${got} vs ${want}`); console.log(`ok  ${what}: ${got.toPrecision(5)} (expected ${want})`); };

const epic = { soulFood: 140, prophecy: 5, prestige: 20, multiplier: 100, hatchery: 20, calm: 20, laying: 20, lobby: 30 };
const none = { earnings: 1, away: 1, ihr: 1, elr: 1, ship: 1, hab: 1 };
const opts = { video: true, prestigeEvent: 1, earningsEvent: 1, duration: 1, rebuild: 90, hatchDelay: 40, rcbUptime: 1, rcbRamp: 0, minAway: 60, minRun: 30, trains: 17, ihrSet: false };
const fx = S.noEffects();

// Wiki, Farm Value example: 2s SE, 180 PE, 50 TE, everything maxed
const p = { se: 2e21, pe: 180, te: 50, pro: true, epic, coll: none };
near(data.base.eggValue, 1.027646e33, 1e-5, 'Universe egg value');
near(data.base.layPerMin * 2, 5544, 1e-9, 'eggs per chicken per minute');
near(data.base.shipPerCarMin * 2.5, 700790405273, 1e-9, 'Hyperloop capacity per car');
near(S.farm(data, p, opts, fx, false, 17).eb(p.se), 139.275e27, 1e-4, 'earnings bonus');
near(S.farm(data, p, opts, fx, true, 17).habs, 11.34e9, 1e-9, 'hab space');

// Wiki, soul egg formula: above 1e60 it is 10^-1.26 x^0.21 - 1.56e11; and it must be continuous there
near(S.soulEggs(1e90), 10 ** -1.26 * 1e90 ** 0.21, 1e-6, 'SE formula at 1e90');
near(S.soulEggs(1.0000001e60), S.soulEggs(1e60), 1e-6, 'SE formula continuous at 1e60');
near((2 ** 0.21 - 1) * 100, 16, 0.03, 'video doubler, % more SE');

// Wiki, Lunarstige: multi compared with a single all-in-one lunar prestige, no TE or IHR gear.
// se is small so that legs do not raise each other's earnings bonus.
const q = { se: 1e30, pe: 100, te: 0, pro: true, epic, coll: none };
const st = id => S.STRATEGIES.find(s => s.id === id);
const std = { feed: 1, soul: 1, prism: 1, beacon: 2, epic: 0 }, max = { feed: 1, soul: 1, prism: 0, beacon: 3, epic: 0 };
const ratio = (id, boosts, duration, n) => {
  const o = { ...opts, duration };
  const single = S.simulate(data, q, o, st('aio-lunar'), std, fx, fx).total;
  return 100 * S.simulate(data, q, o, st(id), boosts, fx, fx, { n, t1: 60, r: 60 }).total / single;
};
near(ratio('multi-lunar', std, 1, 4), 220, 0.02, 'lunar multi, 10 min, 4 legs, % of single');
near(ratio('multi-lunar', std, 2.51817, 9), 410, 0.02, 'lunar multi, 25 min, 9 legs, % of single');
near(ratio('multi-swap', max, 1, 4), 260, 0.10, 'swapped boosts, 10 min, 4 legs, % of single');
near(ratio('multi-swap', max, 2.51817, 9), 500, 0.05, 'swapped boosts, 25 min, 9 legs, % of single');
near(S.simulate(data, q, opts, st('multi-lunar'), std, fx, fx).legs[1].start, 2.5e9, 0.02, 'chickens after a 90 s rebuild');

const pool = S.presetPool(data, 3, 4);
near(S.dilithium(pool, 4).mult, 2.51817, 1e-5, '12 T4 dilithium stones');

// The optimiser: lunar multistiges should win once the away earnings colleggtibles are in (wiki, "as of mid-2025"),
// and no single stone or artifact swap may improve the set it found.
const full = data.eggs.reduce((c, e) => ({ ...c, [e.dim]: c[e.dim] * e.values[3] }), none);
near(full.away, 6, 1e-9, 'away earnings from maxed colleggtibles');
const play = { ...opts, duration: 2.51817, trains: 10, ihrSet: true, rcbUptime: 0.95, rcbRamp: 20 };
const t0 = Date.now(), res = {};
for (const s of S.STRATEGIES) {
  const r = res[s.id] = S.solve(data, { ...p, coll: full }, play, s, pool, 125000);
  const count = r.set.stones.reduce((m, x) => ({ ...m, [x.family]: (m[x.family] || 0) + 1 }), {});
  console.log(`    ${s.id.padEnd(14)} ${r.total.toExponential(3)} (slow ${r.slow.total.toExponential(2)}/${r.slow.n})  ${r.n} legs, ${r.t1 | 0}+${r.r | 0} s  ${r.cost} GE  ${r.set.artifacts.map(a => a.family).join(', ')}  ${JSON.stringify(count)}`);
}
console.log(`    solved in ${Date.now() - t0} ms`);
assert(res['multi-lunar'].total > res.multi.total, 'lunar multi beats multi');
assert(res.multi.total > res.preload.total && res['multi-lunar'].total > res['preload-lunar'].total, 'multi beats single');
assert(S.solve(data, { ...p, pro: false }, play, st('multi'), pool, 125000) === null, 'no multistige on a standard permit');
for (const id of ['preload', 'multi', 'multi-lunar']) {
  const r = res[id], pl = { ...p, coll: full }, ihr = S.effectsOf(r.ihrSet || { artifacts: [], stones: [] });
  const total = set => S.simulate(data, pl, play, r.strategy, r.boosts, S.effectsOf(set), ihr, r.strategy.multi ? { n: r.n, t1: r.t1, r: r.r } : undefined).total;
  const here = total(r.set);
  let tried = 0;
  r.set.stones.forEach((_, i) => pool.stones.forEach(f => { tried++;
    assert(total({ ...r.set, stones: r.set.stones.map((x, j) => (i === j ? f.options[0] : x)) }) <= here * (1 + 1e-12), `${id}: better with ${f.family}`); }));
  r.set.artifacts.forEach((old, i) => pool.artifacts.forEach(f => {
    if (r.set.artifacts.some(x => x.family === f.family)) return;
    const slots = r.set.stones.length - old.slots + f.options[0].slots, stones = r.set.stones.concat(r.set.stones).slice(0, slots); tried++;
    assert(total({ artifacts: r.set.artifacts.map((x, j) => (i === j ? f.options[0] : x)), stones }) <= here * (1 + 1e-12), `${id}: better with ${f.family}`); }));
  console.log(`ok  ${id}: none of ${tried} single swaps is better`);
}

// A custom set equal to the one it found must give the same answer
{
  const r = res['multi-lunar'], c = S.solve(data, { ...p, coll: full }, play, r.strategy, { fixed: { prestige: r.set, hatchery: r.ihrSet } }, 125000);
  near(c.total, r.total, 1e-9, 'custom set, same as the suggested one');
}
assert.deepStrictEqual(data.eggs.find(e => e.id === 'burrito'), { id: 'burrito', name: 'Burrito', dim: 'ihr', values: [1.01, 1.02, 1.03, 1.05] });
console.log('ok  Burrito colleggtible');
console.log('all good');
