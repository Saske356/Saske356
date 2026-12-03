"""Проверка стратегии из видео: «пробой диапазона первых двух 15-минутных свечей, винрейт 81%».

Правила из ролика:
  * берём первые две 15-минутные свечи сессии, их максимум и минимум — диапазон;
  * ждём 15-минутную свечу, которая закроется выше диапазона (покупаем) или ниже (продаём);
  * стоп — на противоположной границе диапазона, тейк — маленький («10 пунктов»).
Для крипты «10 пунктов» переводим в доли диапазона и в проценты цены, проверяем несколько вариантов.

Честность:
  * вход по открытию свечи после пробоя;
  * если стоп и тейк задеты в одной свече, считаем, что первым сработал стоп;
  * комиссия 0,05% + проскальзывание 0,02% на вход и на выход;
  * одна сделка в день, сделка не закрылась до конца суток — закрываем по рынку;
  * сессии: начало суток UTC и открытие Нью-Йорка (9:30 по Нью-Йорку).

Запуск:  python orb_backtest.py
"""

import csv
import io
import os
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache")
BASE = "https://data.binance.vision/data/futures/um/monthly/klines"
SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "DOGEUSDT"]
FEE = 0.0007
RISK = 0.01          # рискуем 1% счёта в сделке (стоп = −1%)


def download(symbol: str) -> pd.DataFrame:
    path = os.path.join(CACHE, f"{symbol}-15m.csv")
    if not os.path.exists(path):
        today = date.today()
        months = [(y, m) for y in range(2022, today.year + 1) for m in range(1, 13) if (y, m) < (today.year, today.month)]

        def get(ym):
            url = f"{BASE}/{symbol}/15m/{symbol}-15m-{ym[0]}-{ym[1]:02d}.zip"
            try:
                raw = urllib.request.urlopen(url, timeout=60).read()
            except urllib.error.HTTPError:
                return []
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                return [l.split(",")[:5] for l in z.read(z.namelist()[0]).decode().splitlines() if l[:1].isdigit()]

        with ThreadPoolExecutor(6) as pool:
            rows = [r for part in pool.map(get, months) for r in part]
        os.makedirs(CACHE, exist_ok=True)
        with open(path, "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["time", "open", "high", "low", "close"])
            w.writerows(rows)
    df = pd.read_csv(path)
    t = df.pop("time")
    df.index = pd.to_datetime(np.where(t > 10**14, t // 1000, t), unit="ms", utc=True)
    return df[~df.index.duplicated()].sort_index()


def trades(df: pd.DataFrame, session: str, tp_kind: str, tp: float) -> list[dict]:
    """tp_kind: 'range' — тейк в долях диапазона; 'pct' — тейк в % цены."""
    local = df.tz_convert("America/New_York") if session == "ny" else df
    out = []
    for day, d in local.groupby(local.index.date):
        if session == "ny":
            d = d.between_time("09:30", "23:59")
            if len(d) == 0 or d.index[0].strftime("%H:%M") != "09:30":
                continue
        if len(d) < 6:
            continue
        hi, lo = d.high.iloc[:2].max(), d.low.iloc[:2].min()
        rest = d.iloc[2:]
        o, h, l, c = (rest[k].to_numpy() for k in ("open", "high", "low", "close"))
        for i in range(len(rest) - 1):
            side = 1 if c[i] > hi else -1 if c[i] < lo else 0
            if not side:
                continue
            entry = o[i + 1]
            stop = lo if side > 0 else hi
            dist = tp * (hi - lo) if tp_kind == "range" else tp / 100 * entry
            target = entry + side * dist
            risk = side * (entry - stop)
            if risk <= 0:            # вход уже за стопом (гэп) — пропускаем день
                break
            exit_, how = c[-1], "конец дня"
            for j in range(i + 1, len(rest)):
                if (l[j] <= stop) if side > 0 else (h[j] >= stop):
                    exit_, how = stop, "стоп"
                    break
                if (h[j] >= target) if side > 0 else (l[j] <= target):
                    exit_, how = target, "тейк"
                    break
            gross = side * (exit_ - entry)
            r = (gross - FEE * (entry + exit_)) / risk        # результат в «рисках» (R)
            out.append({"day": pd.Timestamp(day), "r": r, "how": how, "win": r > 0})
            break
    return out


def summary(ts: list[dict]) -> dict:
    if not ts:
        return {}
    r = np.array([t["r"] for t in ts])
    eq = np.cumprod(1 + RISK * r)
    years = max((ts[-1]["day"] - ts[0]["day"]).days / 365, 0.1)
    return {"сделок": len(r), "винрейт": (r > 0).mean(), "средний R": r.mean(),
            "итог": eq[-1], "в год": eq[-1] ** (1 / years) - 1,
            "просадка": (eq / np.maximum.accumulate(eq) - 1).min(),
            "тейков": np.mean([t["how"] == "тейк" for t in ts])}


def main():
    variants = [("range", x) for x in (0.1, 0.25, 0.5, 1.0, 2.0)] + [("pct", x) for x in (0.1, 0.2, 0.5)]
    for sym in SYMBOLS:
        df = download(sym)
        print(f"\n===== {sym}: 15 минут, {df.index[0]:%Y-%m} … {df.index[-1]:%Y-%m}; риск {RISK:.0%} счёта на сделку =====")
        print(f"{'сессия':10} {'тейк':>16} {'сделок':>7} {'винрейт':>8} {'средн. R':>9} {'100 $ →':>9} {'в год':>7} {'просадка':>9}")
        for session in ("utc", "ny"):
            for kind, x in variants:
                s = summary(trades(df, session, kind, x))
                tp = f"{x}× диапазона" if kind == "range" else f"{x}% цены"
                print(f"{'начало UTC' if session == 'utc' else 'Нью-Йорк':10} {tp:>16} {s['сделок']:>7} {s['винрейт']:>8.0%}"
                      f" {s['средний R']:>+9.3f} {100 * s['итог']:>8.0f}$ {s['в год']:>+7.0%} {s['просадка']:>9.0%}")


if __name__ == "__main__":
    main()
