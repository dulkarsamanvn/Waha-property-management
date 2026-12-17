import {
  Activity, BarChart3, KeyRound, Sparkles, Bell, Building2, ClipboardCheck, FileText, LayoutDashboard, LogOut, Menu, Receipt,
  UserPlus, Users, Wallet, Wrench, Shuffle, ChevronRight,
} from 'lucide-react'
import { lazy, Suspense, useState, type ComponentType } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog'
import { LoadingBlock } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Logo } from '@/components/Logo'
import { ThemeToggle } from '@/components/ThemeToggle'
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

const COLLAPSED_KEY = 'waha:sidebar-collapsed'

function SidebarNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { isOwner } = useAuth()
  return (
    <nav className={cn('flex-1 overflow-y-auto overflow-x-hidden py-4', collapsed ? 'space-y-3 px-3' : 'space-y-6 px-4')} aria-label="Main">
      {NAV.map((group) => (
        <div key={group.section}>
          {collapsed
            ? <div className="mx-2 mb-3 border-t border-sidebar-border first:hidden" />
            : (
              <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                {group.section}
              </p>
            )}
          <ul className="space-y-1">
            {group.items.filter((i) => !i.ownerOnly || isOwner).map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  onClick={onNavigate}
                  title={collapsed ? label : undefined}
                  aria-label={collapsed ? label : undefined}
                  className={({ isActive }) => cn(
                    'flex items-center rounded-lg text-sm transition-colors',
                    collapsed ? 'justify-center p-2.5' : 'gap-3 border-l-2 px-3 py-2.5',
                    isActive
                      ? cn('bg-sidebar-accent font-medium text-white', collapsed ? 'ring-1 ring-copper' : 'border-copper')
                      : 'border-transparent text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-white',
                  )}
                >
                  <Icon className="size-[18px] shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className={cn('flex h-16 shrink-0 items-center gap-3 border-b border-sidebar-border', collapsed ? 'justify-center px-0' : 'px-6')}>
      <Logo tone="white" className={collapsed ? 'h-7' : 'h-9'} />
      {!collapsed && (
        <div className="min-w-0 border-l border-sidebar-border pl-3 leading-tight">
          <p className="truncate font-semibold text-white">Residences</p>
          <p className="text-xs text-sidebar-foreground/60">Property ERP</p>
        </div>
      )}
    </div>
  )
}

function initials(name: string) {
  return name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()
}

/** Section and page for the current URL; detail pages (/buildings/4) match their list page. */
function useCurrentPage() {
  const { pathname } = useLocation()
  for (const group of NAV) {
    const item = group.items.find((i) => pathname === i.to || pathname.startsWith(`${i.to}/`))
    if (item) return { section: group.section, item }
  }
  return null
}

function UserMenu() {
  const { user, isOwner, logout } = useAuth()
  const navigate = useNavigate()
  const [changingPassword, setChangingPassword] = useState(false)
  if (!user) return null
  return (
    <>
    <ChangePasswordDialog open={changingPassword} onOpenChange={setChangingPassword} />
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex items-center gap-2.5 rounded-full p-1 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 sm:pl-3"
        aria-label="Account menu"
      >
        <span className="hidden text-sm font-medium text-foreground sm:inline">{user.name}</span>
        <span className="grid size-9 place-items-center rounded-full bg-steel text-sm font-semibold text-white" aria-hidden>
          {initials(user.name)}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-72 p-1.5">
        <div className="flex items-center gap-3 px-2 py-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-steel font-semibold text-white" aria-hidden>
            {initials(user.name)}
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate font-medium text-foreground">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
            <span className="mt-1 inline-block rounded-full bg-copper/15 px-2 py-0.5 text-[11px] font-medium text-reserved">
              {isOwner ? 'Owner' : 'Building manager'}
            </span>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>{isOwner ? 'Access' : 'Your buildings'}</DropdownMenuLabel>
          {isOwner ? (
            <DropdownMenuItem onClick={() => navigate('/buildings')}>
              <Building2 /> All {user.buildings.length} buildings
            </DropdownMenuItem>
          ) : user.buildings.length ? user.buildings.map((b) => (
            <DropdownMenuItem key={b.id} onClick={() => navigate(`/buildings/${b.id}`)}>
              <Building2 /> <span className="font-medium">{b.code}</span>
              <span className="truncate text-muted-foreground">{b.name}</span>
            </DropdownMenuItem>
          )) : <p className="px-1.5 py-1 text-sm text-muted-foreground">No buildings assigned</p>}
        </DropdownMenuGroup>
        {isOwner && (
          <DropdownMenuItem onClick={() => navigate('/assignments')}>
            <Shuffle /> Managers & buildings
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => navigate('/activity')}>
          <Activity /> Activity log
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => setChangingPassword(true)}>
          <KeyRound /> Change password
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={async () => { await logout(); navigate('/login') }}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  )
}

const AskWahaPanel = lazy(() => import('@/components/AskWahaPanel').then((m) => ({ default: m.AskWahaPanel })))

/** Opens the AI assistant. The panel's code (and the markdown renderer) loads on first open. */
function AskWahaButton() {
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState(false)
  return (
    <>
      <Button variant="outline" className="h-9 gap-1.5 rounded-full border-primary/30 px-3 text-primary hover:bg-primary/10 hover:text-primary"
        onClick={() => { setLoaded(true); setOpen(true) }} aria-label="Ask Waha, the AI assistant">
        <Sparkles /> <span className="hidden sm:inline">Ask Waha</span>
      </Button>
      {loaded && (
        <Suspense fallback={null}>
          <AskWahaPanel open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
    </>
  )
}

function TopBar({ onMenu, menuLabel }: { onMenu: () => void; menuLabel: string }) {
  const { user } = useAuth()
  const current = useCurrentPage()
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-card/95 px-4 backdrop-blur sm:px-6">
      <Button variant="outline" size="icon" className="border-foreground/25 text-foreground" aria-label={menuLabel} title={menuLabel} onClick={onMenu}>
        <Menu />
      </Button>
      {current ? (
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="hidden text-muted-foreground sm:inline">{current.section}</span>
          <ChevronRight className="hidden size-4 shrink-0 text-muted-foreground/60 sm:block" aria-hidden />
          <NavLink to={current.item.to} className="flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 font-medium text-foreground hover:bg-muted">
            <current.item.icon className="size-4 shrink-0 text-primary" />
            <span className="truncate">{current.item.label}</span>
          </NavLink>
        </nav>
      ) : <Logo className="h-7" />}
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        {user && <AskWahaButton />}
        <ThemeToggle />
        {user && <UserMenu />}
      </div>
    </header>
  )
}

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')
  const isDesktop = () => window.matchMedia('(min-width: 1024px)').matches

  const toggleCollapsed = () => setCollapsed((c) => {
    localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1')
    return !c
  })

  return (
    <div className="min-h-screen bg-background">
      {/* desktop sidebar: full (288px) or icon rail (76px) */}
      <aside className={cn(
        'fixed inset-y-0 left-0 z-30 hidden flex-col bg-sidebar transition-[width] duration-200 lg:flex',
        collapsed ? 'w-[76px]' : 'w-72',
      )}>
        <Brand collapsed={collapsed} />
        <SidebarNav collapsed={collapsed} />
      </aside>

      {/* mobile drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground"
          showCloseButton={false}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-full flex-col">
            <Brand />
            <SidebarNav onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className={cn('transition-[padding] duration-200', collapsed ? 'lg:pl-[76px]' : 'lg:pl-72')}>
        <TopBar
          menuLabel={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onMenu={() => (isDesktop() ? toggleCollapsed() : setMobileOpen(true))}
        />
        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Suspense fallback={<LoadingBlock rows={8} />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
