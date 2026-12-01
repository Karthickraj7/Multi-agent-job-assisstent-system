from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest

TEMP_DB = Path(tempfile.gettempdir()) / "jobpilot_test.db"
if TEMP_DB.exists():
    TEMP_DB.unlink()

os.environ["DATABASE_URL"] = f"sqlite:///{TEMP_DB.as_posix()}"
os.environ["SECRET_KEY"] = "test-secret-key-for-pytest-only-32chars-min"
os.environ["DEMO_MODE"] = "true"
os.environ["ENVIRONMENT"] = "test"
os.environ["UPLOAD_DIR"] = str(Path(tempfile.gettempdir()) / "jobpilot_test_uploads")
# Keep the suite hermetic: never call a live AI provider during tests.
for key in ("GEMINI_API_KEY", "GROQ_API_KEY", "GROK_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"):
    os.environ[key] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


def login(client: TestClient, email: str, password: str) -> dict[str, str]:
    response = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    token = client.cookies.get("csrf_token")
    access = client.cookies.get("access_token")
    assert token and access
    # Bearer auth keeps fixtures independent even though TestClient shares one cookie jar.
    return {"Authorization": f"Bearer {access}", "X-CSRF-Token": token}


@pytest.fixture()
def candidate(client):
    headers = login(client, "candidate@jobpilot.ai", "Candidate@12345")
    yield headers
    client.post("/api/v1/auth/logout", headers=headers)


@pytest.fixture()
def employer(client):
    headers = login(client, "employer@jobpilot.ai", "Employer@12345")
    yield headers
    client.post("/api/v1/auth/logout", headers=headers)


@pytest.fixture()
def admin(client):
    headers = login(client, "admin@jobpilot.ai", "Admin@12345")
    yield headers
    client.post("/api/v1/auth/logout", headers=headers)
