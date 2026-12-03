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


if __name__ == "__main__":
    unittest.main()
