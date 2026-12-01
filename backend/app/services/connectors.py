from __future__ import annotations

import hashlib
import html
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote_plus

import httpx
from bs4 import BeautifulSoup
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Job, JobSource, utcnow
from ..seed import PLATFORM_TENANT
from .portals import PORTAL_FETCHERS, PORTALS, build_search_url, portal_credentials


USER_AGENT = "JobPilotAI/1.0 (+https://jobpilot.local/bot; contact=ops@jobpilot.local)"


@dataclass
class ConnectorResult:
    source: str
    status: str
    jobs: list[dict[str, Any]] = field(default_factory=list)
    latency_ms: int = 0
    error: str = ""
    manual_links: list[dict[str, str]] = field(default_factory=list)


def _text(value: Any) -> str:
    return re.sub(r"\s+", " ", html.unescape(str(value or ""))).strip()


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
        for fmt in ("%a, %d %b %Y %H:%M:%S %z", "%Y-%m-%d", "%d %b %Y"):
            try:
                parsed = datetime.strptime(str(value), fmt)
                if parsed.tzinfo:
                    parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
                return parsed
            except Exception:
                continue
    return None


def fingerprint(company: str, title: str, location: str, description: str) -> str:
    def norm(v: str) -> str:
        return re.sub(r"[^a-z0-9]+", "", (v or "").lower())[:180]
    # Simhash-lite: token shingles reduce sensitivity to formatting while preserving content.
    tokens = re.findall(r"[a-z0-9]+", (description or "").lower())[:240]
    shingles = [" ".join(tokens[i : i + 4]) for i in range(max(0, len(tokens) - 3))]
    desc = hashlib.sha256("|".join(shingles).encode()).hexdigest()[:16]
    return hashlib.sha256(f"{norm(company)}|{norm(title)}|{norm(location)}|{desc}".encode()).hexdigest()


def build_manual_links(source: JobSource, q: str, location: str) -> list[dict[str, str]]:
    if source.key in PORTALS:
        url = build_search_url(source.key, q, location)
    elif source.search_url:
        url = source.search_url.replace("{q}", quote_plus(q or "software engineer")).replace("{location}", quote_plus(location or "India"))
    else:
        return []
    return [{"source": source.key, "name": source.name, "url": url, "status": source.status, "attribution": source.attribution}]


