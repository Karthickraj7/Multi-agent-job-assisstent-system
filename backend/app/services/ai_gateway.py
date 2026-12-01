from __future__ import annotations

import time
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AIProvider, AIRequest, User
from ..security import decrypt_secret


PRICE_PER_1K_PAISE = {
    "gemini": 2,
    "groq": 3,
    "openai": 4,
    "anthropic": 5,
}

# Google retires model IDs for new API keys and occasionally returns 503 while a
# model is saturated. Try the configured model first, then these known-good ones.
GEMINI_FALLBACK_MODELS = (
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3-flash-preview",
)
GEMINI_RETRY_STATUS = {404, 429, 500, 502, 503, 504}

AGENT_ROUTES = {
    "resume_analyzer": ["gemini", "groq"],
    "job_analyzer": ["gemini", "groq"],
    "job_matching": ["gemini", "groq"],
    "resume_optimizer": ["gemini", "groq"],
    "cover_letter": ["gemini", "groq"],
    "company_intelligence": ["gemini", "groq"],
    "salary_intelligence": ["gemini", "groq"],
    "fraud_detection": ["gemini", "groq"],
    "career_advisor": ["gemini", "groq"],
    "interview_prep": ["gemini", "groq"],
    "email_assistant": ["gemini", "groq"],
}


def _call_gemini(provider: AIProvider, api_key: str, system: str, prompt: str, model: str) -> tuple[str, str]:
    candidates = [model, *[m for m in GEMINI_FALLBACK_MODELS if m != model]]
    last_error = ""
    for candidate in candidates:
        response = httpx.post(
            f"{provider.base_url}/models/{candidate}:generateContent",
            params={"key": api_key},
            json={
                "system_instruction": {"parts": [{"text": system}]},
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {"temperature": 0.2, "maxOutputTokens": 1200},
            },
            timeout=45,
        )
        if response.status_code in GEMINI_RETRY_STATUS:
            last_error = f"{candidate}: {response.status_code} {response.text[:120]}"
            continue
        response.raise_for_status()
        data = response.json()
        parts = (data.get("candidates") or [{}])[0].get("content", {}).get("parts") or []
        if not parts or not parts[0].get("text"):
            last_error = f"{candidate}: empty response"
            continue
        return parts[0]["text"], candidate
    raise RuntimeError(f"Gemini returned no usable response ({last_error})")


def _call_openai_compatible(provider: AIProvider, api_key: str, system: str, prompt: str, model: str) -> tuple[str, str]:
    response = httpx.post(
        f"{provider.base_url}/chat/completions",
        headers={"Authorization": f"Bearer {api_key}"},
        json={"model": model, "temperature": 0.2, "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}]},
        timeout=60,
    )
    response.raise_for_status()
    content = (response.json().get("choices") or [{}])[0].get("message", {}).get("content")
    if not content:
        raise RuntimeError(f"{provider.name} returned an empty message")
    return content, model


def _call_anthropic(provider: AIProvider, api_key: str, system: str, prompt: str, model: str) -> tuple[str, str]:
    response = httpx.post(
        f"{provider.base_url}/messages",
        headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
        json={"model": model, "max_tokens": 1200, "system": system, "messages": [{"role": "user", "content": prompt}]},
        timeout=60,
    )
    response.raise_for_status()
    return response.json()["content"][0]["text"], model


CALLERS = {"gemini": _call_gemini, "groq": _call_openai_compatible, "openai": _call_openai_compatible, "anthropic": _call_anthropic}


def generate(db: Session, tenant_id: str, agent_key: str, system: str, prompt: str, preferred: list[str] | None = None) -> dict[str, Any]:
    route = preferred or AGENT_ROUTES.get(agent_key, ["gemini", "groq"])
    failures = []
    for provider_key in route:
        provider = db.execute(select(AIProvider).where(AIProvider.key == provider_key)).scalar_one_or_none()
        if not provider or not provider.enabled or not provider.encrypted_key:
            failures.append({"provider": provider_key, "status": "not_configured"})
            continue
        api_key = decrypt_secret(provider.encrypted_key)
        if not api_key:
            failures.append({"provider": provider_key, "status": "key_unreadable"})
            continue
        started = time.monotonic()
        try:
            text, used_model = CALLERS[provider_key](provider, api_key, system, prompt, provider.default_model)
            latency = int((time.monotonic() - started) * 1000)
            tokens_in = max(1, len((system + prompt).split()) * 2)
            tokens_out = max(1, len(text.split()) * 2)
            cost = int(((tokens_in + tokens_out) / 1000) * PRICE_PER_1K_PAISE.get(provider_key, 3))
            db.add(AIRequest(tenant_id=tenant_id, provider=provider_key, model=used_model, agent_key=agent_key, tokens_in=tokens_in, tokens_out=tokens_out, cost_paise=cost, latency_ms=latency, status="success"))
            db.commit()
            return {"status": "live", "text": text, "provider": provider_key, "model": used_model, "tokens_in": tokens_in, "tokens_out": tokens_out, "cost_paise": cost, "latency_ms": latency, "failures": failures}
        except Exception as exc:
            latency = int((time.monotonic() - started) * 1000)
            db.add(AIRequest(tenant_id=tenant_id, provider=provider_key, model=provider.default_model, agent_key=agent_key, tokens_in=0, tokens_out=0, cost_paise=0, latency_ms=latency, status="failed"))
            db.commit()
            failures.append({"provider": provider_key, "status": "failed", "error": str(exc)[:200]})
    return {"status": "not_configured", "text": None, "provider": None, "model": None, "failures": failures, "note": "No AI provider is configured. Deterministic local logic was used instead; this response is not LLM-generated."}


def test_provider(db: Session, provider: AIProvider) -> dict[str, Any]:
    if not provider.encrypted_key:
        return {"status": "not_configured", "message": "No API key stored for this provider."}
    api_key = decrypt_secret(provider.encrypted_key)
    if not api_key:
        return {"status": "error", "message": "Stored key could not be decrypted with the current key."}
    started = time.monotonic()
    try:
        text, used_model = CALLERS[provider.key](provider, api_key, "Reply with the single word OK.", "Connection test. Reply OK.", provider.default_model)
        return {"status": "live", "message": "Connection succeeded.", "model": used_model, "latency_ms": int((time.monotonic() - started) * 1000), "sample": text[:40]}
    except Exception as exc:
        return {"status": "failed", "message": str(exc)[:300]}
