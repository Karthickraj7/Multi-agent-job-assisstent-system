from __future__ import annotations

import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Job, JobMatch, LearningResource, Referral, SupportTicket, User, utcnow
from ..schemas import SupportIn
from ..services.agents import run_agent


router = APIRouter(prefix="/career", tags=["career & agents"])


def _agent_output(result: dict) -> dict:
    """Expose the agent payload directly, keeping the audit trace id."""
    output = dict(result.get("output") or {})
    output.setdefault("run_id", result.get("run_id"))
    output.setdefault("ai_note", result.get("ai_note"))
    return output


@router.get("/advice")
def advice(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _agent_output(run_agent(db, user, "career_advisor", {}))


@router.get("/skill-gap")
def skill_gap(job_id: str | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _agent_output(run_agent(db, user, "skill_gap", {"job_id": job_id} if job_id else {}))


@router.get("/learning")
def learning(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(LearningResource).where(LearningResource.active.is_(True)).order_by(LearningResource.cost_type, LearningResource.title)).scalars().all()
    return {"resources": [{"id": r.id, "title": r.title, "provider": r.provider, "url": r.url, "cost_type": r.cost_type, "duration": r.duration, "level": r.level, "skills": r.skills, "last_checked": r.last_checked.isoformat()} for r in rows], "note": "Curated catalog. Free options are flagged. No invented courses or links."}


@router.get("/alerts")
def alerts(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(JobMatch).where(JobMatch.user_id == user.id, JobMatch.score >= 65).order_by(JobMatch.score.desc()).limit(20)).scalars().all()
    items = []
    for row in rows:
        job = db.get(Job, row.job_id)
        if job:
            items.append({"job_id": job.id, "title": job.title, "company": job.company, "score": row.score, "confidence": row.confidence, "posted_at": job.posted_at, "is_demo": job.is_demo})
    return {"frequency": "daily", "threshold": 65, "items": items, "note": "Alerts are de-duplicated by job ID. Pause controls are available in auto-apply settings."}


@router.post("/email")
def email(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, payload.get("job_id", ""))
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return _agent_output(run_agent(db, user, "email_assistant", {"job_id": job.id, "kind": payload.get("kind", "follow_up")}))


@router.post("/interview/questions")
def interview_questions(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, payload.get("job_id", ""))
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return _agent_output(run_agent(db, user, "interview_prep", {"job_id": job.id}))


@router.post("/interview/evaluate")
def evaluate_answer(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    question = str(payload.get("question") or "")
    answer = str(payload.get("answer") or "")
    if len(answer.split()) < 15:
        return {"score": 30, "feedback": ["Use the STAR structure and add specific, verified detail."], "rubric": {"situation": 1, "task": 1, "action": 1, "result": 0}, "note": "Practice feedback only."}
    words = len(answer.split())
    has_numbers = any(ch.isdigit() for ch in answer)
    rubric = {"situation": 3 if "when" in answer.lower() or "at " in answer.lower() else 2, "task": 3 if "responsible" in answer.lower() or "task" in answer.lower() else 2, "action": 3 if "i " in answer.lower() else 2, "result": 3 if has_numbers else 2}
    score = int(sum(rubric.values()) / 12 * 100)
    feedback = []
    if not has_numbers:
        feedback.append("Add a verified result or metric if you have one.")
    if words > 220:
        feedback.append("Tighten the answer; aim for 90–180 words.")
    if "team" in answer.lower() and "i " not in answer.lower():
        feedback.append("Make your personal contribution explicit.")
    if not feedback:
        feedback.append("Strong STAR structure. Keep every detail traceable to your confirmed experience.")
    return {"score": score, "feedback": feedback, "rubric": rubric, "note": "Deterministic practice feedback. Not a hiring decision."}


@router.get("/referrals")
def referrals(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Referral).where(Referral.user_id == user.id)).scalars().all()
    if not rows:
        code = f"JP-{secrets.token_hex(3).upper()}"
        row = Referral(tenant_id=user.tenant_id, user_id=user.id, code=code)
        db.add(row)
        db.commit()
        rows = [row]
    return {"code": rows[0].code, "referrals": [{"code": r.code, "referred_email": r.referred_email, "status": r.status, "reward_paise": r.reward_paise, "created_at": r.created_at} for r in rows], "reward_rule": "Reward after the referred user's first paid invoice. Self-referrals are blocked.", "share_url": f"https://jobpilot.local/register?ref={rows[0].code}"}


@router.post("/offers/compare")
def compare_offers(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    offers = payload.get("offers", [])
    if not offers:
        raise HTTPException(status_code=400, detail="Provide at least one offer")
    normalized = []
    for offer in offers:
        base = int(offer.get("base", 0) or 0)
        bonus = int(offer.get("bonus", 0) or 0)
        equity = int(offer.get("equity", 0) or 0)
        normalized.append({**offer, "total_compensation": base + bonus + equity})
    best = max(normalized, key=lambda o: o["total_compensation"])
    return {"offers": normalized, "highest_total": best.get("company", ""), "talking_points": ["Compare total compensation, not base alone.", "Ask for the written breakdown of bonus and equity vesting.", "Negotiate the highest-priority term first.", "Use Salary Intelligence benchmarks as an estimate, not a demand."], "note": "Guidance only; no outcome is guaranteed."}


@router.post("/support/tickets", status_code=201)
def create_ticket(payload: SupportIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ticket = SupportTicket(tenant_id=user.tenant_id, user_id=user.id, subject=payload.subject, body=payload.body, priority=payload.priority)
    db.add(ticket)
    db.commit()
    return {"id": ticket.id, "status": ticket.status, "priority": ticket.priority, "message": "Ticket created. Support triage suggests a response; a human handles account actions."}


@router.get("/support/tickets")
def list_tickets(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(SupportTicket).where(SupportTicket.user_id == user.id).order_by(SupportTicket.created_at.desc())).scalars().all()
    return [{"id": t.id, "subject": t.subject, "status": t.status, "priority": t.priority, "response": t.response, "created_at": t.created_at} for t in rows]


@router.post("/application-answer")
def application_answer(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, payload.get("job_id", ""))
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return run_agent(db, user, "application_form_assistant", {"job_id": job.id, "question": payload.get("question", "")})
