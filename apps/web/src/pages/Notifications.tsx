import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, BellOff, CheckCheck, Mail, Send, Settings2 } from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { GlassInput, GlassSelect } from '@/components/glass/GlassInput'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, formatDateTime } from '@/components/ui'
import type { NotificationItem } from '@/types'

interface Preferences {
  email: boolean
  in_app: boolean
  digest: string
  quiet_start: string
  quiet_end: string
  smtp_status: string
}

export default function Notifications() {
  const notifications = useApi<NotificationItem[]>('/notifications')
  const preferences = useApi<Preferences>('/notifications/preferences')
  const [form, setForm] = useState<Preferences | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (preferences.data) setForm(preferences.data)
  }, [preferences.data])

  const markRead = async (id: string) => {
    try {
      await api.post(`/notifications/${id}/read`)
      await notifications.refetch()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const markAll = async () => {
    setBusy('all')
    try {
      await api.post('/notifications/read-all')
      await notifications.refetch()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const savePreferences = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!form) return
    setBusy('prefs')
    setError('')
    setMessage('')
    try {
      await api.put('/notifications/preferences', {
        email: form.email,
        in_app: form.in_app,
        digest: form.digest,
        quiet_start: form.quiet_start,
        quiet_end: form.quiet_end,
      })
      setMessage('Notification preferences saved.')
      await preferences.refetch()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const testEmail = async () => {
    setBusy('test')
    setError('')
    setMessage('')
    try {
      const result = await api.post<{ status?: string; message?: string; detail?: string }>('/notifications/test-email')
      setMessage(result.message || result.detail || `Email delivery status: ${result.status || 'unknown'}`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const unread = (notifications.data || []).filter((item) => !item.read).length

  return (
    <div>
      <PageHeader
        eyebrow="Inbox"
        title="Notifications"
        description="In-app alerts, approval requests and digests. Email delivery depends on SMTP configuration."
        actions={
          <>
            <Badge tone={unread ? 'amber' : 'emerald'}>{unread} unread</Badge>
            <GlassButton variant="ghost" size="sm" onClick={markAll} disabled={busy === 'all' || unread === 0} icon={<CheckCheck className="h-3.5 w-3.5" />}>{busy === 'all' ? 'Marking…' : 'Mark all read'}</GlassButton>
          </>
        }
      />

      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <GlassCard padding="none">
          <div className="border-b border-white/10 p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Bell className="h-4 w-4 text-violet-300" /> Recent notifications</h2>
          </div>
          {notifications.loading && <LoadingBlock />}
          {notifications.error && <ErrorBlock message={notifications.error} onRetry={notifications.refetch} />}
          <div className="divide-y divide-white/5">
            {(notifications.data || []).map((item) => (
              <div key={item.id} className={`flex items-start gap-3 p-4 ${item.read ? 'opacity-70' : ''}`}>
                <div className={`mt-1 h-2 w-2 shrink-0 rounded-full ${item.read ? 'bg-slate-600' : 'bg-fuchsia-500'}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-white">{item.title}</p>
                    <Badge tone="slate">{item.type.replaceAll('_', ' ')}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{item.body}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{formatDateTime(item.created_at)}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {item.action_url && <Link to={item.action_url} className="text-xs font-medium text-violet-300 hover:text-violet-200">Open →</Link>}
                    {!item.read && <button onClick={() => markRead(item.id)} className="text-xs text-slate-400 hover:text-white">Mark read</button>}
                  </div>
                </div>
              </div>
            ))}
            {(notifications.data || []).length === 0 && !notifications.loading && (
              <div className="p-8"><EmptyState title="You're all caught up" description="Approvals, interviews and alerts will appear here." icon={<BellOff className="h-6 w-6" />} /></div>
            )}
          </div>
        </GlassCard>

        <div className="space-y-4">
          <GlassCard>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Settings2 className="h-4 w-4 text-violet-300" /> Preferences</h2>
            {preferences.loading && <LoadingBlock />}
            {form && (
              <form onSubmit={savePreferences} className="mt-3 space-y-3">
                <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-300">
                  <input type="checkbox" checked={form.email} onChange={(event) => setForm({ ...form, email: event.target.checked })} className="h-4 w-4" /> Email notifications
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-300">
                  <input type="checkbox" checked={form.in_app} onChange={(event) => setForm({ ...form, in_app: event.target.checked })} className="h-4 w-4" /> In-app notifications
                </label>
                <GlassSelect label="Digest" value={form.digest} onChange={(event) => setForm({ ...form, digest: event.target.value })}>
                  <option value="instant">Instant</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="off">Off</option>
                </GlassSelect>
                <div className="grid grid-cols-2 gap-2">
                  <GlassInput label="Quiet start" type="time" value={form.quiet_start} onChange={(event) => setForm({ ...form, quiet_start: event.target.value })} />
                  <GlassInput label="Quiet end" type="time" value={form.quiet_end} onChange={(event) => setForm({ ...form, quiet_end: event.target.value })} />
                </div>
                <GlassButton type="submit" className="w-full" disabled={busy === 'prefs'}>{busy === 'prefs' ? 'Saving…' : 'Save preferences'}</GlassButton>
              </form>
            )}
            <div className="mt-3 flex items-center justify-between rounded-lg border border-white/5 px-2 py-1.5 text-xs">
              <span className="text-slate-400">Email delivery</span>
              <Badge tone={form?.smtp_status === 'configured' ? 'emerald' : 'amber'}>{form?.smtp_status || 'unknown'}</Badge>
            </div>
          </GlassCard>

          <GlassCard>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Mail className="h-4 w-4 text-emerald-300" /> Delivery test</h3>
            <p className="mt-1 text-xs text-slate-400">Sends a test message to your account email. If SMTP is not configured, the API reports it honestly.</p>
            <GlassButton size="sm" variant="ghost" className="mt-3 w-full" onClick={testEmail} disabled={busy === 'test'} icon={<Send className="h-3.5 w-3.5" />}>{busy === 'test' ? 'Sending…' : 'Send test email'}</GlassButton>
          </GlassCard>
        </div>
      </div>
    </div>
  )
}
