import { Download } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { ErrorState, LoadingBlock, PageHeader, Panel, Pill, StatePill, downloadCsv } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, money, pct, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import { cn } from '@/lib/utils'

interface Alerts {
  thresholds: { expiring_windows: number[]; low_occupancy_pct: number; low_collection_pct: number; low_health_score: number; large_expense_aed: number }
  overdue: { count: number; total: number; top: { agreement: number; tenant: string; room: string; building: string; building_id: number; balance: number }[] }
  expiring: Record<string, number> & { soonest: { agreement: number; tenant: string; room: string; building: string; end_date: string; days_left: number }[] }
  vacant: { total: number; by_building: { building_id: number; building: string; vacant: number; occupancy_rate: number }[] }
  maintenance: { open: number; urgent_or_high: number; stale: number; items: { id: number; room: string; building: string; priority: string; status: string; description: string; days_open: number }[] }
  underperforming: { building_id: number; building: string; name: string; reasons: string[]; health_score: number }[]
  large_expenses: { id: number; building: string; building_id: number; category: string; amount: number; date: string; description: string }[]
}

function Section({ id, title, summary, csv, children }: { id: string; title: string; summary: ReactNode; csv?: () => void; children: ReactNode }) {
  return (
    <Panel className="scroll-mt-6" bodyClassName="p-0"
      title={<span id={id} className="flex items-center gap-2">{title} <span className="font-normal text-muted-foreground">· {summary}</span></span>}
      action={csv && <Button variant="ghost" size="xs" onClick={csv}><Download /> CSV</Button>}>
      {children}
    </Panel>
  )
}

export function ReportsPage() {
  const { data, error, refetch } = useGet<Alerts>('/reports/alerts/')
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!data) return <><PageHeader title="Alerts & reports" /><LoadingBlock rows={10} /></>
  const t = data.thresholds
  const [w30, w60, w90] = t.expiring_windows

  return (
    <>
      <PageHeader title="Alerts & reports"
        description={`What needs attention across your buildings. Thresholds: occupancy < ${t.low_occupancy_pct}%, collection < ${t.low_collection_pct}%, health < ${t.low_health_score}, expenses ≥ ${money(t.large_expense_aed)}.`} />

      <div className="grid gap-6 xl:grid-cols-2">
        <Section id="underperforming" title="Underperforming buildings" summary={`${data.underperforming.length} flagged`}>
          {data.underperforming.length === 0 ? <p className="p-4 text-sm text-muted-foreground">All buildings are within thresholds.</p> : (
            <ul className="divide-y">
              {data.underperforming.map((u) => (
                <li key={u.building_id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <Link to={`/buildings/${u.building_id}`} className="font-medium text-primary hover:underline">{u.building} {u.name}</Link>
                    <div className="mt-1 flex flex-wrap gap-1">{u.reasons.map((r) => <Pill key={r} className="bg-maintenance-bg text-maintenance border-maintenance/25">{r}</Pill>)}</div>
                  </div>
                  <span className="text-sm text-muted-foreground">Health {u.health_score}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section id="overdue" title="Overdue rent" summary={`${data.overdue.count} tenants · ${money(data.overdue.total)}`}
          csv={() => downloadCsv('overdue-top.csv', data.overdue.top)}>
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Tenant</TableHead><TableHead>Room</TableHead><TableHead className="pr-4 text-right">Balance</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.overdue.top.map((o) => (
                <TableRow key={o.agreement}>
                  <TableCell className="pl-4"><Link to={`/agreements/${o.agreement}`} className="text-primary hover:underline">{o.tenant}</Link></TableCell>
                  <TableCell>{o.building} · {o.room}</TableCell>
                  <TableCell className="pr-4 text-right font-medium tabular-nums text-maintenance">{money(o.balance)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="px-4 py-2"><Link to="/payments?tab=overdue" className="text-xs font-medium text-primary hover:underline">All {data.overdue.count} overdue tenants →</Link></div>
        </Section>

        <Section id="expiring" title="Agreements ending soon"
          summary={`${data.expiring[`within_${w30}`]} in ${w30}d · ${data.expiring[`within_${w60}`]} in ${w60}d · ${data.expiring[`within_${w90}`]} in ${w90}d`}
          csv={() => downloadCsv('expiring-30-days.csv', data.expiring.soonest)}>
          <div className="max-h-96 overflow-auto">
            <Table>
              <TableHeader><TableRow><TableHead className="pl-4">Tenant</TableHead><TableHead>Room</TableHead><TableHead className="pr-4">Ends</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.expiring.soonest.map((x) => (
                  <TableRow key={x.agreement}>
                    <TableCell className="pl-4"><Link to={`/agreements/${x.agreement}`} className="text-primary hover:underline">{x.tenant}</Link></TableCell>
                    <TableCell>{x.building} · {x.room}</TableCell>
                    <TableCell className="pr-4">{formatDate(x.end_date)} <span className={cn('ml-1 text-xs', x.days_left <= 14 ? 'text-maintenance' : 'text-muted-foreground')}>{x.days_left}d</span></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="px-4 py-2"><Link to={`/agreements?expiring_within=${w30}`} className="text-xs font-medium text-primary hover:underline">Open in agreements →</Link></div>
        </Section>

        <Section id="maintenance" title="Unresolved maintenance" summary={`${data.maintenance.open} open · ${data.maintenance.urgent_or_high} urgent/high · ${data.maintenance.stale} older than 7 days`}
          csv={() => downloadCsv('maintenance-urgent.csv', data.maintenance.items)}>
          <ul className="divide-y">
            {data.maintenance.items.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div><p className="font-medium text-foreground">{m.description}</p><p className="text-xs text-muted-foreground">{m.building} · {m.room} · open {m.days_open} days</p></div>
                <div className="flex gap-1"><StatePill value={m.priority} /><StatePill value={m.status} /></div>
              </li>
            ))}
          </ul>
          <div className="px-4 py-2"><Link to="/maintenance?open=true" className="text-xs font-medium text-primary hover:underline">Maintenance list →</Link></div>
        </Section>

        <Section id="vacant" title="Vacant rooms" summary={`${data.vacant.total} ready to let`} csv={() => downloadCsv('vacant-by-building.csv', data.vacant.by_building)}>
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Building</TableHead><TableHead className="text-right">Vacant</TableHead><TableHead className="pr-4 text-right">Occupancy</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.vacant.by_building.map((v) => (
                <TableRow key={v.building_id}>
                  <TableCell className="pl-4"><Link to={`/buildings/${v.building_id}?status=AVAILABLE`} className="text-primary hover:underline">{v.building}</Link></TableCell>
                  <TableCell className="text-right tabular-nums">{v.vacant}</TableCell>
                  <TableCell className={cn('pr-4 text-right tabular-nums', v.occupancy_rate < t.low_occupancy_pct && 'font-semibold text-maintenance')}>{pct(v.occupancy_rate)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>

        <Section id="expenses" title="Significant expenses" summary={`≥ ${money(t.large_expense_aed)}, last 30 days`} csv={() => downloadCsv('large-expenses.csv', data.large_expenses)}>
          {data.large_expenses.length === 0 ? <p className="p-4 text-sm text-muted-foreground">None.</p> : (
            <ul className="divide-y">
              {data.large_expenses.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div><p className="font-medium text-foreground">{x.description}</p><p className="text-xs text-muted-foreground">{x.building} · {titleCase(x.category)} · {formatDate(x.date)}</p></div>
                  <span className="font-semibold tabular-nums">{money(x.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  )
}
