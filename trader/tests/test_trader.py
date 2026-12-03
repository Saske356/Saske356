"""Проверки движка и бумажного бота без сети: python -m unittest discover -s tests"""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import numpy as np, pandas as pd
import backtest as bt, paper


def prices(btc, eth=None):
    idx = pd.date_range("2020-01-01", periods=len(btc), freq="D")
    d = {"BTC": btc}
    if eth is not None:
        d["ETH"] = eth
    return pd.DataFrame(d, index=idx, dtype=float)


class Engine(unittest.TestCase):
    def test_hold_matches_price_minus_one_fee(self):
        p = prices([100, 110, 121, 90])
        c = bt.simulate(p, bt.hold_btc(p), cost=0.01)
        # покупка на закрытии 2-го дня (сигнал 1-го), дальше цена 110 → 90
        self.assertAlmostEqual(c.iloc[-1], 0.99 * 90 / 110)

    def test_trade_happens_next_day(self):
        p = prices([100, 100, 200, 400])
        t = pd.DataFrame(0.0, index=p.index, columns=p.columns)
        t.iloc[2:] = 1  # решили купить на закрытии дня 3 (цена 200)
        c = bt.simulate(p, t, cost=0)
        self.assertAlmostEqual(c.iloc[2], 1.0)  # рост до 200 не поймали
        self.assertAlmostEqual(c.iloc[3], 1.0)  # купили по 400, а не по 200
        self.assertEqual(c.iloc[-1], 1.0)

    def test_delisted_coin_goes_to_cash(self):
        p = prices([100] * 5, [10, 10, 5, np.nan, np.nan])
        t = pd.DataFrame(0.0, index=p.index, columns=p.columns)
        t.iloc[0] = [0, 1]
        c = bt.simulate(p, t, cost=0)
        self.assertAlmostEqual(c.iloc[-1], 0.5)  # упала вдвое, потом исчезла: остаёмся с половиной

    def test_stats(self):
        s = bt.stats(pd.Series([1, 2, 1, 4], index=pd.date_range("2020-01-01", periods=4, freq="365D")))
        self.assertAlmostEqual(s["итог"], 4)
        self.assertAlmostEqual(s["просадка"], -0.5)


class Paper(unittest.TestCase):
    def closes(self, vals):
        return [(f"d{i}", v) for i, v in enumerate(vals)]

    def test_signal(self):
        self.assertTrue(paper.signal([1] * 99 + [2], 100))
        self.assertFalse(paper.signal([2] * 99 + [1], 100))
        with self.assertRaises(ValueError):
            paper.signal([1, 2], 100)

    def test_buy_then_sell_with_costs(self):
        st = {"usdt": 100.0, "btc": 0.0, "started": None, "start_price": None, "last_day": None}
        st, a = paper.step(st, self.closes([1] * 99 + [2]), 50_000, "t1")
        self.assertEqual(a, "buy")
        self.assertAlmostEqual(st["btc"], 100 * (1 - paper.COST) / 50_000)
        st, a = paper.step(st, self.closes([2] * 99 + [1]), 50_000, "t2")
        self.assertEqual(a, "sell")
        self.assertAlmostEqual(st["usdt"], 100 * (1 - paper.COST) ** 2)
        st, a = paper.step(st, self.closes([2] * 99 + [1]), 50_000, "t3")
        self.assertIsNone(a)


if __name__ == "__main__":
    unittest.main()
