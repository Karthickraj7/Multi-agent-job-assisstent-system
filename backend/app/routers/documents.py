from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import get_current_user
from ..models import Document, DocumentClaim, Job, User, utcnow
from ..schemas import DocumentEditIn, DocumentGenerateIn
from ..services.documents import (
    export_docx,
    export_pdf,
    generate_answer,
    generate_cover_letter,
    generate_email,
    generate_resume,
    save_document,
    verify_truthfulness,
)


router = APIRouter(prefix="/documents", tags=["documents"])


def _doc(doc: Document, db: Session) -> dict:
    claims = db.execute(select(DocumentClaim).where(DocumentClaim.document_id == doc.id)).scalars().all()
    return {
        "id": doc.id,
        "job_id": doc.job_id,
        "type": doc.type,
        "title": doc.title,
        "content": doc.content,
        "version": doc.version,
        "status": doc.status,
        "claims": [{"id": c.id, "text": c.text, "status": c.status, "evidence": c.evidence, "confidence": c.confidence} for c in claims],
        "ai_generated": doc.ai_generated,
        "model": doc.model,
        "prompt_version": doc.prompt_version,
        "created_at": doc.created_at,
        "updated_at": doc.updated_at,
    }


@router.post("/generate", status_code=201)
def generate(payload: DocumentGenerateIn, response: Response, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(Job, payload.job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    try:
        if payload.type == "resume":
            result = generate_resume(db, user, job)
            doc = save_document(db, user, job, "resume", f"Tailored resume — {job.title}", result["content"], result["claims"], result["model"], result["prompt_version"])
            extra = {"ats": result["ats"], "verification": result["verification"]}
        elif payload.type == "cover_letter":
            result = generate_cover_letter(db, user, job, payload.tone)
            doc = save_document(db, user, job, "cover_letter", f"Cover letter — {job.title}", result["content"], result["claims"], result["model"], result["prompt_version"])
            extra = {"sources": result["sources"], "word_count": result["word_count"], "verification": result["verification"]}
        elif payload.type == "email":
            result = generate_email(db, user, job)
            doc = save_document(db, user, job, "email", result["subject"], result["content"], result["claims"], "deterministic-email", "email-v1")
            extra = {"draft_only": True, "note": result["note"]}
        else:
            if not payload.question:
                raise HTTPException(status_code=400, detail="question is required for answer generation")
            result = generate_answer(db, user, job, payload.question)
            if result["sensitive"]:
                response.status_code = 200
                return {"sensitive": True, "answer": "", "note": result["note"], "saved": False}
            doc = save_document(db, user, job, "answer", f"Application answer — {job.title}", result["answer"], result["claims"], "deterministic-answer", "answer-v1")
            extra = {"sensitive": False, "note": result["note"]}
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    return {**_doc(doc, db), "extra": extra}


@router.get("")
def list_documents(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    docs = db.execute(select(Document).where(Document.user_id == user.id).order_by(Document.updated_at.desc())).scalars().all()
    return [_doc(d, db) for d in docs]


@router.get("/{document_id}")
def get_document(document_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, document_id)
    if not doc or doc.user_id != user.id:
        raise HTTPException(status_code=404, detail="Document not found")
    return _doc(doc, db)


@router.put("/{document_id}")
def edit_document(document_id: str, payload: DocumentEditIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, document_id)
    if not doc or doc.user_id != user.id:
        raise HTTPException(status_code=404, detail="Document not found")
    job = db.get(Job, doc.job_id) if doc.job_id else None
    verification = verify_truthfulness(db, user, payload.content, {job.company} if job else set())
    if not verification["can_save"]:
        return {
            "saved": False,
            "status": "blocked",
            "message": "Unsupported claims block saving. Remove or confirm the flagged claims first.",
            "verification": verification,
        }
    doc.content = payload.content
    doc.version += 1
    doc.status = "verified"
    doc.claims = verification["claims"]
    for old in db.execute(select(DocumentClaim).where(DocumentClaim.document_id == doc.id)).scalars():
        db.delete(old)
    for claim in verification["claims"]:
        db.add(DocumentClaim(tenant_id=user.tenant_id, document_id=doc.id, text=claim["text"], status=claim["status"], evidence=claim["evidence"], confidence=claim["confidence"]))
    db.commit()
    return {"saved": True, "status": "verified", "document": _doc(doc, db), "verification": verification}


@router.post("/verify")
def verify(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    content = payload.get("content", "")
    if not content:
        raise HTTPException(status_code=400, detail="content is required")
    job = db.get(Job, payload["job_id"]) if payload.get("job_id") else None
    return verify_truthfulness(db, user, content, {job.company} if job else None)


@router.get("/{document_id}/download")
def download(document_id: str, format: str = "pdf", user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, document_id)
    if not doc or doc.user_id != user.id:
        raise HTTPException(status_code=404, detail="Document not found")
    if format not in {"pdf", "docx"}:
        raise HTTPException(status_code=400, detail="format must be pdf or docx")
    folder = Path(settings.upload_dir) / user.tenant_id / "exports"
    folder.mkdir(parents=True, exist_ok=True)
    safe_title = "".join(c for c in doc.title if c.isalnum() or c in " -_")[:60].strip() or "document"
    path = folder / f"{safe_title}-v{doc.version}.{format}"
    if format == "pdf":
        export_pdf(doc, path)
        media = "application/pdf"
    else:
        export_docx(doc, path)
        media = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return FileResponse(path, media_type=media, filename=path.name)


@router.get("/{document_id}/claims")
def claims(document_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, document_id)
    if not doc or doc.user_id != user.id:
        raise HTTPException(status_code=404, detail="Document not found")
    rows = db.execute(select(DocumentClaim).where(DocumentClaim.document_id == doc.id)).scalars().all()
    return [{"id": c.id, "text": c.text, "status": c.status, "evidence": c.evidence, "confidence": c.confidence} for c in rows]
