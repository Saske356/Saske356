"""Тексты про персональные данные: согласие и краткая политика для бота.

Согласие показывается отдельным сообщением с отдельной кнопкой: с 1 сентября 2025 года
его нельзя прятать внутрь других документов. Перед первым реальным клиентом
покажи эти тексты юристу.
"""

import hashlib
import html

from config import Business

esc = html.escape


def operator_line(biz: Business) -> str:
    op = biz.operator
    parts = [op.get("name", "")]
    if op.get("inn"):
        parts.append(f"ИНН {op['inn']}")
    if op.get("address"):
        parts.append(op["address"])
    return ", ".join(esc(p) for p in parts if p)


def consent_text(biz: Business) -> str:
    op = biz.operator
    processor = (f" Обработку по поручению оператора может вести {esc(biz.processor)}, "
                 "который обслуживает бота.") if biz.processor else ""
    withdraw = "командой /forget в этом боте"
    if op.get("email"):
        withdraw += f" или письмом на {esc(op['email'])}"
    policy = f'\n\nПолитика конфиденциальности: {esc(biz.privacy_url)}' if biz.privacy_url else \
        "\n\nПолитика конфиденциальности: команда /privacy."
    return (
        "<b>Согласие на обработку персональных данных</b>\n\n"
        f"Я даю согласие оператору {operator_line(biz)} на обработку моих персональных данных: "
        "имени, номера телефона, Telegram ID и сведений о моих записях.\n\n"
        "<b>Цель:</b> запись на услуги, напоминания о визите и связь по записи.\n"
        "<b>Действия:</b> сбор, запись, хранение, уточнение, использование, удаление, "
        "с использованием средств автоматизации. Данные хранятся на сервере в России."
        f"{processor}\n"
        f"<b>Срок:</b> до отзыва согласия, но не дольше {biz.data_retention_days} дней "
        "после последнего визита, затем данные удаляются.\n"
        f"<b>Отозвать согласие</b> можно в любой момент {withdraw}."
        + policy
    )


def consent_version(biz: Business) -> str:
    """Короткий отпечаток текста: если текст поменяется, бот попросит согласие снова."""
    return hashlib.sha256(consent_text(biz).encode()).hexdigest()[:12]


def policy_text(biz: Business) -> str:
    op = biz.operator
    email = f"\nПочта для запросов: {esc(op['email'])}" if op.get("email") else ""
    link = f"\n\nПолный текст политики: {esc(biz.privacy_url)}" if biz.privacy_url else ""
    return (
        "<b>Как мы обращаемся с вашими данными</b>\n\n"
        f"Оператор: {operator_line(biz)}.{email}\n\n"
        "• Собираем только имя, телефон, Telegram ID и ваши записи.\n"
        "• Используем только для записи, напоминаний и связи по записи. "
        "Не продаём и не передаём для рекламы.\n"
        "• Храним на сервере в России.\n"
        f"• Удаляем через {biz.data_retention_days} дней после последнего визита.\n"
        "• Удалить данные сразу: команда /forget." + link
    )
