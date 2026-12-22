# EI Tools (Egg, Inc.)

Three calculators for Egg, Inc. on one site:

| Page | What it does |
|---|---|
| [`/contracts/`](docs/contracts.md) | **Missing Contracts:** which contracts you are missing, their rewards and when they are expected back |
| [`/materials/`](docs/materials.md) | **Material Farming:** which rocket, duration and target farms an ingredient or stone fastest |
| [`/soul-eggs/`](docs/soul-eggs.md) | **Soul Egg Calculator:** soul eggs per prestige, with the best boosts and artifacts per strategy |

Plain HTML and JavaScript with no build step, and one Python server that uses only the standard library.
Your Egg, Inc. ID is remembered across the three pages.

## Run it

```bash
python3 server.py        # then open http://localhost:8000
```

### On a server

With Docker Compose:

```bash
git clone https://github.com/Fywqdk/ei-tools && cd ei-tools && docker compose up -d --build
```

To update:

```bash
git pull && docker compose up -d --build
```

The container runs as an unprivileged user with a read-only file system. `compose.yaml` publishes port 8000 on the
machine itself only. If your reverse proxy runs in Docker, put both on the same network instead and point the proxy at
`http://ei-tools:8000`.

| Setting | Default | |
|---|---|---|
| `PORT`, `HOST` | `8000`, `127.0.0.1` | where to listen (`0.0.0.0` in the container) |
| `TRUST_PROXY` | `0` (`1` in `compose.yaml`) | number of reverse proxies that add `X-Forwarded-For`. Use 0 if visitors reach the server directly, or they can fake their address |

`/healthz` answers `ok`.

## Security

- **Data shown on the pages** (player names, co-op codes, contract names, error messages) is escaped. A
  Content-Security-Policy only allows scripts from the server itself; protobufjs is included in `shared/`.
- **Only listed files are served**, and only three Egg, Inc. API calls are forwarded: `/ei/bot_first_contact`,
  `/ei_ctx/get_contracts_archive` and `/ei/coop_status`. Requests from other websites are refused.
- **Limits:** 60 API calls per visitor and 600 in total per 10 minutes, 8 KB per request, 10 seconds to send it.
  When all 128 connections are in use, the oldest slow one is closed, so idle connections can't lock others out. This does not
  stop a large attack; that is a job for the proxy or a service in front of it.
- **Egg, Inc. IDs** work much like a password. They are saved in the visitor's browser and pass through the server to
  auxbrain.com, but are not stored or logged. The access log has the visitor's IP address and the path.

## Data

- The contract list and custom eggs are fetched from [wasmegg-carpet/egg](https://github.com/wasmegg-carpet/egg) and kept for 15 minutes.
- `materials/data/materials.json` is rebuilt daily by a GitHub Action. A running server picks up the new file from this
  repository within 6 hours, without a restart.
- `soul-eggs/data/game.json` is built by hand with `tools/build_soul_eggs.py`, e.g. when a new colleggtible comes out.
- Egg and artifact icons are loaded by the browser from `eggincassets.pages.dev`.

## Tests

```bash
python3 -m unittest && node soul-eggs/test.js
```

## Licences

`ei.proto`, data and ported logic come from Wasmegg-Carpet (MIT, [`LICENSE-wasmegg`](LICENSE-wasmegg)); protobufjs 7.6.6 is
BSD-3-Clause ([`LICENSE-protobufjs`](LICENSE-protobufjs)). Credits are on each page and in [`docs/`](docs).
Not affiliated with Auxbrain. Egg, Inc. is a trademark of Auxbrain Inc.
