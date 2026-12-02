"""Проверки бота записи без Telegram и сети: python -m unittest discover -s tests"""

import asyncio
import html.parser
import os
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

TMP = tempfile.mkdtemp(prefix="booking-test-")
BOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.environ.update(DB_PATH=os.path.join(TMP, "test.db"), ADMIN_IDS="1", DEMO="0",
                  BOT_TOKEN="1:x", BUSINESS_FILE="business.json")
sys.path.insert(0, BOT_DIR)

import config  # noqa: E402
import slots  # noqa: E402
from db import DB  # noqa: E402

try:
    import bot  # noqa: E402
except ImportError as e:  # нет библиотек: pip install -r requirements.txt
    bot = None
    SKIP = f"не хватает библиотек бота: {e}"

OWNER = 1


class HTMLCheck(html.parser.HTMLParser):
    """Telegram падает на незакрытых тегах, поэтому проверяем каждый экран."""
    ALLOWED = {"b", "i", "code"}

    def __init__(self):
        super().__init__()
        self.stack = []

    def handle_starttag(self, tag, attrs):
        assert tag in self.ALLOWED, f"тег <{tag}> Telegram не поймёт"
        self.stack.append(tag)

    def handle_endtag(self, tag):
        assert self.stack and self.stack.pop() == tag, f"лишний </{tag}>"


def check_screen(text, markup=None):
    p = HTMLCheck()
    p.feed(text)
    assert not p.stack, f"незакрытые теги: {p.stack}"
    assert len(text) <= 4096
    for row in getattr(markup, "inline_keyboard", []) or []:
        for btn in row:
            assert len(btn.callback_data.encode()) <= 64, btn.callback_data


class Sent:
    """Всё, что бот отправил, по получателям."""

    def __init__(self):
        self.by_chat = {}

    def add(self, chat_id, text, markup=None):
        check_screen(text, markup)
        self.by_chat.setdefault(chat_id, []).append((text, markup))

    def last(self, chat_id):
        return self.by_chat[chat_id][-1]


class Client:
    """Имитация человека в чате с ботом."""

    def __init__(self, uid, sent, name="Иван"):
        self.uid, self.sent, self.name = uid, sent, name
        self.user_data = {}
        self.context = MagicMock()
        self.context.user_data = self.user_data
        self.context.bot.send_message = AsyncMock(side_effect=lambda chat_id, text, reply_markup=None, **k:
                                                  sent.add(chat_id, text, reply_markup))
        self.alerts = []

    def _update(self):
        u = MagicMock()
        u.effective_user.id = self.uid
        u.effective_user.first_name = self.name
        u.effective_chat.send_message = AsyncMock(
            side_effect=lambda text, reply_markup=None, **k: self.sent.add(self.uid, text, reply_markup))
        return u

    def screen(self):
        return self.sent.last(self.uid)

    def buttons(self):
        markup = self.screen()[1]
        return [b for row in getattr(markup, "inline_keyboard", []) for b in row]

    def press(self, data):
        u = self._update()
        u.callback_query.data = data
        u.callback_query.answer = AsyncMock(side_effect=lambda text=None, show_alert=False:
                                            self.alerts.append(text))
        u.callback_query.edit_message_text = AsyncMock(
            side_effect=lambda text, reply_markup=None, **k: self.sent.add(self.uid, text, reply_markup))
        u.callback_query.edit_message_reply_markup = AsyncMock()
        asyncio.run(bot.on_button(u, self.context))

    def press_first(self, prefix):
        btn = next(b for b in self.buttons() if b.callback_data.startswith(prefix))
        self.press(btn.callback_data)
        return btn.callback_data

    def say(self, text=None, contact=None):
        u = self._update()
        u.callback_query = None
        u.message.text = text
        u.message.contact = None
        if contact:
            u.message.contact = MagicMock(phone_number=contact, first_name=self.name)
        u.message.reply_text = AsyncMock(
            side_effect=lambda text, reply_markup=None, **k: self.sent.add(self.uid, text, reply_markup))
        asyncio.run(bot.on_message(u, self.context))

    def start(self):
        u = self._update()
        asyncio.run(bot.cmd_start(u, self.context))


