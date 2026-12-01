from __future__ import annotations

import json
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import audit, get_current_user
from ..models import (
    CandidateEducation,
    CandidateExperience,
    CandidateProfile,
    CandidateSkill,
    Job,
    ParsedResume,
    Resume,
    User,
    utcnow,
)
from ..schemas import EducationIn, ExperienceIn, ProfileIn, SkillIn
from ..security import safe_upload_name
from ..services.documents import ats_lint
from ..services.matching import normalize_skill
from ..services.resume_parser import extract_text, parse_resume_text, validate_upload


router = APIRouter(prefix="/resumes", tags=["resumes"])


def _profile(db: Session, user: User) -> CandidateProfile:
    profile = db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()
    if not profile:
        profile = CandidateProfile(tenant_id=user.tenant_id, user_id=user.id)
        db.add(profile)
        db.commit()
    return profile


def _complete(profile: CandidateProfile, skills: int, experiences: int, education: int) -> int:
    score = 0
    score += 15 if profile.headline else 0
    score += 15 if profile.summary else 0
    score += 10 if profile.location else 0
    score += 10 if profile.phone else 0
    score += 10 if profile.years_experience else 0
    score += 10 if skills else 0
    score += 15 if experiences else 0
    score += 10 if education else 0
    score += 5 if profile.linkedin or profile.github else 0
    return min(100, score)


@router.post("/upload", status_code=201)
def upload_resume(file: UploadFile = File(...), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    content = file.file.read()
    error = validate_upload(file.filename or "resume", content, file.content_type or "")
    if error:
        raise HTTPException(status_code=400, detail=error)
    folder = Path(settings.upload_dir) / user.tenant_id
    folder.mkdir(parents=True, exist_ok=True)
    suffix = Path(file.filename or "resume.txt").suffix.lower()
    path = folder / f"{uuid.uuid4()}{suffix}"
    path.write_bytes(content)
    resume = Resume(tenant_id=user.tenant_id, user_id=user.id, filename=safe_upload_name(file.filename or "resume"), storage_path=str(path), mime=file.content_type or "application/octet-stream", size=len(content), status="scanning")
    db.add(resume)
    db.commit()
    text, extraction_warnings = extract_text(str(path), file.content_type or "")
    if not text:
        resume.status = "failed"
        db.commit()
        raise HTTPException(status_code=422, detail="Could not extract text: " + "; ".join(extraction_warnings))
    parsed = parse_resume_text(text, file.filename)
    parsed["warnings"] = extraction_warnings + parsed["warnings"]
    version = (db.execute(select(ParsedResume).where(ParsedResume.resume_id == resume.id)).scalars().first().version + 1) if db.execute(select(ParsedResume).where(ParsedResume.resume_id == resume.id)).scalars().first() else 1
    parsed_row = ParsedResume(tenant_id=user.tenant_id, resume_id=resume.id, version=version, data=parsed["data"], confidence=parsed["confidence"], warnings=parsed["warnings"], parser_version=parsed["parser_version"])
    db.add(parsed_row)
    resume.status = "parsed"
    audit(db, action="resume.upload", user=user, resource_type="resume", resource_id=resume.id, detail={"filename": resume.filename, "size": resume.size})
    db.commit()
    return {
        "resume": {"id": resume.id, "filename": resume.filename, "status": resume.status, "size": resume.size, "created_at": resume.created_at},
        "parsed": {"id": parsed_row.id, "version": parsed_row.version, "data": parsed_row.data, "confidence": parsed_row.confidence, "warnings": parsed_row.warnings, "confirmed": parsed_row.confirmed},
        "review_required": True,
        "message": "Review every field before confirming. Parsed data is not the source of truth until you confirm it.",
    }


@router.get("")
def list_resumes(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Resume).where(Resume.user_id == user.id).order_by(Resume.created_at.desc())).scalars().all()
    return [{"id": r.id, "filename": r.filename, "status": r.status, "is_primary": r.is_primary, "size": r.size, "created_at": r.created_at} for r in rows]


