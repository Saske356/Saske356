"""Бумажные фьючерсы в реальном времени: BTC, ETH, SOL и мем-коины на живых ценах MEXC.

На каждую монету заводятся виртуальные счета: 2 стратегии × несколько плеч, по 100 USDT.
Торговля идёт только с момента запуска. Учитываются комиссии, фандинг по настоящей
ставке MEXC и ликвидации: если цена хоть раз за минуту дошла до уровня ликвидации,
счёт обнуляется и выбывает. Плечо не выше того, что разрешает MEXC для этой монеты.

Запуск:
  python paper_futures.py            — работать постоянно (проверка раз в минуту)
  python paper_futures.py --once     — один шаг (для cron раз в минуту)
  python paper_futures.py --table    — показать таблицу счетов
  python paper_futures.py --reset    — начать заново
Ключи и настоящие деньги не нужны.
"""

import csv
import json
import os
import random
import sys
import time
import urllib.request
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, "futures_state.json")
TRADES = os.path.join(HERE, "futures_trades.csv")
API = "https://contract.mexc.com/api/v1/contract"

COINS = ["BTC", "ETH", "SOL",                                  # крупные
         "DOGE", "PEPE", "SHIB", "WIF", "FLOKI", "1000BONK",   # мем-коины
         "FARTCOIN", "PENGU", "POPCAT"]
LEVERAGES = [1, 3, 5, 10, 20, 50]
FEE = 0.0007      # комиссия тейкера + проскальзывание, на каждую сторону сделки
MAINT = 0.005     # поддерживающая маржа (у мем-коинов на бирже она бывает выше)
START = 100.0

# trend50  — лонг, если цена выше средней за 50 дней, иначе шорт;
# ema24_96 — лонг, если средняя за 24 часа выше средней за 96 часов, иначе шорт.
#
# random_tp — «как торгуют наугад»: каждый час без позиции случайно лонг или шорт,
# закрываем при +100% к марже (тейк-профит) или по ликвидации. Только большие плечи.
STRATEGIES = {"trend50": "Тренд 50д", "ema24_96": "Средние 24/96ч", "random_tp": "Наугад TP+100%"}
NEED_HOURS = {"trend50": 50 * 24, "ema24_96": 96 * 3}
RANDOM_LEVERAGES = [10, 20, 50]
TAKE_PROFIT = 1.0   # +100% к марже на входе


# ---------- данные MEXC ----------

def get(path: str):
    with urllib.request.urlopen(API + path, timeout=30) as r:
        d = json.load(r)
    if not d.get("success"):
        raise RuntimeError(f"MEXC ответил ошибкой на {path}: {d}")
    return d["data"]


def contract(coin: str) -> str:
    return coin + "_USDT"


def max_leverages() -> dict[str, int]:
    by = {c["symbol"]: c for c in get("/detail")}
    return {coin: int(by[contract(coin)]["maxLeverage"]) for coin in COINS if contract(coin) in by}


def tickers() -> dict[str, tuple[float, float]]:
    """{монета: (последняя цена, справедливая цена)} одним запросом."""
    out = {}
    for t in get("/ticker"):
        coin = t["symbol"].removesuffix("_USDT")
        if coin in COINS:
            last = float(t["lastPrice"])
            out[coin] = (last, float(t.get("fairPrice") or last))
    return out


def hourly_closes(coin: str, hours: int = 1300) -> list[float]:
    """Цены закрытия по уже закрытым часовым свечам, старые первыми."""
    now = int(time.time())
    end = now - now % 3600
    out: dict[int, float] = {}
    start = end - hours * 3600
    while start < end:
        chunk_end = min(start + 500 * 3600, end)
        d = get(f"/kline/{contract(coin)}?interval=Min60&start={start}&end={chunk_end}")
        for t, c in zip(d.get("time", []), d.get("close", [])):
            if t + 3600 <= now:
                out[t] = float(c)
        start = chunk_end
        time.sleep(0.1)
    return [out[t] for t in sorted(out)]


def minute_range(coin: str, since: int) -> tuple[float, float] | None:
    """Максимум и минимум цены с момента since (по минутным свечам)."""
    d = get(f"/kline/{contract(coin)}?interval=Min1&start={since - 60}&end={int(time.time())}")
    if not d.get("high"):
        return None
    return max(map(float, d["high"])), min(map(float, d["low"]))


# ---------- сигналы ----------

def ema(values, span):
    k, e = 2 / (span + 1), values[0]
    for v in values[1:]:
        e = v * k + e * (1 - k)
    return e


def signals(closes: list[float]) -> dict[str, int]:
    """+1 лонг, −1 шорт, 0 — монета торгуется слишком недавно, чтобы посчитать сигнал."""
    out = {}
    if len(closes) >= NEED_HOURS["trend50"]:
        sma = sum(closes[-NEED_HOURS["trend50"]:]) / NEED_HOURS["trend50"]
        out["trend50"] = 1 if closes[-1] > sma else -1
    else:
        out["trend50"] = 0
    if len(closes) >= NEED_HOURS["ema24_96"]:
        out["ema24_96"] = 1 if ema(closes, 24) > ema(closes, 96) else -1
    else:
        out["ema24_96"] = 0
    return out


