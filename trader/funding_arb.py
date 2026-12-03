"""Сбор фандинга без ставки на направление: купили монету на споте + такой же шорт на фьючерсах.
Цена монеты нам безразлична (одна нога зарабатывает, другая теряет столько же),
а лонги на фьючерсах платят шортам «фандинг» каждые 8 (4, 1) часов, когда ставка положительная.

Данные: архив Binance, ставки фандинга всех бессрочных USDT-фьючерсов, у которых есть и спот
(в том числе давно удалённых с торгов), с 2022 года. Плюс дневные свечи фьючерса: проверить,
не ликвидировали бы шорт на резком пампе.

Варианты:
  * «просто держать» связку на BTC или ETH всё время;
  * «охота»: каждый день берём N монет с самым высоким фандингом за прошлые K дней (если выше порога),
    выходим, когда фандинг упал вдвое ниже порога. Параметры подбираем на 2022–2023, проверяем на 2024–2026.

Честность:
  * решение по прошлым дням, деньги — за следующий день;
  * отрицательный фандинг, пока держим, платим мы;
  * вход и выход стоят COST от суммы позиции (спот 0,1% + фьючерс 0,05% + проскальзывание, туда и обратно);
  * капитал: половина на спот, половина — залог под шорт с плечом x1, поэтому доход на капитал вдвое
    меньше дохода на позицию;
  * ликвидация шорта x1 — если монета за время удержания выросла в 2 раза (по дневному максимуму).
    Залог шорта сгорает, но спот вырос на столько же, так что связка в целом примерно в нуле;
    штраф ликвидации и проскальзывание при срочной продаже спота считаем как LIQ_LOSS позиции.
Не учтено: разница цен спота и фьючерса при входе и выходе, проценты на свободные USDT, риск биржи.

Запуск:  python funding_arb.py
"""

import io
import os
import re
import sys
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache", "funding")
ARCHIVE = "https://data.binance.vision/data"
LIST = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix={}&marker={}"
START = (2022, 1)
COST = 0.005          # туда и обратно, от суммы позиции
SPLIT = 0.5           # доля капитала, которая реально «стоит в позиции» (x1: половина спот, половина залог)
LIQ_LOSS = 0.05      # потеря при ликвидации шорта, доля позиции
IN_SAMPLE = ("2022-01-01", "2023-12-31")
OUT_SAMPLE = ("2024-01-01", "2099-01-01")


# ---------- данные ----------

def listdir(prefix: str) -> list[str]:
    out, marker = [], ""
    while True:
        x = urllib.request.urlopen(LIST.format(prefix, marker), timeout=60).read().decode()
        out += [p.rstrip("/").split("/")[-1] for p in re.findall(r"<Prefix>([^<]*)</Prefix>", x)[1:]]
        if "<IsTruncated>true" not in x:
            return out
        marker = re.findall(r"<NextMarker>([^<]*)</NextMarker>", x)[0]


def months():
    y, m = START
    t = date.today()
    while (y, m) < (t.year, t.month):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def _rows(url: str) -> list[list[str]]:
    for attempt in range(3):
        try:
            raw = urllib.request.urlopen(url, timeout=60).read()
            break
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return []
        except Exception:
            pass
    else:
        return []
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        return [l.split(",") for l in z.read(z.namelist()[0]).decode().splitlines() if l[:1].isdigit()]


def _ms(x: str) -> int:
    v = int(x)
    return v // 1000 if v > 10**14 else v


def download() -> None:
    os.makedirs(CACHE, exist_ok=True)
    fut = [s for s in listdir("data/futures/um/monthly/fundingRate/") if s.endswith("USDT")]
    spot = set(listdir("data/spot/monthly/klines/"))
    syms = [s for s in fut if s in spot]
    print(f"монет с фьючерсом и спотом: {len(syms)}", flush=True)

    def one(sym):
        path = os.path.join(CACHE, sym + ".csv")
        if os.path.exists(path):
            return
        fr, kl = [], []
        for y, m in months():
            fr += [(_ms(r[0]), float(r[2])) for r in _rows(
                f"{ARCHIVE}/futures/um/monthly/fundingRate/{sym}/{sym}-fundingRate-{y}-{m:02d}.zip")]
            kl += [(_ms(r[0]), float(r[2]), float(r[4])) for r in _rows(
                f"{ARCHIVE}/futures/um/monthly/klines/{sym}/1d/{sym}-1d-{y}-{m:02d}.zip")]
        f = pd.DataFrame(fr, columns=["t", "rate"])
        f["day"] = pd.to_datetime(f.t, unit="ms", utc=True).dt.floor("D")
        daily = f.groupby("day").rate.sum().rename("funding")
        k = pd.DataFrame(kl, columns=["t", "high", "close"])
        k.index = pd.to_datetime(k.pop("t"), unit="ms", utc=True)
        df = pd.concat([daily, k[~k.index.duplicated()]], axis=1).sort_index()
        df.to_csv(path)

    with ThreadPoolExecutor(16) as pool:
        for i, _ in enumerate(pool.map(one, syms), 1):
            if i % 50 == 0:
                print(f"  скачано {i}/{len(syms)}", flush=True)


def load() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    f, h, c = {}, {}, {}
    for name in sorted(os.listdir(CACHE)):
        df = pd.read_csv(os.path.join(CACHE, name), index_col=0, parse_dates=True)
        if df.empty:
            continue
        s = name[:-4]
        f[s], h[s], c[s] = df.funding, df.high, df.close
    return pd.DataFrame(f), pd.DataFrame(h), pd.DataFrame(c)


