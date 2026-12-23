# Missing Contracts (Egg, Inc.)

Shows which Egg, Inc. contracts a player is missing, which rewards are still
unclaimed, and when each contract is expected to return. Active co-ops are listed
first, with a link to the coop tracker and the expected completion time. Contracts with a
colleggtible egg show the player's tier for that egg, and can be filtered to colleggtibles
that aren't maxed yet. A chart beside the summary shows the player's expected Eggs of
Prophecy over time, with and without Ultra (without Ultra, a contract expected as
Ultra-only counts at its next non-Ultra run, which the list also shows). The tiles add up the missing
rewards for the contracts the filters show, and a list below them names the boosts and epic research. Epic research levels
beyond the player's max are paid in golden eggs at the price of the last level, per the wiki's Contracts page. Those
prices are worked out from the wiki's totals, since prices rise evenly per level; for Prestige Bonus, Hold to Research and
FTL Drive Upgrades more than one price fits the total, and the most likely one is used.

Contracts are tagged with their season and can be filtered by it. Since Winter 2025 each season gives one Egg of Prophecy at
a set contract score (CS), depending on the grade the player started the season in; it can still be earned when the season's
contracts return. The game no longer sends the
season totals with the backup, so the page adds up the best score of each of the season's contracts, and takes the
starting grade from the first one played. The page shows the score so far and estimates when the goal is reached: contracts not played yet, in the
order they are expected, each giving the median score of the player's latest 20. That date is what the chart uses. A
season that can't be reached that way is left out of the chart. Goals come from `periodicals/data/contractseasons.json`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshot-dark.jpg">
  <img alt="Screenshot of Missing Contracts: summary tiles beside a chart of expected Eggs of Prophecy with and without Ultra, filters and the list of missing contracts with egg icons, missing rewards and expected dates" src="screenshot-light.jpg">
</picture>

Filtered to colleggtibles that aren't maxed yet:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshot-colleggtibles-dark.jpg">
  <img alt="Screenshot with the Colleggtibles filter set to 'not maxed', showing six Lithium contracts with a 'Colleggtible · Vehicle cost · 0/4' badge" src="screenshot-colleggtibles-light.jpg">
</picture>

## Demo data

`?demo` shows `contracts/demo-snapshot.json`, a saved snapshot of one account. It only holds what the page needs. To make a
new one, do a lookup, run `exportSnapshot()` in the browser console and save the output there.

## Credits

This app stands on the shoulders of other people's work:

- **[Magma & Sudomeapizza's contract predictor](https://docs.google.com/spreadsheets/d/12S27vKAJW4P1odWh0CtfEZftv5rI9m2VG6A4122qkrA/htmlview)**
  – the expected return dates and Ultra predictions follow the rotation rules
  worked out in their sheet. With Magma's blessing the app calculates them itself
  from the contract list instead of reading the sheet:
  - Contracts without PE (including seasonal ones) return one per Wednesday,
    oldest last run first.
  - PE contracts return on Fridays in two queues, one for contracts whose last run
    was Ultra and one for the rest, one from each queue per week. Each queue keeps
    its spacing, and Ultra is expected to alternate.
  - After an Ultra run a contract joins the end of the other Friday queue, which
    gives the date players without Ultra can expect it.
  - Contracts drop at 09:00 Pacific time; a slot that has passed before the
    contract list shows the release is marked as "should be out now".

  Checked against the sheet on 2 December 2026: 439 of 451 dates were identical,
  all non-PE dates were within a week, and the 8 PE misses were four same-week pairs
  where the contract data and the sheet disagree about which one last ran as Ultra.
  The same rules are written up by people behind Wasmegg; their algorithm gives the
  same dates for all 445 contracts, and the contract data shows Ultra alternating on
  every Friday re-run since August 2026.
- **[Wasmegg-Carpet](https://wasmegg-carpet.netlify.app/)** by
  [CarpetSage](https://github.com/carpetsage) ([wasmegg-carpet/egg](https://github.com/wasmegg-carpet/egg)),
  which builds on [wasmegg](https://github.com/fanaticscripter/egg) by
  [@mk2 (fanaticscripter)](https://github.com/fanaticscripter):
  - `ei.proto` is copied from there.
  - The contract catalogue (`periodicals/data/contracts.json`) is fetched from there.
  - The API calls, the logic for played/missing contracts (*past-contracts*) and
    the expected completion time calculation (*eicoop* / the coop tracker) are
    ported from there.
  - Active co-ops link to the [coop tracker](https://eicoop-carpet.netlify.app/).
  - Colleggtible tiers use the custom egg list (`periodicals/data/customeggs.json`) and the
    farm size thresholds from `lib/collegtibles.ts`.
  - The egg icons are loaded from the asset host Wasmegg-Carpet uses
    (`eggincassets.pages.dev`), with the same file mapping as `lib/eggs.ts`.

  Wasmegg-Carpet is released under the MIT licence; the original licence text is
  in [`LICENSE-wasmegg`](../LICENSE-wasmegg).
- **[The Egg, Inc. wiki](https://egg-inc.fandom.com/wiki/Contracts)** and its editors – what maxed epic
  research pays in golden eggs, and how season rewards work.

Not affiliated with Auxbrain. Egg, Inc. is a trademark of Auxbrain Inc.
