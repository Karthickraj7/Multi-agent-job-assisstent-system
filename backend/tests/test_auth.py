from __future__ import annotations

import uuid

from .conftest import login


def test_health(client):
    live = client.get("/health/live")
    assert live.status_code == 200
    assert live.json()["status"] == "ok"
    ready = client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["database"] == "live"


def test_seeded_public_surface(client):
    plans = client.get("/api/v1/public/plans")
    assert plans.status_code == 200
    assert {p["code"] for p in plans.json()} >= {"free", "basic", "pro", "premium"}
    jobs = client.get("/api/v1/public/jobs?page_size=5")
    assert jobs.status_code == 200
    assert jobs.json()["total"] >= 10
    sources = client.get("/api/v1/public/sources")
    assert sources.status_code == 200
    statuses = {s["status"] for s in sources.json()}
    assert statuses <= {"live", "degraded", "not_configured", "manual_only", "unavailable"}


def test_register_login_refresh_and_logout(client):
    email = f"user-{uuid.uuid4().hex[:8]}@example.com"
    registered = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "StrongPass1", "full_name": "Test User", "role": "candidate", "accept_terms": True},
    )
    assert registered.status_code == 201, registered.text
    assert registered.json()["user"]["email"] == email
    assert client.cookies.get("access_token")
    assert client.cookies.get("csrf_token")

    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["role"] == "candidate"

    refreshed = client.post("/api/v1/auth/refresh")
    assert refreshed.status_code == 200
    assert refreshed.json()["csrf_token"]

    logged_out = client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": client.cookies.get("csrf_token")})
    assert logged_out.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401


def test_login_rejects_bad_password(client):
    response = client.post("/api/v1/auth/login", json={"email": "candidate@jobpilot.ai", "password": "wrong-password"})
    assert response.status_code == 401


def test_csrf_required_for_cookie_writes(client):
    login(client, "candidate@jobpilot.ai", "Candidate@12345")
    jobs = client.get("/api/v1/public/jobs?page_size=1").json()["items"]
    response = client.post(f"/api/v1/jobs/{jobs[0]['id']}/save")
    assert response.status_code == 403
    assert "CSRF" in response.json()["title"]
    client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": client.cookies.get("csrf_token")})


def test_candidate_cannot_use_admin_routes(client, candidate):
    response = client.get("/api/v1/admin/overview")
    assert response.status_code == 403


def test_employer_cannot_use_admin_routes(client, employer):
    response = client.get("/api/v1/admin/overview")
    assert response.status_code == 403


def test_admin_can_read_overview_and_audit_chain(client, admin):
    overview = client.get("/api/v1/admin/overview")
    assert overview.status_code == 200
    assert overview.json()["users"] >= 4
    chain = client.get("/api/v1/admin/audit-logs/verify")
    assert chain.status_code == 200
    assert chain.json()["intact"] is True
