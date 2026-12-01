from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    Application,
    ApplicationApproval,
    ApplicationEvent,
    AutoApplyRun,
    AutoApplySettings,
    Document,
    FraudAssessment,
    Job,
    JobMatch,
    Notification,
    User,
    utcnow,
)
from .documents import generate_cover_letter, generate_resume, save_document
from .intelligence import assess_fraud
from .matching import match_candidate_to_job
from .portals import build_apply_package


STATES = [
    "Discovered",
    "Analyzed",
    "Matched",
    "Shortlisted",
    "Resume Generated",
    "Cover Letter Generated",
    "Pending Approval",
    "Approved",
    "Submitted",
    "Interview",
    "Offer",
    "Accepted",
    "Declined",
    "Rejected",
    "Rejected by User",
    "Withdrawn",
    "No Response",
    "On Hold",
    "Archived",
]
# Applications only become visible to employers once the candidate has actually submitted.
# Everything before "Submitted" is candidate-private preparation.
EMPLOYER_VISIBLE_STATUSES: frozenset[str] = frozenset(
    {"Submitted", "Interview", "Offer", "Accepted", "Declined", "Rejected", "On Hold", "No Response", "Withdrawn"}
)

# Statuses where an employer still has a decision to make.
EMPLOYER_DECIDABLE_STATUSES: frozenset[str] = frozenset({"Submitted", "Interview", "On Hold"})

TRANSITIONS: dict[str, set[str]] = {
    "Discovered": {"Analyzed", "Archived"},
    "Analyzed": {"Matched", "Archived"},
    "Matched": {"Shortlisted", "Archived"},
    "Shortlisted": {"Resume Generated", "Archived"},
    "Resume Generated": {"Cover Letter Generated", "Shortlisted"},
    "Cover Letter Generated": {"Pending Approval", "Resume Generated"},
    "Pending Approval": {"Approved", "Rejected by User", "Cover Letter Generated"},
    "Approved": {"Submitted", "Pending Approval", "Withdrawn"},
    "Submitted": {"Interview", "Rejected", "Withdrawn", "No Response", "On Hold"},
    "Interview": {"Offer", "Rejected", "Withdrawn", "On Hold"},
    "Offer": {"Accepted", "Declined"},
    "Accepted": set(),
    "Declined": set(),
    "Rejected": set(),
    "Rejected by User": set(),
    "Withdrawn": set(),
    "No Response": set(),
    "On Hold": {"Interview", "Rejected", "Withdrawn"},
    "Archived": set(),
}


def transition(db: Session, application: Application, to_status: str, actor: str, reason: str = "", evidence: dict[str, Any] | None = None) -> None:
    if to_status not in TRANSITIONS.get(application.status, set()):
        raise ValueError(f"Illegal transition {application.status} → {to_status}")
    previous = application.status
    application.status = to_status
    application.updated_at = utcnow()
    db.add(ApplicationEvent(tenant_id=application.tenant_id, application_id=application.id, from_status=previous, to_status=to_status, actor=actor, reason=reason, evidence=evidence or {}))
    db.flush()


def _job_snapshot(job: Job) -> dict[str, Any]:
    return {
        "id": job.id,
        "title": job.title,
        "company": job.company,
        "location": job.location,
        "salary_min": job.salary_min,
        "salary_max": job.salary_max,
        "description_hash": hashlib.sha256((job.description or "").encode()).hexdigest(),
        "apply_url": job.apply_url,
        "source_key": job.source_key,
    }


