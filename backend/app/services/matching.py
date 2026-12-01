from __future__ import annotations

import hashlib
import json
import math
import re
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    CandidateEducation,
    CandidateExperience,
    CandidateProfile,
    CandidateSkill,
    FraudAssessment,
    Job,
    JobMatch,
    User,
    utcnow,
)


WEIGHTS = {
    "mandatory_skills": 0.30,
    "technical_skills": 0.20,
    "experience": 0.15,
    "responsibilities": 0.10,
    "education": 0.05,
    "preferred_skills": 0.05,
    "location_work_mode": 0.05,
    "salary": 0.05,
    "career_level": 0.05,
}

SYNONYMS = {
    "js": "javascript",
    "ts": "typescript",
    "postgres": "postgresql",
    "k8s": "kubernetes",
    "ml": "machine learning",
    "ai": "machine learning",
    "llms": "llm",
    "rest": "rest apis",
    "api": "rest apis",
    "node": "node.js",
    "reactjs": "react",
    "fast api": "fastapi",
    "powerbi": "power bi",
}

LEVELS = {"": 0, "none": 0, "high school": 1, "diploma": 2, "bachelor's": 3, "bachelor": 3, "b.tech": 3, "master's": 4, "master": 4, "mba": 4, "phd": 5}
SENIORITY_YEARS = {"entry": 0, "junior": 1, "mid": 3, "senior": 5, "lead": 8, "principal": 10, "executive": 12}


def normalize_skill(value: str) -> str:
    raw = re.sub(r"\s+", " ", (value or "").strip().lower())
    raw = raw.replace("c++", "cpp").replace("c#", "csharp")
    return SYNONYMS.get(raw, raw)


def _token_set(text: str) -> set[str]:
    stop = {"the", "and", "for", "with", "you", "our", "are", "will", "that", "this", "from", "have", "your", "who", "job", "role", "work", "team", "years", "experience", "strong", "using"}
    return {t for t in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(t) > 2 and t not in stop}


def _recency_factor(last_used_year: int | None) -> float:
    if not last_used_year:
        return 0.78
    age = max(0, datetime.utcnow().year - last_used_year)
    return max(0.55, 1.0 - age * 0.08)


def _skill_credit(skill: CandidateSkill) -> float:
    proficiency = 0.55 + (max(1, min(5, skill.proficiency)) - 1) * 0.1125
    return round(min(1.0, proficiency * _recency_factor(skill.last_used_year)), 3)


def _skill_map(skills: list[CandidateSkill]) -> dict[str, CandidateSkill]:
    return {normalize_skill(s.normalized or s.name): s for s in skills}


def _score_skills(required: list[str], skills: dict[str, CandidateSkill], confirmed: bool) -> tuple[float | None, list[dict[str, Any]]]:
    if not required:
        return None, []
    details = []
    total = 0.0
    for name in required:
        norm = normalize_skill(name)
        skill = skills.get(norm)
        if skill:
            credit = _skill_credit(skill)
            total += credit
            details.append({"skill": name, "status": "confirmed" if credit >= 0.7 else "partial", "credit": credit, "evidence": skill.evidence or f"Profile skill: {skill.name}"})
        else:
            details.append({"skill": name, "status": "unknown" if not confirmed else "missing", "credit": 0, "evidence": "Not found in the confirmed profile"})
    return round(total / len(required) * 100, 1), details


def _experience_score(candidate_years: float, required_years: float) -> float:
    if required_years <= 0:
        return 100.0
    if candidate_years <= 0:
        return 0.0
    ratio = candidate_years / required_years
    if ratio >= 1:
        return 100.0
    if ratio >= 0.8:
        return 85.0
    if ratio >= 0.6:
        return 65.0
    if ratio >= 0.4:
        return 45.0
    return max(0.0, round(ratio * 100, 1))


