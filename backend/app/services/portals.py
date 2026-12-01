from __future__ import annotations

"""Naukri, LinkedIn and Indeed integration.

Search uses each portal's official partner API when credentials are present.
No scraping, no login automation, no fabricated results: when a portal is not
configured the caller receives an honest ``not_configured`` status plus an
attributed deep link the candidate can open themselves.

Applying follows the same rule. JobPilot prepares the exact package (resume,
cover letter, pre-filled answers and portal-specific steps) and the candidate
presses submit on the portal. Portals whose partner apply API is enabled can
later submit server-side without changing the caller contract.
"""

import re
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote_plus, urlparse

import httpx
from bs4 import BeautifulSoup
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import (
    CandidateEducation,
    CandidateExperience,
    CandidateProfile,
    CandidateSkill,
    Document,
    Job,
    User,
)


USER_AGENT = "JobPilotAI/1.0 (+https://jobpilot.local/bot; contact=ops@jobpilot.local)"


PORTALS: dict[str, dict[str, Any]] = {
    "naukri": {
        "name": "Naukri",
        "access_tier": "portal",
        "home": "https://www.naukri.com",
        "login_url": "https://www.naukri.com/nlogin/login",
        "hosts": ["naukri.com"],
        "credentials": [
            ("NAUKRI_APP_ID", "naukri_app_id"),
            ("NAUKRI_SYSTEM_ID", "naukri_system_id"),
        ],
        "docs": "https://www.naukri.com/partner",
        "search_note": "Naukri partner job search API",
        "apply_steps": [
            "Sign in to Naukri in the tab that opens.",
            "Refresh your Naukri profile headline, key skills and expected salary so they match this package.",
            "Open the job and press Apply. Naukri submits your saved profile to the recruiter.",
            "If the recruiter asks for a resume file, upload the tailored resume from this package.",
            "Paste the cover letter into the recruiter message box when one is offered.",
            "Copy the confirmation text back here and record it with “I submitted”.",
        ],
        "apply_notes": [
            "Naukri applies with your stored profile, so profile changes are visible to recruiters immediately.",
            "Never give JobPilot (or anyone) your Naukri password. JobPilot never signs in as you.",
        ],
    },
    "linkedin": {
        "name": "LinkedIn Jobs",
        "access_tier": "portal",
        "home": "https://www.linkedin.com/jobs",
        "login_url": "https://www.linkedin.com/login",
        "hosts": ["linkedin.com"],
        "credentials": [("LINKEDIN_ACCESS_TOKEN", "linkedin_access_token")],
        "docs": "https://learn.microsoft.com/en-us/linkedin/talent/",
        "search_note": "LinkedIn Talent Solutions job search API",
        "apply_steps": [
            "Sign in to LinkedIn in the tab that opens.",
            "Press Easy Apply, or Apply on company site when Easy Apply is unavailable.",
            "Check that the pre-filled resume mirrors the tailored resume in this package.",
            "Answer screening questions yourself — JobPilot does not answer sensitive questions.",
            "Submit and copy the confirmation message back here.",
        ],
        "apply_notes": [
            "Easy Apply sends your LinkedIn profile, so keep the profile consistent with this package.",
            "Never share your LinkedIn password or session cookie with any tool, including JobPilot.",
        ],
    },
    "indeed": {
        "name": "Indeed",
        "access_tier": "portal",
        "home": "https://www.indeed.com",
        "login_url": "https://secure.indeed.com/account/login",
        "hosts": ["indeed.com"],
        "credentials": [("INDEED_PUBLISHER_ID", "indeed_publisher_id")],
        "docs": "https://docs.indeed.com/",
        "search_note": "Indeed Publisher job search API",
        "apply_steps": [
            "Sign in to Indeed in the tab that opens.",
            "Press Apply now. Indeed may hand you off to the employer's ATS — that is normal.",
            "Upload the tailored resume from this package and paste the cover letter where asked.",
            "Complete employer-specific questions yourself.",
            "Submit and record the confirmation reference.",
        ],
        "apply_notes": [
            "Many Indeed postings redirect to the employer's own applicant tracking system.",
            "Never share your Indeed password or let a bot drive the apply form on your behalf.",
        ],
    },
}


def _text(value: Any) -> str:
    return re.sub(r"\s+", " ", BeautifulSoup(str(value or ""), "html.parser").get_text(" ", strip=True)).strip()


