import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Activity,
  CheckCircle2,
  CreditCard,
  Database,
  Flag,
  KeyRound,
  LifeBuoy,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useAuth } from '@/auth/AuthContext'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput, GlassSelect, GlassTextarea } from '@/components/glass/GlassInput'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Tabs, formatDate, formatDateTime, toneForStatus } from '@/components/ui'

const tabs = [
  { key: 'users', label: 'Users' },
  { key: 'jobs', label: 'Jobs' },
  { key: 'sources', label: 'Sources' },
  { key: 'fraud', label: 'Fraud queue' },
  { key: 'plans', label: 'Plans' },
  { key: 'flags', label: 'Feature flags' },
  { key: 'providers', label: 'AI providers' },
  { key: 'audit', label: 'Audit log' },
  { key: 'support', label: 'Support' },
  { key: 'subscriptions', label: 'Subscriptions' },
]

export default function AdminPortal() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'users'
  const { user } = useAuth()
  const isAdmin = user ? ['admin', 'super_admin'].includes(user.role) : false
  const isSuper = user?.role === 'super_admin'

  const setTab = (next: string) => {
    const nextParams = new URLSearchParams(params)
    nextParams.set('tab', next)
    setParams(nextParams)
  }

  return (
    <div>
      <PageHeader
        eyebrow="Platform administration"
        title="Admin console"
        description="Aggregated analytics, moderation, sources, plans, flags, providers and the audit chain."
        actions={<Badge tone="violet">{user?.role.replaceAll('_', ' ')}</Badge>}
      />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'users' && <UsersPanel isAdmin={isAdmin} isSuper={isSuper} />}
      {tab === 'jobs' && <JobsPanel isAdmin={isAdmin} />}
      {tab === 'sources' && <SourcesPanel isAdmin={isAdmin} />}
      {tab === 'fraud' && <FraudPanel isAdmin={isAdmin} />}
      {tab === 'plans' && <PlansPanel isAdmin={isAdmin} />}
      {tab === 'flags' && <FlagsPanel isAdmin={isAdmin} />}
      {tab === 'providers' && <ProvidersPanel isSuper={isSuper} />}
      {tab === 'audit' && <AuditPanel />}
      {tab === 'support' && <SupportPanel />}
      {tab === 'subscriptions' && <SubscriptionsPanel />}
    </div>
  )
}

interface AdminUser {
  id: string
  email: string
  full_name: string
  role: string
  status: string
  tenant_id: string
  mfa_enabled: boolean
  email_verified: boolean
  created_at: string
  last_login_at: string | null
}

