from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import audit, require_admin, require_platform_staff, require_super_admin
from ..models import (
    AIProvider,
    AIRequest,
    Application,
    AuditLog,
    FeatureFlag,
    FraudReport,
    Job,
    JobSource,
    McpServer,
    Plan,
    Subscription,
    SupportTicket,
    Tenant,
    User,
    utcnow,
)
from ..schemas import FeatureFlagIn, PlanIn, ProviderKeyIn
from ..security import encrypt_secret, mask_key
from ..services.ai_gateway import test_provider
from ..services.intelligence import assess_fraud


router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/overview")
def overview(user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    total_users = db.execute(select(func.count(User.id))).scalar() or 0
    total_jobs = db.execute(select(func.count(Job.id))).scalar() or 0
    total_apps = db.execute(select(func.count(Application.id))).scalar() or 0
    total_tenants = db.execute(select(func.count(Tenant.id))).scalar() or 0
    open_reports = db.execute(select(func.count(FraudReport.id)).where(FraudReport.status == "open")).scalar() or 0
    open_tickets = db.execute(select(func.count(SupportTicket.id)).where(SupportTicket.status == "open")).scalar() or 0
    ai_cost = db.execute(select(func.coalesce(func.sum(AIRequest.cost_paise), 0))).scalar() or 0
    return {
        "users": total_users,
        "tenants": total_tenants,
        "jobs": total_jobs,
        "applications": total_apps,
        "open_fraud_reports": open_reports,
        "open_support_tickets": open_tickets,
        "ai_cost_paise": int(ai_cost),
        "cohort_minimum": 5,
        "note": "Aggregated counts only. Cohorts smaller than 5 are not broken down to protect privacy.",
        "environment": settings.environment,
        "demo_mode": settings.demo_mode,
    }


@router.get("/users")
def users(q: str = "", page: int = Query(default=1, ge=1), page_size: int = Query(default=25, ge=1, le=100), user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    query = select(User)
    if q:
        query = query.where(User.email.ilike(f"%{q}%"))
    total = db.execute(select(func.count()).select_from(query.subquery())).scalar() or 0
    rows = db.execute(query.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).scalars().all()
    return {
        "total": total,
        "items": [{"id": u.id, "email": u.email, "full_name": u.full_name, "role": u.role, "status": u.status, "tenant_id": u.tenant_id, "mfa_enabled": u.mfa_enabled, "email_verified": u.email_verified, "created_at": u.created_at, "last_login_at": u.last_login_at} for u in rows],
    }


@router.patch("/users/{user_id}")
def update_user(user_id: str, payload: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.role == "super_admin" and admin.role != "super_admin":
        raise HTTPException(status_code=403, detail="Only a super admin can modify a super admin")
    new_status = payload.get("status")
    if new_status and new_status in {"active", "suspended"}:
        target.status = new_status
    new_role = payload.get("role")
    if new_role and new_role in {"candidate", "employer", "support_admin", "admin"}:
        if admin.role != "super_admin" and new_role in {"admin", "support_admin"}:
            raise HTTPException(status_code=403, detail="Only a super admin can grant platform roles")
        target.role = new_role
    audit(db, action="admin.user.update", user=admin, resource_type="user", resource_id=target.id, detail={"status": target.status, "role": target.role})
    db.commit()
    return {"id": target.id, "status": target.status, "role": target.role}


@router.get("/fraud-reports")
def fraud_reports(status: str = "open", user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    query = select(FraudReport)
    if status:
        query = query.where(FraudReport.status == status)
    rows = db.execute(query.order_by(FraudReport.created_at.desc())).scalars().all()
    out = []
    for r in rows:
        job = db.get(Job, r.job_id)
        out.append({
            "id": r.id,
            "job_id": r.job_id,
            "job_title": job.title if job else "",
            "company": job.company if job else "",
            "reason": r.reason,
            "status": r.status,
            "admin_note": r.admin_note,
            "created_at": r.created_at,
            "automated_signals": assess_fraud(db, job, persist=False) if job else None,
        })
    return out


@router.patch("/fraud-reports/{report_id}")
def resolve_fraud_report(report_id: str, payload: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    report = db.get(FraudReport, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    action = payload.get("action", "")
    if action not in {"dismiss", "archive_job", "warn"}:
        raise HTTPException(status_code=400, detail="action must be dismiss, archive_job or warn")
    report.status = "dismissed" if action == "dismiss" else "actioned"
    report.admin_note = str(payload.get("note") or "")[:5000]
    if action == "archive_job":
        job = db.get(Job, report.job_id)
        if job:
            job.status = "archived"
    audit(db, action="admin.fraud.resolve", user=admin, resource_type="fraud_report", resource_id=report.id, detail={"action": action})
    db.commit()
    return {"status": report.status, "action": action, "note": "A human admin made this decision."}


@router.get("/jobs")
def admin_jobs(q: str = "", status: str = "", page: int = Query(default=1, ge=1), page_size: int = Query(default=25, ge=1, le=100), user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    query = select(Job)
    if q:
        query = query.where(Job.title.ilike(f"%{q}%"))
    if status:
        query = query.where(Job.status == status)
    total = db.execute(select(func.count()).select_from(query.subquery())).scalar() or 0
    rows = db.execute(query.order_by(Job.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).scalars().all()
    return {
        "total": total,
        "items": [{"id": j.id, "title": j.title, "company": j.company, "status": j.status, "source_key": j.source_key, "is_demo": j.is_demo, "posted_at": j.posted_at, "quality_score": j.quality_score} for j in rows],
    }


@router.patch("/jobs/{job_id}")
def admin_job(job_id: str, payload: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    status = payload.get("status")
    if status and status in {"open", "closed", "archived", "flagged"}:
        job.status = status
    if payload.get("quality_score") is not None:
        job.quality_score = max(0, min(100, int(payload["quality_score"])))
    audit(db, action="admin.job.update", user=admin, resource_type="job", resource_id=job.id, detail={"status": job.status})
    db.commit()
    return {"id": job.id, "status": job.status, "quality_score": job.quality_score}


@router.get("/sources")
def admin_sources(user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    rows = db.execute(select(JobSource).order_by(JobSource.name)).scalars().all()
    return [{"id": s.id, "key": s.key, "name": s.name, "access_tier": s.access_tier, "status": s.status, "kill_switch": s.kill_switch, "quota_used": s.quota_used, "quota_limit": s.quota_limit, "p95_latency_ms": s.p95_latency_ms, "last_success_at": s.last_success_at, "attribution": s.attribution} for s in rows]


@router.patch("/sources/{source_id}")
def toggle_source(source_id: str, payload: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    source = db.get(JobSource, source_id)
    if not source:
        raise HTTPException(status_code=404, detail="Source not found")
    if "kill_switch" in payload:
        source.kill_switch = bool(payload["kill_switch"])
    if payload.get("status") in {"live", "degraded", "not_configured", "manual_only", "unavailable"}:
        source.status = payload["status"]
    audit(db, action="admin.source.update", user=admin, resource_type="job_source", resource_id=source.id, detail={"kill_switch": source.kill_switch, "status": source.status})
    db.commit()
    return {"id": source.id, "kill_switch": source.kill_switch, "status": source.status}


@router.get("/plans")
def admin_plans(user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    rows = db.execute(select(Plan).order_by(Plan.sort_order)).scalars().all()
    return [{"id": p.id, "code": p.code, "name": p.name, "price_monthly_paise": p.price_monthly_paise, "price_annual_paise": p.price_annual_paise, "currency": p.currency, "active": p.active, "quotas": p.quotas, "features": p.features} for p in rows]


@router.post("/plans", status_code=201)
def create_plan(payload: PlanIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    existing = db.execute(select(Plan).where(Plan.code == payload.code)).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Plan code already exists")
    plan = Plan(**payload.model_dump(), sort_order=(db.execute(select(func.count(Plan.id))).scalar() or 0))
    db.add(plan)
    audit(db, action="admin.plan.create", user=admin, resource_type="plan", resource_id=plan.id, detail={"code": plan.code})
    db.commit()
    return {"id": plan.id, "code": plan.code}


@router.put("/plans/{plan_id}")
def update_plan(plan_id: str, payload: PlanIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    plan = db.get(Plan, plan_id)
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    for key, value in payload.model_dump().items():
        setattr(plan, key, value)
    audit(db, action="admin.plan.update", user=admin, resource_type="plan", resource_id=plan.id)
    db.commit()
    return {"id": plan.id, "status": "updated"}


@router.get("/feature-flags")
def feature_flags(user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    rows = db.execute(select(FeatureFlag).order_by(FeatureFlag.key)).scalars().all()
    return [{"id": f.id, "key": f.key, "name": f.name, "description": f.description, "enabled": f.enabled, "rollout": f.rollout} for f in rows]


@router.post("/feature-flags", status_code=201)
def create_flag(payload: FeatureFlagIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if db.execute(select(FeatureFlag).where(FeatureFlag.key == payload.key)).scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Flag already exists")
    flag = FeatureFlag(**payload.model_dump())
    db.add(flag)
    audit(db, action="admin.flag.create", user=admin, resource_type="feature_flag", resource_id=flag.id)
    db.commit()
    return {"id": flag.id, "key": flag.key}


@router.patch("/feature-flags/{flag_id}")
def update_flag(flag_id: str, payload: dict, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    flag = db.get(FeatureFlag, flag_id)
    if not flag:
        raise HTTPException(status_code=404, detail="Flag not found")
    if "enabled" in payload:
        flag.enabled = bool(payload["enabled"])
    if "rollout" in payload:
        flag.rollout = max(0, min(100, int(payload["rollout"])))
    audit(db, action="admin.flag.update", user=admin, resource_type="feature_flag", resource_id=flag.id, detail={"enabled": flag.enabled, "rollout": flag.rollout})
    db.commit()
    return {"id": flag.id, "enabled": flag.enabled, "rollout": flag.rollout}


@router.get("/ai-providers")
def ai_providers(user: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.execute(select(AIProvider).order_by(AIProvider.key)).scalars().all()
    return [{"id": p.id, "key": p.key, "name": p.name, "status": p.status, "base_url": p.base_url, "default_model": p.default_model, "enabled": p.enabled, "key_last4": p.key_last4, "has_key": bool(p.encrypted_key)} for p in rows]


@router.post("/ai-providers")
def save_provider(payload: ProviderKeyIn, admin: User = Depends(require_super_admin), db: Session = Depends(get_db)):
    provider = db.execute(select(AIProvider).where(AIProvider.key == payload.provider)).scalar_one_or_none()
    if not provider:
        provider = AIProvider(key=payload.provider, name=payload.provider.title(), base_url="")
        db.add(provider)
    provider.encrypted_key = encrypt_secret(payload.api_key)
    provider.key_last4 = payload.api_key[-4:]
    provider.enabled = payload.enabled
    provider.status = "configured" if payload.enabled else "disabled"
    if payload.model:
        provider.default_model = payload.model
    audit(db, action="admin.ai_provider.save", user=admin, resource_type="ai_provider", resource_id=provider.id, detail={"provider": provider.key, "enabled": provider.enabled})
    db.commit()
    return {"id": provider.id, "status": provider.status, "masked": mask_key(payload.api_key), "note": "The API key is encrypted at rest and never returned by the API."}


@router.post("/ai-providers/{provider_id}/test")
def test_ai_provider(provider_id: str, admin: User = Depends(require_super_admin), db: Session = Depends(get_db)):
    provider = db.get(AIProvider, provider_id)
    if not provider:
        raise HTTPException(status_code=404, detail="Provider not found")
    result = test_provider(db, provider)
    audit(db, action="admin.ai_provider.test", user=admin, resource_type="ai_provider", resource_id=provider.id, detail={"status": result.get("status")})
    db.commit()
    return result


@router.get("/audit-logs")
def audit_logs(page: int = Query(default=1, ge=1), page_size: int = Query(default=50, ge=1, le=200), action: str = "", user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    query = select(AuditLog)
    if action:
        query = query.where(AuditLog.action.ilike(f"%{action}%"))
    total = db.execute(select(func.count()).select_from(query.subquery())).scalar() or 0
    rows = db.execute(query.order_by(AuditLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).scalars().all()
    return {
        "total": total,
        "items": [{"id": a.id, "action": a.action, "tenant_id": a.tenant_id, "user_id": a.user_id, "resource_type": a.resource_type, "resource_id": a.resource_id, "detail": a.detail, "ip": a.ip, "hash": a.hash, "prev_hash": a.prev_hash, "created_at": a.created_at} for a in rows],
    }


@router.get("/audit-logs/verify")
def verify_audit_chain(user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    rows = db.execute(select(AuditLog).order_by(AuditLog.seq.asc())).scalars().all()
    import hashlib
    import json

    prev = ""
    broken = []
    for row in rows:
        payload = {"action": row.action, "tenant_id": row.tenant_id, "user_id": row.user_id, "resource_type": row.resource_type, "resource_id": row.resource_id, "detail": row.detail, "prev_hash": prev}
        digest = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
        if digest != row.hash or row.prev_hash != prev:
            broken.append(row.id)
        prev = row.hash
    return {"entries": len(rows), "intact": not broken, "broken_ids": broken[:20], "note": "The audit log is a hash chain; each entry commits to the previous hash."}


@router.get("/support-tickets")
def support_tickets(status: str = "open", user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    query = select(SupportTicket)
    if status:
        query = query.where(SupportTicket.status == status)
    rows = db.execute(query.order_by(SupportTicket.created_at.desc())).scalars().all()
    return [{"id": t.id, "subject": t.subject, "body": t.body, "priority": t.priority, "status": t.status, "user_id": t.user_id, "created_at": t.created_at} for t in rows]


@router.patch("/support-tickets/{ticket_id}")
def reply_ticket(ticket_id: str, payload: dict, admin: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    ticket = db.get(SupportTicket, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    if payload.get("response"):
        ticket.response = str(payload["response"])[:5000]
    if payload.get("status") in {"open", "resolved", "closed"}:
        ticket.status = payload["status"]
    audit(db, action="admin.ticket.reply", user=admin, resource_type="support_ticket", resource_id=ticket.id, detail={"status": ticket.status})
    db.commit()
    return {"id": ticket.id, "status": ticket.status}


@router.get("/subscriptions")
def subscriptions(user: User = Depends(require_platform_staff), db: Session = Depends(get_db)):
    rows = db.execute(select(Subscription).order_by(Subscription.created_at.desc())).scalars().all()
    return [{"id": s.id, "tenant_id": s.tenant_id, "plan_id": s.plan_id, "status": s.status, "provider": s.provider, "current_period_end": s.current_period_end, "cancel_at_period_end": s.cancel_at_period_end} for s in rows]
