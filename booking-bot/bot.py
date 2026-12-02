"""Telegram-бот онлайн-записи для салона, барбершопа или любого мастера.

Запуск:  python bot.py   (секреты в .env, всё про бизнес в business.json)

Как устроено:
  * гость: услуга → мастер → день → время → телефон → подтверждение;
  * напоминания за сутки и за 2 часа с кнопками «Приду» / «Отменить»;
  * владелец получает уведомления о записях и отменах, видит расписание по дням
    и статистику (команда /admin).
"""

import html
import logging
import re
from datetime import date, datetime, time, timedelta

from telegram import (BotCommand, InlineKeyboardButton, InlineKeyboardMarkup, KeyboardButton,
                      ReplyKeyboardMarkup, ReplyKeyboardRemove, Update)
from telegram.constants import ParseMode
from telegram.error import BadRequest, TelegramError
from telegram.ext import (Application, CallbackQueryHandler, CommandHandler, ContextTypes,
                          Defaults, MessageHandler, filters)

import config
import privacy
import slots
from db import DB, dt_from

logging.basicConfig(format="%(asctime)s | %(levelname)s | %(message)s", level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("booking-bot")

biz = config.load_business()
db = DB(config.DB_PATH)
esc = html.escape
CONSENT_VER = privacy.consent_version(biz)

WD = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа",
          "сентября", "октября", "ноября", "декабря"]


# ---------- мелкие помощники ----------

def now() -> datetime:
    return datetime.now(biz.tz)


def kb(rows) -> InlineKeyboardMarkup:
    """Клавиатура из списка рядов [(текст, callback_data), ...]."""
    return InlineKeyboardMarkup([[InlineKeyboardButton(t, callback_data=d) for t, d in row]
                                 for row in rows if row])


def chunks(items, n):
    return [items[i:i + n] for i in range(0, len(items), n)]


def is_admin(uid: int) -> bool:
    return config.DEMO or uid in config.ADMIN_IDS


def rub(n: int) -> str:
    return f"{n:,}".replace(",", " ") + " ₽"


def fmt_day(d: date) -> str:
    return f"{WD[d.weekday()]}, {d.day} {MONTHS[d.month - 1]}"


def fmt_dt(dt: datetime) -> str:
    return f"{fmt_day(dt.date())}, {dt:%H:%M}"


def ymd(d: date) -> str:
    return d.strftime("%Y%m%d")


def parse_ymd(s: str) -> date:
    return datetime.strptime(s, "%Y%m%d").date()


def normalize_phone(text: str) -> str | None:
    """Приводит номер к виду +79001234567. None, если на номер не похоже."""
    digits = re.sub(r"\D", "", text or "")
    if len(digits) == 11 and digits[0] in "78":
        return "+7" + digits[1:]
    if len(digits) == 10 and digits[0] == "9":
        return "+7" + digits
    if text.strip().startswith("+") and 10 <= len(digits) <= 15:
        return "+" + digits
    return None


def pretty_phone(p: str) -> str:
    if p and p.startswith("+7") and len(p) == 12:
        return f"+7 {p[2:5]} {p[5:8]}-{p[8:10]}-{p[10:]}"
    return p or "—"


def booking_line(b, with_client=False) -> str:
    """Одна запись текстом: «Пт, 4 декабря, 10:00 · Стрижка · Артур»."""
    start = dt_from(b["start_ts"], biz.tz)
    svc = biz.service(b["service_id"])
    mst = biz.master(b["master_id"])
    line = (f"<b>{fmt_dt(start)}</b>\n{esc(svc.name if svc else b['service_id'])}"
            f" · {esc(mst.name if mst else b['master_id'])}")
    if with_client:
        line += f"\n{esc(b['name'] or 'Без имени')}, {pretty_phone(b['phone'])}"
    return line


