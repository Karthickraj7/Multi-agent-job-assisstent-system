export interface User {
  id: string
  email: string
  full_name: string
  role: 'candidate' | 'employer' | 'support_admin' | 'admin' | 'super_admin' | string
  tenant_id: string
  status?: string
  email_verified?: boolean
  mfa_enabled?: boolean
  created_at?: string
  last_login_at?: string | null
}

export interface MeResponse {
  user: User
  tenant: { id: string; name: string; type: string; plan_code: string }
  entitlements: Record<string, unknown>
  profile: { id: string; headline: string; profile_complete: number; confirmed_at: string | null } | null
  auto_apply: { mode: string; enabled: boolean; dry_run: boolean } | null
  company: { id: string; name: string; verified: boolean; verification_status: string } | null
  csrf_token: string
}

export interface AuthResponse {
  user: User
  csrf_token: string
}

export interface MatchEvidenceItem {
  skill?: string
  status: string
  credit?: number
  evidence?: string
  [key: string]: unknown
}

export interface Match {
  score: number
  confidence: number
  recommendation: string
  category_scores: Record<string, number>
  evidence: Record<string, MatchEvidenceItem[] | unknown>
  weights_snapshot: Record<string, number>
  scoring_version: string
  failed_hard_filters?: string[]
  notes?: string[]
  fraud?: { level?: string }
  [key: string]: unknown
}

export interface Job {
  id: string
  title: string
  company: string
  company_domain?: string
  location: string
  country?: string
  remote_mode: string
  employment_type: string
  seniority: string
  salary_min?: number | null
  salary_max?: number | null
  currency?: string
  pay_period?: string
  posted_at?: string
  expires_at?: string
  apply_url?: string
  source_url?: string
  source_key: string
  is_demo: boolean
  status: string
  required_skills: string[]
  preferred_skills: string[]
  min_experience?: number
  education_level?: string
  submission_mode: string
  description: string
  requirements?: string[]
  benefits?: string[]
  freshness_score?: number
  quality_score?: number
  match?: Match | null
}

export interface Application {
  id: string
  job_id: string
  status: string
  submission_mode: string
  source: string
  submitted_at?: string | null
  created_at: string
  updated_at: string
  job: { id: string; title: string; company: string; location: string; apply_url?: string; source_key: string; is_demo: boolean; submission_mode: string } | null
  match: { score: number; confidence: number; recommendation?: string } | null
  approval: { id: string; approved_at: string; expires_at: string; snapshot_hash: string; is_auto: boolean; expired: boolean } | null
  documents: {
    resume: { id: string; version: number; status: string } | null
    cover_letter: { id: string; version: number; status: string } | null
  }
  events: { from: string; to: string; actor: string; reason: string; created_at: string }[]
}

export interface DocumentItem {
  id: string
  job_id: string
  type: string
  title: string
  content: string
  version: number
  status: string
  claims: { id: string; text: string; status: string; evidence: string; confidence: number }[]
  ai_generated: boolean
  model: string
  prompt_version: string
  created_at: string
  updated_at: string
  extra?: Record<string, unknown>
}

export interface NotificationItem {
  id: string
  type: string
  title: string
  body: string
  read: boolean
  action_url: string
  created_at: string
}

export interface Plan {
  code: string
  name: string
  description: string
  price_monthly_paise: number
  price_annual_paise: number
  currency: string
  quotas: Record<string, number>
  features: string[]
}

export interface AgentInfo {
  number: number
  key: string
  name: string
  category: string
  description: string
  side_effect: string
  requires_approval: boolean
}

export interface IntelligenceReport {
  id: string
  job_id: string
  depth: string
  version: number
  data: {
    sections: { key: string; title: string; status: string; summary?: string; data?: unknown }[]
    salary?: Record<string, unknown>
    fraud?: Record<string, unknown>
    recommendation?: Record<string, unknown>
    thresholds?: Record<string, unknown>
    [key: string]: unknown
  }
  match_score: number
  confidence: number
  recommendation: string
  created_at: string
  expires_at?: string
  stale?: boolean
}

export interface ProfileBundle {
  profile: Record<string, unknown>
  skills: { id: string; name: string; proficiency: number; years_used: number; last_used_year?: number; evidence: string; source: string }[]
  experience: { id: string; company: string; title: string; start_date: string; end_date?: string | null; description: string; skills: string[]; evidence: string }[]
  education: { id: string; institution: string; degree: string; field: string; start_year?: number; end_year?: number }[]
}
