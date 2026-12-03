"""Бумажные фьючерсы в реальном времени: несколько виртуальных счетов с разными плечами
торгуют параллельно на живых ценах MEXC (BTC_USDT, бессрочный фьючерс).

Ключи и настоящие деньги не нужны. Каждый счёт стартует со 100 виртуальных USDT.
Учитываются комиссии, фандинг по настоящей ставке MEXC и ликвидации: если цена хоть раз
за минуту дошла до уровня ликвидации, счёт обнуляется и выбывает.

Запуск:
  python paper_futures.py            — работать постоянно (проверка раз в минуту)
  python paper_futures.py --once     — один шаг (для cron раз в минуту)
  python paper_futures.py --table    — показать таблицу счетов
  python paper_futures.py --reset    — начать заново
"""

import csv
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, "futures_state.json")
TRADES = os.path.join(HERE, "futures_trades.csv")
API = "https://contract.mexc.com/api/v1/contract"
SYMBOL = "BTC_USDT"

FEE = 0.0007      # как в бэктесте: комиссия тейкера + проскальзывание, на каждую сторону
MAINT = 0.005
START = 100.0
LEVERAGES = [1, 2, 3, 5, 10, 20, 50]

# Две стратегии из бэктеста:
#  trend50 — лучшая на 2020–22 по BTC: лонг, если цена выше средней за 50 дней, иначе шорт;
#  ema24_96 — активнее: лонг, если быстрая средняя (24 ч) выше медленной (96 ч), иначе шорт.
STRATEGIES = {
    "trend50": "Тренд 50 дней",
    "ema24_96": "Средние 24/96 ч",
}


# ---------- данные MEXC ----------

def get(path: str):
    with urllib.request.urlopen(API + path, timeout=30) as r:
        d = json.load(r)
    if not d.get("success"):
        raise RuntimeError(f"MEXC ответил ошибкой: {d}")
    return d["data"]


def hourly_closes(hours: int = 1300) -> list[float]:
    """Цены закрытия по уже закрытым часовым свечам, старые первыми."""
    now = int(time.time())
    end = now - now % 3600            # начало текущего (незакрытого) часа
    out: dict[int, float] = {}
    start = end - hours * 3600
    while start < end:
        chunk_end = min(start + 500 * 3600, end)
        d = get(f"/kline/{SYMBOL}?interval=Min60&start={start}&end={chunk_end}")
        for t, c in zip(d["time"], d["close"]):
            if t + 3600 <= now:
                out[t] = float(c)
        start = chunk_end
    return [out[t] for t in sorted(out)]


def minute_range(since: int) -> tuple[float, float]:
    """Максимум и минимум цены с момента since (по минутным свечам)."""
    d = get(f"/kline/{SYMBOL}?interval=Min1&start={since - 60}&end={int(time.time())}")
    return max(map(float, d["high"])), min(map(float, d["low"]))


# ---------- сигналы ----------

def ema(values, span):
    k, e = 2 / (span + 1), values[0]
    for v in values[1:]:
        e = v * k + e * (1 - k)
    return e


def signals(closes: list[float]) -> dict[str, int]:
    """+1 лонг, −1 шорт. Та же логика, что в futures_backtest.py."""
    sma = sum(closes[-50 * 24:]) / len(closes[-50 * 24:])
    return {
        "trend50": 1 if closes[-1] > sma else -1,
        "ema24_96": 1 if ema(closes, 24) > ema(closes, 96) else -1,
    }


# ---------- счёт ----------

def new_account(strategy: str, lev: int) -> dict:
    return {"strategy": strategy, "lev": lev, "cash": START, "side": 0, "qty": 0.0, "entry": 0.0,
            "dead": None, "trades": 0, "peak": START, "max_dd": 0.0, "funding_paid": 0.0}


def equity(a: dict, price: float) -> float:
    return a["cash"] + a["side"] * a["qty"] * (price - a["entry"])


def check_liquidation(a: dict, worst_long: float, worst_short: float, when: str) -> bool:
    """worst_long — минимум цены (опасен для лонга), worst_short — максимум (опасен для шорта)."""
    if a["dead"] or not a["side"]:
        return False
    worst = worst_long if a["side"] > 0 else worst_short
    if equity(a, worst) <= MAINT * a["qty"] * worst:
        a.update(cash=0.0, side=0, qty=0.0, dead=when)
        return True
    return False


def apply_funding(a: dict, price: float, rate: float) -> None:
    if a["dead"] or not a["side"]:
        return
    pay = a["side"] * a["qty"] * price * rate   # лонг платит при ставке > 0, шорт получает
    a["cash"] -= pay
    a["funding_paid"] += pay


def rebalance(a: dict, want: int, price: float) -> str | None:
    """Переворачивает позицию под сигнал. Возвращает описание сделки или None."""
    if a["dead"] or want == a["side"]:
        return None
    if a["side"]:
        a["cash"] += a["side"] * a["qty"] * (price - a["entry"]) - FEE * a["qty"] * price
        a["trades"] += 1
    a["side"], a["qty"] = 0, 0.0
    if want and a["cash"] > 0:
        a["qty"] = a["lev"] * a["cash"] / price
        a["side"], a["entry"] = want, price
        a["cash"] -= FEE * a["qty"] * price
        a["trades"] += 1
    return "ЛОНГ" if want > 0 else "ШОРТ"


