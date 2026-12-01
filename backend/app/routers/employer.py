from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import audit, get_current_user
from ..models import Application, ApplicationEvent, Company, Job, User, utcnow
from ..schemas import CompanyIn, EmployerJobIn
from ..services.connectors import fingerprint
from ..services.documents import ats_lint
from ..services.intelligence import assess_fraud
from ..services.autoapply import EMPLOYER_DECIDABLE_STATUSES, EMPLOYER_VISIBLE_STATUSES, transition


router = APIRouter(prefix="/employer", tags=["employer"])


def _company(db: Session, user: User) -> Company:
    company = db.execute(select(Company).where(Company.tenant_id == user.tenant_id)).scalar_one_or_none()
    if not company:
        company = Company(tenant_id=user.tenant_id, name=user.full_name, verification_status="unverified")
        db.add(company)
        db.commit()
    return company


def _require_employer(user: User) -> None:
    if user.role not in {"employer", "admin", "super_admin"}:
        raise HTTPException(status_code=403, detail="Employer access required")


@router.get("/company")
def get_company(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _require_employer(user)
    company = _company(db, user)
    return {
        "id": company.id,
        "name": company.name,
        "domain": company.domain,
        "website": company.website,
        "description": company.description,
        "verified": company.verified,
        "verification_status": company.verification_status,
        "note": "Verification requires a domain-matching email or manual admin review. Unverified employers cannot auto-submit applications.",
    }


@router.put("/company")
def update_company(payload: CompanyIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _require_employer(user)
    company = _company(db, user)
    company.name = payload.name
    company.domain = payload.domain
    company.website = payload.website
    company.description = payload.description
    audit(db, action="employer.company.update", user=user, resource_type="company", resource_id=company.id)
    db.commit()
    return {"status": "updated", "id": company.id}


@router.get("/jobs")
def list_jobs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _require_employer(user)
    jobs = db.execute(select(Job).where(Job.owner_tenant_id == user.tenant_id).order_by(Job.created_at.desc())).scalars().all()
    out = []
    for job in jobs:
        count = db.execute(select(func.count(Application.id)).where(Application.job_id == job.id)).scalar() or 0
        out.append({"id": job.id, "title": job.title, "location": job.location, "status": job.status, "posted_at": job.posted_at, "applications": count, "is_demo": job.is_demo, "salary_min": job.salary_min, "salary_max": job.salary_max, "currency": job.currency})
    return out


@router.post("/jobs", status_code=201)
def create_job(payload: EmployerJobIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _require_employer(user)
    company = _company(db, user)
    if len(payload.description) < 40:
        raise HTTPException(status_code=400, detail="Please provide a fuller job description (at least 40 characters)")
    if payload.salary_min and payload.salary_max and payload.salary_min > payload.salary_max:
        raise HTTPException(status_code=400, detail="Minimum salary cannot exceed maximum salary")
    fp = fingerprint(company.name, payload.title, payload.location, payload.description)
    existing = db.execute(select(Job).where(Job.fingerprint == fp, Job.owner_tenant_id == user.tenant_id)).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="You already posted an identical job")
    job = Job(
        tenant_id=user.tenant_id,
        owner_tenant_id=user.tenant_id,
        source_key="employer",
        external_id=fp[:24],
        title=payload.title[:260],
        company=company.name[:240],
        company_domain=company.domain,
        location=payload.location[:220],
        country=payload.country[:80],
        remote_mode=payload.remote_mode,
        employment_type=payload.employment_type,
        seniority=payload.seniority,
        description=payload.description[:30000],
        salary_min=payload.salary_min,
        salary_max=payload.salary_max,
        currency=payload.currency,
        posted_at=utcnow(),
        expires_at=utcnow() + timedelta(days=payload.expires_in_days),
        fingerprint=fp,
        is_demo=False,
        required_skills=payload.required_skills[:40],
        preferred_skills=payload.preferred_skills[:40],
        requirements=payload.requirements[:40],
        min_experience=payload.min_experience,
        education_level=payload.education_level,
        contact_email=payload.contact_email,
        submission_mode="internal",
        quality_score=80,
        status="open",
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    ats = ats_lint(payload.description, job)
    flags = [w for w in ("ninja", "rockstar", "young", "he ", "she ") if w in payload.description.lower()]
    audit(db, action="employer.job.create", user=user, resource_type="job", resource_id=job.id)
    return {
        "id": job.id,
        "status": job.status,
        "submission_mode": job.submission_mode,
        "ats": ats,
        "inclusive_language_flags": flags,
        "fraud_screen": assess_fraud(db, job),
        "note": "This role is hosted on JobPilot and can receive in-platform applications. Unverified employers receive applications as packages only.",
    }


@router.patch("/jobs/{job_id}/status")
def update_job_status(job_id: str, payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _require_employer(user)
    job = db.get(Job, job_id)
    if not job or job.owner_tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="Job not found")
    status = payload.get("status", "")
    if status not in {"open", "closed", "archived"}:
        raise HTTPException(status_code=400, detail="status must be open, closed or archived")
    job.status = status
    audit(db, action="employer.job.status", user=user, resource_type="job", resource_id=job.id, detail={"status": status})
    db.commit()
    return {"status": status}


@router.get("/applications")
def applications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _require_employer(user)
    jobs = db.execute(select(Job).where(Job.owner_tenant_id == user.tenant_id)).scalars().all()
    job_ids = [j.id for j in jobs]
    if not job_ids:
        return []
    rows = db.execute(
        select(Application)
        .where(Application.job_id.in_(job_ids), Application.status.in_(EMPLOYER_VISIBLE_STATUSES))
        .order_by(Application.updated_at.desc())
    ).scalars().all()
    out = []
    for app in rows:
        job = db.get(Job, app.job_id)
        candidate = db.get(User, app.user_id)
        out.append({
            "id": app.id,
            "job_id": app.job_id,
            "job_title": job.title if job else "",
            "candidate_name": candidate.full_name if candidate else "Candidate",
            "candidate_email": candidate.email if candidate else "",
            "status": app.status,
            "submitted_at": app.submitted_at,
            "created_at": app.created_at,
            "has_resume": bool(app.resume_document_id),
            "has_cover_letter": bool(app.cover_letter_document_id),
        })
    return out


@router.get("/applications/{application_id}")
def application_detail(application_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _require_employer(user)
    app = db.get(Application, application_id)
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")
    job = db.get(Job, app.job_id)
    if not job or job.owner_tenant_id != user.tenant_id or app.status not in EMPLOYER_VISIBLE_STATUSES:
        raise HTTPException(status_code=404, detail="Application not found")
    events = db.execute(select(ApplicationEvent).where(ApplicationEvent.application_id == app.id).order_by(ApplicationEvent.created_at.asc())).scalars().all()
    return {
        "id": app.id,
        "status": app.status,
        "submitted_at": app.submitted_at,
        "job": {"id": job.id, "title": job.title},
        "resume_document_id": app.resume_document_id,
        "cover_letter_document_id": app.cover_letter_document_id,
        "events": [{"to": e.to_status, "actor": e.actor, "reason": e.reason, "created_at": e.created_at} for e in events],
        "note": "Candidates control their documents. Contact the candidate through the channel they provided.",
    }


@router.patch("/applications/{application_id}/decision")
def application_decision(application_id: str, payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _require_employer(user)
    app = db.get(Application, application_id)
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")
    job = db.get(Job, app.job_id)
    if not job or job.owner_tenant_id != user.tenant_id or app.status not in EMPLOYER_VISIBLE_STATUSES:
        raise HTTPException(status_code=404, detail="Application not found")
    decision = payload.get("decision", "")
    mapping = {"shortlist": "Interview", "reject": "Rejected", "hold": "On Hold"}
    if decision not in mapping:
        raise HTTPException(status_code=400, detail="decision must be shortlist, reject or hold")
    if app.status not in EMPLOYER_DECIDABLE_STATUSES:
        raise HTTPException(status_code=409, detail=f"A decision cannot be recorded while the application is {app.status}.")
    try:
        transition(db, app, mapping[decision], "employer", str(payload.get("note") or "Employer decision")[:500])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    db.commit()
    return {"status": app.status, "decision": decision}