async def show(update: Update, text: str, markup=None) -> None:
    """Показывает экран: правит сообщение с кнопками или шлёт новое."""
    q = update.callback_query
    if q:
        try:
            await q.edit_message_text(text, reply_markup=markup)
            return
        except BadRequest as e:
            if "not modified" in str(e).lower():
                return
            # Сообщение слишком старое или без текста: просто пришлём новое.
    await update.effective_chat.send_message(text, reply_markup=markup)


# ---------- свободное время ----------

def available(service_id: str, master_id: str, day: date) -> dict[datetime, list[str]]:
    """Свободные начала на день: {время: [id мастеров, у которых это время свободно]}."""
    svc = biz.service(service_id)
    masters = biz.masters_for(service_id) if master_id == "any" else [biz.master(master_id)]
    start = datetime.combine(day, time(0), tzinfo=biz.tz)
    end = start + timedelta(days=1)
    result: dict[datetime, list[str]] = {}
    for m in masters:
        if not m or service_id not in m.services:
            continue
        busy = db.busy(m.id, start, end, biz.tz)
        for t in slots.free_starts(biz, day, svc.minutes, busy, now()):
            result.setdefault(t, []).append(m.id)
    return dict(sorted(result.items()))


# ---------- экраны гостя ----------

def menu_markup(uid: int) -> InlineKeyboardMarkup:
    rows = [[("📅 Записаться", "book")],
            [("🗓 Мои записи", "my")],
            [("💈 Услуги и цены", "prices"), ("📍 Контакты", "info")]]
    if is_admin(uid):
        rows.append([("👀 Режим владельца" if config.DEMO else "🛠 Админка", "adm")])
    return kb(rows)


def welcome_text() -> str:
    text = (f"<b>{esc(biz.name)}</b>\n{esc(biz.about)}\n\n"
            "Запишитесь онлайн за минуту: выберите услугу, мастера и удобное время. "
            "Мы напомним о визите заранее.")
    if config.DEMO:
        text += ("\n\n<i>Это демо-версия. Запишитесь как клиент, а потом откройте "
                 "«Режим владельца»: там видно, что получает хозяин бизнеса.</i>")
    return text


async def cmd_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    context.user_data.clear()
    await update.effective_chat.send_message(welcome_text(),
                                             reply_markup=menu_markup(update.effective_user.id))


async def screen_home(update, context):
    context.user_data.pop("b", None)
    await show(update, welcome_text(), menu_markup(update.effective_user.id))


async def screen_services(update, context):
    context.user_data["b"] = {}
    rows = [[(f"{s.name} · {rub(s.price)}", f"s:{s.id}")] for s in biz.services]
    rows.append([("« Назад", "home")])
    await show(update, "<b>Шаг 1 из 4.</b> Выберите услугу:", kb(rows))


async def screen_masters(update, context):
    b = context.user_data["b"]
    masters = biz.masters_for(b["s"])
    if len(masters) == 1:
        b["m"] = masters[0].id
        return await screen_days(update, context)
    rows = [[("👤 Любой свободный мастер", "m:any")]]
    rows += chunks([(m.name, f"m:{m.id}") for m in masters], 2)
    rows.append([("« Назад", "book")])
    await show(update, "<b>Шаг 2 из 4.</b> К кому записать?", kb(rows))


async def screen_days(update, context):
    b = context.user_data["b"]
    days = [d for d in slots.bookable_days(biz, now()) if available(b["s"], b["m"], d)]
    back = "book" if len(biz.masters_for(b["s"])) == 1 else f"s:{b['s']}"
    if not days:
        return await show(update, "😔 В ближайшие дни свободных окон нет. Позвоните нам: "
                                  f"{esc(biz.phone)}", kb([[("« Назад", back)]]))
    labels = []
    for d in days:
        label = "Сегодня" if d == now().date() else (
            "Завтра" if d == now().date() + timedelta(days=1) else f"{WD[d.weekday()]} {d.day}.{d.month:02d}")
        labels.append((label, f"d:{ymd(d)}"))
    rows = chunks(labels, 3) + [[("« Назад", back)]]
    await show(update, "<b>Шаг 3 из 4.</b> Выберите день:", kb(rows))


