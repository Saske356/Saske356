"""База записей в одном файле SQLite. Время хранится в секундах Unix (UTC)."""

import sqlite3
import time
from datetime import datetime, timezone


def ts(dt: datetime) -> int:
    return int(dt.timestamp())


def dt_from(ts_: int, tz) -> datetime:
    return datetime.fromtimestamp(ts_, timezone.utc).astimezone(tz)


class DB:
    def __init__(self, path: str):
        self.con = sqlite3.connect(path)
        self.con.row_factory = sqlite3.Row
        self.con.executescript("""
            CREATE TABLE IF NOT EXISTS clients (
                user_id     INTEGER PRIMARY KEY,
                name        TEXT,
                phone       TEXT,
                consent_ts  INTEGER,   -- когда дал согласие на обработку данных
                consent_ver TEXT       -- на какой текст согласия (если текст поменяли, спросим снова)
            );
            CREATE TABLE IF NOT EXISTS bookings (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id    INTEGER NOT NULL,
                name       TEXT,
                phone      TEXT,
                service_id TEXT NOT NULL,
                master_id  TEXT NOT NULL,
                start_ts   INTEGER NOT NULL,
                end_ts     INTEGER NOT NULL,
                status     TEXT NOT NULL DEFAULT 'active',   -- active / cancelled
                confirmed  INTEGER NOT NULL DEFAULT 0,       -- клиент нажал «Приду»
                r24        INTEGER NOT NULL DEFAULT 0,       -- напоминание за сутки отправлено
                r2         INTEGER NOT NULL DEFAULT 0,       -- напоминание за 2 часа отправлено
                created_ts INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS bookings_master ON bookings(master_id, start_ts);
        """)
        # Базы, созданные до появления согласия: добавляем недостающие колонки.
        cols = {r["name"] for r in self.con.execute("PRAGMA table_info(clients)")}
        for col, kind in (("consent_ts", "INTEGER"), ("consent_ver", "TEXT")):
            if col not in cols:
                self.con.execute(f"ALTER TABLE clients ADD COLUMN {col} {kind}")
        self.con.commit()

    # --- клиенты ---
    def client(self, user_id: int):
        return self.con.execute("SELECT * FROM clients WHERE user_id=?", (user_id,)).fetchone()

    def save_client(self, user_id: int, name: str, phone: str) -> None:
        self.con.execute("INSERT INTO clients(user_id, name, phone) VALUES (?,?,?) "
                         "ON CONFLICT(user_id) DO UPDATE SET name=excluded.name, phone=excluded.phone",
                         (user_id, name, phone))
        self.con.commit()

    def has_phone(self, user_id: int) -> bool:
        c = self.client(user_id)
        return bool(c and c["phone"])

    # --- согласие и удаление данных (152-ФЗ) ---
    def save_consent(self, user_id: int, version: str, now: float | None = None) -> None:
        self.con.execute("INSERT INTO clients(user_id, consent_ts, consent_ver) VALUES (?,?,?) "
                         "ON CONFLICT(user_id) DO UPDATE SET consent_ts=excluded.consent_ts, "
                         "consent_ver=excluded.consent_ver", (user_id, int(now or time.time()), version))
        self.con.commit()

    def has_consent(self, user_id: int, version: str) -> bool:
        c = self.client(user_id)
        return bool(c and c["consent_ts"] and c["consent_ver"] == version)

    def forget(self, user_id: int, now: float | None = None) -> list:
        """Отзыв согласия: отменяет будущие записи и стирает всё, что связывает записи с человеком.

        Возвращает отменённые записи, чтобы предупредить мастера.
        Обезличенные прошлые записи остаются только для статистики (без имени, телефона и Telegram ID).
        """
        now = int(now or time.time())
        with self.con:
            future = self.con.execute("SELECT * FROM bookings WHERE user_id=? AND status='active' "
                                      "AND start_ts > ?", (user_id, now)).fetchall()
            self.con.execute("UPDATE bookings SET status='cancelled' WHERE user_id=? AND status='active' "
                             "AND start_ts > ?", (user_id, now))
            self.con.execute("UPDATE bookings SET user_id=0, name=NULL, phone=NULL WHERE user_id=?", (user_id,))
            self.con.execute("DELETE FROM clients WHERE user_id=?", (user_id,))
        return future

    def cleanup(self, retention_days: int, now: float | None = None) -> int:
        """Стирает данные тех, кто не приходил дольше срока хранения. Возвращает число удалённых клиентов."""
        cutoff = int(now or time.time()) - retention_days * 86400
        with self.con:
            self.con.execute("UPDATE bookings SET user_id=0, name=NULL, phone=NULL "
                             "WHERE end_ts < ? AND user_id != 0", (cutoff,))
            cur = self.con.execute(
                "DELETE FROM clients WHERE COALESCE(consent_ts, 0) < ? AND user_id NOT IN "
                "(SELECT user_id FROM bookings WHERE end_ts >= ?)", (cutoff, cutoff))
        return cur.rowcount

    # --- записи ---
    def busy(self, master_id: str, start: datetime, end: datetime, tz) -> list[tuple[datetime, datetime]]:
        rows = self.con.execute(
            "SELECT start_ts, end_ts FROM bookings WHERE master_id=? AND status='active' "
            "AND start_ts < ? AND end_ts > ?", (master_id, ts(end), ts(start))).fetchall()
        return [(dt_from(r["start_ts"], tz), dt_from(r["end_ts"], tz)) for r in rows]

    def create(self, user_id: int, name: str, phone: str, service_id: str, master_id: str,
               start: datetime, end: datetime, now: float | None = None) -> int | None:
        """Создаёт запись, если окно всё ещё свободно. Иначе None (кто-то успел раньше)."""
        now = now or time.time()
        with self.con:  # одна транзакция: проверка и вставка вместе
            clash = self.con.execute(
                "SELECT 1 FROM bookings WHERE master_id=? AND status='active' "
                "AND start_ts < ? AND end_ts > ?", (master_id, ts(end), ts(start))).fetchone()
            if clash:
                return None
            left = ts(start) - now
            # Если до визита уже меньше суток (или 2 часов), такое напоминание не нужно.
            r24 = int(left < 26 * 3600)
            r2 = int(left < 3 * 3600)
            cur = self.con.execute(
                "INSERT INTO bookings(user_id, name, phone, service_id, master_id, start_ts, end_ts, "
                "r24, r2, created_ts) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (user_id, name, phone, service_id, master_id, ts(start), ts(end), r24, r2, int(now)))
            return cur.lastrowid

    def get(self, booking_id: int):
        return self.con.execute("SELECT * FROM bookings WHERE id=?", (booking_id,)).fetchone()

    def upcoming_for(self, user_id: int, now: float | None = None):
        return self.con.execute(
            "SELECT * FROM bookings WHERE user_id=? AND status='active' AND start_ts > ? "
            "ORDER BY start_ts", (user_id, int(now or time.time()))).fetchall()

    def between(self, start: datetime, end: datetime):
        return self.con.execute(
            "SELECT * FROM bookings WHERE status='active' AND start_ts >= ? AND start_ts < ? "
            "ORDER BY start_ts, master_id", (ts(start), ts(end))).fetchall()

    def cancel(self, booking_id: int) -> bool:
        cur = self.con.execute("UPDATE bookings SET status='cancelled' WHERE id=? AND status='active'",
                               (booking_id,))
        self.con.commit()
        return cur.rowcount == 1

    def confirm(self, booking_id: int) -> None:
        self.con.execute("UPDATE bookings SET confirmed=1 WHERE id=?", (booking_id,))
        self.con.commit()

    def due_reminders(self, now: float | None = None):
        """Записи, которым пора отправить напоминание: (запись, 'r24' или 'r2')."""
        now = int(now or time.time())
        out = []
        # Окна не пересекаются: за 2 часа до визита уходит только короткое напоминание.
        for col, lo, hi in (("r2", 0, 2 * 3600), ("r24", 2 * 3600, 24 * 3600)):
            rows = self.con.execute(
                f"SELECT * FROM bookings WHERE status='active' AND {col}=0 "
                "AND start_ts > ? AND start_ts <= ?", (now + lo, now + hi)).fetchall()
            out += [(r, col) for r in rows]
        return out

    def mark_reminded(self, booking_id: int, col: str) -> None:
        assert col in ("r24", "r2")
        # Если уже ушло напоминание за 2 часа, за сутки слать незачем.
        extra = ", r24=1" if col == "r2" else ""
        self.con.execute(f"UPDATE bookings SET {col}=1{extra} WHERE id=?", (booking_id,))
        self.con.commit()

    def stats(self, since: float, until: float):
        return self.con.execute(
            "SELECT status, service_id, COUNT(*) AS n FROM bookings "
            "WHERE start_ts >= ? AND start_ts < ? GROUP BY status, service_id",
            (int(since), int(until))).fetchall()
