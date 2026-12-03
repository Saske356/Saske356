"""Часовые свечи и ставки фандинга бессрочных фьючерсов (USDT-M) из архива Binance.

Запуск:  python futures_data.py   — скачает BTC и ETH в cache/
"""

import csv
import io
import os
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache")
BASE = "https://data.binance.vision/data/futures/um/monthly"
SYMBOLS = ["BTCUSDT", "ETHUSDT"]
START = (2020, 1)


def months(until: date):
    y, m = START
    while (y, m) < (until.year, until.month):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def _zip_rows(url: str):
    try:
        raw = urllib.request.urlopen(url, timeout=60).read()
    except urllib.error.HTTPError as e:
        if e.code == 404:  # архив за последний месяц ещё не выложен
            return []
        raise
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        lines = z.read(z.namelist()[0]).decode().splitlines()
    return [l.split(",") for l in lines if l and l[0].isdigit()]


def _ms(x: str) -> int:
    v = int(x)
    return v // 1000 if v > 10**14 else v  # в новых файлах время в микросекундах


def download(symbol: str, until: date | None = None) -> None:
    until = until or date.today()
    os.makedirs(CACHE, exist_ok=True)
    ym = list(months(until))
    with ThreadPoolExecutor(4) as pool:
        klines = pool.map(lambda p: _zip_rows(f"{BASE}/klines/{symbol}/1h/{symbol}-1h-{p[0]}-{p[1]:02d}.zip"), ym)
        funding = pool.map(lambda p: _zip_rows(
            f"{BASE}/fundingRate/{symbol}/{symbol}-fundingRate-{p[0]}-{p[1]:02d}.zip"), ym)
        klines, funding = list(klines), list(funding)
    with open(os.path.join(CACHE, f"{symbol}-1h.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["time", "open", "high", "low", "close"])
        seen = set()
        for rows in klines:
            for r in rows:
                t = _ms(r[0])
                if t not in seen:
                    seen.add(t)
                    w.writerow([t, r[1], r[2], r[3], r[4]])
    with open(os.path.join(CACHE, f"{symbol}-funding.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["time", "rate"])
        for rows in funding:
            for r in rows:
                w.writerow([_ms(r[0]), r[2]])


def load(symbol: str):
    """Часовые свечи (UTC) с колонкой funding: ставка, списанная в начале этого часа (0, если не было)."""
    import pandas as pd
    k = pd.read_csv(os.path.join(CACHE, f"{symbol}-1h.csv"))
    k.index = pd.to_datetime(k.pop("time"), unit="ms", utc=True)
    k = k.sort_index()
    fr = pd.read_csv(os.path.join(CACHE, f"{symbol}-funding.csv"))
    fr.index = pd.to_datetime(fr.pop("time"), unit="ms", utc=True).dt.floor("h")
    fr = fr[~fr.index.duplicated()]["rate"]
    k["funding"] = fr.reindex(k.index).fillna(0.0)
    return k


if __name__ == "__main__":
    for s in SYMBOLS:
        download(s)
        df = load(s)
        print(f"{s}: {len(df)} часов, {df.index[0]:%Y-%m-%d} … {df.index[-1]:%Y-%m-%d}, "
              f"выплат фандинга {int((df.funding != 0).sum())}, средняя ставка {df.funding[df.funding != 0].mean():.5%}")
