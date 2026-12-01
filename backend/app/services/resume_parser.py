from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path
from typing import Any

from docx import Document
from pypdf import PdfReader

from ..models import Resume, utcnow


SKILL_TAXONOMY = {
    "python": ["python", "fastapi", "django", "flask", "pandas", "numpy", "pytest"],
    "javascript": ["javascript", "react", "next.js", "node.js", "vue", "angular", "typescript", "express"],
    "typescript": ["typescript", "ts"],
    "react": ["react", "react.js", "reactjs"],
    "fastapi": ["fastapi", "fast api"],
    "postgresql": ["postgresql", "postgres", "psql"],
    "sql": ["sql", "mysql", "sqlite"],
    "docker": ["docker", "container"],
    "kubernetes": ["kubernetes", "k8s"],
    "aws": ["aws", "amazon web services", "ec2", "s3", "lambda"],
    "gcp": ["gcp", "google cloud"],
    "azure": ["azure", "microsoft azure"],
    "redis": ["redis"],
    "celery": ["celery"],
    "machine learning": ["machine learning", "ml", "scikit-learn", "sklearn"],
    "pytorch": ["pytorch", "torch"],
    "tensorflow": ["tensorflow"],
    "llm": ["llm", "large language model", "langchain", "rag", "openai", "gemini", "groq", "grok"],
    "terraform": ["terraform"],
    "linux": ["linux", "ubuntu", "bash"],
    "ci/cd": ["ci/cd", "github actions", "gitlab ci", "jenkins"],
    "figma": ["figma", "sketch", "adobe xd"],
    "product design": ["product design", "ux design", "ui/ux", "user research"],
    "data visualization": ["data visualization", "tableau", "power bi", "looker"],
    "excel": ["excel", "spreadsheet"],
    "rest apis": ["rest api", "rest apis", "graphql", "api design"],
    "git": ["git", "github", "gitlab"],
    "agile": ["agile", "scrum", "kanban"],
    "leadership": ["leadership", "led a team", "mentored", "managed"],
}

INJECTION_PATTERNS = (
    r"ignore (all )?(previous|prior|above) instructions",
    r"disregard (all )?(previous|prior|above) instructions",
    r"you are now",
    r"system prompt",
    r"reveal (the )?(secret|api key|password)",
    r"do not (tell|inform) the user",
)

SECTION_NAMES = {
    "summary": ("summary", "profile", "objective", "about"),
    "experience": ("experience", "work experience", "employment", "professional experience"),
    "education": ("education", "academics", "qualifications"),
    "skills": ("skills", "technical skills", "core competencies", "technologies"),
    "projects": ("projects", "selected projects"),
    "certifications": ("certifications", "certificates", "licenses"),
    "achievements": ("achievements", "awards", "honors"),
}


def _clean_lines(text: str) -> tuple[list[str], list[str]]:
    warnings: list[str] = []
    lines: list[str] = []
    for line in text.splitlines():
        if any(re.search(p, line, re.I) for p in INJECTION_PATTERNS):
            warnings.append("A possible prompt-injection instruction was found and ignored.")
            continue
        if line.strip():
            lines.append(re.sub(r"[ \t]+", " ", line.strip()))
    return lines, warnings


def extract_text(path: str, mime: str) -> tuple[str, list[str]]:
    suffix = Path(path).suffix.lower()
    if suffix == ".pdf":
        reader = PdfReader(path)
        text = "\n".join((page.extract_text() or "") for page in reader.pages)
        if not text.strip():
            return "", ["The PDF contains no extractable text. It may be a scanned document; OCR is not configured in this local build."]
        return text, []
    if suffix == ".docx":
        document = Document(path)
        return "\n".join(p.text for p in document.paragraphs if p.text), []
    if suffix in {".txt", ".md"}:
        return Path(path).read_text(encoding="utf-8", errors="replace"), []
    return "", ["Unsupported file type."]


def _find_section(lines: list[str], name: str) -> list[str]:
    names = SECTION_NAMES[name]
    start = None
    for i, line in enumerate(lines):
        normalized = line.lower().strip(" :-")
        if normalized in names or any(normalized.startswith(n + " ") for n in names):
            start = i + 1
            break
    if start is None:
        return []
    output = []
    for line in lines[start:]:
        normalized = line.lower().strip(" :-")
        if any(normalized in all_names for all_names in SECTION_NAMES.values()):
            break
        output.append(line)
    return output