def _parse_date(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        if isinstance(value, (int, float)):
            return datetime.fromtimestamp(value, tz=timezone.utc).replace(tzinfo=None)
        raw = str(value).replace("Z", "+00:00")
        parsed = datetime.fromisoformat(raw)
        if parsed.tzinfo:
            parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
        return parsed
    except Exception:
        for fmt in ("%a, %d %b %Y %H:%M:%S %z", "%Y-%m-%d", "%d %b %Y", "%Y-%m-%dT%H:%M:%S"):
            try:
                parsed = datetime.strptime(str(value)[:len(fmt) + 6], fmt)
                if parsed.tzinfo:
                    parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
                return parsed
            except Exception:
                continue
    return None


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (value or "").lower()).strip("-")


def portal_credentials(key: str) -> tuple[bool, list[str]]:
    portal = PORTALS.get(key)
    if not portal:
        return False, []
    missing = [env for env, attr in portal["credentials"] if not getattr(settings, attr, "")]
    return not missing, missing


def configured_portals() -> list[str]:
    return [key for key in PORTALS if portal_credentials(key)[0]]


def build_search_url(key: str, q: str, location: str) -> str:
    query = (q or "software engineer").strip()
    place = (location or "").strip()
    if key == "naukri":
        tail = f"-in-{_slug(place)}" if place else "-in-india"
        return f"https://www.naukri.com/{_slug(query)}-jobs{tail}"
    if key == "linkedin":
        return f"https://www.linkedin.com/jobs/search/?keywords={quote_plus(query)}&location={quote_plus(place or 'India')}"
    if key == "indeed":
        domain = "in.indeed.com" if (settings.indeed_country or "").lower() == "in" else "www.indeed.com"
        return f"https://{domain}/jobs?q={quote_plus(query)}&l={quote_plus(place or 'India')}"
    return ""


def portal_public(key: str, q: str = "", location: str = "") -> dict[str, Any]:
    portal = PORTALS[key]
    configured, missing = portal_credentials(key)
    return {
        "key": key,
        "name": portal["name"],
        "configured": configured,
        "missing_credentials": missing,
        "docs": portal["docs"],
        "search_note": portal["search_note"],
        "home": portal["home"],
        "login_url": portal["login_url"],
        "search_url": build_search_url(key, q, location),
        "apply_steps": portal["apply_steps"],
        "apply_notes": portal["apply_notes"],
    }


def all_portal_status(q: str = "", location: str = "") -> dict[str, Any]:
    portals = {key: portal_public(key, q, location) for key in PORTALS}
    return {
        "portals": portals,
        "configured": configured_portals(),
        "note": (
            "Portal search uses official partner APIs. Add the listed credentials to move a portal "
            "from deep-link mode to live results; applies stay candidate-confirmed either way."
        ),
    }


def detect_portal(source_key: str = "", url: str = "") -> str:
    if source_key in PORTALS:
        return source_key
    host = urlparse(url or "").netloc.lower()
    if not host:
        return ""
    for key, portal in PORTALS.items():
        if any(host == item or host.endswith(f".{item}") for item in portal["hosts"]):
            return key
    return ""


def portal_for_job(job: Job) -> str:
    return detect_portal(job.source_key, job.apply_url or job.source_url)


# ---------------------------------------------------------------------------
# Live search through partner APIs
# ---------------------------------------------------------------------------


def _job(
    *,
    external_id: str,
    title: str,
    company: str,
    location: str,
    description: str,
    url: str,
    portal: str,
    posted_at: datetime | None = None,
    salary_min: int = 0,
    salary_max: int = 0,
    currency: str = "",
    remote: bool = False,
    employment_type: str = "full_time",
    skills: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "external_id": str(external_id or url)[:200],
        "title": _text(title)[:260],
        "company": _text(company)[:240],
        "location": _text(location)[:220] or "Not stated",
        "country": "India" if portal == "naukri" else "",
        "remote_mode": "remote" if remote else "onsite",
        "employment_type": employment_type,
        "seniority": "senior" if "senior" in _text(title).lower() else "mid",
        "description": _text(description)[:12000],
        "salary_min": int(salary_min or 0),
        "salary_max": int(salary_max or 0),
        "currency": currency or ("INR" if portal == "naukri" else ""),
        "posted_at": posted_at,
        "apply_url": url,
        "source_url": url,
        "required_skills": (skills or [])[:12],
        "preferred_skills": [],
        "submission_mode": "external",
        "raw": {"source": portal},
    }