# ---------- счёт ----------

def new_account(coin: str, strategy: str, lev: int) -> dict:
    return {"coin": coin, "strategy": strategy, "lev": lev, "cash": START, "side": 0, "qty": 0.0,
            "entry": 0.0, "dead": None, "trades": 0, "peak": START, "max_dd": 0.0, "funding_paid": 0.0}


def equity(a: dict, price: float) -> float:
    return a["cash"] + a["side"] * a["qty"] * (price - a["entry"])


def check_liquidation(a: dict, low: float, high: float, when: str) -> bool:
    """low опасен для лонга, high — для шорта."""
    if a["dead"] or not a["side"]:
        return False
    worst = low if a["side"] > 0 else high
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
    """Приводит позицию к сигналу. Возвращает описание сделки или None."""
    if a["dead"] or want == a["side"]:
        return None
    if a["side"]:
        a["cash"] += a["side"] * a["qty"] * (price - a["entry"]) - FEE * a["qty"] * price
        a["trades"] += 1
    a["side"], a["qty"] = 0, 0.0
    if want and a["cash"] > 0:
        a["entry_equity"] = a["cash"]
        a["qty"] = a["lev"] * a["cash"] / price
        a["side"], a["entry"] = want, price
        a["cash"] -= FEE * a["qty"] * price
        a["trades"] += 1
    return {1: "ЛОНГ", -1: "ШОРТ", 0: "ЗАКРЫТ"}[want]


def take_profit_hit(a: dict, low: float, high: float) -> float | None:
    """Цена, по которой сработал тейк-профит (+100% к марже), если за минуту до неё дошли."""
    if a["dead"] or not a["side"] or a["strategy"] != "random_tp":
        return None
    target_gain = TAKE_PROFIT * a.get("entry_equity", START)
    tp_price = a["entry"] + a["side"] * target_gain / a["qty"]
    best = high if a["side"] > 0 else low
    reached = best >= tp_price if a["side"] > 0 else best <= tp_price
    return tp_price if reached else None


def track_drawdown(a: dict, price: float) -> None:
    e = equity(a, price)
    a["peak"] = max(a["peak"], e)
    if a["peak"] > 0:
        a["max_dd"] = min(a["max_dd"], e / a["peak"] - 1)


# ---------- состояние и журнал ----------

def planned_accounts(caps: dict[str, int]) -> list[tuple[str, str, int]]:
    out = []
    for c in COINS:
        if c not in caps:
            continue
        for s in STRATEGIES:
            for l in (RANDOM_LEVERAGES if s == "random_tp" else LEVERAGES):
                if l <= caps[c]:
                    out.append((c, s, l))
    return out


def new_state() -> dict:
    accounts = [new_account(*k) for k in planned_accounts(max_leverages())]
    return {"accounts": accounts, "started": None, "start_price": {}, "last_check": None,
            "last_hour": None, "funding": {}}


def load_state() -> dict:
    if os.path.exists(STATE):
        with open(STATE) as f:
            st = json.load(f)
        if st["accounts"] and "coin" in st["accounts"][0]:
            # Добавили новую стратегию или монету: новые счета стартуют со 100 $ с этого момента.
            have = {(a["coin"], a["strategy"], a["lev"]) for a in st["accounts"]}
            missing = [k for k in planned_accounts(max_leverages()) if k not in have]
            st["accounts"] += [new_account(*k) for k in missing]
            if missing:
                st["last_hour"] = None  # чтобы новые счета вошли в рынок сразу
            return st
    return new_state()  # старый формат (только BTC) или файла нет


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
    return f"{a['coin']} {STRATEGIES[a['strategy']]} x{a['lev']}"


