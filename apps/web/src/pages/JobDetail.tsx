import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  BookmarkCheck,
  Building2,
  CheckCircle2,
  FileText,
  Flag,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, Modal, Progress, ScoreRing, formatDate, formatMoney, toneForStatus } from '@/components/ui'
import type { IntelligenceReport, Job } from '@/types'

export default function JobDetail() {
  const { jobId } = useParams()
  const navigate = useNavigate()
  const job = useApi<Job>(jobId ? `/jobs/${jobId}` : null)
  const report = useApi<IntelligenceReport>(jobId ? `/intelligence/jobs/${jobId}?depth=deep` : null)
  const salary = useApi<Record<string, unknown>>(jobId ? `/intelligence/jobs/${jobId}/salary` : null)
  const fraud = useApi<Record<string, unknown>>(jobId ? `/intelligence/jobs/${jobId}/fraud` : null)
  const company = useApi<Record<string, unknown>>(job?.data ? `/intelligence/companies/${encodeURIComponent(job.data.company)}` : null)
  const [saved, setSaved] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [reportOpen, setReportOpen] = useState(false)
  const [fraudReason, setFraudReason] = useState('')
  const [fraudSent, setFraudSent] = useState(false)

  if (job.loading) return <LoadingBlock label="Loading role and match evidence…" />
  if (job.error) return <ErrorBlock message={job.error} onRetry={job.refetch} />
  if (!job.data) return <EmptyState title="Job not found" description="This role may have been closed or removed." icon={<FileText className="h-6 w-6" />} />

  const data = job.data
  const match = data.match
  const reportData = report.data?.data
  const fraudLevel = String(fraud.data?.level || match?.fraud?.level || 'Insufficient data')
  const signals = (fraud.data?.signals as { code: string; label?: string; detail?: string }[] | undefined) || []

  const toggleSave = async () => {
    try {
      if (saved) {
        await api.del(`/jobs/${data.id}/save`)
        setSaved(false)
      } else {
        await api.post(`/jobs/${data.id}/save`)
        setSaved(true)
      }
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const prepare = async () => {
    setPreparing(true)
    setError('')
    setMessage('')
    try {
      const response = await api.post<{ application: { id: string } }>('/applications', { job_id: data.id })
      navigate(`/app/applications/${response.application.id}`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setPreparing(false)
    }
  }

  const submitFraudReport = async (event: React.FormEvent) => {
    event.preventDefault()
    try {
      await api.post('/intelligence/fraud/report', { job_id: data.id, reason: fraudReason })
      setFraudSent(true)
      setFraudReason('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div>
      <Link to="/app/jobs" className="mb-5 inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Back to discovery
      </Link>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <GlassCard variant="strong">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-violet-300">{data.company}</p>
                  {data.is_demo && <Badge tone="amber">Demo record</Badge>}
                  <Badge tone={data.submission_mode === 'internal' ? 'emerald' : 'slate'}>{data.submission_mode === 'internal' ? 'In-platform apply' : 'External apply'}</Badge>
                </div>
                <h1 className="mt-2 text-3xl font-bold text-white">{data.title}</h1>
                <p className="mt-2 flex flex-wrap items-center gap-3 text-sm text-slate-400">
                  <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{data.location}</span>
                  <span>{data.remote_mode}</span>
                  <span>{data.employment_type.replace('_', ' ')}</span>
                  <span>{data.seniority}</span>
                </p>
                <p className="mt-3 text-lg font-semibold text-emerald-300">{formatMoney(data.salary_min, data.currency)} – {formatMoney(data.salary_max, data.currency)}</p>
                <p className="mt-1 text-xs text-slate-500">Posted {formatDate(data.posted_at)} · Source: {data.source_key}</p>
              </div>
              {match && <ScoreRing score={match.score} size={108} />}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <GlassButton onClick={prepare} disabled={preparing} icon={<Sparkles className="h-4 w-4" />}>
                {preparing ? 'Preparing package…' : 'Prepare application'}
              </GlassButton>
              <GlassButton variant="ghost" onClick={toggleSave} icon={saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}>
                {saved ? 'Saved' : 'Save job'}
              </GlassButton>
              {data.apply_url && (
                <a href={data.apply_url} target="_blank" rel="noreferrer">
                  <GlassButton variant="outline">Open original posting</GlassButton>
                </a>
              )}
            </div>
            {message && <p className="mt-3 text-sm text-emerald-300">{message}</p>}
            {error && <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
          </GlassCard>

          {match && (
            <GlassCard>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-white">Why this matches</h2>
                  <p className="text-sm text-slate-400">Version {match.scoring_version} · {match.confidence.toFixed(0)}% confidence · {match.recommendation}</p>
                </div>
                <Badge tone={toneForStatus(match.recommendation)}>{match.recommendation}</Badge>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {Object.entries(match.category_scores).map(([key, value]) => (
                  <div key={key}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="capitalize text-slate-300">{key.replaceAll('_', ' ')}</span>
                      <span className="text-slate-400">{Math.round(value)}</span>
                    </div>
                    <Progress value={value} tone={value >= 80 ? 'emerald' : value >= 60 ? 'violet' : 'amber'} />
                  </div>
                ))}
              </div>
              <div className="mt-5 space-y-2">
                {((match.evidence.mandatory_skills as { skill: string; status: string; evidence?: string }[] | undefined) || []).map((item) => (
                  <div key={item.skill} className="flex items-start justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2">
                    <div>
                      <p className="text-sm font-medium text-white">{item.skill}</p>
                      <p className="text-xs text-slate-400">{item.evidence || 'No evidence recorded'}</p>
                    </div>
                    <Badge tone={item.status === 'confirmed' ? 'emerald' : item.status === 'partial' ? 'amber' : 'rose'}>{item.status}</Badge>
                  </div>
                ))}
              </div>
              {Array.isArray(match.failed_hard_filters) && match.failed_hard_filters.length > 0 && (
                <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
                  <p className="font-medium">Hard filters failed</p>
                  <ul className="mt-1 list-disc pl-5">{match.failed_hard_filters.map((filter) => <li key={filter}>{filter}</li>)}</ul>
                </div>
              )}
            </GlassCard>
          )}

          <GlassCard>
            <h2 className="text-lg font-semibold text-white">Role description</h2>
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-300">{data.description}</p>
            {data.requirements && data.requirements.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-medium text-white">Requirements</p>
                <ul className="mt-2 space-y-1 text-sm text-slate-400">{data.requirements.map((req) => <li key={req} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />{req}</li>)}</ul>
              </div>
            )}
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-500">Required skills</p>
                <div className="mt-2 flex flex-wrap gap-1.5">{data.required_skills.map((skill) => <Badge key={skill} tone="violet">{skill}</Badge>)}</div>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-500">Preferred skills</p>
                <div className="mt-2 flex flex-wrap gap-1.5">{data.preferred_skills.map((skill) => <Badge key={skill}>{skill}</Badge>)}</div>
              </div>
            </div>
          </GlassCard>

          {reportData && (
            <GlassCard>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-white">20-section intelligence report</h2>
                  <p className="text-sm text-slate-400">Generated {report.data ? formatDate(report.data.created_at) : ''} · {report.data?.depth} depth</p>
                </div>
                <Link to={`/app/intelligence?job=${data.id}`}><GlassButton variant="ghost" size="sm">Open full report</GlassButton></Link>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {reportData.sections.map((section) => (
                  <div key={section.key} className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-white">{section.title}</p>
                      <Badge tone={section.status === 'available' ? 'emerald' : 'slate'}>{section.status}</Badge>
                    </div>
                    {section.summary && <p className="mt-1 text-xs leading-relaxed text-slate-400">{section.summary}</p>}
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>

        <aside className="space-y-4">
          <GlassCard>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><ShieldAlert className="h-4 w-4 text-rose-300" /> Fraud assessment</h3>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm text-slate-300">Risk level</span>
              <Badge tone={fraudLevel === 'High' ? 'rose' : fraudLevel === 'Elevated' ? 'amber' : fraudLevel === 'Low' ? 'emerald' : 'slate'}>{fraudLevel}</Badge>
            </div>
            {signals.length > 0 ? (
              <div className="space-y-2">
                {signals.map((signal) => (
                  <div key={signal.code} className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-2">
                    <p className="text-xs font-medium text-rose-200">{signal.label || signal.code.replaceAll('_', ' ')}</p>
                    {signal.detail && <p className="text-[11px] text-slate-400">{signal.detail}</p>}
                  </div>
                ))}
              </div>
            ) : <p className="text-xs text-slate-500">No fraud signals were detected. This is not a guarantee.</p>}
            <GlassButton variant="ghost" size="sm" className="mt-3 w-full" onClick={() => setReportOpen(true)} icon={<Flag className="h-3.5 w-3.5" />}>Report this job</GlassButton>
          </GlassCard>

          <GlassCard>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Wallet className="h-4 w-4 text-emerald-300" /> Salary intelligence</h3>
            {salary.loading && <p className="text-xs text-slate-500">Calculating…</p>}
            {salary.data && (
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-slate-400">Status</span><Badge tone={salary.data.status === 'available' ? 'emerald' : 'amber'}>{String(salary.data.status)}</Badge></div>
                {typeof salary.data.market === 'object' && salary.data.market !== null && Object.entries(salary.data.market as Record<string, unknown>).map(([key, value]) => (
                  <div key={key} className="flex justify-between text-xs"><span className="capitalize text-slate-400">{key.replaceAll('_', ' ')}</span><span className="text-slate-200">{String(value)}</span></div>
                ))}
                {Boolean(salary.data.note) && <p className="text-xs text-slate-500">{String(salary.data.note)}</p>}
                {salary.data.sample_size !== undefined && <p className="text-xs text-slate-500">Sample size: {String(salary.data.sample_size)}</p>}
              </div>
            )}
          </GlassCard>

          {company.data && (
            <GlassCard>
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Building2 className="h-4 w-4 text-violet-300" /> Company intelligence</h3>
              <p className="text-sm font-medium text-white">{String(company.data.name || data.company)}</p>
              <p className="mt-1 text-xs text-slate-400">{String(company.data.description || company.data.note || 'No verified company profile is available.')}</p>
              <div className="mt-3 space-y-1 text-xs text-slate-400">
                {Boolean(company.data.industry) && <p>Industry: {String(company.data.industry)}</p>}
                {Boolean(company.data.size) && <p>Size: {String(company.data.size)}</p>}
                {Boolean(company.data.headquarters) && <p>HQ: {String(company.data.headquarters)}</p>}
                {company.data.confidence !== undefined && <p>Confidence: {String(company.data.confidence)}</p>}
              </div>
            </GlassCard>
          )}

          <GlassCard>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><TrendingUp className="h-4 w-4 text-blue-300" /> Next steps</h3>
            <div className="space-y-2">
              <Link to={`/app/documents?job=${data.id}`} className="flex items-center gap-2 text-sm text-violet-300 hover:text-violet-200"><FileText className="h-4 w-4" />Generate tailored documents</Link>
              <Link to={`/app/career?job=${data.id}`} className="flex items-center gap-2 text-sm text-violet-300 hover:text-violet-200"><BadgeCheck className="h-4 w-4" />Practice interview questions</Link>
              <Link to={`/app/intelligence?job=${data.id}`} className="flex items-center gap-2 text-sm text-violet-300 hover:text-violet-200"><ShieldCheck className="h-4 w-4" />Review the full report</Link>
            </div>
          </GlassCard>
        </aside>
      </div>

      <Modal open={reportOpen} onClose={() => setReportOpen(false)} title="Report a suspicious job">
        <form onSubmit={submitFraudReport} className="space-y-3">
          <p className="text-sm text-slate-400">Describe what looks wrong. Reports go to the admin review queue and do not automatically change the listing.</p>
          <textarea required rows={4} value={fraudReason} onChange={(e) => setFraudReason(e.target.value)} placeholder="Requests an upfront fee, asks for bank details…" className="glass-input" />
          {fraudSent && <p className="text-sm text-emerald-300">Report received for review.</p>}
          <div className="flex justify-end gap-2">
            <GlassButton type="button" variant="ghost" onClick={() => setReportOpen(false)}>Close</GlassButton>
            <GlassButton type="submit">Submit report</GlassButton>
          </div>
        </form>
      </Modal>
    </div>
  )
}