def fetch_naukri(client: httpx.Client, query: str, location: str, limit: int = 20) -> list[dict[str, Any]]:
    configured, missing = portal_credentials("naukri")
    if not configured:
        raise RuntimeError(f"Naukri partner credentials are not configured ({', '.join(missing)})")
    response = client.get(
        "https://www.naukri.com/jobapi/v3/search",
        params={
            "noOfResults": limit,
            "urlType": "search_by_keyword",
            "searchType": "adv",
            "keyword": query,
            "k": query,
            "seoKey": f"{_slug(query)}-jobs",
            "src": "jobsearchDesk",
            "location": location,
            "latLong": "",
        },
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
            "appid": settings.naukri_app_id,
            "systemid": settings.naukri_system_id,
            "gid": "LOCATION,IN",
            "clientid": "d3s44k",
        },
    )
    response.raise_for_status()
    payload = response.json()
    results: list[dict[str, Any]] = []
    for item in payload.get("jobDetails", [])[:limit]:
        placeholders = {str(p.get("label", "")).lower(): p.get("value", "") for p in item.get("placeholders", []) if isinstance(p, dict)}
        url = item.get("jobUrl") or item.get("applyUrl") or f"https://www.naukri.com/job-listings-{item.get('jobId', '')}"
        if url and not url.startswith("http"):
            url = f"https://www.naukri.com{url}"
        results.append(
            _job(
                external_id=str(item.get("jobId") or url),
                title=item.get("title", ""),
                company=item.get("companyName") or item.get("company", ""),
                location=placeholders.get("location") or item.get("placeholders", [{}])[0].get("value", ""),
                description=item.get("jobDescription", ""),
                url=url,
                portal="naukri",
                posted_at=_parse_date(item.get("createdDate") or item.get("footerPlaceholderLabel")),
                salary_min=0,
                salary_max=0,
                remote="remote" in _text(item.get("title")).lower() or "remote" in _text(placeholders.get("location")).lower(),
                skills=[s for s in re.split(r"[,|]", str(item.get("tagsAndSkills") or "")) if s.strip()],
            )
        )
    return results


def fetch_linkedin(client: httpx.Client, query: str, location: str, limit: int = 20) -> list[dict[str, Any]]:
    if not settings.linkedin_access_token:
        raise RuntimeError("LinkedIn partner access token is not configured (LINKEDIN_ACCESS_TOKEN)")
    response = client.get(
        "https://api.linkedin.com/v2/simpleJobPostings",
        params={"q": "keywords", "keywords": query, "location": location or "India", "count": limit, "start": 0},
        headers={
            "User-Agent": USER_AGENT,
            "Authorization": f"Bearer {settings.linkedin_access_token}",
            "LinkedIn-Version": settings.linkedin_api_version,
            "X-Restli-Protocol-Version": "2.0.0",
            "Accept": "application/json",
        },
    )
    response.raise_for_status()
    payload = response.json()
    results: list[dict[str, Any]] = []
    for item in payload.get("elements", [])[:limit]:
        company = item.get("companyName") or ((item.get("companyDetails") or {}).get("company") or {}).get("name") or ""
        description = item.get("description") or item.get("jobDescription") or ""
        if isinstance(description, dict):
            description = description.get("text", "")
        job_id = item.get("id") or item.get("jobPostingId") or item.get("entityUrn") or ""
        url = item.get("url") or item.get("applyUrl") or f"https://www.linkedin.com/jobs/view/{job_id}"
        results.append(
            _job(
                external_id=str(job_id),
                title=item.get("title", ""),
                company=company,
                location=item.get("formattedLocation") or item.get("location") or "",
                description=description,
                url=url,
                portal="linkedin",
                posted_at=_parse_date(item.get("listedAt") or item.get("createdAt")),
                remote="remote" in _text(item.get("formattedLocation")).lower(),
            )
        )
    return results


def fetch_indeed(client: httpx.Client, query: str, location: str, limit: int = 20) -> list[dict[str, Any]]:
    if not settings.indeed_publisher_id:
        raise RuntimeError("Indeed publisher id is not configured (INDEED_PUBLISHER_ID)")
    response = client.get(
        "https://api.indeed.com/ads/apisearch",
        params={
            "publisher": settings.indeed_publisher_id,
            "v": "2",
            "format": "json",
            "q": query,
            "l": location or "India",
            "co": (settings.indeed_country or "in").lower(),
            "limit": limit,
            "start": 0,
            "sort": "date",
            "latlong": "1",
            "userip": "127.0.0.1",
            "useragent": USER_AGENT,
        },
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    )
    response.raise_for_status()
    payload = response.json()
    results: list[dict[str, Any]] = []
    for item in payload.get("results", [])[:limit]:
        results.append(
            _job(
                external_id=str(item.get("jobkey") or item.get("url") or ""),
                title=item.get("jobtitle", ""),
                company=item.get("company", ""),
                location=item.get("formattedLocation") or item.get("city", ""),
                description=item.get("snippet", ""),
                url=item.get("url") or "",
                portal="indeed",
                posted_at=_parse_date(item.get("date")),
                remote="remote" in _text(item.get("jobtitle")).lower() or "remote" in _text(item.get("formattedLocation")).lower(),
            )
        )
    return results


PORTAL_FETCHERS = {
    "naukri": fetch_naukri,
    "linkedin": fetch_linkedin,
    "indeed": fetch_indeed,
}


