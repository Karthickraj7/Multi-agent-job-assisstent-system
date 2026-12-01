import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, KeyRound, Mail, ShieldCheck, Sparkles } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext'
import { errorMessage } from '@/api/client'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput } from '@/components/glass/GlassInput'
import { Badge, Spinner } from '@/components/ui'

const demoAccounts = [
  { label: 'Candidate', email: 'candidate@jobpilot.ai', password: 'Candidate@12345' },
  { label: 'Employer', email: 'employer@jobpilot.ai', password: 'Employer@12345' },
  { label: 'Admin', email: 'admin@jobpilot.ai', password: 'Admin@12345' },
]

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [mfaRequired, setMfaRequired] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      await login(email, password, mfaRequired ? mfaCode : undefined)
      navigate('/app')
    } catch (err) {
      const message = errorMessage(err)
      if (message.toLowerCase().includes('mfa_required') || message.toLowerCase().includes('mfa required')) {
        setMfaRequired(true)
        setError('Enter the 6-digit code from your authenticator app.')
      } else {
        setError(message)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#060714] px-4 py-10 text-slate-100">
      <div className="pointer-events-none fixed inset-0 bg-mesh opacity-90" />
      <div className="pointer-events-none fixed left-1/2 top-1/3 h-[500px] w-[500px] -translate-x-1/2 rounded-full bg-violet-600/20 blur-[140px]" />
      <div className="relative z-10 grid w-full max-w-5xl gap-6 lg:grid-cols-2">
        <div className="hidden flex-col justify-center p-8 lg:flex">
          <Link to="/" className="mb-8 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-600 shadow-glow">
              <Sparkles className="h-5 w-5" />
            </div>
            <span className="text-xl font-bold">JobPilot AI</span>
          </Link>
          <h1 className="text-4xl font-black leading-tight">Your next role is a system, not a scroll.</h1>
          <p className="mt-4 max-w-md text-slate-400">Explainable matching, verified documents, fraud detection and human-approved applications in one workspace.</p>
          <div className="mt-8 space-y-3">
            {['27 specialized agents', 'Truthfulness gate on every claim', 'Automatic job search with approval snapshots', 'Global source transparency'].map((item) => (
              <p key={item} className="flex items-center gap-2 text-sm text-slate-300"><ShieldCheck className="h-4 w-4 text-emerald-400" />{item}</p>
            ))}
          </div>
        </div>

        <GlassCard variant="strong" className="p-6 md:p-8">
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-white">Welcome back</h2>
            <p className="mt-1 text-sm text-slate-400">Sign in to your workspace.</p>
          </div>
          <form onSubmit={submit} className="space-y-4">
            <GlassInput label="Email" icon={<Mail className="h-4 w-4" />} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            <GlassInput label="Password" icon={<KeyRound className="h-4 w-4" />} type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            {mfaRequired && (
              <GlassInput label="MFA code" icon={<ShieldCheck className="h-4 w-4" />} inputMode="numeric" maxLength={6} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" />
            )}
            {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
            <GlassButton type="submit" disabled={loading} className="w-full" size="lg" icon={loading ? <Spinner /> : <ArrowRight className="h-4 w-4" />} iconPosition="right">
              {loading ? 'Signing in…' : 'Sign in'}
            </GlassButton>
          </form>

          <div className="mt-6 border-t border-white/10 pt-5">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Demo accounts</p>
            <div className="flex flex-wrap gap-2">
              {demoAccounts.map((account) => (
                <button
                  key={account.label}
                  type="button"
                  onClick={() => {
                    setEmail(account.email)
                    setPassword(account.password)
                  }}
                  className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  {account.label}
                </button>
              ))}
            </div>
            {params.get('next') && <Badge tone="amber" className="mt-3">Sign in to continue</Badge>}
          </div>

          <p className="mt-6 text-center text-sm text-slate-400">
            New here? <Link to="/register" className="font-medium text-violet-300 hover:text-violet-200">Create an account</Link>
          </p>
        </GlassCard>
      </div>
    </div>
  )
}
