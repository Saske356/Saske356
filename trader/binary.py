"""Бумажные бинарные опционы на живых ценах MEXC: «вверх или вниз через минуту».

Правила как у типичной площадки бинарников:
  * ставка на минуту; угадал — получаешь ставку назад плюс 80%, не угадал — ставка сгорает;
  * цена не изменилась — ставку возвращают;
  * минимальная ставка 1 $.
Деньги виртуальные, никаких ключей и регистраций.

У каждого игрока 10 $ и цель 100 $. Игра заканчивается, когда игрок дошёл до 100 $
или у него осталось меньше минимальной ставки.

Стратегии (по 100 игроков в каждой, монета у каждого своя, случайная из списка):
  flat     — наугад, всегда 1 $;
  allin    — наугад, весь баланс (самый быстрый путь к 100 $: 4 победы подряд);
  half     — наугад, половина баланса;
  trend    — туда же, куда шла прошлая минута, весь баланс;
  reverse  — против прошлой минуты, весь баланс;
  martin   — мартингейл: наугад, после проигрыша ставка удваивается, после выигрыша снова 1 $.

Ещё есть счета, которые ставят 10% банка только по сигналам индикаторов (см. minute_lab.py),
на всех монетах сразу. Ставка рассчитывается по средней цене между лучшими покупкой и продажей
(как у площадок, которые берут котировку, а не последнюю сделку). Для сравнения считаем,
как сыграла бы та же ставка по цене последней сделки.

Запуск:
  python binary.py            — играть, раз в минуту
  python binary.py --table    — показать итоги
  python binary.py --reset    — начать заново
"""

import json
import os
import random
import sys
import time
from datetime import datetime, timezone

import minute_lab
from paper_futures import API, COINS, get

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, "binary_state.json")

PAYOUT = 0.8
START = 10.0
GOAL = 100.0
MIN_BET = 1.0
PLAYERS = 100
STRATEGIES = {
    "flat": "Наугад по 1 $",
    "allin": "Наугад на всё",
    "half": "Наугад на половину",
    "trend": "За прошлой минутой, на всё",
    "reverse": "Против прошлой минуты, на всё",
    "martin": "Мартингейл (удвоение)",
}


BANK_SHARE = 0.10
SIGNAL_ACCOUNTS = {
    "bb3": ("Боллинджер 20/3", 1),
    "rsibb": ("RSI(14) + Боллинджер вместе", 1),
    "bb2": ("Боллинджер 20/2", 1),
    "bigcandle": ("Большая свеча", -1),          # против большой свечи
    "random": ("Боллинджер 20/2", 0),            # в те же моменты, но сторона наугад
    "ml": ("Модель ML (5% самых уверенных)", 1),  # ml_lab.py --save
}


def quotes() -> dict[str, tuple[float, float]]:
    """{монета: (средняя цена между bid и ask, последняя сделка)}."""
    out = {}
    for t in get("/ticker"):
        coin = t["symbol"].removesuffix("_USDT")
        if coin in COINS:
            bid, ask, last = float(t["bid1"]), float(t["ask1"]), float(t["lastPrice"])
            out[coin] = ((bid + ask) / 2 if bid and ask else last, last)
    return out


def minute_candles(coin: str, n: int = 300):
    """Последние n закрытых минутных свечей."""
    import pandas as pd
    now = int(time.time()) // 60 * 60
    d = get(f"/kline/{coin}_USDT?interval=Min1&start={now - n * 60}&end={now - 60}")
    df = pd.DataFrame({k: d[k] for k in ("time", "open", "high", "low", "close", "vol")})
    df = df[df.time < now]
    df.index = pd.to_datetime(df.pop("time"), unit="s", utc=True)
    return df


def new_account(key: str) -> dict:
    return {"key": key, "balance": START, "open": [], "bets": 0, "wins": 0, "bets_last": 0, "wins_last": 0,
            "peak": START, "low": START}


def signal_bets(acc: dict, signals: dict[str, dict[str, int]], q: dict, rnd: random.Random) -> None:
    rule, how = SIGNAL_ACCOUNTS[acc["key"]]
    for coin, sig in signals.items():
        side = sig.get(rule, 0)
        if not side or coin not in q or acc["balance"] < MIN_BET:
            continue
        side = rnd.choice((1, -1)) if how == 0 else side * how
        amount = round(min(acc["balance"], max(MIN_BET, acc["balance"] * BANK_SHARE)), 6)
        acc["balance"] -= amount
        acc["open"].append({"coin": coin, "side": side, "amount": amount, "mid": q[coin][0], "last": q[coin][1]})


