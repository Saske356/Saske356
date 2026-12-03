"""Лаборатория: угадывают ли индикаторы направление следующей минуты лучше монетки.

Для бинарников с выплатой +80% окупается только точность выше 1 / 1,8 = 55,6%.

Запуск:  python minute_lab.py          — скачать минутки за 30 дней (MEXC) и проверить
         python minute_lab.py --cached  — без скачивания

Честность:
  * сигнал считается только по уже закрытым минутам, ставка — на следующую минуту;
  * ничьи (цена не изменилась) не считаются ни выигрышем, ни проигрышем;
  * правила и их направление выбираем на первой половине дней, проверяем на второй.
"""

import json
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd

from paper_futures import API, COINS

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache", "min1")
DAYS = 30
PAYOUT = 0.8
BREAKEVEN = 1 / (1 + PAYOUT)


# ---------- данные ----------

def _chunk(coin: str, start: int) -> pd.DataFrame:
    url = f"{API}/kline/{coin}_USDT?interval=Min1&start={start}&end={start + 1999 * 60}"
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                d = json.load(r)["data"]
            break
        except Exception:
            time.sleep(2 ** attempt)
    else:
        raise RuntimeError(f"не скачалось: {url}")
    return pd.DataFrame({k: d[k] for k in ("time", "open", "high", "low", "close", "vol")})


def download(coin: str) -> None:
    now = int(time.time()) // 60 * 60
    starts = range(now - DAYS * 86400, now, 2000 * 60)
    with ThreadPoolExecutor(4) as pool:
        parts = list(pool.map(lambda s: _chunk(coin, s), starts))
    df = pd.concat(parts).drop_duplicates("time").sort_values("time")
    df = df[df.time < now - 60]                      # последняя минута ещё не закрыта
    os.makedirs(CACHE, exist_ok=True)
    df.to_csv(os.path.join(CACHE, f"{coin}.csv"), index=False)


def load(coin: str) -> pd.DataFrame:
    df = pd.read_csv(os.path.join(CACHE, f"{coin}.csv"))
    df.index = pd.to_datetime(df.pop("time"), unit="s", utc=True)
    return df


# ---------- индикаторы: +1 «вверх», −1 «вниз», 0 «не ставим» ----------

def rsi(c, n):
    d = c.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn)


def zone(x, low, high):
    """Ниже low → +1, выше high → −1 (ставка на возврат)."""
    return pd.Series(np.where(x < low, 1, np.where(x > high, -1, 0)), index=x.index)


def rules(df: pd.DataFrame) -> dict[str, pd.Series]:
    c, o, h, l, v = df.close, df.open, df.high, df.low, df.vol
    move = np.sign(c.diff())
    ema = lambda n: c.ewm(span=n, adjust=False).mean()
    mid, sd = c.rolling(20).mean(), c.rolling(20).std()
    macd = ema(12) - ema(26)
    stoch = 100 * (c - l.rolling(14).min()) / (h.rolling(14).max() - l.rolling(14).min())
    rng = (h - l)
    body = c - o
    streak = move.groupby((move != move.shift()).cumsum()).cumcount() + 1
    big = body.abs() > 2 * body.abs().rolling(60).mean()
    spike = v > 3 * v.rolling(60).mean()
    r = {
        "Прошлая минута": move,
        "Последние 3 минуты": np.sign(c - c.shift(3)),
        "Последние 15 минут": np.sign(c - c.shift(15)),
        "Последний час": np.sign(c - c.shift(60)),
        "RSI(14) 30/70": zone(rsi(c, 14), 30, 70),
        "RSI(7) 20/80": zone(rsi(c, 7), 20, 80),
        "RSI(2) 10/90": zone(rsi(c, 2), 10, 90),
        "Боллинджер 20/2": zone((c - mid) / sd, -2, 2),
        "Боллинджер 20/3": zone((c - mid) / sd, -3, 3),
        "Стохастик 20/80": zone(stoch, 20, 80),
        "EMA 9/21": np.sign(ema(9) - ema(21)),
        "Цена выше EMA 50": np.sign(c - ema(50)),
        "Цена выше EMA 200": np.sign(c - ema(200)),
        "MACD": np.sign(macd - macd.ewm(span=9, adjust=False).mean()),
        "3+ свечи одного цвета": move.where(streak >= 3, 0),
        "5+ свечей одного цвета": move.where(streak >= 5, 0),
        "Большая свеча": np.sign(body).where(big, 0),
        "Всплеск объёма": move.where(spike, 0),
        "Длинная тень снизу (пин-бар)": pd.Series(np.where((np.minimum(o, c) - l) > 0.6 * rng, 1,
                                                  np.where((h - np.maximum(o, c)) > 0.6 * rng, -1, 0)), index=df.index),
    }
    r["RSI(14) + Боллинджер вместе"] = r["RSI(14) 30/70"].where(r["RSI(14) 30/70"] == r["Боллинджер 20/2"], 0)
    r["RSI(7) по тренду EMA 200"] = r["RSI(7) 20/80"].where(r["RSI(7) 20/80"] == r["Цена выше EMA 200"], 0)
    return {k: pd.Series(s, index=df.index).fillna(0) for k, s in r.items()}


