from __future__ import annotations

import uuid


def _job(client, query: str, company: str | None = None) -> dict:
    items = client.get(f"/api/v1/public/jobs?q={query}&page_size=10").json()["items"]
    if company:
        return next(j for j in items if j["company"] == company)
    return items[0]


def test_full_manual_application_flow_external(client, candidate):
    job = _job(client, "Senior Full Stack Engineer", "TechNova")
    prepared = client.post("/api/v1/applications", json={"job_id": job["id"]}, headers=candidate)
    assert prepared.status_code == 201, prepared.text
    application = prepared.json()["application"]
    assert application["status"] == "Pending Approval"
    assert application["documents"]["resume"]
    assert application["documents"]["cover_letter"]

    approved = client.post(f"/api/v1/applications/{application['id']}/approve", json={"approve": True, "note": "Reviewed every claim"}, headers=candidate)
    assert approved.status_code == 200, approved.text
    approval = approved.json()["approval"]
    assert len(approval["snapshot_hash"]) == 64
    assert approved.json()["application"]["status"] == "Approved"

    submitted = client.post(f"/api/v1/applications/{application['id']}/submit", json={"proof_note": "Opened portal"}, headers=candidate)
    assert submitted.status_code == 200, submitted.text
    body = submitted.json()
    assert body["submitted"] is False
    assert body["mode"] == "manual_required"
    assert body["package"]["original_url"]
    assert "never drives third-party forms" in body["message"]


def test_internal_employer_job_submits_in_platform(client, candidate):
    from .conftest import login

    employer_headers = login(client, "employer@jobpilot.ai", "Employer@12345")
    created = client.post(
        "/api/v1/employer/jobs",
        json={
            "title": f"In-Platform Role {uuid.uuid4().hex[:6]}",
            "description": "An internal role created by the employer to verify that in-platform submission works end to end without third-party portals.",
            "required_skills": ["Python"],
        },
        headers=employer_headers,
    )
    assert created.status_code == 201, created.text
    job_id = created.json()["id"]
    client.post("/api/v1/auth/logout", headers=employer_headers)

    prepared = client.post("/api/v1/applications", json={"job_id": job_id}, headers=candidate)
    assert prepared.status_code == 201, prepared.text
    application = prepared.json()["application"]
    assert application["status"] == "Pending Approval"
    approved = client.post(f"/api/v1/applications/{application['id']}/approve", json={"approve": True}, headers=candidate)
    assert approved.status_code == 200
    submitted = client.post(f"/api/v1/applications/{application['id']}/submit", json={"proof_note": "In-platform"}, headers=candidate)
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["submitted"] is True
    assert submitted.json()["mode"] == "internal"


def test_submission_blocked_without_approval(client, candidate):
    job = _job(client, "Frontend Engineer", "CloudSprint")
    prepared = client.post("/api/v1/applications", json={"job_id": job["id"]}, headers=candidate)
    assert prepared.status_code == 201
    application_id = prepared.json()["application"]["id"]
    blocked = client.post(f"/api/v1/applications/{application_id}/submit", json={}, headers=candidate)
    assert blocked.status_code == 403
    assert "approval" in blocked.json()["detail"].lower()


def test_approval_snapshot_invalidated_by_document_change(client, candidate):
    job = _job(client, "Backend Engineer", "FinLayer")
    prepared = client.post("/api/v1/applications", json={"job_id": job["id"]}, headers=candidate)
    assert prepared.status_code == 201, prepared.text
    application = prepared.json()["application"]
    resume_id = application["documents"]["resume"]["id"]
    approved = client.post(f"/api/v1/applications/{application['id']}/approve", json={"approve": True}, headers=candidate)
    assert approved.status_code == 200

    document = client.get(f"/api/v1/documents/{resume_id}").json()
    edited = client.put(f"/api/v1/documents/{resume_id}", json={"content": document["content"] + "\nPython"}, headers=candidate)
    assert edited.status_code == 200
    assert edited.json()["saved"] is True

    blocked = client.post(f"/api/v1/applications/{application['id']}/submit", json={}, headers=candidate)
    assert blocked.status_code == 403
    assert "approval" in blocked.json()["detail"].lower()


