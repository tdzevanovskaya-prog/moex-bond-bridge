import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests

BASE = "https://iss.moex.com/iss/engines/stock/markets/bonds/securities.json"
ISINS_FILE = Path("isins.txt")
OUTPUT_FILE = Path("data/moex.json")

SECURITY_FIELDS = [
    "SECID", "ISIN", "SHORTNAME", "COUPONPERCENT", "COUPONPERIOD",
    "NEXTCOUPON", "MATDATE", "PREVLEGALCLOSEPRICE", "YIELDATPREVWAPRICE"
]

def block_to_dicts(block):
    if not block:
        return []
    cols = block.get("columns", [])
    return [dict(zip(cols, row)) for row in block.get("data", [])]

def main():
    wanted = {
        line.strip()
        for line in ISINS_FILE.read_text(encoding="utf-8").splitlines()
        if line.strip()
    }
    if not wanted:
        raise RuntimeError("isins.txt пустой")

    found = {}
    start = 0
    limit = 100

    session = requests.Session()
    session.headers.update({"User-Agent": "MOEX-Google-Sheets-Bridge/1.0"})

    while True:
        params = {
            "iss.meta": "off",
            "iss.only": "securities",
            "securities.columns": ",".join(SECURITY_FIELDS),
            "start": start,
            "limit": limit,
        }
        response = session.get(BASE, params=params, timeout=30)
        response.raise_for_status()
        payload = response.json()
        rows = block_to_dicts(payload.get("securities"))

        if not rows:
            break

        for row in rows:
            isin = str(row.get("ISIN") or "").strip()
            if isin in wanted:
                found[isin] = {
                    "isin": isin,
                    "secid": row.get("SECID"),
                    "name": row.get("SHORTNAME") or "",
                    "coupon_percent": row.get("COUPONPERCENT"),
                    "coupon_period_days": row.get("COUPONPERIOD"),
                    "next_coupon": row.get("NEXTCOUPON"),
                    "maturity_date": row.get("MATDATE"),
                    "previous_close_price_percent": row.get("PREVLEGALCLOSEPRICE"),
                    "effective_yield_percent": row.get("YIELDATPREVWAPRICE"),
                }

        if len(rows) < limit:
            break
        start += len(rows)

    missing = sorted(wanted - set(found))
    result = {
        "source": "MOEX ISS",
        "updated_at_utc": datetime.now(timezone.utc).isoformat(),
        "requested_count": len(wanted),
        "found_count": len(found),
        "missing_isins": missing,
        "bonds": found,
    }

    OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_FILE.write_text(
        json.dumps(result, ensure_ascii=False, indent=2),
        encoding="utf-8"
    )

    print(f"Получено {len(found)} из {len(wanted)} ISIN")
    if missing:
        print("Не найдены:", ", ".join(missing))
    if not found:
        raise RuntimeError("MOEX не вернула ни одной бумаги из списка")

if __name__ == "__main__":
    main()
