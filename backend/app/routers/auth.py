from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import struct
import time
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import audit, get_current_user, get_tenant
from ..models import AutoApplySettings, CandidateProfile, Company, Session as UserSession, Tenant, User, utcnow
from ..schemas import AuthOut, LoginIn, RegisterIn, UserOut
from ..security import (
    create_access_token,
    decode_token,
    hash_password,
    hash_refresh,
    new_csrf_token,
    new_refresh_token,
    verify_password,
)
from ..services.billing import entitlements
from ..services.notifications import create_notification, get_preferences


router = APIRouter(prefix="/auth", tags=["authentication"])
_login_attempts: dict[str, list[datetime]] = {}


def _slug(value: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:60] or "workspace"
    return f"{base}-{hashlib.sha256(value.encode()).hexdigest()[:6]}"


def _set_cookies(response: Response, access: str, refresh: str, csrf: str) -> None:
    response.set_cookie("access_token", access, max_age=settings.access_token_minutes * 60, httponly=True, secure=settings.cookie_secure, samesite="lax", path="/")
    response.set_cookie("refresh_token", refresh, max_age=settings.refresh_token_days * 86400, httponly=True, secure=settings.cookie_secure, samesite="lax", path="/")
    response.set_cookie("csrf_token", csrf, max_age=settings.refresh_token_days * 86400, httponly=False, secure=settings.cookie_secure, samesite="lax", path="/")


def _clear_cookies(response: Response) -> None:
    for name in ("access_token", "refresh_token", "csrf_token"):
        response.delete_cookie(name, path="/")


def _make_session(db: Session, user: User, request: Request) -> tuple[str, str]:
    raw, digest, expires = new_refresh_token()
    session = UserSession(user_id=user.id, refresh_hash=digest, user_agent=request.headers.get("user-agent", "")[:400], ip=request.client.host if request.client else "", expires_at=expires)
    db.add(session)
    db.flush()
    access = create_access_token(user.id, user.tenant_id, user.role, session.id)
    return access, raw


def totp_secret() -> str:
    return base64.b32encode(os.urandom(20)).decode().rstrip("=")


