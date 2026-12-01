from __future__ import annotations


def _job(client, title_query: str) -> dict:
    items = client.get(f"/api/v1/public/jobs?q={title_query}&page_size=5").json()["items"]
    return items[0]


def test_document_generation_is_truthfulness_gated(client, candidate):
    job = _job(client, "Senior Full Stack Engineer")
    response = client.post("/api/v1/documents/generate", json={"job_id": job["id"], "type": "resume"}, headers=candidate)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["status"] == "verified"
    assert body["claims"] is not None
    assert body["extra"]["verification"]["verdict"] in {"supported", "needs_review"}
    assert body["extra"]["ats"]["word_count"] > 0


def test_cover_letter_has_sources_or_is_honest(client, candidate):
    job = _job(client, "Senior Full Stack Engineer")
    response = client.post("/api/v1/documents/generate", json={"job_id": job["id"], "type": "cover_letter", "tone": "direct"}, headers=candidate)
    assert response.status_code == 201, response.text
    body = response.json()
    assert "cover" in body["title"].lower() or "cover" in body["type"]
    assert body["extra"]["word_count"] > 20


def test_truthfulness_blocks_fabrication(client, candidate):
    response = client.post(
        "/api/v1/documents/verify",
        json={"content": "I am an expert in Quantum Neurology and increased revenue by 987654% at FakeCompany."},
        headers=candidate,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["can_save"] is False
    assert body["unsupported_count"] >= 1


def test_document_edit_is_blocked_when_unsupported(client, candidate):
    job = _job(client, "Senior Full Stack Engineer")
    created = client.post("/api/v1/documents/generate", json={"job_id": job["id"], "type": "resume"}, headers=candidate).json()
    edited = client.put(
        f"/api/v1/documents/{created['id']}",
        json={"content": created["content"] + "\nI single-handedly grew revenue by 7654321% at Imaginary Corp."},
        headers=candidate,
    )
    assert edited.status_code == 200
    assert edited.json()["saved"] is False
    assert edited.json()["status"] == "blocked"


def test_truthfulness_ignores_target_role_line_and_accepts_job_context(client, candidate):
    job = _job(client, "Senior Full Stack Engineer")
    created = client.post("/api/v1/documents/generate", json={"job_id": job["id"], "type": "resume"}, headers=candidate).json()
    verified = client.post("/api/v1/documents/verify", json={"content": created["content"], "job_id": job["id"]}, headers=candidate)
    assert verified.status_code == 200
    body = verified.json()
    assert body["can_save"] is True, [c for c in body["claims"] if c["status"] == "unsupported"]
    assert body["verdict"] in {"supported", "needs_review"}
    assert all(c["status"] != "unsupported" for c in body["claims"])

    saved = client.put(f"/api/v1/documents/{created['id']}", json={"content": created["content"] + "\n"}, headers=candidate)
    assert saved.status_code == 200
    assert saved.json()["saved"] is True


def test_sensitive_application_question_is_not_auto_answered(client, candidate):
    job = _job(client, "Senior Full Stack Engineer")
    response = client.post("/api/v1/documents/generate", json={"job_id": job["id"], "type": "answer", "question": "What is your disability status?"}, headers=candidate)
    assert response.status_code == 200
    body = response.json()
    assert body["sensitive"] is True
    assert body["saved"] is False
    assert body["answer"] == ""


def test_document_download_pdf_and_docx(client, candidate):
    job = _job(client, "Senior Full Stack Engineer")
    created = client.post("/api/v1/documents/generate", json={"job_id": job["id"], "type": "resume"}, headers=candidate).json()
    pdf = client.get(f"/api/v1/documents/{created['id']}/download?format=pdf")
    assert pdf.status_code == 200
    assert pdf.content.startswith(b"%PDF")
    docx = client.get(f"/api/v1/documents/{created['id']}/download?format=docx")
    assert docx.status_code == 200
    assert docx.content.startswith(b"PK")
