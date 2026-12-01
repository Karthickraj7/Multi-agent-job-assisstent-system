import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { Toaster } from 'sonner'
import { AuthProvider, useAuth } from '@/auth/AuthContext'
import AppLayout from '@/components/layout/AppLayout'
import { Spinner } from '@/components/ui'
import Landing from '@/pages/Landing'
import Login from '@/pages/Login'
import Register from '@/pages/Register'
import Dashboard from '@/pages/Dashboard'
import Jobs from '@/pages/Jobs'
import JobDetail from '@/pages/JobDetail'
import Applications from '@/pages/Applications'
import ApplicationDetail from '@/pages/ApplicationDetail'
import Documents from '@/pages/Documents'
import Profile from '@/pages/Profile'
import Intelligence from '@/pages/Intelligence'
import Career from '@/pages/Career'
import Agents from '@/pages/Agents'
import Billing from '@/pages/Billing'
import Notifications from '@/pages/Notifications'
import Settings from '@/pages/Settings'
import EmployerPortal from '@/pages/EmployerPortal'
import AdminPortal from '@/pages/AdminPortal'
import NotFound from '@/pages/NotFound'

function homeForRole(role?: string) {
  if (role === 'employer') return '/app/employer'
  if (role === 'admin' || role === 'super_admin' || role === 'support_admin') return '/app/admin'
  return '/app'
}

function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#060714] text-slate-300">
      <div className="flex items-center gap-3 text-sm">
        <Spinner />
        Loading your workspace…
      </div>
    </div>
  )
}

function ProtectedRoute() {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />
  return <Outlet />
}

function PublicOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <FullScreenLoader />
  if (user) return <Navigate to={homeForRole(user.role)} replace />
  return <>{children}</>
}

function RoleGate({ roles }: { roles: string[] }) {
  const { user, loading } = useAuth()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace />
  if (!roles.includes(user.role)) return <Navigate to={homeForRole(user.role)} replace />
  return <Outlet />
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
          <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />

          <Route element={<ProtectedRoute />}>
            <Route path="/app" element={<AppLayout />}>
              <Route index element={<Dashboard />} />

              <Route element={<RoleGate roles={['candidate']} />}>
                <Route path="jobs" element={<Jobs />} />
                <Route path="jobs/:jobId" element={<JobDetail />} />
                <Route path="applications" element={<Applications />} />
                <Route path="applications/:applicationId" element={<ApplicationDetail />} />
                <Route path="documents" element={<Documents />} />
                <Route path="profile" element={<Profile />} />
                <Route path="intelligence" element={<Intelligence />} />
                <Route path="career" element={<Career />} />
              </Route>

              <Route element={<RoleGate roles={['employer']} />}>
                <Route path="employer" element={<EmployerPortal />} />
              </Route>

              <Route element={<RoleGate roles={['admin', 'super_admin', 'support_admin']} />}>
                <Route path="admin" element={<AdminPortal />} />
              </Route>

              <Route path="agents" element={<Agents />} />
              <Route path="billing" element={<Billing />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
        <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: 'rgba(15, 23, 42, 0.95)', border: '1px solid rgba(255,255,255,0.1)', color: '#e2e8f0' } }} />
      </AuthProvider>
    </BrowserRouter>
  )
}