def approval_snapshot(application: Application, resume: Document | None, cover: Document | None, answers: list[dict[str, Any]] | None = None) -> str:
    payload = {
        "application_id": application.id,
        "job_id": application.job_id,
        "resume": {"id": resume.id, "version": resume.version, "hash": hashlib.sha256(resume.content.encode()).hexdigest()} if resume else None,
        "cover_letter": {"id": cover.id, "version": cover.version, "hash": hashlib.sha256(cover.content.encode()).hexdigest()} if cover else None,
        "answers": answers or [],
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def _current_approval(db: Session, application_id: str) -> ApplicationApproval | None:
    return db.execute(
        select(ApplicationApproval)
        .where(ApplicationApproval.application_id == application_id, ApplicationApproval.revoked_at.is_(None))
        .order_by(ApplicationApproval.approved_at.desc())
    ).scalars().first()


def _is_approval_valid(approval: ApplicationApproval, application: Application, resume: Document | None, cover: Document | None, answers: list[dict[str, Any]]) -> bool:
    if approval.revoked_at is not None or approval.expires_at <= utcnow():
        return False
    return approval.snapshot_hash == approval_snapshot(application, resume, cover, answers)


def prepare_application(db: Session, user: User, job: Job, source: str = "manual", answers: list[dict[str, Any]] | None = None) -> tuple[Application, Document, Document, dict[str, Any]]:
    existing = db.execute(select(Application).where(Application.user_id == user.id, Application.job_id == job.id)).scalar_one_or_none()
    match = match_candidate_to_job(db, user, job, persist=True)
    fraud = assess_fraud(db, job)
    if existing and existing.status in {"Submitted", "Interview", "Offer", "Accepted", "Declined", "Rejected"}:
        raise ValueError("An application for this job has already been submitted or closed.")
    if not existing:
        application = Application(tenant_id=user.tenant_id, user_id=user.id, job_id=job.id, status="Discovered", submission_mode=job.submission_mode, source=source)
        db.add(application)
        db.flush()
        db.add(ApplicationEvent(tenant_id=user.tenant_id, application_id=application.id, from_status="", to_status="Discovered", actor="system", reason="Application created"))
    else:
        application = existing
    for target in ["Analyzed", "Matched", "Shortlisted"]:
        if application.status == target:
            continue
        if target in TRANSITIONS.get(application.status, set()):
            transition(db, application, target, "system", f"Automatic preparation step: {target}")
    resume_data = generate_resume(db, user, job)
    resume = save_document(db, user, job, "resume", f"Tailored resume — {job.title}", resume_data["content"], resume_data["claims"], resume_data["model"], resume_data["prompt_version"])
    if application.status == "Shortlisted":
        transition(db, application, "Resume Generated", "system", "Tailored resume generated")
    cover_data = generate_cover_letter(db, user, job)
    cover = save_document(db, user, job, "cover_letter", f"Cover letter — {job.title}", cover_data["content"], cover_data["claims"], cover_data["model"], cover_data["prompt_version"])
    if application.status == "Resume Generated":
        transition(db, application, "Cover Letter Generated", "system", "Cover letter generated")
    application.resume_document_id = resume.id
    application.cover_letter_document_id = cover.id
    if application.status == "Cover Letter Generated":
        transition(db, application, "Pending Approval", "system", "Ready for explicit approval")
    db.commit()
    return application, resume, cover, {"match": match, "fraud": fraud, "resume_ats": resume_data["ats"], "cover_sources": cover_data["sources"]}


def approve_application(db: Session, user: User, application: Application, note: str = "", is_auto: bool = False, hours: int = 72) -> ApplicationApproval:
    if application.status != "Pending Approval":
        raise ValueError("Only applications pending approval can be approved")
    resume = db.get(Document, application.resume_document_id) if application.resume_document_id else None
    cover = db.get(Document, application.cover_letter_document_id) if application.cover_letter_document_id else None
    if not resume or not cover:
        raise ValueError("Approval requires both a resume and a cover letter")
    snapshot = approval_snapshot(application, resume, cover, [])
    approval = ApplicationApproval(
        tenant_id=user.tenant_id,
        application_id=application.id,
        snapshot_hash=snapshot,
        approved_by=user.id,
        expires_at=utcnow() + timedelta(hours=hours),
        note=note,
        is_auto=is_auto,
    )
    db.add(approval)
    db.flush()
    application.approval_id = approval.id
    transition(db, application, "Approved", "auto-apply" if is_auto else "user", note or "Explicit approval recorded", {"snapshot_hash": snapshot, "expires_at": approval.expires_at.isoformat()})
    db.commit()
    return approval


def submit_application(db: Session, user: User, application: Application, proof_note: str = "") -> dict[str, Any]:
    approval = _current_approval(db, application.id)
    resume = db.get(Document, application.resume_document_id) if application.resume_document_id else None
    cover = db.get(Document, application.cover_letter_document_id) if application.cover_letter_document_id else None
    if application.status != "Approved" or not approval or not _is_approval_valid(approval, application, resume, cover, []):
        raise ValueError("Submission blocked: a valid, unexpired approval matching the current documents is required")
    job = db.get(Job, application.job_id)
    if not job:
        raise ValueError("Job not found")
    if job.submission_mode == "internal":
        transition(db, application, "Submitted", "auto-apply" if approval.is_auto else "user", proof_note or "Submitted through the JobPilot employer portal", {"integration_receipt": f"jobpilot-{application.id}", "approved_snapshot": approval.snapshot_hash})
        application.submitted_at = utcnow()
        db.add(Notification(tenant_id=user.tenant_id, user_id=user.id, type="application", title=f"Application submitted — {job.title}", body=f"Your application to {job.company} was submitted through JobPilot.", action_url="/applications"))
        db.commit()
        return {"submitted": True, "mode": "internal", "status": application.status, "receipt": f"jobpilot-{application.id}", "message": "Application submitted through the authorized JobPilot employer portal."}
    # No authorized integration exists for external sources. Never bot-submit third-party forms.
    package = build_apply_package(db, user, job, resume, cover)
    package["original_url"] = package["apply_url"]
    db.commit()
    return {
        "submitted": False,
        "mode": "manual_required",
        "status": application.status,
        "package": package,
        "message": package["message"],
    }


def mark_manual_submitted(db: Session, user: User, application: Application, proof_note: str = "") -> dict[str, Any]:
    if application.status != "Approved":
        raise ValueError("Only approved applications can be marked as submitted")
    transition(db, application, "Submitted", "user", proof_note or "Candidate confirmed manual submission", {"proof_kind": "user_confirmation", "proof_note": proof_note})
    application.submitted_at = utcnow()
    db.add(Notification(tenant_id=user.tenant_id, user_id=user.id, type="application", title="Application marked as submitted", body="You confirmed a manual submission. Follow-up reminders are scheduled.", action_url="/applications"))
    db.commit()
    return {"submitted": True, "mode": "manual_confirmation", "status": application.status}


def _already_applied(db: Session, user: User, job_id: str) -> bool:
    return bool(db.execute(select(Application).where(Application.user_id == user.id, Application.job_id == job_id)).scalar_one_or_none())


def run_auto_apply(db: Session, user: User, job_ids: list[str] | None = None, limit: int = 5, dry_run_override: bool | None = None) -> dict[str, Any]:
    settings = db.execute(select(AutoApplySettings).where(AutoApplySettings.user_id == user.id)).scalar_one_or_none()
    if not settings:
        raise ValueError("Auto-apply settings are not configured")
    if not settings.enabled or settings.mode == "manual":
        raise ValueError("Auto-apply is disabled. Enable it explicitly in settings first.")
    if settings.mode == "auto" and not settings.auto_approve:
        raise ValueError("Auto mode requires explicit auto-approval consent, or use semi-auto mode")
    if not settings.consent_at:
        raise ValueError("Auto-apply consent is required")
    dry_run = settings.dry_run if dry_run_override is None else dry_run_override
    run = AutoApplyRun(tenant_id=user.tenant_id, user_id=user.id, status="running", stats={}, log=[])
    db.add(run)
    db.flush()
    today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=7)
    today_count = db.execute(select(func.count(Application.id)).where(Application.user_id == user.id, Application.created_at >= today_start)).scalar() or 0
    week_count = db.execute(select(func.count(Application.id)).where(Application.user_id == user.id, Application.created_at >= week_start)).scalar() or 0
    remaining_day = max(0, settings.max_per_day - today_count)
    remaining_week = max(0, settings.max_per_week - week_count)
    budget = min(limit, remaining_day, remaining_week)

    query = select(Job).where(Job.status == "open")
    if job_ids:
        query = query.where(Job.id.in_(job_ids))
    jobs = db.execute(query.order_by(Job.posted_at.desc())).scalars().all()
    log: list[dict[str, Any]] = []
    prepared = submitted = skipped = 0
    for job in jobs:
        if prepared >= budget:
            break
        if _already_applied(db, user, job.id):
            skipped += 1
            log.append({"job_id": job.id, "title": job.title, "action": "skipped", "reason": "Already has an application record"})
            continue
        if any(blocked.lower() in job.company.lower() for blocked in settings.blocked_companies):
            skipped += 1
            log.append({"job_id": job.id, "title": job.title, "action": "skipped", "reason": "Blocked company"})
            continue
        if any(word.lower() in f"{job.title} {job.description}".lower() for word in settings.excluded_keywords):
            skipped += 1
            log.append({"job_id": job.id, "title": job.title, "action": "skipped", "reason": "Excluded keyword"})
            continue
        match = match_candidate_to_job(db, user, job, persist=True)
        if match["score"] < settings.min_match:
            skipped += 1
            log.append({"job_id": job.id, "title": job.title, "action": "skipped", "reason": f"Match {match['score']} below {settings.min_match}"})
            continue
        fraud = assess_fraud(db, job)
        if settings.require_low_fraud and fraud["level"] in {"High", "Elevated"}:
            skipped += 1
            log.append({"job_id": job.id, "title": job.title, "action": "skipped", "reason": f"Fraud risk {fraud['level']}"})
            continue
        if dry_run:
            prepared += 1
            log.append(
                {
                    "job_id": job.id,
                    "title": job.title,
                    "action": "dry_run",
                    "match": match["score"],
                    "fraud": fraud["level"],
                    "would_prepare": True,
                    "would_submit": settings.mode == "auto",
                }
            )
            continue
        try:
            application, resume, cover, extra = prepare_application(db, user, job, source="auto_apply")
            prepared += 1
            if settings.mode == "semi":
                log.append({"job_id": job.id, "title": job.title, "action": "pending_approval", "match": match["score"], "application_id": application.id})
                db.add(Notification(tenant_id=user.tenant_id, user_id=user.id, type="approval", title=f"Approval needed — {job.title}", body="Your auto-apply queue prepared a package and is waiting for your explicit approval.", action_url=f"/applications/{application.id}"))
                continue
            approval = approve_application(db, user, application, note="Auto-approval authorized by the candidate's explicit auto-apply consent", is_auto=True)
            result = submit_application(db, user, application, proof_note="Auto-apply run")
            if result["submitted"]:
                submitted += 1
                log.append({"job_id": job.id, "title": job.title, "action": "submitted", "match": match["score"], "application_id": application.id, "mode": result["mode"]})
            else:
                log.append({"job_id": job.id, "title": job.title, "action": "manual_required", "match": match["score"], "application_id": application.id, "mode": result["mode"], "message": result["message"]})
        except Exception as exc:
            db.rollback()
            log.append({"job_id": job.id, "title": job.title, "action": "failed", "reason": str(exc)[:240]})
    run.status = "completed"
    run.finished_at = utcnow()
    run.stats = {"prepared": prepared, "submitted": submitted, "skipped": skipped, "daily_remaining": remaining_day, "weekly_remaining": remaining_week, "dry_run": dry_run, "mode": settings.mode}
    run.log = log
    db.add(run)
    db.commit()
    return {"run_id": run.id, "status": run.status, "stats": run.stats, "log": log}
