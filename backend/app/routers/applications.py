from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import audit, get_current_user
from ..models import (
    Application,
    ApplicationAnswer,
    ApplicationApproval,
    ApplicationEvent,
    AutoApplyRun,
    AutoApplySettings,
    Document,
    FollowUp,
    Interview,
    Job,
    JobMatch,
    Notification,
    User,
    utcnow,
)
from ..schemas import ApprovalIn, ApplicationCreate, AutoApplySettingsIn, InterviewIn, RunAutoApplyIn, StatusUpdateIn, SubmitIn
from ..services.autoapply import (
    STATES,
    TRANSITIONS,
    approve_application,
    mark_manual_submitted,
    prepare_application,
    submit_application,
    transition,
)
from ..services.matching import match_candidate_to_job
from ..services.portals import build_apply_package


router = APIRouter(prefix="/applications", tags=["applications"])


def _application_dict(db: Session, application: Application) -> dict:
    job = db.get(Job, application.job_id)
    match = db.execute(select(JobMatch).where(JobMatch.user_id == application.user_id, JobMatch.job_id == application.job_id).order_by(JobMatch.created_at.desc())).scalars().first()
    approval = db.get(ApplicationApproval, application.approval_id) if application.approval_id else None
    events = db.execute(select(ApplicationEvent).where(ApplicationEvent.application_id == application.id).order_by(ApplicationEvent.created_at.asc())).scalars().all()
    resume = db.get(Document, application.resume_document_id) if application.resume_document_id else None
    cover = db.get(Document, application.cover_letter_document_id) if application.cover_letter_document_id else None
    return {
        "id": application.id,
        "job_id": application.job_id,
        "status": application.status,
        "submission_mode": application.submission_mode,
        "source": application.source,
        "submitted_at": application.submitted_at,
        "created_at": application.created_at,
        "updated_at": application.updated_at,
        "job": {"id": job.id, "title": job.title, "company": job.company, "location": job.location, "apply_url": job.apply_url, "source_key": job.source_key, "is_demo": job.is_demo, "submission_mode": job.submission_mode} if job else None,
        "match": {"score": match.score, "confidence": match.confidence, "recommendation": match.evidence.get("fraud", {}).get("level") if match else None} if match else None,
        "approval": {"id": approval.id, "approved_at": approval.approved_at, "expires_at": approval.expires_at, "snapshot_hash": approval.snapshot_hash, "is_auto": approval.is_auto, "expired": approval.expires_at <= utcnow()} if approval else None,
        "documents": {"resume": {"id": resume.id, "version": resume.version, "status": resume.status} if resume else None, "cover_letter": {"id": cover.id, "version": cover.version, "status": cover.status} if cover else None},
        "events": [{"from": e.from_status, "to": e.to_status, "actor": e.actor, "reason": e.reason, "created_at": e.created_at} for e in events],
    }


@router.get("/state-machine")
def state_machine():
    return {"states": STATES, "transitions": {k: sorted(v) for k, v in TRANSITIONS.items()}, "rules": ["Illegal transitions are rejected", "Submission requires a valid unexpired approval snapshot", "External sources are never bot-submitted"]}


@router.post("", status_code=201)
def create_application(payload: ApplicationCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, payload.job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    try:
        application, resume, cover, extra = prepare_application(db, user, job, source="manual", answers=payload.answers)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    return {"application": _application_dict(db, application), "extra": extra, "message": "Package prepared. Review every claim and approve explicitly before submission."}


@router.get("")
def list_applications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Application).where(Application.user_id == user.id).order_by(Application.updated_at.desc())).scalars().all()
    return [_application_dict(db, a) for a in rows]


@router.get("/kanban")
def kanban(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Application).where(Application.user_id == user.id).order_by(Application.updated_at.desc())).scalars().all()
    columns = ["Discovered", "Analyzed", "Matched", "Shortlisted", "Resume Generated", "Cover Letter Generated", "Pending Approval", "Approved", "Submitted", "Interview", "Offer", "Closed"]
    board = {column: [] for column in columns}
    for app in rows:
        column = app.status if app.status in board else "Closed"
        board[column].append(_application_dict(db, app))
    return {"columns": columns, "board": board}


