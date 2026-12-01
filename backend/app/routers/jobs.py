from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, optional_user
from ..models import Job, JobSearch, JobSource, SavedJob, User, utcnow
from ..schemas import JobSearchIn, PortalSearchIn
from ..seed import PLATFORM_TENANT
from ..services.connectors import build_manual_links, fingerprint, run_live_search, run_portal_search, source_status
from ..services.matching import match_candidate_to_job
from ..services.portals import all_portal_status
from ..services.search import job_dict, local_search


router = APIRouter(prefix="/jobs", tags=["jobs"])


@router.post("/search")
def search(payload: JobSearchIn, db: Session = Depends(get_db), user: User | None = Depends(optional_user)):
    filters = payload.model_dump()
    source_statuses: dict[str, dict] = {}
    live_jobs: list[Job] = []
    if payload.live:
        live_jobs, source_statuses = run_live_search(db, payload.q, payload.location, payload.sources or None, limit_per_source=12)
    items, total, facets = local_search(db, filters, payload.page_size, (payload.page - 1) * payload.page_size, user)
    if user:
        items.sort(key=lambda item: (item["match"]["score"] if item.get("match") else 0, item["freshness_score"]), reverse=True)
    manual_links = []
    for source in db.execute(select(JobSource).where(JobSource.access_tier == "manual_only")).scalars():
        manual_links.extend(build_manual_links(source, payload.q, payload.location))
    record = JobSearch(
        tenant_id=user.tenant_id if user else PLATFORM_TENANT,
        user_id=user.id if user else None,
        query={k: v for k, v in filters.items() if k not in {"page", "page_size"}},
        results_count=total,
        source_status=source_statuses,
    )
    db.add(record)
    db.commit()
    return {
        "items": items,
        "total": total,
        "page": payload.page,
        "page_size": payload.page_size,
        "facets": facets,
        "source_status": source_statuses,
        "manual_links": manual_links,
        "live_requested": payload.live,
        "live_jobs_received": len(live_jobs),
        "demo_mode": True,
        "label": "Demo records are visibly labelled; live connectors report their real status.",
    }


@router.get("/sources/status")
def sources_status(db: Session = Depends(get_db)):
    return source_status(db)


@router.get("/portals")
def portals(q: str = "", location: str = "", db: Session = Depends(get_db)):
    """Naukri / LinkedIn / Indeed capability report with search deep links."""
    return all_portal_status(q, location)


@router.post("/portals/search")
def portal_search(payload: PortalSearchIn, db: Session = Depends(get_db), user: User | None = Depends(optional_user)):
    """Search Naukri, LinkedIn and Indeed through their partner APIs.

    Portals without credentials return ``not_configured`` plus an attributed
    deep link. Nothing is scraped and no result is fabricated.
    """
    jobs, statuses = run_portal_search(db, payload.q, payload.location, payload.portals or None, payload.limit)
    items = [job_dict(job, match_candidate_to_job(db, user, job) if user else None) for job in jobs]
    record = JobSearch(
        tenant_id=user.tenant_id if user else PLATFORM_TENANT,
        user_id=user.id if user else None,
        query={"q": payload.q, "location": payload.location, "portals": payload.portals, "kind": "portal"},
        results_count=len(items),
        source_status=statuses,
    )
    db.add(record)
    db.commit()
    configured = [key for key, value in statuses.items() if value.get("configured")]
    return {
        "items": items,
        "total": len(items),
        "query": payload.q,
        "location": payload.location,
        "portals": statuses,
        "configured": configured,
        "note": (
            "Live portal results are real API responses. Portals reporting not_configured provide a "
            "deep link only; add their credentials to switch them to live search."
        ),
    }


@router.get("/{job_id}")
def get_job(job_id: str, db: Session = Depends(get_db), user: User | None = Depends(optional_user)):
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    match = match_candidate_to_job(db, user, job) if user else None
    return job_dict(job, match)