def totp_code(secret: str, at: int | None = None) -> str:
    key = base64.b32decode(secret + "=" * ((8 - len(secret) % 8) % 8))
    counter = int((at or time.time()) // 30)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{value % 1_000_000:06d}"


def verify_totp(secret: str, code: str) -> bool:
    now = int(time.time())
    return any(hmac.compare_digest(totp_code(secret, now + offset), code) for offset in (-30, 0, 30))


@router.post("/register", response_model=AuthOut, status_code=201)
def register(payload: RegisterIn, request: Request, response: Response, db: Session = Depends(get_db)):
    if not payload.accept_terms:
        raise HTTPException(status_code=400, detail="Terms acceptance is required")
    if db.execute(select(User).where(User.email == payload.email.lower())).scalar_one_or_none():
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    tenant_name = payload.company_name if payload.role == "employer" and payload.company_name else payload.full_name
    tenant = Tenant(name=tenant_name, slug=_slug(f"{tenant_name}-{payload.email}"), type="employer" if payload.role == "employer" else "personal", plan_code="free")
    db.add(tenant)
    db.flush()
    user = User(
        tenant_id=tenant.id,
        email=payload.email.lower(),
        password_hash=hash_password(payload.password),
        full_name=payload.full_name,
        role=payload.role,
        email_verified=False,
    )
    db.add(user)
    db.flush()
    if payload.role == "candidate":
        db.add(CandidateProfile(tenant_id=tenant.id, user_id=user.id))
        db.add(AutoApplySettings(tenant_id=tenant.id, user_id=user.id, mode="manual", enabled=False, dry_run=True))
    else:
        db.add(Company(tenant_id=tenant.id, name=payload.company_name or payload.full_name, verification_status="unverified"))
    get_preferences(db, user)
    create_notification(db, user, "Welcome to JobPilot AI", "Your workspace is ready. Complete your profile to unlock matching.", "welcome", "/profile")
    audit(db, action="auth.register", user=user, tenant_id=tenant.id, resource_type="user", resource_id=user.id, ip=request.client.host if request.client else "")
    db.commit()
    access, refresh = _make_session(db, user, request)
    csrf = new_csrf_token()
    db.commit()
    _set_cookies(response, access, refresh, csrf)
    return AuthOut(user=UserOut.model_validate(user), csrf_token=csrf)


@router.post("/login", response_model=AuthOut)
def login(payload: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    key = payload.email.lower()
    attempts = [a for a in _login_attempts.get(key, []) if (now - a).total_seconds() < 900]
    if len(attempts) >= 5:
        raise HTTPException(status_code=429, detail="Too many failed login attempts. Try again in 15 minutes.")
    user = db.execute(select(User).where(User.email == key)).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        attempts.append(now)
        _login_attempts[key] = attempts
        if user:
            user.failed_logins += 1
            if user.failed_logins >= 5:
                user.locked_until = utcnow() + timedelta(minutes=15)
            db.commit()
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if user.locked_until and user.locked_until > utcnow():
        raise HTTPException(status_code=423, detail="Account temporarily locked after repeated failed logins")
    if user.status != "active":
        raise HTTPException(status_code=403, detail="Account is suspended")
    if user.mfa_enabled:
        if not payload.mfa_code:
            raise HTTPException(status_code=401, detail="mfa_required")
        if not user.mfa_secret or not verify_totp(user.mfa_secret, payload.mfa_code):
            raise HTTPException(status_code=401, detail="Invalid MFA code")
    _login_attempts.pop(key, None)
    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = utcnow()
    access, refresh = _make_session(db, user, request)
    csrf = new_csrf_token()
    audit(db, action="auth.login", user=user, resource_type="user", resource_id=user.id, ip=request.client.host if request.client else "")
    db.commit()
    _set_cookies(response, access, refresh, csrf)
    return AuthOut(user=UserOut.model_validate(user), csrf_token=csrf)


@router.post("/refresh", response_model=AuthOut)
def refresh_session(request: Request, response: Response, db: Session = Depends(get_db)):
    raw = request.cookies.get("refresh_token")
    if not raw:
        raise HTTPException(status_code=401, detail="Refresh token missing")
    session = db.execute(select(UserSession).where(UserSession.refresh_hash == hash_refresh(raw))).scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    if session.revoked_at is not None:
        for other in db.execute(select(UserSession).where(UserSession.user_id == session.user_id, UserSession.revoked_at.is_(None))).scalars():
            other.revoked_at = utcnow()
        db.commit()
        raise HTTPException(status_code=401, detail="Refresh token reuse detected; all sessions revoked")
    if session.expires_at <= utcnow():
        raise HTTPException(status_code=401, detail="Refresh token expired")
    user = db.get(User, session.user_id)
    if not user or user.status != "active":
        raise HTTPException(status_code=401, detail="User unavailable")
    session.revoked_at = utcnow()
    access, new_raw = _make_session(db, user, request)
    csrf = new_csrf_token()
    db.commit()
    _set_cookies(response, access, new_raw, csrf)
    return AuthOut(user=UserOut.model_validate(user), csrf_token=csrf)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get("access_token")
    if token:
        try:
            payload = decode_token(token, "access")
            session = db.get(UserSession, payload.get("sid"))
            if session:
                session.revoked_at = utcnow()
                db.commit()
        except Exception:
            pass
    _clear_cookies(response)
    return {"status": "logged_out"}


@router.get("/me")
def me(request: Request, user: User = Depends(get_current_user), tenant: Tenant = Depends(get_tenant), db: Session = Depends(get_db)):
    profile = db.execute(select(CandidateProfile).where(CandidateProfile.user_id == user.id)).scalar_one_or_none()
    auto = db.execute(select(AutoApplySettings).where(AutoApplySettings.user_id == user.id)).scalar_one_or_none()
    company = db.execute(select(Company).where(Company.tenant_id == user.tenant_id)).scalar_one_or_none()
    return {
        "user": UserOut.model_validate(user),
        "tenant": {"id": tenant.id, "name": tenant.name, "type": tenant.type, "plan_code": tenant.plan_code},
        "entitlements": entitlements(db, tenant),
        "profile": {"id": profile.id, "headline": profile.headline, "profile_complete": profile.profile_complete, "confirmed_at": profile.confirmed_at} if profile else None,
        "auto_apply": {"mode": auto.mode, "enabled": auto.enabled, "dry_run": auto.dry_run} if auto else None,
        "company": {"id": company.id, "name": company.name, "verified": company.verified, "verification_status": company.verification_status} if company else None,
        "csrf_token": request_csrf(request),
    }


def request_csrf(request: Request) -> str:
    return request.cookies.get("csrf_token", "")


@router.get("/sessions")
def list_sessions(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sessions = db.execute(select(UserSession).where(UserSession.user_id == user.id).order_by(UserSession.created_at.desc())).scalars().all()
    return [{"id": s.id, "user_agent": s.user_agent, "ip": s.ip, "created_at": s.created_at, "expires_at": s.expires_at, "revoked_at": s.revoked_at} for s in sessions]


@router.delete("/sessions/{session_id}")
def revoke_session(session_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    session = db.get(UserSession, session_id)
    if not session or session.user_id != user.id:
        raise HTTPException(status_code=404, detail="Session not found")
    session.revoked_at = utcnow()
    db.commit()
    return {"status": "revoked"}


@router.post("/password-reset/request")
def request_password_reset(payload: dict, db: Session = Depends(get_db)):
    email = (payload.get("email") or "").lower()
    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    response = {"status": "accepted", "message": "If the account exists, a reset link has been created."}
    if user:
        token = jwt.encode({"sub": user.id, "type": "reset", "exp": datetime.now(timezone.utc) + timedelta(minutes=30)}, settings.secret_key, algorithm="HS256")
        response["demo_token"] = token if settings.demo_mode else None
        if not settings.demo_mode:
            response["message"] = "If the account exists, a reset link has been sent."
    return response


@router.post("/password-reset/confirm")
def confirm_password_reset(payload: dict, db: Session = Depends(get_db)):
    token = payload.get("token", "")
    password = payload.get("password", "")
    if len(password) < 8 or not any(c.isupper() for c in password) or not any(c.isdigit() for c in password):
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters and include an uppercase letter and a number")
    try:
        data = decode_token(token, "reset")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token") from None
    user = db.get(User, data["sub"])
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.password_hash = hash_password(password)
    for session in db.execute(select(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))).scalars():
        session.revoked_at = utcnow()
    db.commit()
    return {"status": "password_updated", "message": "All sessions were revoked. Sign in with the new password."}


@router.post("/email-verification/request")
def request_email_verification(user: User = Depends(get_current_user)):
    token = jwt.encode({"sub": user.id, "type": "verify", "exp": datetime.now(timezone.utc) + timedelta(days=1)}, settings.secret_key, algorithm="HS256")
    return {"status": "created", "demo_token": token if settings.demo_mode else None, "message": "Email verification token created. Configure SMTP to deliver it."}


@router.post("/email-verification/confirm")
def confirm_email_verification(payload: dict, db: Session = Depends(get_db)):
    try:
        data = decode_token(payload.get("token", ""), "verify")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=400, detail="Invalid or expired verification token") from None
    user = db.get(User, data["sub"])
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.email_verified = True
    db.commit()
    return {"status": "verified"}


@router.post("/mfa/setup")
def setup_mfa(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    secret = totp_secret()
    user.mfa_secret = secret
    db.commit()
    return {"secret": secret, "otpauth_url": f"otpauth://totp/JobPilot:{user.email}?secret={secret}&issuer=JobPilot", "message": "Scan the secret in an authenticator app, then confirm a code to enable MFA."}


@router.post("/mfa/enable")
def enable_mfa(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not user.mfa_secret or not verify_totp(user.mfa_secret, payload.get("code", "")):
        raise HTTPException(status_code=400, detail="Invalid MFA code")
    user.mfa_enabled = True
    db.commit()
    return {"status": "enabled"}


@router.post("/mfa/disable")
def disable_mfa(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role in {"admin", "super_admin", "support_admin"}:
        raise HTTPException(status_code=400, detail="MFA cannot be disabled for platform staff")
    if not verify_password(payload.get("password", ""), user.password_hash):
        raise HTTPException(status_code=400, detail="Password confirmation failed")
    user.mfa_enabled = False
    user.mfa_secret = None
    db.commit()
    return {"status": "disabled"}