def _fetch_remoteok(client: httpx.Client, query: str) -> list[dict[str, Any]]:
    response = client.get("https://remoteok.com/api", headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    response.raise_for_status()
    payload = response.json()
    results = []
    terms = [t for t in re.findall(r"[a-z0-9]+", query.lower()) if len(t) > 2]
    for item in payload[1:] if isinstance(payload, list) else []:
        title = _text(item.get("position") or item.get("title"))
        company = _text(item.get("company"))
        tags = [_text(t) for t in item.get("tags", []) if t]
        haystack = f"{title} {company} {' '.join(tags)}".lower()
        if terms and not any(t in haystack for t in terms):
            continue
        results.append(
            {
                "external_id": str(item.get("id") or item.get("slug") or ""),
                "title": title,
                "company": company,
                "location": _text(item.get("location")) or "Remote",
                "country": "",
                "remote_mode": "remote",
                "employment_type": "full_time",
                "seniority": "senior" if "senior" in title.lower() else "mid",
                "description": BeautifulSoup(_text(item.get("description")), "html.parser").get_text(" ", strip=True)[:12000],
                "salary_min": int(item.get("salary_min") or 0),
                "salary_max": int(item.get("salary_max") or 0),
                "currency": "USD" if item.get("salary_min") else "",
                "posted_at": _parse_date(item.get("date")),
                "apply_url": item.get("apply_url") or item.get("url") or "https://remoteok.com",
                "source_url": item.get("url") or "https://remoteok.com",
                "required_skills": tags[:12],
                "preferred_skills": [],
                "submission_mode": "external",
                "raw": {"source": "remoteok"},
            }
        )
    return results


def _fetch_arbeitnow(client: httpx.Client, query: str) -> list[dict[str, Any]]:
    response = client.get("https://www.arbeitnow.com/api/job-board-api", headers={"User-Agent": USER_AGENT})
    response.raise_for_status()
    payload = response.json()
    terms = [t for t in re.findall(r"[a-z0-9]+", query.lower()) if len(t) > 2]
    results = []
    for item in payload.get("data", []):
        title = _text(item.get("title"))
        haystack = f"{title} {item.get('description', '')} {' '.join(item.get('tags', []))}".lower()
        if terms and not any(t in haystack for t in terms):
            continue
        tags = [_text(t) for t in item.get("tags", []) if t]
        results.append(
            {
                "external_id": str(item.get("slug") or item.get("url") or ""),
                "title": title,
                "company": _text(item.get("company_name")),
                "location": _text(item.get("location")) or "Remote",
                "country": _text(item.get("location")),
                "remote_mode": "remote" if item.get("remote") else "onsite",
                "employment_type": "full_time",
                "seniority": "senior" if "senior" in title.lower() else "mid",
                "description": BeautifulSoup(_text(item.get("description")), "html.parser").get_text(" ", strip=True)[:12000],
                "salary_min": 0,
                "salary_max": 0,
                "currency": "",
                "posted_at": _parse_date(item.get("created_at")),
                "apply_url": item.get("url") or "https://www.arbeitnow.com",
                "source_url": item.get("url") or "https://www.arbeitnow.com",
                "required_skills": tags[:12],
                "preferred_skills": [],
                "submission_mode": "external",
                "raw": {"source": "arbeitnow"},
            }
        )
    return results


def _fetch_remotive(client: httpx.Client, query: str) -> list[dict[str, Any]]:
    response = client.get("https://remotive.com/api/remote-jobs", params={"limit": 80, "search": query or "software"}, headers={"User-Agent": USER_AGENT})
    response.raise_for_status()
    payload = response.json()
    results = []
    for item in payload.get("jobs", []):
        title = _text(item.get("title"))
        results.append(
            {
                "external_id": str(item.get("id") or item.get("url") or ""),
                "title": title,
                "company": _text(item.get("company_name")),
                "location": _text(item.get("candidate_required_location")) or "Remote",
                "country": "",
                "remote_mode": "remote",
                "employment_type": _text(item.get("job_type")).replace("-", "_") or "full_time",
                "seniority": "senior" if "senior" in title.lower() else "mid",
                "description": BeautifulSoup(_text(item.get("description")), "html.parser").get_text(" ", strip=True)[:12000],
                "salary_min": 0,
                "salary_max": 0,
                "currency": "",
                "posted_at": _parse_date(item.get("publication_date")),
                "apply_url": item.get("url") or "https://remotive.com",
                "source_url": item.get("url") or "https://remotive.com",
                "required_skills": [_text(t) for t in item.get("tags", []) if t][:12],
                "preferred_skills": [],
                "submission_mode": "external",
                "raw": {"source": "remotive"},
            }
        )
    return results


def _fetch_wwr(client: httpx.Client, query: str) -> list[dict[str, Any]]:
    response = client.get("https://weworkremotely.com/remote-jobs.rss", headers={"User-Agent": USER_AGENT})
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "xml")
    results = []
    terms = [t for t in re.findall(r"[a-z0-9]+", query.lower()) if len(t) > 2]
    for item in soup.find_all("item"):
        title = _text(item.title.text if item.title else "")
        description_html = item.find("description").text if item.find("description") else ""
        description = BeautifulSoup(description_html, "html.parser").get_text(" ", strip=True)
        haystack = f"{title} {description}".lower()
        if terms and not any(t in haystack for t in terms):
            continue
        results.append(
            {
                "external_id": _text(item.guid.text if item.guid else title)[:200],
                "title": title,
                "company": title.split(":")[0].strip() if ":" in title else "We Work Remotely employer",
                "location": "Remote",
                "country": "",
                "remote_mode": "remote",
                "employment_type": "full_time",
                "seniority": "senior" if "senior" in title.lower() else "mid",
                "description": description[:12000],
                "salary_min": 0,
                "salary_max": 0,
                "currency": "",
                "posted_at": _parse_date(item.pubDate.text if item.pubDate else ""),
                "apply_url": item.link.text if item.link else "https://weworkremotely.com",
                "source_url": item.link.text if item.link else "https://weworkremotely.com",
                "required_skills": [],
                "preferred_skills": [],
                "submission_mode": "external",
                "raw": {"source": "weworkremotely"},
            }
        )
    return results


