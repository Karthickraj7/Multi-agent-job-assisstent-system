import { Link } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  Bell,
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  Globe,
  ShieldCheck,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react'
import { useAuth } from '@/auth/AuthContext'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, ScoreRing, StatCard, formatDate, toneForStatus } from '@/components/ui'
import type { Application } from '@/types'

interface AlertItem {
  job_id: string
  title: string
  company: string
  score: number
  confidence: number
  posted_at?: string
  is_demo: boolean
}

interface AutoSettings {
  mode: string
  enabled: boolean
  dry_run: boolean
  min_match: number
  max_per_day: number
  consent_at?: string | null
  safeguards: string[]
}

interface AgentRun {
  id: string
  agent_key: string
  status: string
  started_at: string
  output?: unknown
}

export default function Dashboard() {
  const { user, me } = useAuth()
  if (!user) return null
  if (user.role === 'employer') return <EmployerDashboard />
  if (['admin', 'super_admin', 'support_admin'].includes(user.role)) return <AdminDashboard />
  return <CandidateDashboard name={user.full_name} plan={me?.tenant.plan_code} />
}

function CandidateDashboard({ name, plan }: { name: string; plan?: string }) {
  const applications = useApi<Application[]>('/applications')
  const alerts = useApi<{ items: AlertItem[]; threshold: number }>('/career/alerts')
  const auto = useApi<AutoSettings>('/applications/auto-apply/settings')
  const unread = useApi<{ unread: number }>('/notifications/unread-count')
  const runs = useApi<AgentRun[]>('/agents/runs')

  const apps = applications.data || []
  const pending = apps.filter((a) => a.status === 'Pending Approval').length
  const submitted = apps.filter((a) => ['Submitted', 'Interview', 'Offer', 'Accepted'].includes(a.status)).length
  const interviews = apps.filter((a) => a.status === 'Interview').length
  const topMatches = alerts.data?.items || []

  return (
    <div>
      <PageHeader
        eyebrow={`${plan || 'free'} workspace`}
        title={`Welcome back, ${name.split(' ')[0]}`}
        description="Your job search at a glance. Everything below is live from your workspace."
        actions={
          <>
            <Link to="/app/jobs"><GlassButton icon={<Globe className="h-4 w-4" />}>Find jobs</GlassButton></Link>
            <Link to="/app/applications"><GlassButton variant="ghost" icon={<Briefcase className="h-4 w-4" />}>Applications</GlassButton></Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active applications" value={apps.length} hint={`${pending} awaiting approval`} icon={<Briefcase className="h-5 w-5" />} tone="violet" />
        <StatCard label="Submitted" value={submitted} hint={`${interviews} interviews`} icon={<CheckCircle2 className="h-5 w-5" />} tone="emerald" />
        <StatCard label="Strong matches" value={topMatches.length} hint={`Threshold ${alerts.data?.threshold ?? 65}+`} icon={<TrendingUp className="h-5 w-5" />} tone="blue" />
        <StatCard label="Unread alerts" value={unread.data?.unread ?? 0} hint="Notifications and approvals" icon={<Bell className="h-5 w-5" />} tone="amber" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <GlassCard>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-white">Top matches for you</h2>
                <p className="text-sm text-slate-400">Ranked by explainable match score and confidence.</p>
              </div>
              <Link to="/app/jobs" className="text-sm font-medium text-violet-300 hover:text-violet-200">View all →</Link>
            </div>
            {alerts.loading && <LoadingBlock label="Scoring your matches…" />}
            {alerts.error && <ErrorBlock message={alerts.error} onRetry={alerts.refetch} />}
            {!alerts.loading && !alerts.error && topMatches.length === 0 && (
              <EmptyState
                title="No scored matches yet"
                description="Run a job search to generate evidence-backed matches. Matching uses your confirmed profile."
                action={<Link to="/app/jobs"><GlassButton size="sm">Search jobs</GlassButton></Link>}
                icon={<Globe className="h-6 w-6" />}
              />
            )}
            <div className="space-y-3">
              {topMatches.slice(0, 5).map((match) => (
                <Link key={match.job_id} to={`/app/jobs/${match.job_id}`} className="flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 transition hover:border-violet-500/30 hover:bg-white/[0.06]">
                  <ScoreRing score={match.score} size={62} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-white">{match.title}</p>
                    <p className="truncate text-sm text-slate-400">{match.company} · {match.confidence.toFixed(0)}% confidence</p>
                  </div>
                  {match.is_demo && <Badge tone="amber">Demo</Badge>}
                  <ArrowRight className="h-4 w-4 text-slate-500" />
                </Link>
              ))}
            </div>
          </GlassCard>

          <GlassCard>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-white">Recent applications</h2>
                <p className="text-sm text-slate-400">Every state change is recorded in the timeline.</p>
              </div>
              <Link to="/app/applications" className="text-sm font-medium text-violet-300 hover:text-violet-200">Open board →</Link>
            </div>
            {applications.loading && <LoadingBlock />}
            {applications.error && <ErrorBlock message={applications.error} onRetry={applications.refetch} />}
            {!applications.loading && apps.length === 0 && (
              <EmptyState title="No applications yet" description="Prepare your first application package. You will approve every document before submission." action={<Link to="/app/jobs"><GlassButton size="sm">Find a role</GlassButton></Link>} icon={<FileText className="h-6 w-6" />} />
            )}
            <div className="space-y-2">
              {apps.slice(0, 6).map((app) => (
                <Link key={app.id} to={`/app/applications/${app.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3 hover:bg-white/[0.05]">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{app.job?.title || 'Application'}</p>
                    <p className="truncate text-xs text-slate-400">{app.job?.company} · {formatDate(app.updated_at)}</p>
                  </div>
                  <Badge tone={toneForStatus(app.status)}>{app.status}</Badge>
                </Link>
              ))}
            </div>
          </GlassCard>
        </div>

        <div className="space-y-6">
          <GlassCard>
            <div className="mb-3 flex items-center gap-2">
              <Zap className="h-5 w-5 text-amber-300" />
              <h2 className="text-lg font-semibold text-white">Automatic job search</h2>
            </div>
            {auto.loading && <LoadingBlock label="Checking settings…" />}
            {auto.error && <ErrorBlock message={auto.error} onRetry={auto.refetch} />}
            {auto.data && (
              <>
                <div className="mb-4 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div>
                    <p className="text-sm font-medium text-white">{auto.data.mode === 'auto' ? 'Auto-apply' : auto.data.mode === 'semi' ? 'Semi-auto' : 'Manual'}</p>
                    <p className="text-xs text-slate-400">{auto.data.enabled ? 'Enabled' : 'Paused'} · min match {auto.data.min_match}%</p>
                  </div>
                  <Badge tone={auto.data.enabled ? 'emerald' : 'slate'}>{auto.data.enabled ? 'Active' : 'Paused'}</Badge>
                </div>
                <div className="space-y-2 text-xs text-slate-400">
                  {auto.data.safeguards.slice(0, 4).map((safeguard) => (
                    <p key={safeguard} className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />{safeguard}</p>
                  ))}
                </div>
                <Link to="/app/applications?tab=auto" className="mt-4 block"><GlassButton variant="ghost" className="w-full" size="sm">Configure auto-apply</GlassButton></Link>
              </>
            )}
          </GlassCard>

          <GlassCard>
            <div className="mb-3 flex items-center gap-2">
              <Bot className="h-5 w-5 text-violet-300" />
              <h2 className="text-lg font-semibold text-white">Recent agent runs</h2>
            </div>
            {runs.loading && <LoadingBlock label="Loading runs…" />}
            {runs.data && runs.data.length === 0 && <p className="text-sm text-slate-400">No agent runs yet. Open the Agents page to run one.</p>}
            <div className="space-y-2">
              {(runs.data || []).slice(0, 5).map((run) => (
                <div key={run.id} className="flex items-center justify-between rounded-lg border border-white/5 px-3 py-2">
                  <div>
                    <p className="text-sm capitalize text-white">{run.agent_key.replaceAll('_', ' ')}</p>
                    <p className="text-xs text-slate-500">{formatDate(run.started_at)}</p>
                  </div>
                  <Badge tone={run.status === 'succeeded' ? 'emerald' : run.status === 'failed' ? 'rose' : 'amber'}>{run.status}</Badge>
                </div>
              ))}
            </div>
            <Link to="/app/agents" className="mt-4 block"><GlassButton variant="ghost" className="w-full" size="sm">Open agent studio</GlassButton></Link>
          </GlassCard>

          <GlassCard>
            <h2 className="text-lg font-semibold text-white">Next best actions</h2>
            <div className="mt-3 space-y-2">
              {[
                { label: 'Confirm your profile facts', href: '/app/profile', icon: CheckCircle2 },
                { label: 'Generate a tailored resume', href: '/app/documents', icon: FileText },
                { label: 'Review pending approvals', href: '/app/applications?tab=pending', icon: Clock },
                { label: 'Practice an interview answer', href: '/app/career', icon: Activity },
              ].map((item) => {
                const Icon = item.icon
                return (
                  <Link key={item.label} to={item.href} className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white">
                    <Icon className="h-4 w-4 text-violet-300" />{item.label}
                  </Link>
                )
              })}
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  )
}

interface EmployerJob {
  id: string
  title: string
  location: string
  status: string
  posted_at: string
  applications: number
}

interface EmployerApplication {
  id: string
  job_title: string
  candidate_name: string
  status: string
  created_at: string
}

function EmployerDashboard() {
  const company = useApi<{ name: string; verification_status: string; verified: boolean }>('/employer/company')
  const jobs = useApi<EmployerJob[]>('/employer/jobs')
  const apps = useApi<EmployerApplication[]>('/employer/applications')

  return (
    <div>
      <PageHeader
        eyebrow="Employer workspace"
        title="Hiring overview"
        description="Post roles, receive applications, and make human decisions. No AI screening or ranking."
        actions={<Link to="/app/employer?tab=jobs"><GlassButton icon={<Briefcase className="h-4 w-4" />}>Post a job</GlassButton></Link>}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Company" value={company.data?.name || '—'} hint={company.data?.verification_status || 'Loading'} icon={<BuildingIcon />} tone={company.data?.verified ? 'emerald' : 'amber'} />
        <StatCard label="Open jobs" value={(jobs.data || []).filter((j) => j.status === 'open').length} hint={`${(jobs.data || []).length} total posts`} icon={<Briefcase className="h-5 w-5" />} tone="violet" />
        <StatCard label="Applications" value={(apps.data || []).length} hint="Across all your jobs" icon={<Users className="h-5 w-5" />} tone="blue" />
        <StatCard label="In interview" value={(apps.data || []).filter((a) => a.status === 'Interview').length} hint="Shortlisted candidates" icon={<CheckCircle2 className="h-5 w-5" />} tone="emerald" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <GlassCard>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Recent job posts</h2>
            <Link to="/app/employer?tab=jobs" className="text-sm text-violet-300">Manage →</Link>
          </div>
          {jobs.loading && <LoadingBlock />}
          {jobs.error && <ErrorBlock message={jobs.error} onRetry={jobs.refetch} />}
          {(jobs.data || []).slice(0, 6).map((job) => (
            <div key={job.id} className="flex items-center justify-between border-b border-white/5 py-3 last:border-0">
              <div>
                <p className="text-sm font-medium text-white">{job.title}</p>
                <p className="text-xs text-slate-400">{job.location} · {job.applications} applications</p>
              </div>
              <Badge tone={toneForStatus(job.status)}>{job.status}</Badge>
            </div>
          ))}
          {(jobs.data || []).length === 0 && !jobs.loading && <EmptyState title="No jobs posted" description="Create your first role to receive in-platform applications." action={<Link to="/app/employer?tab=jobs"><GlassButton size="sm">Post a job</GlassButton></Link>} icon={<Briefcase className="h-6 w-6" />} />}
        </GlassCard>
        <GlassCard>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Latest applications</h2>
            <Link to="/app/employer?tab=applications" className="text-sm text-violet-300">Open inbox →</Link>
          </div>
          {apps.loading && <LoadingBlock />}
          {apps.error && <ErrorBlock message={apps.error} onRetry={apps.refetch} />}
          {(apps.data || []).slice(0, 6).map((app) => (
            <div key={app.id} className="flex items-center justify-between border-b border-white/5 py-3 last:border-0">
              <div>
                <p className="text-sm font-medium text-white">{app.candidate_name}</p>
                <p className="text-xs text-slate-400">{app.job_title} · {formatDate(app.created_at)}</p>
              </div>
              <Badge tone={toneForStatus(app.status)}>{app.status}</Badge>
            </div>
          ))}
          {(apps.data || []).length === 0 && !apps.loading && <p className="text-sm text-slate-400">No applications yet. Applications appear here after candidates submit.</p>}
        </GlassCard>
      </div>
    </div>
  )
}

interface AdminOverview {
  users: number
  tenants: number
  jobs: number
  applications: number
  open_fraud_reports: number
  open_support_tickets: number
  ai_cost_paise: number
  environment: string
  demo_mode: boolean
  note: string
}

function AdminDashboard() {
  const overview = useApi<AdminOverview>('/admin/overview')
  const audit = useApi<{ entries: number; intact: boolean }>('/admin/audit-logs/verify')

  return (
    <div>
      <PageHeader
        eyebrow="Platform administration"
        title="Operations overview"
        description="Aggregated counts only. Cohorts under five are never broken down."
        actions={<Link to="/app/admin?tab=audit"><GlassButton variant="ghost" icon={<ShieldCheck className="h-4 w-4" />}>Verify audit chain</GlassButton></Link>}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Users" value={overview.data?.users ?? '—'} hint={`${overview.data?.tenants ?? 0} tenants`} icon={<Users className="h-5 w-5" />} tone="violet" />
        <StatCard label="Jobs" value={overview.data?.jobs ?? '—'} hint={`${overview.data?.applications ?? 0} applications`} icon={<Briefcase className="h-5 w-5" />} tone="blue" />
        <StatCard label="Fraud reports" value={overview.data?.open_fraud_reports ?? '—'} hint="Open queue" icon={<ShieldCheck className="h-5 w-5" />} tone="rose" />
        <StatCard label="Support tickets" value={overview.data?.open_support_tickets ?? '—'} hint="Open queue" icon={<Bell className="h-5 w-5" />} tone="amber" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <GlassCard className="lg:col-span-2">
          <h2 className="text-lg font-semibold text-white">Environment</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-xs uppercase tracking-wider text-slate-500">Mode</p>
              <p className="mt-1 font-medium text-white">{overview.data?.environment || '—'}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-xs uppercase tracking-wider text-slate-500">Demo mode</p>
              <p className="mt-1 font-medium text-white">{overview.data?.demo_mode ? 'Enabled' : 'Disabled'}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-xs uppercase tracking-wider text-slate-500">AI cost (paise)</p>
              <p className="mt-1 font-medium text-white">{overview.data?.ai_cost_paise ?? 0}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-xs uppercase tracking-wider text-slate-500">Audit chain</p>
              <p className={`mt-1 font-medium ${audit.data?.intact ? 'text-emerald-300' : 'text-rose-300'}`}>
                {audit.data ? (audit.data.intact ? 'Intact' : 'Broken') : 'Checking…'} · {audit.data?.entries ?? 0} entries
              </p>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-500">{overview.data?.note}</p>
        </GlassCard>
        <GlassCard>
          <h2 className="text-lg font-semibold text-white">Quick links</h2>
          <div className="mt-3 space-y-2">
            {[
              { label: 'User management', href: '/app/admin?tab=users' },
              { label: 'Fraud review queue', href: '/app/admin?tab=fraud' },
              { label: 'Job sources', href: '/app/admin?tab=sources' },
              { label: 'Feature flags', href: '/app/admin?tab=flags' },
              { label: 'AI providers', href: '/app/admin?tab=providers' },
              { label: 'Support tickets', href: '/app/admin?tab=support' },
            ].map((link) => (
              <Link key={link.href} to={link.href} className="flex items-center justify-between rounded-lg px-2 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white">
                {link.label}<ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ))}
          </div>
        </GlassCard>
      </div>
    </div>
  )
}

function BuildingIcon() {
  return <Building2 className="h-5 w-5" />
}
