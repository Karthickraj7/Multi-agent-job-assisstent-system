import { useEffect, useState } from 'react'
import {
  Briefcase,
  CheckCircle2,
  Download,
  GraduationCap,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  UserCircle,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput, GlassSelect, GlassTextarea } from '@/components/glass/GlassInput'
import { EmptyState, ErrorBlock, LoadingBlock, PageHeader, Progress, Spinner } from '@/components/ui'
import type { ProfileBundle } from '@/types'

interface ParsedResume {
  resume: { id: string; filename: string; status: string; size: number; created_at: string }
  parsed: { id: string; version: number; data: Record<string, unknown>; confidence: number; warnings: string[]; confirmed: boolean }
  review_required: boolean
  message: string
}

const emptyProfile = {
  headline: '',
  summary: '',
  location: '',
  country: 'India',
  phone: '',
  linkedin: '',
  github: '',
  portfolio: '',
  years_experience: 0,
  current_title: '',
  desired_salary_min: 0,
  desired_salary_max: 0,
  currency: 'INR',
  work_modes: [] as string[],
  preferred_locations: [] as string[],
  notice_period_days: 30,
  education_level: '',
  discoverable: false,
}

export default function Profile() {
  const bundle = useApi<ProfileBundle>('/resumes/profile/me')
  const [form, setForm] = useState(emptyProfile)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [skill, setSkill] = useState({ name: '', proficiency: 3, years_used: 1, evidence: '' })
  const [experience, setExperience] = useState({ company: '', title: '', start_date: '', end_date: 'Present', description: '', skills: '', evidence: '' })
  const [education, setEducation] = useState({ institution: '', degree: '', field: '', start_year: '', end_year: '' })
  const [parsed, setParsed] = useState<ParsedResume | null>(null)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    if (bundle.data) {
      const profile = bundle.data.profile as Record<string, unknown>
      setForm({
        ...emptyProfile,
        ...Object.fromEntries(Object.entries(profile).map(([key, value]) => [key, value ?? emptyProfile[key as keyof typeof emptyProfile]])),
        work_modes: Array.isArray(profile.work_modes) ? (profile.work_modes as string[]) : [],
        preferred_locations: Array.isArray(profile.preferred_locations) ? (profile.preferred_locations as string[]) : [],
      } as typeof emptyProfile)
    }
  }, [bundle.data])

  const refresh = async () => {
    await bundle.refetch()
  }

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy('profile')
    setError('')
    setMessage('')
    try {
      const result = await api.put<{ status: string; profile_complete: number }>('/resumes/profile/me', form)
      setMessage(`Profile saved. Completeness: ${result.profile_complete}%.`)
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const addSkill = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy('skill')
    setError('')
    try {
      await api.post('/resumes/profile/skills', skill)
      setSkill({ name: '', proficiency: 3, years_used: 1, evidence: '' })
      setMessage('Skill added.')
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const deleteSkill = async (id: string) => {
    try {
      await api.del(`/resumes/profile/skills/${id}`)
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const addExperience = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy('experience')
    try {
      await api.post('/resumes/profile/experience', { ...experience, skills: experience.skills.split(',').map((s) => s.trim()).filter(Boolean) })
      setExperience({ company: '', title: '', start_date: '', end_date: 'Present', description: '', skills: '', evidence: '' })
      setMessage('Experience added.')
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const addEducation = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy('education')
    try {
      await api.post('/resumes/profile/education', {
        ...education,
        start_year: education.start_year ? Number(education.start_year) : null,
        end_year: education.end_year ? Number(education.end_year) : null,
      })
      setEducation({ institution: '', degree: '', field: '', start_year: '', end_year: '' })
      setMessage('Education added.')
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const formData = new FormData()
    formData.append('file', file)
    setUploading(true)
    setError('')
    setMessage('')
    try {
      const result = await api.upload<ParsedResume>('/resumes/upload', formData)
      setParsed(result)
      setMessage('Resume parsed. Review every field before confirming.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setUploading(false)
    }
  }

  const confirmParsed = async () => {
    if (!parsed) return
    setBusy('confirm')
    try {
      await api.post(`/resumes/${parsed.resume.id}/confirm`, { data: parsed.parsed.data })
      setMessage('Parsed data confirmed. It is now the source of truth.')
      setParsed(null)
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const exportData = async () => {
    try {
      const data = await api.get<Record<string, unknown>>('/resumes/privacy/export')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'jobpilot-data-export.json'
      anchor.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  if (bundle.loading) return <LoadingBlock label="Loading your profile…" />
  if (bundle.error) return <ErrorBlock message={bundle.error} onRetry={bundle.refetch} />
  const profileComplete = Number((bundle.data?.profile as Record<string, unknown>)?.profile_complete || 0)

  return (
    <div>
      <PageHeader
        eyebrow="Source of truth"
        title="Resume & profile"
        description="Everything generated by JobPilot is verified against these confirmed facts. Unconfirmed parsed data is never treated as truth."
        actions={<GlassButton variant="ghost" icon={<Download className="h-4 w-4" />} onClick={exportData}>Export my data</GlassButton>}
      />

      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="glass-panel-subtle p-4">
          <p className="text-xs uppercase tracking-wider text-slate-500">Profile completeness</p>
          <p className="mt-1 text-2xl font-bold text-white">{profileComplete}%</p>
          <div className="mt-2"><Progress value={profileComplete} tone={profileComplete >= 80 ? 'emerald' : 'violet'} /></div>
        </div>
        <div className="glass-panel-subtle p-4">
          <p className="text-xs uppercase tracking-wider text-slate-500">Skills</p>
          <p className="mt-1 text-2xl font-bold text-white">{bundle.data?.skills.length || 0}</p>
          <p className="mt-1 text-xs text-slate-500">Evidence-backed skills only</p>
        </div>
        <div className="glass-panel-subtle p-4">
          <p className="text-xs uppercase tracking-wider text-slate-500">Experience</p>
          <p className="mt-1 text-2xl font-bold text-white">{bundle.data?.experience.length || 0}</p>
          <p className="mt-1 text-xs text-slate-500">{bundle.data?.education.length || 0} education records</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <GlassCard>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><UserCircle className="h-5 w-5 text-violet-300" /> Profile facts</h2>
          <form onSubmit={saveProfile} className="mt-4 space-y-4">
            <GlassInput label="Headline" value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} />
            <GlassTextarea label="Professional summary" rows={4} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <GlassInput label="Current title" value={form.current_title} onChange={(e) => setForm({ ...form, current_title: e.target.value })} />
              <GlassInput label="Years of experience" type="number" step="0.5" value={form.years_experience} onChange={(e) => setForm({ ...form, years_experience: Number(e.target.value) })} />
              <GlassInput label="Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
              <GlassInput label="Country" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
              <GlassInput label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <GlassInput label="Education level" value={form.education_level} onChange={(e) => setForm({ ...form, education_level: e.target.value })} />
              <GlassInput label="LinkedIn" value={form.linkedin} onChange={(e) => setForm({ ...form, linkedin: e.target.value })} />
              <GlassInput label="GitHub" value={form.github} onChange={(e) => setForm({ ...form, github: e.target.value })} />
              <GlassInput label="Portfolio" value={form.portfolio} onChange={(e) => setForm({ ...form, portfolio: e.target.value })} />
              <GlassInput label="Notice period (days)" type="number" value={form.notice_period_days} onChange={(e) => setForm({ ...form, notice_period_days: Number(e.target.value) })} />
              <GlassInput label="Desired salary min" type="number" value={form.desired_salary_min} onChange={(e) => setForm({ ...form, desired_salary_min: Number(e.target.value) })} />
              <GlassInput label="Desired salary max" type="number" value={form.desired_salary_max} onChange={(e) => setForm({ ...form, desired_salary_max: Number(e.target.value) })} />
              <GlassInput label="Currency" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-slate-300">Preferred work modes</p>
              <div className="flex flex-wrap gap-2">
                {['remote', 'hybrid', 'onsite'].map((mode) => (
                  <label key={mode} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm capitalize text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.work_modes.includes(mode)}
                      onChange={(e) => setForm({ ...form, work_modes: e.target.checked ? [...form.work_modes, mode] : form.work_modes.filter((item) => item !== mode) })}
                    />
                    {mode}
                  </label>
                ))}
              </div>
            </div>
            <GlassInput label="Preferred locations (comma separated)" value={form.preferred_locations.join(', ')} onChange={(e) => setForm({ ...form, preferred_locations: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={form.discoverable} onChange={(e) => setForm({ ...form, discoverable: e.target.checked })} className="h-4 w-4" /> Make my profile discoverable to employers
            </label>
            <GlassButton type="submit" disabled={busy === 'profile'}>{busy === 'profile' ? 'Saving…' : 'Save profile'}</GlassButton>
          </form>
        </GlassCard>

        <div className="space-y-4">
          <GlassCard>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Upload className="h-4 w-4 text-emerald-300" /> Import a resume</h2>
            <p className="mt-1 text-xs text-slate-400">PDF, DOCX or TXT. Parsed fields require your review before they become truth.</p>
            <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-4 py-6 text-sm text-slate-300 hover:bg-white/[0.05]">
              {uploading ? <Spinner /> : <Upload className="h-4 w-4" />} {uploading ? 'Parsing…' : 'Choose file'}
              <input type="file" accept=".pdf,.docx,.txt" onChange={upload} className="hidden" />
            </label>
            {parsed && (
              <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                <p className="text-xs font-medium text-amber-100">{parsed.resume.filename} · {Math.round(parsed.parsed.confidence * 100)}% confidence</p>
                {parsed.parsed.warnings.length > 0 && <ul className="mt-2 list-disc pl-4 text-[11px] text-amber-200">{parsed.parsed.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
                <p className="mt-2 text-[11px] text-slate-300">Review the parsed data in the preview below before confirming.</p>
                <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-slate-950/50 p-2 text-[10px] text-slate-300">{JSON.stringify(parsed.parsed.data, null, 2)}</pre>
                <GlassButton size="sm" className="mt-2 w-full" onClick={confirmParsed} disabled={busy === 'confirm'} icon={<CheckCircle2 className="h-3.5 w-3.5" />}>Confirm parsed data</GlassButton>
              </div>
            )}
          </GlassCard>

          <GlassCard>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Sparkles className="h-4 w-4 text-violet-300" /> Add a skill</h2>
            <form onSubmit={addSkill} className="mt-3 space-y-2">
              <GlassInput required placeholder="Skill name" value={skill.name} onChange={(e) => setSkill({ ...skill, name: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <GlassSelect value={skill.proficiency} onChange={(e) => setSkill({ ...skill, proficiency: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>Level {level}</option>)}
                </GlassSelect>
                <GlassInput type="number" min={0} max={60} step="0.5" placeholder="Years" value={skill.years_used} onChange={(e) => setSkill({ ...skill, years_used: Number(e.target.value) })} />
              </div>
              <GlassInput placeholder="Evidence (project, role, result)" value={skill.evidence} onChange={(e) => setSkill({ ...skill, evidence: e.target.value })} />
              <GlassButton type="submit" size="sm" className="w-full" disabled={busy === 'skill'} icon={<Plus className="h-3.5 w-3.5" />}>Add skill</GlassButton>
            </form>
            <div className="mt-4 space-y-2">
              {(bundle.data?.skills || []).map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-2 rounded-lg border border-white/5 px-2 py-1.5">
                  <div>
                    <p className="text-xs font-medium text-white">{item.name} <span className="text-slate-500">· {item.years_used}y · L{item.proficiency}</span></p>
                    {item.evidence && <p className="text-[10px] text-slate-500">{item.evidence}</p>}
                  </div>
                  <button onClick={() => deleteSkill(item.id)} className="text-slate-500 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              {(bundle.data?.skills || []).length === 0 && <p className="text-xs text-slate-500">No skills recorded yet.</p>}
            </div>
          </GlassCard>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <GlassCard>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Briefcase className="h-5 w-5 text-blue-300" /> Experience</h2>
          <form onSubmit={addExperience} className="mt-3 space-y-2">
            <div className="grid gap-2 sm:grid-cols-2">
              <GlassInput required placeholder="Company" value={experience.company} onChange={(e) => setExperience({ ...experience, company: e.target.value })} />
              <GlassInput required placeholder="Title" value={experience.title} onChange={(e) => setExperience({ ...experience, title: e.target.value })} />
              <GlassInput placeholder="Start (YYYY-MM)" value={experience.start_date} onChange={(e) => setExperience({ ...experience, start_date: e.target.value })} />
              <GlassInput placeholder="End (YYYY-MM or Present)" value={experience.end_date} onChange={(e) => setExperience({ ...experience, end_date: e.target.value })} />
            </div>
            <GlassTextarea placeholder="What did you do? Keep it factual." rows={2} value={experience.description} onChange={(e) => setExperience({ ...experience, description: e.target.value })} />
            <GlassInput placeholder="Skills used (comma separated)" value={experience.skills} onChange={(e) => setExperience({ ...experience, skills: e.target.value })} />
            <GlassInput placeholder="Evidence (optional)" value={experience.evidence} onChange={(e) => setExperience({ ...experience, evidence: e.target.value })} />
            <GlassButton type="submit" size="sm" disabled={busy === 'experience'} icon={<Plus className="h-3.5 w-3.5" />}>Add experience</GlassButton>
          </form>
          <div className="mt-4 space-y-2">
            {(bundle.data?.experience || []).map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-2 rounded-lg border border-white/5 p-2">
                <div>
                  <p className="text-sm font-medium text-white">{item.title} · {item.company}</p>
                  <p className="text-xs text-slate-500">{item.start_date} – {item.end_date || 'Present'}</p>
                  <p className="mt-1 text-xs text-slate-400">{item.description}</p>
                </div>
                <button onClick={async () => { await api.del(`/resumes/profile/experience/${item.id}`); await refresh() }} className="text-slate-500 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {(bundle.data?.experience || []).length === 0 && <EmptyState title="No experience yet" description="Add at least one role so matching can use real evidence." icon={<Briefcase className="h-5 w-5" />} />}
          </div>
        </GlassCard>

        <GlassCard>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><GraduationCap className="h-5 w-5 text-amber-300" /> Education</h2>
          <form onSubmit={addEducation} className="mt-3 space-y-2">
            <div className="grid gap-2 sm:grid-cols-2">
              <GlassInput required placeholder="Institution" value={education.institution} onChange={(e) => setEducation({ ...education, institution: e.target.value })} />
              <GlassInput required placeholder="Degree" value={education.degree} onChange={(e) => setEducation({ ...education, degree: e.target.value })} />
              <GlassInput placeholder="Field" value={education.field} onChange={(e) => setEducation({ ...education, field: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <GlassInput placeholder="Start year" value={education.start_year} onChange={(e) => setEducation({ ...education, start_year: e.target.value })} />
                <GlassInput placeholder="End year" value={education.end_year} onChange={(e) => setEducation({ ...education, end_year: e.target.value })} />
              </div>
            </div>
            <GlassButton type="submit" size="sm" disabled={busy === 'education'} icon={<Plus className="h-3.5 w-3.5" />}>Add education</GlassButton>
          </form>
          <div className="mt-4 space-y-2">
            {(bundle.data?.education || []).map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-2 rounded-lg border border-white/5 p-2">
                <div>
                  <p className="text-sm font-medium text-white">{item.degree} · {item.institution}</p>
                  <p className="text-xs text-slate-500">{item.field} {item.start_year || item.end_year ? `· ${item.start_year || ''}–${item.end_year || ''}` : ''}</p>
                </div>
                <button onClick={async () => { await api.del(`/resumes/profile/education/${item.id}`); await refresh() }} className="text-slate-500 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {(bundle.data?.education || []).length === 0 && <EmptyState title="No education yet" description="Add your highest qualification." icon={<GraduationCap className="h-5 w-5" />} />}
          </div>
        </GlassCard>
      </div>
    </div>
  )
}