@router.get("/{resume_id}/parsed")
def parsed_resume(resume_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    resume = db.get(Resume, resume_id)
    if not resume or resume.user_id != user.id:
        raise HTTPException(status_code=404, detail="Resume not found")
    row = db.execute(select(ParsedResume).where(ParsedResume.resume_id == resume_id).order_by(ParsedResume.version.desc())).scalars().first()
    if not row:
        raise HTTPException(status_code=404, detail="Parsed data not found")
    return {"id": row.id, "version": row.version, "data": row.data, "confidence": row.confidence, "warnings": row.warnings, "confirmed": row.confirmed}


@router.post("/{resume_id}/confirm")
def confirm_resume(resume_id: str, payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    resume = db.get(Resume, resume_id)
    if not resume or resume.user_id != user.id:
        raise HTTPException(status_code=404, detail="Resume not found")
    parsed = db.execute(select(ParsedResume).where(ParsedResume.resume_id == resume_id).order_by(ParsedResume.version.desc())).scalars().first()
    if not parsed:
        raise HTTPException(status_code=404, detail="Parsed data not found")
    data = payload.get("data") or parsed.data
    profile = _profile(db, user)
    profile.headline = data.get("headline") or profile.headline or f"{data.get('current_title') or 'Professional'}"
    profile.summary = data.get("summary") or profile.summary
    profile.phone = data.get("phone") or profile.phone
    profile.location = data.get("location") or profile.location
    profile.years_experience = float(data.get("years_experience") or profile.years_experience or 0)
    profile.current_title = data.get("current_title") or profile.current_title
    profile.education_level = data.get("education_level") or profile.education_level
    profile.confirmed_at = utcnow()
    existing_skills = {s.normalized for s in db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars()}
    for skill in data.get("skills", []):
        name = skill.get("name") if isinstance(skill, dict) else str(skill)
        if not name:
            continue
        normalized = normalize_skill(name)
        if normalized in existing_skills:
            continue
        db.add(CandidateSkill(tenant_id=user.tenant_id, user_id=user.id, name=name[:120], normalized=normalized, proficiency=int(skill.get("proficiency", 3)) if isinstance(skill, dict) else 3, years_used=float(skill.get("years_used", 1)) if isinstance(skill, dict) else 1, last_used_year=utcnow().year, source="resume", evidence=str(skill.get("evidence", ""))[:1000] if isinstance(skill, dict) else ""))
        existing_skills.add(normalized)
    parsed.data = data
    parsed.confirmed = True
    resume.is_primary = True
    resume.status = "confirmed"
    skills_count = db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars().all()
    experiences_count = db.execute(select(CandidateExperience).where(CandidateExperience.user_id == user.id)).scalars().all()
    education_count = db.execute(select(CandidateEducation).where(CandidateEducation.user_id == user.id)).scalars().all()
    profile.profile_complete = _complete(profile, len(skills_count), len(experiences_count), len(education_count))
    audit(db, action="resume.confirm", user=user, resource_type="resume", resource_id=resume.id)
    db.commit()
    return {"status": "confirmed", "profile_complete": profile.profile_complete, "message": "Confirmed data is now the source of truth for matching and documents."}


@router.get("/profile/me")
def get_profile(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = _profile(db, user)
    skills = db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars().all()
    experiences = db.execute(select(CandidateExperience).where(CandidateExperience.user_id == user.id).order_by(CandidateExperience.start_date.desc())).scalars().all()
    education = db.execute(select(CandidateEducation).where(CandidateEducation.user_id == user.id)).scalars().all()
    return {
        "profile": {c.name: getattr(profile, c.name) for c in CandidateProfile.__table__.columns if c.name not in {"id", "tenant_id", "user_id"}},
        "skills": [{"id": s.id, "name": s.name, "proficiency": s.proficiency, "years_used": s.years_used, "last_used_year": s.last_used_year, "evidence": s.evidence, "source": s.source} for s in skills],
        "experience": [{"id": e.id, "company": e.company, "title": e.title, "start_date": e.start_date, "end_date": e.end_date, "description": e.description, "skills": e.skills, "evidence": e.evidence} for e in experiences],
        "education": [{"id": e.id, "institution": e.institution, "degree": e.degree, "field": e.field, "start_year": e.start_year, "end_year": e.end_year} for e in education],
    }


@router.put("/profile/me")
def update_profile(payload: ProfileIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = _profile(db, user)
    for key, value in payload.model_dump().items():
        setattr(profile, key, value)
    skills = db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars().all()
    experiences = db.execute(select(CandidateExperience).where(CandidateExperience.user_id == user.id)).scalars().all()
    education = db.execute(select(CandidateEducation).where(CandidateEducation.user_id == user.id)).scalars().all()
    profile.profile_complete = _complete(profile, len(skills), len(experiences), len(education))
    audit(db, action="profile.update", user=user, resource_type="candidate_profile", resource_id=profile.id)
    db.commit()
    return {"status": "updated", "profile_complete": profile.profile_complete}


@router.post("/profile/skills", status_code=201)
def add_skill(payload: SkillIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    normalized = normalize_skill(payload.name)
    existing = db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id, CandidateSkill.normalized == normalized)).scalar_one_or_none()
    if existing:
        existing.proficiency = payload.proficiency
        existing.years_used = payload.years_used
        existing.last_used_year = payload.last_used_year
        existing.evidence = payload.evidence
        db.commit()
        return {"id": existing.id, "status": "updated"}
    skill = CandidateSkill(tenant_id=user.tenant_id, user_id=user.id, name=payload.name, normalized=normalized, proficiency=payload.proficiency, years_used=payload.years_used, last_used_year=payload.last_used_year, evidence=payload.evidence, source="manual")
    db.add(skill)
    db.commit()
    return {"id": skill.id, "status": "created"}


@router.delete("/profile/skills/{skill_id}")
def delete_skill(skill_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    skill = db.get(CandidateSkill, skill_id)
    if not skill or skill.user_id != user.id:
        raise HTTPException(status_code=404, detail="Skill not found")
    db.delete(skill)
    db.commit()
    return {"status": "deleted"}


@router.post("/profile/experience", status_code=201)
def add_experience(payload: ExperienceIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = CandidateExperience(tenant_id=user.tenant_id, user_id=user.id, **payload.model_dump())
    db.add(row)
    db.commit()
    return {"id": row.id, "status": "created"}


@router.delete("/profile/experience/{experience_id}")
def delete_experience(experience_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(CandidateExperience, experience_id)
    if not row or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="Experience not found")
    db.delete(row)
    db.commit()
    return {"status": "deleted"}


@router.post("/profile/education", status_code=201)
def add_education(payload: EducationIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = CandidateEducation(tenant_id=user.tenant_id, user_id=user.id, **payload.model_dump())
    db.add(row)
    db.commit()
    return {"id": row.id, "status": "created"}


@router.delete("/profile/education/{education_id}")
def delete_education(education_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(CandidateEducation, education_id)
    if not row or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="Education not found")
    db.delete(row)
    db.commit()
    return {"status": "deleted"}


@router.post("/ats-check")
def ats_check(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    content = payload.get("content", "")
    if not content:
        raise HTTPException(status_code=400, detail="content is required")
    job = db.get(Job, payload["job_id"]) if payload.get("job_id") else None
    return ats_lint(content, job)


@router.get("/privacy/export")
def export_data(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    from ..models import Application, Document
    data = {
        "user": {"email": user.email, "full_name": user.full_name, "role": user.role},
        "profile": get_profile(user, db),
        "applications": [{"id": a.id, "job_id": a.job_id, "status": a.status, "created_at": a.created_at.isoformat()} for a in db.execute(select(Application).where(Application.user_id == user.id)).scalars()],
        "documents": [{"id": d.id, "title": d.title, "type": d.type, "created_at": d.created_at.isoformat()} for d in db.execute(select(Document).where(Document.user_id == user.id)).scalars()],
        "note": "This export contains your stored data. Contact support for a full machine-readable archive.",
    }
    audit(db, action="privacy.export", user=user, resource_type="user", resource_id=user.id)
    db.commit()
    return data
