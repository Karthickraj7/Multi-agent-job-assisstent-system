from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import optional_user
from ..models import CompanyProfile, Job, JobSource, Plan, SupportTicket, User, utcnow
from ..seed import PLATFORM_TENANT
from ..services.connectors import source_status
from ..services.matching import match_candidate_to_job
from ..services.search import job_dict, local_search


router = APIRouter(prefix="/public", tags=["public"])


@router.get("/plans")
def plans(db: Session = Depends(get_db)):
    rows = db.execute(select(Plan).where(Plan.active.is_(True)).order_by(Plan.sort_order)).scalars().all()
    return [
        {
            "code": p.code,
            "name": p.name,
            "description": p.description,
            "price_monthly_paise": p.price_monthly_paise,
            "price_annual_paise": p.price_annual_paise,
            "currency": p.currency,
            "quotas": p.quotas,
            "features": p.features,
        }
        for p in rows
    ]


@router.get("/stats")
def stats(db: Session = Depends(get_db)):
    return {
        "open_jobs": db.execute(select(func.count(Job.id)).where(Job.status == "open")).scalar() or 0,
        "companies": db.execute(select(func.count(func.distinct(Job.company)))).scalar() or 0,
        "live_sources": db.execute(select(func.count(JobSource.id)).where(JobSource.status == "live", JobSource.kill_switch.is_(False))).scalar() or 0,
        "manual_sources": db.execute(select(func.count(JobSource.id)).where(JobSource.access_tier == "manual_only")).scalar() or 0,
        "demo_mode": True,
        "label": "Counts include visibly labelled demo records when DEMO_MODE is enabled.",
    }


@router.get("/sources")
def sources(db: Session = Depends(get_db)):
    return source_status(db)


@router.get("/jobs")
def public_jobs(
    q: str = "",
    location: str = "",
    country: str = "",
    remote_mode: str = "",
    employment_type: str = "",
    seniority: str = "",
    company: str = "",
    salary_min: int = 0,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    user: User | None = Depends(optional_user),
):
    items, total, facets = local_search(db, {"q": q, "location": location, "country": country, "remote_mode": remote_mode, "employment_type": employment_type, "seniority": seniority, "company": company, "salary_min": salary_min}, page_size, (page - 1) * page_size, user)
    return {"items": items, "total": total, "page": page, "page_size": page_size, "facets": facets, "demo_mode": True}


@router.get("/jobs/{job_id}")
def public_job(job_id: str, db: Session = Depends(get_db), user: User | None = Depends(optional_user)):
    job = db.get(Job, job_id)
    if not job or job.status == "archived":
        raise HTTPException(status_code=404, detail="Job not found")
    match = match_candidate_to_job(db, user, job) if user else None
    return job_dict(job, match)


@router.get("/companies/{name}")
def public_company(name: str, db: Session = Depends(get_db)):
    company = db.execute(select(CompanyProfile).where(func.lower(CompanyProfile.name) == name.lower())).scalars().first()
    if not company:
        jobs = db.execute(select(Job).where(func.lower(Job.company) == name.lower()).limit(1)).scalars().first()
        if not jobs:
            raise HTTPException(status_code=404, detail="Company not found")
        return {"name": name, "description": "No verified company profile is stored yet.", "claims": [], "confidence": 0.0, "as_of": utcnow().isoformat()}
    return {
        "name": company.name,
        "domain": company.domain,
        "industry": company.industry,
        "size": company.size,
        "headquarters": company.headquarters,
        "description": company.description,
        "website": company.website,
        "founded": company.founded,
        "claims": company.claims,
        "confidence": company.confidence,
        "as_of": company.as_of.isoformat(),
    }


@router.get("/features")
def features():
    return [
        {"title": "Live multi-source discovery", "description": "Search authorized public feeds and ATS boards with per-source status and original links."},
        {"title": "Explainable matching", "description": "Weighted scoring with confidence, evidence and unknown-data handling."},
        {"title": "20-section intelligence", "description": "Company, salary, freshness, fraud, career and skill-gap analysis."},
        {"title": "Truthfulness gate", "description": "Unsupported claims are blocked before documents can be saved or approved."},
        {"title": "Automatic apply, with control", "description": "Opt-in auto-apply with per-application approval snapshots, limits and manual fallback."},
        {"title": "Privacy-first", "description": "Tenant isolation, audit logs and no third-party bot form submission."},
    ]


@router.get("/testimonials")
def testimonials():
    return [
        {"quote": "The evidence trail is what makes the match score useful. I can see exactly why a role fits.", "name": "Demo candidate", "role": "Senior engineer", "demo": True},
        {"quote": "The approval snapshot means I always know exactly what was submitted.", "name": "Demo candidate", "role": "Product designer", "demo": True},
    ]


@router.post("/contact", status_code=201)
def contact(payload: dict, request: Request, db: Session = Depends(get_db)):
    subject = str(payload.get("subject") or "Visitor contact")[:300]
    body = str(payload.get("message") or payload.get("body") or "")[:5000]
    email = str(payload.get("email") or "unknown")[:320]
    if not body:
        raise HTTPException(status_code=400, detail="Message is required")
    ticket = SupportTicket(tenant_id=PLATFORM_TENANT, user_id="visitor", subject=f"{subject} — {email}", body=body, priority="normal")
    db.add(ticket)
    db.commit()
    return {"status": "created", "ticket_id": ticket.id, "message": "Your message was stored in the support queue. Configure SMTP for email delivery receipts."}
