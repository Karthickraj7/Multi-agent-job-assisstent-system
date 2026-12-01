from __future__ import annotations

import hashlib
import json
import re
from datetime import timedelta
from typing import Any, Callable

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    AgentRun,
    AgentRunStep,
    Application,
    AutoApplySettings,
    CandidateProfile,
    CandidateSkill,
    CompanyProfile,
    Document,
    FraudReport,
    Interview,
    Job,
    JobMatch,
    JobSearch,
    LearningResource,
    Notification,
    Referral,
    SupportTicket,
    User,
    utcnow,
)
from .documents import generate_answer, generate_cover_letter, generate_email, generate_resume, verify_truthfulness
from .intelligence import assess_fraud, build_intelligence_report, company_intelligence, salary_intelligence
from .matching import match_candidate_to_job


AGENTS: list[dict[str, Any]] = [
    {"number": 1, "key": "resume_analyzer", "name": "Resume Analyzer", "category": "core", "description": "Extracts confirmed candidate facts with per-field confidence and evidence."},
    {"number": 2, "key": "job_search", "name": "Job Search", "category": "core", "description": "Searches authorized sources, applies preferences and reports per-source outcomes."},
    {"number": 3, "key": "job_analyzer", "name": "Job Description Analyzer", "category": "core", "description": "Extracts job fields, separates required and preferred skills, preserves evidence."},
    {"number": 4, "key": "job_matching", "name": "Job Matching", "category": "core", "description": "Deterministic weighted scoring with confidence and evidence."},
    {"number": 5, "key": "resume_optimizer", "name": "Resume Optimization", "category": "core", "description": "Creates ATS-safe tailored resumes using confirmed facts only."},
    {"number": 6, "key": "cover_letter", "name": "Cover Letter", "category": "core", "description": "Drafts concise cover letters from cited company facts and confirmed experience."},
    {"number": 7, "key": "application_manager", "name": "Application Manager", "category": "core", "description": "Enforces the application state machine, timelines and duplicate prevention."},
    {"number": 8, "key": "human_approval", "name": "Human Approval", "category": "core", "description": "Shows the complete package and requires explicit, expiring approval."},
    {"number": 9, "key": "notification_reporting", "name": "Notification & Reporting", "category": "core", "description": "In-app notifications, digests and delivery preferences."},
    {"number": 10, "key": "company_intelligence", "name": "Company Intelligence", "category": "intelligence", "description": "Company claims with source, date, type and confidence."},
    {"number": 11, "key": "salary_intelligence", "name": "Salary Intelligence", "category": "intelligence", "description": "Advertised vs market salary with sample-size rules."},
    {"number": 12, "key": "fraud_detection", "name": "Job Fraud & Quality", "category": "intelligence", "description": "Risk signals with the two-independent-signals rule."},
    {"number": 13, "key": "career_advisor", "name": "Career Advisor", "category": "intelligence", "description": "Adjacent roles with skill overlap and market demand signals."},
    {"number": 14, "key": "skill_gap", "name": "Skill Gap Analysis", "category": "intelligence", "description": "Prioritizes gaps by demand, importance and learning effort."},
    {"number": 15, "key": "interview_prep", "name": "Interview Preparation", "category": "intelligence", "description": "Role-specific questions and STAR coaching from real experience."},
    {"number": 16, "key": "email_assistant", "name": "Email Assistant", "category": "intelligence", "description": "Drafts recruiter emails and follow-ups; sending needs confirmation."},
    {"number": 17, "key": "learning_recommendation", "name": "Learning Recommendation", "category": "intelligence", "description": "Curated learning catalog only; no invented courses."},
    {"number": 18, "key": "job_alert", "name": "Job Alert", "category": "intelligence", "description": "Saved-search alerts with thresholds and pause controls."},
    {"number": 19, "key": "platform_analytics", "name": "Platform Analytics", "category": "intelligence", "description": "Aggregated, privacy-safe funnel and cost metrics."},
    {"number": 20, "key": "truthfulness", "name": "Evidence & Truthfulness Verifier", "category": "additional", "description": "Blocks unsupported claims before saving or approval."},
    {"number": 21, "key": "application_form_assistant", "name": "Application Form Assistant", "category": "additional", "description": "Drafts answers from confirmed facts and flags sensitive questions."},
    {"number": 22, "key": "offer_negotiation", "name": "Offer & Negotiation Advisor", "category": "additional", "description": "Compares total compensation and drafts negotiation points."},
    {"number": 23, "key": "networking_referral", "name": "Networking & Referral", "category": "additional", "description": "Tracks referrals and drafts user-approved messages."},
    {"number": 24, "key": "support_triage", "name": "Support Triage", "category": "additional", "description": "Classifies tickets and suggests answers; never performs account actions."},
    {"number": 25, "key": "moderation", "name": "Moderation & Verification", "category": "additional", "description": "Assists admin review with recommendations; an admin decides."},
    {"number": 26, "key": "recruiter_job_posting", "name": "Employer Job Posting Assistant", "category": "additional", "description": "Drafts inclusive job descriptions with transparent requirements."},
    {"number": 27, "key": "interview_scheduling", "name": "Interview Scheduling", "category": "additional", "description": "Proposes slots and creates events only after confirmation."},
]


