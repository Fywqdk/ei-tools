#!/usr/bin/env python3
"""Build soul-eggs/data/game.json from a wasmegg-carpet/egg checkout.

    git clone --depth 1 https://github.com/carpetsage/egg wasmegg
    python3 tools/build_soul_eggs.py wasmegg
"""
import base64, json, math, struct, sys
from pathlib import Path

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "soul-eggs" / "data" / "game.json"

research = {r["id"]: r for r in json.loads((src / "lib/researches.json").read_text())}


def at_max(r):
    if r["levels_compound"] == "additive":
        return 1 + r["levels"] * r["per_level"]
    return r["per_level"] ** r["levels"]


common = [r for r in research.values() if r["type"] == "common"]
prod = lambda cat: math.prod(at_max(r) for r in common if cat in r["categories"].split(","))
IHR = ["internal_hatchery1", "internal_hatchery2", "internal_hatchery3", "internal_hatchery4", "internal_hatchery5", "neural_linking"]
RCB = ["coordinated_clucking", "motivational_clucking", "enlightened_chickens"]
HAB = ["hab_capacity1", "microlux", "grav_plating", "wormhole_dampening"]
SHIP = ["leafsprings", "lightweight_boxes", "driver_training", "super_alloy", "quantum_storage", "hover_upgrades",
        "dark_containment", "neural_net_refine", "hyper_portalling"]
base = {  # Universe farm with all common research maxed, before epic research
    "eggValue": 1e14 * prod("egg_value"),
    "layPerMin": 2 * prod("egg_laying_rate"),
    "ihrPerHab": sum(research[i]["levels"] * research[i]["per_level"] for i in IHR),
    "rcb": 5 + sum(research[i]["levels"] * research[i]["per_level"] for i in RCB),
    "habSpace": 4 * 6e8 * math.prod(at_max(research[i]) for i in HAB),
    "shipPerCarMin": 5e7 * math.prod(at_max(research[i]) for i in SHIP),
}

data = json.loads((src / "wasmegg/_common/eiafx/eiafx-data.json").read_text())
artifacts, stones = [], []
for f in data["artifact_families"]:
    tiers = []
    for t in f["tiers"]:
        for e in t.get("effects") or []:
            tiers.append({"tier": t["tier_number"], "afxId": t["afx_id"], "level": t["afx_level"], "rarity": e["afx_rarity"],
                          "delta": e["effect_delta"], "slots": e.get("slots") or 0, "name": t["name"], "size": e["effect_size"]})
    if not tiers:
        continue
    (stones if f["id"].endswith("-stone") else artifacts).append({"id": f["id"], "name": f["name"], "items": tiers})


def fields(b):
    i = 0
    def varint():
        nonlocal i
        r = s = 0
        while True:
            c = b[i]; i += 1
            r |= (c & 127) << s; s += 7
            if c < 128: return r
    while i < len(b):
        k = varint(); wire = k & 7
        if wire == 0: v = varint()
        elif wire == 1: v = struct.unpack("<d", b[i:i + 8])[0]; i += 8
        elif wire == 5: v = struct.unpack("<f", b[i:i + 4])[0]; i += 4
        else: n = varint(); v = b[i:i + n]; i += n
        yield k >> 3, v


DIM = {1: "earnings", 2: "away", 3: "ihr", 4: "elr", 5: "ship", 6: "hab"}
eggs = []
for raw in json.loads((src / "periodicals/data/customeggs.json").read_text()):
    m = list(fields(base64.b64decode(raw)))
    buffs = [dict(fields(v)) for k, v in m if k == 8]
    if buffs and buffs[0].get(1) in DIM:
        name = next(v for k, v in m if k == 2).decode()
        eggs.append({"id": next(v for k, v in m if k == 1).decode(), "name": name if "." in name else name.capitalize(), "dim": DIM[buffs[0][1]], "values": [round(b[2], 6) for b in buffs]})

out.write_text(json.dumps({"base": base, "artifacts": artifacts, "stones": stones, "eggs": eggs}, indent=1) + "\n")
print(base, len(artifacts), "artifact families,", len(stones), "stones,", len(eggs), "colleggtibles")