def _fetch_adzuna(client: httpx.Client, query: str, location: str) -> list[dict[str, Any]]:
    if not settings.adzuna_app_id or not settings.adzuna_app_key:
        raise RuntimeError("Adzuna credentials are not configured")
    response = client.get(
        "https://api.adzuna.com/v1/api/jobs/in/search/1",
        params={"app_id": settings.adzuna_app_id, "app_key": settings.adzuna_app_key, "what": query, "where": location, "results_per_page": 30},
        headers={"User-Agent": USER_AGENT},
    )
    response.raise_for_status()
    results = []
    for item in response.json().get("results", []):
        results.append(
            {
                "external_id": str(item.get("id") or ""),
                "title": _text(item.get("title")),
                "company": _text((item.get("company") or {}).get("display_name")),
                "location": _text((item.get("location") or {}).get("display_name")),
                "country": "India",
                "remote_mode": "remote" if "remote" in _text(item.get("title")).lower() else "onsite",
                "employment_type": _text(item.get("contract_time")).replace(" ", "_") or "full_time",
                "seniority": "senior" if "senior" in _text(item.get("title")).lower() else "mid",
                "description": _text(item.get("description"))[:12000],
                "salary_min": int(item.get("salary_min") or 0),
                "salary_max": int(item.get("salary_max") or 0),
                "currency": "INR",
                "posted_at": _parse_date(item.get("created")),
                "apply_url": item.get("redirect_url") or "https://www.adzuna.com",
                "source_url": item.get("redirect_url") or "https://www.adzuna.com",
                "required_skills": [],
                "preferred_skills": [],
                "submission_mode": "external",
                "raw": {"source": "adzuna"},
            }
        )
    return results


def _fetch_jooble(client: httpx.Client, query: str, location: str) -> list[dict[str, Any]]:
    if not settings.jooble_api_key:
        raise RuntimeError("Jooble API key is not configured")
    response = client.post(f"https://jooble.org/api/{settings.jooble_api_key}", json={"keywords": query, "location": location}, headers={"User-Agent": USER_AGENT})
    response.raise_for_status()
    results = []
    for item in response.json().get("jobs", []):
        results.append(
            {
                "external_id": str(item.get("id") or ""),
                "title": _text(item.get("title")),
                "company": _text(item.get("company")),
                "location": _text(item.get("location")),
                "country": "India",
                "remote_mode": "remote" if "remote" in _text(item.get("location")).lower() else "onsite",
                "employment_type": _text(item.get("type")).replace(" ", "_") or "full_time",
                "seniority": "senior" if "senior" in _text(item.get("title")).lower() else "mid",
                "description": _text(item.get("snippet"))[:12000],
                "salary_min": 0,
                "salary_max": 0,
                "currency": "",
                "posted_at": _parse_date(item.get("updated")),
                "apply_url": item.get("link") or "https://jooble.org",
                "source_url": item.get("link") or "https://jooble.org",
                "required_skills": [],
                "preferred_skills": [],
                "submission_mode": "external",
                "raw": {"source": "jooble"},
            }
        )
    return results


