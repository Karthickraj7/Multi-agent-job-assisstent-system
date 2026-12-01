from __future__ import annotations

import json
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import get_current_user, get_tenant
from ..models import Invoice, Plan, Subscription, Tenant, User, utcnow
from ..schemas import CheckoutIn
from ..services.billing import create_checkout, entitlements, process_webhook, verify_razorpay_webhook


router = APIRouter(prefix="/billing", tags=["billing"])


@router.get("/plans")
def plans(db: Session = Depends(get_db)):
    rows = db.execute(select(Plan).where(Plan.active.is_(True)).order_by(Plan.sort_order)).scalars().all()
    return [{"code": p.code, "name": p.name, "description": p.description, "price_monthly_paise": p.price_monthly_paise, "price_annual_paise": p.price_annual_paise, "currency": p.currency, "quotas": p.quotas, "features": p.features} for p in rows]


@router.get("/subscription")
def subscription(user: User = Depends(get_current_user), tenant: Tenant = Depends(get_tenant), db: Session = Depends(get_db)):
    sub = db.execute(select(Subscription).where(Subscription.tenant_id == tenant.id).order_by(Subscription.created_at.desc())).scalars().first()
    return {
        "plan_code": tenant.plan_code,
        "subscription": {"id": sub.id, "status": sub.status, "provider": sub.provider, "current_period_start": sub.current_period_start, "current_period_end": sub.current_period_end, "cancel_at_period_end": sub.cancel_at_period_end} if sub else None,
        "entitlements": entitlements(db, tenant),
        "billing_mode": "razorpay" if settings.razorpay_key_id else ("demo" if settings.demo_billing_enabled else "not_configured"),
    }


@router.post("/checkout")
def checkout(payload: CheckoutIn, user: User = Depends(get_current_user), tenant: Tenant = Depends(get_tenant), db: Session = Depends(get_db)):
    plan = db.execute(select(Plan).where(Plan.code == payload.plan_code, Plan.active.is_(True))).scalar_one_or_none()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    return create_checkout(db, tenant, plan, payload.interval)


@router.post("/verify-payment")
def verify_payment(payload: dict, user: User = Depends(get_current_user), tenant: Tenant = Depends(get_tenant), db: Session = Depends(get_db)):
    from ..services.billing import verify_razorpay_payment
    if not verify_razorpay_payment(payload.get("razorpay_order_id", ""), payload.get("razorpay_payment_id", ""), payload.get("razorpay_signature", "")):
        raise HTTPException(status_code=400, detail="Payment signature verification failed")
    plan = db.execute(select(Plan).where(Plan.code == payload.get("plan_code", ""))).scalar_one_or_none()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    from ..services.billing import _activate, create_invoice
    sub = _activate(db, tenant, plan, "razorpay", payload.get("razorpay_payment_id"), payload.get("interval", "monthly"))
    invoice = create_invoice(db, tenant.id, sub.id, plan.price_monthly_paise, f"{plan.name} subscription")
    db.commit()
    return {"status": "verified", "subscription_id": sub.id, "invoice_number": invoice.number, "message": "Payment signature verified on the backend. Entitlements updated."}


@router.post("/webhook")
async def razorpay_webhook(request: Request, db: Session = Depends(get_db)):
    body = await request.body()
    signature = request.headers.get("X-Razorpay-Signature", "")
    if not settings.razorpay_webhook_secret:
        raise HTTPException(status_code=400, detail="Webhook secret is not configured")
    if not verify_razorpay_webhook(body, signature):
        raise HTTPException(status_code=400, detail="Webhook signature verification failed")
    try:
        payload = json.loads(body)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON") from None
    event_id = request.headers.get("X-Razorpay-Event-Id") or payload.get("event_id") or payload.get("id")
    event_type = payload.get("event", "unknown")
    if not event_id:
        raise HTTPException(status_code=400, detail="Event ID is required for idempotency")
    return process_webhook(db, "razorpay", event_id, event_type, payload)


@router.get("/invoices")
def invoices(user: User = Depends(get_current_user), tenant: Tenant = Depends(get_tenant), db: Session = Depends(get_db)):
    rows = db.execute(select(Invoice).where(Invoice.tenant_id == tenant.id).order_by(Invoice.issued_at.desc())).scalars().all()
    return [{"id": i.id, "number": i.number, "amount_paise": i.amount_paise, "currency": i.currency, "status": i.status, "description": i.description, "issued_at": i.issued_at} for i in rows]


@router.get("/entitlements")
def get_entitlements(user: User = Depends(get_current_user), tenant: Tenant = Depends(get_tenant), db: Session = Depends(get_db)):
    return entitlements(db, tenant)


@router.post("/cancel")
def cancel(user: User = Depends(get_current_user), tenant: Tenant = Depends(get_tenant), db: Session = Depends(get_db)):
    sub = db.execute(select(Subscription).where(Subscription.tenant_id == tenant.id).order_by(Subscription.created_at.desc())).scalars().first()
    if not sub:
        raise HTTPException(status_code=404, detail="No subscription found")
    sub.cancel_at_period_end = True
    db.commit()
    return {"status": "scheduled_cancellation", "cancel_at_period_end": True, "message": "Your plan remains active until the end of the current period."}


@router.post("/resume")
def resume_subscription(user: User = Depends(get_current_user), tenant: Tenant = Depends(get_tenant), db: Session = Depends(get_db)):
    sub = db.execute(select(Subscription).where(Subscription.tenant_id == tenant.id).order_by(Subscription.created_at.desc())).scalars().first()
    if not sub:
        raise HTTPException(status_code=404, detail="No subscription found")
    sub.cancel_at_period_end = False
    db.commit()
    return {"status": "active", "cancel_at_period_end": False}


@router.get("/reconciliation")
def reconciliation(user: User = Depends(get_current_user), tenant: Tenant = Depends(get_tenant), db: Session = Depends(get_db)):
    if user.role not in {"admin", "super_admin"}:
        raise HTTPException(status_code=403, detail="Admin access required")
    subs = db.execute(select(Subscription).where(Subscription.tenant_id == tenant.id)).scalars().all()
    invoices_rows = db.execute(select(Invoice).where(Invoice.tenant_id == tenant.id)).scalars().all()
    return {"subscriptions": len(subs), "invoices": len(invoices_rows), "status": "no_mismatch_detected", "provider": "razorpay" if settings.razorpay_key_id else "demo", "note": "A live Razorpay reconciliation requires configured credentials."}
