from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import get_db
from .models import AuditLog, Session as UserSession, Tenant, User
from .security import decode_token


bearer = HTTPBearer(auto_error=False)
ROLE_RANK = {"visitor": 0, "candidate": 10, "employer": 20, "support_admin": 80, "admin": 90, "super_admin": 100}
PLATFORM_ROLES = {"support_admin", "admin", "super_admin"}


def _extract_token(request: Request, credentials: HTTPAuthorizationCredentials | None) -> str | None:
    if credentials and credentials.scheme.lower() == "bearer":
        return credentials.credentials
    return request.cookies.get("access_token")


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    token = _extract_token(request, credentials)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    try:
        payload = decode_token(token, "access")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Access token expired") from None
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid access token") from None
    session = db.get(UserSession, payload.get("sid"))
    if not session or session.revoked_at is not None:
        raise HTTPException(status_code=401, detail="Session revoked")
    user = db.get(User, payload["sub"])
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if user.status != "active":
        raise HTTPException(status_code=403, detail="Account is suspended")
    request.state.user = user
    request.state.tenant_id = user.tenant_id
    request.state.request_id = getattr(request.state, "request_id", "")
    return user


def optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User | None:
    try:
        return get_current_user(request, credentials, db)
    except HTTPException:
        return None


def require_roles(*roles: str) -> Callable[..., User]:
    def checker(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return checker


def require_platform_staff(user: User = Depends(get_current_user)) -> User:
    if user.role not in PLATFORM_ROLES:
        raise HTTPException(status_code=403, detail="Platform staff access required")
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role not in {"admin", "super_admin"}:
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


def require_super_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "super_admin":
        raise HTTPException(status_code=403, detail="Super Admin access required")
    return user


def get_tenant(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Tenant:
    tenant = db.get(Tenant, user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return tenant


def audit(
    db: Session,
    *,
    action: str,
    user: User | None = None,
    tenant_id: str | None = None,
    resource_type: str = "",
    resource_id: str = "",
    detail: dict[str, Any] | None = None,
    ip: str = "",
    commit: bool = False,
) -> AuditLog:
    previous = db.execute(select(AuditLog).order_by(AuditLog.seq.desc()).limit(1)).scalar_one_or_none()
    prev_hash = previous.hash if previous else ""
    seq = (previous.seq + 1) if previous else 1
    import hashlib
    import json

    payload = {
        "action": action,
        "tenant_id": tenant_id or (user.tenant_id if user else None),
        "user_id": user.id if user else None,
        "resource_type": resource_type or "",
        "resource_id": resource_id or "",
        "detail": detail or {},
        "prev_hash": prev_hash,
    }
    digest = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
    entry = AuditLog(
        seq=seq,
        tenant_id=tenant_id or (user.tenant_id if user else None),
        user_id=user.id if user else None,
        action=action,
        resource_type=resource_type or "",
        resource_id=resource_id or "",
        detail=detail or {},
        ip=ip,
        prev_hash=prev_hash,
        hash=digest,
    )
    db.add(entry)
    if commit:
        db.commit()
    return entry


def is_platform_admin(user: User) -> bool:
    return user.role in {"admin", "super_admin"}


def can_access_tenant(user: User, tenant_id: str) -> bool:
    return user.tenant_id == tenant_id or is_platform_admin(user)


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)