async def screen_times(update, context):
    b = context.user_data["b"]
    day = parse_ymd(b["d"])
    times = list(available(b["s"], b["m"], day))
    if not times:
        return await screen_days(update, context)
    rows = chunks([(t.strftime("%H:%M"), f"t:{t:%H%M}") for t in times], 4)
    rows.append([("« Другой день", "days")])
    await show(update, f"<b>Шаг 4 из 4.</b> {fmt_day(day)}. Выберите время:", kb(rows))


def summary(b) -> str:
    svc = biz.service(b["s"])
    master = "любой свободный" if b["m"] == "any" else biz.master(b["m"]).name
    start = datetime.combine(parse_ymd(b["d"]), datetime.strptime(b["t"], "%H%M").time(), tzinfo=biz.tz)
    return (f"💈 {esc(svc.name)}, {rub(svc.price)}\n"
            f"👤 Мастер: {esc(master)}\n"
            f"🕐 {fmt_dt(start)} ({svc.minutes} мин)\n"
            f"📍 {esc(biz.address)}")


async def screen_confirm(update, context):
    b = context.user_data["b"]
    client = db.client(update.effective_user.id)
    text = (f"<b>Проверьте запись</b>\n\n{summary(b)}\n"
            f"📞 {pretty_phone(client['phone'])}")
    rows = [[("✅ Подтвердить", "ok")],
            [("🕐 Другое время", f"d:{b['d']}"), ("📞 Другой номер", "phone")],
            [("✖️ Отмена", "home")]]
    await show(update, text, kb(rows))


async def next_step(update, context):
    """После выбора времени: согласие → телефон → подтверждение. Пропускает то, что уже есть."""
    uid = update.effective_user.id
    if not db.has_consent(uid, CONSENT_VER):
        return await screen_consent(update, context)
    if not db.has_phone(uid):
        return await ask_phone(update, context)
    await screen_confirm(update, context)


async def screen_consent(update, context):
    rows = [[("✅ Даю согласие", "agree")], [("Не согласен", "disagree")]]
    await show(update, privacy.consent_text(biz), kb(rows))


async def screen_privacy(update, context):
    rows = [[("🗑 Удалить мои данные", "forget")], [("« В меню", "home")]]
    await show(update, privacy.policy_text(biz), kb(rows))


async def screen_forget(update, context):
    await show(update, "<b>Удалить ваши данные?</b>\n\nМы сотрём имя, телефон и связь с вашим Telegram. "
                       "Будущие записи отменятся, мастер получит уведомление. "
                       "Записаться снова можно будет в любой момент.",
               kb([[("Да, удалить", "fy"), ("Нет", "home")]]))


async def do_forget(update, context):
    uid = update.effective_user.id
    cancelled = db.forget(uid)
    context.user_data.clear()
    for b in cancelled:
        await notify_owner(context, uid, "❌ <b>Клиент отозвал согласие, запись отменена</b>\n\n" +
                           booking_line(b, True))
    await show(update, "Готово: ваши данные удалены"
                       + (f", отменено записей: {len(cancelled)}." if cancelled else ".")
               , kb([[("« В меню", "home")]]))


async def ask_phone(update, context):
    context.user_data["await_phone"] = True
    if update.callback_query:
        try:
            await update.callback_query.edit_message_reply_markup(None)
        except TelegramError:
            pass
    button = KeyboardButton("📱 Отправить мой номер", request_contact=True)
    await update.effective_chat.send_message(
        "Остался номер телефона, чтобы мастер мог связаться с вами.\n"
        "Нажмите кнопку внизу или напишите номер сообщением.",
        reply_markup=ReplyKeyboardMarkup([[button]], resize_keyboard=True, one_time_keyboard=True))


