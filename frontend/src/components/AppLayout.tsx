import {
  Activity, BarChart3, Bell, Building2, ClipboardCheck, FileText, LayoutDashboard, LogOut, Menu, Receipt,
  UserPlus, Users, Wallet, Wrench, Shuffle,
} from 'lucide-react'
import { Suspense, useState, type ComponentType } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { LoadingBlock } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

interface NavItem {
  to: string
  label: string
  icon: ComponentType<{ className?: string }>
  ownerOnly?: boolean
}

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: 'Overview',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/buildings', label: 'Buildings', icon: Building2 },
      { to: '/reports', label: 'Alerts & reports', icon: Bell },
      { to: '/finance', label: 'Finance', icon: BarChart3 },
    ],
  },
  {
    section: 'Operations',
    items: [
      { to: '/onboarding', label: 'New tenant', icon: UserPlus },
      { to: '/tenants', label: 'Tenants', icon: Users },
      { to: '/agreements', label: 'Agreements', icon: FileText },
      { to: '/payments', label: 'Payments', icon: Wallet },
      { to: '/maintenance', label: 'Maintenance', icon: Wrench },
      { to: '/expenses', label: 'Expenses', icon: Receipt },
      { to: '/reviews', label: 'Review requests', icon: ClipboardCheck },
    ],
  },
  {
    section: 'Administration',
    items: [
      { to: '/assignments', label: 'Managers & buildings', icon: Shuffle, ownerOnly: true },
      { to: '/activity', label: 'Activity log', icon: Activity },
    ],
  },
]

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { isOwner } = useAuth()
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Main">
      {NAV.map((group) => (
        <div key={group.section}>
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
            {group.section}
          </p>
          <ul className="space-y-0.5">
            {group.items.filter((i) => !i.ownerOnly || isOwner).map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  onClick={onNavigate}
                  className={({ isActive }) => cn(
                    'flex items-center gap-3 rounded-lg border-l-2 px-3 py-2 text-sm transition-colors',
                    isActive
                      ? 'border-copper bg-sidebar-accent font-medium text-white'
                      : 'border-transparent text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-white',
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

function Brand() {
  return (
    <div className="flex items-center gap-3 px-6 py-5">
      <div className="grid size-9 place-items-center rounded-lg bg-copper font-bold text-white">W</div>
      <div className="leading-tight">
        <p className="font-semibold text-white">Waha Residences</p>
        <p className="text-xs text-sidebar-foreground/60">Property ERP</p>
      </div>
    </div>
  )
}

function UserBox() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  if (!user) return null
  return (
    <div className="border-t border-sidebar-border px-4 py-4">
      <div className="flex items-center gap-3">
        <div className="grid size-9 place-items-center rounded-full bg-steel text-sm font-semibold text-white">
          {user.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-medium text-white">{user.name}</p>
          <p className="text-xs text-sidebar-foreground/60">
            {user.role === 'OWNER' ? 'Owner · all buildings' : `Manager · ${user.buildings.map((b) => b.code).join(', ') || 'no buildings'}`}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-white"
          aria-label="Sign out"
          onClick={async () => { await logout(); navigate('/login') }}
        >
          <LogOut />
        </Button>
      </div>
    </div>
  )
}

export function AppLayout() {
  const [open, setOpen] = useState(false)
  return (
    <div className="min-h-screen bg-background">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-sidebar lg:flex">
        <Brand />
        <SidebarNav />
        <UserBox />
      </aside>

      {/* mobile top bar + drawer */}
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b bg-sidebar px-4 py-3 lg:hidden">
        <Button variant="ghost" size="icon" className="text-white hover:bg-sidebar-accent" aria-label="Open menu"
          onClick={() => setOpen(true)}>
          <Menu />
        </Button>
        <span className="font-semibold text-white">Waha Residences</span>
      </header>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-72 gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground"
          showCloseButton={false}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-full flex-col">
            <Brand />
            <SidebarNav onNavigate={() => setOpen(false)} />
            <UserBox />
          </div>
        </SheetContent>
      </Sheet>

      <main className="lg:pl-64">
        <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Suspense fallback={<LoadingBlock rows={8} />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
    </div>
  )
}