def track_drawdown(a: dict, price: float) -> None:
    e = equity(a, price)
    a["peak"] = max(a["peak"], e)
    if a["peak"] > 0:
        a["max_dd"] = min(a["max_dd"], e / a["peak"] - 1)


# ---------- состояние и журнал ----------

def load_state() -> dict:
    if os.path.exists(STATE):
        with open(STATE) as f:
            return json.load(f)
    return {"accounts": [new_account(s, l) for s in STRATEGIES for l in LEVERAGES],
            "started": None, "start_price": None, "last_check": None, "last_hour": None,
            "next_settle": None, "funding_rate": 0.0}


def save_state(st: dict) -> None:
    tmp = STATE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(st, f, indent=1)
    os.replace(tmp, STATE)


def log(row: dict) -> None:
    new = not os.path.exists(TRADES)
    with open(TRADES, "a", newline="") as f:
        w = csv.DictWriter(f, ["time", "account", "event", "price", "equity"])
        if new:
            w.writeheader()
        w.writerow(row)


def name(a: dict) -> str:
    return f"{STRATEGIES[a['strategy']]} x{a['lev']}"


def table(st: dict, price: float) -> str:
    hold = START * price / st["start_price"] if st["start_price"] else START
    lines = [f"BTC {price:,.1f}  |  с {st['started']}  |  просто держать BTC: {hold:.2f} $",
             f"{'счёт':22} {'капитал':>10} {'позиция':>8} {'просадка':>9} {'сделок':>7} {'фандинг':>8}"]
    for a in sorted(st["accounts"], key=lambda a: -equity(a, price)):
        pos = "—" if not a["side"] else ("лонг" if a["side"] > 0 else "шорт")
        status = f"ЛИКВ. {a['dead'][5:16]}" if a["dead"] else f"{equity(a, price):10.2f}"
        lines.append(f"{name(a):22} {status:>10} {pos:>8} {a['max_dd'] * 100:8.0f}% {a['trades']:7} "
                     f"{-a['funding_paid'] + 0.0:+8.2f}")
    return "\n".join(lines)


# ---------- один шаг ----------

def step(st: dict) -> None:
    now = int(time.time())
    iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
    ticker = get(f"/ticker?symbol={SYMBOL}")
    price = float(ticker["lastPrice"])
    fair = float(ticker.get("fairPrice") or price)
    if st["started"] is None:
        st["started"], st["start_price"], st["last_check"] = iso[:16], price, now

    # 1. ликвидации: худшая цена с прошлой проверки
    hi, lo = minute_range(st["last_check"])
    for a in st["accounts"]:
        if check_liquidation(a, min(lo, price), max(hi, price), iso):
            log({"time": iso, "account": name(a), "event": "ЛИКВИДАЦИЯ", "price": price, "equity": 0})
            print(f"{iso}  💥 {name(a)} ликвидирован")

    # 2. фандинг раз в 8 часов по ставке, объявленной перед расчётом
    fr = get(f"/funding_rate/{SYMBOL}")
    if st["next_settle"] and now * 1000 >= st["next_settle"]:
        for a in st["accounts"]:
            apply_funding(a, fair, st["funding_rate"])
        log({"time": iso, "account": "все", "event": f"фандинг {st['funding_rate']:.4%}", "price": fair,
             "equity": ""})
    st["funding_rate"], st["next_settle"] = float(fr["fundingRate"]), int(fr["nextSettleTime"])

    # 3. новый час закрылся: пересчитываем сигналы и переворачиваем позиции
    hour = now - now % 3600
    if st["last_hour"] != hour:
        sig = signals(hourly_closes())
        for a in st["accounts"]:
            deal = rebalance(a, sig[a["strategy"]], price)
            if deal:
                log({"time": iso, "account": name(a), "event": deal, "price": price,
                     "equity": round(equity(a, price), 2)})
        st["last_hour"] = hour
        print(table(st, price), "\n")

    for a in st["accounts"]:
        track_drawdown(a, price)
    st["last_check"] = now
    save_state(st)


def main() -> None:
    if "--reset" in sys.argv:
        for p in (STATE, TRADES):
            if os.path.exists(p):
                os.remove(p)
        print("Все счета сброшены: по 100 виртуальных USDT.")
        return
    st = load_state()
    if "--table" in sys.argv:
        print(table(st, float(get(f"/ticker?symbol={SYMBOL}")["lastPrice"])))
        return
    if "--once" in sys.argv:
        return step(st)
    print("Бумажные фьючерсы запущены. Остановить: Ctrl+C\n")
    while True:
        try:
            step(st)
        except Exception as e:  # сеть моргнула: попробуем через минуту
            print("ошибка:", e)
        time.sleep(60)


if __name__ == "__main__":
    main()
