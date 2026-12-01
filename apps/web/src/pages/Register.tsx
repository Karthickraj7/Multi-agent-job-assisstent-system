import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Building2, Mail, Sparkles, User, UserRound } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext'
import { errorMessage } from '@/api/client'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput } from '@/components/glass/GlassInput'
import { Spinner } from '@/components/ui'

export default function Register() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [role, setRole] = useState<'candidate' | 'employer'>('candidate')
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    company_name: '',
    accept_terms: false,
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    if (!form.accept_terms) {
      setError('Please accept the terms to continue.')
      return
    }
    if (form.password.length < 8 || !/[A-Z]/.test(form.password) || !/[0-9]/.test(form.password)) {
      setError('Password must be at least 8 characters and include an uppercase letter and a number.')
      return
    }
    setLoading(true)
    try {
      await register({
        email: form.email,
        password: form.password,
        full_name: form.full_name,
        role,
        company_name: role === 'employer' ? form.company_name : undefined,
        accept_terms: form.accept_terms,
      })
      navigate(role === 'employer' ? '/app/employer' : '/app/profile')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#060714] px-4 py-10 text-slate-100">
      <div className="pointer-events-none fixed inset-0 bg-mesh opacity-90" />
      <div className="pointer-events-none fixed left-1/3 top-1/4 h-[500px] w-[500px] rounded-full bg-fuchsia-600/15 blur-[140px]" />
      <div className="relative z-10 w-full max-w-xl">
        <Link to="/" className="mb-6 flex items-center justify-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-600 shadow-glow">
            <Sparkles className="h-5 w-5" />
          </div>
          <span className="text-xl font-bold">JobPilot AI</span>
        </Link>
        <GlassCard variant="strong" className="p-6 md:p-8">
          <h1 className="text-2xl font-bold text-white">Create your workspace</h1>
          <p className="mt-1 text-sm text-slate-400">Free to start. No credit card required.</p>

          <div className="mt-6 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5">
            <button
              type="button"
              onClick={() => setRole('candidate')}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition ${role === 'candidate' ? 'bg-violet-500/20 text-violet-200' : 'text-slate-400 hover:text-white'}`}
            >
              <UserRound className="h-4 w-4" /> Candidate
            </button>
            <button
              type="button"
              onClick={() => setRole('employer')}
              className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition ${role === 'employer' ? 'bg-violet-500/20 text-violet-200' : 'text-slate-400 hover:text-white'}`}
            >
              <Building2 className="h-4 w-4" /> Employer
            </button>
          </div>

          <form onSubmit={submit} className="mt-5 space-y-4">
            <GlassInput label="Full name" icon={<User className="h-4 w-4" />} required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Aarav Sharma" />
            {role === 'employer' && (
              <GlassInput label="Company name" icon={<Building2 className="h-4 w-4" />} required value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} placeholder="Northstar Labs" />
            )}
            <GlassInput label="Work email" icon={<Mail className="h-4 w-4" />} type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" />
            <GlassInput
              label="Password"
              type="password"
              required
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="At least 8 chars, 1 uppercase, 1 number"
              helperText="Use a unique password. MFA is available after signup."
            />
            <label className="flex items-start gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={form.accept_terms} onChange={(e) => setForm({ ...form, accept_terms: e.target.checked })} className="mt-1 h-4 w-4 rounded border-white/20 bg-white/5" />
              <span>I agree to the terms and privacy policy, and understand that generated documents must be reviewed before submission.</span>
            </label>
            {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
            <GlassButton type="submit" disabled={loading} className="w-full" size="lg" icon={loading ? <Spinner /> : <ArrowRight className="h-4 w-4" />} iconPosition="right">
              {loading ? 'Creating workspace…' : 'Create account'}
            </GlassButton>
          </form>
          {params.get('q') && <p className="mt-3 text-center text-xs text-slate-500">Search preference saved: “{params.get('q')}”</p>}
          <p className="mt-5 text-center text-sm text-slate-400">
            Already have an account? <Link to="/login" className="font-medium text-violet-300 hover:text-violet-200">Sign in</Link>
          </p>
        </GlassCard>
      </div>
    </div>
  )
}
