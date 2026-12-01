from __future__ import annotations

from datetime import datetime, timedelta, timezone

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import get_current_user
from ..models import CompanyProfile, FraudAssessment, FraudReport, IntelligenceReport, Job, User, utcnow
from ..services.intelligence import assess_fraud, build_intelligence_report, company_intelligence, salary_intelligence


router = APIRouter(prefix="/intelligence", tags=["intelligence"])


def _report_dict(report: IntelligenceReport) -> dict:
    return {
        "id": report.id,
        "job_id": report.job_id,
        "depth": report.depth,
        "version": report.version,
        "data": report.data,
        "match_score": report.match_score,
        "confidence": report.confidence,
        "recommendation": report.recommendation,
        "created_at": report.created_at,
        "expires_at": report.expires_at,
        "stale": bool(report.expires_at and report.expires_at < utcnow()),
    }


@router.post("/jobs/{job_id}/report")
def create_report(job_id: str, payload: dict | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    depth = (payload or {}).get("depth", "deep")
    if depth not in {"quick", "deep"}:
        raise HTTPException(status_code=400, detail="depth must be quick or deep")
    report = build_intelligence_report(db, user, job, depth)
    return _report_dict(report)


@router.get("/jobs/{job_id}")
def get_report(job_id: str, depth: str = Query(default="deep"), refresh: bool = False, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    existing = db.execute(select(IntelligenceReport).where(IntelligenceReport.user_id == user.id, IntelligenceReport.job_id == job_id, IntelligenceReport.depth == depth).order_by(IntelligenceReport.created_at.desc())).scalars().first()
    if existing and not refresh and (not existing.expires_at or existing.expires_at > utcnow()):
        return _report_dict(existing)
    report = build_intelligence_report(db, user, job, depth)
    return _report_dict(report)


@router.get("/reports")
def list_reports(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    reports = db.execute(select(IntelligenceReport).where(IntelligenceReport.user_id == user.id).order_by(IntelligenceReport.created_at.desc())).scalars().all()
    return [_report_dict(r) for r in reports]


@router.get("/reports/{report_id}")
def get_report_by_id(report_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    report = db.get(IntelligenceReport, report_id)
    if not report or report.user_id != user.id:
        raise HTTPException(status_code=404, detail="Report not found")
    return _report_dict(report)


@router.post("/reports/{report_id}/share")
def share_report(report_id: str, payload: dict | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    report = db.get(IntelligenceReport, report_id)
    if not report or report.user_id != user.id:
        raise HTTPException(status_code=404, detail="Report not found")
    hours = int((payload or {}).get("expires_in_hours", 72))
    token = jwt.encode({"sub": report.id, "tid": user.tenant_id, "type": "share", "exp": datetime.now(timezone.utc) + timedelta(hours=hours)}, settings.secret_key, algorithm="HS256")
    return {"share_token": token, "expires_in_hours": hours, "url": f"/shared/report/{token}"}


@router.post("/compare")
def compare_jobs(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job_ids = payload.get("job_ids", [])
    if not 2 <= len(job_ids) <= 4:
        raise HTTPException(status_code=400, detail="Select 2 to 4 jobs to compare")
    reports = []
    for job_id in job_ids:
        job = db.get(Job, job_id)
        if not job:
            raise HTTPException(status_code=404, detail=f"Job {job_id} not found")
        reports.append(_report_dict(build_intelligence_report(db, user, job, "quick")))
    return {"jobs": reports, "note": "Quick reports are used for side-by-side comparison."}


@router.get("/companies/{name}")
def company(name: str, db: Session = Depends(get_db)):
    profile = db.execute(select(CompanyProfile).where(CompanyProfile.name.ilike(name))).scalars().first()
    if not profile:
        job = db.execute(select(Job).where(Job.company.ilike(name))).scalars().first()
        if not job:
            raise HTTPException(status_code=404, detail="Company not found")
        return company_intelligence(db, job)
    return {
        "name": profile.name,
        "domain": profile.domain,
        "industry": profile.industry,
        "size": profile.size,
        "headquarters": profile.headquarters,
        "description": profile.description,
        "website": profile.website,
        "founded": profile.founded,
        "claims": profile.claims,
        "verified_claims": [c for c in (profile.claims or []) if c.get("type") == "fact"],
        "opinions": [c for c in (profile.claims or []) if c.get("type") in {"opinion", "estimate"}],
        "confidence": profile.confidence,
        "as_of": profile.as_of.isoformat(),
    }


@router.get("/jobs/{job_id}/salary")
def salary(job_id: str, db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return salary_intelligence(db, job)


@router.get("/jobs/{job_id}/fraud")
def fraud(job_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return assess_fraud(db, job)


@router.post("/fraud/report", status_code=201)
def report_fraud(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, payload.get("job_id", ""))
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    reason = str(payload.get("reason") or "").strip()
    if len(reason) < 5:
        raise HTTPException(status_code=400, detail="Please describe the issue")
    report = FraudReport(tenant_id=user.tenant_id, user_id=user.id, job_id=job.id, reason=reason[:5000])
    db.add(report)
    db.commit()
    return {"id": report.id, "status": report.status, "message": "Report received for admin review. This does not automatically change the listing."}