@router.post("/{job_id}/save", status_code=201)
def save_job(job_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    existing = db.execute(select(SavedJob).where(SavedJob.user_id == user.id, SavedJob.job_id == job_id)).scalar_one_or_none()
    if existing:
        return {"status": "already_saved", "job_id": job_id}
    db.add(SavedJob(tenant_id=user.tenant_id, user_id=user.id, job_id=job_id))
    db.commit()
    return {"status": "saved", "job_id": job_id}


@router.delete("/{job_id}/save")
def unsave_job(job_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    existing = db.execute(select(SavedJob).where(SavedJob.user_id == user.id, SavedJob.job_id == job_id)).scalar_one_or_none()
    if not existing:
        raise HTTPException(status_code=404, detail="Saved job not found")
    db.delete(existing)
    db.commit()
    return {"status": "removed", "job_id": job_id}


@router.get("/saved/list")
def saved_jobs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(SavedJob).where(SavedJob.user_id == user.id).order_by(SavedJob.created_at.desc())).scalars().all()
    items = []
    for row in rows:
        job = db.get(Job, row.job_id)
        if job:
            items.append(job_dict(job, match_candidate_to_job(db, user, job)))
    return items


@router.post("/clip", status_code=201)
def clip_job(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    url = str(payload.get("url") or "").strip()
    title = str(payload.get("title") or "").strip()
    company = str(payload.get("company") or "").strip()
    description = str(payload.get("description") or "").strip()
    if not url.startswith(("http://", "https://")) or not title or not company:
        raise HTTPException(status_code=400, detail="A valid http(s) URL, title and company are required")
    if len(description) < 20:
        raise HTTPException(status_code=400, detail="Paste at least a short job description so matching and fraud checks have evidence")
    fp = fingerprint(company, title, str(payload.get("location") or ""), description)
    existing = db.execute(select(Job).where(Job.fingerprint == fp)).scalar_one_or_none()
    if existing:
        return {"status": "duplicate", "job": job_dict(existing, match_candidate_to_job(db, user, existing)), "message": "This job already exists."}
    source = db.execute(select(JobSource).where(JobSource.key == "clipped")).scalar_one_or_none()
    if not source:
        source = JobSource(key="clipped", name="User-clipped jobs", access_tier="manual_only", status="manual_only", base_url="", search_url="", attribution="Clipped by the user from the original page")
        db.add(source)
        db.flush()
    job = Job(
        tenant_id=user.tenant_id,
        source_id=source.id,
        source_key="clipped",
        external_id=fp[:24],
        title=title[:260],
        company=company[:240],
        location=str(payload.get("location") or "Not stated")[:220],
        country=str(payload.get("country") or "")[:80],
        remote_mode=str(payload.get("remote_mode") or "onsite")[:30],
        employment_type=str(payload.get("employment_type") or "full_time")[:40],
        seniority=str(payload.get("seniority") or "mid")[:40],
        description=description[:30000],
        apply_url=url[:1000],
        source_url=url[:1000],
        fingerprint=fp,
        is_demo=False,
        required_skills=[str(s)[:80] for s in payload.get("skills", [])][:30],
        preferred_skills=[],
        submission_mode="external",
        quality_score=70,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return {"status": "created", "job": job_dict(job, match_candidate_to_job(db, user, job)), "message": "Job clipped. It is now part of your private workspace."}


@router.get("/alerts/preview")
def alert_preview(threshold: int = Query(default=65, ge=0, le=100), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    from ..models import JobMatch
    rows = db.execute(select(JobMatch).where(JobMatch.user_id == user.id, JobMatch.score >= threshold).order_by(JobMatch.score.desc()).limit(20)).scalars().all()
    return [{"job_id": row.job_id, "score": row.score, "confidence": row.confidence, "job": job_dict(db.get(Job, row.job_id)) if db.get(Job, row.job_id) else None} for row in rows]
