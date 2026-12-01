from __future__ import annotations

import math
import re
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..models import Job, JobMatch, SavedJob, User, utcnow


def job_dict(job: Job, match: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "id": job.id,
        "title": job.title,
        "company": job.company,
        "company_domain": job.company_domain,
        "location": job.location,
        "country": job.country,
        "remote_mode": job.remote_mode,
        "employment_type": job.employment_type,
        "seniority": job.seniority,
        "salary_min": job.salary_min,
        "salary_max": job.salary_max,
        "currency": job.currency,
        "pay_period": job.pay_period,
        "posted_at": job.posted_at,
        "expires_at": job.expires_at,
        "apply_url": job.apply_url,
        "source_url": job.source_url,
        "source_key": job.source_key,
        "is_demo": job.is_demo,
        "status": job.status,
        "required_skills": job.required_skills,
        "preferred_skills": job.preferred_skills,
        "min_experience": job.min_experience,
        "education_level": job.education_level,
        "submission_mode": job.submission_mode,
        "description": job.description,
        "requirements": job.requirements,
        "benefits": job.benefits,
        "freshness_score": round(job.freshness_score, 3),
        "quality_score": job.quality_score,
        "match": match,
    }


def local_search(db: Session, filters: dict[str, Any], limit: int = 20, offset: int = 0, user: User | None = None) -> tuple[list[dict[str, Any]], int, dict[str, Any]]:
    query = select(Job).where(Job.status == "open")
    q = (filters.get("q") or "").strip()
    if q:
        like = f"%{q}%"
        query = query.where(or_(Job.title.ilike(like), Job.company.ilike(like), Job.description.ilike(like)))
    if filters.get("location"):
        query = query.where(Job.location.ilike(f"%{filters['location']}%"))
    if filters.get("country"):
        query = query.where(Job.country.ilike(f"%{filters['country']}%"))
    if filters.get("remote_mode"):
        query = query.where(Job.remote_mode == filters["remote_mode"])
    if filters.get("employment_type"):
        query = query.where(Job.employment_type == filters["employment_type"])
    if filters.get("seniority"):
        query = query.where(Job.seniority == filters["seniority"])
    if filters.get("company"):
        query = query.where(Job.company.ilike(f"%{filters['company']}%"))
    if filters.get("salary_min"):
        query = query.where(Job.salary_max >= int(filters["salary_min"]))
    if filters.get("posted_within_days"):
        query = query.where(Job.posted_at >= utcnow() - timedelta(days=int(filters["posted_within_days"])))
    if filters.get("sources"):
        query = query.where(Job.source_key.in_(filters["sources"]))
    jobs = db.execute(query.order_by(Job.posted_at.desc(), Job.created_at.desc())).scalars().all()
    skills = [s.lower() for s in (filters.get("skills") or []) if s]
    if skills:
        jobs = [j for j in jobs if any(any(s in req.lower() for s in skills) for req in (j.required_skills or []))]
    total = len(jobs)
    jobs = jobs[offset : offset + limit]
    items = []
    for job in jobs:
        match = None
        if user:
            from .matching import match_candidate_to_job
            match = match_candidate_to_job(db, user, job, persist=True)
        items.append(job_dict(job, match))
    facets = {}
    all_jobs = db.execute(select(Job).where(Job.status == "open")).scalars().all()
    for key, attr in (("companies", "company"), ("locations", "location"), ("work_modes", "remote_mode"), ("sources", "source_key")):
        counts: dict[str, int] = {}
        for item in all_jobs:
            value = getattr(item, attr) or "Not stated"
            counts[value] = counts.get(value, 0) + 1
        facets[key] = [{"value": k, "count": v} for k, v in sorted(counts.items(), key=lambda kv: -kv[1])[:12]]
    return items, total, facets