# ---------- симуляция ----------

def hunt(f, high, close, n, k, thr, span=None):
    """Капитал по дням (старт 1.0) и журнал. thr — порог среднего дневного фандинга."""
    sig = f.rolling(k, min_periods=k).mean().shift(1)      # только прошлые дни
    prev = close.shift(1)
    days = f.index if span is None else f.loc[span[0]:span[1]].index
    eq, slots, curve = 1.0, {}, []
    log = {"входов": 0, "ликвидаций": 0, "фандинг": 0.0, "издержки": 0.0, "потери на ликвидациях": 0.0}
    for d in days:
        s = sig.loc[d]
        # выход: фандинг упал или монета пропала
        for sym in list(slots):
            if not (s.get(sym, np.nan) >= thr / 2) or np.isnan(close.at[d, sym]):
                c_ = slots.pop(sym)["w"] * COST / 2 * SPLIT
                eq -= c_
                log["издержки"] += c_
        # вход: лучшие по фандингу
        free = n - len(slots)
        if free > 0:
            cand = s.drop(list(slots), errors="ignore")
            cand = cand[(cand >= thr) & close.loc[d].reindex(cand.index).notna()].nlargest(free)
            for sym in cand.index:
                entry = prev.at[d, sym]                        # входим в начале дня по вчерашнему закрытию
                slots[sym] = {"w": eq / n, "entry": close.at[d, sym] if np.isnan(entry) else entry}
                c_ = slots[sym]["w"] * COST / 2 * SPLIT
                eq -= c_
                log["издержки"] += c_
                log["входов"] += 1
        # доход за день
        for sym in list(slots):
            w = slots[sym]["w"]
            if high.at[d, sym] >= 2 * slots[sym]["entry"]:          # шорт x1 ликвидирован
                loss = w * SPLIT * (LIQ_LOSS + COST / 2)
                eq -= loss
                log["потери на ликвидациях"] += loss
                slots.pop(sym)
                log["ликвидаций"] += 1
                continue
            fr = f.at[d, sym]
            got = w * SPLIT * (0.0 if np.isnan(fr) else fr)
            eq += got
            log["фандинг"] += got
        curve.append(eq)
    return pd.Series(curve, index=days), log


def hold(f, sym, span):
    r = f[sym].loc[span[0]:span[1]].fillna(0)
    return (1 - COST / 2 * SPLIT) + (r * SPLIT).cumsum()


def yearly(curve: pd.Series) -> float:
    days = (curve.index[-1] - curve.index[0]).days or 1
    return curve.iloc[-1] ** (365 / days) - 1 if curve.iloc[-1] > 0 else -1.0


def dd(curve):
    return (curve / curve.cummax() - 1).min()


def main():
    if "--cached" not in sys.argv:
        download()
    f, high, close = load()
    f = f.loc["2022-01-01":]
    high, close = high.reindex(f.index), close.reindex(f.index)
    print(f"\n{f.shape[1]} монет, {f.index[0]:%Y-%m-%d} … {f.index[-1]:%Y-%m-%d}. "
          f"Издержки входа+выхода {COST:.1%} позиции; в позиции {SPLIT:.0%} капитала.\n")

    print("1) Просто держать связку всё время (доход на капитал в год):")
    for sym in ("BTCUSDT", "ETHUSDT"):
        for name, span in (("2022–23", IN_SAMPLE), ("2024–26", OUT_SAMPLE)):
            c = hold(f, sym, span)
            print(f"   {sym:9} {name}: {yearly(c):+.1%} в год, худшая просадка {dd(c):.1%}")

    print("\n2) Охота за высоким фандингом. Подбор на 2022–23:")
    grid = [(n, k, thr) for n in (3, 5, 10) for k in (1, 3, 7) for thr in (0.0005, 0.001, 0.002, 0.005)]
    res = []
    for n, k, thr in grid:
        c, log = hunt(f, high, close, n, k, thr, IN_SAMPLE)
        res.append((yearly(c), n, k, thr, dd(c), log))
    res.sort(reverse=True)
    for y, n, k, thr, d, log in res[:5]:
        print(f"   {n:>2} монет, среднее за {k} дн., порог {thr * 100:.2f}%/день ({thr * 365:.0%} год.): "
              f"{y:+.1%} в год, просадка {d:.1%}, входов {log['входов']}, ликвидаций {log['ликвидаций']}")
    y, n, k, thr, _, _ = res[0]
    print(f"\n   Лучшее на 2022–23 проверяем на 2024–26 (эти годы при подборе не использовались):")
    c, log = hunt(f, high, close, n, k, thr, OUT_SAMPLE)
    print(f"   {yearly(c):+.1%} в год, просадка {dd(c):.1%}, входов {log['входов']}, ликвидаций {log['ликвидаций']}")
    print(f"   Из чего (доли стартового капитала): фандинг {log['фандинг']:+.1%}, издержки −{log['издержки']:.1%},"
          f" ликвидации −{log['потери на ликвидациях']:.1%}")
    print("   По годам:", ", ".join(f"{yr}: {g.iloc[-1] / g.iloc[0] - 1:+.0%}" for yr, g in c.groupby(c.index.year)))
    allout = sorted(yearly(hunt(f, high, close, n2, k2, t2, OUT_SAMPLE)[0]) for n2, k2, t2 in grid)
    print(f"   Разброс всех {len(grid)} вариантов на 2024–26: от {allout[0]:+.1%} до {allout[-1]:+.1%} в год,"
          f" медиана {allout[len(allout) // 2]:+.1%}")


if __name__ == "__main__":
    main()