@router.get("/{application_id}")
def get_application(application_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    return _application_dict(db, application)


@router.get("/{application_id}/portal-package")
def portal_package(application_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Pre-filled apply package for Naukri, LinkedIn, Indeed or any external source."""
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    job = db.get(Job, application.job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if application.status in {"Rejected by User", "Withdrawn", "Closed"}:
        raise HTTPException(status_code=409, detail="This application is closed; no apply package is available")
    resume = db.get(Document, application.resume_document_id) if application.resume_document_id else None
    cover = db.get(Document, application.cover_letter_document_id) if application.cover_letter_document_id else None
    package = build_apply_package(db, user, job, resume, cover)
    package["original_url"] = package["apply_url"]
    package["application_status"] = application.status
    package["approval_required"] = application.status in {"Pending Approval", "Discovered", "Analyzed", "Matched", "Shortlisted", "Resume Generated", "Cover Letter Generated"}
    return package


@router.post("/{application_id}/approve")
def approve(application_id: str, payload: ApprovalIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    if not payload.approve:
        if application.status != "Pending Approval":
            raise HTTPException(status_code=400, detail="Only pending applications can be rejected")
        transition(db, application, "Rejected by User", "user", payload.note or "Rejected by candidate")
        db.commit()
        return {"status": "rejected", "application": _application_dict(db, application)}
    try:
        approval = approve_application(db, user, application, payload.note)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    audit(db, action="application.approve", user=user, resource_type="application", resource_id=application.id, detail={"snapshot_hash": approval.snapshot_hash, "expires_at": approval.expires_at.isoformat()})
    db.commit()
    return {"status": "approved", "approval": {"id": approval.id, "expires_at": approval.expires_at, "snapshot_hash": approval.snapshot_hash}, "application": _application_dict(db, application)}


@router.post("/{application_id}/submit")
def submit(application_id: str, payload: SubmitIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    try:
        result = submit_application(db, user, application, payload.proof_note)
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from None
    audit(db, action="application.submit", user=user, resource_type="application", resource_id=application.id, detail={"submitted": result["submitted"], "mode": result["mode"]})
    db.commit()
    return result


@router.post("/{application_id}/mark-submitted")
def mark_submitted(application_id: str, payload: SubmitIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    try:
        result = mark_manual_submitted(db, user, application, payload.proof_note)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    return result


@router.patch("/{application_id}/status")
def update_status(application_id: str, payload: StatusUpdateIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    try:
        transition(db, application, payload.status, "user", payload.reason or payload.note)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    db.commit()
    return _application_dict(db, application)


@router.post("/{application_id}/answers", status_code=201)
def add_answer(application_id: str, payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    question = str(payload.get("question") or "").strip()
    answer = str(payload.get("answer") or "")
    if not question:
        raise HTTPException(status_code=400, detail="question is required")
    sensitive = any(term in question.lower() for term in ("disability", "caste", "religion", "salary expectation", "visa", "criminal", "gender", "age", "marital"))
    row = ApplicationAnswer(application_id=application.id, question=question, answer=answer, sensitive=sensitive, confirmed=bool(payload.get("confirmed", False)))
    db.add(row)
    db.commit()
    return {"id": row.id, "sensitive": sensitive, "confirmed": row.confirmed, "note": "Sensitive questions must be answered by the candidate." if sensitive else "Answer stored."}


@router.get("/{application_id}/timeline")
def timeline(application_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    events = db.execute(select(ApplicationEvent).where(ApplicationEvent.application_id == application.id).order_by(ApplicationEvent.created_at.asc())).scalars().all()
    return [{"from": e.from_status, "to": e.to_status, "actor": e.actor, "reason": e.reason, "evidence": e.evidence, "created_at": e.created_at} for e in events]


@router.post("/{application_id}/follow-up", status_code=201)
def create_follow_up(application_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    job = db.get(Job, application.job_id)
    from datetime import timedelta
    draft = f"Dear Hiring Team,\n\nI am following up on my application for the {job.title if job else 'role'}. I remain interested and would be happy to provide any additional information.\n\nBest regards,\n{user.full_name}"
    row = FollowUp(application_id=application.id, due_at=utcnow() + timedelta(days=7), draft=draft)
    db.add(row)
    db.commit()
    return {"id": row.id, "due_at": row.due_at, "draft": row.draft, "status": row.status, "note": "Draft only; you decide whether to send."}


@router.get("/{application_id}/interviews")
def list_interviews(application_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    rows = db.execute(select(Interview).where(Interview.application_id == application_id)).scalars().all()
    return [{"id": i.id, "scheduled_at": i.scheduled_at, "mode": i.mode, "location": i.location, "notes": i.notes, "status": i.status} for i in rows]


@router.post("/{application_id}/interviews", status_code=201)
def create_interview(application_id: str, payload: InterviewIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    application = db.get(Application, application_id)
    if not application or application.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    if application.status not in {"Submitted", "Interview"}:
        raise HTTPException(status_code=400, detail="Interviews can only be scheduled after submission")
    row = Interview(application_id=application.id, scheduled_at=payload.scheduled_at, mode=payload.mode, location=payload.location, notes=payload.notes)
    db.add(row)
    if application.status == "Submitted":
        transition(db, application, "Interview", "user", "Interview scheduled")
    db.commit()
    return {"id": row.id, "scheduled_at": row.scheduled_at, "status": row.status, "note": "Calendar sync requires a connected calendar provider; the event is stored in JobPilot."}


@router.get("/auto-apply/settings")
def get_auto_settings(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    settings = db.execute(select(AutoApplySettings).where(AutoApplySettings.user_id == user.id)).scalar_one_or_none()
    if not settings:
        settings = AutoApplySettings(tenant_id=user.tenant_id, user_id=user.id)
        db.add(settings)
        db.commit()
    return {
        "mode": settings.mode,
        "enabled": settings.enabled,
        "auto_approve": settings.auto_approve,
        "min_match": settings.min_match,
        "max_per_day": settings.max_per_day,
        "max_per_week": settings.max_per_week,
        "blocked_companies": settings.blocked_companies,
        "excluded_keywords": settings.excluded_keywords,
        "dry_run": settings.dry_run,
        "require_low_fraud": settings.require_low_fraud,
        "consent_at": settings.consent_at,
        "safeguards": ["No document saves without truthfulness verification", "High fraud risk is never auto-submitted", "Approval snapshots expire", "External portals are never bot-submitted", "Pause anytime"],
    }


@router.put("/auto-apply/settings")
def update_auto_settings(payload: AutoApplySettingsIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    settings = db.execute(select(AutoApplySettings).where(AutoApplySettings.user_id == user.id)).scalar_one_or_none()
    if not settings:
        settings = AutoApplySettings(tenant_id=user.tenant_id, user_id=user.id)
        db.add(settings)
    if payload.mode == "auto" and payload.enabled and not payload.auto_approve:
        raise HTTPException(status_code=400, detail="Auto mode requires auto-approval consent. Enable auto_approve or use semi-auto mode.")
    if payload.mode == "auto" and payload.enabled and payload.auto_approve and not (payload.consent or settings.consent_at):
        raise HTTPException(status_code=400, detail="Explicit consent is required for auto-approval")
    for key, value in payload.model_dump(exclude={"consent"}).items():
        setattr(settings, key, value)
    if payload.consent and not settings.consent_at:
        settings.consent_at = utcnow()
    if not payload.enabled:
        settings.enabled = False
    audit(db, action="auto_apply.settings", user=user, resource_type="auto_apply_settings", resource_id=settings.id, detail={"mode": settings.mode, "enabled": settings.enabled, "auto_approve": settings.auto_approve, "dry_run": settings.dry_run})
    db.commit()
    return get_auto_settings(user, db)


@router.post("/auto-apply/run")
def run_auto(payload: RunAutoApplyIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    from ..services.autoapply import run_auto_apply
    try:
        result = run_auto_apply(db, user, payload.job_ids or None, payload.limit, payload.dry_run)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    audit(db, action="auto_apply.run", user=user, resource_type="auto_apply_run", resource_id=result["run_id"], detail=result["stats"])
    db.commit()
    return result


@router.get("/auto-apply/runs")
def auto_runs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(AutoApplyRun).where(AutoApplyRun.user_id == user.id).order_by(AutoApplyRun.started_at.desc())).scalars().all()
    return [{"id": r.id, "status": r.status, "stats": r.stats, "log": r.log, "started_at": r.started_at, "finished_at": r.finished_at} for r in rows]


@router.post("/auto-apply/pause")
def pause_auto(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    settings = db.execute(select(AutoApplySettings).where(AutoApplySettings.user_id == user.id)).scalar_one_or_none()
    if settings:
        settings.enabled = False
        db.commit()
    return {"enabled": False, "message": "Auto-apply paused. No queued run will submit anything."}
