"""Исторические дневные свечи из публичного архива Binance (data.binance.vision).

Архив открыт без ключей и хранит в том числе монеты, которые потом сняли с торгов.
Это важно: если тестировать только на тех, кто дожил до сегодня, результат будет
слишком красивым (ошибка выжившего).

Запуск:  python data.py        — скачает всё в папку cache/
"""

import csv
import io
import os
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache")
URL = "https://data.binance.vision/data/spot/monthly/klines/{s}/1d/{s}-1d-{y}-{m:02d}.zip"

# Монеты, которые были крупными и торговались к USDT уже в 2018–2019 годах.
# Список составлен «как тогда», а не по сегодняшнему топу: часть из них с тех пор
# сильно упала или исчезла, и это честно попадает в тест.
UNIVERSE = ["BTC", "ETH", "BNB", "XRP", "ADA", "LTC", "TRX", "ETC", "XLM", "NEO", "EOS",
            "IOTA", "ONT", "QTUM", "ICX", "VET", "WAVES", "LINK", "ZEC", "DASH", "XMR", "BCH"]
START = (2018, 1)


def months(until: date):
    y, m = START
    while (y, m) < (until.year, until.month):  # текущий месяц ещё не в архиве
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def fetch_month(symbol: str, y: int, m: int) -> list[tuple[str, float, float]]:
    """[(дата, открытие, закрытие)] за месяц; пусто, если монеты тогда не было."""
    url = URL.format(s=symbol, y=y, m=m)
    try:
        raw = urllib.request.urlopen(url, timeout=60).read()
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return []
        raise
    rows = []
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        for line in z.read(z.namelist()[0]).decode().splitlines():
            parts = line.split(",")
            if not parts[0].isdigit():
                continue  # строка заголовка в новых файлах
            ts = int(parts[0])
            ts = ts // 1000 if ts > 10**14 else ts  # с 2025 года время в микросекундах
            day = date.fromtimestamp(ts / 1000).isoformat()
            rows.append((day, float(parts[1]), float(parts[4])))
    return rows


def download(symbol: str, until: date | None = None) -> str:
    """Скачивает монету в cache/<SYMBOL>.csv (докачивает недостающие месяцы)."""
    until = until or date.today()
    pair = symbol + "USDT"
    path = os.path.join(CACHE, pair + ".csv")
    have = {}
    if os.path.exists(path):
        with open(path) as f:
            have = {r["date"]: r for r in csv.DictReader(f)}
    need = [(y, m) for y, m in months(until) if not any(d.startswith(f"{y}-{m:02d}") for d in have)]
    with ThreadPoolExecutor(4) as pool:
        for rows in pool.map(lambda ym: fetch_month(pair, *ym), need):
            for d, o, c in rows:
                have[d] = {"date": d, "open": o, "close": c}
    os.makedirs(CACHE, exist_ok=True)
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, ["date", "open", "close"])
        w.writeheader()
        for d in sorted(have):
            w.writerow(have[d])
    return path


def load(symbols=UNIVERSE):
    """Таблица цен закрытия: строки — дни, колонки — монеты. Пропуски = монеты не было."""
    import pandas as pd
    frames = {}
    for s in symbols:
        path = os.path.join(CACHE, s + "USDT.csv")
        if os.path.exists(path):
            df = pd.read_csv(path, parse_dates=["date"], index_col="date")
            if len(df):
                frames[s] = df["close"]
    return pd.DataFrame(frames).sort_index()


if __name__ == "__main__":
    for s in UNIVERSE:
        p = download(s)
        with open(p) as f:
            n = sum(1 for _ in f) - 1
        print(f"{s:6} {n:5} дней")
