from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    CandidateEducation,
    CandidateExperience,
    CandidateProfile,
    CandidateSkill,
    CompanyProfile,
    Document,
    DocumentClaim,
    Job,
    User,
    utcnow,
)
from .matching import normalize_skill
from .resume_parser import SKILL_TAXONOMY


def _profile_bundle(db: Session, user: User) -> dict[str, Any]:
    profile = db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()
    skills = db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars().all()
    experiences = db.execute(select(CandidateExperience).where(CandidateExperience.user_id == user.id)).scalars().all()
    education = db.execute(select(CandidateEducation).where(CandidateEducation.user_id == user.id)).scalars().all()
    return {"profile": profile, "skills": skills, "experiences": experiences, "education": education}


def _known_skills(db: Session, user: User) -> set[str]:
    return {normalize_skill(s.name) for s in db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars()}


def _evidence_text(db: Session, user: User) -> str:
    bundle = _profile_bundle(db, user)
    profile = bundle["profile"]
    parts = [
        user.full_name,
        user.email,
        profile.headline if profile else "",
        profile.current_title if profile else "",
        profile.summary if profile else "",
        profile.location if profile else "",
        profile.phone if profile else "",
        profile.linkedin if profile else "",
        profile.github if profile else "",
        profile.portfolio if profile else "",
    ]
    parts += [f"{e.title} {e.company} {e.start_date} {e.end_date} {e.description}" for e in bundle["experiences"]]
    parts += [f"{s.name} {s.evidence} {s.years_used:g} years" for s in bundle["skills"]]
    parts += [f"{e.degree} {e.institution} {e.field} {e.start_year or ''} {e.end_year or ''}" for e in bundle["education"]]
    return " ".join(str(p) for p in parts if p)


