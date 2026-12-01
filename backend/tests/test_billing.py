from __future__ import annotations


def test_demo_checkout_creates_invoice_without_charging(client, candidate):
    checkout = client.post("/api/v1/billing/checkout", json={"plan_code": "basic", "interval": "monthly"}, headers=candidate)
    assert checkout.status_code == 200, checkout.text
    body = checkout.json()
    assert body["status"] in {"demo", "live", "not_configured"}
    if body["status"] == "demo":
        assert "No payment was charged" in body["message"]
        invoices = client.get("/api/v1/billing/invoices")
        assert invoices.status_code == 200
        assert any(i["description"].startswith("DEMO") for i in invoices.json())


def test_webhook_rejects_missing_signature(client):
    response = client.post("/api/v1/billing/webhook", json={"event": "payment.captured", "id": "evt_test"})
    assert response.status_code == 400


def test_entitlements_and_cancel(client, candidate):
    entitlements = client.get("/api/v1/billing/entitlements")
    assert entitlements.status_code == 200
    assert entitlements.json()["plan"]
    cancel = client.post("/api/v1/billing/cancel", headers=candidate)
    assert cancel.status_code in {200, 404}
    if cancel.status_code == 200:
        assert cancel.json()["cancel_at_period_end"] is True
        resumed = client.post("/api/v1/billing/resume", headers=candidate)
        assert resumed.status_code == 200


def test_billing_reconciliation_requires_admin(client, candidate):
    response = client.get("/api/v1/billing/reconciliation")
    assert response.status_code == 403