def settle_account(acc: dict, q: dict) -> float:
    house, still = 0.0, []
    for b in acc["open"]:
        if b["coin"] not in q:
            still.append(b)
            continue
        mid, last = q[b["coin"]]
        lm = (last > b["last"]) - (last < b["last"])
        if lm:
            acc["bets_last"] += 1
            acc["wins_last"] += lm == b["side"]
        m = (mid > b["mid"]) - (mid < b["mid"])
        if m == 0:
            acc["balance"] += b["amount"]
        elif m == b["side"]:
            acc["balance"] += b["amount"] * (1 + PAYOUT)
            acc["bets"] += 1
            acc["wins"] += 1
            house -= b["amount"] * PAYOUT
        else:
            acc["bets"] += 1
            house += b["amount"]
    acc["open"] = still
    acc["peak"] = max(acc["peak"], acc["balance"])
    acc["low"] = min(acc["low"], acc["balance"])
    return house


def new_state(seed: int | None = None) -> dict:
    rnd = random.Random(seed)
    players = [{"id": f"{s}-{i}", "strategy": s, "coin": rnd.choice(COINS), "balance": START,
                "status": "играет", "bets": 0, "wins": 0, "peak": START, "loss_streak": 0, "bet": None}
               for s in STRATEGIES for i in range(PLAYERS)]
    return {"started": datetime.now(timezone.utc).isoformat(timespec="minutes"),
            "players": players, "last_price": {}, "prev_move": {}, "house": 0.0, "minutes": 0,
            "accounts": [new_account(k) for k in SIGNAL_ACCOUNTS]}


def stake(p: dict) -> float:
    s, b = p["strategy"], p["balance"]
    if s == "flat":
        x = MIN_BET
    elif s == "half":
        x = max(MIN_BET, b / 2)
    elif s == "martin":
        x = MIN_BET * 2 ** p["loss_streak"]
    else:
        x = b
    return round(min(x, b), 6)


def direction(p: dict, prev_move: int, rnd: random.Random) -> int:
    if p["strategy"] == "trend" and prev_move:
        return prev_move
    if p["strategy"] == "reverse" and prev_move:
        return -prev_move
    return rnd.choice((1, -1))


def settle(p: dict, price: float) -> float:
    """Закрыть ставку по цене. Возвращает доход площадки с этой ставки."""
    bet = p["bet"]
    p["bet"] = None
    move = (price > bet["entry"]) - (price < bet["entry"])
    if move == 0:
        p["balance"] += bet["amount"]           # ничья: ставку вернули
        return 0.0
    p["bets"] += 1
    if move == bet["side"]:
        p["balance"] += bet["amount"] * (1 + PAYOUT)
        p["wins"] += 1
        p["loss_streak"] = 0
        house = -bet["amount"] * PAYOUT
    else:
        p["loss_streak"] += 1
        house = bet["amount"]
    p["peak"] = max(p["peak"], p["balance"])
    if p["balance"] >= GOAL:
        p["status"] = "дошёл до 100"
    elif p["balance"] < MIN_BET - 1e-9:
        p["status"] = "сгорел"
    return house


def step_signals(st: dict, q: dict, signals: dict, rnd: random.Random) -> None:
    for acc in st["accounts"]:
        st["signal_house"] = st.get("signal_house", 0.0) + settle_account(acc, q)
        signal_bets(acc, signals, q, rnd)


def current_signals() -> dict[str, dict[str, int]]:
    out, candles = {}, {}
    for coin in COINS:
        try:
            candles[coin] = minute_candles(coin)
            r = minute_lab.rules(candles[coin])
            out[coin] = {name: int(s.iloc[-1]) for name, s in r.items()}
        except Exception as e:
            print("свечи", coin, e, flush=True)
    try:
        import ml_lab
        if "BTC" in candles and "ETH" in candles:
            for coin, side in ml_lab.live_signals(candles).items():
                out[coin][SIGNAL_ACCOUNTS["ml"][0]] = side
    except Exception as e:
        print("модель:", e, flush=True)
    return out