FETCHERS = {
    "remoteok": _fetch_remoteok,
    "arbeitnow": _fetch_arbeitnow,
    "remotive": _fetch_remotive,
    "weworkremotely": _fetch_wwr,
    "adzuna": _fetch_adzuna,
    "jooble": _fetch_jooble,
    **PORTAL_FETCHERS,
}


def fetch_source(source: JobSource, query: str, location: str, limit: int = 20) -> ConnectorResult:
    started = datetime.now(timezone.utc)
    if source.kill_switch:
        return ConnectorResult(source=source.key, status="unavailable", error="Kill switch is on")
    fetcher = FETCHERS.get(source.key)
    if not fetcher:
        return ConnectorResult(source=source.key, status=source.status, manual_links=build_manual_links(source, query, location), error="Manual-only or unsupported source")
    if source.key == "adzuna" and not (settings.adzuna_app_id and settings.adzuna_app_key):
        return ConnectorResult(source=source.key, status="not_configured", error="Add ADZUNA_APP_ID and ADZUNA_APP_KEY", manual_links=build_manual_links(source, query, location))
    if source.key == "jooble" and not settings.jooble_api_key:
        return ConnectorResult(source=source.key, status="not_configured", error="Add JOOBLE_API_KEY", manual_links=build_manual_links(source, query, location))
    if source.key in PORTALS:
        configured, missing = portal_credentials(source.key)
        if not configured:
            return ConnectorResult(
                source=source.key,
                status="not_configured",
                error=f"Add {', '.join(missing)} to search {PORTALS[source.key]['name']} directly. A deep link is provided meanwhile.",
                manual_links=build_manual_links(source, query, location),
            )
    try:
        with httpx.Client(timeout=httpx.Timeout(8.0, connect=5.0), follow_redirects=True) as client:
            if source.key in {"adzuna", "jooble", "naukri", "linkedin", "indeed"}:
                jobs = fetcher(client, query, location)
            else:
                jobs = fetcher(client, query)
        jobs = jobs[:limit]
        latency = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
        return ConnectorResult(source=source.key, status="live", jobs=jobs, latency_ms=latency)
    except Exception as exc:
        latency = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
        return ConnectorResult(source=source.key, status="degraded", latency_ms=latency, error=str(exc)[:300], manual_links=build_manual_links(source, query, location))


def persist_jobs(db: Session, result: ConnectorResult) -> list[Job]:
    source = db.execute(select(JobSource).where(JobSource.key == result.source)).scalar_one_or_none()
    if not source:
        return []
    saved: list[Job] = []
    for item in result.jobs:
        title = item.get("title") or "Untitled role"
        company = item.get("company") or "Unknown company"
        description = item.get("description") or ""
        fp = fingerprint(company, title, item.get("location", ""), description)
        existing = None
        if item.get("external_id"):
            existing = db.execute(select(Job).where(Job.source_key == result.source, Job.external_id == str(item["external_id"]))).scalar_one_or_none()
        if not existing:
            existing = db.execute(select(Job).where(Job.fingerprint == fp, Job.status == "open")).scalar_one_or_none()
        if existing:
            existing.freshness_score = 1.0
            existing.updated_at = utcnow()
            saved.append(existing)
            continue
        job = Job(
            tenant_id=PLATFORM_TENANT,
            source_id=source.id,
            source_key=result.source,
            external_id=str(item.get("external_id") or "")[:200],
            title=title[:260],
            company=company[:240],
            company_domain=item.get("company_domain", ""),
            location=(item.get("location") or "Remote")[:220],
            country=item.get("country", ""),
            remote_mode=item.get("remote_mode", "onsite"),
            employment_type=item.get("employment_type", "full_time"),
            seniority=item.get("seniority", "mid"),
            description=description,
            salary_min=int(item.get("salary_min") or 0),
            salary_max=int(item.get("salary_max") or 0),
            currency=item.get("currency", ""),
            posted_at=item.get("posted_at"),
            apply_url=item.get("apply_url", ""),
            source_url=item.get("source_url", ""),
            fingerprint=fp,
            is_demo=False,
            required_skills=item.get("required_skills", []),
            preferred_skills=item.get("preferred_skills", []),
            submission_mode=item.get("submission_mode", "external"),
            quality_score=78,
            freshness_score=1.0,
            raw_payload={"connector": result.source, "fetched_at": utcnow().isoformat()},
        )
        db.add(job)
        saved.append(job)
    source.last_success_at = utcnow() if result.status == "live" else source.last_success_at
    source.status = result.status
    source.p95_latency_ms = result.latency_ms
    source.quota_used += 1
    db.commit()
    return saved