def verify_truthfulness(db: Session, user: User, content: str, allowed_companies: set[str] | None = None) -> dict[str, Any]:
    skills = _known_skills(db, user)
    evidence = _evidence_text(db, user).lower()
    profile = db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()
    companies = {e.company.lower() for e in db.execute(select(CandidateExperience).where(CandidateExperience.user_id == user.id)).scalars()}
    allowed = {c.strip().lower() for c in (allowed_companies or set()) if c}
    claims: list[dict[str, Any]] = []
    fragments = [f.strip(" -•\t") for f in re.split(r"[\n\.]+", content) if len(f.strip()) > 12]
    skip_after_target_heading = False
    for fragment in fragments:
        lower = fragment.lower()
        if skip_after_target_heading:
            # The line under "TAILORED FOR" names the employer we are applying to,
            # not a past employer, so it must not be treated as a claimed role.
            skip_after_target_heading = False
            continue
        if lower.startswith(("tailored for", "generated", "jobpilot", "professional summary", "core skills", "experience", "education", "selected projects", "certifications")):
            if lower.startswith("tailored for"):
                skip_after_target_heading = lower.strip() == "tailored for"
            continue
        found_skills = []
        for canonical, aliases in SKILL_TAXONOMY.items():
            if any(re.search(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", lower) for alias in aliases):
                found_skills.append(canonical)
        unsupported_skills = [s for s in found_skills if normalize_skill(s) not in skills and s not in evidence]
        numbers = re.findall(r"\b\d+(?:\.\d+)?%?\b", fragment)
        unsupported_numbers = []
        for number in numbers:
            if number in {"1", "2", "3", "4", "5", "6", "7", "8", "9", "10"}:
                continue
            if number.lower() not in evidence and f"{number} years" not in evidence and f"{number}%" not in evidence:
                unsupported_numbers.append(number)
        mentioned_companies = [c for c in companies if c and c in lower]
        unsupported_company = False
        for match in re.findall(r"\bat\s+([A-Z][A-Za-z0-9&.\- ]{2,40})", fragment):
            candidate = re.sub(r"[^a-z0-9& ]", "", match.lower()).strip()
            if not candidate or candidate in {"the", "a", "an"}:
                continue
            if candidate in companies or candidate in allowed or candidate in evidence:
                continue
            unsupported_company = True
        status = "supported"
        confidence = 0.9
        if unsupported_skills or unsupported_numbers or unsupported_company:
            status = "unsupported"
            confidence = 0.35
        elif re.search(r"\b(expert|world[- ]class|revolutionary|guaranteed|best in the world)\b", lower):
            status = "embellished"
            confidence = 0.45
        if found_skills or numbers or mentioned_companies or status != "supported":
            claims.append(
                {
                    "text": fragment[:500],
                    "status": status,
                    "evidence": "Confirmed profile and evidence records" if status == "supported" else "No matching confirmed evidence found",
                    "confidence": confidence,
                    "unsupported_skills": unsupported_skills,
                    "unsupported_numbers": unsupported_numbers,
                }
            )
    unsupported = [c for c in claims if c["status"] == "unsupported"]
    embellished = [c for c in claims if c["status"] == "embellished"]
    return {
        "claims": claims,
        "unsupported_count": len(unsupported),
        "embellished_count": len(embellished),
        "supported_count": len([c for c in claims if c["status"] == "supported"]),
        "can_save": not unsupported,
        "verdict": "blocked" if unsupported else ("needs_review" if embellished else "supported"),
        "profile_confirmed": bool(profile and profile.confirmed_at),
    }


def ats_lint(content: str, job: Job | None = None) -> dict[str, Any]:
    words = len(re.findall(r"\b\w+\b", content))
    issues = []
    if words < 180:
        issues.append("Resume is short; add more confirmed detail if available.")
    if words > 1000:
        issues.append("Resume is long; tighten it to the most relevant confirmed evidence.")
    if "|" in content and "table" in content.lower():
        issues.append("Avoid tables; ATS parsers may reorder content.")
    if content.count("\t") > 10:
        issues.append("Avoid tab-aligned columns.")
    coverage = []
    if job:
        lower = content.lower()
        for skill in (job.required_skills or []) + (job.preferred_skills or []):
            if skill.lower() in lower:
                coverage.append(skill)
        stuffing = len(coverage) / max(1, len(set((job.required_skills or []) + (job.preferred_skills or []))))
        if stuffing < 1:
            issues.append("Some role keywords are missing; only add them if you have confirmed evidence.")
    return {
        "ats_safe": not any("table" in i.lower() or "column" in i.lower() for i in issues),
        "word_count": words,
        "issues": issues,
        "keyword_coverage": coverage,
        "note": "Single-column structure with standard headings. No images or text boxes are used.",
    }


def generate_resume(db: Session, user: User, job: Job) -> dict[str, Any]:
    bundle = _profile_bundle(db, user)
    profile = bundle["profile"]
    if not profile:
        raise ValueError("A candidate profile is required before generating a resume.")
    skills = bundle["skills"]
    ordered = sorted(skills, key=lambda s: (s.name.lower() not in [x.lower() for x in (job.required_skills or [])], -s.proficiency))
    lines = [profile.headline or profile.current_title or "Professional", f"{user.full_name}", f"{profile.location} · {profile.phone} · {user.email}", ""]
    if profile.linkedin or profile.github:
        lines.append(" · ".join(x for x in [profile.linkedin, profile.github] if x))
        lines.append("")
    lines += ["PROFESSIONAL SUMMARY", profile.summary or f"Professional with {profile.years_experience:g} years of confirmed experience as {profile.current_title}.", ""]
    lines += ["CORE SKILLS", ", ".join(f"{s.name} ({s.years_used:g}y)" for s in ordered), ""]
    lines += ["EXPERIENCE"]
    for exp in bundle["experiences"]:
        lines.append(f"{exp.title} — {exp.company} ({exp.start_date} – {exp.end_date})")
        if exp.description:
            lines.append(exp.description)
        lines.append("")
    lines += ["EDUCATION"]
    for edu in bundle["education"]:
        lines.append(f"{edu.degree} {('in ' + edu.field) if edu.field else ''} — {edu.institution} ({edu.start_year or ''}–{edu.end_year or ''})")
    lines += ["", "TAILORED FOR", f"{job.title} at {job.company}", "", "This document uses only facts from the confirmed candidate profile. Verify every statement before submitting."]
    content = "\n".join(lines)
    verification = verify_truthfulness(db, user, content, {job.company})
    if not verification["can_save"]:
        raise ValueError("Truthfulness verification found unsupported claims; generation was blocked.")
    return {
        "content": content,
        "claims": verification["claims"],
        "ats": ats_lint(content, job),
        "verification": verification,
        "model": "deterministic-profile-v1",
        "prompt_version": "resume-optimizer-v1",
    }


def generate_cover_letter(db: Session, user: User, job: Job, tone: str = "formal") -> dict[str, Any]:
    bundle = _profile_bundle(db, user)
    profile = bundle["profile"]
    if not profile:
        raise ValueError("A candidate profile is required before generating a cover letter.")
    company = db.execute(select(CompanyProfile).where(CompanyProfile.name == job.company)).scalars().first()
    fact = ""
    source = "Job listing"
    if company:
        facts = [c for c in (company.claims or []) if c.get("type") == "fact"]
        if facts:
            fact = facts[0]["text"].rstrip(".")
            source = facts[0].get("source", "Company profile")
    skills = [s.name for s in bundle["skills"] if s.name.lower() in [x.lower() for x in (job.required_skills or [])]]
    skill_text = ", ".join(skills[:4]) or "my confirmed technical background"
    exp = bundle["experiences"][0] if bundle["experiences"] else None
    opening = {
        "formal": f"Dear Hiring Manager,\n\nI am writing to apply for the {job.title} role at {job.company}.",
        "warm": f"Dear Hiring Team,\n\nI was excited to see the {job.title} opening at {job.company}.",
        "direct": f"Dear Hiring Team,\n\nI am applying for the {job.title} role at {job.company}.",
    }[tone]
    body = f" {fact + '.' if fact else ''} My confirmed experience includes {skill_text}"
    if exp:
        body += f", including my work as {exp.title} at {exp.company}"
    body += f". I have {profile.years_experience:g} years of experience and a track record I can evidence directly from my profile."
    closing = f"\n\nI would welcome the chance to discuss how my experience maps to your requirements. Thank you for your time and consideration.\n\nSincerely,\n{user.full_name}"
    content = opening + body + closing
    verification = verify_truthfulness(db, user, content, {job.company})
    if not verification["can_save"]:
        raise ValueError("Truthfulness verification found unsupported claims; generation was blocked.")
    return {
        "content": content,
        "claims": verification["claims"],
        "sources": [{"source": source, "as_of": utcnow().isoformat(), "claim": fact}] if fact else [],
        "word_count": len(content.split()),
        "model": "deterministic-profile-v1",
        "prompt_version": f"cover-letter-{tone}-v1",
        "verification": verification,
    }


def generate_email(db: Session, user: User, job: Job, kind: str = "follow_up") -> dict[str, Any]:
    profile = db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()
    subject = f"Following up on {job.title} application"
    body = f"Dear Hiring Team,\n\nI hope you are well. I wanted to follow up on my application for the {job.title} role at {job.company}. I remain very interested and would be happy to provide any additional information.\n\nBest regards,\n{user.full_name}"
    if kind == "interview_confirmation":
        subject = f"Interview confirmation — {job.title}"
        body = f"Dear Hiring Team,\n\nThank you for the interview invitation for the {job.title} role. I confirm my availability and look forward to speaking with you.\n\nBest regards,\n{user.full_name}"
    verification = verify_truthfulness(db, user, body, {job.company})
    return {"subject": subject, "content": body, "claims": verification["claims"], "draft_only": True, "note": "Drafts only. Sending always requires an explicit user action."}


def generate_answer(db: Session, user: User, job: Job, question: str) -> dict[str, Any]:
    sensitive_terms = ("disability", "caste", "religion", "salary expectation", "visa", "criminal", "gender", "age", "marital")
    sensitive = any(term in question.lower() for term in sensitive_terms)
    if sensitive:
        return {
            "question": question,
            "answer": "",
            "sensitive": True,
            "note": "This question is sensitive and must be answered by the candidate. JobPilot never auto-answers it.",
            "claims": [],
        }
    profile = db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()
    skills = [s.name for s in db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars()][:6]
    answer = f"I am interested in the {job.title} role because it aligns with my confirmed experience in {', '.join(skills) or 'software delivery'}. I have {profile.years_experience:g} years of experience and would welcome the opportunity to discuss the role further." if profile else ""
    return {"question": question, "answer": answer, "sensitive": False, "claims": [], "note": "Draft based only on confirmed profile facts. Review before use."}


def save_document(db: Session, user: User, job: Job, doc_type: str, title: str, content: str, claims: list[dict[str, Any]], model: str = "deterministic", prompt_version: str = "v1") -> Document:
    verification = verify_truthfulness(db, user, content, {job.company})
    if not verification["can_save"]:
        raise ValueError("Unsupported claims block saving. Remove or confirm the flagged claims first.")
    existing = db.execute(
        select(Document).where(Document.user_id == user.id, Document.job_id == job.id, Document.type == doc_type).order_by(Document.version.desc())
    ).scalars().first()
    version = (existing.version + 1) if existing else 1
    doc = Document(
        tenant_id=user.tenant_id,
        user_id=user.id,
        job_id=job.id,
        type=doc_type,
        title=title,
        content=content,
        version=version,
        status="verified",
        claims=verification["claims"],
        ai_generated=True,
        model=model,
        prompt_version=prompt_version,
    )
    db.add(doc)
    db.flush()
    for claim in verification["claims"]:
        db.add(DocumentClaim(tenant_id=user.tenant_id, document_id=doc.id, text=claim["text"], status=claim["status"], evidence=claim["evidence"], confidence=claim["confidence"]))
    db.commit()
    return doc


def export_pdf(document: Document, path: Path) -> Path:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

    styles = getSampleStyleSheet()
    story = []
    for line in document.content.splitlines():
        if not line.strip():
            story.append(Spacer(1, 8))
            continue
        style = styles["Heading2"] if line.isupper() or line.startswith("#") else styles["BodyText"]
        story.append(Paragraph(line.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"), style))
    doc = SimpleDocTemplate(str(path), pagesize=A4, title=document.title)
    doc.build(story)
    return path


def export_docx(document: Document, path: Path) -> Path:
    from docx import Document as DocxDocument

    doc = DocxDocument()
    doc.add_heading(document.title, level=1)
    for line in document.content.splitlines():
        if not line.strip():
            doc.add_paragraph("")
        elif line.isupper():
            doc.add_heading(line.title(), level=2)
        else:
            doc.add_paragraph(line)
    doc.save(str(path))
    return path
