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

from paper_futures import COINS, tickers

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


def new_state(seed: int | None = None) -> dict:
    rnd = random.Random(seed)
    players = [{"id": f"{s}-{i}", "strategy": s, "coin": rnd.choice(COINS), "balance": START,
                "status": "играет", "bets": 0, "wins": 0, "peak": START, "loss_streak": 0, "bet": None}
               for s in STRATEGIES for i in range(PLAYERS)]
    return {"started": datetime.now(timezone.utc).isoformat(timespec="minutes"),
            "players": players, "last_price": {}, "prev_move": {}, "house": 0.0, "minutes": 0}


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
    return "\n".join(out)


def load() -> dict:
    if os.path.exists(STATE):
        with open(STATE) as f:
            return json.load(f)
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
            prices = {c: v[0] for c, v in tickers().items()}
        except Exception as e:                  # сеть упала: ставки доиграем в следующую минуту
            print("ошибка:", e, flush=True)
            continue
        step(st, prices, rnd)
        save(st)
        if st["minutes"] % 10 == 0:
            print(datetime.now(timezone.utc).isoformat(timespec="minutes"), flush=True)
            print(table(st), "\n", flush=True)


if __name__ == "__main__":
    main()