# ---------- проверка ----------

def score(sig: pd.Series, nxt: pd.Series) -> tuple[int, int]:
    """(угадано, не угадано) для ставок «по сигналу» без ничьих."""
    m = (sig != 0) & (nxt != 0)
    hit = int((sig[m] == nxt[m]).sum())
    return hit, int(m.sum()) - hit


def acc(h, m):
    return h / (h + m) if h + m else float("nan")


def ev(p):
    return p * PAYOUT - (1 - p)        # средний результат на 1 $ ставки


def main():
    if "--cached" not in sys.argv:
        for coin in COINS:
            download(coin)
            print("скачал", coin, flush=True)
    res: dict[str, dict] = {}
    total_ties = total = 0
    for coin in COINS:
        df = load(coin)
        nxt = np.sign(df.close.shift(-1) - df.close)
        total_ties += int((nxt == 0).sum())
        total += len(nxt)
        cut = df.index[0] + (df.index[-1] - df.index[0]) / 2
        for name, sig in rules(df).items():
            a = res.setdefault(name, {"in": [0, 0], "out": [0, 0], "coins": {}})
            for part, mask in (("in", df.index < cut), ("out", df.index >= cut)):
                h, m = score(sig[mask], nxt[mask])
                a[part][0] += h
                a[part][1] += m
            h, m = score(sig[df.index >= cut], nxt[df.index >= cut])
            a["coins"][coin] = acc(h, m)

    df0 = load(COINS[0])
    print(f"\nМинутки MEXC, {len(COINS)} монет, {df0.index[0]:%d.%m} … {df0.index[-1]:%d.%m.%Y}. "
          f"Ничьих (цена не сдвинулась): {total_ties / total:.0%} минут.")
    print(f"Чтобы бинарник с выплатой +{PAYOUT:.0%} окупался, нужно угадывать ≥ {BREAKEVEN:.1%}.\n")
    print("Направление правила (по сигналу или против) выбрано на первой половине дней.\n")
    print(f"{'правило':32} {'как ставим':>10} {'1-я половина':>13} {'2-я (проверка)':>15} {'ставок':>8}"
          f" {'на 1 $':>7} {'монет >55,6%':>13}")
    rows = []
    for name, a in res.items():
        p_in = acc(*a["in"])
        flip = p_in < 0.5                            # против сигнала угадывал бы чаще
        h, m = a["out"]
        if flip:
            h, m = m, h
            p_in = 1 - p_in
        p_out = acc(h, m)
        good = sum(1 for x in a["coins"].values() if (1 - x if flip else x) > BREAKEVEN)
        rows.append((p_out, name, "против" if flip else "по сигналу", p_in, h + m, good))
    for p_out, name, how, p_in, n, good in sorted(rows, reverse=True):
        print(f"{name:32} {how:>10} {p_in:>12.1%} {p_out:>14.1%} {n:>8} {ev(p_out):>+6.3f} {good:>6} из {len(COINS)}")
    best = max(rows)
    print(f"\nЛучшее на проверке: «{best[1]}» ({best[2]}) — {best[0]:.1%}, "
          f"это {ev(best[0]):+.3f} $ на каждый 1 $ ставки.")


if __name__ == "__main__":
    main()
