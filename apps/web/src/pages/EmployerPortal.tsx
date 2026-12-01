import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput, GlassSelect, GlassTextarea } from '@/components/glass/GlassInput'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Tabs, formatDate, formatMoney, formatDateTime, toneForStatus } from '@/components/ui'

interface Company {
  id: string
  name: string
  domain: string
  website: string
  description: string
  verified: boolean
  verification_status: string
  note: string
}

interface EmployerJob {
  id: string
  title: string
  location: string
  status: string
  posted_at: string
  applications: number
  is_demo: boolean
  salary_min: number
  salary_max: number
  currency: string
}

interface EmployerApplication {
  id: string
  job_id: string
  job_title: string
  candidate_name: string
  candidate_email: string
  status: string
  submitted_at: string | null
  created_at: string
  has_resume: boolean
  has_cover_letter: boolean
}

interface ApplicationDetail {
  id: string
  status: string
  submitted_at: string | null
  job: { id: string; title: string }
  resume_document_id: string | null
  cover_letter_document_id: string | null
  events: { to: string; actor: string; reason: string; created_at: string }[]
  note: string
}

interface CreateResult {
  id: string
  status: string
  submission_mode: string
  ats: Record<string, unknown>
  inclusive_language_flags: string[]
  fraud_screen: Record<string, unknown>
  note: string
}

const emptyJob = {
  title: '',
  description: '',
  location: '',
  country: 'India',
  remote_mode: 'onsite',
  employment_type: 'full_time',
  seniority: 'mid',
  salary_min: 0,
  salary_max: 0,
  currency: 'INR',
  required_skills: '',
  preferred_skills: '',
  requirements: '',
  min_experience: 0,
  education_level: '',
  contact_email: '',
  expires_in_days: 30,
}

export default function EmployerPortal() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'company'
  const company = useApi<Company>('/employer/company')
  const jobs = useApi<EmployerJob[]>('/employer/jobs')
  const applications = useApi<EmployerApplication[]>('/employer/applications')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const setTab = (next: string) => {
    const nextParams = new URLSearchParams(params)
    nextParams.set('tab', next)
    setParams(nextParams)
  }

  return (
    <div>
      <PageHeader
        eyebrow="Employer workspace"
        title="Hiring portal"
        description="Company profile, job posts and application receipts. Human decisions only — no automated screening."
        actions={<Badge tone={company.data?.verified ? 'emerald' : 'amber'}>{company.data?.verification_status || 'loading'}</Badge>}
      />

      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'company', label: 'Company' },
          { key: 'jobs', label: 'Job posts', count: jobs.data?.length },
          { key: 'applications', label: 'Applications', count: applications.data?.length },
        ]}
      />

      {tab === 'company' && <CompanyPanel company={company} onError={setError} onMessage={setMessage} />}
      {tab === 'jobs' && <JobsPanel jobs={jobs} onError={setError} onMessage={setMessage} />}
      {tab === 'applications' && <ApplicationsPanel applications={applications} onError={setError} onMessage={setMessage} />}
    </div>
  )
}

function CompanyPanel({ company, onError, onMessage }: { company: ReturnType<typeof useApi<Company>>; onError: (value: string) => void; onMessage: (value: string) => void }) {
  const [form, setForm] = useState({ name: '', domain: '', website: '', description: '' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (company.data) {
      setForm({ name: company.data.name, domain: company.data.domain, website: company.data.website, description: company.data.description })
    }
  }, [company.data])

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    onError('')
    try {
      await api.put('/employer/company', form)
      onMessage('Company profile updated.')
      await company.refetch()
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (company.loading) return <LoadingBlock />
  if (company.error) return <ErrorBlock message={company.error} onRetry={company.refetch} />

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <GlassCard>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Building2 className="h-5 w-5 text-violet-300" /> Company profile</h2>
        <form onSubmit={save} className="mt-4 space-y-3">
          <GlassInput label="Company name" required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <GlassInput label="Domain" value={form.domain} onChange={(event) => setForm({ ...form, domain: event.target.value })} placeholder="company.com" />
            <GlassInput label="Website" value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} placeholder="https://company.com" />
          </div>
          <GlassTextarea label="About the company" rows={5} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          <GlassButton type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save company'}</GlassButton>
        </form>
      </GlassCard>
      <GlassCard>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><ShieldAlert className="h-4 w-4 text-amber-300" /> Verification</h3>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-xs text-slate-400">Status</span>
          <Badge tone={company.data?.verified ? 'emerald' : 'amber'}>{company.data?.verification_status}</Badge>
        </div>
        <p className="mt-3 text-xs text-slate-400">{company.data?.note}</p>
        <p className="mt-3 text-[11px] text-slate-500">Unverified employers still receive in-platform application packages, but cannot trigger automated submission.</p>
      </GlassCard>
    </div>
  )
}

