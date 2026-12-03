"""Бумажная торговля: правило «биткоин выше средней за 100 дней» на настоящих ценах MEXC,
но с виртуальными деньгами. Никаких ключей и настоящих денег.

Запуск:
  python paper.py            — проверить сигнал один раз (удобно ставить в cron раз в день)
  python paper.py --loop     — работать постоянно, проверять раз в час
  python paper.py --reset    — начать заново с виртуальными 100 USDT

Все сделки пишутся в paper_trades.csv, состояние счёта в paper_state.json.
"""

import csv
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, "paper_state.json")
TRADES = os.path.join(HERE, "paper_trades.csv")
API = "https://api.mexc.com/api/v3"

SYMBOL = "BTCUSDT"
SMA_DAYS = 100
COST = 0.0015          # комиссия + проскальзывание, как в бэктесте
START_USDT = 100.0


def get(path: str):
    with urllib.request.urlopen(API + path, timeout=30) as r:
        return json.load(r)


def closed_daily_closes(symbol: str, n: int) -> list[tuple[str, float]]:
    """Цены закрытия только по уже закрытым дневным свечам (сегодняшняя не считается)."""
    kl = get(f"/klines?symbol={symbol}&interval=1d&limit={n + 2}")
    now_ms = time.time() * 1000
    out = []
    for k in kl:
        if k[6] < now_ms:  # время закрытия свечи уже прошло
            day = datetime.fromtimestamp(k[0] / 1000, timezone.utc).date().isoformat()
            out.append((day, float(k[4])))
    return out[-n:]


def price(symbol: str) -> float:
    return float(get(f"/ticker/price?symbol={symbol}")["price"])


def signal(closes: list[float], n: int = SMA_DAYS) -> bool:
    """True = держать биткоин, False = сидеть в USDT."""
    if len(closes) < n:
        raise ValueError(f"нужно минимум {n} закрытых дней, есть {len(closes)}")
    return closes[-1] > sum(closes[-n:]) / n


def load_state() -> dict:
    if os.path.exists(STATE):
        with open(STATE) as f:
            return json.load(f)
    return {"usdt": START_USDT, "btc": 0.0, "started": None, "start_price": None, "last_day": None}


def save_state(st: dict) -> None:
    with open(STATE, "w") as f:
        json.dump(st, f, indent=2)


def log_trade(row: dict) -> None:
    new = not os.path.exists(TRADES)
    with open(TRADES, "a", newline="") as f:
        w = csv.DictWriter(f, ["time", "action", "price", "btc", "usdt", "equity"])
        if new:
            w.writeheader()
        w.writerow(row)


def step(st: dict, closes, now_price: float, now_iso: str) -> tuple[dict, str | None]:
    """Один шаг стратегии. Возвращает новое состояние и действие (buy/sell/None)."""
    want_btc = signal([c for _, c in closes])
    action = None
    if want_btc and st["usdt"] > 0:
        st["btc"] += st["usdt"] * (1 - COST) / now_price
        st["usdt"] = 0.0
        action = "buy"
    elif not want_btc and st["btc"] > 0:
        st["usdt"] += st["btc"] * now_price * (1 - COST)
        st["btc"] = 0.0
        action = "sell"
    if st["started"] is None:
        st["started"], st["start_price"] = now_iso, now_price
    st["last_day"] = closes[-1][0]
    return st, action


def run_once() -> None:
    st = load_state()
    closes = closed_daily_closes(SYMBOL, SMA_DAYS)
    now_price = price(SYMBOL)
    now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
    if st["last_day"] == closes[-1][0]:
        action = None  # по этому дню уже решали
    else:
        st, action = step(st, closes, now_price, now_iso)
        save_state(st)
    equity = st["usdt"] + st["btc"] * now_price
    if action:
        log_trade({"time": now_iso, "action": action, "price": now_price,
                   "btc": round(st["btc"], 8), "usdt": round(st["usdt"], 2), "equity": round(equity, 2)})
    sma = sum(c for _, c in closes) / len(closes)
    hold = START_USDT * now_price / st["start_price"]
    where = "в биткоине" if st["btc"] > 0 else "в USDT"
    print(f"{now_iso}  BTC {now_price:,.0f}  средняя-{SMA_DAYS} {sma:,.0f}  → {where}"
          f"{'  [' + action.upper() + ']' if action else ''}")
    print(f"  виртуальный счёт: {equity:.2f} USDT (старт {START_USDT:.0f});"
          f" если бы просто держал BTC: {hold:.2f} USDT")


def main() -> None:
    if "--reset" in sys.argv:
        for p in (STATE, TRADES):
            if os.path.exists(p):
                os.remove(p)
        print("Счёт сброшен: снова 100 виртуальных USDT.")
    if "--loop" in sys.argv:
        while True:
            try:
                run_once()
            except Exception as e:  # сеть упала и т. п.: попробуем через час
                print("ошибка:", e)
            time.sleep(3600)
    else:
        run_once()


if __name__ == "__main__":
    main()