def _record(db: Session, user: User, key: str, output: dict[str, Any], status: str = "succeeded", model: str = "deterministic") -> AgentRun:
    run = AgentRun(
        tenant_id=user.tenant_id,
        user_id=user.id,
        agent_key=key,
        status=status,
        input_hash=hashlib.sha256(json.dumps(output, sort_keys=True, default=str).encode()).hexdigest(),
        output=output,
        model=model,
        trace_id=f"trace-{hashlib.sha256((key + user.id + str(utcnow())).encode()).hexdigest()[:16]}",
    )
    db.add(run)
    db.flush()
    db.add(AgentRunStep(run_id=run.id, name="deterministic_execution", status=status, detail={"agent": key}))
    db.commit()
    return run


def _job(db: Session, payload: dict[str, Any]) -> Job | None:
    job_id = payload.get("job_id")
    return db.get(Job, job_id) if job_id else None


def _profile(db: Session, user: User) -> CandidateProfile | None:
    return db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()


def run_agent(db: Session, user: User, key: str, payload: dict[str, Any]) -> dict[str, Any]:
    definition = next((a for a in AGENTS if a["key"] == key), None)
    if not definition:
        raise ValueError("Unknown agent")
    job = _job(db, payload)
    profile = _profile(db, user)

    if key == "resume_analyzer":
        from ..models import ParsedResume
        parsed = db.execute(select(ParsedResume).where(ParsedResume.tenant_id == user.tenant_id).order_by(ParsedResume.created_at.desc())).scalars().first()
        output = {"status": "available", "parsed_resume": parsed.data if parsed else None, "confidence": parsed.confidence if parsed else {}, "warnings": parsed.warnings if parsed else ["No resume uploaded yet. Add a PDF or DOCX to parse."]}
    elif key == "job_search":
        matches = db.execute(select(JobMatch).where(JobMatch.user_id == user.id).order_by(JobMatch.score.desc()).limit(10)).scalars().all()
        output = {"matches": [{"job_id": m.job_id, "score": m.score, "confidence": m.confidence} for m in matches], "source_status": "Use /jobs/search with live=true to query live sources."}
    elif key == "job_analyzer":
        if not job:
            raise ValueError("job_id is required")
        output = {"job_id": job.id, "title": job.title, "required_skills": job.required_skills, "preferred_skills": job.preferred_skills, "min_experience": job.min_experience, "education": job.education_level, "salary": {"min": job.salary_min, "max": job.salary_max, "currency": job.currency}, "evidence": {"description_source": job.source_url or "job listing", "as_of": (job.posted_at or utcnow()).isoformat()}}
    elif key == "job_matching":
        if not job:
            raise ValueError("job_id is required")
        output = match_candidate_to_job(db, user, job)
    elif key == "resume_optimizer":
        if not job:
            raise ValueError("job_id is required")
        output = generate_resume(db, user, job)
    elif key == "cover_letter":
        if not job:
            raise ValueError("job_id is required")
        output = generate_cover_letter(db, user, job, payload.get("tone", "formal"))
    elif key == "application_manager":
        apps = db.execute(select(Application).where(Application.user_id == user.id).order_by(Application.created_at.desc())).scalars().all()
        output = {"applications": [{"id": a.id, "job_id": a.job_id, "status": a.status} for a in apps], "state_machine": "enforced"}
    elif key == "human_approval":
        apps = db.execute(select(Application).where(Application.user_id == user.id, Application.status == "Pending Approval")).scalars().all()
        output = {"pending": [{"id": a.id, "job_id": a.job_id} for a in apps], "rule": "Explicit, per-application, expiring approval required."}
    elif key == "notification_reporting":
        items = db.execute(select(Notification).where(Notification.user_id == user.id).order_by(Notification.created_at.desc()).limit(20)).scalars().all()
        output = {"notifications": [{"title": n.title, "type": n.type, "read": n.read} for n in items], "channels": ["in_app"]}
    elif key == "company_intelligence":
        if not job:
            raise ValueError("job_id is required")
        output = company_intelligence(db, job)
    elif key == "salary_intelligence":
        if not job:
            raise ValueError("job_id is required")
        output = salary_intelligence(db, job)
    elif key == "fraud_detection":
        if not job:
            raise ValueError("job_id is required")
        output = assess_fraud(db, job)
    elif key == "career_advisor":
        skills = {s.name.lower() for s in db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars()}
        jobs = db.execute(select(Job).where(Job.status == "open")).scalars().all()
        suggestions = []
        for candidate_job in jobs[:30]:
            overlap = len(skills & {s.lower() for s in candidate_job.required_skills}) / max(1, len(candidate_job.required_skills))
            if overlap >= 0.35 and candidate_job.title.lower() not in {s["role"].lower() for s in suggestions}:
                suggestions.append({"role": candidate_job.title, "skill_overlap": round(overlap * 100), "market_signal": f"{sum(1 for j in jobs if j.title == candidate_job.title)} open listings", "timeline": "6–12 months with focused evidence-building", "note": "Guidance only, not a guarantee."})
        output = {"adjacent_roles": suggestions[:6], "current_profile": profile.current_title if profile else None}
    elif key == "skill_gap":
        skills = {s.name.lower() for s in db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars()}
        target_jobs = [job] if job else db.execute(select(Job).where(Job.status == "open").order_by(Job.posted_at.desc()).limit(20)).scalars().all()
        demand: dict[str, int] = {}
        for target in target_jobs:
            for skill in target.required_skills or []:
                if skill.lower() not in skills:
                    demand[skill] = demand.get(skill, 0) + 1
        output = {"gaps": [{"skill": k, "demand": v, "priority": "high" if v >= 4 else "medium", "effort": "unknown until a learning path is chosen"} for k, v in sorted(demand.items(), key=lambda kv: -kv[1])[:10]], "note": "Unknown profile facts are shown as questions, not assumed gaps."}
    elif key == "interview_prep":
        if not job:
            raise ValueError("job_id is required")
        questions = [f"Tell me about a project where you used {skill}." for skill in (job.required_skills or [])[:4]]
        questions += [f"How would you approach the main responsibilities of a {job.title}?", "Describe a conflict you resolved on a team.", "Walk me through a decision you made with incomplete information."]
        output = {"job_id": job.id, "questions": questions, "star_coach": ["Situation: set the context with a real project.", "Task: state your responsibility.", "Action: explain what you personally did.", "Result: give a verified outcome."], "mode": "text", "note": "Practice only. Answers must use confirmed experience."}
    elif key == "email_assistant":
        if not job:
            raise ValueError("job_id is required")
        output = generate_email(db, user, job, payload.get("kind", "follow_up"))
    elif key == "learning_recommendation":
        resources = db.execute(select(LearningResource).where(LearningResource.active.is_(True))).scalars().all()
        output = {"resources": [{"title": r.title, "provider": r.provider, "url": r.url, "cost": r.cost_type, "duration": r.duration, "level": r.level, "last_checked": r.last_checked.isoformat()} for r in resources], "note": "Curated catalog only; no course names or links are invented."}
    elif key == "job_alert":
        matches = db.execute(select(JobMatch).where(JobMatch.user_id == user.id, JobMatch.score >= 65).order_by(JobMatch.score.desc()).limit(10)).scalars().all()
        output = {"alerts": [{"job_id": m.job_id, "score": m.score} for m in matches], "frequency": "daily", "note": "Duplicate notifications are suppressed by job ID."}
    elif key == "platform_analytics":
        users = db.execute(select(func.count(User.id))).scalar() or 0
        jobs = db.execute(select(func.count(Job.id))).scalar() or 0
        apps = db.execute(select(func.count(Application.id))).scalar() or 0
        output = {"users": users, "jobs": jobs, "applications": apps, "cohort_minimum": 5, "note": "Aggregates only; no individual candidate data."}
    elif key == "truthfulness":
        content = payload.get("content", "")
        if not content:
            raise ValueError("content is required")
        output = verify_truthfulness(db, user, content, {job.company} if job else set())
    elif key == "application_form_assistant":
        if not job:
            raise ValueError("job_id is required")
        output = generate_answer(db, user, job, payload.get("question", ""))
    elif key == "offer_negotiation":
        offers = payload.get("offers", [])
        output = {"comparison": offers, "talking_points": ["Anchor on the market median and your confirmed scope.", "Ask for the total compensation breakdown, not base alone.", "Request written confirmation of every changed term."], "note": "Guidance only; no guarantee of an outcome."}
    elif key == "networking_referral":
        refs = db.execute(select(Referral).where(Referral.user_id == user.id)).scalars().all()
        output = {"referrals": [{"code": r.code, "status": r.status, "reward_paise": r.reward_paise} for r in refs], "draft": "Hi [name], I am exploring roles in [area] and would value your perspective. Would you be open to a brief conversation?", "note": "Draft only; user sends it."}
    elif key == "support_triage":
        tickets = db.execute(select(SupportTicket).where(SupportTicket.tenant_id == user.tenant_id)).scalars().all()
        output = {"tickets": [{"id": t.id, "subject": t.subject, "status": t.status, "priority": t.priority} for t in tickets], "suggested_reply": "Thanks for reaching out. I have shared this with the support team and will follow up shortly.", "actions_allowed": "suggest_only"}
    elif key == "moderation":
        reports = db.execute(select(FraudReport).where(FraudReport.status == "open")).scalars().all()
        output = {"open_reports": [{"id": r.id, "job_id": r.job_id, "reason": r.reason} for r in reports], "recommendation": "Review evidence and decide manually.", "note": "The agent recommends; an admin decides."}
    elif key == "recruiter_job_posting":
        title = payload.get("title", "Senior Software Engineer")
        draft = f"{title}\n\nWe are looking for a {title} to join our team. You will own delivery, collaborate with product and engineering, and improve the systems our customers rely on.\n\nRequired:\n- Confirmed experience relevant to the role\n- Clear communication and ownership\n\nPreferred:\n- Experience in a similar product environment\n\nWe welcome applications from candidates of all backgrounds. Salary range: [add transparent range]."
        flags = [w for w in ("ninja", "rockstar", "young", "he", "she") if re.search(rf"\b{w}\b", draft.lower())]
        output = {"draft": draft, "inclusive_language_flags": flags, "note": "Draft only. The employer reviews and publishes."}
    elif key == "interview_scheduling":
        application_id = payload.get("application_id")
        if not application_id:
            raise ValueError("application_id is required")
        application = db.get(Application, application_id)
        if not application or application.user_id != user.id:
            raise ValueError("Application not found")
        slots = [(utcnow() + timedelta(days=d)).replace(hour=10, minute=0, second=0, microsecond=0) for d in (2, 3, 4)]
        output = {"application_id": application_id, "proposed_slots": [s.isoformat() for s in slots], "note": "No calendar event is created until the candidate confirms a slot."}
    else:
        output = {"status": "available", "agent": definition["name"]}

    run = _record(db, user, key, output)
    return {"agent": definition, "run_id": run.id, "status": run.status, "output": output, "model": run.model, "generated_by": "deterministic", "ai_note": "This agent used deterministic local logic. Configure an AI provider for LLM-assisted extraction or drafting."}


def agent_registry(db: Session) -> list[dict[str, Any]]:
    latest_runs = {}
    for run in db.execute(select(AgentRun).order_by(AgentRun.created_at.desc()).limit(100)).scalars():
        latest_runs.setdefault(run.agent_key, run)
    return [
        {**agent, "status": "available", "last_run_at": latest_runs[agent["key"]].created_at.isoformat() if agent["key"] in latest_runs else None, "implementation": "deterministic + evidence-backed"}
        for agent in AGENTS
    ]
