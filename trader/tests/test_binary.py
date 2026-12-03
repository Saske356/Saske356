import os, random, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import binary as b


def player(strategy, balance=10.0):
    st = b.new_state(seed=1)
    p = next(x for x in st["players"] if x["strategy"] == strategy)
    p["balance"] = balance
    return p


class TestBinary(unittest.TestCase):
    def test_win_pays_80(self):
        p = player("allin")
        p["balance"], p["bet"] = 0.0, {"side": 1, "amount": 10.0, "entry": 100.0}
        self.assertAlmostEqual(b.settle(p, 101.0), -8.0)
        self.assertAlmostEqual(p["balance"], 18.0)

    def test_loss_burns(self):
        p = player("allin")
        p["balance"], p["bet"] = 0.0, {"side": 1, "amount": 10.0, "entry": 100.0}
        self.assertAlmostEqual(b.settle(p, 99.0), 10.0)
        self.assertEqual(p["status"], "сгорел")

    def test_tie_refunds(self):
        p = player("flat")
        p["balance"], p["bet"] = 9.0, {"side": -1, "amount": 1.0, "entry": 5.0}
        b.settle(p, 5.0)
        self.assertEqual((p["balance"], p["bets"]), (10.0, 0))

    def test_goal(self):
        p = player("allin", 0.0)
        p["bet"] = {"side": 1, "amount": 60.0, "entry": 1.0}
        b.settle(p, 2.0)
        self.assertEqual(p["status"], "дошёл до 100")

    def test_martingale_doubles_and_caps(self):
        p = player("martin", 10.0)
        p["loss_streak"] = 2
        self.assertEqual(b.stake(p), 4.0)
        p["loss_streak"] = 5
        self.assertEqual(b.stake(p), 10.0)

    def test_trend_follows_previous_minute(self):
        r = random.Random(0)
        self.assertEqual(b.direction(player("trend"), -1, r), -1)
        self.assertEqual(b.direction(player("reverse"), -1, r), 1)

    def test_step_settles_next_minute(self):
        st = b.new_state(seed=2)
        coins = {p["coin"] for p in st["players"]}
        b.step(st, {c: 100.0 for c in coins}, random.Random(0))
        self.assertTrue(all(p["bet"] for p in st["players"]))
        b.step(st, {c: 101.0 for c in coins}, random.Random(0))
        self.assertTrue(all(p["bets"] == 1 for p in st["players"]))

    def test_signal_account_bets_ten_percent_and_settles_on_mid(self):
        acc = b.new_account("bb2")
        acc["balance"] = 50.0
        q = {"BTC": (100.0, 100.5), "ETH": (10.0, 10.0)}
        b.signal_bets(acc, {"BTC": {"Боллинджер 20/2": 1}, "ETH": {"Боллинджер 20/2": 0}}, q, random.Random(0))
        b.signal_bets(acc, {}, q, random.Random(0))
        self.assertEqual(len(acc["open"]), 1)
        self.assertAlmostEqual(acc["open"][0]["amount"], 5.0)
        # средняя цена выросла, последняя сделка упала: считается средняя
        house = b.settle_account(acc, {"BTC": (100.1, 100.4), "ETH": (10.0, 10.0)})
        self.assertAlmostEqual(acc["balance"], 45.0 + 9.0)
        self.assertAlmostEqual(house, -4.0)
        self.assertEqual((acc["wins"], acc["bets_last"], acc["wins_last"]), (1, 1, 0))
        self.assertEqual(acc["history"], [{"coin": "BTC", "side": "up", "win": True}])

    def test_one_bet_per_minute_even_if_all_coins_signal(self):
        acc = b.new_account("bb2")
        q = {c: (1.0, 1.0) for c in ("BTC", "ETH", "SOL")}
        b.signal_bets(acc, {c: {"Боллинджер 20/2": 1} for c in q}, q, random.Random(0))
        self.assertEqual(len(acc["open"]), 1)
        self.assertAlmostEqual(acc["balance"], 9.0)

    def test_contrarian_and_min_bet(self):
        acc = b.new_account("bigcandle")
        acc["balance"] = 3.0
        b.signal_bets(acc, {"SOL": {"Большая свеча": 1}}, {"SOL": (1.0, 1.0)}, random.Random(0))
        self.assertEqual((acc["open"][0]["side"], acc["open"][0]["amount"]), (-1, 1.0))


if __name__ == "__main__":
    unittest.main()
