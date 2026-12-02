"""Настройки бота: секреты берутся из .env, всё про бизнес лежит в business.json.

Чтобы сделать бота для нового клиента, обычно хватает поменять business.json.
"""

import json
import os
from dataclasses import dataclass, field
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))


def _load_env_file(path: str = ".env") -> None:
    """Подхватывает переменные из .env рядом с ботом (строки вида КЛЮЧ=значение)."""
    full = os.path.join(HERE, path)
    if not os.path.exists(full):
        return
    with open(full, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_env_file()

BOT_TOKEN = os.environ.get("BOT_TOKEN", "")
ADMIN_IDS = {int(x) for x in os.environ.get("ADMIN_IDS", "").replace(" ", "").split(",") if x}
DEMO = os.environ.get("DEMO", "0") == "1"
DB_PATH = os.environ.get("DB_PATH", os.path.join(HERE, "booking.db"))
BUSINESS_FILE = os.path.join(HERE, os.environ.get("BUSINESS_FILE", "business.json"))

WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


@dataclass
class Service:
    id: str
    name: str
    price: int
    minutes: int


@dataclass
class Master:
    id: str
    name: str
    services: list[str]


@dataclass
class Business:
    name: str
    about: str = ""
    address: str = ""
    phone: str = ""
    timezone: str = "Europe/Moscow"
    slot_step_min: int = 30        # шаг сетки времени: 10:00, 10:30, 11:00...
    book_days_ahead: int = 14      # на сколько дней вперёд можно записаться
    min_lead_min: int = 60         # минимум минут до начала, чтобы записаться
    hours: dict = field(default_factory=dict)   # "mon": "10:00-21:00" или null = выходной
    days_off: list[str] = field(default_factory=list)  # "2026-12-31"
    services: list[Service] = field(default_factory=list)
    masters: list[Master] = field(default_factory=list)
    # Персональные данные (152-ФЗ). Оператор — сам салон: он решает, зачем собирать телефоны.
    operator: dict = field(default_factory=dict)   # name, inn, address, email
    processor: str = ""            # кто обслуживает бота по поручению оператора (ты), можно пусто
    privacy_url: str = ""          # ссылка на политику конфиденциальности салона
    data_retention_days: int = 365  # через сколько дней после последнего визита данные стираются

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.timezone)

    def service(self, sid: str) -> Service | None:
        return next((s for s in self.services if s.id == sid), None)

    def master(self, mid: str) -> Master | None:
        return next((m for m in self.masters if m.id == mid), None)

    def masters_for(self, sid: str) -> list[Master]:
        return [m for m in self.masters if sid in m.services]


def load_business(path: str = BUSINESS_FILE) -> Business:
    with open(path, encoding="utf-8") as f:
        raw = json.load(f)
    raw["services"] = [Service(**s) for s in raw.get("services", [])]
    raw["masters"] = [Master(**m) for m in raw.get("masters", [])]
    biz = Business(**raw)
    _check(biz)
    return biz


def _check(biz: Business) -> None:
    """Ловит опечатки в business.json сразу при запуске, а не у клиента в чате."""
    ids = {s.id for s in biz.services}
    if len(ids) != len(biz.services):
        raise ValueError("business.json: у двух услуг одинаковый id")
    if not biz.services or not biz.masters:
        raise ValueError("business.json: нужна хотя бы одна услуга и один мастер")
    for m in biz.masters:
        for sid in m.services:
            if sid not in ids:
                raise ValueError(f"business.json: у мастера {m.name} неизвестная услуга «{sid}»")
    for day in biz.hours:
        if day not in WEEKDAYS:
            raise ValueError(f"business.json: неизвестный день «{day}», нужно mon..sun")
    biz.tz  # упадёт, если часовой пояс написан с ошибкой
    if not biz.operator.get("name"):
        raise ValueError("business.json: заполни operator.name — кто оператор персональных данных "
                         "(ИП или ООО салона). Без этого согласие на обработку данных неполное.")
