from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import audit, get_current_user
from ..models import Job, McpServer, McpToolCall, User
from ..schemas import McpCallIn
from ..services.matching import match_candidate_to_job


router = APIRouter(prefix="/mcp", tags=["mcp"])


def _safe_tools() -> dict[str, Any]:
    return {
        "search_jobs": {
            "description": "Search the local job index (read-only).",
            "side_effect": "read",
            "args": {"query": "string", "limit": "int"},
        },
        "get_match": {
            "description": "Return the deterministic match for the signed-in candidate and a job (read-only).",
            "side_effect": "read",
            "args": {"job_id": "string"},
        },
        "list_sources": {
            "description": "List configured job sources and their honest status (read-only).",
            "side_effect": "read",
            "args": {},
        },
    }


@router.get("/servers")
def servers(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(McpServer).order_by(McpServer.name)).scalars().all()
    if not rows:
        return {"servers": [], "tools": _safe_tools(), "note": "No MCP server rows are seeded. The built-in in-process read-only tool surface is shown."}
    return {
        "servers": [
            {"key": s.key, "name": s.name, "transport": s.transport, "status": s.status, "tools": s.tools, "scopes": s.scopes, "side_effect_class": s.side_effect_class, "kill_switch": s.kill_switch}
            for s in rows
        ],
        "tools": _safe_tools(),
    }


@router.post("/call")
def call(payload: McpCallIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.tool not in _safe_tools():
        raise HTTPException(status_code=400, detail="Unknown or disallowed tool. Only read-only built-in tools are callable.")
    if payload.dry_run:
        return {"dry_run": True, "tool": payload.tool, "args": payload.args, "would_execute": True, "side_effect": "read", "note": "Dry run: nothing was executed."}
    result: dict[str, Any]
    if payload.tool == "search_jobs":
        from ..services.search import local_search

        items, total, facets = local_search(db, {"q": str(payload.args.get("query") or "")}, int(payload.args.get("limit") or 10), 0, user)
        result = {"items": [{"id": i["id"], "title": i["title"], "company": i["company"]} for i in items], "total": total, "facets": facets}
    elif payload.tool == "get_match":
        job = db.get(Job, str(payload.args.get("job_id") or ""))
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")
        result = match_candidate_to_job(db, user, job)
    else:
        from ..services.connectors import source_status

        result = {"sources": source_status(db)}
    call_row = McpToolCall(tenant_id=user.tenant_id, user_id=user.id, server_key=payload.server, tool=payload.tool, args=payload.args, result={"summary": "ok"}, status="ok")
    db.add(call_row)
    db.flush()
    audit(db, action="mcp.tool.call", user=user, resource_type="mcp_tool", resource_id=call_row.id, detail={"tool": payload.tool, "server": payload.server})
    db.commit()
    return {"tool": payload.tool, "server": payload.server, "status": "ok", "result": result, "call_id": call_row.id, "note": "Read-only tool executed in-process."}


@router.get("/calls")
def calls(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(McpToolCall).where(McpToolCall.user_id == user.id).order_by(McpToolCall.created_at.desc()).limit(50)).scalars().all()
    return [{"id": c.id, "server_key": c.server_key, "tool": c.tool, "status": c.status, "created_at": c.created_at} for c in rows]
