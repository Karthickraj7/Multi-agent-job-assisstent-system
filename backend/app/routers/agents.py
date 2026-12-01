from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import AgentRun, AgentRunStep, User
from ..schemas import AgentRunIn
from ..services.agents import AGENTS, agent_registry, run_agent


router = APIRouter(prefix="/agents", tags=["agents"])


@router.get("")
def list_agents(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"agents": agent_registry(db), "count": len(AGENTS), "note": "Agents use deterministic, evidence-backed logic by default. Configure an AI provider for LLM-assisted drafting."}


@router.post("/run")
def run(payload: AgentRunIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    data = dict(payload.payload)
    if payload.job_id:
        data["job_id"] = payload.job_id
    try:
        return run_agent(db, user, payload.agent, data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None


@router.get("/runs")
def runs(agent: str = "", limit: int = 25, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    query = select(AgentRun).where(AgentRun.user_id == user.id)
    if agent:
        query = query.where(AgentRun.agent_key == agent)
    rows = db.execute(query.order_by(AgentRun.created_at.desc()).limit(max(1, min(limit, 100)))).scalars().all()
    return [{"id": r.id, "agent_key": r.agent_key, "status": r.status, "model": r.model, "trace_id": r.trace_id, "tokens": r.tokens, "cost_paise": r.cost_paise, "latency_ms": r.latency_ms, "created_at": r.created_at} for r in rows]


@router.get("/runs/{run_id}")
def run_detail(run_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(AgentRun, run_id)
    if not row or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="Run not found")
    steps = db.execute(select(AgentRunStep).where(AgentRunStep.run_id == row.id).order_by(AgentRunStep.created_at.asc())).scalars().all()
    return {
        "id": row.id,
        "agent_key": row.agent_key,
        "status": row.status,
        "model": row.model,
        "output": row.output,
        "trace_id": row.trace_id,
        "steps": [{"name": s.name, "status": s.status, "detail": s.detail, "created_at": s.created_at} for s in steps],
        "created_at": row.created_at,
    }
