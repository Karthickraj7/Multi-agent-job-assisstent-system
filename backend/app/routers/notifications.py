from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import get_current_user
from ..models import Notification, NotificationPreference, User
from ..services.notifications import get_preferences, send_email


router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("")
def list_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Notification).where(Notification.user_id == user.id).order_by(Notification.created_at.desc()).limit(100)).scalars().all()
    return [{"id": n.id, "type": n.type, "title": n.title, "body": n.body, "read": n.read, "action_url": n.action_url, "created_at": n.created_at} for n in rows]


@router.get("/unread-count")
def unread(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    count = db.execute(select(func.count(Notification.id)).where(Notification.user_id == user.id, Notification.read.is_(False))).scalar() or 0
    return {"unread": count}


@router.post("/{notification_id}/read")
def mark_read(notification_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(Notification, notification_id)
    if not row or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="Notification not found")
    row.read = True
    db.commit()
    return {"status": "read"}


@router.post("/read-all")
def mark_all_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Notification).where(Notification.user_id == user.id, Notification.read.is_(False))).scalars().all()
    for row in rows:
        row.read = True
    db.commit()
    return {"status": "read", "updated": len(rows)}


@router.get("/preferences")
def preferences(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pref = get_preferences(db, user)
    return {"email": pref.email, "in_app": pref.in_app, "digest": pref.digest, "quiet_start": pref.quiet_start, "quiet_end": pref.quiet_end, "smtp_status": "configured" if settings.smtp_host else "not_configured"}


@router.put("/preferences")
def update_preferences(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pref = get_preferences(db, user)
    for key in ("email", "in_app", "digest", "quiet_start", "quiet_end"):
        if key in payload:
            setattr(pref, key, payload[key])
    db.commit()
    return {"status": "updated"}


@router.post("/test-email")
def test_email(user: User = Depends(get_current_user)):
    return send_email(user.email, "JobPilot notification test", "This is a delivery test from your JobPilot notification settings.")
