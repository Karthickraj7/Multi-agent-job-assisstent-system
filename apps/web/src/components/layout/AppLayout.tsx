import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar, Topbar } from '@/components/layout/Sidebar'

export default function AppLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className="min-h-screen bg-[#060714] text-slate-100 selection:bg-violet-500/30">
      <div className="pointer-events-none fixed inset-0 bg-mesh opacity-80" />
      <div className="pointer-events-none fixed left-1/3 top-0 h-[500px] w-[500px] rounded-full bg-violet-600/10 blur-[120px]" />
      <div className="pointer-events-none fixed bottom-0 right-0 h-[400px] w-[400px] rounded-full bg-fuchsia-600/10 blur-[120px]" />
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="relative lg:pl-72">
        <Topbar onMenu={() => setSidebarOpen(true)} />
        <main className="mx-auto max-w-7xl px-4 py-8 md:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
