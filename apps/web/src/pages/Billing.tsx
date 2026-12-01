import { useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { api, errorMessage } from '@/api/client'
import { useApi } from '@/hooks/useApi'
import { GlassButton } from '@/components/glass/GlassButton'
import { GlassCard } from '@/components/glass/GlassCard'
import { Badge, EmptyState, ErrorBlock, LoadingBlock, PageHeader, formatDate, formatMoney, toneForStatus } from '@/components/ui'
import type { Plan } from '@/types'

interface SubscriptionResponse {
  plan_code: string
  subscription: {
    id: string
    status: string
    provider: string
    current_period_start: string
    current_period_end: string
    cancel_at_period_end: boolean
  } | null
  entitlements: Record<string, unknown>
  billing_mode: string
}

interface Invoice {
  id: string
  number: string
  amount_paise: number
  currency: string
  status: string
  description: string
  issued_at: string
}

interface CheckoutResult {
  status: string
  provider?: string | null
  subscription_id?: string
  invoice_number?: string
  amount_paise?: number
  order_id?: string
  message?: string
}

export default function Billing() {
  const plans = useApi<Plan[]>('/billing/plans')
  const subscription = useApi<SubscriptionResponse>('/billing/subscription')
  const invoices = useApi<Invoice[]>('/billing/invoices')
  const [interval, setInterval] = useState<'monthly' | 'annual'>('monthly')
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState<CheckoutResult | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const checkout = async (plan: Plan) => {
    setBusy(plan.code)
    setError('')
    setResult(null)
    setMessage('')
    try {
      const response = await api.post<CheckoutResult>('/billing/checkout', { plan_code: plan.code, interval })
      setResult(response)
      if (response.status === 'live' && response.order_id) {
        setMessage('Razorpay order created by the backend. Complete payment in hosted checkout.')
      } else {
        setMessage(response.message || 'Checkout completed.')
      }
      await subscription.refetch()
      await invoices.refetch()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const cancel = async () => {
    setBusy('cancel')
    setError('')
    try {
      const response = await api.post<{ message: string }>('/billing/cancel')
      setMessage(response.message)
      await subscription.refetch()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const resume = async () => {
    setBusy('resume')
    setError('')
    try {
      await api.post('/billing/resume')
      setMessage('Subscription will renew at the end of the current period.')
      await subscription.refetch()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const currentPlan = subscription.data?.plan_code

  return (
    <div>
      <PageHeader
        eyebrow="Billing"
        title="Plans & invoices"
        description="Server-verified payments only. The browser never receives your Razorpay secret."
        actions={
          <div className="flex rounded-xl border border-white/10 bg-white/5 p-1">
            {(['monthly', 'annual'] as const).map((value) => (
              <button key={value} onClick={() => setInterval(value)} className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize ${interval === value ? 'bg-violet-500/20 text-violet-200' : 'text-slate-400'}`}>
                {value}{value === 'annual' ? ' · save more' : ''}
              </button>
            ))}
          </div>
        }
      />

      {error && <div className="mb-4"><ErrorBlock message={error} /></div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>}
      {result && result.status === 'live' && (
        <GlassCard className="mb-4">
          <h3 className="text-sm font-semibold text-white">Razorpay order created</h3>
          <p className="mt-1 text-xs text-slate-400">Order ID: <span className="font-mono">{result.order_id}</span></p>
          <p className="mt-1 text-xs text-slate-400">{result.message}</p>
          <p className="mt-2 text-[11px] text-amber-300">Live checkout requires the Razorpay browser script and a configured key ID. The order was created server-side.</p>
        </GlassCard>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <GlassCard>
          <p className="text-xs uppercase tracking-wider text-slate-500">Current plan</p>
          <p className="mt-1 text-2xl font-bold capitalize text-white">{currentPlan || 'free'}</p>
          <Badge tone="violet">{subscription.data?.billing_mode || 'unknown'} billing</Badge>
        </GlassCard>
        <GlassCard>
          <p className="text-xs uppercase tracking-wider text-slate-500">Subscription</p>
          <p className="mt-1 text-sm font-medium text-white">{subscription.data?.subscription ? subscription.data.subscription.status : 'No paid subscription'}</p>
          {subscription.data?.subscription && (
            <p className="mt-1 text-xs text-slate-400">Renews {formatDate(subscription.data.subscription.current_period_end)}{subscription.data.subscription.cancel_at_period_end ? ' · cancels at period end' : ''}</p>
          )}
        </GlassCard>
        <GlassCard>
          <p className="text-xs uppercase tracking-wider text-slate-500">Invoices</p>
          <p className="mt-1 text-2xl font-bold text-white">{(invoices.data || []).length}</p>
          <p className="mt-1 text-xs text-slate-400">Payment records</p>
        </GlassCard>
      </div>

      {subscription.data?.subscription && (
        <GlassCard className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><ShieldCheck className="h-4 w-4 text-emerald-300" /> Subscription controls</h2>
              <p className="mt-1 text-xs text-slate-400">Cancellation keeps access until the end of the paid period.</p>
            </div>
            {subscription.data.subscription.cancel_at_period_end ? (
              <GlassButton size="sm" variant="ghost" onClick={resume} disabled={busy === 'resume'} icon={<CheckCircle2 className="h-3.5 w-3.5" />}>{busy === 'resume' ? 'Resuming…' : 'Resume subscription'}</GlassButton>
            ) : (
              <GlassButton size="sm" variant="ghost" onClick={cancel} disabled={busy === 'cancel'} icon={<XCircle className="h-3.5 w-3.5" />}>{busy === 'cancel' ? 'Cancelling…' : 'Cancel at period end'}</GlassButton>
            )}
          </div>
        </GlassCard>
      )}

      {plans.loading && <LoadingBlock />}
      {plans.error && <ErrorBlock message={plans.error} onRetry={plans.refetch} />}
      <div className="grid gap-4 lg:grid-cols-4">
        {(plans.data || []).map((plan) => {
          const price = interval === 'annual' ? plan.price_annual_paise : plan.price_monthly_paise
          const isCurrent = plan.code === currentPlan
          return (
            <GlassCard key={plan.code} variant={plan.code === 'pro' ? 'strong' : 'default'} className={plan.code === 'pro' ? 'border-violet-500/30' : ''}>
              <div className="flex items-center justify-between">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300"><CreditCard className="h-4 w-4" /></div>
                {plan.code === 'pro' && <Badge tone="violet"><Sparkles className="h-3 w-3" /> Popular</Badge>}
              </div>
              <h3 className="mt-3 text-lg font-semibold capitalize text-white">{plan.name}</h3>
              <p className="mt-1 min-h-[32px] text-xs text-slate-400">{plan.description}</p>
              <p className="mt-3 text-2xl font-bold text-white">{price === 0 ? 'Free' : formatMoney(price / 100, plan.currency)}</p>
              <p className="text-[11px] text-slate-500">{interval === 'annual' ? 'per year' : 'per month'}</p>
              <ul className="mt-3 space-y-1.5">
                {plan.features.slice(0, 6).map((feature) => (
                  <li key={feature} className="flex items-start gap-1.5 text-[11px] text-slate-400"><CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />{feature}</li>
                ))}
              </ul>
              <GlassButton size="sm" className="mt-4 w-full" variant={isCurrent ? 'ghost' : 'primary'} disabled={isCurrent || busy === plan.code} onClick={() => checkout(plan)}>
                {isCurrent ? 'Current plan' : busy === plan.code ? 'Processing…' : price === 0 ? 'Switch to free' : 'Choose plan'}
              </GlassButton>
            </GlassCard>
          )
        })}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <GlassCard padding="none">
          <div className="border-b border-white/10 p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><FileText className="h-4 w-4 text-violet-300" /> Invoices</h2>
          </div>
          <div className="divide-y divide-white/5">
            {(invoices.data || []).map((invoice) => (
              <div key={invoice.id} className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-sm font-medium text-white">{invoice.number}</p>
                  <p className="text-xs text-slate-500">{invoice.description} · {formatDate(invoice.issued_at)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-white">{formatMoney(invoice.amount_paise / 100, invoice.currency)}</span>
                  <Badge tone={toneForStatus(invoice.status)}>{invoice.status}</Badge>
                </div>
              </div>
            ))}
            {(invoices.data || []).length === 0 && <div className="p-8"><EmptyState title="No invoices" description="Invoices appear after a subscription or demo checkout." icon={<FileText className="h-6 w-6" />} /></div>}
          </div>
        </GlassCard>
        <div className="space-y-4">
          <GlassCard>
            <h3 className="text-sm font-semibold text-white">Entitlements</h3>
            <div className="mt-2 space-y-1 text-xs text-slate-400">
              {Object.entries(subscription.data?.entitlements || {}).slice(0, 12).map(([key, value]) => (
                <div key={key} className="flex items-center justify-between gap-2">
                  <span className="capitalize">{key.replaceAll('_', ' ')}</span>
                  <span className="text-slate-200">{typeof value === 'object' ? JSON.stringify(value) : String(value)}</span>
                </div>
              ))}
            </div>
          </GlassCard>
          <GlassCard>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Download className="h-4 w-4 text-emerald-300" /> Payment safety</h3>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-400">
              <li>Webhook signatures are verified server-side before activating a plan.</li>
              <li>Payment verification uses an HMAC of order and payment IDs.</li>
              <li>Demo billing never charges money and labels invoices as DEMO.</li>
            </ul>
            <p className="mt-2 text-[11px] text-slate-500">Razorpay is the sole payment provider.</p>
          </GlassCard>
        </div>
      </div>
      <p className="mt-4 flex items-center gap-1 text-[11px] text-slate-500"><ArrowRight className="h-3 w-3" /> Quotas and feature access update immediately after a verified payment.</p>
    </div>
  )
}
