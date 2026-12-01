from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=2, max_length=120)
    role: Literal["candidate", "employer"] = "candidate"
    company_name: str | None = None
    accept_terms: bool = True

    @field_validator("password")
    @classmethod
    def strong_password(cls, value: str) -> str:
        if not any(c.isupper() for c in value) or not any(c.isdigit() for c in value):
            raise ValueError("Password must include an uppercase letter and a number")
        return value


class LoginIn(BaseModel):
    email: EmailStr
    password: str
    mfa_code: str | None = None


class UserOut(ORMModel):
    id: str
    tenant_id: str
    email: str
    full_name: str
    role: str
    status: str
    email_verified: bool
    mfa_enabled: bool
    created_at: datetime


class AuthOut(BaseModel):
    user: UserOut
    csrf_token: str


class ProfileIn(BaseModel):
    headline: str = ""
    summary: str = ""
    location: str = ""
    country: str = "India"
    phone: str = ""
    linkedin: str = ""
    github: str = ""
    portfolio: str = ""
    years_experience: float = 0
    current_title: str = ""
    desired_salary_min: int = 0
    desired_salary_max: int = 0
    currency: str = "INR"
    work_modes: list[str] = Field(default_factory=list)
    preferred_locations: list[str] = Field(default_factory=list)
    notice_period_days: int = 30
    education_level: str = ""
    discoverable: bool = False


class SkillIn(BaseModel):
    name: str
    proficiency: int = Field(default=3, ge=1, le=5)
    years_used: float = Field(default=1, ge=0, le=60)
    last_used_year: int | None = None
    evidence: str = ""


class ExperienceIn(BaseModel):
    company: str
    title: str
    start_date: str = ""
    end_date: str = "Present"
    description: str = ""
    skills: list[str] = Field(default_factory=list)
    evidence: str = ""


class EducationIn(BaseModel):
    institution: str
    degree: str
    field: str = ""
    start_year: int | None = None
    end_year: int | None = None
    evidence: str = ""


class PortalSearchIn(BaseModel):
    q: str | None = ""
    location: str | None = ""
    portals: list[str] | None = Field(default_factory=list)
    limit: int | None = Field(default=15, ge=1, le=50)

    @model_validator(mode="after")
    def normalize_nulls(self) -> "PortalSearchIn":
        for name, field in type(self).model_fields.items():
            if getattr(self, name) is None:
                setattr(self, name, field.get_default(call_default_factory=True))
        self.portals = [p for p in (self.portals or []) if p]
        return self


class JobSearchIn(BaseModel):
    q: str | None = ""
    skills: list[str] | None = Field(default_factory=list)
    location: str | None = ""
    country: str | None = ""
    remote_mode: str | None = ""
    employment_type: str | None = ""
    seniority: str | None = ""
    salary_min: int | None = 0
    company: str | None = ""
    posted_within_days: int | None = 0
    page: int | None = Field(default=1, ge=1)
    page_size: int | None = Field(default=20, ge=1, le=100)
    live: bool | None = False
    sources: list[str] | None = Field(default_factory=list)

    @model_validator(mode="after")
    def normalize_nulls(self) -> "JobSearchIn":
        """Treat explicit JSON nulls as "no filter" instead of failing validation."""
        for name, field in type(self).model_fields.items():
            if getattr(self, name) is None:
                setattr(self, name, field.get_default(call_default_factory=True))
        return self


class JobOut(ORMModel):
    id: str
    title: str
    company: str
    location: str
    country: str
    remote_mode: str
    employment_type: str
    seniority: str
    salary_min: int
    salary_max: int
    currency: str
    pay_period: str
    posted_at: datetime | None
    apply_url: str
    source_url: str
    source_key: str
    is_demo: bool
    status: str
    required_skills: list[str]
    preferred_skills: list[str]
    min_experience: float
    submission_mode: str
    description: str
    freshness_score: float
    quality_score: int


