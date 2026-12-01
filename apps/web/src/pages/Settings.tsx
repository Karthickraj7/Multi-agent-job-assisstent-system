import { useState } from 'react'
import {
  CheckCircle2,
  Download,
  KeyRound,
  Laptop,
  MailCheck,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCircle,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useAuth } from '@/auth/AuthContext'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput } from '@/components/glass/GlassInput'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, formatDateTime } from '@/components/ui'

interface SessionInfo {
  id: string
  user_agent: string
  ip: string
  created_at: string
  expires_at: string
  revoked_at: string | null
}

export default function Settings() {
  const { user, me, refresh } = useAuth()
  const sessions = useApi<SessionInfo[]>('/auth/sessions')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [verifyToken, setVerifyToken] = useState('')
  const [reset, setReset] = useState({ token: '', password: '' })
  const [mfa, setMfa] = useState<{ secret: string; otpauth_url: string } | null>(null)
  const [mfaCode, setMfaCode] = useState('')
  const [disablePassword, setDisablePassword] = useState('')

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key)
    setError('')
    setMessage('')
    try {
      setMessage(await fn())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const requestVerification = () => run('verify-request', async () => {
    const result = await api.post<{ demo_token?: string; message: string }>('/auth/email-verification/request')
    if (result.demo_token) setVerifyToken(result.demo_token)
    return result.message
  })

  const confirmVerification = () => run('verify-confirm', async () => {
    await api.post('/auth/email-verification/confirm', { token: verifyToken })
    await refresh()
    return 'Email verified.'
  })

  const requestReset = () => run('reset-request', async () => {
    if (!user) throw new Error('Not signed in')
    const result = await api.post<{ demo_token?: string; message: string }>('/auth/password-reset/request', { email: user.email })
    if (result.demo_token) setReset((current) => ({ ...current, token: result.demo_token || '' }))
    return result.message
  })

  const confirmReset = () => run('reset-confirm', async () => {
    const result = await api.post<{ message: string }>('/auth/password-reset/confirm', reset)
    return result.message
  })

  const setupMfa = () => run('mfa-setup', async () => {
    const result = await api.post<{ secret: string; otpauth_url: string }>('/auth/mfa/setup')
    setMfa(result)
    return 'Scan the secret in your authenticator app, then enter a code to enable MFA.'
  })

  const enableMfa = () => run('mfa-enable', async () => {
    await api.post('/auth/mfa/enable', { code: mfaCode })
    await refresh()
    setMfaCode('')
    setMfa(null)
    return 'MFA enabled. Future sign-ins will require a code.'
  })

  const disableMfa = () => run('mfa-disable', async () => {
    await api.post('/auth/mfa/disable', { password: disablePassword })
    await refresh()
    setDisablePassword('')
    setMfa(null)
    setMfaCode('')
    return 'MFA disabled.'
  })

  const revoke = async (id: string) => {
    try {
      await api.del(`/auth/sessions/${id}`)
      await sessions.refetch()
    } catch (err) {
      setError(errorMessage(err))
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

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Settings & security"
        description="Sessions, email verification, password reset, MFA and privacy controls."
        actions={<GlassButton variant="ghost" icon={<Download className="h-4 w-4" />} onClick={exportData}>Export my data</GlassButton>}
      />

      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <GlassCard>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><UserCircle className="h-5 w-5 text-violet-300" /> Account</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-xs uppercase tracking-wider text-slate-500">Name</p>
                <p className="mt-1 text-sm text-white">{user?.full_name}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-xs uppercase tracking-wider text-slate-500">Email</p>
                <p className="mt-1 flex items-center gap-2 text-sm text-white">{user?.email} {user?.email_verified ? <Badge tone="emerald">Verified</Badge> : <Badge tone="amber">Unverified</Badge>}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-xs uppercase tracking-wider text-slate-500">Role</p>
                <p className="mt-1 text-sm capitalize text-white">{user?.role.replaceAll('_', ' ')}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-xs uppercase tracking-wider text-slate-500">Workspace</p>
                <p className="mt-1 text-sm text-white">{me?.tenant.name} · <span className="capitalize">{me?.tenant.plan_code}</span></p>
              </div>
            </div>
          </GlassCard>

          <GlassCard>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><MailCheck className="h-5 w-5 text-emerald-300" /> Email verification</h2>
            <p className="mt-1 text-sm text-slate-400">Verification tokens are created server-side. In demo mode the token is returned so you can complete the flow locally.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <GlassButton size="sm" variant="ghost" onClick={requestVerification} disabled={busy === 'verify-request'}>{busy === 'verify-request' ? 'Creating…' : 'Create verification token'}</GlassButton>
              {verifyToken && <GlassButton size="sm" onClick={confirmVerification} disabled={busy === 'verify-confirm'} icon={<CheckCircle2 className="h-3.5 w-3.5" />}>Confirm verification</GlassButton>}
            </div>
            {verifyToken && <p className="mt-2 break-all font-mono text-[10px] text-slate-500">{verifyToken}</p>}
          </GlassCard>

          <GlassCard>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><KeyRound className="h-5 w-5 text-amber-300" /> Password reset</h2>
            <p className="mt-1 text-sm text-slate-400">Resetting revokes all active sessions. Passwords need 8+ characters, an uppercase letter and a number.</p>
            <div className="mt-3 space-y-3">
              <GlassButton size="sm" variant="ghost" onClick={requestReset} disabled={busy === 'reset-request'}>{busy === 'reset-request' ? 'Creating…' : 'Create reset token'}</GlassButton>
              <GlassInput label="Reset token" value={reset.token} onChange={(event) => setReset({ ...reset, token: event.target.value })} />
              <GlassInput label="New password" type="password" value={reset.password} onChange={(event) => setReset({ ...reset, password: event.target.value })} placeholder="At least 8 chars, 1 uppercase, 1 number" />
              <GlassButton size="sm" onClick={confirmReset} disabled={busy === 'reset-confirm' || !reset.token || !reset.password}>{busy === 'reset-confirm' ? 'Updating…' : 'Update password'}</GlassButton>
            </div>
          </GlassCard>

          <GlassCard>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Smartphone className="h-5 w-5 text-violet-300" /> Multi-factor authentication</h2>
            <p className="mt-1 text-sm text-slate-400">TOTP-based MFA. Platform staff cannot disable MFA.</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge tone={user?.mfa_enabled ? 'emerald' : 'slate'}>{user?.mfa_enabled ? 'Enabled' : 'Disabled'}</Badge>
              {!user?.mfa_enabled && <GlassButton size="sm" onClick={setupMfa} disabled={busy === 'mfa-setup'}>{busy === 'mfa-setup' ? 'Preparing…' : 'Set up MFA'}</GlassButton>}
            </div>
            {mfa && !user?.mfa_enabled && (
              <div className="mt-3 space-y-2">
                <p className="break-all rounded-lg bg-slate-950/60 p-2 font-mono text-[11px] text-slate-300">{mfa.secret}</p>
                <p className="break-all text-[10px] text-slate-500">{mfa.otpauth_url}</p>
                <GlassInput label="Authenticator code" value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} placeholder="6-digit code" />
                <GlassButton size="sm" onClick={enableMfa} disabled={busy === 'mfa-enable' || mfaCode.length !== 6}>{busy === 'mfa-enable' ? 'Enabling…' : 'Enable MFA'}</GlassButton>
              </div>
            )}
            {user?.mfa_enabled && !['admin', 'super_admin', 'support_admin'].includes(user.role) && (
              <div className="mt-3 space-y-2">
                <GlassInput label="Confirm password" type="password" value={disablePassword} onChange={(event) => setDisablePassword(event.target.value)} />
                <GlassButton size="sm" variant="ghost" onClick={disableMfa} disabled={busy === 'mfa-disable' || !disablePassword}>{busy === 'mfa-disable' ? 'Disabling…' : 'Disable MFA'}</GlassButton>
              </div>
            )}
          </GlassCard>
        </div>

        <div className="space-y-4">
          <GlassCard>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Laptop className="h-4 w-4 text-blue-300" /> Active sessions</h2>
            {sessions.loading && <LoadingBlock />}
            {sessions.error && <ErrorBlock message={sessions.error} onRetry={sessions.refetch} />}
            <div className="mt-3 space-y-2">
              {(sessions.data || []).map((session) => (
                <div key={session.id} className="rounded-lg border border-white/5 p-2">
                  <p className="truncate text-xs text-slate-300">{session.user_agent || 'Unknown device'}</p>
                  <p className="text-[10px] text-slate-500">{session.ip || 'No IP'} · {formatDateTime(session.created_at)}</p>
                  {session.revoked_at ? (
                    <Badge tone="rose">Revoked</Badge>
                  ) : (
                    <button onClick={() => revoke(session.id)} className="mt-1 inline-flex items-center gap-1 text-[11px] text-rose-300 hover:text-rose-200"><Trash2 className="h-3 w-3" /> Revoke</button>
                  )}
                </div>
              ))}
              {(sessions.data || []).length === 0 && !sessions.loading && <EmptyState title="No sessions" description="No active sessions were found." icon={<Laptop className="h-5 w-5" />} />}
            </div>
          </GlassCard>

          <GlassCard>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><ShieldCheck className="h-4 w-4 text-emerald-300" /> Security notes</h3>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-400">
              <li>Session cookies are HttpOnly; the CSRF token is double-submitted on every mutating request.</li>
              <li>Secrets are encrypted at rest and masked in API responses.</li>
              <li>Every sensitive action creates an audit log entry in a hash chain.</li>
            </ul>
          </GlassCard>
        </div>
      </div>
    </div>
  )
}
