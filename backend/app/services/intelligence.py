from __future__ import annotations

import re
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    CandidateProfile,
    CompanyProfile,
    FraudAssessment,
    IntelligenceReport,
    Job,
    JobMatch,
    SalaryBenchmark,
    User,
    utcnow,
)
from .matching import match_candidate_to_job, normalize_skill


FREE_EMAIL_DOMAINS = {"gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "protonmail.com", "rediffmail.com"}
FEE_WORDS = ("registration fee", "pay a fee", "refundable fee", "processing fee", "training fee", "security deposit")
MESSAGING_WORDS = ("whatsapp only", "contact on whatsapp", "telegram only", "message us on telegram")
BANK_WORDS = ("bank account", "aadhaar copy", "pan card copy", "send id proof", "bank details")


def _claim(text: str, source: str, kind: str, confidence: float, retrieved: datetime | None = None) -> dict[str, Any]:
    return {"text": text, "source": source, "type": kind, "confidence": confidence, "retrieved_at": (retrieved or utcnow()).isoformat()}


def assess_fraud(db: Session, job: Job, persist: bool = True) -> dict[str, Any]:
    text = f"{job.description} {job.title} {job.contact_email}".lower()
    signals: list[dict[str, Any]] = []
    if not job.company_domain:
        signals.append({"code": "missing_company_domain", "label": "No verifiable company domain in the listing", "weight": 18, "group": "identity", "evidence": "Listing metadata did not include a company website."})
    if any(f"@{d}" in text for d in FREE_EMAIL_DOMAINS) or (job.contact_email and job.contact_email.split("@")[-1] in FREE_EMAIL_DOMAINS):
        signals.append({"code": "free_email", "label": "Employer contact uses a free email provider", "weight": 15, "group": "identity", "evidence": "Free email address found in listing or contact field."})
    if any(w in text for w in FEE_WORDS):
        signals.append({"code": "fee_requested", "label": "A fee or deposit is requested", "weight": 30, "group": "money", "evidence": "Fee-related wording found in the description."})
    if any(w in text for w in MESSAGING_WORDS):
        signals.append({"code": "messaging_only", "label": "Contact is limited to a messaging app", "weight": 14, "group": "process", "evidence": "Messaging-app-only contact wording found."})
    if any(w in text for w in BANK_WORDS):
        signals.append({"code": "early_sensitive_data", "label": "Bank or identity documents requested early", "weight": 28, "group": "sensitive_data", "evidence": "Early bank/ID request wording found."})
    benchmark = db.execute(select(SalaryBenchmark).where(func.lower(SalaryBenchmark.role) == job.title.lower())).scalars().first()
    if benchmark and job.salary_max and benchmark.p75 and job.salary_max > benchmark.p75 * 1.8:
        signals.append({"code": "above_market_pay", "label": "Advertised pay is far above the market benchmark", "weight": 12, "group": "salary", "evidence": f"Advertised max {job.salary_max:,} vs benchmark p75 {benchmark.p75:,}."})
    if "no experience needed" in text and (job.salary_min or 0) > 800000:
        signals.append({"code": "experience_pay_mismatch", "label": "High pay paired with no-experience requirement", "weight": 10, "group": "salary", "evidence": "No-experience wording combined with a high advertised salary."})
    score = min(100, sum(s["weight"] for s in signals))
    groups = {s["group"] for s in signals}
    if len(signals) >= 2 and len(groups) >= 2 and score >= 40:
        level = "High"
    elif signals:
        level = "Elevated"
    elif job.company_domain:
        level = "Low"
    else:
        level = "Insufficient data"
    checklist = [
        "Open the employer's official website and confirm the role is listed there.",
        "Verify the recruiter's email domain matches the company domain.",
        "Never pay a registration, training or equipment fee.",
        "Do not share bank details, Aadhaar, PAN or ID documents before a signed offer.",
        "Search the exact job title and company for duplicate or reposted listings.",
    ]
    result = {
        "level": level,
        "score": score,
        "signals": signals,
        "checklist": checklist,
        "wording": "Risk indicators found. This is not a determination that the listing is a scam; verify independently before applying." if signals else "No risk indicators were found in the available listing data. This is not a guarantee.",
    }
    if persist:
        existing = db.execute(select(FraudAssessment).where(FraudAssessment.job_id == job.id)).scalar_one_or_none()
        if not existing:
            existing = FraudAssessment(tenant_id=job.tenant_id, job_id=job.id)
            db.add(existing)
        existing.level = level
        existing.score = score
        existing.signals = signals
        existing.checklist = checklist
        existing.wording = result["wording"]
        db.commit()
    return result


def salary_intelligence(db: Session, job: Job) -> dict[str, Any]:
    benchmark = db.execute(
        select(SalaryBenchmark).where(func.lower(SalaryBenchmark.role) == job.title.lower()).order_by(SalaryBenchmark.as_of.desc())
    ).scalars().first()
    advertised = None
    if job.salary_min or job.salary_max:
        advertised = {"min": job.salary_min, "max": job.salary_max, "currency": job.currency or "INR", "period": job.pay_period}
    if not benchmark:
        return {
            "advertised": advertised,
            "market": None,
            "status": "insufficient_data",
            "message": "Fewer than 5 market observations are available for this role and location. No market estimate is shown.",
            "sources": [],
            "as_of": utcnow().isoformat(),
        }
    if benchmark.sample_size < 5:
        return {
            "advertised": advertised,
            "market": None,
            "status": "insufficient_data",
            "message": f"Only {benchmark.sample_size} observations are available; the minimum sample size is 5.",
            "sources": [{"source": benchmark.source, "as_of": benchmark.as_of.isoformat()}],
            "as_of": benchmark.as_of.isoformat(),
        }
    gap = None
    if advertised and benchmark.median:
        midpoint = ((advertised["min"] or 0) + (advertised["max"] or advertised["min"] or 0)) / 2
        gap = round((midpoint - benchmark.median) / benchmark.median * 100, 1)
    return {
        "advertised": advertised,
        "market": {"p25": benchmark.p25, "median": benchmark.median, "p75": benchmark.p75, "currency": benchmark.currency, "sample_size": benchmark.sample_size},
        "gap_percent": gap,
        "gap_label": "AI estimate based on the advertised midpoint versus the seeded market benchmark" if gap is not None else "Advertised salary not stated",
        "status": "available",
        "sources": [{"source": benchmark.source, "as_of": benchmark.as_of.isoformat(), "confidence": 0.72}],
        "as_of": benchmark.as_of.isoformat(),
    }


def company_intelligence(db: Session, job: Job) -> dict[str, Any]:
    profile = db.execute(select(CompanyProfile).where(func.lower(CompanyProfile.name) == job.company.lower())).scalars().first()
    if not profile:
        profile = CompanyProfile(
            name=job.company,
            domain=job.company_domain,
            description="No verified company profile is stored yet. The job listing is the only available source.",
            claims=[_claim(f"The listing identifies the employer as {job.company}.", job.source_url or "Job listing", "fact", 0.7)],
            confidence=0.35,
        )
    claims = profile.claims or []
    return {
        "name": profile.name,
        "domain": profile.domain,
        "industry": profile.industry or "Not stated",
        "size": profile.size or "Not stated",
        "headquarters": profile.headquarters or "Not stated",
        "description": profile.description,
        "website": profile.website,
        "founded": profile.founded,
        "claims": claims,
        "verified_claims": [c for c in claims if c.get("type") == "fact"],
        "opinions": [c for c in claims if c.get("type") in {"opinion", "estimate"}],
        "confidence": profile.confidence,
        "as_of": profile.as_of.isoformat(),
        "review_note": "Employee-review summaries show sample size and recency; individual employees are never profiled.",
    }


def build_intelligence_report(db: Session, user: User, job: Job, depth: str = "deep") -> IntelligenceReport:
    match = match_candidate_to_job(db, user, job)
    fraud = assess_fraud(db, job)
    company = company_intelligence(db, job)
    salary = salary_intelligence(db, job)
    profile = db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()
    work_modes = ", ".join(profile.work_modes or []) if profile else "not stated"
    preferred_locations = ", ".join(profile.preferred_locations or []) if profile else "not stated"
    now = utcnow()
    age_days = max(0, (now - job.posted_at).days) if job.posted_at else None
    freshness = round(max(0.0, min(1.0, pow(2.718281828, -(age_days or 0) / 21))), 3)
    job.freshness_score = freshness
    mandatory = match["evidence"]["mandatory_skills"]
    preferred = match["evidence"]["preferred_skills"]
    gaps = [item["skill"] for item in mandatory + preferred if item["status"] in {"missing", "unknown"}]
    category = match["category_scores"]
    difficulty = max(0, min(100, round((job.min_experience or 0) * 7 + len(gaps) * 4 + (10 if job.seniority in {"lead", "principal"} else 0))))
    sections = [
        {"key": "job_overview", "title": "Job overview", "summary": f"{job.title} at {job.company} · {job.location or 'Location not stated'} · {job.remote_mode}.", "sources": [{"source": job.source_url or "Job listing", "as_of": now.isoformat()}], "confidence": 0.9},
        {"key": "company_overview", "title": "Company overview", "summary": company["description"], "sources": [{"source": c.get("source"), "as_of": c.get("retrieved_at")} for c in company["claims"]], "confidence": company["confidence"]},
        {"key": "resume_compatibility", "title": "Resume compatibility", "summary": f"{match['score']}% match with {match['confidence']}% confidence. {match['recommendation']}.", "sources": [{"source": "Deterministic matching v1.0.0", "as_of": now.isoformat()}], "confidence": match["confidence"] / 100},
        {"key": "mandatory_skills", "title": "Mandatory skills", "summary": f"{sum(1 for s in mandatory if s['status'] == 'confirmed')} of {len(mandatory)} mandatory skills confirmed." if mandatory else "The listing does not clearly separate mandatory skills.", "items": mandatory, "sources": [{"source": "Job listing + confirmed profile", "as_of": now.isoformat()}], "confidence": 0.88 if mandatory else 0.4},
        {"key": "optional_skills", "title": "Optional skills", "summary": f"{sum(1 for s in preferred if s['status'] == 'confirmed')} of {len(preferred)} preferred skills confirmed." if preferred else "No preferred skills were stated.", "items": preferred, "sources": [{"source": "Job listing + confirmed profile", "as_of": now.isoformat()}], "confidence": 0.8 if preferred else 0.4},
        {"key": "experience", "title": "Experience comparison", "summary": f"You have {match['evidence']['experience']['candidate_years']} years; the role asks for {job.min_experience or 0}+ years.", "sources": [{"source": "Confirmed profile", "as_of": now.isoformat()}], "confidence": 0.9},
        {"key": "education", "title": "Education comparison", "summary": f"Your level: {match['evidence']['education']['candidate'] or 'not stated'}. Role: {job.education_level or 'not stated'}.", "sources": [{"source": "Confirmed profile", "as_of": now.isoformat()}], "confidence": 0.75 if job.education_level else 0.4},
        {"key": "salary", "title": "Salary analysis", "summary": salary.get("message") or f"Advertised {salary['advertised']['currency']} {salary['advertised']['min']:,}–{salary['advertised']['max']:,}; market median {salary['market']['currency']} {salary['market']['median']:,}.", "data": salary, "sources": salary["sources"], "confidence": 0.72 if salary["status"] == "available" else 0.3},
        {"key": "location", "title": "Location analysis", "summary": f"Role location: {job.location or 'not stated'}; work mode: {job.remote_mode}. Your location: {match['evidence']['location'].get('candidate') or 'not stated'}; preferred locations: {preferred_locations}.", "sources": [{"source": "Job listing + profile", "as_of": now.isoformat()}], "confidence": 0.85},
        {"key": "work_mode", "title": "Work mode analysis", "summary": f"{job.remote_mode.title()} role. Your work-mode preferences: {work_modes}.", "sources": [{"source": "Job listing", "as_of": now.isoformat()}], "confidence": 0.8},
        {"key": "reputation", "title": "Company reputation", "summary": f"Stored confidence in the company profile is {int(company['confidence'] * 100)}%. Claims are separated into verified facts and opinions.", "sources": [{"source": c.get("source"), "as_of": c.get("retrieved_at")} for c in company["claims"]], "confidence": company["confidence"]},
        {"key": "reviews", "title": "Employee review summary", "summary": "Review summaries require a stated sample size and recency. No individual employees are profiled.", "sources": [{"source": "Review aggregation policy", "as_of": now.isoformat()}], "confidence": 0.5},
        {"key": "career_growth", "title": "Career growth", "summary": f"Seniority: {job.seniority}. Adjacent growth paths include senior platform, staff engineering and engineering management. Guidance only, not a guarantee.", "sources": [{"source": "Career advisory rules", "as_of": now.isoformat()}], "confidence": 0.6},
        {"key": "skill_gap", "title": "Skill gap analysis", "summary": ("Gaps to address: " + ", ".join(gaps)) if gaps else "No mandatory or preferred skill gaps were detected.", "items": gaps, "sources": [{"source": "Confirmed profile + job listing", "as_of": now.isoformat()}], "confidence": 0.82},
        {"key": "freshness", "title": "Job freshness", "summary": f"Posted {age_days if age_days is not None else 'unknown'} day(s) ago; freshness score {freshness}. Re-verify before applying.", "sources": [{"source": job.source_url or "Job listing", "as_of": now.isoformat()}], "confidence": 0.78 if age_days is not None else 0.3},
        {"key": "duplicate", "title": "Duplicate status", "summary": "This job has a canonical fingerprint. Duplicate detection merges matching company, title, location and description hashes.", "sources": [{"source": "Dedupe fingerprint", "as_of": now.isoformat()}], "confidence": 0.7},
        {"key": "fraud", "title": "Fraud and quality warnings", "summary": fraud["wording"], "data": fraud, "sources": [{"source": "Fraud signal rules v1.0.0", "as_of": now.isoformat()}], "confidence": 0.75 if fraud["signals"] else 0.55},
        {"key": "difficulty", "title": "Application difficulty", "summary": f"Estimated difficulty {difficulty}/100 from seniority, experience stretch and requirement gaps. This is an estimate, not a prediction.", "sources": [{"source": "Difficulty heuristic v1.0.0", "as_of": now.isoformat()}], "confidence": 0.55},
        {"key": "resume_improvements", "title": "Recommended resume improvements", "summary": ("Add evidence for: " + ", ".join(gaps[:5])) if gaps else "Tailor the summary and project ordering to this role; all facts must remain traceable to your confirmed profile.", "sources": [{"source": "Matching evidence", "as_of": now.isoformat()}], "confidence": 0.7},
        {"key": "recommendation", "title": "Final recommendation", "summary": f"{match['recommendation']} · {match['score']}% match · {match['confidence']}% confidence. Fraud risk: {fraud['level']}.", "sources": [{"source": "Recommendation thresholds v1.0.0", "as_of": now.isoformat()}], "confidence": match["confidence"] / 100},
    ]
    what_would_change = []
    if gaps:
        what_would_change.append(f"Adding confirmed evidence for {gaps[0]} would improve the mandatory-skills component.")
    if category.get("experience") is not None and category["experience"] < 100:
        what_would_change.append("Roles with a lower experience requirement would score higher on experience compatibility.")
    if fraud["level"] in {"Elevated", "High"}:
        what_would_change.append("A verified employer domain and official application channel would reduce the risk indicators.")
    data = {
        "job_id": job.id,
        "depth": depth,
        "match": match,
        "company": company,
        "salary": salary,
        "fraud": fraud,
        "sections": sections if depth == "deep" else sections[:3] + [sections[16], sections[19]],
        "what_would_change": what_would_change,
        "as_of": now.isoformat(),
        "is_demo": job.is_demo,
        "thresholds": {"strongly_recommended": {"match": 80, "confidence": 70, "fraud": "Low"}, "high_fraud_cap": "Needs Review"},
    }
    report = IntelligenceReport(
        tenant_id=user.tenant_id,
        user_id=user.id,
        job_id=job.id,
        depth=depth,
        data=data,
        match_score=match["score"],
        confidence=match["confidence"],
        recommendation=match["recommendation"],
        expires_at=now + timedelta(days=7),
    )
    db.add(report)
    db.commit()
    return report
