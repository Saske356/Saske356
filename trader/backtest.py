"""Честный бэктест простых крипто-стратегий на дневных свечах.

Запуск:  python data.py && python backtest.py

Что сделано, чтобы результат не врал:
  * сигнал по закрытию дня, сделка только по закрытию СЛЕДУЮЩЕГО дня;
  * комиссия + проскальзывание на каждую сделку (по умолчанию 0,15% от суммы);
  * в списке монет есть и те, что потом упали или пропали;
  * параметры выбираются на 2018–2021, а оценка идёт на 2022–2026, которые
    при выборе не использовались (проверка «вне выборки»);
  * сравнение с простым «купил биткоин и держу».
Без плеча и без шортов: только спот, деньги либо в монетах, либо в USDT.
"""

import itertools
import sys

import numpy as np
import pandas as pd

import data

COST = 0.0015            # комиссия 0,1% + проскальзывание 0,05% на каждую сделку
IN_SAMPLE = ("2018-03-01", "2021-12-31")
OUT_SAMPLE = ("2022-01-01", "2099-01-01")


# ---------- движок ----------

def simulate(prices: pd.DataFrame, targets: pd.DataFrame, cost: float = COST) -> pd.Series:
    """Капитал по дням. targets: желаемые доли по закрытию дня (NaN = «ничего не менять»).

    Сделка исполняется на закрытии следующего дня. Между сделками доли «плывут» вместе с ценами.
    Если монету сняли с торгов, пока она в портфеле, считаем, что продали по последней цене.
    """
    targets = targets.shift(1)  # решили сегодня, торгуем завтра
    rets = prices.pct_change(fill_method=None)
    cols = list(prices.columns)
    w = np.zeros(len(cols))           # доли монет, остальное USDT
    equity, curve = 1.0, []
    last_target = None
    for i, day in enumerate(prices.index):
        if i:
            r = rets.iloc[i].to_numpy()
            gone = np.isnan(r) & (w > 0)
            r = np.nan_to_num(r)
            grown = w * (1 + r)
            total = grown.sum() + (1 - w.sum())
            equity *= total
            w = grown / total
            w[gone] = 0.0               # продали по последней цене, деньги ушли в USDT
        t = targets.iloc[i]
        if not t.isna().all():
            tv = t.fillna(0).to_numpy()
            avail = ~np.isnan(prices.iloc[i].to_numpy())
            tv = np.where(avail, tv, 0.0)
            if last_target is None or not np.allclose(tv, last_target):
                traded = np.abs(tv - w).sum()
                equity *= 1 - cost * traded
                w = tv.copy()
                last_target = tv
        curve.append(equity)
    return pd.Series(curve, index=prices.index)


def stats(curve: pd.Series) -> dict:
    curve = curve / curve.iloc[0]
    days = (curve.index[-1] - curve.index[0]).days or 1
    daily = curve.pct_change().dropna()
    sharpe = daily.mean() / daily.std() * np.sqrt(365) if daily.std() > 0 else 0.0
    dd = (curve / curve.cummax() - 1).min()
    return {"итог": curve.iloc[-1], "в год": curve.iloc[-1] ** (365 / days) - 1,
            "просадка": dd, "шарп": sharpe}


def period(curve: pd.Series, span) -> pd.Series:
    return curve.loc[span[0]:span[1]]


# ---------- стратегии ----------

def hold_btc(p, **_):
    t = pd.DataFrame(np.nan, index=p.index, columns=p.columns)
    t.iloc[0] = 0
    t.loc[t.index[0], "BTC"] = 1
    return t


def sma_btc(p, n):
    """Держим биткоин, пока цена выше средней за n дней, иначе сидим в USDT."""
    t = pd.DataFrame(0.0, index=p.index, columns=p.columns)
    t["BTC"] = (p["BTC"] > p["BTC"].rolling(n).mean()).astype(float)
    return t


def sma_basket(p, n):
    """Каждая монета в своей доле 1/N, пока она выше своей средней за n дней."""
    sma = p.rolling(n).mean()
    on = (p > sma) & sma.notna()
    avail = p.notna() & sma.notna()
    return on.astype(float).div(avail.sum(axis=1).replace(0, np.nan), axis=0).fillna(0)


