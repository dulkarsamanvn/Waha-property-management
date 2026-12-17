import {
  AlertTriangle, ArrowRight, BarChart3, Bell, Building2, CalendarClock, ClipboardCheck, DoorOpen, Percent, Receipt, Shuffle,
  TrendingUp, UserPlus, Wallet, Wrench,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { BuildingBars, TrendChart } from '@/components/charts'
import { ActionTile, ErrorState, HealthBadge, KpiCard, LoadingBlock, PageHeader, Panel, Pill } from '@/components/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, formatDateTime, money, number, pct, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { Dashboard } from '@/lib/types'
import { cn } from '@/lib/utils'

const SEVERITY = {
  high: 'border-l-maintenance bg-maintenance-bg/50',
  medium: 'border-l-copper bg-reserved-bg/50',
  low: 'border-l-steel bg-occupied-bg/50',
}

export function DashboardPage() {
  const { user, isOwner } = useAuth()
  const { data, isLoading, error, refetch } = useGet<Dashboard>('/dashboard/')

  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (isLoading || !data) return <><PageHeader title="Dashboard" /><LoadingBlock rows={10} /></>

  const k = data.kpis
  const month = new Date(data.as_of).toLocaleString('en-GB', { month: 'long', year: 'numeric' })
  return (
    <>
      <PageHeader
        title={isOwner ? 'Portfolio overview' : `Good day, ${user?.name.split(' ')[0]}`}
        description={isOwner
          ? `All ${k.buildings} buildings · figures calculated live from records · as of ${formatDate(data.as_of)}`
          : `Your buildings: ${data.buildings.map((b) => b.code).join(', ')} · as of ${formatDate(data.as_of)}`}
      />

      {/* KPIs: every card links to the records behind it */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard accent="steel" label="Occupancy" icon={<Percent />} value={pct(k.occupancy_rate)}
          sub={`${number(k.occupied_rooms)} of ${number(k.total_rooms)} rooms occupied`} to="/buildings"
          tone={k.occupancy_rate < 80 ? 'warn' : 'default'} />
        <KpiCard accent="green" label="Vacant rooms" icon={<DoorOpen />} value={number(k.vacant_rooms)}
          sub={`${k.reserved_rooms} reserved · ${k.maintenance_rooms} in maintenance`} to="/reports#vacant" />
        <KpiCard accent="steel" label="Expected monthly income" icon={<TrendingUp />} value={money(k.expected_monthly_income)}
          sub="Active agreements, converted to monthly" to="/agreements?status=ACTIVE" />
        <KpiCard accent="green" label={`Collected · ${month}`} icon={<Wallet />} value={money(k.collected_this_month)}
          sub={`${pct(k.due_this_month ? (k.collected_this_month / k.due_this_month) * 100 : 0, 0)} of ${money(k.due_this_month)} due this month`}
          to="/payments?tab=recent" />
        <KpiCard accent="red" label="Outstanding rent" icon={<AlertTriangle />} value={money(k.outstanding)}
          sub={`Collection rate ${pct(k.collection_rate)} (last 90 days)`} to="/payments?tab=overdue"
          tone={k.collection_rate < 90 ? 'bad' : 'default'} />
        <KpiCard accent="copper" label={`Expenses · ${month}`} icon={<Receipt />} value={money(k.expenses_this_month)}
          sub="Running costs + maintenance" to="/expenses" />
        <KpiCard accent="green" label="Operating profit" icon={<BarChart3 />} value={money(k.operating_profit)}
          sub="Collected − expenses, this month" to="/finance" tone={k.operating_profit >= 0 ? 'default' : 'bad'} />
        <KpiCard accent="slate" label="Buildings" icon={<Building2 />} value={k.buildings}
          sub={`${number(k.total_rooms)} rooms`} to="/buildings" />
        <KpiCard accent="red" label="Open maintenance" icon={<Wrench />} value={k.open_maintenance}
          sub={`${data.alert_counts.open_maintenance} unresolved requests`} to="/maintenance?open=true" />
        <KpiCard accent="copper" label="Ending ≤ 30 days" icon={<CalendarClock />} value={data.alert_counts.expiring_30}
          sub="Agreements to renew or re-let" to="/agreements?expiring_within=30" />
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Quick actions">
          <div className="grid grid-cols-2 gap-3">
            <ActionTile accent="green" to="/onboarding" label="New tenant" icon={<UserPlus />} />
            <ActionTile accent="steel" to="/payments?tab=overdue" label="Record payment" icon={<Wallet />} />
            <ActionTile accent="red" to="/maintenance?new=1" label="Maintenance request" icon={<Wrench />} />
            <ActionTile accent="copper" to="/expenses?new=1" label="Add expense" icon={<Receipt />} />
            {isOwner ? (
              <>
                <ActionTile accent="slate" to="/reviews" label="Review requests" icon={<ClipboardCheck />} />
                <ActionTile accent="steel" to="/assignments" label="Managers & buildings" icon={<Shuffle />} />
              </>
            ) : (
              <>
                <ActionTile accent="slate" to="/reviews?new=1" label="Submit for review" icon={<ClipboardCheck />} />
                <ActionTile accent="steel" to="/reports" label="Alerts & reports" icon={<Bell />} />
              </>
            )}
          </div>
        </Panel>

        {/* Alerts */}
        <Panel title="Needs attention" className="xl:col-span-1" action={<Link to="/reports" className="text-xs font-medium text-primary hover:underline">All alerts</Link>}
          bodyClassName="p-0">
          {data.alerts.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">Nothing needs attention right now.</p>
          ) : (
            <ul className="divide-y">
              {data.alerts.map((a, i) => (
                <li key={i}>
                  <Link to={a.link} className={cn('block border-l-4 px-4 py-3 transition hover:bg-muted/60', SEVERITY[a.severity])}>
                    <p className="text-sm font-medium text-foreground">{a.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{a.detail}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* Building comparison */}
        <Panel title="Occupancy by building" className="md:col-span-2"
          action={<span className="text-xs text-muted-foreground">Click a bar to open the building</span>}>
          <BuildingBars data={data.buildings} metric="occupancy_rate" label="Occupancy" format={(v) => pct(v)}
            threshold={75} thresholdLabel="75% target" />
        </Panel>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Panel title="Outstanding rent by building" action={<Link to="/payments?tab=overdue" className="text-xs font-medium text-primary hover:underline">Overdue tenants</Link>}>
          <BuildingBars data={data.buildings} metric="outstanding" label="Outstanding" format={(v) => money(v)} />
        </Panel>
        <Panel title="Rent collected vs expenses (6 months)" action={<Link to="/finance" className="text-xs font-medium text-primary hover:underline">Finance</Link>}>
          <TrendChart data={data.trend} />
        </Panel>
      </div>

      {/* Building table: the same figures as the charts, in numbers */}
      <Panel title="Building performance" className="mt-6" bodyClassName="p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Building</TableHead>
                <TableHead>Manager</TableHead>
                <TableHead className="text-right">Occupancy</TableHead>
                <TableHead className="text-right">Collected (month)</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                <TableHead className="text-right">Expenses (month)</TableHead>
                <TableHead className="text-right">Profit</TableHead>
                <TableHead className="pr-4">Health</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.buildings.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="pl-4">
                    <Link to={`/buildings/${b.id}`} className="font-medium text-primary hover:underline">{b.code}</Link>
                    <span className="ml-2 text-muted-foreground">{b.name}</span>
                  </TableCell>
                  <TableCell>{b.manager_name ?? '—'}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', b.occupancy_rate < 75 && 'font-semibold text-maintenance')}>{pct(b.occupancy_rate)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(b.collected_this_month)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    <Link to={`/payments?tab=overdue&building=${b.id}`}
                      className={cn('hover:underline', b.collection_rate < 85 && 'font-semibold text-maintenance')}>{money(b.outstanding)}</Link>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{money(b.expenses_this_month)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(b.operating_profit)}</TableCell>
                  <TableCell className="pr-4"><HealthBadge score={b.health_score} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        {isOwner && (
          <Panel title="Manager performance" className="xl:col-span-2" bodyClassName="p-0"
            action={<Link to="/assignments" className="text-xs font-medium text-primary hover:underline">Change assignments</Link>}>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Manager</TableHead>
                    <TableHead>Buildings</TableHead>
                    <TableHead className="text-right">Occupancy</TableHead>
                    <TableHead className="text-right">Collection</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                    <TableHead className="text-right" title="Payments this month, credited to whoever managed the building on the payment date">Collected this month*</TableHead>
                    <TableHead className="text-right">Open jobs</TableHead>
                    <TableHead className="pr-4 text-right">Avg health</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.managers.map((m) => (
                    <TableRow key={m.manager ?? 0}>
                      <TableCell className="pl-4 font-medium">{m.manager_name}</TableCell>
                      <TableCell className="text-muted-foreground">{m.buildings.join(', ')}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(m.occupancy_rate)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(m.collection_rate)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(m.outstanding)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(m.credited_this_month)}</TableCell>
                      <TableCell className="text-right tabular-nums">{m.open_maintenance}</TableCell>
                      <TableCell className="pr-4 text-right"><HealthBadge score={m.avg_health_score} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
              * Credited by tenure: each payment counts for whoever managed the building on the payment date. Other figures are for the buildings each manager runs now.
            </p>
          </Panel>
        )}

        <Panel title={isOwner ? 'Waiting for your review' : 'My review requests'}
          className={isOwner ? '' : 'xl:col-span-1'}
          action={<Link to="/reviews" className="text-xs font-medium text-primary hover:underline">Open</Link>} bodyClassName="p-0">
          {data.pending_reviews.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No pending requests.</p>
          ) : (
            <ul className="divide-y">
              {data.pending_reviews.map((r) => (
                <li key={r.id} className="px-4 py-3">
                  <Link to="/reviews" className="group block">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="size-4 text-copper" />
                      <span className="text-sm font-medium text-foreground group-hover:underline">{r.title}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {r.building} · {titleCase(r.kind)}{r.amount ? ` · ${money(r.amount)}` : ''} · {r.submitted_by}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Recent activity" className={isOwner ? 'xl:col-span-3' : 'xl:col-span-2'}
          action={<Link to="/activity" className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">Full log <ArrowRight className="size-3" /></Link>}
          bodyClassName="p-0">
          {data.recent_activity.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No activity yet. Actions like payments and onboarding appear here.</p>
          ) : (
            <ul className="divide-y">
              {data.recent_activity.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="size-2 shrink-0 rounded-full bg-copper" aria-hidden />
                  <span className="font-medium text-foreground">{titleCase(a.action)}</span>
                  {a.building && <Pill className="bg-muted">{a.building}</Pill>}
                  <span className="truncate text-muted-foreground">{describe(a.details)}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">{a.user} · {formatDateTime(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  )
}

export function describe(details: Record<string, unknown>) {
  const parts: string[] = []
  if (details.tenant) parts.push(String(details.tenant))
  if (details.manager) parts.push(String(details.manager))
  if (details.name && details.code) parts.push(`${details.code} ${details.name}`)
  if (details.rooms) parts.push(`${details.rooms} rooms`)
  if (details.room) parts.push(`room ${details.room}`)
  if (details.amount) parts.push(money(Number(details.amount)))
  if (details.actual_cost) parts.push(money(Number(details.actual_cost)))
  if (details.to_manager) parts.push(`→ ${details.to_manager}`)
  if (details.title) parts.push(String(details.title))
  return parts.join(' · ')
}
