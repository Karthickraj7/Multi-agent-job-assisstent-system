from __future__ import annotations

import uuid


def test_employer_can_update_company(client, employer):
    response = client.put(
        "/api/v1/employer/company",
        json={"name": "Northstar Labs", "domain": "northstarlabs.example", "website": "https://northstarlabs.example", "description": "Workflow automation for climate teams."},
        headers=employer,
    )
    assert response.status_code == 200
    company = client.get("/api/v1/employer/company")
    assert company.status_code == 200
    assert company.json()["verification_status"] in {"verified", "unverified", "pending"}


def test_employer_posts_job_and_receives_application(client, employer, candidate):
    title = f"Staff Platform Engineer {uuid.uuid4().hex[:6]}"
    created = client.post(
        "/api/v1/employer/jobs",
        json={
            "title": title,
            "description": "We are hiring a Staff Platform Engineer to own Kubernetes, Terraform and reliable delivery for our climate workflow platform. You will lead technical design and mentor engineers.",
            "location": "Remote, India",
            "remote_mode": "remote",
            "required_skills": ["Kubernetes", "Terraform", "AWS"],
            "preferred_skills": ["Python", "Docker"],
            "min_experience": 6,
            "salary_min": 3000000,
            "salary_max": 4800000,
            "expires_in_days": 30,
        },
        headers=employer,
    )
    assert created.status_code == 201, created.text
    job_id = created.json()["id"]
    assert created.json()["submission_mode"] == "internal"

    jobs = client.get("/api/v1/employer/jobs", headers=employer)
    assert jobs.status_code == 200
    assert any(j["id"] == job_id for j in jobs.json())

    prepared = client.post("/api/v1/applications", json={"job_id": job_id}, headers=candidate)
    assert prepared.status_code == 201, prepared.text
    application = prepared.json()["application"]
    approved = client.post(f"/api/v1/applications/{application['id']}/approve", json={"approve": True}, headers=candidate)
    assert approved.status_code == 200
    submitted = client.post(f"/api/v1/applications/{application['id']}/submit", json={}, headers=candidate)
    assert submitted.status_code == 200
    assert submitted.json()["submitted"] is True

    inbox = client.get("/api/v1/employer/applications", headers=employer)
    assert inbox.status_code == 200
    row = next(a for a in inbox.json() if a["job_id"] == job_id)
    assert row["candidate_name"]
    detail = client.get(f"/api/v1/employer/applications/{row['id']}", headers=employer)
    assert detail.status_code == 200
    assert detail.json()["events"]

    decision = client.patch(f"/api/v1/employer/applications/{row['id']}/decision", json={"decision": "shortlist", "note": "Strong platform background"}, headers=employer)
    assert decision.status_code == 200, decision.text
    assert decision.json()["status"] == "Interview"


def test_employer_never_sees_unsubmitted_preparation(client, employer, candidate):
    """Preparation is candidate-private until the candidate submits."""
    created = client.post(
        "/api/v1/employer/jobs",
        json={
            "title": f"Private Draft Role {uuid.uuid4().hex[:6]}",
            "description": "A role used to prove that unsubmitted application packages never reach the employer inbox or receipt view.",
            "required_skills": ["Python"],
        },
        headers=employer,
    )
    assert created.status_code == 201, created.text
    job_id = created.json()["id"]

    prepared = client.post("/api/v1/applications", json={"job_id": job_id}, headers=candidate)
    assert prepared.status_code == 201, prepared.text
    application_id = prepared.json()["application"]["id"]

    inbox = client.get("/api/v1/employer/applications", headers=employer).json()
    assert all(row["job_id"] != job_id for row in inbox)
    hidden = client.get(f"/api/v1/employer/applications/{application_id}", headers=employer)
    assert hidden.status_code == 404

    assert client.post(f"/api/v1/applications/{application_id}/approve", json={"approve": True}, headers=candidate).status_code == 200
    assert client.post(f"/api/v1/applications/{application_id}/submit", json={}, headers=candidate).status_code == 200

    inbox = client.get("/api/v1/employer/applications", headers=employer).json()
    row = next(item for item in inbox if item["job_id"] == job_id)
    assert row["status"] == "Submitted"

    rejected = client.patch(f"/api/v1/employer/applications/{row['id']}/decision", json={"decision": "reject"}, headers=employer)
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "Rejected"

    again = client.patch(f"/api/v1/employer/applications/{row['id']}/decision", json={"decision": "shortlist"}, headers=employer)
    assert again.status_code == 409


def test_seeded_demo_application_is_a_real_submission(client, employer):
    inbox = client.get("/api/v1/employer/applications", headers=employer).json()
    demo = next(row for row in inbox if row["job_title"] == "Senior Python Engineer")
    assert demo["status"] == "Submitted"
    assert demo["submitted_at"]
    detail = client.get(f"/api/v1/employer/applications/{demo['id']}", headers=employer).json()
    assert detail["events"][-1]["to"] == "Submitted"


def test_employer_cannot_post_duplicate_or_invalid_salary(client, employer):
    payload = {
        "title": f"Duplicate Role {uuid.uuid4().hex[:6]}",
        "description": "This is a sufficiently detailed description for a valid test job posting that should be accepted once and rejected when duplicated.",
        "required_skills": ["Python"],
    }
    first = client.post("/api/v1/employer/jobs", json=payload, headers=employer)
    assert first.status_code == 201
    second = client.post("/api/v1/employer/jobs", json=payload, headers=employer)
    assert second.status_code == 409

    bad_salary = client.post("/api/v1/employer/jobs", json={**payload, "title": f"Bad Salary {uuid.uuid4().hex[:6]}", "salary_min": 900, "salary_max": 100}, headers=employer)
    assert bad_salary.status_code == 400


def test_employer_job_posting_assistant_flags_language(client, employer):
    response = client.post("/api/v1/agents/run", json={"agent": "recruiter_job_posting", "payload": {"title": "Rockstar Ninja Engineer"}}, headers=employer)
    assert response.status_code == 200
    output = response.json()["output"]
    assert output["draft"]
    assert output["inclusive_language_flags"]
