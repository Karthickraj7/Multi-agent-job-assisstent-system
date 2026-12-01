import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  ChevronRight,
  CreditCard,
  FileText,
  Flag,
  Gauge,
  Globe,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Search,
  Settings,
  Shield,
  Sparkles,
  UserCircle,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '@/auth/AuthContext'
import { useApi } from '@/hooks/useApi'
import { cn } from '@/utils/cn'

interface NavItem {
  name: string
  href: string
  icon: React.ComponentType<{ className?: string }>
}

function navForRole(role: string): { label: string; items: NavItem[] }[] {
  if (role === 'employer') {
    return [
      {
        label: 'Workspace',
        items: [
          { name: 'Dashboard', href: '/app', icon: LayoutDashboard },
          { name: 'Company', href: '/app/employer?tab=company', icon: Building2 },
          { name: 'Job Posts', href: '/app/employer?tab=jobs', icon: Briefcase },
          { name: 'Applications', href: '/app/employer?tab=applications', icon: Users },
        ],
      },
      {
        label: 'Tools',
        items: [
          { name: 'AI Agents', href: '/app/agents', icon: Sparkles },
          { name: 'Billing', href: '/app/billing', icon: CreditCard },
          { name: 'Notifications', href: '/app/notifications', icon: Bell },
          { name: 'Settings', href: '/app/settings', icon: Settings },
        ],
      },
    ]
  }
  if (role === 'admin' || role === 'super_admin' || role === 'support_admin') {
    return [
      {
        label: 'Platform',
        items: [
          { name: 'Overview', href: '/app', icon: LayoutDashboard },
          { name: 'Users', href: '/app/admin?tab=users', icon: Users },
          { name: 'Jobs', href: '/app/admin?tab=jobs', icon: Briefcase },
          { name: 'Sources', href: '/app/admin?tab=sources', icon: Globe },
          { name: 'Fraud Queue', href: '/app/admin?tab=fraud', icon: Flag },
        ],
      },
      {
        label: 'Operations',
        items: [
          { name: 'Plans', href: '/app/admin?tab=plans', icon: CreditCard },
          { name: 'Feature Flags', href: '/app/admin?tab=flags', icon: Gauge },
          { name: 'AI Providers', href: '/app/admin?tab=providers', icon: Sparkles },
          { name: 'Audit Log', href: '/app/admin?tab=audit', icon: Shield },
          { name: 'Support', href: '/app/admin?tab=support', icon: LifeBuoy },
          { name: 'Subscriptions', href: '/app/admin?tab=subscriptions', icon: BarChart3 },
        ],
      },
      {
        label: 'Account',
        items: [
          { name: 'Billing', href: '/app/billing', icon: CreditCard },
          { name: 'Notifications', href: '/app/notifications', icon: Bell },
          { name: 'Settings', href: '/app/settings', icon: Settings },
        ],
      },
    ]
  }
  return [
    {
      label: 'Workspace',
      items: [
        { name: 'Dashboard', href: '/app', icon: LayoutDashboard },
        { name: 'Job Discovery', href: '/app/jobs', icon: Globe },
        { name: 'Applications', href: '/app/applications', icon: Briefcase },
        { name: 'Documents', href: '/app/documents', icon: FileText },
        { name: 'Resume & Profile', href: '/app/profile', icon: UserCircle },
      ],
    },
    {
      label: 'Intelligence',
      items: [
        { name: 'Job Intelligence', href: '/app/intelligence', icon: BarChart3 },
        { name: 'Career Studio', href: '/app/career', icon: Activity },
        { name: 'AI Agents', href: '/app/agents', icon: Sparkles },
      ],
    },
    {
      label: 'Account',
      items: [
        { name: 'Billing', href: '/app/billing', icon: CreditCard },
        { name: 'Notifications', href: '/app/notifications', icon: Bell },
        { name: 'Settings', href: '/app/settings', icon: Settings },
      ],
    },
  ]
}

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { data: unread } = useApi<{ unread: number }>('/notifications/unread-count')
  const groups = navForRole(user?.role || 'candidate')

  const isActive = (href: string) => {
    if (href === '/app') return location.pathname === '/app'
    const [path, query] = href.split('?')
    if (query) return location.pathname === path && location.search.includes(query)
    return location.pathname === path
  }

  return (
    <aside
      className={cn(
        'fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-white/10 bg-slate-950/70 backdrop-blur-2xl transition-transform duration-300',
        open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
      )}
    >
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
        <Link to="/app" className="flex items-center gap-3" onClick={onClose}>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-600 shadow-glow">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="text-lg font-bold leading-tight text-white">JobPilot</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-violet-400">AI Career OS</p>
          </div>
        </Link>
        <button onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden" aria-label="Close menu">
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">{group.label}</p>
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon
                const active = isActive(item.href)
                return (
                  <Link
                    key={item.name}
                    to={item.href}
                    onClick={onClose}
                    className={cn(
                      'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all',
                      active ? 'border border-violet-500/30 bg-gradient-to-r from-violet-500/20 to-fuchsia-500/10 text-violet-200 shadow-[0_0_24px_rgba(139,92,246,0.12)]' : 'text-slate-400 hover:bg-white/5 hover:text-white',
                    )}
                  >
                    <Icon className={cn('h-4 w-4', active ? 'text-violet-300' : 'text-slate-500 group-hover:text-slate-300')} />
                    <span className="flex-1">{item.name}</span>
                    {item.name === 'Notifications' && Boolean(unread?.unread) && (
                      <span className="rounded-full bg-fuchsia-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{unread?.unread}</span>
                    )}
                    {active && <ChevronRight className="h-3.5 w-3.5" />}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="glass-panel-subtle flex items-center gap-3 p-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-600 font-semibold text-white">
            {user?.full_name?.charAt(0).toUpperCase() || 'U'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{user?.full_name}</p>
            <p className="truncate text-xs capitalize text-slate-400">{user?.role?.replace('_', ' ')}</p>
          </div>
          <button
            onClick={async () => {
              await logout()
              navigate('/login')
            }}
            className="rounded-lg p-2 text-slate-400 hover:bg-rose-500/10 hover:text-rose-300"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  )
}

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-slate-950/50 backdrop-blur-xl">
      <div className="flex items-center gap-3 px-4 py-3 md:px-8">
        <button onClick={onMenu} className="rounded-lg p-2 text-slate-300 hover:bg-white/10 lg:hidden" aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <form
          className="relative hidden flex-1 sm:block"
          onSubmit={(event) => {
            event.preventDefault()
            navigate(`/app/jobs?q=${encodeURIComponent(query)}`)
          }}
        >
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search jobs, companies, skills…"
            className="glass-input w-full max-w-md pl-10"
          />
        </form>
        <div className="ml-auto flex items-center gap-2">
          <Link to="/app/notifications" className="relative rounded-lg border border-white/10 bg-white/5 p-2.5 text-slate-300 hover:bg-white/10 hover:text-white">
            <Bell className="h-4 w-4" />
            <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-fuchsia-500" />
          </Link>
          <Link to="/app/settings" className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-200 hover:bg-white/10 sm:flex">
            <UserCircle className="h-4 w-4 text-violet-300" />
            {user?.full_name?.split(' ')[0] || 'Account'}
          </Link>
        </div>
      </div>
    </header>
  )
}

export default Sidebar
