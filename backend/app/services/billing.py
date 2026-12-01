from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Invoice, PaymentEvent, Plan, Subscription, Tenant, User, WebhookEvent, utcnow


def verify_razorpay_payment(order_id: str, payment_id: str, signature: str) -> bool:
    if not settings.razorpay_key_secret:
        return False
    message = f"{order_id}|{payment_id}".encode()
    expected = hmac.new(settings.razorpay_key_secret.encode(), message, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature or "")


def verify_razorpay_webhook(body: bytes, signature: str) -> bool:
    if not settings.razorpay_webhook_secret:
        return False
    expected = hmac.new(settings.razorpay_webhook_secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature or "")


def create_invoice(db: Session, tenant_id: str, subscription_id: str | None, amount: int, description: str) -> Invoice:
    number = f"JP-{datetime.utcnow():%Y%m}-{secrets.token_hex(3).upper()}"
    invoice = Invoice(tenant_id=tenant_id, subscription_id=subscription_id, number=number, amount_paise=amount, currency="INR", status="paid", description=description)
    db.add(invoice)
    db.flush()
    return invoice


def _activate(db: Session, tenant: Tenant, plan: Plan, provider: str, provider_subscription_id: str | None, interval: str = "monthly") -> Subscription:
    existing = db.execute(select(Subscription).where(Subscription.tenant_id == tenant.id, Subscription.status.in_(["active", "trialing", "past_due", "grace"]))).scalars().first()
    now = utcnow()
    period_end = now + timedelta(days=365 if interval == "annual" else 30)
    if existing:
        subscription = existing
        subscription.plan_id = plan.id
        subscription.status = "active"
        subscription.provider = provider
        subscription.provider_subscription_id = provider_subscription_id
        subscription.current_period_start = now
        subscription.current_period_end = period_end
    else:
        subscription = Subscription(tenant_id=tenant.id, plan_id=plan.id, status="active", provider=provider, provider_subscription_id=provider_subscription_id, current_period_start=now, current_period_end=period_end)
        db.add(subscription)
        db.flush()
    tenant.plan_code = plan.code
    return subscription


def create_checkout(db: Session, tenant: Tenant, plan: Plan, interval: str = "monthly") -> dict[str, Any]:
    amount = plan.price_annual_paise if interval == "annual" else plan.price_monthly_paise
    if amount <= 0:
        _activate(db, tenant, plan, "free", None, interval)
        db.commit()
        return {"status": "active", "provider": "free", "message": "Free plan activated.", "amount_paise": 0}
    if settings.razorpay_key_id and settings.razorpay_key_secret:
        auth = base64.b64encode(f"{settings.razorpay_key_id}:{settings.razorpay_key_secret}".encode()).decode()
        try:
            response = httpx.post(
                "https://api.razorpay.com/v1/orders",
                headers={"Authorization": f"Basic {auth}", "Content-Type": "application/json"},
                json={"amount": amount, "currency": plan.currency, "receipt": f"jp_{secrets.token_hex(6)}", "notes": {"tenant_id": tenant.id, "plan": plan.code, "interval": interval}},
                timeout=30,
            )
            response.raise_for_status()
            order = response.json()
            return {
                "status": "live",
                "provider": "razorpay",
                "order_id": order["id"],
                "amount_paise": amount,
                "currency": plan.currency,
                "key_id": settings.razorpay_key_id,
                "checkout": {"name": "JobPilot AI", "description": f"{plan.name} ({interval})", "order_id": order["id"], "amount": amount, "currency": plan.currency},
                "message": "Razorpay order created by the backend. The browser only opens hosted Checkout.",
            }
        except Exception as exc:
            return {"status": "failed", "provider": "razorpay", "message": f"Razorpay order creation failed: {str(exc)[:200]}"}
    if settings.demo_billing_enabled:
        subscription = _activate(db, tenant, plan, "demo", f"demo_{secrets.token_hex(6)}", interval)
        invoice = create_invoice(db, tenant.id, subscription.id, amount, f"DEMO invoice — {plan.name} {interval}. No money was charged.")
        db.add(PaymentEvent(tenant_id=tenant.id, provider="demo", event_type="demo.activated", amount_paise=amount, status="succeeded", payload={"demo": True, "plan": plan.code, "interval": interval}))
        db.commit()
        return {
            "status": "demo",
            "provider": "demo",
            "subscription_id": subscription.id,
            "invoice_number": invoice.number,
            "amount_paise": amount,
            "message": "DEMO_MODE billing activated a local demo subscription and invoice. No payment was charged. Add Razorpay keys for live checkout.",
        }
    return {"status": "not_configured", "provider": None, "message": "Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET."}


def process_webhook(db: Session, provider: str, event_id: str, event_type: str, payload: dict[str, Any]) -> dict[str, Any]:
    existing = db.execute(select(WebhookEvent).where(WebhookEvent.event_id == event_id)).scalar_one_or_none()
    if existing:
        return {"status": "duplicate", "message": "Event already processed.", "event_id": event_id}
    webhook = WebhookEvent(provider=provider, event_id=event_id, event_type=event_type, payload=payload)
    db.add(webhook)
    tenant_id = (payload.get("payload", {}).get("payment", {}).get("entity", {}) or {}).get("notes", {}).get("tenant_id") or payload.get("tenant_id")
    amount = int((payload.get("payload", {}).get("payment", {}).get("entity", {}) or {}).get("amount") or 0)
    status = "processed"
    if event_type in {"payment.captured", "payment.failed", "subscription.activated", "subscription.charged", "subscription.halted", "subscription.cancelled", "refund.processed"}:
        db.add(PaymentEvent(tenant_id=tenant_id, provider=provider, event_type=event_type, amount_paise=amount, status=event_type.split(".")[-1], payload=payload))
    else:
        status = "ignored"
    db.commit()
    return {"status": status, "event_id": event_id, "event_type": event_type}


def entitlements(db: Session, tenant: Tenant) -> dict[str, Any]:
    plan = db.execute(select(Plan).where(Plan.code == tenant.plan_code)).scalar_one_or_none()
    if not plan:
        plan = db.execute(select(Plan).where(Plan.code == "free")).scalar_one_or_none()
    subscription = db.execute(select(Subscription).where(Subscription.tenant_id == tenant.id).order_by(Subscription.created_at.desc())).scalars().first()
    return {
        "plan": plan.code if plan else "free",
        "plan_name": plan.name if plan else "Free",
        "status": subscription.status if subscription else "active",
        "quotas": plan.quotas if plan else {},
        "features": plan.features if plan else [],
        "period_end": subscription.current_period_end.isoformat() if subscription and subscription.current_period_end else None,
        "source": "deterministic plan + subscription lookup",
    }
