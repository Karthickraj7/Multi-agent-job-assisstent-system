from __future__ import annotations

from app.services.matching import match_candidate_to_job, normalize_skill


def test_normalize_skill_synonyms():
    assert normalize_skill("ReactJS") == "react"
    assert normalize_skill("postgres") == "postgresql"
    assert normalize_skill("K8s") == "kubernetes"


def test_job_search_accepts_explicit_nulls(client, candidate):
    """The UI may send null filters; they must mean "no filter", not a 422."""
    response = client.post(
        "/api/v1/jobs/search",
        json={
            "q": "",
            "location": "",
            "remote_mode": None,
            "employment_type": None,
            "seniority": None,
            "salary_min": None,
            "posted_within_days": None,
            "skills": None,
            "live": False,
            "page": 1,
            "page_size": 12,
        },
        headers=candidate,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["items"]
    assert body["total"] >= len(body["items"])


def test_matching_is_deterministic_and_evidence_backed(client, candidate):
    jobs = client.get("/api/v1/public/jobs?q=Senior Full Stack Engineer&page_size=1").json()["items"]
    job = jobs[0]
    first = client.get(f"/api/v1/jobs/{job['id']}", headers=candidate)
    second = client.get(f"/api/v1/jobs/{job['id']}", headers=candidate)
    assert first.status_code == 200
    assert first.json()["match"]["score"] == second.json()["match"]["score"]
    match = first.json()["match"]
    assert 0 <= match["score"] <= 100
    assert 0 <= match["confidence"] <= 100
    assert match["recommendation"] in {"Strongly Recommended", "Recommended", "Needs Review", "Not Recommended"}
    assert match["evidence"]["mandatory_skills"]
    assert match["scoring_version"] == "1.0.0"
    assert abs(sum(match["weights_snapshot"].values()) - 1.0) < 1e-9


def test_strong_match_scores_high_for_seeded_candidate(client, candidate):
    jobs = client.get("/api/v1/public/jobs?q=Senior Full Stack Engineer&page_size=1").json()["items"]
    match = client.get(f"/api/v1/jobs/{jobs[0]['id']}", headers=candidate).json()["match"]
    assert match["score"] >= 70
    confirmed = [s for s in match["evidence"]["mandatory_skills"] if s["status"] == "confirmed"]
    assert len(confirmed) >= 3


def test_intelligence_report_has_required_sections(client, candidate):
    job = client.get("/api/v1/public/jobs?q=Senior Full Stack Engineer&page_size=1").json()["items"][0]
    response = client.post(f"/api/v1/intelligence/jobs/{job['id']}/report", json={"depth": "deep"}, headers=candidate)
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    keys = {section["key"] for section in data["sections"]}
    expected = {
        "job_overview",
        "company_overview",
        "resume_compatibility",
        "mandatory_skills",
        "optional_skills",
        "experience",
        "education",
        "salary",
        "location",
        "work_mode",
        "reputation",
        "reviews",
        "career_growth",
        "skill_gap",
        "freshness",
        "duplicate",
        "fraud",
        "difficulty",
        "resume_improvements",
        "recommendation",
    }
    assert expected <= keys
    assert data["salary"]["status"] in {"available", "insufficient_data"}
    assert data["fraud"]["level"] in {"Low", "Elevated", "High", "Insufficient data"}
    assert data["thresholds"]["strongly_recommended"]["match"] == 80


def test_salary_insufficient_sample_is_honest(client, candidate):
    jobs = client.get("/api/v1/public/jobs?page_size=50").json()["items"]
    target = next((j for j in jobs if j["title"] == "DevOps Engineer"), None)
    assert target is not None
    salary = client.get(f"/api/v1/intelligence/jobs/{target['id']}/salary")
    assert salary.status_code == 200
    body = salary.json()
    assert body["status"] in {"available", "insufficient_data"}
    if body["status"] == "insufficient_data":
        assert body["market"] is None


def test_fraud_detection_flags_seeded_scam(client, candidate):
    jobs = client.get("/api/v1/public/jobs?q=Data Entry&page_size=5").json()["items"]
    scam = next(j for j in jobs if "QuickCash" in j["company"])
    fraud = client.get(f"/api/v1/intelligence/jobs/{scam['id']}/fraud")
    assert fraud.status_code == 200
    body = fraud.json()
    assert body["level"] == "High"
    assert len(body["signals"]) >= 2
    codes = {s["code"] for s in body["signals"]}
    assert "fee_requested" in codes
    assert body["checklist"]


def test_fraud_report_creates_admin_queue(client, candidate):
    jobs = client.get("/api/v1/public/jobs?q=Data Entry&page_size=5").json()["items"]
    scam = next(j for j in jobs if "QuickCash" in j["company"])
    response = client.post("/api/v1/intelligence/fraud/report", json={"job_id": scam["id"], "reason": "Requests an upfront fee and bank details."}, headers=candidate)
    assert response.status_code == 201
    assert response.json()["status"] == "open"