@unittest.skipIf(bot is None, "нет python-telegram-bot")
class BookingFlow(unittest.TestCase):
    def setUp(self):
        bot.db.con.execute("DELETE FROM bookings")
        bot.db.con.execute("DELETE FROM clients")
        bot.db.con.commit()
        self.sent = Sent()

    def book(self, client, master="m:artur", phone="+79001234567"):
        client.start()
        client.press("book")
        client.press("s:cut")
        client.press(master)
        day = client.press_first("d:")
        time_ = client.press_first("t:")
        self.gates(client, phone)
        self.assertIn("Проверьте запись", client.screen()[0])
        client.press("ok")
        return day, time_

    def gates(self, client, phone):
        """Проходит согласие и телефон, если бот их спросит."""
        if "Согласие на обработку" in client.screen()[0]:
            client.press("agree")
        if "Остался номер" in client.screen()[0]:
            client.say(contact=phone)

    def test_full_booking_notifies_owner(self):
        ivan = Client(100, self.sent)
        self.book(ivan)
        self.assertIn("Вы записаны", ivan.screen()[0])
        rows = bot.db.upcoming_for(100)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["phone"], "+79001234567")
        self.assertEqual(rows[0]["master_id"], "artur")
        self.assertIn("Новая запись", self.sent.last(OWNER)[0])
        self.assertIn("+7 900 123-45-67", self.sent.last(OWNER)[0])

    def test_phone_is_remembered(self):
        ivan = Client(100, self.sent)
        self.book(ivan)
        ivan.press("book")
        ivan.press("s:beard")
        ivan.press("m:timur")
        ivan.press_first("d:")
        ivan.press_first("t:")
        self.assertIn("Проверьте запись", ivan.screen()[0])

    def test_bad_phone_asks_again(self):
        ivan = Client(100, self.sent)
        ivan.press("book")
        ivan.press("s:cut")
        ivan.press("m:artur")
        ivan.press_first("d:")
        ivan.press_first("t:")
        ivan.press("agree")
        ivan.say("привет")
        self.assertIn("Не похоже на номер", ivan.screen()[0])
        ivan.say("8 (900) 123-45-67")
        self.assertIn("Проверьте запись", ivan.screen()[0])

    def test_taken_slot_is_not_double_booked(self):
        ivan, petr = Client(100, self.sent), Client(200, self.sent, "Пётр")
        for c in (ivan, petr):
            c.press("book")
            c.press("s:cut")
            c.press("m:artur")
        day = ivan.press_first("d:")
        t = ivan.press_first("t:")
        petr.press(day)
        petr.press(t)  # Пётр открыл то же время, пока Иван думал
        self.gates(ivan, "+79001234567")
        ivan.press("ok")
        self.gates(petr, "+79007654321")
        petr.press("ok")
        self.assertIn("только что заняли", petr.alerts[-1])
        self.assertEqual(len(bot.db.upcoming_for(200)), 0)
        # и это время у Артура больше не предлагается
        self.assertNotIn(t, [b.callback_data for b in petr.buttons()])

    def test_any_master_takes_free_one(self):
        ivan, petr = Client(100, self.sent), Client(200, self.sent, "Пётр")
        day, t = self.book(ivan, master="m:artur")
        petr.press("book")
        petr.press("s:cut")
        petr.press("m:any")
        petr.press(day)
        petr.press(t)  # у Артура занято, но Тимур свободен
        self.gates(petr, "+79007654321")
        petr.press("ok")
        self.assertEqual(bot.db.upcoming_for(200)[0]["master_id"], "timur")

    def test_client_cancels(self):
        ivan = Client(100, self.sent)
        self.book(ivan)
        bid = bot.db.upcoming_for(100)[0]["id"]
        ivan.press("my")
        ivan.press(f"c:{bid}")
        ivan.press(f"cy:{bid}")
        self.assertEqual(bot.db.get(bid)["status"], "cancelled")
        self.assertIn("Клиент отменил", self.sent.last(OWNER)[0])
        self.assertIn("нет предстоящих", ivan.screen()[0])

    def test_stranger_cannot_cancel(self):
        ivan, hacker = Client(100, self.sent), Client(300, self.sent)
        self.book(ivan)
        bid = bot.db.upcoming_for(100)[0]["id"]
        hacker.press(f"cy:{bid}")
        hacker.press(f"axy:{bid}")
        self.assertEqual(bot.db.get(bid)["status"], "active")

    def test_owner_sees_day_and_cancels(self):
        ivan, owner = Client(100, self.sent), Client(OWNER, self.sent, "Хозяин")
        day, _ = self.book(ivan)
        owner.press("a" + day)  # ad:YYYYMMDD
        self.assertIn("Иван", owner.screen()[0])
        bid = bot.db.upcoming_for(100)[0]["id"]
        owner.press(f"ax:{bid}")
        owner.press(f"axy:{bid}")
        self.assertEqual(bot.db.get(bid)["status"], "cancelled")
        self.assertIn("отменена мастером", self.sent.last(100)[0])
        owner.press("ast")
        self.assertIn("Статистика", owner.screen()[0])

    def test_regular_user_has_no_admin(self):
        ivan = Client(100, self.sent)
        ivan.start()
        self.assertNotIn("adm", [b.callback_data for b in ivan.buttons()])
        ivan.press("adm")
        self.assertNotIn("🛠", ivan.screen()[0])

    def test_stale_buttons_after_restart(self):
        ivan = Client(100, self.sent)
        ivan.press("t:1030")  # старая кнопка, а сценария в памяти уже нет
        self.assertIn("Выберите услугу", ivan.screen()[0])
        ivan.press("ok")
        self.assertIn("Выберите услугу", ivan.screen()[0])

    def test_reminder_and_confirm(self):
        ivan = Client(100, self.sent)
        self.book(ivan)
        b = bot.db.upcoming_for(100)[0]
        # Притворяемся, что до визита осталось 2 часа: двигаем запись.
        soon = int(datetime.now().timestamp()) + 90 * 60
        bot.db.con.execute("UPDATE bookings SET start_ts=?, end_ts=?, r2=0 WHERE id=?",
                           (soon, soon + 3600, b["id"]))
        bot.db.con.commit()
        asyncio.run(bot.reminders_job(ivan.context))
        self.assertIn("Через 2 часа", self.sent.last(100)[0])
        asyncio.run(bot.reminders_job(ivan.context))  # второй раз не шлёт
        self.assertEqual(sum("Напоминание" in t for t, _ in self.sent.by_chat[100]), 1)
        ivan.press(f"rc:{b['id']}")
        self.assertTrue(bot.db.get(b["id"])["confirmed"])
        self.assertIn("подтвердил", self.sent.last(OWNER)[0])

    def test_all_info_screens(self):
        ivan = Client(100, self.sent)
        for data in ("prices", "info", "my", "privacy", "home"):
            ivan.press(data)

    def test_consent_comes_before_phone(self):
        ivan = Client(100, self.sent)
        ivan.press("book")
        ivan.press("s:cut")
        ivan.press("m:artur")
        ivan.press_first("d:")
        ivan.press_first("t:")
        self.assertIn("Согласие на обработку", ivan.screen()[0])
        self.assertIn("ИП Демо", ivan.screen()[0])
        # без согласия номер не сохраняется, и записаться нельзя
        ivan.user_data["await_phone"] = True
        ivan.say(contact="+79001234567")
        self.assertFalse(bot.db.has_phone(100))
        ivan.press("ok")
        self.assertEqual(bot.db.upcoming_for(100), [])
        ivan.press("disagree")
        self.assertIn("по телефону", ivan.screen()[0])
        ivan.press("agree")
        self.assertIn("Остался номер", ivan.screen()[0])
        row = bot.db.client(100)
        self.assertEqual(row["consent_ver"], bot.CONSENT_VER)
        self.assertTrue(row["consent_ts"])

    def test_new_consent_text_asks_again(self):
        ivan = Client(100, self.sent)
        self.book(ivan)
        bot.db.con.execute("UPDATE clients SET consent_ver='old' WHERE user_id=100")
        bot.db.con.commit()
        ivan.press("book")
        ivan.press("s:beard")
        ivan.press("m:timur")
        ivan.press_first("d:")
        ivan.press_first("t:")
        self.assertIn("Согласие на обработку", ivan.screen()[0])
        ivan.press("agree")
        self.assertIn("Проверьте запись", ivan.screen()[0])  # телефон уже есть

    def test_forget_wipes_data_and_cancels(self):
        ivan = Client(100, self.sent)
        self.book(ivan)
        bid = bot.db.upcoming_for(100)[0]["id"]
        ivan.press("privacy")
        ivan.press("forget")
        ivan.press("fy")
        self.assertIn("данные удалены", ivan.screen()[0])
        self.assertIsNone(bot.db.client(100))
        b = bot.db.get(bid)
        self.assertEqual((b["status"], b["user_id"], b["name"], b["phone"]), ("cancelled", 0, None, None))
        self.assertIn("отозвал согласие", self.sent.last(OWNER)[0])