# ---------------------------------------------------------------------------
# Assisted apply package
# ---------------------------------------------------------------------------


def _profile(db: Session, user: User) -> CandidateProfile:
    profile = db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()
    if not profile:
        profile = CandidateProfile(tenant_id=user.tenant_id, user_id=user.id)
        db.add(profile)
        db.flush()
    return profile


def _money(amount: int, currency: str) -> str:
    if not amount:
        return ""
    return f"{amount:,.0f} {currency}".strip()


def _field(label: str, value: Any, *, sensitive: bool = False, hint: str = "") -> dict[str, Any]:
    return {"label": label, "value": "" if value in (None, "") else str(value), "sensitive": sensitive, "hint": hint}


def build_apply_package(db: Session, user: User, job: Job, resume: Document | None = None, cover: Document | None = None) -> dict[str, Any]:
    portal_key = portal_for_job(job)
    portal = PORTALS.get(portal_key)
    profile = _profile(db, user)
    skills = [row.name for row in db.execute(select(CandidateSkill).where(CandidateSkill.user_id == user.id)).scalars().all()]
    experience = db.execute(select(CandidateExperience).where(CandidateExperience.user_id == user.id)).scalars().all()
    education = db.execute(select(CandidateEducation).where(CandidateEducation.user_id == user.id)).scalars().all()

    expected = ""
    if profile.desired_salary_min and profile.desired_salary_max:
        expected = f"{_money(profile.desired_salary_min, profile.currency)} – {_money(profile.desired_salary_max, profile.currency)}"
    elif profile.desired_salary_min:
        expected = f"{_money(profile.desired_salary_min, profile.currency)}+"

    fields = [
        _field("Full name", user.full_name),
        _field("Email", user.email),
        _field("Phone", profile.phone, hint="Add a phone number in your profile if this is blank."),
        _field("Current location", profile.location),
        _field("Current title", profile.current_title or profile.headline),
        _field("Total experience", f"{profile.years_experience:g} years" if profile.years_experience else ""),
        _field("Notice period", f"{profile.notice_period_days} days" if profile.notice_period_days else ""),
        _field("Expected compensation", expected, sensitive=True, hint="Confirm this before submitting; recruiters see it."),
        _field("Work authorisation", profile.country, sensitive=True, hint="State your actual work authorisation status yourself."),
        _field("LinkedIn", profile.linkedin),
        _field("GitHub", profile.github),
        _field("Portfolio", profile.portfolio),
        _field("Key skills", ", ".join(skills[:15])),
    ]

    apply_url = job.apply_url or job.source_url or ""
    if apply_url and not str(apply_url).startswith("http"):
        apply_url = ""
    if not apply_url and portal:
        apply_url = build_search_url(portal_key, job.title, job.location)

    steps = list(portal["apply_steps"]) if portal else [
        "Open the original posting using the link above.",
        "Upload the tailored resume and paste the cover letter.",
        "Answer every employer question yourself, then submit.",
        "Record the confirmation reference with “I submitted”.",
    ]
    notes = list(portal["apply_notes"]) if portal else [
        "This source has no authorized apply API, so JobPilot never drives the form for you.",
    ]
    if job.source_key in {"naukri", "linkedin", "indeed"}:
        notes.append("Portal accounts are personal: JobPilot never asks for or stores portal passwords.")

    return {
        "portal": portal_key,
        "portal_name": portal["name"] if portal else (job.source_key or "Original portal"),
        "portal_home": portal["home"] if portal else "",
        "login_url": portal["login_url"] if portal else "",
        "apply_url": apply_url,
        "search_url": build_search_url(portal_key, job.title, job.location) if portal else "",
        "job_title": job.title,
        "company": job.company,
        "location": job.location,
        "fields": fields,
        "steps": steps,
        "notes": notes,
        "checklist": steps,
        "skills": skills[:30],
        "experience": [
            {"title": row.title, "company": row.company, "start": row.start_date, "end": row.end_date or "Present", "summary": row.description}
            for row in experience[:6]
        ],
        "education": [
            {"degree": row.degree, "institution": row.institution, "year": row.end_year}
            for row in education[:4]
        ],
        "resume": resume.content if resume else "",
        "cover_letter": cover.content if cover else "",
        "requires_confirmation": True,
        "submission_model": "candidate_confirmed",
        "message": (
            f"{portal['name']} does not expose an authorized apply API to JobPilot. Everything is pre-filled; open "
            f"{portal['name']} and press submit yourself. JobPilot never drives third-party forms."
            if portal
            else "No authorized apply API exists for this source. The package is ready; open the original portal and "
            "press submit yourself. JobPilot never drives third-party forms."
        ),
    }