def momentum(p, lookback, top, regime):
    """Раз в неделю берём top лучших монет за lookback дней (только с ростом).
    Если биткоин ниже средней за regime дней, весь портфель в USDT."""
    ret = p / p.shift(lookback) - 1
    btc_ok = p["BTC"] > p["BTC"].rolling(regime).mean()
    t = pd.DataFrame(np.nan, index=p.index, columns=p.columns)
    for day in p.index[p.index.day_of_week == 0]:
        row = pd.Series(0.0, index=p.columns)
        if btc_ok.loc[day]:
            r = ret.loc[day].dropna()
            best = r[r > 0].nlargest(top)
            if len(best):
                row[best.index] = 1 / top
        t.loc[day] = row
    return t


def rsi(series, n):
    d = series.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    down = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / down)


def rsi_dip_btc(p, level, exit_n=5, trend=200):
    """Покупаем биткоин на резком падении (RSI(2) ниже level) в восходящем тренде,
    продаём, когда цена вернулась выше средней за exit_n дней."""
    c = p["BTC"]
    r = rsi(c, 2)
    up = c > c.rolling(trend).mean()
    exit_ = c > c.rolling(exit_n).mean()
    pos, out = 0.0, []
    for i in range(len(c)):
        if pos == 0 and up.iloc[i] and r.iloc[i] < level:
            pos = 1.0
        elif pos == 1 and exit_.iloc[i]:
            pos = 0.0
        out.append(pos)
    t = pd.DataFrame(0.0, index=p.index, columns=p.columns)
    t["BTC"] = out
    return t


FAMILIES = {
    "Тренд по биткоину (средняя)": (sma_btc, {"n": [20, 50, 100, 150, 200]}),
    "Тренд по корзине монет": (sma_basket, {"n": [20, 50, 100, 150, 200]}),
    "Моментум: лучшие монеты недели": (momentum, {"lookback": [14, 30, 60, 90], "top": [1, 3, 5],
                                                   "regime": [50, 100, 200]}),
    "Покупка просадок биткоина (RSI)": (rsi_dip_btc, {"level": [5, 10, 20, 30]}),
}


def grid(params):
    keys = list(params)
    for combo in itertools.product(*(params[k] for k in keys)):
        yield dict(zip(keys, combo))


def pct(x):
    return f"{x * 100:+.0f}%"


def main(cost=COST):
    p = data.load()
    if p.empty:
        sys.exit("Нет данных. Сначала запусти: python data.py")
    p = p.loc[IN_SAMPLE[0]:]
    print(f"Данные: {p.index[0].date()} … {p.index[-1].date()}, монет: {p.shape[1]}, "
          f"издержки на сделку: {cost * 100:.2f}%\n")

    bench = simulate(p, hold_btc(p), cost)
    rows = []
    for name, (fn, params) in FAMILIES.items():
        results = []
        for kw in grid(params):
            curve = simulate(p, fn(p, **kw), cost)
            results.append((kw, stats(period(curve, IN_SAMPLE)), stats(period(curve, OUT_SAMPLE)), curve))
        best = max(results, key=lambda r: r[1]["шарп"])  # выбираем ТОЛЬКО по 2018–2021
        oos_all = [r[2]["в год"] for r in results]
        rows.append((name, best, oos_all))

    def line(label, s_in, s_out):
        print(f"{label:34} | 2018–21: {pct(s_in['в год']):>6} в год, просадка {pct(s_in['просадка']):>5}"
              f" | 2022–26: {pct(s_out['в год']):>6} в год, просадка {pct(s_out['просадка']):>5},"
              f" шарп {s_out['шарп']:.2f}")

    print("Сравнение. Слева период, на котором подбирали параметры, справа проверка на новых данных.\n")
    line("Купил биткоин и держишь", stats(period(bench, IN_SAMPLE)), stats(period(bench, OUT_SAMPLE)))
    for name, (kw, s_in, s_out, _), oos_all in rows:
        line(name, s_in, s_out)
        params = ", ".join(f"{k}={v}" for k, v in kw.items())
        print(f"{'':34}   параметры: {params}; разброс 2022–26 по всем вариантам: "
              f"{pct(min(oos_all))} … {pct(max(oos_all))} в год")
    return p, bench, rows


if __name__ == "__main__":
    main(float(sys.argv[1]) if len(sys.argv) > 1 else COST)