class SlotsAndDB(unittest.TestCase):
    def setUp(self):
        self.biz = config.load_business(os.path.join(BOT_DIR, "business.json"))
        self.tz = self.biz.tz

    def at(self, d, hh, mm=0):
        return datetime(d.year, d.month, d.day, hh, mm, tzinfo=self.tz)

    def test_slots_respect_hours_and_busy(self):
        d = date(2026, 12, 7)  # понедельник, 10:00-21:00
        now = self.at(d, 0)
        free = slots.free_starts(self.biz, d, 60, [], now)
        self.assertEqual(free[0], self.at(d, 10))
        self.assertEqual(free[-1], self.at(d, 20))  # 20:00-21:00 ещё влезает
        busy = [(self.at(d, 12), self.at(d, 13))]
        free = slots.free_starts(self.biz, d, 60, busy, now)
        self.assertNotIn(self.at(d, 11, 30), free)
        self.assertNotIn(self.at(d, 12), free)
        self.assertIn(self.at(d, 11), free)
        self.assertIn(self.at(d, 13), free)

    def test_min_lead_and_days_off(self):
        d = date(2026, 12, 7)
        free = slots.free_starts(self.biz, d, 60, [], self.at(d, 14, 10))
        self.assertEqual(free[0], self.at(d, 15, 30))  # минимум за час
        self.assertEqual(slots.free_starts(self.biz, date(2026, 12, 31), 60, [], self.at(d, 0)), [])

    def test_db_blocks_overlap(self):
        db = DB(os.path.join(TMP, "slots.db"))
        d = date(2026, 12, 7)
        self.assertIsNotNone(db.create(1, "A", "+7", "cut", "artur", self.at(d, 10), self.at(d, 11)))
        self.assertIsNone(db.create(2, "B", "+7", "cut", "artur", self.at(d, 10, 30), self.at(d, 11, 30)))
        self.assertIsNotNone(db.create(2, "B", "+7", "cut", "timur", self.at(d, 10, 30), self.at(d, 11, 30)))
        self.assertIsNotNone(db.create(3, "C", "+7", "cut", "artur", self.at(d, 11), self.at(d, 12)))

    def test_reminder_windows(self):
        db = DB(os.path.join(TMP, "rem.db"))
        d = date(2026, 12, 7)
        start = self.at(d, 15)
        created = start.timestamp() - 3 * 86400
        bid = db.create(1, "A", "+7", "cut", "artur", start, start + timedelta(hours=1), now=created)
        self.assertEqual(db.due_reminders(start.timestamp() - 30 * 3600), [])
        due = db.due_reminders(start.timestamp() - 20 * 3600)
        self.assertEqual([(r["id"], c) for r, c in due], [(bid, "r24")])
        db.mark_reminded(bid, "r24")
        due = db.due_reminders(start.timestamp() - 3600)
        self.assertEqual([(r["id"], c) for r, c in due], [(bid, "r2")])
        db.mark_reminded(bid, "r2")
        self.assertEqual(db.due_reminders(start.timestamp() - 600), [])

    def test_cleanup_after_retention(self):
        db = DB(os.path.join(TMP, "clean.db"))
        d = date(2026, 12, 7)
        old, new = self.at(d, 10), self.at(d, 12)
        db.save_consent(1, "v", now=old.timestamp())
        db.save_client(1, "Старый", "+71")
        db.create(1, "Старый", "+71", "cut", "artur", old, old + timedelta(hours=1), now=old.timestamp() - 86400)
        db.save_consent(2, "v", now=old.timestamp())
        db.save_client(2, "Свежий", "+72")
        later = new + timedelta(days=300)
        db.create(2, "Свежий", "+72", "cut", "artur", later, later + timedelta(hours=1), now=old.timestamp())
        removed = db.cleanup(365, now=(old + timedelta(days=400)).timestamp())
        self.assertEqual(removed, 1)
        self.assertIsNone(db.client(1))
        self.assertIsNotNone(db.client(2))
        names = [r["name"] for r in db.con.execute("SELECT name FROM bookings ORDER BY start_ts")]
        self.assertEqual(names, [None, "Свежий"])

    def test_old_database_gets_consent_columns(self):
        import sqlite3
        path = os.path.join(TMP, "legacy.db")
        con = sqlite3.connect(path)
        con.execute("CREATE TABLE clients (user_id INTEGER PRIMARY KEY, name TEXT, phone TEXT)")
        con.execute("INSERT INTO clients VALUES (5, 'Аня', '+75')")
        con.commit()
        con.close()
        db = DB(path)
        self.assertFalse(db.has_consent(5, "v"))
        self.assertTrue(db.has_phone(5))

    @unittest.skipIf(bot is None, "нет python-telegram-bot")
    def test_phones(self):
        n = bot.normalize_phone
        self.assertEqual(n("8 (900) 123-45-67"), "+79001234567")
        self.assertEqual(n("+7 900 123 45 67"), "+79001234567")
        self.assertEqual(n("9001234567"), "+79001234567")
        self.assertEqual(n("+998 90 123 45 67"), "+998901234567")
        self.assertIsNone(n("12345"))
        self.assertIsNone(n("привет"))


if __name__ == "__main__":
    unittest.main()