def test_illegal_state_transition_is_rejected(client, candidate):
    job = _job(client, "Product Designer", "Lumen Studio")
    prepared = client.post("/api/v1/applications", json={"job_id": job["id"]}, headers=candidate)
    assert prepared.status_code == 201
    application_id = prepared.json()["application"]["id"]
    response = client.patch(f"/api/v1/applications/{application_id}/status", json={"status": "Offer"}, headers=candidate)
    assert response.status_code == 400
    assert "Illegal transition" in response.json()["detail"]


def test_tenant_isolation_for_applications(client, candidate):
    job = _job(client, "Senior Full Stack Engineer", "TechNova")
    created = client.post("/api/v1/applications", json={"job_id": job["id"]}, headers=candidate)
    application_id = created.json()["application"]["id"]
    client.post("/api/v1/auth/logout", headers=candidate)
    from .conftest import login

    employer_headers = login(client, "employer@jobpilot.ai", "Employer@12345")
    forbidden = client.get(f"/api/v1/applications/{application_id}", headers=employer_headers)
    assert forbidden.status_code == 404
    client.post("/api/v1/auth/logout", headers=employer_headers)


def test_kanban_and_timeline(client, candidate):
    board = client.get("/api/v1/applications/kanban")
    assert board.status_code == 200
    assert "Pending Approval" in board.json()["columns"]
    apps = client.get("/api/v1/applications").json()
    assert apps
    timeline = client.get(f"/api/v1/applications/{apps[0]['id']}/timeline")
    assert timeline.status_code == 200
    assert isinstance(timeline.json(), list)


def test_auto_apply_requires_enablement_and_consent(client, candidate):
    disabled = client.post("/api/v1/applications/auto-apply/run", json={"limit": 1}, headers=candidate)
    assert disabled.status_code == 400
    assert "disabled" in disabled.json()["detail"].lower()

    auto_without_approval = client.put(
        "/api/v1/applications/auto-apply/settings",
        json={"mode": "auto", "enabled": True, "auto_approve": False, "dry_run": True, "min_match": 0},
        headers=candidate,
    )
    assert auto_without_approval.status_code == 400
    assert "auto-approval" in auto_without_approval.json()["detail"].lower()


def test_auto_apply_semi_dry_run_and_pause(client, candidate):
    settings = client.put(
        "/api/v1/applications/auto-apply/settings",
        json={
            "mode": "semi",
            "enabled": True,
            "auto_approve": False,
            "dry_run": True,
            "min_match": 0,
            "max_per_day": 5,
            "max_per_week": 20,
            "require_low_fraud": True,
            "consent": True,
        },
        headers=candidate,
    )
    assert settings.status_code == 200, settings.text
    assert settings.json()["consent_at"]

    run = client.post("/api/v1/applications/auto-apply/run", json={"limit": 3, "dry_run": True}, headers=candidate)
    assert run.status_code == 200, run.text
    body = run.json()
    assert body["status"] == "completed"
    assert body["stats"]["dry_run"] is True
    assert body["stats"]["mode"] == "semi"
    assert isinstance(body["log"], list)

    runs = client.get("/api/v1/applications/auto-apply/runs")
    assert runs.status_code == 200
    assert runs.json()

    paused = client.post("/api/v1/applications/auto-apply/pause", headers=candidate)
    assert paused.status_code == 200
    assert paused.json()["enabled"] is False


def test_auto_apply_never_submits_high_fraud(client, candidate):
    settings = client.put(
        "/api/v1/applications/auto-apply/settings",
        json={
            "mode": "semi",
            "enabled": True,
            "dry_run": False,
            "min_match": 0,
            "max_per_day": 50,
            "max_per_week": 200,
            "require_low_fraud": True,
            "consent": True,
        },
        headers=candidate,
    )
    assert settings.status_code == 200
    scam = _job(client, "Data Entry", "QuickCash Global")
    run = client.post("/api/v1/applications/auto-apply/run", json={"job_ids": [scam["id"]], "limit": 1, "dry_run": False}, headers=candidate)
    assert run.status_code == 200, run.text
    log = run.json()["log"]
    assert log and log[0]["action"] == "skipped"
    assert "Fraud" in log[0]["reason"] or "fraud" in log[0]["reason"]
    client.post("/api/v1/applications/auto-apply/pause", headers=candidate)
