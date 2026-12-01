from __future__ import annotations

from app.services import portals


class _Response:
    def __init__(self, payload):
        self._payload = payload

    def raise_for_status(self):
        return None

    def json(self):
        return self._payload


class _Client:
    def __init__(self, payload):
        self.payload = payload
        self.calls: list[dict] = []

    def get(self, url, params=None, headers=None):
        self.calls.append({"url": url, "params": params or {}, "headers": headers or {}})
        return _Response(self.payload)


def _job(client, candidate, payload):
    clipped = client.post("/api/v1/jobs/clip", json=payload, headers=candidate)
    assert clipped.status_code == 201, clipped.text
    return clipped.json()["job"]


def test_portal_capabilities_report_honest_configuration(client):
    response = client.get("/api/v1/jobs/portals", params={"q": "python developer", "location": "Chennai"})
    assert response.status_code == 200
    body = response.json()
    for key in ("naukri", "linkedin", "indeed"):
        portal = body["portals"][key]
        assert portal["name"]
        assert portal["search_url"]
        assert isinstance(portal["missing_credentials"], list)
        assert portal["apply_steps"]
    assert "python+developer" in body["portals"]["linkedin"]["search_url"]
    assert "Chennai" in body["portals"]["indeed"]["search_url"]


def test_portal_search_without_credentials_returns_deep_links_not_results(client, candidate, monkeypatch):
    for attr in ("naukri_app_id", "naukri_system_id", "linkedin_access_token", "indeed_publisher_id"):
        monkeypatch.setattr(portals.settings, attr, "")
    response = client.post("/api/v1/jobs/portals/search", json={"q": "react", "location": "Pune"}, headers=candidate)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["items"] == []
    assert set(body["portals"]) == {"naukri", "linkedin", "indeed"}
    for status in body["portals"].values():
        assert status["status"] == "not_configured"
        assert status["configured"] is False
        assert status["search_url"].startswith("https://")
        assert status["error"]


def test_naukri_fetcher_maps_partner_payload(monkeypatch):
    monkeypatch.setattr(portals.settings, "naukri_app_id", "app-id")
    monkeypatch.setattr(portals.settings, "naukri_system_id", "system-id")
    client = _Client(
        {
            "jobDetails": [
                {
                    "jobId": "12345",
                    "title": "Backend Engineer",
                    "companyName": "Acme",
                    "jobDescription": "<p>Build APIs with Python.</p>",
                    "tagsAndSkills": "Python, FastAPI, SQL",
                    "jobUrl": "/job-listings-backend-engineer-acme-12345",
                    "placeholders": [{"label": "Location", "value": "Bangalore"}],
                }
            ]
        }
    )
    jobs = portals.fetch_naukri(client, "backend", "Bangalore")
    assert len(jobs) == 1
    job = jobs[0]
    assert job["title"] == "Backend Engineer"
    assert job["company"] == "Acme"
    assert job["location"] == "Bangalore"
    assert job["apply_url"].startswith("https://www.naukri.com/")
    assert job["description"] == "Build APIs with Python."
    assert "Python" in job["required_skills"]
    call = client.calls[0]
    assert call["headers"]["appid"] == "app-id"
    assert call["headers"]["systemid"] == "system-id"
    assert call["params"]["keyword"] == "backend"


def test_linkedin_fetcher_maps_partner_payload(monkeypatch):
    monkeypatch.setattr(portals.settings, "linkedin_access_token", "token")
    client = _Client(
        {
            "elements": [
                {
                    "id": "urn:li:jobPosting:999",
                    "title": "Data Engineer",
                    "companyDetails": {"company": {"name": "Globex"}},
                    "formattedLocation": "Remote, India",
                    "description": {"text": "Build data pipelines."},
                    "listedAt": 1764547200000,
                }
            ]
        }
    )
    jobs = portals.fetch_linkedin(client, "data engineer", "India")
    assert len(jobs) == 1
    job = jobs[0]
    assert job["title"] == "Data Engineer"
    assert job["company"] == "Globex"
    assert job["remote_mode"] == "remote"
    assert job["apply_url"] == "https://www.linkedin.com/jobs/view/urn:li:jobPosting:999"
    assert client.calls[0]["headers"]["Authorization"] == "Bearer token"


def test_indeed_fetcher_maps_publisher_payload(monkeypatch):
    monkeypatch.setattr(portals.settings, "indeed_publisher_id", "publisher")
    client = _Client(
        {
            "results": [
                {
                    "jobkey": "abc123",
                    "jobtitle": "Platform Engineer",
                    "company": "Initech",
                    "formattedLocation": "Hyderabad",
                    "snippet": "Run Kubernetes platforms.",
                    "url": "https://in.indeed.com/viewjob?jk=abc123",
                    "date": "2026-11-20T10:00:00Z",
                }
            ]
        }
    )
    jobs = portals.fetch_indeed(client, "platform engineer", "Hyderabad")
    assert len(jobs) == 1
    job = jobs[0]
    assert job["company"] == "Initech"
    assert job["apply_url"].startswith("https://in.indeed.com/")
    assert job["posted_at"] is not None
    assert client.calls[0]["params"]["publisher"] == "publisher"


def test_portal_apply_package_and_confirmed_submission(client, candidate):
    job = _job(
        client,
        candidate,
        {
            "url": "https://in.indeed.com/viewjob?jk=apply-me-1",
            "title": "Senior Backend Engineer",
            "company": "Initech",
            "location": "Bengaluru",
            "description": "Design and ship Python services on Kubernetes with PostgreSQL and observability.",
        },
    )
    assert job["source_key"] == "clipped"

    prepared = client.post("/api/v1/applications", json={"job_id": job["id"]}, headers=candidate)
    assert prepared.status_code == 201, prepared.text
    application = prepared.json()["application"]
    assert application["status"] == "Pending Approval"

    approved = client.post(f"/api/v1/applications/{application['id']}/approve", json={"approve": True, "note": "Reviewed"}, headers=candidate)
    assert approved.status_code == 200, approved.text

    package = client.get(f"/api/v1/applications/{application['id']}/portal-package", headers=candidate)
    assert package.status_code == 200, package.text
    body = package.json()
    assert body["portal"] == "indeed"
    assert body["portal_name"] == "Indeed"
    assert body["apply_url"] == "https://in.indeed.com/viewjob?jk=apply-me-1"
    assert body["resume"]
    assert body["cover_letter"]
    assert body["requires_confirmation"] is True
    labels = {field["label"]: field for field in body["fields"]}
    assert labels["Email"]["value"] == "candidate@jobpilot.ai"
    assert labels["Expected compensation"]["sensitive"] is True

    submitted = client.post(f"/api/v1/applications/{application['id']}/submit", json={"proof_note": "Opened Indeed"}, headers=candidate)
    assert submitted.status_code == 200, submitted.text
    result = submitted.json()
    assert result["submitted"] is False
    assert result["mode"] == "manual_required"
    assert result["package"]["portal"] == "indeed"
    assert result["package"]["original_url"] == body["apply_url"]

    confirmed = client.post(f"/api/v1/applications/{application['id']}/mark-submitted", json={"proof_note": "Indeed confirmation ref ABC-123"}, headers=candidate)
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["submitted"] is True
    detail = client.get(f"/api/v1/applications/{application['id']}", headers=candidate).json()
    assert detail["status"] == "Submitted"
    assert detail["submitted_at"]
