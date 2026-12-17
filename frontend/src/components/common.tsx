import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, Lock } from 'lucide-react'
import type { ReactNode, SelectHTMLAttributes } from 'react'
import { forwardRef } from 'react'
import { Link } from 'react-router-dom'

import { Button, buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage, errorStatus } from '@/lib/api'
import { cn } from '@/lib/utils'

// ------------------------------------------------------------------ link button
type ButtonVariant = 'default' | 'outline' | 'secondary' | 'ghost' | 'destructive' | 'link'
type ButtonSize = 'default' | 'xs' | 'sm' | 'lg'

/** A router link styled as a button. */
export function LinkButton({ to, variant = 'default', size = 'default', className, children }: {
  to: string
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
  children: ReactNode
}) {
  return <Link to={to} className={cn(buttonVariants({ variant, size }), className)}>{children}</Link>
}

// ------------------------------------------------------------------ page header
export function PageHeader({ title, description, actions }: {
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-navy">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

// --------------------------------------------------------------------- panel
export function Panel({ title, action, children, className, bodyClassName }: {
  title?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn('rounded-xl border bg-card shadow-xs', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="text-sm font-semibold text-navy">{title}</h2>
          {action}
        </header>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  )
}

// ------------------------------------------------------------------- KPI tile
export function KpiCard({ label, value, sub, to, tone = 'default', icon }: {
  label: string
  value: ReactNode
  sub?: ReactNode
  to?: string
  tone?: 'default' | 'good' | 'warn' | 'bad'
  icon?: ReactNode
}) {
  const toneClass = {
    default: 'text-navy',
    good: 'text-available',
    warn: 'text-reserved',
    bad: 'text-maintenance',
  }[tone]
  const body = (
    <div className={cn('group h-full rounded-xl border bg-card p-4 shadow-xs transition',
      to && 'hover:border-steel/50 hover:shadow-sm')}>
      <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span>{label}</span>
        {icon && <span className="text-steel/70">{icon}</span>}
      </div>
      <div className={cn('mt-2 text-2xl font-semibold tabular-nums', toneClass)}>{value}</div>
      {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
      {to && <div className="mt-2 text-xs font-medium text-steel opacity-0 transition group-hover:opacity-100">View details →</div>}
    </div>
  )
  return to ? <Link to={to} className="block h-full focus-visible:outline-2 focus-visible:outline-ring rounded-xl">{body}</Link> : body
}

// --------------------------------------------------------------- status pills
const ROOM_STATUS: Record<string, { label: string; className: string }> = {
  AVAILABLE: { label: 'Available', className: 'bg-available-bg text-available border-available/25' },
  OCCUPIED: { label: 'Occupied', className: 'bg-occupied-bg text-occupied border-occupied/25' },
  RESERVED: { label: 'Reserved', className: 'bg-reserved-bg text-reserved border-reserved/25' },
  MAINTENANCE: { label: 'Maintenance', className: 'bg-maintenance-bg text-maintenance border-maintenance/25' },
}

export const ROOM_STATUS_ORDER = ['AVAILABLE', 'OCCUPIED', 'RESERVED', 'MAINTENANCE'] as const

export function roomStatusClass(status: string) {
  return ROOM_STATUS[status]?.className ?? 'bg-muted text-muted-foreground'
}

export function StatusBadge({ status }: { status: string }) {
  const s = ROOM_STATUS[status]
  return <Pill className={s?.className}>{s?.label ?? status}</Pill>
}

const GENERIC: Record<string, string> = {
  ACTIVE: 'bg-available-bg text-available border-available/25',
  ENDED: 'bg-muted text-muted-foreground',
  OPEN: 'bg-reserved-bg text-reserved border-reserved/25',
  IN_PROGRESS: 'bg-occupied-bg text-occupied border-occupied/25',
  DONE: 'bg-available-bg text-available border-available/25',
  PENDING: 'bg-reserved-bg text-reserved border-reserved/25',
  APPROVED: 'bg-available-bg text-available border-available/25',
  REJECTED: 'bg-maintenance-bg text-maintenance border-maintenance/25',
  ACKNOWLEDGED: 'bg-occupied-bg text-occupied border-occupied/25',
  URGENT: 'bg-maintenance text-white border-maintenance',
  HIGH: 'bg-maintenance-bg text-maintenance border-maintenance/25',
  MEDIUM: 'bg-reserved-bg text-reserved border-reserved/25',
  LOW: 'bg-muted text-muted-foreground',
}

export function StatePill({ value }: { value: string }) {
  return <Pill className={GENERIC[value]}>{value.replace('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</Pill>
}

export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', className)}>
      {children}
    </span>
  )
}

export function HealthBadge({ score }: { score: number }) {
  const cls = score >= 80 ? 'bg-available-bg text-available border-available/25'
    : score >= 60 ? 'bg-reserved-bg text-reserved border-reserved/25'
      : 'bg-maintenance-bg text-maintenance border-maintenance/25'
  return <Pill className={cls}>Health {score}</Pill>
}

// ----------------------------------------------------------------- pagination
export function Pager({ page, totalPages, count, onPage, label = 'items' }: {
  page: number
  totalPages: number
  count: number
  onPage: (p: number) => void
  label?: string
}) {
  if (count === 0) return null
  return (
    <div className="flex items-center justify-between gap-2 pt-3 text-sm text-muted-foreground">
      <span>{count.toLocaleString()} {label} · page {page} of {totalPages}</span>
      <div className="flex gap-1">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft /> Prev
        </Button>
        <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)} aria-label="Next page">
          Next <ChevronRight />
        </Button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------ states
export function LoadingBlock({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const forbidden = errorStatus(error) === 403
  const Icon = forbidden ? Lock : AlertTriangle
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card px-6 py-14 text-center">
      <div className={cn('rounded-full p-3', forbidden ? 'bg-maintenance-bg text-maintenance' : 'bg-reserved-bg text-reserved')}>
        <Icon className="size-6" />
      </div>
      <div>
        <p className="font-semibold text-navy">{forbidden ? 'Access denied' : 'Could not load this page'}</p>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">{errorMessage(error)}</p>
        {forbidden && <p className="mt-1 text-xs text-muted-foreground">The server refused this request (HTTP 403).</p>}
      </div>
      {forbidden ? <LinkButton to="/buildings" variant="outline">Back to my buildings</LinkButton>
        : onRetry && <Button variant="outline" onClick={onRetry}>Try again</Button>}
    </div>
  )
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <Inbox className="size-8 text-mist" />
      <p className="font-medium text-navy">{title}</p>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
      {action}
    </div>
  )
}

// --------------------------------------------------------------- form fields
export function Field({ label, error, hint, children, className, htmlFor }: {
  label: string
  error?: string
  hint?: string
  children: ReactNode
  className?: string
  htmlFor?: string
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-navy">{label}</label>
      {children}
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p>
        : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** Native select styled like the inputs: accessible and mobile-friendly. */
export const NativeSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function NativeSelect({ className, children, ...props }, ref) {
    return (
      <select
        ref={ref}
        className={cn('h-8 rounded-lg border border-input bg-white px-2.5 text-sm text-navy outline-none',
          'focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive',
          className)}
        {...props}
      >
        {children}
      </select>
    )
  },
)

export function Stat({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-semibold tabular-nums text-navy">{value}</div>
    </div>
  )
}

/** Download rows as a CSV file (reports export). */
export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return
  const headers = Object.keys(rows[0])
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  a.click()
  URL.revokeObjectURL(url)
}
