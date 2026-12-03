"""Бэктест фьючерсов: лонг и шорт, плечо от x1 до x50, с ликвидациями, комиссиями и фандингом.

Запуск:  python futures_data.py && python futures_backtest.py

Правила честности те же:
  * сигнал по закрытию часа, вход по открытию следующего часа;
  * комиссия тейкера 0,05% + проскальзывание 0,02% на вход и на выход;
  * фандинг по настоящим ставкам Binance каждые 8 часов (лонг платит, шорт получает, если ставка > 0);
  * ликвидация, если в течение часа цена хоть раз дошла до уровня, где маржа кончается
    (поддерживающая маржа 0,5%); после ликвидации счёт мёртв, денег больше нет;
  * лучшее сочетание стратегии и плеча выбираем по 2020–2022, проверяем на 2023–2026.
"""

import itertools

import numpy as np
import pandas as pd

import futures_data

FEE = 0.0007        # 0,05% комиссия + 0,02% проскальзывание, на каждую сторону сделки
MAINT = 0.005       # поддерживающая маржа
LEVERAGES = [1, 2, 3, 5, 10, 20, 50]
IN_SAMPLE = ("2020-01-01", "2022-12-31")
OUT_SAMPLE = ("2023-01-01", "2099-01-01")
START = 100.0


# ---------- сигналы: +1 лонг, −1 шорт, 0 вне рынка; решение по закрытию часа ----------

def ema_cross(df, fast, slow, **_):
    f = df.close.ewm(span=fast, adjust=False).mean()
    s = df.close.ewm(span=slow, adjust=False).mean()
    return np.sign(f - s)


def daily_trend(df, days, long_only=False, **_):
    sma = df.close.rolling(days * 24).mean()
    pos = np.where(df.close > sma, 1.0, 0.0 if long_only else -1.0)
    return pd.Series(np.where(sma.isna(), 0.0, pos), index=df.index)


def breakout(df, hours, **_):
    hi = df.high.rolling(hours).max().shift(1)
    lo = df.low.rolling(hours).min().shift(1)
    pos, out = 0.0, []
    for c, h, l in zip(df.close.to_numpy(), hi.to_numpy(), lo.to_numpy()):
        if c > h:
            pos = 1.0
        elif c < l:
            pos = -1.0
        out.append(pos)
    return pd.Series(out, index=df.index)


def rsi_revert(df, low, high, **_):
    d = df.close.diff()
    up = d.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / 14, adjust=False).mean()
    r = (100 - 100 / (1 + up / dn)).to_numpy()
    pos, out = 0.0, []
    for x in r:
        if pos == 0 and x < low:
            pos = 1.0
        elif pos == 0 and x > high:
            pos = -1.0
        elif (pos == 1 and x > 50) or (pos == -1 and x < 50):
            pos = 0.0
        out.append(pos)
    return pd.Series(out, index=df.index)


FAMILIES = {
    "Пересечение средних (лонг/шорт)": (ema_cross, [dict(fast=f, slow=s) for f, s in
                                                   [(12, 48), (24, 96), (48, 192), (96, 384)]]),
    "Тренд по дневной средней (лонг/шорт)": (daily_trend, [dict(days=d) for d in (20, 50, 100)]),
    "Тренд по дневной средней (только лонг)": (daily_trend, [dict(days=d, long_only=True) for d in (20, 50, 100)]),
    "Пробой диапазона (лонг/шорт)": (breakout, [dict(hours=h) for h in (24, 72, 168, 336)]),
    "Отскок от перекупленности RSI": (rsi_revert, [dict(low=l, high=h) for l, h in ((20, 80), (25, 75), (30, 70))]),
}


# ---------- движок ----------

