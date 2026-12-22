# Soul Egg Calculator (Egg, Inc.)

How many soul eggs does a prestige actually give? Wasmegg's Smart Assistant tells you which artifact set is
best; this estimates the **number** for seven ways to prestige: preloaded, all-in-one and multistige, each with
running chickens or lunar (offline), plus lunar multistige with swapped boosts. For each one it finds the best
boosts within a GE limit, the best artifacts and stones, and the best number of legs.

## Model

- `soul-eggs/sim.js` is the model, without any page code. `node soul-eggs/test.js` checks it against numbers published on the wiki.
- Soul eggs = 10^-1.26 × earnings^0.21 × Prestige Bonus × event (above 1e60 bocks; all lower brackets included).
- Defaults for a multistige leg come from the wiki: 90 s from prestige to a finished Universe farm, then at least 60 s
  offline. That the hatcheries only count for the last 50 of those 90 s is fitted to the wiki's 2.5B chickens.
- Not documented anywhere, so assumed: the offline earnings follow the growing population, the running chicken bonus
  takes 20 s to climb, and all research is affordable on every leg. Drones are left out.
- "Custom" lets you pick every artifact, stone, dilithium stone and colleggtible tier yourself; the sets are then used as they
  are for every strategy.
- With "My inventory", the hatchery set and the prestige set are chosen separately, so they may want the same stones.

## Data

`soul-eggs/data/game.json` is built from [wasmegg-carpet](https://github.com/carpetsage/egg) (MIT, see [`LICENSE-wasmegg`](../LICENSE-wasmegg)):

```bash
git clone --depth 1 https://github.com/carpetsage/egg wasmegg
```

```bash
python3 tools/build_soul_eggs.py wasmegg
```

Formula and strategies: [Egg, Inc. wiki](https://egg-inc.fandom.com/wiki/Prestige). Not affiliated with Auxbrain.
