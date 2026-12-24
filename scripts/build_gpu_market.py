#!/usr/bin/env python3
"""Collect public marketplace observations; no credentials or rentals."""
import argparse
import datetime as dt
import json
import math
import re
from pathlib import Path
from urllib.request import Request, urlopen

URL = "https://server.aquanode.io/api/v1/marketplace"
MODELS = {"B300", "B200", "H200", "H100", "A100", "L40S", "L4", "PRO6000", "RTX5090", "RTX4090", "MI300X"}
COUNTS = {1, 2, 4, 8}
KST = dt.timezone(dt.timedelta(hours=9))
LEVELS = {"HIGH", "MEDIUM", "LOW", "NONE", "UNKNOWN"}

def number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)

def clean(v, limit=70):
    return str(v or "")[:limit].strip()

def normalize(data):
    if data.get("success") is not True or not isinstance(data.get("data"), list) or not data["data"]:
        raise ValueError("invalid or empty marketplace response")
    rows = []
    for x in data["data"]:
        if not isinstance(x, dict):
            continue
        model, count = x.get("gpuShortName"), x.get("gpuCount")
        if model not in MODELS or count not in COUNTS or isinstance(count, bool):
            continue
        if x.get("type") not in {"instant", "spot"} or x.get("connectorVerified") is not True:
            continue
        p, basis = x.get("price"), x.get("priceBasis")
        if not number(p) or p <= 0 or basis not in {"node", "gpu"}:
            continue
        provider = clean(x.get("provider"), 40)
        if not re.fullmatch(r"[a-z0-9_-]+", provider):
            continue
        memory = clean(x.get("gpuMemory"))
        # Preserve source-reported VRAM and units; don't equate GB with GiB.
        if re.fullmatch(r"\d+(\.\d+)?", memory):
            memory += " GB (단위 미표기)"
        level = x.get("availabilityLevel")
        level = level if level in LEVELS else None
        available = x.get("available")
        qty = int(available) if number(available) and available >= 0 and int(available) == available else None
        if level == "NONE":
            state = "none" if not qty else "unknown"
        elif level == "UNKNOWN":
            state = "unknown"
        elif qty and qty > 0:
            state = "reported"
        elif level in {"HIGH", "MEDIUM", "LOW"}:
            state = level.lower()
        else:
            state = "unknown"
        rows.append({"model": model, "memory": memory or "미표기", "count": count,
                     "provider": provider, "region": clean(x.get("region") or x.get("location_id")) or "미표기",
                     "tier": clean(x.get("cloud_type")) or "", "market": x["type"],
                     "state": state, "quantity": qty if state == "reported" else None,
                     "price": round(p / count if basis == "node" else p, 6)})
    if not rows:
        raise ValueError("no supported validated marketplace rows")
    # Never add overlapping offer quantities; retain distinct reported rows (dedup exact aliases).
    return sorted({json.dumps(r, sort_keys=True, ensure_ascii=False): r for r in rows}.values(),
                  key=lambda r: (r["model"], r["count"], r["provider"], r["memory"], r["region"], r["price"]))

def summary(rows):
    groups = {}
    for r in rows:
        key = "|".join((r["model"],r["memory"],str(r["count"]),r["market"]))
        g = groups.setdefault(key, {"prices": [], "providers": set(), "indicated": set()})
        if r["state"] == "reported":
            g["prices"].append(r["price"])
            g["providers"].add(r["provider"])
        elif r["state"] in {"high","medium","low"}:
            g["indicated"].add(r["provider"])
    return {k: {"min": min(g["prices"]) if g["prices"] else None,
                "providers": len(g["providers"]),
                "indicated": len(g["indicated"] - g["providers"])} for k,g in sorted(groups.items())}

def update(old, payload, now, error=None):
    if old.get("schema") != 1:
        old = {}
    result = {"schema": 1, "attempted_at": now.isoformat(), "error": error,
              "latest": old.get("latest"), "days": old.get("days", [])}
    if payload is None:
        return result
    rows = normalize(payload)
    day = now.astimezone(KST).date().isoformat()
    result["latest"] = {"checked_at": now.isoformat(), "source_timestamp": clean(payload.get("timestamp")),
                        "rows": rows}
    days = {x["date"]: x for x in result["days"] if isinstance(x,dict) and isinstance(x.get("date"),str)}
    days[day] = {"date":day, "checked_at":now.isoformat(),"groups":summary(rows)}
    result["days"] = [days[k] for k in sorted(days)[-90:]]
    return result

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--input", type=Path)
    args=p.parse_args()
    old=json.loads(args.out.read_text()) if args.out.exists() else {}
    now=dt.datetime.now(dt.timezone.utc)
    try:
        if args.input:
            payload=json.loads(args.input.read_text())
        else:
            with urlopen(Request(URL, headers={"User-Agent":"RestatoLabsNotes/1.0 (public market snapshots)","Accept":"application/json"}), timeout=35) as resp:
                payload=json.loads(resp.read(20_000_000))
        result=update(old,payload,now)
        print("GPU rows:",len(result["latest"]["rows"]), "providers:",len({x["provider"] for x in result["latest"]["rows"]}))
    except Exception as e:
        result=update(old,None,now,type(e).__name__)
        print("GPU fetch failed:", type(e).__name__)
    args.out.parent.mkdir(parents=True,exist_ok=True)
    tmp=args.out.with_suffix(".tmp")
    tmp.write_text(json.dumps(result,ensure_ascii=False,separators=(",",":"))+"\n")
    tmp.replace(args.out)
if __name__=="__main__":
    main()