def _responsibility_score(job: Job, experiences: list[CandidateExperience]) -> float | None:
    if not job.requirements and not job.description:
        return None
    job_tokens = _token_set(" ".join(job.requirements) or job.description)
    if not job_tokens:
        return None
    candidate_text = " ".join(f"{e.title} {e.description} {' '.join(e.skills)}" for e in experiences)
    candidate_tokens = _token_set(candidate_text)
    if not candidate_tokens:
        return 0.0
    overlap = len(job_tokens & candidate_tokens) / max(1, len(job_tokens))
    return round(min(100.0, overlap * 155), 1)


def _education_score(candidate_level: str, required_level: str) -> float | None:
    if not required_level:
        return None
    have = LEVELS.get((candidate_level or "").lower(), 0)
    need = LEVELS.get((required_level or "").lower(), 0)
    if need == 0:
        return None
    if have >= need:
        return 100.0
    return max(0.0, round((have / need) * 100, 1))


def _location_score(profile: CandidateProfile, job: Job) -> float | None:
    if not job.location and not job.remote_mode:
        return None
    if job.remote_mode in (profile.work_modes or []):
        return 100.0
    if job.remote_mode == "remote":
        return 95.0
    loc = (job.location or "").lower()
    preferred = [p.lower() for p in (profile.preferred_locations or [])]
    if not loc:
        return None
    if any(p and (p in loc or loc in p) for p in preferred):
        return 100.0
    if (profile.location or "").lower() and (profile.location.lower().split(",")[0] in loc):
        return 95.0
    return 45.0


def _salary_score(profile: CandidateProfile, job: Job) -> float | None:
    if not job.salary_min and not job.salary_max:
        return None
    if not profile.desired_salary_min and not profile.desired_salary_max:
        return None
    desired_min = profile.desired_salary_min or 0
    desired_max = profile.desired_salary_max or desired_min or 1
    job_min = job.salary_min or job.salary_max or 0
    job_max = job.salary_max or job.salary_min or 0
    if not job_min:
        return None
    if job_max >= desired_min and job_min <= desired_max:
        return 100.0
    if job_max < desired_min:
        return max(0.0, round((job_max / desired_min) * 100, 1))
    return 100.0


def _career_level_score(profile: CandidateProfile, job: Job) -> float | None:
    if not job.seniority:
        return None
    expected = SENIORITY_YEARS.get(job.seniority.lower(), 3)
    years = profile.years_experience or 0
    gap = years - expected
    if gap >= 0:
        return 100.0 if gap <= 8 else 90.0
    return max(0.0, round(100 + gap * 18, 1))


def _recommendation(score: float, confidence: float, hard_filters: list[dict[str, Any]], fraud_level: str) -> str:
    if fraud_level == "High":
        return "Needs Review"
    if score >= 80 and confidence >= 70 and not hard_filters and fraud_level in {"Low", "Elevated", "Insufficient data"}:
        return "Strongly Recommended"
    if score >= 65 and not hard_filters and fraud_level != "High":
        return "Recommended"
    if score >= 50:
        return "Needs Review"
    return "Not Recommended"


def _hard_filters(profile: CandidateProfile, job: Job) -> list[dict[str, Any]]:
    filters: list[dict[str, Any]] = []
    desc = (job.description or "").lower()
    if ("must be authorized" in desc or "work authorization required" in desc) and profile.country.lower() not in (job.country or "").lower() and job.country:
        filters.append({"code": "work_authorization", "label": f"Work authorization for {job.country} must be confirmed", "severity": "blocking"})
    if job.remote_mode == "onsite" and profile.work_modes and "onsite" not in profile.work_modes:
        filters.append({"code": "onsite_preference", "label": "This is an onsite role and your preferences list remote/hybrid only", "severity": "warning"})
    if "certification required" in desc and "certified" not in desc:
        filters.append({"code": "mandatory_certification", "label": "A mandatory certification is mentioned; confirm you hold it", "severity": "blocking"})
    return filters