def table(st: dict, prices: dict[str, float], top: int = 15) -> str:
    def eq(a):
        return equity(a, prices.get(a["coin"], a["entry"]))

    accs = st["accounts"]
    alive = [a for a in accs if not a["dead"]]
    lines = [f"Старт {st['started']} UTC. Счетов: {len(accs)}, живых: {len(alive)}, "
             f"ликвидировано: {len(accs) - len(alive)}.",
             "", f"Лучшие {top}:",
             f"  {'счёт':30} {'капитал':>9} {'позиция':>7} {'просадка':>8} {'сделок':>6}"]
    for a in sorted(accs, key=lambda a: -eq(a))[:top]:
        pos = {0: "—", 1: "лонг", -1: "шорт"}[a["side"]]
        lines.append(f"  {name(a):30} {eq(a):9.2f} {pos:>7} {a['max_dd'] * 100:7.0f}% {a['trades']:6}")

    lines += ["", "По плечам (средний капитал всех счетов, включая ликвидированные):"]
    for lev in LEVERAGES:
        group = [a for a in accs if a["lev"] == lev]
        if group:
            dead = sum(1 for a in group if a["dead"])
            lines.append(f"  x{lev:<3} {sum(map(eq, group)) / len(group):8.2f} $   "
                         f"ликвидировано {dead} из {len(group)}")

    rnd = [a for a in accs if a["strategy"] == "random_tp"]
    if rnd:
        lines += ["", "Торговля наугад (TP +100%), по плечам:"]
        for lev in RANDOM_LEVERAGES:
            g = [a for a in rnd if a["lev"] == lev]
            if g:
                lines.append(f"  x{lev:<3} средний капитал {sum(map(eq, g)) / len(g):8.2f} $, "
                             f"тейков +100%: {sum(a.get('tps', 0) for a in g)}, "
                             f"ликвидаций: {sum(1 for a in g if a['dead'])} из {len(g)}")

    lines += ["", "По монетам: цена сейчас, «просто держать» со 100 $, лучший счёт:"]
    for coin in COINS:
        group = [a for a in accs if a["coin"] == coin]
        if not group or coin not in prices:
            continue
        p0 = st["start_price"].get(coin) or prices[coin]
        best = max(group, key=eq)
        lines.append(f"  {coin:9} {prices[coin]:<12.6g} держать {START * prices[coin] / p0:7.2f} $   "
                     f"лучший: {STRATEGIES[best['strategy']]} x{best['lev']} {eq(best):.2f} $")
    return "\n".join(lines)


# ---------- один шаг ----------

def step(st: dict) -> None:
    now = int(time.time())
    iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
    tick = tickers()
    prices = {c: v[0] for c, v in tick.items()}
    if st["started"] is None:
        st["started"], st["last_check"] = iso[:16].replace("T", " "), now
        st["start_price"] = dict(prices)

    by_coin: dict[str, list] = {}
    for a in st["accounts"]:
        by_coin.setdefault(a["coin"], []).append(a)

    for coin, accs in by_coin.items():
        if coin not in tick:
            continue
        price, fair = tick[coin]
        # 1. ликвидации: худшая цена с прошлой проверки
        rng = minute_range(coin, st["last_check"]) or (price, price)
        lo, hi = min(rng[1], price), max(rng[0], price)
        for a in accs:
            if check_liquidation(a, lo, hi, iso):
                log({"time": iso, "account": name(a), "event": "ЛИКВИДАЦИЯ", "price": price, "equity": 0})
                print(f"{iso}  💥 {name(a)} ликвидирован")
                continue
            tp = take_profit_hit(a, lo, hi)
            if tp is not None:
                rebalance(a, 0, tp)
                a["tps"] = a.get("tps", 0) + 1
                log({"time": iso, "account": name(a), "event": "ТЕЙК +100%", "price": tp,
                     "equity": round(a["cash"], 2)})
        # 2. фандинг по ставке, объявленной перед расчётом
        fr = get(f"/funding_rate/{contract(coin)}")
        prev = st["funding"].get(coin)
        if prev and now * 1000 >= prev["next"]:
            for a in accs:
                apply_funding(a, fair, prev["rate"])
        st["funding"][coin] = {"rate": float(fr["fundingRate"]), "next": int(fr["nextSettleTime"])}
        time.sleep(0.1)

    # 3. закрылся новый час: пересчитываем сигналы
    hour = now - now % 3600
    if st["last_hour"] != hour:
        for coin, accs in by_coin.items():
            if coin not in prices:
                continue
            try:
                sig = signals(hourly_closes(coin))
            except Exception as e:  # одна монета не должна валить остальные
                print(f"{coin}: не получил свечи ({e})")
                continue
            for a in accs:
                if a["strategy"] == "random_tp":
                    want = random.choice((1, -1)) if not a["side"] else a["side"]
                else:
                    want = sig[a["strategy"]]
                deal = rebalance(a, want, prices[coin])
                if deal:
                    log({"time": iso, "account": name(a), "event": deal, "price": prices[coin],
                         "equity": round(equity(a, prices[coin]), 2)})
        st["last_hour"] = hour
        print(f"\n===== {iso} =====\n" + table(st, prices))

    for a in st["accounts"]:
        if a["coin"] in prices:
            track_drawdown(a, prices[a["coin"]])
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
        print(table(st, {c: v[0] for c, v in tickers().items()}))
        return
    if "--once" in sys.argv:
        return step(st)
    print(f"Бумажные фьючерсы: {len(st['accounts'])} счетов на {len(COINS)} монетах. Остановить: Ctrl+C")
    while True:
        try:
            step(st)
        except Exception as e:  # сеть моргнула: попробуем через минуту
            print("ошибка:", e)
        time.sleep(60)


if __name__ == "__main__":
    main()
