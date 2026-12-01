from __future__ import annotations


def test_agent_registry_has_all_27_agents(client, candidate):
    response = client.get("/api/v1/agents")
    assert response.status_code == 200
    agents = response.json()["agents"]
    assert len(agents) == 27
    numbers = sorted(a["number"] for a in agents)
    assert numbers == list(range(1, 28))
    keys = {a["key"] for a in agents}
    assert {"truthfulness", "job_matching", "application_manager", "human_approval", "fraud_detection"} <= keys


def test_agent_run_is_traced(client, candidate):
    response = client.post("/api/v1/agents/run", json={"agent": "career_advisor", "payload": {}}, headers=candidate)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "succeeded"
    assert body["run_id"]
    detail = client.get(f"/api/v1/agents/runs/{body['run_id']}")
    assert detail.status_code == 200
    assert detail.json()["steps"]
    assert detail.json()["trace_id"]


def test_unknown_agent_is_rejected(client, candidate):
    response = client.post("/api/v1/agents/run", json={"agent": "not_a_real_agent", "payload": {}}, headers=candidate)
    assert response.status_code == 400


def test_mcp_only_exposes_read_only_tools(client, candidate):
    servers = client.get("/api/v1/mcp/servers")
    assert servers.status_code == 200
    assert "search_jobs" in servers.json()["tools"]
    called = client.post("/api/v1/mcp/call", json={"server": "job_search", "tool": "search_jobs", "args": {"query": "Python", "limit": 3}}, headers=candidate)
    assert called.status_code == 200, called.text
    assert called.json()["status"] == "ok"
    assert "items" in called.json()["result"]
    blocked = client.post("/api/v1/mcp/call", json={"server": "email", "tool": "send_email", "args": {}}, headers=candidate)
    assert blocked.status_code == 400


def test_notifications_list_and_preferences(client, candidate):
    listing = client.get("/api/v1/notifications")
    assert listing.status_code == 200
    assert isinstance(listing.json(), list)
    prefs = client.get("/api/v1/notifications/preferences")
    assert prefs.status_code == 200
    assert prefs.json()["smtp_status"] in {"configured", "not_configured"}
    updated = client.put("/api/v1/notifications/preferences", json={"digest": "weekly"}, headers=candidate)
    assert updated.status_code == 200
    assert client.get("/api/v1/notifications/preferences").json()["digest"] == "weekly"


def test_career_endpoints(client, candidate):
    learning = client.get("/api/v1/career/learning")
    assert learning.status_code == 200
    assert learning.json()["resources"]
    gaps = client.get("/api/v1/career/skill-gap")
    assert gaps.status_code == 200
    assert "gaps" in gaps.json()
    advice = client.get("/api/v1/career/advice")
    assert advice.status_code == 200
    assert "adjacent_roles" in advice.json()
    alerts = client.get("/api/v1/career/alerts")
    assert alerts.status_code == 200
    offers = client.post("/api/v1/career/offers/compare", json={"offers": [{"company": "A", "base": 100, "bonus": 10, "equity": 5}, {"company": "B", "base": 90, "bonus": 20, "equity": 0}]}, headers=candidate)
    assert offers.status_code == 200
    assert offers.json()["offers"][0]["total_compensation"] == 115
    assert offers.json()["highest_total"] == "A"


def test_state_machine_is_exposed(client, candidate):
    response = client.get("/api/v1/applications/state-machine")
    assert response.status_code == 200
    assert "Pending Approval" in response.json()["states"]
    assert "Approved" in response.json()["transitions"]["Pending Approval"]
