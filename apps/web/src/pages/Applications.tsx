import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ListChecks,
  Pause,
  Play,
  Settings2,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput, GlassSelect, GlassTextarea } from '@/components/glass/GlassInput'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Tabs, formatDate, formatDateTime, toneForStatus } from '@/components/ui'
import type { Application } from '@/types'

interface AutoSettings {
  mode: 'manual' | 'semi' | 'auto'
  enabled: boolean
  auto_approve: boolean
  min_match: number
  max_per_day: number
  max_per_week: number
  blocked_companies: string[]
  excluded_keywords: string[]
  dry_run: boolean
  require_low_fraud: boolean
  consent_at?: string | null
  safeguards: string[]
}

interface AutoRun {
  id: string
  status: string
  stats: Record<string, unknown>
  log: { job_id: string; title: string; action: string; reason?: string; match?: number }[]
  started_at: string
  finished_at?: string
}

const boardColumns = ['Discovered', 'Analyzed', 'Matched', 'Shortlisted', 'Resume Generated', 'Cover Letter Generated', 'Pending Approval', 'Approved', 'Submitted', 'Interview', 'Offer', 'Closed']

export default function Applications() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'board'
  const [apps, setApps] = useState<Application[]>([])
  const [board, setBoard] = useState<Record<string, Application[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [list, kanban] = await Promise.all([
        api.get<Application[]>('/applications'),
        api.get<{ board: Record<string, Application[]> }>('/applications/kanban'),
      ])
      setApps(list)
      setBoard(kanban.board)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const setTab = (next: string) => {
    const newParams = new URLSearchParams(params)
    newParams.set('tab', next)
    setParams(newParams)
  }

  const pending = apps.filter((app) => app.status === 'Pending Approval')
  const filtered = apps.filter((app) => {
    if (!filter) return true
    const haystack = `${app.job?.title} ${app.job?.company} ${app.status}`.toLowerCase()
    return haystack.includes(filter.toLowerCase())
  })

  return (
    <div>
      <PageHeader
        eyebrow="Application manager"
        title="Applications"
        description="A guarded state machine from discovery to offer. Every submission requires a valid approval snapshot."
        actions={<Link to="/app/jobs"><GlassButton icon={<Sparkles className="h-4 w-4" />}>Find more roles</GlassButton></Link>}
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        {[
          { label: 'Total', value: apps.length, tone: 'violet' as const },
          { label: 'Pending approval', value: pending.length, tone: 'amber' as const },
          { label: 'Submitted', value: apps.filter((a) => ['Submitted', 'Interview', 'Offer', 'Accepted'].includes(a.status)).length, tone: 'emerald' as const },
          { label: 'Closed', value: apps.filter((a) => ['Rejected', 'Withdrawn', 'Declined', 'Rejected by User', 'Archived'].includes(a.status)).length, tone: 'rose' as const },
        ].map((stat) => (
          <div key={stat.label} className="glass-panel-subtle flex items-center justify-between p-4">
            <span className="text-sm text-slate-400">{stat.label}</span>
            <Badge tone={stat.tone}>{stat.value}</Badge>
          </div>
        ))}
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'board', label: 'Board', count: apps.length },
          { key: 'list', label: 'List', count: apps.length },
          { key: 'pending', label: 'Pending approvals', count: pending.length },
          { key: 'auto', label: 'Auto-apply' },
          { key: 'rules', label: 'State machine' },
        ]}
      />

      {error && <ErrorBlock message={error} onRetry={load} />}
      {loading && <LoadingBlock label="Loading applications…" />}

      {!loading && tab === 'board' && (
        <div className="grid gap-4 overflow-x-auto pb-4 lg:grid-cols-3 xl:grid-cols-4">
          {boardColumns.map((column) => (
            <div key={column} className="min-w-[260px] rounded-2xl border border-white/10 bg-white/[0.02] p-3">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">{column}</h3>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-slate-300">{board[column]?.length || 0}</span>
              </div>
              <div className="space-y-2">
                {(board[column] || []).map((app) => <ApplicationMini key={app.id} app={app} />)}
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && tab === 'list' && (
        <GlassCard padding="none">
          <div className="border-b border-white/10 p-4">
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by role, company or status…" className="glass-input" />
          </div>
          <div className="divide-y divide-white/5">
            {filtered.map((app) => (
              <Link key={app.id} to={`/app/applications/${app.id}`} className="flex flex-col gap-2 p-4 hover:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium text-white">{app.job?.title || 'Application'}</p>
                  <p className="text-sm text-slate-400">{app.job?.company} · {app.source} · {formatDate(app.updated_at)}</p>
                </div>
                <div className="flex items-center gap-2">
                  {app.match && <Badge tone="violet">{Math.round(app.match.score)}% match</Badge>}
                  <Badge tone={toneForStatus(app.status)}>{app.status}</Badge>
                  <ArrowRight className="h-4 w-4 text-slate-500" />
                </div>
              </Link>
            ))}
            {filtered.length === 0 && <div className="p-8"><EmptyState title="No applications" description="Prepare an application from any job detail page." icon={<ListChecks className="h-6 w-6" />} /></div>}
          </div>
        </GlassCard>
      )}

      {!loading && tab === 'pending' && (
        <div className="space-y-3">
          {pending.length === 0 && <EmptyState title="Nothing waiting" description="New prepared packages will appear here for explicit approval." icon={<CheckCircle2 className="h-6 w-6" />} />}
          {pending.map((app) => <ApplicationMini key={app.id} app={app} expanded />)}
        </div>
      )}

      {tab === 'auto' && <AutoApplyPanel onChanged={load} />}
      {tab === 'rules' && <StateMachinePanel />}
    </div>
  )
}

function ApplicationMini({ app, expanded }: { app: Application; expanded?: boolean }) {
  return (
    <Link to={`/app/applications/${app.id}`} className="block rounded-xl border border-white/10 bg-white/[0.03] p-3 transition hover:border-violet-500/30 hover:bg-white/[0.06]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-white">{app.job?.title || 'Application'}</p>
          <p className="truncate text-xs text-slate-400">{app.job?.company}</p>
        </div>
        {app.match && <Badge tone="violet">{Math.round(app.match.score)}%</Badge>}
      </div>
      {expanded && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Badge tone={toneForStatus(app.status)}>{app.status}</Badge>
          {app.approval && <Badge tone={app.approval.expired ? 'rose' : 'emerald'}>{app.approval.expired ? 'Approval expired' : 'Approval valid'}</Badge>}
          <span className="text-xs text-slate-500">{formatDate(app.updated_at)}</span>
        </div>
      )}
    </Link>
  )
}

function AutoApplyPanel({ onChanged }: { onChanged: () => Promise<void> }) {
  const settings = useApi<AutoSettings>('/applications/auto-apply/settings')
  const runs = useApi<AutoRun[]>('/applications/auto-apply/runs')
  const [form, setForm] = useState<AutoSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [lastRun, setLastRun] = useState<AutoRun | null>(null)
  const [consent, setConsent] = useState(false)
  const [limit, setLimit] = useState(3)
  const [dryRun, setDryRun] = useState(true)

  useEffect(() => {
    if (settings.data) {
      setForm(settings.data)
      setDryRun(settings.data.dry_run)
    }
  }, [settings.data])

  if (settings.loading) return <LoadingBlock label="Loading auto-apply safeguards…" />
  if (settings.error) return <ErrorBlock message={settings.error} onRetry={settings.refetch} />
  if (!form) return null

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      await api.put('/applications/auto-apply/settings', {
        mode: form.mode,
        enabled: form.enabled,
        auto_approve: form.auto_approve,
        min_match: form.min_match,
        max_per_day: form.max_per_day,
        max_per_week: form.max_per_week,
        blocked_companies: form.blocked_companies,
        excluded_keywords: form.excluded_keywords,
        dry_run: form.dry_run,
        require_low_fraud: form.require_low_fraud,
        consent,
      })
      setMessage('Auto-apply settings saved.')
      setConsent(false)
      await settings.refetch()
      await runs.refetch()
      await onChanged()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const run = async () => {
    setRunning(true)
    setError('')
    setMessage('')
    try {
      const result = await api.post<AutoRun & { run_id: string }>('/applications/auto-apply/run', { limit, dry_run: dryRun })
      setLastRun({ ...result, id: result.run_id })
      setMessage(`Run completed: ${String(result.stats.prepared ?? 0)} prepared, ${String(result.stats.submitted ?? 0)} submitted, ${String(result.stats.skipped ?? 0)} skipped.`)
      await runs.refetch()
      await onChanged()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setRunning(false)
    }
  }

  const pause = async () => {
    try {
      await api.post('/applications/auto-apply/pause')
      setMessage('Auto-apply paused. Nothing will submit until you re-enable it.')
      await settings.refetch()
      await onChanged()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <GlassCard>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Zap className="h-5 w-5 text-amber-300" /> Automatic job search & apply</h2>
            <p className="mt-1 text-sm text-slate-400">Opt-in only. Every submission still needs a valid approval snapshot.</p>
          </div>
          <Badge tone={form.enabled ? 'emerald' : 'slate'}>{form.enabled ? 'Enabled' : 'Paused'}</Badge>
        </div>
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <GlassSelect label="Mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as AutoSettings['mode'] })}>
              <option value="manual">Manual — prepare only on request</option>
              <option value="semi">Semi-auto — prepare and wait for approval</option>
              <option value="auto">Auto-apply — approve and submit eligible roles</option>
            </GlassSelect>
            <GlassInput label="Minimum match" type="number" min={0} max={100} value={form.min_match} onChange={(e) => setForm({ ...form, min_match: Number(e.target.value) })} />
            <GlassInput label="Max per day" type="number" min={1} max={50} value={form.max_per_day} onChange={(e) => setForm({ ...form, max_per_day: Number(e.target.value) })} />
            <GlassInput label="Max per week" type="number" min={1} max={200} value={form.max_per_week} onChange={(e) => setForm({ ...form, max_per_week: Number(e.target.value) })} />
          </div>
          <GlassTextarea label="Blocked companies (one per line)" rows={2} value={form.blocked_companies.join('\n')} onChange={(e) => setForm({ ...form, blocked_companies: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) })} />
          <GlassTextarea label="Excluded keywords (one per line)" rows={2} value={form.excluded_keywords.join('\n')} onChange={(e) => setForm({ ...form, excluded_keywords: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) })} />
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-300">
              <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} className="h-4 w-4" /> Enabled
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-300">
              <input type="checkbox" checked={form.dry_run} onChange={(e) => setForm({ ...form, dry_run: e.target.checked })} className="h-4 w-4" /> Dry run
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-300">
              <input type="checkbox" checked={form.auto_approve} onChange={(e) => setForm({ ...form, auto_approve: e.target.checked })} className="h-4 w-4" /> Auto-approve (auto mode)
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-300">
              <input type="checkbox" checked={form.require_low_fraud} onChange={(e) => setForm({ ...form, require_low_fraud: e.target.checked })} className="h-4 w-4" /> Require low fraud
            </label>
          </div>
          {!form.consent_at && (
            <label className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4" />
              I explicitly consent to automated preparation. I understand auto-apply only submits to authorized in-platform jobs, external portals are never bot-driven, and I can pause at any time.
            </label>
          )}
          {error && <p className="text-sm text-rose-300">{error}</p>}
          {message && <p className="text-sm text-emerald-300">{message}</p>}
          <div className="flex flex-wrap gap-2">
            <GlassButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</GlassButton>
            <GlassButton type="button" variant="ghost" onClick={pause} icon={<Pause className="h-4 w-4" />}>Pause</GlassButton>
          </div>
        </form>
      </GlassCard>

      <div className="space-y-4">
        <GlassCard>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Play className="h-4 w-4 text-emerald-300" /> Run now</h3>
          <div className="space-y-3">
            <GlassInput label="Max roles this run" type="number" min={1} max={20} value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} className="h-4 w-4" /> Dry run (no records created)
            </label>
            <GlassButton onClick={run} disabled={running} className="w-full" icon={<Play className="h-4 w-4" />}>{running ? 'Running…' : 'Run automatic search'}</GlassButton>
          </div>
          {lastRun && (
            <div className="mt-4 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Last run log</p>
              {lastRun.log.slice(0, 8).map((entry, index) => (
                <div key={`${entry.job_id}-${index}`} className="flex items-start justify-between gap-2 rounded-lg border border-white/5 px-2 py-1.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs text-white">{entry.title}</p>
                    <p className="truncate text-[11px] text-slate-500">{entry.reason || `match ${entry.match?.toFixed?.(1) ?? entry.match ?? ''}`}</p>
                  </div>
                  <Badge tone={entry.action === 'submitted' ? 'emerald' : entry.action === 'skipped' ? 'amber' : entry.action === 'failed' ? 'rose' : 'slate'}>{entry.action}</Badge>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><ShieldCheck className="h-4 w-4 text-emerald-300" /> Built-in safeguards</h3>
          <div className="space-y-2">
            {form.safeguards.map((safeguard) => <p key={safeguard} className="flex items-start gap-2 text-xs text-slate-400"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />{safeguard}</p>)}
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="mb-3 text-sm font-semibold text-white">Recent runs</h3>
          {runs.loading && <p className="text-xs text-slate-500">Loading…</p>}
          {(runs.data || []).slice(0, 5).map((run) => (
            <div key={run.id} className="border-b border-white/5 py-2 last:border-0">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">{formatDateTime(run.started_at)}</span>
                <Badge tone={run.status === 'completed' ? 'emerald' : 'amber'}>{run.status}</Badge>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{String(run.stats.prepared ?? 0)} prepared · {String(run.stats.submitted ?? 0)} submitted · {String(run.stats.skipped ?? 0)} skipped</p>
            </div>
          ))}
          {(runs.data || []).length === 0 && !runs.loading && <p className="text-xs text-slate-500">No runs yet.</p>}
        </GlassCard>
      </div>
    </div>
  )
}

function StateMachinePanel() {
  const rules = useApi<{ states: string[]; transitions: Record<string, string[]>; rules: string[] }>('/applications/state-machine')
  if (rules.loading) return <LoadingBlock />
  if (rules.error) return <ErrorBlock message={rules.error} onRetry={rules.refetch} />
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <GlassCard>
        <h2 className="text-lg font-semibold text-white">Allowed transitions</h2>
        <div className="mt-4 space-y-3">
          {Object.entries(rules.data?.transitions || {}).map(([from, to]) => (
            <div key={from} className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
              <p className="text-sm font-medium text-white">{from}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {to.length === 0 ? <Badge>Terminal state</Badge> : to.map((status) => <Badge key={status} tone={toneForStatus(status)}>{status}</Badge>)}
              </div>
            </div>
          ))}
        </div>
      </GlassCard>
      <GlassCard>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Settings2 className="h-5 w-5 text-violet-300" /> Rules</h2>
        <div className="mt-3 space-y-2">
          {(rules.data?.rules || []).map((rule) => <p key={rule} className="flex items-start gap-2 text-sm text-slate-400"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />{rule}</p>)}
        </div>
        <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
          <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" /> Immutable approval</p>
          <p className="mt-1">Editing any document after approval changes its hash and invalidates the snapshot. You must approve again.</p>
        </div>
      </GlassCard>
    </div>
  )
}