function UsersPanel({ isAdmin, isSuper }: { isAdmin: boolean; isSuper: boolean }) {
  const [query, setQuery] = useState('')
  const users = useApi<{ total: number; items: AdminUser[] }>(`/admin/users?q=${encodeURIComponent(query)}`, [query])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const update = async (id: string, payload: Record<string, unknown>) => {
    setError('')
    setMessage('')
    try {
      await api.patch(`/admin/users/${id}`, payload)
      setMessage('User updated. The change is audit-logged.')
      await users.refetch()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div>
      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}
      <GlassCard padding="none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Users className="h-4 w-4 text-violet-300" /> Users ({users.data?.total ?? 0})</h2>
          <div className="relative w-64">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by email…" className="glass-input pl-10" />
          </div>
        </div>
        {users.loading && <LoadingBlock />}
        {users.error && <ErrorBlock message={users.error} onRetry={users.refetch} />}
        <div className="divide-y divide-white/5">
          {(users.data?.items || []).map((row) => (
            <div key={row.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-white">{row.full_name} <span className="text-xs text-slate-500">{row.email}</span></p>
                <p className="text-xs text-slate-500">{row.tenant_id.slice(0, 8)} · Joined {formatDate(row.created_at)}{row.last_login_at ? ` · Last login ${formatDate(row.last_login_at)}` : ''}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Badge tone={row.status === 'active' ? 'emerald' : 'rose'}>{row.status}</Badge>
                  <Badge tone="violet">{row.role.replaceAll('_', ' ')}</Badge>
                  <Badge tone={row.mfa_enabled ? 'emerald' : 'slate'}>MFA {row.mfa_enabled ? 'on' : 'off'}</Badge>
                  <Badge tone={row.email_verified ? 'emerald' : 'amber'}>{row.email_verified ? 'verified' : 'unverified'}</Badge>
                </div>
              </div>
              {isAdmin && (
                <div className="flex flex-wrap gap-2">
                  <GlassButton size="sm" variant="ghost" onClick={() => update(row.id, { status: row.status === 'active' ? 'suspended' : 'active' })}>{row.status === 'active' ? 'Suspend' : 'Activate'}</GlassButton>
                  <GlassSelect value={row.role} onChange={(event) => update(row.id, { role: event.target.value })} className="w-36">
                    <option value="candidate">Candidate</option>
                    <option value="employer">Employer</option>
                    {isSuper && <option value="support_admin">Support admin</option>}
                    {isSuper && <option value="admin">Admin</option>}
                  </GlassSelect>
                </div>
              )}
            </div>
          ))}
          {(users.data?.items || []).length === 0 && !users.loading && <div className="p-8"><EmptyState title="No users" description="No accounts matched this search." icon={<Users className="h-6 w-6" />} /></div>}
        </div>
      </GlassCard>
    </div>
  )
}

interface AdminJob {
  id: string
  title: string
  company: string
  status: string
  source_key: string
  is_demo: boolean
  posted_at: string
  quality_score: number
}

function JobsPanel({ isAdmin }: { isAdmin: boolean }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const jobs = useApi<{ total: number; items: AdminJob[] }>(`/admin/jobs?q=${encodeURIComponent(query)}&status=${encodeURIComponent(status)}`, [query, status])
  const [error, setError] = useState('')

  const update = async (id: string, payload: Record<string, unknown>) => {
    setError('')
    try {
      await api.patch(`/admin/jobs/${id}`, payload)
      await jobs.refetch()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div>
      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      <GlassCard padding="none">
        <div className="flex flex-wrap items-center gap-3 border-b border-white/10 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Database className="h-4 w-4 text-blue-300" /> Jobs ({jobs.data?.total ?? 0})</h2>
          <div className="relative ml-auto w-56">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title…" className="glass-input pl-10" />
          </div>
          <GlassSelect value={status} onChange={(event) => setStatus(event.target.value)} className="w-36">
            <option value="">All statuses</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
            <option value="archived">Archived</option>
            <option value="flagged">Flagged</option>
          </GlassSelect>
        </div>
        {jobs.loading && <LoadingBlock />}
        {jobs.error && <ErrorBlock message={jobs.error} onRetry={jobs.refetch} />}
        <div className="divide-y divide-white/5">
          {(jobs.data?.items || []).map((job) => (
            <div key={job.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-white">{job.title}</p>
                <p className="text-xs text-slate-500">{job.company} · {job.source_key} · {formatDate(job.posted_at)}</p>
                <div className="mt-1 flex gap-1">
                  <Badge tone={toneForStatus(job.status)}>{job.status}</Badge>
                  {job.is_demo && <Badge tone="amber">Demo</Badge>}
                  <Badge tone="slate">Quality {job.quality_score}</Badge>
                </div>
              </div>
              {isAdmin && (
                <div className="flex flex-wrap gap-2">
                  <GlassSelect value={job.status} onChange={(event) => update(job.id, { status: event.target.value })} className="w-32">
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                    <option value="archived">Archived</option>
                    <option value="flagged">Flagged</option>
                  </GlassSelect>
                </div>
              )}
            </div>
          ))}
          {(jobs.data?.items || []).length === 0 && !jobs.loading && <div className="p-8"><EmptyState title="No jobs" description="No jobs matched this filter." icon={<Database className="h-6 w-6" />} /></div>}
        </div>
      </GlassCard>
    </div>
  )
}

interface Source {
  id: string
  key: string
  name: string
  access_tier: string
  status: string
  kill_switch: boolean
  quota_used: number
  quota_limit: number
  p95_latency_ms: number
  last_success_at: string | null
  attribution: string
}

function SourcesPanel({ isAdmin }: { isAdmin: boolean }) {
  const sources = useApi<Source[]>('/admin/sources')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const update = async (id: string, payload: Record<string, unknown>) => {
    setError('')
    setMessage('')
    try {
      await api.patch(`/admin/sources/${id}`, payload)
      setMessage('Source updated. Honest status is preserved.')
      await sources.refetch()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div>
      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}
      {sources.loading && <LoadingBlock />}
      {sources.error && <ErrorBlock message={sources.error} onRetry={sources.refetch} />}
      <div className="grid gap-3 md:grid-cols-2">
        {(sources.data || []).map((source) => (
          <GlassCard key={source.id}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-white">{source.name}</p>
                <p className="text-[11px] text-slate-500">{source.key} · {source.access_tier}</p>
              </div>
              <Badge tone={toneForStatus(source.status)}>{source.status}</Badge>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-slate-400">
              <span>Quota {source.quota_used}/{source.quota_limit}</span>
              <span>p95 {source.p95_latency_ms}ms</span>
              <span>Last success {formatDate(source.last_success_at)}</span>
              <span>Kill switch {source.kill_switch ? 'on' : 'off'}</span>
            </div>
            <p className="mt-2 text-[10px] text-slate-500">{source.attribution}</p>
            {isAdmin && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <GlassButton size="sm" variant="ghost" onClick={() => update(source.id, { kill_switch: !source.kill_switch })}>{source.kill_switch ? 'Re-enable' : 'Kill switch'}</GlassButton>
                <GlassSelect value={source.status} onChange={(event) => update(source.id, { status: event.target.value })} className="w-40">
                  <option value="live">Live</option>
                  <option value="degraded">Degraded</option>
                  <option value="not_configured">Not configured</option>
                  <option value="manual_only">Manual only</option>
                  <option value="unavailable">Unavailable</option>
                </GlassSelect>
              </div>
            )}
          </GlassCard>
        ))}
      </div>
    </div>
  )
}

interface FraudReport {
  id: string
  job_id: string
  job_title: string
  company: string
  reason: string
  status: string
  admin_note: string | null
  created_at: string
  automated_signals: Record<string, unknown> | null
}

function FraudPanel({ isAdmin }: { isAdmin: boolean }) {
  const reports = useApi<FraudReport[]>('/admin/fraud-reports?status=open')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const resolve = async (id: string, action: string) => {
    setError('')
    setMessage('')
    try {
      const result = await api.patch<{ status: string; note: string }>(`/admin/fraud-reports/${id}`, { action, note: `Admin action: ${action}` })
      setMessage(result.note)
      await reports.refetch()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div>
      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}
      {reports.loading && <LoadingBlock />}
      {reports.error && <ErrorBlock message={reports.error} onRetry={reports.refetch} />}
      <div className="space-y-3">
        {(reports.data || []).map((report) => (
          <GlassCard key={report.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">{report.job_title}</p>
                <p className="text-xs text-slate-400">{report.company} · reported {formatDate(report.created_at)}</p>
                <p className="mt-2 rounded-lg border border-rose-500/20 bg-rose-500/5 p-2 text-xs text-rose-200">{report.reason}</p>
                {report.automated_signals && (
                  <p className="mt-2 text-[11px] text-slate-500">Automated: {JSON.stringify(report.automated_signals).slice(0, 220)}</p>
                )}
              </div>
              {isAdmin && (
                <div className="flex flex-wrap gap-2">
                  <GlassButton size="sm" variant="ghost" onClick={() => resolve(report.id, 'dismiss')}>Dismiss</GlassButton>
                  <GlassButton size="sm" variant="ghost" onClick={() => resolve(report.id, 'warn')}>Warn</GlassButton>
                  <GlassButton size="sm" onClick={() => resolve(report.id, 'archive_job')} icon={<Flag className="h-3.5 w-3.5" />}>Archive job</GlassButton>
                </div>
              )}
            </div>
          </GlassCard>
        ))}
        {(reports.data || []).length === 0 && !reports.loading && <EmptyState title="Queue is clear" description="No open fraud reports." icon={<ShieldCheck className="h-6 w-6" />} />}
      </div>
    </div>
  )
}

interface AdminPlan {
  id: string
  code: string
  name: string
  price_monthly_paise: number
  price_annual_paise: number
  currency: string
  active: boolean
  quotas: Record<string, unknown>
  features: string[]
}

function PlansPanel({ isAdmin }: { isAdmin: boolean }) {
  const plans = useApi<AdminPlan[]>('/admin/plans')
  const [form, setForm] = useState({ code: '', name: '', description: '', price_monthly_paise: 0, price_annual_paise: 0, features: '' })
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const create = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await api.post('/admin/plans', {
        ...form,
        quotas: {},
        features: form.features.split(',').map((s) => s.trim()).filter(Boolean),
      })
      setMessage('Plan created.')
      setForm({ code: '', name: '', description: '', price_monthly_paise: 0, price_annual_paise: 0, features: '' })
      await plans.refetch()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div>
        {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
        {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}
        {plans.loading && <LoadingBlock />}
        {plans.error && <ErrorBlock message={plans.error} onRetry={plans.refetch} />}
        <div className="space-y-3">
          {(plans.data || []).map((plan) => (
            <GlassCard key={plan.id}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-white">{plan.name} <span className="text-xs text-slate-500">{plan.code}</span></p>
                  <p className="text-xs text-slate-400">₹{plan.price_monthly_paise / 100}/mo · ₹{plan.price_annual_paise / 100}/yr</p>
                </div>
                <Badge tone={plan.active ? 'emerald' : 'slate'}>{plan.active ? 'active' : 'inactive'}</Badge>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">{plan.features.map((feature) => <Badge key={feature} tone="violet">{feature}</Badge>)}</div>
            </GlassCard>
          ))}
        </div>
      </div>
      {isAdmin && (
        <GlassCard>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Plus className="h-4 w-4 text-emerald-300" /> New plan</h2>
          <form onSubmit={create} className="mt-3 space-y-2">
            <GlassInput label="Code" required value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} />
            <GlassInput label="Name" required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            <GlassInput label="Description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            <GlassInput label="Monthly (paise)" type="number" value={form.price_monthly_paise} onChange={(event) => setForm({ ...form, price_monthly_paise: Number(event.target.value) })} />
            <GlassInput label="Annual (paise)" type="number" value={form.price_annual_paise} onChange={(event) => setForm({ ...form, price_annual_paise: Number(event.target.value) })} />
            <GlassInput label="Features (comma separated)" value={form.features} onChange={(event) => setForm({ ...form, features: event.target.value })} />
            <GlassButton type="submit" className="w-full">Create plan</GlassButton>
          </form>
        </GlassCard>
      )}
    </div>
  )
}

interface FeatureFlag {
  id: string
  key: string
  name: string
  description: string
  enabled: boolean
  rollout: number
}

function FlagsPanel({ isAdmin }: { isAdmin: boolean }) {
  const flags = useApi<FeatureFlag[]>('/admin/feature-flags')
  const [error, setError] = useState('')

  const update = async (id: string, payload: Record<string, unknown>) => {
    setError('')
    try {
      await api.patch(`/admin/feature-flags/${id}`, payload)
      await flags.refetch()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div>
      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {flags.loading && <LoadingBlock />}
      {flags.error && <ErrorBlock message={flags.error} onRetry={flags.refetch} />}
      <div className="space-y-3">
        {(flags.data || []).map((flag) => (
          <GlassCard key={flag.id}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">{flag.name} <span className="text-xs text-slate-500">{flag.key}</span></p>
                <p className="text-xs text-slate-400">{flag.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={flag.enabled ? 'emerald' : 'slate'}>{flag.enabled ? 'enabled' : 'disabled'}</Badge>
                {isAdmin && (
                  <>
                    <GlassButton size="sm" variant="ghost" onClick={() => update(flag.id, { enabled: !flag.enabled })}>{flag.enabled ? 'Disable' : 'Enable'}</GlassButton>
                    <GlassInput type="number" min={0} max={100} value={flag.rollout} onChange={(event) => update(flag.id, { rollout: Number(event.target.value) })} className="w-20" />
                  </>
                )}
              </div>
            </div>
          </GlassCard>
        ))}
        {(flags.data || []).length === 0 && !flags.loading && <EmptyState title="No feature flags" description="Create flags to roll out features gradually." icon={<Activity className="h-6 w-6" />} />}
      </div>
    </div>
  )
}

interface Provider {
  id: string
  key: string
  name: string
  status: string
  base_url: string
  default_model: string
  enabled: boolean
  key_last4: string
  has_key: boolean
}

function ProvidersPanel({ isSuper }: { isSuper: boolean }) {
  const providers = useApi<Provider[]>('/admin/ai-providers')
  const [form, setForm] = useState({ provider: 'gemini', api_key: '', model: '', enabled: true })
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [testResult, setTestResult] = useState<Record<string, unknown> | null>(null)

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await api.post('/admin/ai-providers', form)
      setMessage('Provider key saved encrypted at rest and masked in responses.')
      setForm({ provider: 'gemini', api_key: '', model: '', enabled: true })
      await providers.refetch()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const test = async (id: string) => {
    setError('')
    setTestResult(null)
    try {
      setTestResult(await api.post<Record<string, unknown>>(`/admin/ai-providers/${id}/test`))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div>
        {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
        {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}
        {providers.loading && <LoadingBlock />}
        {providers.error && <ErrorBlock message={providers.error} onRetry={providers.refetch} />}
        <div className="space-y-3">
          {(providers.data || []).map((provider) => (
            <GlassCard key={provider.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-white">{provider.name}</p>
                  <p className="text-xs text-slate-400">{provider.default_model || 'No default model'} · {provider.has_key ? `key …${provider.key_last4}` : 'no key stored'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={toneForStatus(provider.status)}>{provider.status}</Badge>
                  {isSuper && <GlassButton size="sm" variant="ghost" onClick={() => test(provider.id)}>Test</GlassButton>}
                </div>
              </div>
              {provider.base_url && <p className="mt-1 text-[10px] text-slate-500">{provider.base_url}</p>}
            </GlassCard>
          ))}
          {(providers.data || []).length === 0 && !providers.loading && <EmptyState title="No providers configured" description="Agents run deterministic logic until a provider key is saved." icon={<Sparkles className="h-6 w-6" />} />}
        </div>
        {testResult && <GlassCard className="mt-4"><h3 className="text-sm font-semibold text-white">Provider test</h3><pre className="mt-2 overflow-auto rounded-lg bg-slate-950/60 p-3 text-[11px] text-slate-300">{JSON.stringify(testResult, null, 2)}</pre></GlassCard>}
      </div>
      {isSuper ? (
        <GlassCard>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><KeyRound className="h-4 w-4 text-amber-300" /> Save provider key</h2>
          <form onSubmit={save} className="mt-3 space-y-2">
            <GlassSelect label="Provider" value={form.provider} onChange={(event) => setForm({ ...form, provider: event.target.value })}>
              <option value="gemini">Gemini</option>
              <option value="grok">Grok</option>
            </GlassSelect>
            <GlassInput label="API key" type="password" required value={form.api_key} onChange={(event) => setForm({ ...form, api_key: event.target.value })} />
            <GlassInput label="Default model" value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} placeholder="e.g. gemini-1.5-pro" />
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} className="h-4 w-4" /> Enabled</label>
            <GlassButton type="submit" className="w-full">Save key</GlassButton>
            <p className="text-[11px] text-slate-500">Keys are encrypted and never returned by the API.</p>
          </form>
        </GlassCard>
      ) : (
        <GlassCard><p className="text-xs text-slate-400">Only a super admin can add or test provider keys.</p></GlassCard>
      )}
    </div>
  )
}

function AuditPanel() {
  const logs = useApi<{ total: number; items: { id: string; action: string; resource_type: string; resource_id: string; created_at: string; hash: string }[] }>('/admin/audit-logs?page_size=50')
  const verify = useApi<{ entries: number; intact: boolean; broken_ids: string[]; note: string }>('/admin/audit-logs/verify')

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <GlassCard padding="none">
        <div className="border-b border-white/10 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><ShieldCheck className="h-4 w-4 text-emerald-300" /> Audit log ({logs.data?.total ?? 0})</h2>
        </div>
        {logs.loading && <LoadingBlock />}
        {logs.error && <ErrorBlock message={logs.error} onRetry={logs.refetch} />}
        <div className="divide-y divide-white/5">
          {(logs.data?.items || []).map((entry) => (
            <div key={entry.id} className="p-3">
              <p className="text-xs font-medium text-white">{entry.action}</p>
              <p className="text-[10px] text-slate-500">{entry.resource_type} {entry.resource_id?.slice(0, 8)} · {formatDateTime(entry.created_at)}</p>
              <p className="mt-1 truncate font-mono text-[9px] text-slate-600">{entry.hash}</p>
            </div>
          ))}
        </div>
      </GlassCard>
      <GlassCard>
        <h3 className="text-sm font-semibold text-white">Chain verification</h3>
        {verify.loading && <LoadingBlock />}
        {verify.data && (
          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">Status</span>
              <Badge tone={verify.data.intact ? 'emerald' : 'rose'}>{verify.data.intact ? 'Intact' : 'Broken'}</Badge>
            </div>
            <p className="text-xs text-slate-400">Entries: {verify.data.entries}</p>
            {verify.data.broken_ids.length > 0 && <p className="text-xs text-rose-300">Broken IDs: {verify.data.broken_ids.join(', ')}</p>}
            <p className="text-[11px] text-slate-500">{verify.data.note}</p>
            <GlassButton size="sm" variant="ghost" className="w-full" onClick={verify.refetch}>Re-verify</GlassButton>
          </div>
        )}
      </GlassCard>
    </div>
  )
}

interface SupportTicket {
  id: string
  subject: string
  body: string
  priority: string
  status: string
  user_id: string
  created_at: string
}

function SupportPanel() {
  const tickets = useApi<SupportTicket[]>('/admin/support-tickets?status=open')
  const [selected, setSelected] = useState<SupportTicket | null>(null)
  const [response, setResponse] = useState('')
  const [error, setError] = useState('')

  const reply = async (status: string) => {
    if (!selected) return
    setError('')
    try {
      await api.patch(`/admin/support-tickets/${selected.id}`, { response, status })
      setSelected(null)
      setResponse('')
      await tickets.refetch()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div>
        {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
        {tickets.loading && <LoadingBlock />}
        {tickets.error && <ErrorBlock message={tickets.error} onRetry={tickets.refetch} />}
        <div className="space-y-3">
          {(tickets.data || []).map((ticket) => (
            <button key={ticket.id} onClick={() => setSelected(ticket)} className="block w-full text-left">
              <GlassCard className={selected?.id === ticket.id ? 'border-violet-500/40' : ''}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-white">{ticket.subject}</p>
                  <Badge tone={ticket.priority === 'high' ? 'rose' : 'slate'}>{ticket.priority}</Badge>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-slate-400">{ticket.body}</p>
                <p className="mt-1 text-[10px] text-slate-500">{formatDate(ticket.created_at)} · user {ticket.user_id.slice(0, 8)}</p>
              </GlassCard>
            </button>
          ))}
          {(tickets.data || []).length === 0 && !tickets.loading && <EmptyState title="No open tickets" description="Support queue is clear." icon={<LifeBuoy className="h-6 w-6" />} />}
        </div>
      </div>
      <GlassCard>
        <h3 className="text-sm font-semibold text-white">Reply</h3>
        {!selected && <p className="mt-2 text-xs text-slate-500">Select a ticket to reply.</p>}
        {selected && (
          <div className="mt-3 space-y-2">
            <p className="text-xs font-medium text-white">{selected.subject}</p>
            <p className="rounded-lg bg-white/[0.03] p-2 text-xs text-slate-300">{selected.body}</p>
            <GlassTextarea label="Response" rows={5} value={response} onChange={(event) => setResponse(event.target.value)} />
            <div className="flex flex-wrap gap-2">
              <GlassButton size="sm" onClick={() => reply('resolved')} disabled={!response} icon={<CheckCircle2 className="h-3.5 w-3.5" />}>Resolve</GlassButton>
              <GlassButton size="sm" variant="ghost" onClick={() => reply('open')} disabled={!response}>Reply & keep open</GlassButton>
              <GlassButton size="sm" variant="ghost" onClick={() => setSelected(null)} icon={<XCircle className="h-3.5 w-3.5" />}>Cancel</GlassButton>
            </div>
          </div>
        )}
      </GlassCard>
    </div>
  )
}

interface SubscriptionRow {
  id: string
  tenant_id: string
  plan_id: string
  status: string
  provider: string
  current_period_end: string
  cancel_at_period_end: boolean
}

function SubscriptionsPanel() {
  const subscriptions = useApi<SubscriptionRow[]>('/admin/subscriptions')
  return (
    <GlassCard padding="none">
      <div className="border-b border-white/10 p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><CreditCard className="h-4 w-4 text-violet-300" /> Subscriptions</h2>
      </div>
      {subscriptions.loading && <LoadingBlock />}
      {subscriptions.error && <ErrorBlock message={subscriptions.error} onRetry={subscriptions.refetch} />}
      <div className="divide-y divide-white/5">
        {(subscriptions.data || []).map((row) => (
          <div key={row.id} className="flex items-center justify-between p-4">
            <div>
              <p className="text-sm text-white">Tenant {row.tenant_id.slice(0, 8)}</p>
              <p className="text-xs text-slate-500">{row.provider} · renews {formatDate(row.current_period_end)}{row.cancel_at_period_end ? ' · cancels' : ''}</p>
            </div>
            <div className="flex gap-2">
              <Badge tone={toneForStatus(row.status)}>{row.status}</Badge>
              <Badge tone="slate">plan {row.plan_id.slice(0, 6)}</Badge>
            </div>
          </div>
        ))}
        {(subscriptions.data || []).length === 0 && !subscriptions.loading && <div className="p-8"><EmptyState title="No subscriptions" description="No paid subscriptions in this environment." icon={<CreditCard className="h-6 w-6" />} /></div>}
      </div>
    </GlassCard>
  )
}
