from __future__ import annotations

import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import settings
from .database import SessionLocal, init_db
from .seed import seed_database


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="JobPilot AI API",
        version="1.0.0",
        description="Global AI job intelligence, matching, documents, applications and auto-apply with human safeguards.",
        lifespan=lifespan,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.frontend_origin, "http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173", "http://127.0.0.1:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID", "X-RateLimit-Remaining"],
    )

    @app.middleware("http")
    async def security_and_request_context(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.request_id = request_id
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            has_bearer = request.headers.get("authorization", "").lower().startswith("bearer ")
            has_cookie_auth = bool(request.cookies.get("access_token"))
            exempt = request.url.path.startswith("/api/v1/auth/") or "/webhooks/" in request.url.path or request.url.path in {"/api/v1/public/contact"}
            if has_cookie_auth and not has_bearer and not exempt:
                cookie_csrf = request.cookies.get("csrf_token", "")
                header_csrf = request.headers.get("X-CSRF-Token", "")
                if not cookie_csrf or cookie_csrf != header_csrf:
                    return JSONResponse(status_code=403, content={"type": "about:blank", "title": "CSRF check failed", "status": 403, "detail": "A valid X-CSRF-Token header is required for cookie-authenticated writes."})
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(self), geolocation=()"
        return response

    @app.exception_handler(ValueError)
    async def value_error_handler(request: Request, exc: ValueError):
        return JSONResponse(status_code=400, content={"type": "about:blank", "title": "Validation error", "status": 400, "detail": str(exc), "request_id": getattr(request.state, "request_id", "")})

    from .routers import admin, agents, applications, auth, billing, career, documents, employer, intelligence, jobs, mcp, notifications, public, resumes

    prefix = "/api/v1"
    app.include_router(auth.router, prefix=prefix)
    app.include_router(public.router, prefix=prefix)
    app.include_router(jobs.router, prefix=prefix)
    app.include_router(resumes.router, prefix=prefix)
    app.include_router(intelligence.router, prefix=prefix)
    app.include_router(documents.router, prefix=prefix)
    app.include_router(applications.router, prefix=prefix)
    app.include_router(career.router, prefix=prefix)
    app.include_router(billing.router, prefix=prefix)
    app.include_router(notifications.router, prefix=prefix)
    app.include_router(employer.router, prefix=prefix)
    app.include_router(admin.router, prefix=prefix)
    app.include_router(agents.router, prefix=prefix)
    app.include_router(mcp.router, prefix=prefix)

    @app.get("/health", tags=["health"])
    @app.get("/health/live", tags=["health"])
    def health_live():
        return {"status": "ok", "service": "jobpilot-api", "environment": settings.environment}

    @app.get("/health/ready", tags=["health"])
    def health_ready():
        from sqlalchemy import text
        from .database import engine

        db_ok = True
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
        except Exception:
            db_ok = False
        return {"status": "ok" if db_ok else "degraded", "database": "live" if db_ok else "unavailable", "redis": "not_configured", "queue": "not_configured", "demo_mode": settings.demo_mode}

    return app


app = create_app()
