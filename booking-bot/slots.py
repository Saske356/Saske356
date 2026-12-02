"""Расчёт свободного времени. Без Telegram и базы, поэтому легко тестируется."""

from datetime import date, datetime, time, timedelta

from config import WEEKDAYS, Business


def _minutes(hhmm: str) -> int:
    h, m = hhmm.strip().split(":")
    return int(h) * 60 + int(m)


def work_hours(biz: Business, day: date) -> tuple[int, int] | None:
    """Часы работы в этот день в минутах от полуночи, или None, если выходной."""
    if day.isoformat() in biz.days_off:
        return None
    spec = biz.hours.get(WEEKDAYS[day.weekday()])
    if not spec:
        return None
    start, end = spec.split("-")
    return _minutes(start), _minutes(end)


def free_starts(biz: Business, day: date, minutes: int,
                busy: list[tuple[datetime, datetime]], now: datetime) -> list[datetime]:
    """Все моменты начала, когда услуга длиной `minutes` влезает между занятыми окнами.

    busy: занятые интервалы одного мастера (начало, конец).
    """
    hours = work_hours(biz, day)
    if not hours:
        return []
    open_m, close_m = hours
    base = datetime.combine(day, time(0), tzinfo=biz.tz)
    earliest = now + timedelta(minutes=biz.min_lead_min)
    result = []
    t = open_m
    while t + minutes <= close_m:
        start = base + timedelta(minutes=t)
        end = start + timedelta(minutes=minutes)
        overlaps = any(start < b_end and b_start < end for b_start, b_end in busy)
        if start >= earliest and not overlaps:
            result.append(start)
        t += biz.slot_step_min
    return result


def bookable_days(biz: Business, now: datetime) -> list[date]:
    """Рабочие дни, на которые вообще можно записаться (сегодня и вперёд)."""
    today = now.astimezone(biz.tz).date()
    days = (today + timedelta(days=i) for i in range(biz.book_days_ahead))
    return [d for d in days if work_hours(biz, d)]
