import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  BarChart3,
  Building2,
  Copy,
  Flag,
  RefreshCw,
  Share2,
  ShieldAlert,
  Sparkles,
  Wallet,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassSelect } from '@/components/glass/GlassInput'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Spinner, formatDate, formatMoney, toneForStatus } from '@/components/ui'
import type { IntelligenceReport, Job } from '@/types'

export default function Intelligence() {
  const [params, setParams] = useSearchParams()
  const jobs = useApi<{ items: Job[] }>('/public/jobs?page_size=50')
  const reports = useApi<IntelligenceReport[]>('/intelligence/reports')
  const [jobId, setJobId] = useState(params.get('job') || '')
  const [report, setReport] = useState<IntelligenceReport | null>(null)
  const [salary, setSalary] = useState<Record<string, unknown> | null>(null)
  const [fraud, setFraud] = useState<Record<string, unknown> | null>(null)
  const [company, setCompany] = useState<Record<string, unknown> | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [compareIds, setCompareIds] = useState<string[]>([])
  const [comparison, setComparison] = useState<{ jobs: IntelligenceReport[] } | null>(null)
  const [shareUrl, setShareUrl] = useState('')

  const jobOptions = useMemo(() => jobs.data?.items || [], [jobs.data])
  const selectedJob = jobOptions.find((job) => job.id === jobId)

  const load = async (id: string, refresh = false) => {
    if (!id) return
    setLoading(true)
    setError('')
    setReport(null)
    setComparison(null)
    try {
      const [reportData, salaryData, fraudData, jobData] = await Promise.all([
        api.get<IntelligenceReport>(`/intelligence/jobs/${id}?depth=deep${refresh ? '&refresh=true' : ''}`),
        api.get<Record<string, unknown>>(`/intelligence/jobs/${id}/salary`),
        api.get<Record<string, unknown>>(`/intelligence/jobs/${id}/fraud`),
        api.get<Job>(`/jobs/${id}`),
      ])
      setReport(reportData)
      setSalary(salaryData)
      setFraud(fraudData)
      try {
        setCompany(await api.get<Record<string, unknown>>(`/intelligence/companies/${encodeURIComponent(jobData.company)}`))
      } catch {
        setCompany(null)
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!jobId && jobOptions.length > 0) {
      setJobId(jobOptions[0].id)
    }
  }, [jobOptions, jobId])

  useEffect(() => {
    if (jobId) {
      const next = new URLSearchParams(params)
      next.set('job', jobId)
      setParams(next, { replace: true })
      void load(jobId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId])

  const generate = async () => {
    if (!jobId) return
    setBusy('generate')
    setError('')
    try {
      const result = await api.post<IntelligenceReport>(`/intelligence/jobs/${jobId}/report`, { depth: 'deep' })
      setReport(result)
      await reports.refetch()
      setMessage('Fresh deep report generated.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const compare = async () => {
    if (compareIds.length < 2) return
    setBusy('compare')
    setError('')
    try {
      const result = await api.post<{ jobs: IntelligenceReport[] }>('/intelligence/compare', { job_ids: compareIds })
      setComparison(result)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const share = async () => {
    if (!report) return
    setBusy('share')
    try {
      const result = await api.post<{ url: string }>(`/intelligence/reports/${report.id}/share`, { expires_in_hours: 72 })
      setShareUrl(`${window.location.origin}${result.url}`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const sections = report?.data.sections || []
  const fraudLevel = String(fraud?.level || 'Insufficient data')
  const signals = (fraud?.signals as { code: string; label?: string; detail?: string }[] | undefined) || []

  return (
    <div>
      <PageHeader
        eyebrow="Explainable intelligence"
        title="Job intelligence"
        description="A 20-section report covering fit, salary, company reputation, freshness, duplication, fraud and resume improvements."
        actions={
          <>
            <GlassButton variant="ghost" onClick={generate} disabled={!jobId || busy === 'generate'} icon={busy === 'generate' ? <Spinner /> : <Sparkles className="h-4 w-4" />}>Generate deep report</GlassButton>
            <GlassButton variant="ghost" onClick={() => jobId && load(jobId, true)} icon={<RefreshCw className="h-4 w-4" />}>Refresh</GlassButton>
          </>
        }
      />

      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4">
          <GlassCard>
            <h2 className="mb-3 text-sm font-semibold text-white">Choose a role</h2>
            <GlassSelect value={jobId} onChange={(e) => setJobId(e.target.value)}>
              <option value="">Select a job…</option>
              {jobOptions.map((job) => <option key={job.id} value={job.id}>{job.title} — {job.company}</option>)}
            </GlassSelect>
            {selectedJob && (
              <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-sm font-medium text-white">{selectedJob.title}</p>
                <p className="text-xs text-slate-400">{selectedJob.company} · {selectedJob.location}</p>
                <p className="mt-1 text-xs text-emerald-300">{formatMoney(selectedJob.salary_min, selectedJob.currency)} – {formatMoney(selectedJob.salary_max, selectedJob.currency)}</p>
              </div>
            )}
          </GlassCard>

          <GlassCard>
            <h2 className="mb-3 text-sm font-semibold text-white">Compare roles</h2>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {jobOptions.map((job) => (
                <label key={job.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-300 hover:bg-white/5">
                  <input
                    type="checkbox"
                    checked={compareIds.includes(job.id)}
                    onChange={(e) => {
                      setCompareIds((prev) => e.target.checked ? [...prev.slice(0, 3), job.id] : prev.filter((id) => id !== job.id))
                    }}
                  />
                  <span className="truncate">{job.title} · {job.company}</span>
                </label>
              ))}
            </div>
            <GlassButton size="sm" className="mt-3 w-full" disabled={compareIds.length < 2 || busy === 'compare'} onClick={compare}>{busy === 'compare' ? 'Comparing…' : 'Compare selected'}</GlassButton>
          </GlassCard>

          <GlassCard>
            <h2 className="mb-3 text-sm font-semibold text-white">Saved reports</h2>
            <div className="space-y-2">
              {(reports.data || []).slice(0, 8).map((item) => (
                <button key={item.id} onClick={() => setJobId(item.job_id)} className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/5 px-2 py-2 text-left hover:bg-white/5">
                  <div>
                    <p className="text-xs text-white">{item.recommendation}</p>
                    <p className="text-[10px] text-slate-500">{item.depth} · {formatDate(item.created_at)}</p>
                  </div>
                  <Badge tone={item.stale ? 'amber' : 'emerald'}>{item.stale ? 'Stale' : 'Fresh'}</Badge>
                </button>
              ))}
              {(reports.data || []).length === 0 && <p className="text-xs text-slate-500">No saved reports yet.</p>}
            </div>
          </GlassCard>
        </div>

        <div className="space-y-4">
          {!jobId && <GlassCard><EmptyState title="Select a job" description="Pick a role to view or generate its intelligence report." icon={<BarChart3 className="h-6 w-6" />} /></GlassCard>}
          {loading && <LoadingBlock label="Building the report…" />}
          {!loading && jobId && !report && !error && <GlassCard><EmptyState title="No report yet" description="Generate a deep report for this role." action={<GlassButton onClick={generate}>Generate report</GlassButton>} icon={<Sparkles className="h-6 w-6" />} /></GlassCard>}
          {report && (
            <>
              <GlassCard variant="strong">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-violet-400">{selectedJob?.company}</p>
                    <h2 className="mt-1 text-2xl font-bold text-white">{selectedJob?.title}</h2>
                    <p className="mt-1 text-sm text-slate-400">Match {report.match_score.toFixed(1)}% · confidence {report.confidence.toFixed(0)}% · generated {formatDate(report.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={toneForStatus(report.recommendation)}>{report.recommendation}</Badge>
                    <GlassButton size="sm" variant="ghost" onClick={share} disabled={busy === 'share'} icon={<Share2 className="h-3.5 w-3.5" />}>Share</GlassButton>
                  </div>
                </div>
                {shareUrl && (
                  <div className="mt-3 flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] p-2">
                    <Copy className="h-3.5 w-3.5 text-slate-500" />
                    <input readOnly value={shareUrl} className="flex-1 bg-transparent text-xs text-slate-300 outline-none" />
                  </div>
                )}
              </GlassCard>

              <div className="grid gap-4 sm:grid-cols-3">
                <GlassCard>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><ShieldAlert className="h-4 w-4 text-rose-300" /> Fraud</h3>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-xs text-slate-400">Risk</span>
                    <Badge tone={fraudLevel === 'High' ? 'rose' : fraudLevel === 'Elevated' ? 'amber' : fraudLevel === 'Low' ? 'emerald' : 'slate'}>{fraudLevel}</Badge>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">{signals.length ? `${signals.length} signal(s) detected` : 'No signals detected'}</p>
                </GlassCard>
                <GlassCard>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Wallet className="h-4 w-4 text-emerald-300" /> Salary</h3>
                  <p className="mt-2 text-xs text-slate-400">Status: {String(salary?.status || 'unknown')}</p>
                  {typeof salary?.market === 'object' && salary?.market !== null && (
                    <p className="mt-1 text-xs text-slate-300">{Object.entries(salary.market as Record<string, unknown>).slice(0, 2).map(([k, v]) => `${k.replaceAll('_', ' ')}: ${String(v)}`).join(' · ')}</p>
                  )}
                  {salary?.sample_size !== undefined && <p className="mt-1 text-[11px] text-slate-500">Sample: {String(salary.sample_size)}</p>}
                </GlassCard>
                <GlassCard>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Building2 className="h-4 w-4 text-violet-300" /> Company</h3>
                  <p className="mt-2 text-xs text-slate-300">{String(company?.name || selectedJob?.company || 'Unknown')}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{String(company?.industry || company?.note || 'No verified profile')}</p>
                </GlassCard>
              </div>

              {comparison && (
                <GlassCard>
                  <h3 className="mb-3 text-lg font-semibold text-white">Side-by-side comparison</h3>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                    {comparison.jobs.map((item) => (
                      <div key={item.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <p className="text-xs text-slate-500">{item.job_id.slice(0, 8)}</p>
                        <p className="mt-1 text-2xl font-bold text-white">{Math.round(item.match_score)}</p>
                        <Badge tone={toneForStatus(item.recommendation)}>{item.recommendation}</Badge>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              )}

              {signals.length > 0 && (
                <GlassCard>
                  <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-white"><Flag className="h-5 w-5 text-rose-300" /> Fraud signals</h3>
                  <div className="grid gap-2 md:grid-cols-2">
                    {signals.map((signal) => (
                      <div key={signal.code} className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3">
                        <p className="text-sm font-medium text-rose-200">{signal.label || signal.code.replaceAll('_', ' ')}</p>
                        {signal.detail && <p className="mt-1 text-xs text-slate-400">{signal.detail}</p>}
                      </div>
                    ))}
                  </div>
                </GlassCard>
              )}

              <GlassCard>
                <h3 className="mb-4 text-lg font-semibold text-white">All report sections</h3>
                <div className="grid gap-3 md:grid-cols-2">
                  {sections.map((section) => (
                    <div key={section.key} className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-white">{section.title}</p>
                        <Badge tone={section.status === 'available' ? 'emerald' : 'slate'}>{section.status}</Badge>
                      </div>
                      {section.summary && <p className="mt-1 text-xs leading-relaxed text-slate-400">{section.summary}</p>}
                      {section.data !== undefined && section.data !== null && typeof section.data === 'object' && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] text-violet-300">View data</summary>
                          <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-slate-950/50 p-2 text-[10px] text-slate-400">{JSON.stringify(section.data, null, 2)}</pre>
                        </details>
                      )}
                    </div>
                  ))}
                </div>
              </GlassCard>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