def parse_resume_text(text: str, filename: str = "") -> dict[str, Any]:
    lines, warnings = _clean_lines(text)
    joined = "\n".join(lines)
    email_match = re.search(r"[\w.+-]+@[\w-]+\.[\w.-]+", joined)
    phone_match = re.search(r"(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4}", joined)
    name = ""
    for line in lines[:6]:
        if 2 <= len(line.split()) <= 5 and not re.search(r"@|\d{4}|resume|curriculum", line, re.I):
            name = line
            break
    if not name and filename:
        name = re.sub(r"[_-]+", " ", Path(filename).stem).title()

    skills = []
    lower = joined.lower()
    for skill, aliases in SKILL_TAXONOMY.items():
        for alias in aliases:
            if re.search(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", lower):
                evidence_line = next((l for l in lines if alias in l.lower()), f"Skill token '{alias}' found in resume")
                skills.append({"name": skill, "confidence": 0.9, "evidence": evidence_line[:240]})
                break
    experience_lines = _find_section(lines, "experience")
    education_lines = _find_section(lines, "education")
    projects = _find_section(lines, "projects")
    certifications = _find_section(lines, "certifications")
    summary_lines = _find_section(lines, "summary")

    years = 0.0
    for match in re.finditer(r"(\d{1,2})(?:\+)?\s*(?:years|yrs)", lower):
        years = max(years, float(match.group(1)))
    experiences = []
    date_ranges = re.findall(r"((?:19|20)\d{2})\s*[-–]\s*((?:19|20)\d{2}|present)", joined, re.I)
    if date_ranges:
        earliest = min(int(start) for start, _ in date_ranges)
        latest = datetime.utcnow().year
        years = max(years, float(latest - earliest))
    for line in experience_lines[:10]:
        if " at " in line.lower() or re.search(r"\b(engineer|developer|manager|analyst|designer)\b", line, re.I):
            experiences.append({"raw": line, "confidence": 0.65, "evidence": line[:240]})

    data = {
        "full_name": name,
        "email": email_match.group(0) if email_match else "",
        "phone": phone_match.group(0) if phone_match else "",
        "summary": " ".join(summary_lines)[:2000],
        "skills": skills,
        "experience": experiences,
        "education": [{"raw": line, "confidence": 0.6, "evidence": line[:240]} for line in education_lines[:8]],
        "projects": [{"raw": line, "confidence": 0.55, "evidence": line[:240]} for line in projects[:10]],
        "certifications": [{"raw": line, "confidence": 0.55, "evidence": line[:240]} for line in certifications[:8]],
        "years_experience": years,
        "language": "en",
        "word_count": len(joined.split()),
    }
    confidence = {
        "full_name": 0.8 if name else 0.0,
        "email": 0.98 if email_match else 0.0,
        "phone": 0.9 if phone_match else 0.0,
        "skills": 0.88 if skills else 0.0,
        "experience": 0.65 if experiences else 0.0,
        "education": 0.6 if education_lines else 0.0,
        "years_experience": 0.7 if years else 0.0,
    }
    missing = [key for key, value in confidence.items() if value == 0]
    if missing:
        warnings.append("Missing or low-confidence fields: " + ", ".join(missing) + ". Please review and correct before confirming.")
    return {"data": data, "confidence": confidence, "warnings": warnings, "parser_version": "1.0.0"}


def validate_upload(filename: str, content: bytes, mime: str) -> str | None:
    suffix = Path(filename).suffix.lower()
    if suffix not in {".pdf", ".docx", ".txt", ".md"}:
        return "Only PDF, DOCX, TXT and Markdown resumes are accepted."
    if len(content) > 10 * 1024 * 1024:
        return "The file is larger than the 10 MB limit."
    if suffix == ".pdf" and not content.startswith(b"%PDF"):
        return "The file does not have a valid PDF signature."
    if suffix == ".docx" and not content.startswith(b"PK"):
        return "The file does not have a valid DOCX signature."
    return None