def simulate(df: pd.DataFrame, signal: pd.Series, lev: float):
    """Возвращает (капитал по часам, время ликвидации или None, число сделок)."""
    o, h, l, c = (df[k].to_numpy() for k in ("open", "high", "low", "close"))
    fund = df.funding.to_numpy()
    sig = signal.reindex(df.index).fillna(0).to_numpy()
    cash, side, qty, entry = START, 0.0, 0.0, 0.0
    curve = np.empty(len(df))
    curve[0] = cash
    liquidated, trades = None, 0
    for i in range(1, len(df)):
        want = sig[i - 1]
        if want != side and cash > 0:
            if side:  # закрываем старую позицию по открытию часа
                cash += side * qty * (o[i] - entry) - FEE * qty * o[i]
                side, qty = 0.0, 0.0
                trades += 1
            if want and cash > 0:
                qty = lev * cash / o[i]
                entry, side = o[i], want
                cash -= FEE * qty * o[i]
                trades += 1
        if side:
            if fund[i]:
                cash -= side * qty * o[i] * fund[i]
            worst = l[i] if side > 0 else h[i]
            if cash + side * qty * (worst - entry) <= MAINT * qty * worst:
                liquidated = df.index[i]
                cash, side, qty = 0.0, 0.0, 0.0
                curve[i:] = 0.0
                break
        curve[i] = cash + side * qty * (c[i] - entry)
    return pd.Series(curve, index=df.index), liquidated, trades


def summary(curve, liq, trades):
    days = (curve.index[-1] - curve.index[0]).days or 1
    end = curve.iloc[-1] / START
    daily = curve.resample("D").last()
    dret = daily.pct_change().dropna()
    return {
        "итог": end,
        "в год": end ** (365 / days) - 1 if end > 0 else -1.0,
        "просадка": (curve / curve.cummax() - 1).min(),
        "ликвидация": liq,
        "сделок в год": trades * 365 / days,
        "дней x2": int((dret >= 1).sum()),
        "дней -50%": int((dret <= -0.5).sum()),
    }


def run(df, fn, kw, lev, span):
    sig = fn(df, **kw)                       # сигнал считаем по всей истории (разгон средних)
    part = df.loc[span[0]:span[1]]
    return summary(*simulate(part, sig.loc[part.index], lev))


def fmt(s):
    if s["ликвидация"] is not None:
        return f"ЛИКВИДАЦИЯ {s['ликвидация']:%d.%m.%Y}"
    return f"{s['итог'] * START:>9,.0f} $ ({s['в год'] * 100:+.0f}%/год, просадка {s['просадка'] * 100:.0f}%)"


def main():
    for sym in futures_data.SYMBOLS:
        df = futures_data.load(sym)
        print(f"\n=========== {sym}: старт 100 $, {df.index[0]:%Y-%m} … {df.index[-1]:%Y-%m} ===========")
        hold = {span: run(df, lambda d: pd.Series(1.0, index=d.index), {}, 1, span) for span in (IN_SAMPLE, OUT_SAMPLE)}
        print(f"{'Просто держать (лонг x1)':40} 2020–22: {fmt(hold[IN_SAMPLE]):48} 2023–26: {fmt(hold[OUT_SAMPLE])}")

        all_runs = []
        for name, (fn, grid) in FAMILIES.items():
            for kw, lev in itertools.product(grid, LEVERAGES):
                s_in = run(df, fn, kw, lev, IN_SAMPLE)
                all_runs.append((name, kw, lev, s_in))
        best = max(all_runs, key=lambda r: r[3]["итог"])
        name, kw, lev, s_in = best
        fn = FAMILIES[name][0]
        s_out = run(df, fn, kw, lev, OUT_SAMPLE)
        print(f"\nЛучшее из {len(all_runs)} сочетаний на 2020–22: {name}, {kw}, плечо x{lev}")
        print(f"   2020–22: {fmt(s_in)}")
        print(f"   2023–26 (новые данные): {fmt(s_out)}")

        print(f"\nКак плечо меняет ту же стратегию ({name}, {kw}):")
        for L in LEVERAGES:
            a, b = run(df, fn, kw, L, IN_SAMPLE), run(df, fn, kw, L, OUT_SAMPLE)
            print(f"   x{L:<3} 2020–22: {fmt(a):48} 2023–26: {fmt(b):48} дней x2: {a['дней x2'] + b['дней x2']},"
                  f" дней −50%: {a['дней -50%'] + b['дней -50%']}")

        liq = sum(1 for r in all_runs if r[3]["ликвидация"] is not None)
        print(f"\nЛиквидировано на 2020–22: {liq} из {len(all_runs)} сочетаний.")
        for L in LEVERAGES:
            rs = [r for r in all_runs if r[2] == L]
            dead = sum(1 for r in rs if r[3]["ликвидация"] is not None)
            print(f"   плечо x{L:<3}: ликвидировано {dead} из {len(rs)}")


if __name__ == "__main__":
    main()
