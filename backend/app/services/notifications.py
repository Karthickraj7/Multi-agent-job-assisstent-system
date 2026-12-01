from __future__ import annotations

import smtplib
from email.message import EmailMessage

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Notification, NotificationPreference, User


def create_notification(db: Session, user: User, title: str, body: str = "", type: str = "info", action_url: str = "") -> Notification:
    notification = Notification(tenant_id=user.tenant_id, user_id=user.id, type=type, title=title, body=body, action_url=action_url)
    db.add(notification)
    db.flush()
    return notification


def send_email(to: str, subject: str, body: str) -> dict[str, str]:
    if not settings.smtp_host:
        return {"status": "not_configured", "message": "SMTP is not configured. The draft is stored in-app only."}
    try:
        message = EmailMessage()
        message["From"] = settings.email_from
        message["To"] = to
        message["Subject"] = subject
        message.set_content(body)
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as smtp:
            smtp.starttls()
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(message)
        return {"status": "sent", "message": "Email sent through the configured SMTP provider."}
    except Exception as exc:
        return {"status": "failed", "message": str(exc)[:240]}


def get_preferences(db: Session, user: User) -> NotificationPreference:
    pref = db.execute(select(NotificationPreference).where(NotificationPreference.user_id == user.id)).scalar_one_or_none()
    if not pref:
        pref = NotificationPreference(user_id=user.id)
        db.add(pref)
        db.commit()
    return pref