def run_live_search(db: Session, query: str, location: str, source_keys: list[str] | None = None, limit_per_source: int = 15) -> tuple[list[Job], dict[str, dict[str, Any]]]:
    sources = db.execute(select(JobSource).where(JobSource.access_tier.in_(["live", "portal"]), JobSource.kill_switch.is_(False))).scalars().all()
    if source_keys:
        sources = [s for s in sources if s.key in source_keys]
    all_jobs: list[Job] = []
    statuses: dict[str, dict[str, Any]] = {}
    for source in sources:
        result = fetch_source(source, query, location, limit_per_source)
        jobs = persist_jobs(db, result) if result.jobs else []
        all_jobs.extend(jobs)
        statuses[source.key] = {
            "status": result.status,
            "latency_ms": result.latency_ms,
            "count": len(jobs),
            "error": result.error,
            "manual_links": result.manual_links,
            "name": source.name,
            "attribution": source.attribution,
        }
    return all_jobs, statuses


def run_portal_search(db: Session, query: str, location: str, source_keys: list[str] | None = None, limit_per_source: int = 15) -> tuple[list[Job], dict[str, dict[str, Any]]]:
    """Search Naukri, LinkedIn and Indeed through their partner APIs.

    Without credentials the portal reports ``not_configured`` and returns the
    attributed search deep link. No page is scraped and no result is invented.
    """
    keys = [key for key in (source_keys or list(PORTALS)) if key in PORTALS]
    sources = db.execute(select(JobSource).where(JobSource.key.in_(keys))).scalars().all()
    by_key = {source.key: source for source in sources}
    all_jobs: list[Job] = []
    statuses: dict[str, dict[str, Any]] = {}
    for key in keys:
        source = by_key.get(key)
        if not source:
            statuses[key] = {
                "status": "not_configured",
                "count": 0,
                "error": "Portal source row is missing; restart the API to reseed sources.",
                "search_url": build_search_url(key, query, location),
                "name": PORTALS[key]["name"],
                "configured": portal_credentials(key)[0],
            }
            continue
        result = fetch_source(source, query, location, limit_per_source)
        jobs = persist_jobs(db, result) if result.jobs else []
        all_jobs.extend(jobs)
        statuses[key] = {
            "status": result.status,
            "latency_ms": result.latency_ms,
            "count": len(jobs),
            "error": result.error,
            "search_url": build_search_url(key, query, location),
            "name": source.name,
            "attribution": source.attribution,
            "configured": portal_credentials(key)[0],
            "quota_used": source.quota_used,
            "quota_limit": source.quota_limit,
        }
    return all_jobs, statuses


def source_status(db: Session) -> list[dict[str, Any]]:
    sources = db.execute(select(JobSource).order_by(JobSource.name)).scalars().all()
    return [
        {
            "key": s.key,
            "name": s.name,
            "access_tier": s.access_tier,
            "status": s.status,
            "last_success_at": s.last_success_at,
            "error_rate": s.error_rate,
            "p95_latency_ms": s.p95_latency_ms,
            "quota_used": s.quota_used,
            "quota_limit": s.quota_limit,
            "kill_switch": s.kill_switch,
            "attribution": s.attribution,
            "compliance": s.compliance,
        }
        for s in sources
    ]
