"""Машинное обучение: можно ли по многим признакам сразу угадать следующую минуту.

Запуск:  python minute_lab.py   (скачать минутки)  &&  python ml_lab.py

Признаки: прошлые движения монеты за 1…60 минут, RSI, Боллинджер, стохастик, объём,
размер свечи и теней, время суток и движения биткоина и эфира («BTC ведёт, альты догоняют»).
Обучаем на первой половине дней, проверяем на второй. Ничьи не считаем.
Отдельно смотрим самые уверенные прогнозы: часто модель угадывает только там.
"""

import os
import pickle
import sys

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

import minute_lab as L

BREAKEVEN = L.BREAKEVEN
MODEL = os.path.join(L.HERE, "cache", "ml_model.pkl")
TOP = 0.05          # в живой игре ставим только 5% самых уверенных прогнозов


def features(df: pd.DataFrame, btc: pd.DataFrame, eth: pd.DataFrame) -> pd.DataFrame:
    c, o, h, l, v = df.close, df.open, df.high, df.low, df.vol
    r = np.log(c).diff()
    vol = r.rolling(60).std() + 1e-12
    f = {}
    for k in (1, 2, 3, 5, 15, 60):
        f[f"ret{k}"] = (np.log(c) - np.log(c.shift(k))) / vol
    for name, x in (("btc", btc), ("eth", eth)):
        xr = np.log(x.close).diff().reindex(df.index)
        xv = xr.rolling(60).std() + 1e-12
        for k in (1, 2, 3):
            f[f"{name}{k}"] = xr.shift(k - 1) / xv
        f[f"{name}_gap"] = f[f"{name}1"] - f["ret1"]          # монета отстала от BTC/ETH
    f["rsi14"] = L.rsi(c, 14)
    f["rsi7"] = L.rsi(c, 7)
    f["rsi2"] = L.rsi(c, 2)
    f["bb"] = (c - c.rolling(20).mean()) / c.rolling(20).std()
    f["stoch"] = (c - l.rolling(14).min()) / (h.rolling(14).max() - l.rolling(14).min())
    f["volx"] = v / v.rolling(60).mean()
    rng = (h - l).replace(0, np.nan)
    f["body"] = (c - o) / rng
    f["upper"] = (h - np.maximum(o, c)) / rng
    f["lower"] = (np.minimum(o, c) - l) / rng
    f["range"] = np.log(h / l) / vol
    f["hour"] = df.index.hour
    return pd.DataFrame(f, index=df.index).replace([np.inf, -np.inf], np.nan)


def save_model() -> None:
    """Обучить бустинг на всех 30 днях и сохранить с порогом уверенности для живой игры."""
    a, b = build()
    data = pd.concat([a, b])
    cols = [c for c in data.columns if c not in ("y", "coin")]
    gb = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, max_leaf_nodes=31,
                                        l2_regularization=1.0).fit(data[cols], data.y > 0)
    conf = np.abs(gb.predict_proba(data[cols])[:, 1] - 0.5)
    with open(MODEL, "wb") as f:
        pickle.dump({"model": gb, "cols": cols, "threshold": float(np.quantile(conf, 1 - TOP))}, f)
    print("модель сохранена:", MODEL)


def live_signals(candles: dict[str, pd.DataFrame]) -> dict[str, int]:
    """{монета: +1/−1/0} по последней закрытой минуте; 0 — модель не уверена."""
    with open(MODEL, "rb") as f:
        m = pickle.load(f)
    out = {}
    for coin, df in candles.items():
        x = features(df, candles["BTC"], candles["ETH"]).iloc[[-1]]
        if x[m["cols"]].isna().any(axis=None):
            continue
        p = m["model"].predict_proba(x[m["cols"]])[0, 1]
        out[coin] = (1 if p > 0.5 else -1) if abs(p - 0.5) >= m["threshold"] else 0
    return out


def build():
    btc, eth = L.load("BTC"), L.load("ETH")
    parts = []
    for coin in L.COINS:
        df = L.load(coin)
        X = features(df, btc, eth)
        X["y"] = np.sign(df.close.shift(-1) - df.close)
        X["coin"] = coin
        parts.append(X.iloc[200:-1])
    data = pd.concat(parts)
    data = data[data.y != 0].dropna()
    cut = data.index.min() + (data.index.max() - data.index.min()) / 2
    return data[data.index < cut], data[data.index >= cut]


def report(name, p, test):
    y = (test.y > 0).to_numpy()
    pred = p > 0.5
    conf = np.abs(p - 0.5)
    print(f"\n{name}: угадано на проверке {np.mean(pred == y):.1%} из {len(y)} минут")
    for top in (0.2, 0.05, 0.01):
        m = conf >= np.quantile(conf, 1 - top)
        a = np.mean(pred[m] == y[m])
        print(f"   {top:>4.0%} самых уверенных: {a:.1%} ({m.sum()} ставок)   {'ВЫШЕ' if a > BREAKEVEN else 'ниже'} 55,6%")
    m = conf >= np.quantile(conf, 0.95)
    per = test[m].assign(ok=(pred == y)[m]).groupby("coin").ok.mean()
    print("   по монетам (5% самых уверенных):", ", ".join(f"{k} {v:.0%}" for k, v in per.items()))


def main():
    train, test = build()
    cols = [c for c in train.columns if c not in ("y", "coin")]
    print(f"Обучение: {len(train)} минут ({train.index.min():%d.%m}–{train.index.max():%d.%m}), "
          f"проверка: {len(test)} минут ({test.index.min():%d.%m}–{test.index.max():%d.%m}), признаков {len(cols)}.")

    alts = test[~test.coin.isin(["BTC"])]
    ll = np.mean(np.sign(alts.btc1) == alts.y)
    print(f"\nПросто «альт идёт туда, куда биткоин прошлую минуту»: {ll:.1%}")

    ytr = (train.y > 0).to_numpy()
    lr = make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)).fit(train[cols], ytr)
    report("Логистическая регрессия", lr.predict_proba(test[cols])[:, 1], test)
    gb = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, max_leaf_nodes=31,
                                        l2_regularization=1.0).fit(train[cols], ytr)
    report("Градиентный бустинг (деревья)", gb.predict_proba(test[cols])[:, 1], test)


if __name__ == "__main__":
    save_model() if "--save" in sys.argv else main()
