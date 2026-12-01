import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  CheckCircle2,
  Download,
  FileText,
  Mail,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { api, downloadFile, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassSelect, GlassTextarea } from '@/components/glass/GlassInput'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Spinner, formatDateTime, toneForStatus } from '@/components/ui'
import type { DocumentItem, Job } from '@/types'

interface Verification {
  verdict: string
  can_save: boolean
  supported_count: number
  unsupported_count: number
  embellished_count: number
  claims: { text: string; status: string; evidence: string }[]
  note?: string
}

export default function Documents() {
  const [params, setParams] = useSearchParams()
  const docs = useApi<DocumentItem[]>('/documents')
  const jobs = useApi<{ items: Job[] }>('/public/jobs?page_size=50')
  const [selectedId, setSelectedId] = useState<string | null>(params.get('open'))
  const [selected, setSelected] = useState<DocumentItem | null>(null)
  const [content, setContent] = useState('')
  const [verification, setVerification] = useState<Verification | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [form, setForm] = useState({ type: 'resume', job_id: params.get('job') || '', tone: 'formal', question: '' })

  const loadDoc = async (id: string) => {
    setBusy('load')
    setError('')
    try {
      const doc = await api.get<DocumentItem>(`/documents/${id}`)
      setSelected(doc)
      setContent(doc.content)
      setSelectedId(doc.id)
      setVerification(null)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  useEffect(() => {
    if (selectedId) void loadDoc(selectedId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  useEffect(() => {
    if (docs.data && docs.data.length > 0 && !selectedId) {
      setSelectedId(docs.data[0].id)
    }
  }, [docs.data, selectedId])

  const jobOptions = useMemo(() => jobs.data?.items || [], [jobs.data])

  const generate = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy('generate')
    setError('')
    setMessage('')
    try {
      const result = await api.post<DocumentItem & { sensitive?: boolean; answer?: string; note?: string; saved?: boolean }>('/documents/generate', {
        job_id: form.job_id,
        type: form.type,
        tone: form.tone,
        question: form.question || null,
      })
      if (result.sensitive) {
        setMessage(result.note || 'This is a sensitive question. Answer it yourself; nothing was generated.')
      } else {
        setMessage('Document generated and truthfulness-gated.')
        setSelected(result)
        setContent(result.content)
        setSelectedId(result.id)
        setVerification((result.extra?.verification as Verification | undefined) || null)
        await docs.refetch()
        const next = new URLSearchParams(params)
        next.set('open', result.id)
        setParams(next)
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    if (!selected) return
    setBusy('save')
    setError('')
    setMessage('')
    try {
      const result = await api.put<{ saved: boolean; status: string; message?: string; verification: Verification }>(`/documents/${selected.id}`, { content })
      setVerification(result.verification)
      if (!result.saved) {
        setError(result.message || 'Unsupported claims block saving.')
      } else {
        setMessage('Saved. The approval snapshot for any linked application is now invalid.')
        await docs.refetch()
        await loadDoc(selected.id)
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const verify = async () => {
    setBusy('verify')
    setError('')
    try {
      const result = await api.post<Verification>('/documents/verify', { content, job_id: selected?.job_id || null })
      setVerification(result)
      setMessage(result.can_save ? 'No unsupported claims found.' : 'Unsupported claims must be removed before saving.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const download = async (format: 'pdf' | 'docx') => {
    if (!selected) return
    try {
      await downloadFile(`/documents/${selected.id}/download?format=${format}`, `${selected.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.${format}`)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Document studio"
        title="Resumes & cover letters"
        description="Every generated document is checked against your confirmed profile. Unsupported claims are blocked from saving."
        actions={<GlassButton variant="ghost" icon={<RefreshCw className="h-4 w-4" />} onClick={() => { void docs.refetch(); if (selectedId) void loadDoc(selectedId) }}>Refresh</GlassButton>}
      />

      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="space-y-4">
          <GlassCard>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><Wand2 className="h-4 w-4 text-violet-300" /> Generate</h2>
            <form onSubmit={generate} className="space-y-3">
              <GlassSelect label="Type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                <option value="resume">Tailored resume</option>
                <option value="cover_letter">Cover letter</option>
                <option value="email">Email draft</option>
                <option value="answer">Application answer</option>
              </GlassSelect>
              <GlassSelect label="Job" required value={form.job_id} onChange={(e) => setForm({ ...form, job_id: e.target.value })}>
                <option value="">Select a job…</option>
                {jobOptions.map((job) => <option key={job.id} value={job.id}>{job.title} — {job.company}</option>)}
              </GlassSelect>
              {(form.type === 'cover_letter' || form.type === 'email') && (
                <GlassSelect label="Tone" value={form.tone} onChange={(e) => setForm({ ...form, tone: e.target.value })}>
                  <option value="formal">Formal</option>
                  <option value="direct">Direct</option>
                  <option value="warm">Warm</option>
                </GlassSelect>
              )}
              {form.type === 'answer' && (
                <GlassTextarea label="Application question" rows={3} required value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} placeholder="Paste the question. Sensitive questions are never auto-answered." />
              )}
              <GlassButton type="submit" className="w-full" disabled={busy === 'generate' || !form.job_id} icon={busy === 'generate' ? <Spinner /> : <Sparkles className="h-4 w-4" />}>
                {busy === 'generate' ? 'Generating…' : 'Generate document'}
              </GlassButton>
            </form>
          </GlassCard>

          <GlassCard>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><FileText className="h-4 w-4 text-emerald-300" /> Your documents</h2>
            {docs.loading && <LoadingBlock label="Loading documents…" />}
            {docs.error && <ErrorBlock message={docs.error} onRetry={docs.refetch} />}
            <div className="space-y-2">
              {(docs.data || []).map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => setSelectedId(doc.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${selectedId === doc.id ? 'border-violet-500/40 bg-violet-500/10' : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-medium text-white">{doc.title}</p>
                    <Badge tone={toneForStatus(doc.status)}>{doc.status}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{doc.type.replace('_', ' ')} · v{doc.version} · {formatDateTime(doc.updated_at)}</p>
                </button>
              ))}
              {(docs.data || []).length === 0 && !docs.loading && <EmptyState title="No documents yet" description="Generate a tailored resume from any job." icon={<FileText className="h-6 w-6" />} />}
            </div>
          </GlassCard>
        </div>

        <div className="space-y-4">
          {!selected && !docs.loading && (
            <GlassCard><EmptyState title="Select or generate a document" description="Use the generator on the left. Every claim will be verified before saving." icon={<FileText className="h-6 w-6" />} /></GlassCard>
          )}
          {selected && (
            <>
              <GlassCard>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-white">{selected.title}</h2>
                    <p className="text-sm text-slate-400">{selected.type.replace('_', ' ')} · version {selected.version} · {selected.model}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <GlassButton variant="ghost" size="sm" onClick={() => download('pdf')} icon={<Download className="h-3.5 w-3.5" />}>PDF</GlassButton>
                    <GlassButton variant="ghost" size="sm" onClick={() => download('docx')} icon={<Download className="h-3.5 w-3.5" />}>DOCX</GlassButton>
                    <GlassButton variant="ghost" size="sm" onClick={verify} disabled={busy === 'verify'} icon={<ShieldCheck className="h-3.5 w-3.5" />}>{busy === 'verify' ? 'Checking…' : 'Verify'}</GlassButton>
                    <GlassButton size="sm" onClick={save} disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : 'Save edits'}</GlassButton>
                  </div>
                </div>
                <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={22} className="glass-input mt-4 font-mono text-sm leading-relaxed" />
                <p className="mt-2 text-xs text-slate-500">Editing this document invalidates any approval snapshot that references it. You must approve the application again.</p>
              </GlassCard>

              <GlassCard>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><ShieldCheck className="h-4 w-4 text-emerald-300" /> Truthfulness verification</h3>
                {!verification && <p className="mt-2 text-sm text-slate-400">Run Verify or save edits to check every claim against your confirmed profile.</p>}
                {verification && (
                  <div className="mt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={verification.can_save ? 'emerald' : 'rose'}>{verification.verdict}</Badge>
                      <Badge tone="emerald">{verification.supported_count} supported</Badge>
                      <Badge tone={verification.unsupported_count ? 'rose' : 'slate'}>{verification.unsupported_count} unsupported</Badge>
                      <Badge tone={verification.embellished_count ? 'amber' : 'slate'}>{verification.embellished_count} embellished</Badge>
                    </div>
                    <div className="mt-3 space-y-2">
                      {verification.claims.filter((claim) => claim.status !== 'supported').map((claim, index) => (
                        <div key={`${claim.text}-${index}`} className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-2">
                          <p className="flex items-center gap-2 text-xs font-medium text-rose-200"><ShieldAlert className="h-3.5 w-3.5" /> {claim.status}</p>
                          <p className="mt-1 text-xs text-slate-300">{claim.text}</p>
                          {claim.evidence && <p className="mt-1 text-[11px] text-slate-500">Evidence: {claim.evidence}</p>}
                        </div>
                      ))}
                    </div>
                    {verification.note && <p className="mt-2 text-xs text-slate-500">{verification.note}</p>}
                  </div>
                )}
              </GlassCard>

              <GlassCard>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Mail className="h-4 w-4 text-violet-300" /> Drafts stay drafts</h3>
                <p className="mt-2 text-sm text-slate-400">Emails and follow-ups are drafts only. JobPilot never sends them without an explicit action. Sensitive application questions are never auto-answered.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge tone="emerald"><CheckCircle2 className="h-3 w-3" /> Human approval</Badge>
                  <Badge tone="violet"><Plus className="h-3 w-3" /> Traceable claims</Badge>
                </div>
              </GlassCard>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
