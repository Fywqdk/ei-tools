/* Soul Egg Calculator – the model. No DOM, so it also runs in Node (see test.js).
   Constants come from wasmegg-carpet/egg, the soul egg formula and leg timings from the Egg, Inc. wiki. */
'use strict';
(function (root) {
  const LEG_MAX = 30;
  const FEED = 50, SOUL = 500, PRISM = 1000, BEACON = 50, EPIC_BEACON = 10;
  const PRICE = { feed: 2500, soul: 10000, prism: 12000, beacon: 50000, epic: 8000 };
  const FILL_COST = PRICE.prism + PRICE.epic; // prism + 10x beacon to fill the habs before a preload
  const BOOST_SECONDS = 600;

  // Soul eggs from "modified prestige earnings" x (soul beacon and feather already multiplied in),
  // before Prestige Bonus and events. All seven brackets, so it also holds below 1e60 bocks.
  const BRACKETS = [[0.15, 1e-6, 1e12], [0.16, 1e6, 1e21], [0.17, 1e15, 1e30], [0.18, 1e24, 1e39], [0.19, 1e33, 1e48], [0.20, 1e42, 1e60], [0.21, 1e54, Infinity]];
  const soulEggs = x => BRACKETS.reduce((s, [p, lo, hi]) => s + Math.max(0, (1e-6 * Math.min(x, hi)) ** p - lo ** p), 0);

  // Integral of population over t seconds: starts at p, grows g/s, stops at cap.
  function chickenSeconds(p, g, t, cap) {
    p = Math.min(p, cap);
    const full = g > 0 ? (cap - p) / g : Infinity;
    return t <= full ? p * t + g * t * t / 2 : p * full + g * full * full / 2 + cap * (t - full);
  }

  const STRATEGIES = [
    { id: 'preload', name: 'Preloaded single', away: false, preload: true, standard: true },
    { id: 'preload-lunar', name: 'Preloaded lunar', away: true, preload: true, standard: true },
    { id: 'aio', name: 'All-in-one single', away: false },
    { id: 'aio-lunar', name: 'All-in-one lunar', away: true },
    { id: 'multi', name: 'Multistige', away: false, multi: true },
    { id: 'multi-lunar', name: 'Lunar multistige', away: true, multi: true },
    { id: 'multi-swap', name: 'Lunar multistige, boosts swapped', away: true, multi: true, swap: true, preload: true },
  ];

  // ---------- artifacts ----------
  const EFFECT = { // artifact family or stone -> field in the effects object; + adds, * multiplies
    'demeters-necklace': ['ev', '*'], 'tungsten-ankh': ['ev', '*'], 'shell-stone': ['ev', '*'],
    'quantum-metronome': ['elr', '*'], 'tachyon-stone': ['elr', '*'],
    'phoenix-feather': ['feather', '*'], 'dilithium-monocle': ['boost', '*'],
    'the-chalice': ['ihr', '*'], 'life-stone': ['ihr', '*'], 'ornate-gusset': ['hab', '*'],
    'lunar-totem': ['away', '*'], 'lunar-stone': ['away', '*'],
    'vial-martian-dust': ['rcb', '+'], 'terra-stone': ['rcb', '+'],
    'book-of-basan': ['pe', '+'], 'prophecy-stone': ['pe', '+'], 'soul-stone': ['se', '+'],
  };
  const noEffects = () => ({ ev: 1, elr: 1, feather: 1, boost: 1, ihr: 1, hab: 1, away: 1, rcb: 0, pe: 0, se: 0 });
  function apply(fx, id, delta) {
    const e = EFFECT[id];
    if (e) { if (e[1] === '*') fx[e[0]] *= 1 + delta; else fx[e[0]] += delta; }
    return fx;
  }
  const effectsOf = set => {
    const fx = noEffects();
    for (const a of set.artifacts) apply(fx, a.family, a.delta);
    for (const s of set.stones) apply(fx, s.family, s.delta);
    return fx;
  };

  // What there is to choose from. Presets: the best of each family up to a rarity, unlimited stones.
  function presetPool(data, maxRarity, stoneTier) {
    const best = f => f.items.filter(i => i.rarity <= maxRarity).sort((a, b) => b.tier - a.tier || b.rarity - a.rarity)[0];
    return {
      artifacts: data.artifacts.map(f => ({ family: f.id, options: [{ family: f.id, ...best(f) }] })),
      stones: data.stones.map(f => ({ family: f.id, options: [{ family: f.id, ...f.items.find(i => i.tier === stoneTier), count: Infinity }] })),
    };
  }
  // From a player's inventory: Map of "afxId:level:rarity" -> count. Slotted stones count as available.
  function inventoryPool(data, have) {
    const count = (i, r) => have.get(`${i.afxId}:${i.level}:${r}`) || 0;
    const artifacts = [];
    for (const f of data.artifacts) {
      const owned = f.items.filter(i => count(i, i.rarity) > 0).map(i => ({ family: f.id, ...i }));
      const options = owned.filter(a => !owned.some(b => b !== a && b.delta >= a.delta && b.slots >= a.slots && (b.delta > a.delta || b.slots > a.slots)))
        .sort((a, b) => b.delta - a.delta).slice(0, 3);
      if (options.length) artifacts.push({ family: f.id, options });
    }
    const stones = data.stones.map(f => ({ family: f.id, options: f.items.filter(i => count(i, 0) > 0)
      .map(i => ({ family: f.id, ...i, count: count(i, 0) })).sort((a, b) => b.delta - a.delta) })).filter(s => s.options.length);
    return { artifacts, stones };
  }

  function* combinations(list, n, start = 0) {
    if (n === 0) { yield []; return; }
    for (let i = start; i <= list.length - n; i++) for (const rest of combinations(list, n - 1, i + 1)) yield [list[i], ...rest];
  }
  function* product(lists, i = 0) {
    if (i === lists.length) { yield []; return; }
    for (const x of lists[i]) for (const rest of product(lists, i + 1)) yield [x, ...rest];
  }

  // Best set for score(effects): every combination of the useful families (plus plain stone
  // holders); slots are filled one at a time with the stone that helps most.
  function bestSet(pool, nArtifacts, useful, usefulStones, score) {
    const families = pool.artifacts.filter(f => useful.includes(f.family));
    const holders = pool.artifacts.filter(f => !useful.includes(f.family))
      .map(f => ({ family: f.family, options: [[...f.options].sort((a, b) => b.slots - a.slots)[0]] }))
      .filter(f => f.options[0].slots > 0).sort((a, b) => b.options[0].slots - a.options[0].slots).slice(0, nArtifacts);
    const stones = pool.stones.filter(s => usefulStones.includes(s.family));
    const all = [...families, ...holders];
    let best = { artifacts: [], stones: [], score: score(noEffects()) };
    // shortlist: rate each combination with its slots full of one kind of stone, then fill the best ones properly
    const shortlist = [];
    for (const combo of combinations(all, Math.min(nArtifacts, all.length))) for (const artifacts of product(combo.map(f => f.options))) {
      const bare = noEffects();
      let slots = 0;
      for (const a of artifacts) { apply(bare, a.family, a.delta); slots += a.slots; }
      let rough = score(bare);
      for (const s of slots ? stones : []) {
        const fx = { ...bare };
        for (let left = slots, i = 0; left > 0 && i < s.options.length; i++) {
          const n = Math.min(left, s.options[i].count);
          for (let k = 0; k < n; k++) apply(fx, s.family, s.options[i].delta);
          left -= n;
        }
        rough = Math.max(rough, score(fx));
      }
      shortlist.push({ artifacts, rough });
    }
    shortlist.sort((a, b) => b.rough - a.rough);
    for (const { artifacts } of shortlist.slice(0, 30)) {
      const fx = noEffects();
      let slots = 0;
      for (const a of artifacts) { apply(fx, a.family, a.delta); slots += a.slots; }
      const used = new Map(), chosen = [];
      let cur = score(fx);
      for (; slots > 0; slots--) {
        let pick = null, pickScore = cur;
        for (const s of stones) {
          const o = s.options.find(x => (used.get(x) || 0) < x.count);
          if (!o) continue;
          const v = score(apply({ ...fx }, o.family, o.delta));
          if (v > pickScore) { pickScore = v; pick = o; }
        }
        if (!pick) break;
        used.set(pick, (used.get(pick) || 0) + 1);
        apply(fx, pick.family, pick.delta); chosen.push(pick); cur = pickScore;
      }
      if (cur > best.score) best = { artifacts, stones: chosen, score: cur };
    }
    return best;
  }

  // Longest boosts: the four artifacts with most slots, full of the best dilithium stones.
  function dilithium(pool, nArtifacts) {
    const slots = pool.artifacts.map(f => Math.max(...f.options.map(o => o.slots))).sort((a, b) => b - a).slice(0, nArtifacts).reduce((a, b) => a + b, 0);
    let left = slots, mult = 1;
    const used = {}; // tier -> number of stones
    for (const o of pool.stones.find(s => s.family === 'dilithium-stone')?.options || []) {
      const n = Math.min(left, o.count);
      mult *= (1 + o.delta) ** n; left -= n;
      if (n) used[o.tier] = n;
    }
    return { mult, stones: slots - left, used };
  }

  // ---------- boosts ----------
  function boostEffect(b, monocle) {
    const beacons = BEACON * b.beacon + EPIC_BEACON * b.epic || 1;
    const one = v => (v > 0 ? v * beacons * monocle : 1);
    return { feed: one(FEED * b.feed), soul: one(SOUL * b.soul), prism: one(PRISM * b.prism) };
  }
  const costOf = b => Object.keys(PRICE).reduce((s, k) => s + PRICE[k] * b[k], 0);
  function boostSets(strategy, slots, budget) {
    const out = [];
    for (let beacon = 0; beacon <= 3; beacon++) for (let epic = 0; epic <= 2; epic++) for (let prism = 0; prism <= 2; prism++)
      for (let soul = 0; soul <= 2; soul++) for (let feed = 0; feed <= 3; feed++) {
        const b = { feed, soul, prism, beacon, epic };
        if (feed + soul + prism + beacon + epic > slots || feed + soul === 0) continue;
        if (strategy.preload ? prism > 0 : prism === 0) continue;
        if (costOf(b) <= budget) out.push(b);
      }
    return out;
  }

  // ---------- simulation ----------
  // player: { se, pe, te, pro, epic: {soulFood, prophecy, prestige, multiplier, hatchery, calm, laying, lobby}, coll: {earnings, away, ihr, elr, ship, hab} }
  // opts:   { video, prestigeEvent, earningsEvent, duration, rebuild, hatchDelay, rcbUptime, rcbRamp, minAway, minRun, trains, ihrSet }
  function farm(data, player, opts, fx, away, trains) {
    const b = data.base, e = player.epic, c = player.coll;
    const lay = b.layPerMin * (1 + 0.05 * e.laying) * fx.elr * c.elr / 60;
    const shipCap = trains * 10 * b.shipPerCarMin * (1 + 0.05 * e.lobby) * c.ship / 60 / lay;
    const habs = b.habSpace * fx.hab * c.hab * (away ? 1 : 0.99); // online: leave room to run chickens
    const eb = se => 1 + se * (0.1 + 0.01 * e.soulFood + fx.se) * (1 + 0.05 + 0.01 * e.prophecy + fx.pe) ** player.pe * 1.01 ** player.te;
    const presence = away ? fx.away * c.away * (player.pro ? 1 : 0.5) : 1 + (b.rcb + 2 * e.multiplier + fx.rcb - 1) * opts.rcbUptime;
    const ihr = 4 * b.ihrPerHab * (1 + 0.05 * e.hatchery) * fx.ihr * c.ihr * 1.01 ** player.te / 60;
    return {
      cap: Math.min(habs, shipCap), habs, eb,
      ihr, calm: away ? 1 + 0.1 * e.calm : 1,
      perChickenSecond: b.eggValue * fx.ev * lay * presence * fx.feather * c.earnings * (opts.video ? 2 : 1) * opts.earningsEvent,
    };
  }

  function simulate(data, player, opts, strategy, boosts, fx, ihrFx, plan) {
    const T = BOOST_SECONDS * opts.duration;
    const first = farm(data, player, opts, fx, strategy.away, 17);
    const later = strategy.multi ? farm(data, player, opts, fx, strategy.away, opts.trains) : first;
    const on = boostEffect(boosts, fx.boost);
    const growth = first.ihr * on.prism * first.calm;
    const start1 = strategy.preload ? first.cap : 0;
    let start2 = 0;
    if (strategy.multi) {
      const re = strategy.swap ? { ...boosts, feed: 0, soul: 0, prism: 2 } : boosts;
      const rebuilt = farm(data, player, opts, ihrFx, false, opts.trains);
      start2 = Math.min(later.cap, rebuilt.ihr * boostEffect(re, ihrFx.boost).prism * Math.max(0, opts.rebuild - opts.hatchDelay));
    }
    const bonus = (1 + 0.1 * player.epic.prestige) * opts.prestigeEvent;
    const run = (n, t1, r, detail) => {
      let se = player.se, total = 0;
      const legs = [];
      for (let i = 0; i < n; i++) {
        const f = i ? later : first, t = i ? r : t1, p = i ? start2 : start1;
        // running chickens: the bonus climbs from 1 to max over rcbRamp seconds, i.e. half of that time is lost
        const lost = strategy.away ? 0 : chickenSeconds(p, growth, Math.min(t, opts.rcbRamp / 2), f.cap);
        const x = f.perChickenSecond * on.feed * on.soul * f.eb(se) * (chickenSeconds(p, growth, t, f.cap) - lost);
        const got = soulEggs(x) * bonus;
        if (detail) legs.push({ seconds: t, start: p, end: Math.min(f.cap, Math.max(p, p + growth * t)), earnings: x, se: got });
        se += got; total += got;
      }
      return detail ? { legs, total } : total;
    };
    if (!strategy.multi) return { n: 1, t1: T, r: 0, T, ...run(1, T, 0, true) };
    if (plan) return { total: run(plan.n, plan.t1, plan.r, false) };
    // number of legs and split of the time between the first leg (no rebuild) and the others
    let best = { total: -1 };
    const min = strategy.away ? opts.minAway : opts.minRun;
    for (let n = 1; n <= LEG_MAX; n++) {
      const time = T - (n - 1) * opts.rebuild;
      if (time < n * min) break;
      if (n === 1) { best = { n, t1: T, r: 0, total: run(1, T, 0, false) }; continue; }
      const rMax = (time - min) / (n - 1);
      for (let k = 0; k <= 40; k++) {
        const r = min + (rMax - min) * k / 40, t1 = time - (n - 1) * r;
        const total = run(n, t1, r, false);
        if (total > best.total) best = { n, t1, r, total };
      }
    }
    return { ...best, T, ...run(best.n, best.t1, best.r, true) };
  }

  const STONES = ['shell-stone', 'tachyon-stone', 'soul-stone', 'prophecy-stone'];
  function usefulFor(s) {
    const a = ['demeters-necklace', 'tungsten-ankh', 'quantum-metronome', 'phoenix-feather', 'dilithium-monocle', 'book-of-basan', 'ornate-gusset',
      ...(s.away ? ['lunar-totem'] : ['vial-martian-dust']), ...(s.preload ? [] : ['the-chalice'])];
    return [a, [...STONES, s.away ? 'lunar-stone' : 'terra-stone', ...(s.preload ? [] : ['life-stone'])]];
  }

  // The whole answer for one strategy: best boosts within the budget, best artifacts, best leg plan.
  // pool.fixed = { prestige, hatchery } uses those sets as they are instead of searching.
  function solve(data, player, opts, strategy, pool, budget) {
    const nArt = player.pro ? 4 : 2, slots = player.pro ? 5 : 2;
    if (!player.pro && !strategy.standard) return null;
    const fixed = pool.fixed;
    const ihrSet = !strategy.multi ? null : fixed ? fixed.hatchery : bestSet(pool, nArt, ['the-chalice', 'dilithium-monocle'], ['life-stone'], fx => fx.ihr * fx.boost);
    const ihrBest = ihrSet && effectsOf(ihrSet);
    const candidates = strategy.swap ? [{ feed: 1, soul: 1, prism: 0, beacon: 3, epic: 0 }] : boostSets(strategy, slots, budget);
    if (!candidates.length) return null;
    const sim = (b, set, plan) => { const fx = effectsOf(set); return simulate(data, player, opts, strategy, b, fx, opts.ihrSet ? ihrBest || fx : fx, plan); };
    const [arts, stones] = usefulFor(strategy);
    let set = fixed ? fixed.prestige : { artifacts: [], stones: [] }, ranked;
    for (let pass = 0; pass < 2 && !fixed; pass++) {
      ranked = candidates.map(b => ({ boosts: b, cost: costOf(b), total: sim(b, set).total })).sort((x, y) => y.total - x.total || x.cost - y.cost);
      const b = ranked[0].boosts, plan = sim(b, set);
      set = bestSet(pool, nArt, arts, stones, fx => simulate(data, player, opts, strategy, b, fx, opts.ihrSet ? ihrBest || fx : fx, plan).total);
    }
    ranked = candidates.map(b => ({ boosts: b, cost: costOf(b), total: sim(b, set).total })).sort((x, y) => y.total - x.total || x.cost - y.cost);
    const boosts = ranked[0].boosts, result = sim(boosts, set);
    // the same gear and boosts, played slower: longer rebuilds, a less steady running chicken bonus
    const slower = { ...opts, rebuild: opts.rebuild + 30, hatchDelay: opts.hatchDelay + 15, rcbUptime: opts.rcbUptime * 0.8, rcbRamp: opts.rcbRamp * 1.5 };
    const fxs = effectsOf(set), slow = simulate(data, player, slower, strategy, boosts, fxs, opts.ihrSet ? ihrBest || fxs : fxs);
    let cost = costOf(boosts);
    if (strategy.swap) cost += PRICE.prism + (result.n - 1) * (2 * PRICE.prism + PRICE.feed + PRICE.soul);
    else if (strategy.preload) cost += FILL_COST;
    // cheaper boost sets worth knowing: at least a quarter of the best, each 10% better than every cheaper one
    const ladder = [];
    if (!strategy.swap) {
      let top = ranked[0].total / 4 / 1.1;
      for (const c of [...ranked].sort((x, y) => x.cost - y.cost || y.total - x.total)) if (c.total > top * 1.1 || c === ranked[0]) { top = c.total; ladder.push({ ...c, cost: c.cost + (strategy.preload ? FILL_COST : 0) }); }
    }
    return { strategy, boosts, cost, slow: { total: slow.total, n: slow.n }, set, ihrSet: opts.ihrSet ? ihrSet : null, effects: fxs, ladder, ...result };
  }

  const api = { STRATEGIES, soulEggs, chickenSeconds, presetPool, inventoryPool, dilithium, solve, simulate, effectsOf, noEffects, farm, costOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Sim = api;
})(this);