def match_candidate_to_job(db: Session, user: User, job: Job, persist: bool = True) -> dict[str, Any]:
    profile = db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()
    if not profile:
        profile = CandidateProfile(tenant_id=user.tenant_id, user_id=user.id)
    skills = db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars().all()
    experiences = db.execute(select(CandidateExperience).where(CandidateExperience.user_id == user.id)).scalars().all()
    educations = db.execute(select(CandidateEducation).where(CandidateEducation.user_id == user.id)).scalars().all()
    confirmed = bool(profile.confirmed_at) or bool(skills)
    skill_map = _skill_map(skills)

    mandatory, mandatory_evidence = _score_skills(job.required_skills or [], skill_map, confirmed)
    preferred, preferred_evidence = _score_skills(job.preferred_skills or [], skill_map, confirmed)
    technical_values = [d["credit"] * 100 for d in mandatory_evidence if d["status"] in {"confirmed", "partial"}]
    technical = round(sum(technical_values) / len(technical_values), 1) if technical_values else None
    experience = _experience_score(profile.years_experience or 0, job.min_experience or 0) if job.min_experience else None
    responsibilities = _responsibility_score(job, experiences)
    education = _education_score(profile.education_level or (educations[0].degree if educations else ""), job.education_level)
    location = _location_score(profile, job)
    salary = _salary_score(profile, job)
    career = _career_level_score(profile, job)
    hard_filters = _hard_filters(profile, job)

    category_scores = {
        "mandatory_skills": mandatory,
        "technical_skills": technical,
        "experience": experience,
        "responsibilities": responsibilities,
        "education": education,
        "preferred_skills": preferred,
        "location_work_mode": location,
        "salary": salary,
        "career_level": career,
    }
    known = {k: v for k, v in category_scores.items() if v is not None}
    known_weight = sum(WEIGHTS[k] for k in known)
    score = round(sum(WEIGHTS[k] * v for k, v in known.items()) / known_weight, 1) if known_weight else 0.0
    confidence = round(known_weight * 100, 1)

    fraud = db.execute(select(FraudAssessment).where(FraudAssessment.job_id == job.id).order_by(FraudAssessment.created_at.desc())).scalar_one_or_none()
    fraud_level = fraud.level if fraud else "Insufficient data"
    recommendation = _recommendation(score, confidence, hard_filters, fraud_level)

    evidence = {
        "mandatory_skills": mandatory_evidence,
        "preferred_skills": preferred_evidence,
        "experience": {"candidate_years": profile.years_experience, "required_years": job.min_experience, "evidence": "Confirmed profile" if profile.confirmed_at else "Profile not yet confirmed"},
        "education": {"candidate": profile.education_level, "required": job.education_level},
        "salary": {"candidate_range": [profile.desired_salary_min, profile.desired_salary_max], "job_range": [job.salary_min, job.salary_max], "currency": job.currency},
        "location": {"candidate": profile.location, "job": job.location, "remote_mode": job.remote_mode},
        "fraud": {"level": fraud_level, "assessment_id": fraud.id if fraud else None},
        "unknown_categories": [k for k, v in category_scores.items() if v is None],
        "notes": "Scores are deterministic. Missing job data lowers confidence, not the match score.",
    }
    payload = {"user": user.id, "job": job.id, "score": score, "confidence": confidence, "categories": category_scores}
    input_hash = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()

    if persist:
        existing = db.execute(select(JobMatch).where(JobMatch.user_id == user.id, JobMatch.job_id == job.id, JobMatch.scoring_version == "1.0.0")).scalar_one_or_none()
        if not existing:
            existing = JobMatch(tenant_id=user.tenant_id, user_id=user.id, job_id=job.id)
            db.add(existing)
        existing.score = score
        existing.confidence = confidence
        existing.category_scores = category_scores
        existing.hard_filters = hard_filters
        existing.evidence = evidence
        existing.weights_snapshot = WEIGHTS
        existing.input_hash = input_hash
        db.commit()

    return {
        "job_id": job.id,
        "score": score,
        "confidence": confidence,
        "category_scores": category_scores,
        "hard_filters": hard_filters,
        "evidence": evidence,
        "recommendation": recommendation,
        "scoring_version": "1.0.0",
        "weights_snapshot": WEIGHTS,
        "input_hash": input_hash,
    }


def rescore_all(db: Session, user: User, jobs: list[Job]) -> list[dict[str, Any]]:
    return [match_candidate_to_job(db, user, job, persist=True) for job in jobs]