function JobsPanel({ jobs, onError, onMessage }: { jobs: ReturnType<typeof useApi<EmployerJob[]>>; onError: (value: string) => void; onMessage: (value: string) => void }) {
  const [form, setForm] = useState(emptyJob)
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState<CreateResult | null>(null)
  const [drafting, setDrafting] = useState(false)

  const create = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy('create')
    onError('')
    setResult(null)
    try {
      const response = await api.post<CreateResult>('/employer/jobs', {
        ...form,
        required_skills: form.required_skills.split(',').map((s) => s.trim()).filter(Boolean),
        preferred_skills: form.preferred_skills.split(',').map((s) => s.trim()).filter(Boolean),
        requirements: form.requirements.split('\n').map((s) => s.trim()).filter(Boolean),
      })
      setResult(response)
      onMessage('Job published. In-platform applications are now accepted.')
      setForm(emptyJob)
      await jobs.refetch()
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const draft = async () => {
    if (!form.title) {
      onError('Add a title first so the assistant can draft a description.')
      return
    }
    setDrafting(true)
    onError('')
    try {
      const response = await api.post<{ output: { draft?: string } }>('/agents/run', { agent: 'recruiter_job_posting', payload: { title: form.title } })
      if (response.output.draft) setForm((current) => ({ ...current, description: response.output.draft || current.description }))
      onMessage('Draft inserted. Edit it before publishing.')
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setDrafting(false)
    }
  }

  const toggleStatus = async (job: EmployerJob) => {
    const next = job.status === 'open' ? 'closed' : 'open'
    try {
      await api.patch(`/employer/jobs/${job.id}/status`, { status: next })
      await jobs.refetch()
    } catch (err) {
      onError(errorMessage(err))
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <div className="space-y-4">
        {jobs.loading && <LoadingBlock />}
        {jobs.error && <ErrorBlock message={jobs.error} onRetry={jobs.refetch} />}
        {(jobs.data || []).map((job) => (
          <GlassCard key={job.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">{job.title}</h3>
                <p className="mt-1 text-xs text-slate-400">{job.location || 'Location TBD'} · {formatMoney(job.salary_min, job.currency)} – {formatMoney(job.salary_max, job.currency)}</p>
                <p className="mt-1 text-[11px] text-slate-500">Posted {formatDate(job.posted_at)} · {job.applications} application(s)</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={toneForStatus(job.status)}>{job.status}</Badge>
                <GlassButton size="sm" variant="ghost" onClick={() => toggleStatus(job)}>{job.status === 'open' ? 'Close' : 'Reopen'}</GlassButton>
              </div>
            </div>
          </GlassCard>
        ))}
        {(jobs.data || []).length === 0 && !jobs.loading && (
          <EmptyState title="No job posts yet" description="Publish your first role to receive in-platform applications." icon={<ClipboardCheck className="h-6 w-6" />} />
        )}
        {result && (
          <GlassCard className="border-emerald-500/30">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><CheckCircle2 className="h-4 w-4 text-emerald-300" /> Published</h3>
            <p className="mt-1 text-xs text-slate-400">Submission mode: {result.submission_mode}</p>
            <p className="mt-2 text-xs text-slate-300"><span className="font-medium">ATS lint:</span> {JSON.stringify(result.ats)}</p>
            {result.inclusive_language_flags.length > 0 && (
              <p className="mt-1 text-xs text-amber-300">Inclusive language flags: {result.inclusive_language_flags.join(', ')}</p>
            )}
            <p className="mt-2 text-[11px] text-slate-500">{result.note}</p>
          </GlassCard>
        )}
      </div>

      <GlassCard>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Plus className="h-4 w-4 text-emerald-300" /> Post a job</h2>
        <form onSubmit={create} className="mt-3 space-y-3">
          <GlassInput label="Title" required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
          <div className="flex justify-end">
            <GlassButton type="button" size="sm" variant="ghost" onClick={draft} disabled={drafting} icon={<Sparkles className="h-3.5 w-3.5" />}>{drafting ? 'Drafting…' : 'Draft with AI'}</GlassButton>
          </div>
          <GlassTextarea label="Description" required rows={6} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="At least 40 characters. Describe the role, scope and impact." />
          <div className="grid gap-3 sm:grid-cols-2">
            <GlassInput label="Location" value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} />
            <GlassSelect label="Remote mode" value={form.remote_mode} onChange={(event) => setForm({ ...form, remote_mode: event.target.value })}>
              <option value="onsite">On-site</option>
              <option value="hybrid">Hybrid</option>
              <option value="remote">Remote</option>
            </GlassSelect>
            <GlassSelect label="Employment type" value={form.employment_type} onChange={(event) => setForm({ ...form, employment_type: event.target.value })}>
              <option value="full_time">Full-time</option>
              <option value="part_time">Part-time</option>
              <option value="contract">Contract</option>
              <option value="internship">Internship</option>
            </GlassSelect>
            <GlassSelect label="Seniority" value={form.seniority} onChange={(event) => setForm({ ...form, seniority: event.target.value })}>
              <option value="intern">Intern</option>
              <option value="junior">Junior</option>
              <option value="mid">Mid</option>
              <option value="senior">Senior</option>
              <option value="lead">Lead</option>
              <option value="principal">Principal</option>
            </GlassSelect>
            <GlassInput label="Salary min" type="number" min={0} value={form.salary_min} onChange={(event) => setForm({ ...form, salary_min: Number(event.target.value) })} />
            <GlassInput label="Salary max" type="number" min={0} value={form.salary_max} onChange={(event) => setForm({ ...form, salary_max: Number(event.target.value) })} />
            <GlassInput label="Min experience (years)" type="number" min={0} step="0.5" value={form.min_experience} onChange={(event) => setForm({ ...form, min_experience: Number(event.target.value) })} />
            <GlassInput label="Contact email" type="email" value={form.contact_email} onChange={(event) => setForm({ ...form, contact_email: event.target.value })} />
          </div>
          <GlassInput label="Required skills (comma separated)" value={form.required_skills} onChange={(event) => setForm({ ...form, required_skills: event.target.value })} />
          <GlassInput label="Preferred skills (comma separated)" value={form.preferred_skills} onChange={(event) => setForm({ ...form, preferred_skills: event.target.value })} />
          <GlassTextarea label="Requirements (one per line)" rows={3} value={form.requirements} onChange={(event) => setForm({ ...form, requirements: event.target.value })} />
          <GlassButton type="submit" className="w-full" disabled={busy === 'create'} icon={<Send className="h-4 w-4" />}>{busy === 'create' ? 'Publishing…' : 'Publish job'}</GlassButton>
        </form>
      </GlassCard>
    </div>
  )
}

function ApplicationsPanel({ applications, onError, onMessage }: { applications: ReturnType<typeof useApi<EmployerApplication[]>>; onError: (value: string) => void; onMessage: (value: string) => void }) {
  const [selected, setSelected] = useState<ApplicationDetail | null>(null)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')

  const open = async (id: string) => {
    onError('')
    try {
      setSelected(await api.get<ApplicationDetail>(`/employer/applications/${id}`))
    } catch (err) {
      onError(errorMessage(err))
    }
  }

  const decide = async (decision: 'shortlist' | 'reject' | 'hold') => {
    if (!selected) return
    setBusy(decision)
    onError('')
    try {
      await api.patch(`/employer/applications/${selected.id}/decision`, { decision, note: note || `Employer marked ${decision}` })
      onMessage(`Application ${decision === 'shortlist' ? 'shortlisted' : decision === 'reject' ? 'rejected' : 'placed on hold'}.`)
      setNote('')
      setSelected(null)
      await applications.refetch()
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
      <GlassCard padding="none">
        <div className="border-b border-white/10 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Users className="h-4 w-4 text-violet-300" /> Application receipts</h2>
          <p className="mt-1 text-xs text-slate-400">Candidates control their documents and answers.</p>
        </div>
        {applications.loading && <LoadingBlock />}
        {applications.error && <ErrorBlock message={applications.error} onRetry={applications.refetch} />}
        <div className="divide-y divide-white/5">
          {(applications.data || []).map((app) => (
            <button key={app.id} onClick={() => open(app.id)} className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-white/[0.03]">
              <div>
                <p className="text-sm font-medium text-white">{app.candidate_name}</p>
                <p className="text-xs text-slate-400">{app.job_title} · {formatDate(app.submitted_at || app.created_at)}</p>
                <div className="mt-1 flex gap-1">
                  {app.has_resume && <Badge tone="slate">Resume</Badge>}
                  {app.has_cover_letter && <Badge tone="slate">Cover letter</Badge>}
                </div>
              </div>
              <Badge tone={toneForStatus(app.status)}>{app.status}</Badge>
            </button>
          ))}
          {(applications.data || []).length === 0 && !applications.loading && (
            <div className="p-8"><EmptyState title="No applications yet" description="Candidates appear here after submitting to your jobs." icon={<Users className="h-6 w-6" />} /></div>
          )}
        </div>
      </GlassCard>

      <GlassCard>
        <h2 className="text-sm font-semibold text-white">Decision</h2>
        {!selected && <p className="mt-2 text-xs text-slate-500">Select an application to review the receipt and record a human decision.</p>}
        {selected && (
          <div className="mt-3 space-y-3">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <p className="text-sm font-medium text-white">{selected.job.title}</p>
              <p className="mt-1 text-xs text-slate-400">Status: {selected.status}</p>
              {selected.submitted_at && <p className="text-[11px] text-slate-500">Submitted {formatDateTime(selected.submitted_at)}</p>}
            </div>
            <div className="space-y-1">
              {selected.events.map((event, index) => (
                <div key={`${event.created_at}-${index}`} className="text-[11px] text-slate-400">{event.to} · {event.actor} · {event.reason}</div>
              ))}
            </div>
            <GlassTextarea label="Note (optional)" rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
            {['Submitted', 'Interview', 'On Hold'].includes(selected.status) ? (
              <div className="flex flex-wrap gap-2">
                <GlassButton size="sm" onClick={() => decide('shortlist')} disabled={busy === 'shortlist'} icon={<CheckCircle2 className="h-3.5 w-3.5" />}>{busy === 'shortlist' ? 'Saving…' : 'Shortlist'}</GlassButton>
                <GlassButton size="sm" variant="ghost" onClick={() => decide('hold')} disabled={busy === 'hold'}>{busy === 'hold' ? 'Saving…' : 'Hold'}</GlassButton>
                <GlassButton size="sm" variant="ghost" onClick={() => decide('reject')} disabled={busy === 'reject'} icon={<XCircle className="h-3.5 w-3.5" />}>{busy === 'reject' ? 'Saving…' : 'Reject'}</GlassButton>
              </div>
            ) : (
              <p className="text-xs text-slate-500">This application is {selected.status.toLowerCase()}. No further decision can be recorded.</p>
            )}
            <p className="text-[11px] text-slate-500">{selected.note}</p>
          </div>
        )}
      </GlassCard>
    </div>
  )
}