def step(st: dict, prices: dict[str, float], rnd: random.Random) -> None:
    for coin, price in prices.items():
        old = st["last_price"].get(coin)
        if old is not None:
            st["prev_move"][coin] = (price > old) - (price < old)
        st["last_price"][coin] = price
    for p in st["players"]:
        if p["bet"]:
            st["house"] += settle(p, prices[p["coin"]])
        if p["status"] != "играет" or p["coin"] not in prices:
            continue
        amount = stake(p)
        side = direction(p, st["prev_move"].get(p["coin"], 0), rnd)
        p["balance"] -= amount
        p["bet"] = {"side": side, "amount": amount, "entry": prices[p["coin"]]}
    st["minutes"] += 1


def table(st: dict) -> str:
    out = [f"Старт {st['started']} UTC, прошло минут: {st['minutes']}. "
           f"Каждый игрок начал с {START:.0f} $, цель {GOAL:.0f} $, выплата +{PAYOUT:.0%}.\n",
           f"{'стратегия':32} {'дошли до 100':>13} {'сгорели':>8} {'играют':>7} {'сумма денег':>12} {'угадано':>8}"]
    for s, title in STRATEGIES.items():
        ps = [p for p in st["players"] if p["strategy"] == s]
        money = sum(p["balance"] + (p["bet"]["amount"] if p["bet"] else 0) for p in ps)
        bets = sum(p["bets"] for p in ps)
        wins = sum(p["wins"] for p in ps)
        cnt = lambda x: sum(1 for p in ps if p["status"] == x)
        out.append(f"{title:32} {cnt('дошёл до 100'):>13} {cnt('сгорел'):>8} {cnt('играет'):>7} "
                   f"{money:>9.0f} $ {wins / bets if bets else 0:>8.1%}")
    total = len(st["players"]) * START
    out.append(f"\nВсе игроки внесли {total:.0f} $. Площадка заработала {st['house']:+.0f} $.")
    out.append(f"\nСчета по индикаторам: старт {START:.0f} $, ставка {BANK_SHARE:.0%} банка (не меньше {MIN_BET:.0f} $),"
               f" все монеты. Нужно угадывать ≥ {1 / (1 + PAYOUT):.1%}.")
    out.append(f"{'правило':40} {'баланс':>8} {'ставок':>7} {'угадано':>8} {'по последней сделке':>20} {'мин':>6} {'макс':>6}")
    for a in st.get("accounts", []):
        rule, how = SIGNAL_ACCOUNTS[a["key"]]
        title = ("Наугад в моменты: " if how == 0 else "Против: " if how < 0 else "") + rule
        bal = a["balance"] + sum(b["amount"] for b in a["open"])
        p = a["wins"] / a["bets"] if a["bets"] else 0
        pl = a["wins_last"] / a["bets_last"] if a["bets_last"] else 0
        out.append(f"{title:40} {bal:>6.2f} $ {a['bets']:>7} {p:>8.1%} {pl:>20.1%} {a['low']:>6.2f} {a['peak']:>6.2f}")
    return "\n".join(out)


def load() -> dict:
    if os.path.exists(STATE):
        with open(STATE) as f:
            st = json.load(f)
        st.setdefault("accounts", [])
        have = {a["key"] for a in st["accounts"]}
        st["accounts"] += [new_account(k) for k in SIGNAL_ACCOUNTS if k not in have]
        return st
    return new_state()


def save(st: dict) -> None:
    tmp = STATE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(st, f)
    os.replace(tmp, STATE)


def main() -> None:
    if "--reset" in sys.argv and os.path.exists(STATE):
        os.remove(STATE)
    st = load()
    if "--table" in sys.argv:
        print(table(st))
        return
    rnd = random.Random()
    while True:
        time.sleep(60 - time.time() % 60)       # ровно на начале минуты
        try:
            q = quotes()
        except Exception as e:                  # сеть упала: ставки доиграем в следующую минуту
            print("ошибка:", e, flush=True)
            continue
        step(st, {c: v[1] for c, v in q.items()}, rnd)
        step_signals(st, q, current_signals(), rnd)
        save(st)
        if st["minutes"] % 10 == 0:
            print(datetime.now(timezone.utc).isoformat(timespec="minutes"), flush=True)
            print(table(st), "\n", flush=True)


if __name__ == "__main__":
    main()
