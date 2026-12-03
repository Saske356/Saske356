"""ИИ-ассистент для бумажных бинарников: раз в минуту языковая модель (Groq) смотрит
на последние минуты всех монет, на свои прошлые ставки и решает, ставить ли и куда.

Ключ: переменная окружения GROQ_API_KEY. В облачной сессии Claude Code ключ
подставляет сетевой прокси, переменная не нужна.
"""

import json
import os
import urllib.request

import numpy as np

import minute_lab

URL = "https://api.groq.com/openai/v1/chat/completions"
MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-120b")

SYSTEM = """Ты трейдер бинарных опционов на минуту. Каждую минуту решаешь: поставить на одну монету
«вверх» (up) или «вниз» (down) на следующую минуту, или пропустить (skip).
Выплата: угадал +80% ставки, не угадал −100%. Окупается только точность выше 55,6%,
поэтому ставь лишь когда есть явное преимущество. Пропуск ничего не стоит.
Тебе дают по каждой монете: изменения цены за последние 10 минут в % (старые слева),
RSI(14), положение в полосах Боллинджера (z, −2 и ниже = у нижней полосы), объём к среднему,
спред в %, а также твои последние ставки с результатами — учись на них.
Помни: монеты часто двигаются вместе с биткоином.
Ответь строго JSON: {"coin": "<монета или null>", "side": "up|down|skip", "reason": "<коротко по-русски>"}"""


def describe(candles: dict, spreads: dict) -> str:
    lines = []
    for coin, df in candles.items():
        c = df.close
        ch = (c.pct_change().iloc[-10:] * 100).round(3).tolist()
        z = (c - c.rolling(20).mean()) / c.rolling(20).std()
        volx = df.vol.iloc[-1] / df.vol.iloc[-61:-1].mean()
        lines.append(f"{coin}: изм10={ch} RSI={minute_lab.rsi(c, 14).iloc[-1]:.0f} "
                     f"BBz={z.iloc[-1]:.2f} объём×{volx:.1f} спред={spreads.get(coin, 0):.3f}%")
    return "\n".join(lines)


def history_text(history: list[dict]) -> str:
    if not history:
        return "Ставок ещё не было."
    wins = sum(h["win"] for h in history)
    rows = [f"{h['coin']} {h['side']} → {'выиграл' if h['win'] else 'проиграл'}" for h in history[-15:]]
    return f"Последние ставки ({wins} из {len(history)} выиграно): " + "; ".join(rows)


def ask(prompt: str) -> dict:
    body = json.dumps({"model": MODEL, "temperature": 0.2, "response_format": {"type": "json_object"},
                       "messages": [{"role": "system", "content": SYSTEM},
                                    {"role": "user", "content": prompt}]}).encode()
    req = urllib.request.Request(URL, body, {
        "Content-Type": "application/json", "User-Agent": "paper-trader",
        "Authorization": "Bearer " + os.environ.get("GROQ_API_KEY", "proxy-injected")})
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.loads(json.load(r)["choices"][0]["message"]["content"])


def decide(candles: dict, spreads: dict, history: list[dict],
           hint: dict[str, int] | None = None) -> tuple[str | None, int, str]:
    """(монета, +1/−1, объяснение); монета None — пропуск.
    hint: сигналы Боллинджера 20/2 {монета: +1/−1}; тогда ИИ выбирает только среди них или пропускает."""
    prompt = describe(candles, spreads) + "\n\n" + history_text(history)
    if hint:
        prompt += ("\n\nСейчас сигнал «возврат от полосы Боллинджера 20/2» (исторически ~58% угадываний) на: "
                   + ", ".join(f"{c} {'up' if s > 0 else 'down'}" for c, s in hint.items())
                   + ". Выбери ОДНУ из этих монет в направлении сигнала, если подтверждаешь его, "
                     "или skip, если видишь риск (например, весь рынок падает или растёт вместе).")
    ans = ask(prompt)
    side = {"up": 1, "down": -1}.get(str(ans.get("side")).lower(), 0)
    coin = ans.get("coin")
    if hint is not None and (coin not in hint or side != hint.get(coin)):
        return None, 0, str(ans.get("reason", ""))
    if not side or coin not in candles:
        return None, 0, str(ans.get("reason", ""))
    return coin, side, str(ans.get("reason", ""))