async def on_message(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Текст и контакты. Ждём только номер телефона, на остальное показываем меню."""
    msg = update.message
    user = update.effective_user
    if not context.user_data.get("await_phone"):
        return await msg.reply_text(welcome_text(), reply_markup=menu_markup(user.id))
    if not db.has_consent(user.id, CONSENT_VER):  # без согласия телефон не сохраняем
        context.user_data["await_phone"] = False
        await msg.reply_text("Сначала нужно согласие на обработку данных.", reply_markup=ReplyKeyboardRemove())
        return await screen_consent(update, context)
    raw = msg.contact.phone_number if msg.contact else (msg.text or "")
    phone = normalize_phone(raw if raw.startswith("+") or not msg.contact else "+" + raw)
    if not phone:
        return await msg.reply_text("Не похоже на номер. Пример: <code>+7 900 123-45-67</code>")
    name = (msg.contact.first_name if msg.contact else None) or user.first_name or ""
    db.save_client(user.id, name, phone)
    context.user_data["await_phone"] = False
    await msg.reply_text("Номер сохранён 👍", reply_markup=ReplyKeyboardRemove())
    if context.user_data.get("b", {}).get("t"):
        await next_step(update, context)
    else:
        await msg.reply_text(welcome_text(), reply_markup=menu_markup(user.id))


async def do_book(update, context):
    b = context.user_data["b"]
    user = update.effective_user
    client = db.client(user.id)
    svc = biz.service(b["s"])
    start = datetime.combine(parse_ymd(b["d"]), datetime.strptime(b["t"], "%H%M").time(), tzinfo=biz.tz)
    free = available(b["s"], b["m"], start.date()).get(start, [])
    booking_id = None
    for master_id in free:  # для «любого мастера» берём первого свободного
        booking_id = db.create(user.id, client["name"], client["phone"], svc.id, master_id,
                               start, start + timedelta(minutes=svc.minutes))
        if booking_id:
            break
    if not booking_id:
        await update.callback_query.answer("Это время только что заняли, выберите другое", show_alert=True)
        return await screen_times(update, context)
    await update.callback_query.answer("Готово!")
    context.user_data.pop("b", None)
    booking = db.get(booking_id)
    await show(update, f"🎉 <b>Вы записаны!</b>\n\n{booking_line(booking)}\n📍 {esc(biz.address)}\n\n"
                       "Напомним за день и за 2 часа до визита. "
                       "Если планы изменятся, отменить можно в «Мои записи».",
               kb([[("🗓 Мои записи", "my")], [("« В меню", "home")]]))
    await notify_owner(context, user.id, "🆕 <b>Новая запись</b>\n\n" + booking_line(booking, True))


async def screen_my(update, context):
    rows_db = db.upcoming_for(update.effective_user.id)
    if not rows_db:
        return await show(update, "У вас пока нет предстоящих записей.",
                          kb([[("📅 Записаться", "book")], [("« В меню", "home")]]))
    text = "<b>Ваши записи</b>\n\n" + "\n\n".join(booking_line(b) for b in rows_db)
    rows = [[(f"❌ Отменить {dt_from(b['start_ts'], biz.tz):%d.%m %H:%M}", f"c:{b['id']}")]
            for b in rows_db]
    rows += [[("📅 Ещё запись", "book")], [("« В меню", "home")]]
    await show(update, text, kb(rows))


async def screen_prices(update, context):
    lines = [f"• {esc(s.name)} — <b>{rub(s.price)}</b> ({s.minutes} мин)" for s in biz.services]
    await show(update, "<b>Услуги и цены</b>\n\n" + "\n".join(lines),
               kb([[("📅 Записаться", "book")], [("« В меню", "home")]]))


async def screen_info(update, context):
    days = []
    for i, key in enumerate(config.WEEKDAYS):
        days.append(f"{WD[i]}: {biz.hours.get(key) or 'выходной'}")
    text = (f"<b>{esc(biz.name)}</b>\n\n📍 {esc(biz.address)}\n📞 {esc(biz.phone)}\n\n"
            "<b>Часы работы</b>\n" + "\n".join(days))
    await show(update, text, kb([[("📅 Записаться", "book")], [("🔒 Ваши данные", "privacy")],
                                 [("« В меню", "home")]]))


async def cancel_booking(update, context, booking_id: int, by_owner: bool) -> bool:
    """Отменяет запись и сообщает другой стороне. True, если отменили."""
    b = db.get(booking_id)
    uid = update.effective_user.id
    if not b or (b["user_id"] != uid and not (by_owner and is_admin(uid))):
        await update.callback_query.answer("Запись не найдена", show_alert=True)
        return False
    if not db.cancel(booking_id):
        await update.callback_query.answer("Эта запись уже отменена", show_alert=True)
        return False
    if by_owner:
        await send(context, b["user_id"], "😔 Ваша запись отменена мастером:\n\n" + booking_line(b) +
                   f"\n\nВыберите другое время или позвоните: {esc(biz.phone)}",
                   kb([[("📅 Записаться заново", "book")]]))
    else:
        await notify_owner(context, uid, "❌ <b>Клиент отменил запись</b>\n\n" + booking_line(b, True))
    await update.callback_query.answer("Запись отменена")
    return True


# ---------- владелец ----------

async def notify_owner(context, client_id: int, text: str) -> None:
    targets = set(config.ADMIN_IDS)
    if config.DEMO:
        targets.add(client_id)
        text = "👀 <i>Так владелец узнаёт о событии:</i>\n\n" + text
    for chat_id in targets:
        await send(context, chat_id, text)


async def send(context, chat_id: int, text: str, markup=None) -> None:
    try:
        await context.bot.send_message(chat_id, text, reply_markup=markup)
    except TelegramError as e:  # клиент заблокировал бота и т. п.
        log.warning("не смог написать %s: %s", chat_id, e)


async def screen_admin_day(update, context, day: date):
    start = datetime.combine(day, time(0), tzinfo=biz.tz)
    rows_db = db.between(start, start + timedelta(days=1))
    total = sum(biz.service(b["service_id"]).price for b in rows_db if biz.service(b["service_id"]))
    head = f"🛠 <b>{fmt_day(day)}</b>"
    if not rows_db:
        text = head + "\n\nЗаписей нет."
    else:
        items = []
        for b in rows_db[:30]:
            mark = " ✅ подтвердил" if b["confirmed"] else ""
            items.append(booking_line(b, True) + mark)
        text = f"{head}\nЗаписей: {len(rows_db)}, примерно {rub(total)}\n\n" + "\n\n".join(items)
    prev_d, next_d = day - timedelta(days=1), day + timedelta(days=1)
    rows = [[("◀️", f"ad:{ymd(prev_d)}"), ("Сегодня", f"ad:{ymd(now().date())}"), ("▶️", f"ad:{ymd(next_d)}")]]
    rows += [[(f"❌ {dt_from(b['start_ts'], biz.tz):%H:%M} {(b['name'] or '')[:15]}", f"ax:{b['id']}")]
             for b in rows_db[:30]]
    rows += [[("📊 Статистика", "ast")], [("« В меню", "home")]]
    if config.DEMO:
        text = "<i>Демо: так расписание видит владелец.</i>\n\n" + text
    await show(update, text, kb(rows))


async def screen_stats(update, context):
    t = now().timestamp()
    def summ(rows):
        n = sum(r["n"] for r in rows if r["status"] == "active")
        money = sum(r["n"] * biz.service(r["service_id"]).price for r in rows
                    if r["status"] == "active" and biz.service(r["service_id"]))
        cancelled = sum(r["n"] for r in rows if r["status"] == "cancelled")
        return n, money, cancelled
    n7, m7, c7 = summ(db.stats(t, t + 7 * 86400))
    n30, m30, c30 = summ(db.stats(t - 30 * 86400, t))
    text = ("📊 <b>Статистика</b>\n\n"
            f"<b>Следующие 7 дней</b>\nЗаписей: {n7}, примерно {rub(m7)}\nОтмен: {c7}\n\n"
            f"<b>Прошлые 30 дней</b>\nВизитов: {n30}, примерно {rub(m30)}\nОтмен: {c30}")
    await show(update, text, kb([[("« К расписанию", "adm")]]))


async def cmd_admin(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_admin(update.effective_user.id):
        return
    await screen_admin_day(update, context, now().date())


# ---------- кнопки ----------

async def on_button(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    q = update.callback_query
    data = q.data or ""
    cmd, _, arg = data.partition(":")
    uid = update.effective_user.id
    b = context.user_data.get("b")

    # Шаги записи требуют начатого сценария. После перезапуска бота его нет: начинаем заново.
    if cmd in ("s", "m", "days", "d", "t", "ok") and b is None:
        context.user_data["b"] = b = {}
    if cmd in ("m", "days", "d", "t", "ok") and "s" not in b:
        await q.answer()
        return await screen_services(update, context)

    if cmd == "ok":
        if "t" not in b or "m" not in b:
            await q.answer()
            return await screen_services(update, context)
        if not (db.has_consent(uid, CONSENT_VER) and db.has_phone(uid)):
            await q.answer()
            return await next_step(update, context)
        return await do_book(update, context)
    if cmd == "cy":
        if await cancel_booking(update, context, int(arg), by_owner=False):
            await screen_my(update, context)
        return
    if cmd == "axy":
        if not is_admin(uid):
            return await q.answer()
        booking = db.get(int(arg))
        await cancel_booking(update, context, int(arg), by_owner=True)
        day = dt_from(booking["start_ts"], biz.tz).date() if booking else now().date()
        return await screen_admin_day(update, context, day)
    if cmd == "rc":
        booking = db.get(int(arg))
        if booking and booking["user_id"] == uid and booking["status"] == "active":
            db.confirm(booking["id"])
            await q.answer("Спасибо, ждём вас!")
            await show(update, "✅ Спасибо, ждём вас!\n\n" + booking_line(booking),
                       kb([[("🗓 Мои записи", "my")]]))
            return await notify_owner(context, uid, "✅ <b>Клиент подтвердил визит</b>\n\n" +
                                      booking_line(booking, True))
        return await q.answer("Запись не найдена или уже отменена", show_alert=True)

    await q.answer()
    if cmd == "home":
        await screen_home(update, context)
    elif cmd == "book":
        await screen_services(update, context)
    elif cmd == "s":
        if not biz.service(arg):
            return await screen_services(update, context)
        context.user_data["b"] = {"s": arg}
        await screen_masters(update, context)
    elif cmd == "m":
        if arg != "any" and not biz.master(arg):
            return await screen_masters(update, context)
        b["m"] = arg
        b.pop("d", None)
        await screen_days(update, context)
    elif cmd == "days":
        await screen_days(update, context)
    elif cmd == "d":
        if "m" not in b:
            return await screen_masters(update, context)
        b["d"] = arg
        b.pop("t", None)
        await screen_times(update, context)
    elif cmd == "t":
        if "d" not in b:
            return await screen_days(update, context)
        b["t"] = arg
        await next_step(update, context)
    elif cmd == "agree":
        db.save_consent(uid, CONSENT_VER)
        if (context.user_data.get("b") or {}).get("t"):
            await next_step(update, context)
        else:
            await screen_home(update, context)
    elif cmd == "disagree":
        await show(update, "Без согласия бот не может записать вас онлайн. "
                           f"Можно записаться по телефону: {esc(biz.phone)}",
                   kb([[("Передумал, даю согласие", "agree")], [("« В меню", "home")]]))
    elif cmd == "privacy":
        await screen_privacy(update, context)
    elif cmd == "forget":
        await screen_forget(update, context)
    elif cmd == "fy":
        await do_forget(update, context)
    elif cmd == "phone":
        if not db.has_consent(uid, CONSENT_VER):
            return await screen_consent(update, context)
        await ask_phone(update, context)
    elif cmd == "my":
        await screen_my(update, context)
    elif cmd == "c":
        booking = db.get(int(arg))
        if not booking or booking["user_id"] != uid or booking["status"] != "active":
            return await screen_my(update, context)
        await show(update, "Отменить запись?\n\n" + booking_line(booking),
                   kb([[("Да, отменить", f"cy:{arg}"), ("Нет", "my")]]))
    elif cmd == "prices":
        await screen_prices(update, context)
    elif cmd == "info":
        await screen_info(update, context)
    elif cmd == "adm" and is_admin(uid):
        await screen_admin_day(update, context, now().date())
    elif cmd == "ad" and is_admin(uid):
        await screen_admin_day(update, context, parse_ymd(arg))
    elif cmd == "ax" and is_admin(uid):
        booking = db.get(int(arg))
        if not booking:
            return await screen_admin_day(update, context, now().date())
        day = ymd(dt_from(booking["start_ts"], biz.tz).date())
        await show(update, "Отменить запись клиента? Он получит уведомление.\n\n" + booking_line(booking, True),
                   kb([[("Да, отменить", f"axy:{arg}"), ("Нет", f"ad:{day}")]]))
    elif cmd == "ast" and is_admin(uid):
        await screen_stats(update, context)


# ---------- фоновые задачи ----------

async def reminders_job(context: ContextTypes.DEFAULT_TYPE) -> None:
    for b, col in db.due_reminders():
        when = "Завтра" if col == "r24" else "Через 2 часа"
        if col == "r24" and dt_from(b["start_ts"], biz.tz).date() == now().date():
            when = "Сегодня"
        text = (f"⏰ <b>Напоминание.</b> {when} у вас запись:\n\n{booking_line(b)}\n"
                f"📍 {esc(biz.address)}")
        await send(context, b["user_id"], text,
                   kb([[("✅ Приду", f"rc:{b['id']}"), ("❌ Отменить", f"c:{b['id']}")]]))
        db.mark_reminded(b["id"], col)


async def cleanup_job(context: ContextTypes.DEFAULT_TYPE) -> None:
    n = db.cleanup(biz.data_retention_days)
    if n:
        log.info("удалены данные %s клиентов по сроку хранения", n)


async def post_init(app: Application) -> None:
    commands = [BotCommand("start", "Главное меню"), BotCommand("book", "Записаться"),
                BotCommand("my", "Мои записи"), BotCommand("privacy", "Ваши данные"),
                BotCommand("forget", "Удалить мои данные")]
    try:
        await app.bot.set_my_commands(commands)
    except TelegramError as e:
        log.warning("не смог поставить меню команд: %s", e)


async def cmd_book(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await screen_services(update, context)


async def cmd_my(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await screen_my(update, context)


async def cmd_privacy(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await screen_privacy(update, context)


async def cmd_forget(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await screen_forget(update, context)


def build_app() -> Application:
    app = (Application.builder().token(config.BOT_TOKEN)
           .defaults(Defaults(parse_mode=ParseMode.HTML)).post_init(post_init).build())
    app.add_handler(CommandHandler("start", cmd_start))
    app.add_handler(CommandHandler("book", cmd_book))
    app.add_handler(CommandHandler("my", cmd_my))
    app.add_handler(CommandHandler("admin", cmd_admin))
    app.add_handler(CommandHandler("privacy", cmd_privacy))
    app.add_handler(CommandHandler("forget", cmd_forget))
    app.add_handler(CallbackQueryHandler(on_button))
    app.add_handler(MessageHandler((filters.TEXT & ~filters.COMMAND) | filters.CONTACT, on_message))
    app.job_queue.run_repeating(reminders_job, interval=60, first=5)
    app.job_queue.run_repeating(cleanup_job, interval=86400, first=60)
    return app


def main() -> None:
    if not config.BOT_TOKEN:
        raise SystemExit("Нет BOT_TOKEN. Скопируй .env.example в .env и впиши токен от @BotFather.")
    if not config.ADMIN_IDS and not config.DEMO:
        log.warning("ADMIN_IDS пуст: уведомления о записях никому не придут")
    log.info("Бот «%s» запущен%s", biz.name, " в демо-режиме" if config.DEMO else "")
    build_app().run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