class MatchOut(BaseModel):
    job_id: str
    score: float
    confidence: float
    category_scores: dict[str, Any]
    hard_filters: list[dict[str, Any]]
    evidence: dict[str, Any]
    recommendation: str
    scoring_version: str
    weights_snapshot: dict[str, Any]


class ApplicationCreate(BaseModel):
    job_id: str
    resume_document_id: str | None = None
    cover_letter_document_id: str | None = None
    answers: list[dict[str, Any]] = Field(default_factory=list)


class ApprovalIn(BaseModel):
    note: str = ""
    approve: bool = True


class SubmitIn(BaseModel):
    idempotency_key: str | None = None
    proof_note: str = ""


class StatusUpdateIn(BaseModel):
    status: str
    reason: str = ""
    note: str = ""


class DocumentGenerateIn(BaseModel):
    job_id: str
    tone: Literal["formal", "warm", "direct"] = "formal"
    type: Literal["resume", "cover_letter", "email", "answer"] = "resume"
    question: str | None = None


class DocumentEditIn(BaseModel):
    content: str


class AutoApplySettingsIn(BaseModel):
    mode: Literal["manual", "semi", "auto"] = "manual"
    enabled: bool = False
    auto_approve: bool = False
    min_match: int = Field(default=75, ge=0, le=100)
    max_per_day: int = Field(default=5, ge=1, le=50)
    max_per_week: int = Field(default=20, ge=1, le=200)
    blocked_companies: list[str] = Field(default_factory=list)
    excluded_keywords: list[str] = Field(default_factory=list)
    dry_run: bool = True
    require_low_fraud: bool = True
    consent: bool = False


class RunAutoApplyIn(BaseModel):
    job_ids: list[str] = Field(default_factory=list)
    limit: int = Field(default=5, ge=1, le=20)
    dry_run: bool | None = None


class ProviderKeyIn(BaseModel):
    provider: str
    api_key: str
    model: str = ""
    enabled: bool = True


class PlanIn(BaseModel):
    code: str
    name: str
    description: str = ""
    price_monthly_paise: int = 0
    price_annual_paise: int = 0
    currency: str = "INR"
    quotas: dict[str, Any] = Field(default_factory=dict)
    features: list[str] = Field(default_factory=list)
    active: bool = True


class FeatureFlagIn(BaseModel):
    key: str
    name: str
    description: str = ""
    enabled: bool = False
    rollout: int = 100


class CheckoutIn(BaseModel):
    plan_code: str
    interval: Literal["monthly", "annual"] = "monthly"


class SupportIn(BaseModel):
    subject: str
    body: str
    priority: Literal["low", "normal", "high"] = "normal"


class EmployerJobIn(BaseModel):
    title: str
    description: str
    location: str = ""
    country: str = "India"
    remote_mode: str = "onsite"
    employment_type: str = "full_time"
    seniority: str = "mid"
    salary_min: int = 0
    salary_max: int = 0
    currency: str = "INR"
    required_skills: list[str] = Field(default_factory=list)
    preferred_skills: list[str] = Field(default_factory=list)
    requirements: list[str] = Field(default_factory=list)
    min_experience: float = 0
    education_level: str = ""
    contact_email: str = ""
    expires_in_days: int = 30


class CompanyIn(BaseModel):
    name: str
    domain: str = ""
    website: str = ""
    description: str = ""


class ReportShareIn(BaseModel):
    expires_in_hours: int = Field(default=72, ge=1, le=720)


class ApplicationAnswerIn(BaseModel):
    question: str
    answer: str = ""


class InterviewIn(BaseModel):
    scheduled_at: datetime
    mode: str = "video"
    location: str = ""
    notes: str = ""


class AgentRunIn(BaseModel):
    agent: str
    payload: dict[str, Any] = Field(default_factory=dict)
    job_id: str | None = None


class McpCallIn(BaseModel):
    server: str
    tool: str
    args: dict[str, Any] = Field(default_factory=dict)
    dry_run: bool = False
