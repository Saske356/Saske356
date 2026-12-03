"""Проверки фьючерсного движка и бумажного бота без сети."""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import numpy as np, pandas as pd
import futures_backtest as fb, paper_futures as pf


def bars(prices, funding=None):
    idx = pd.date_range("2024-01-01", periods=len(prices), freq="h", tz="UTC")
    p = np.array(prices, float)
    return pd.DataFrame({"open": p, "high": p, "low": p, "close": p,
                         "funding": funding if funding is not None else np.zeros(len(p))}, index=idx)


class Backtest(unittest.TestCase):
    def test_x1_long_tracks_price(self):
        df = bars([100, 100, 150])
        curve, liq, _ = fb.simulate(df, pd.Series(1.0, index=df.index), 1)
        self.assertIsNone(liq)
        self.assertAlmostEqual(curve.iloc[-1], 100 * (1 - fb.FEE) + 100 / 100 * 50, places=6)

    def test_x10_long_liquidated_on_10pct_drop(self):
        df = bars([100, 100, 95, 89, 200])
        curve, liq, _ = fb.simulate(df, pd.Series(1.0, index=df.index), 10)
        self.assertEqual(liq, df.index[3])
        self.assertEqual(curve.iloc[-1], 0)  # отскок до 200 уже не спасает

    def test_short_profits_on_drop(self):
        df = bars([100, 100, 80])
        curve, liq, _ = fb.simulate(df, pd.Series(-1.0, index=df.index), 2)
        self.assertAlmostEqual(curve.iloc[-1], 100 - 2 * fb.FEE * 100 + 2 * 20, places=6)

    def test_funding_long_pays_short_gets(self):
        f = np.array([0, 0, 0.01, 0])
        for side, sign in ((1.0, -1), (-1.0, 1)):
            df = bars([100] * 4, f)
            curve, _, _ = fb.simulate(df, pd.Series(side, index=df.index), 1)
            self.assertAlmostEqual(curve.iloc[-1] - curve.iloc[1], sign * 1.0, places=6)


class Paper(unittest.TestCase):
    def test_flip_and_fees(self):
        a = pf.new_account("BTC", "trend50", 5)
        self.assertEqual(pf.rebalance(a, 1, 100.0), "ЛОНГ")
        self.assertAlmostEqual(a["qty"], 5.0)
        self.assertAlmostEqual(pf.equity(a, 110), 100 - pf.FEE * 500 + 50)
        self.assertEqual(pf.rebalance(a, -1, 110.0), "ШОРТ")
        self.assertIsNone(pf.rebalance(a, -1, 110.0))
        self.assertEqual(a["trades"], 3)

    def test_liquidation_matches_backtest_threshold(self):
        a = pf.new_account("BTC", "trend50", 10)
        pf.rebalance(a, 1, 100.0)
        self.assertFalse(pf.check_liquidation(a, 91.0, 100.0, "t"))
        self.assertTrue(pf.check_liquidation(a, 90.0, 100.0, "t"))
        self.assertEqual(pf.equity(a, 120), 0)
        self.assertIsNone(pf.rebalance(a, -1, 120.0))  # мёртвый счёт не торгует

    def test_short_liquidated_by_spike_up(self):
        a = pf.new_account("PEPE", "ema24_96", 20)
        pf.rebalance(a, -1, 100.0)
        self.assertFalse(pf.check_liquidation(a, 100.0, 104.0, "t"))
        self.assertTrue(pf.check_liquidation(a, 100.0, 105.0, "t"))

    def test_signals(self):
        up = list(np.linspace(100, 200, 1300))
        self.assertEqual(pf.signals(up), {"trend50": 1, "ema24_96": 1})
        self.assertEqual(pf.signals(up[::-1]), {"trend50": -1, "ema24_96": -1})

    def test_new_coin_without_history_stays_flat(self):
        short = list(np.linspace(1, 2, 400))  # торгуется ~17 дней
        self.assertEqual(pf.signals(short), {"trend50": 0, "ema24_96": 1})
        a = pf.new_account("NEW", "trend50", 3)
        self.assertIsNone(pf.rebalance(a, 0, 1.0))

    def test_random_take_profit(self):
        a = pf.new_account("PEPE", "random_tp", 50)
        pf.rebalance(a, 1, 100.0)
        self.assertIsNone(pf.take_profit_hit(a, 99.0, 101.9))
        tp = pf.take_profit_hit(a, 99.5, 102.5)
        self.assertAlmostEqual(tp, 102.0)  # +2% цены на x50 = +100% к марже
        pf.rebalance(a, 0, tp)
        self.assertAlmostEqual(a["cash"], 100 - pf.FEE * 5000 + 100 - pf.FEE * 5000 * 1.02)
        self.assertEqual(a["side"], 0)

    def test_take_profit_only_for_random(self):
        a = pf.new_account("PEPE", "trend50", 50)
        pf.rebalance(a, -1, 100.0)
        self.assertIsNone(pf.take_profit_hit(a, 90.0, 100.0))


if __name__ == "__main__":
    unittest.main()
