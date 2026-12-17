import { BarChart3, CalendarClock, Receipt, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'

import { TrendChart } from '@/components/charts'
import { ErrorState, KpiCard, LoadingBlock, PageHeader, Panel } from '@/components/common'
import { FilterBar } from '@/components/filters'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { isoDate, money, pct, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { TrendRow } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'
import { cn } from '@/lib/utils'

interface Finance {
  month: string
  label: string
  totals: { due: number; collected: number; expenses: number; profit: number }
  buildings: { building_id: number; building: string; name: string; manager_name: string | null; due: number; collected: number;
    expenses: number; profit: number; margin_pct: number | null }[]
  expense_categories: { category: string; total: number }[]
  trend: TrendRow[]
}

export function FinancePage() {
  const { get, set } = useUrlParams()
  const month = get('month', isoDate().slice(0, 7))
  const { data, error, refetch } = useGet<Finance>('/reports/finance/', { month })
  if (error) return <ErrorState error={error} onRetry={refetch} />

  return (
    <>
      <PageHeader title="Finance" description="Revenue against expenses, by month and by building. Every figure is summed from payments, rent charges and expense records."
        actions={<span className="max-w-xs text-xs text-muted-foreground">A full general ledger lives in the accounting system (e.g. Xero / Zoho Books); this view feeds it.</span>} />
      <FilterBar>
        <Input type="month" value={month} onChange={(e) => set({ month: e.target.value })} className="bg-card sm:w-44" aria-label="Month" />
      </FilterBar>

      {!data ? <LoadingBlock rows={10} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard accent="steel" icon={<CalendarClock />} label={`Rent due · ${data.label}`} value={money(data.totals.due)} sub="Charges falling due this month" />
            <KpiCard accent="green" icon={<Wallet />} label="Collected" value={money(data.totals.collected)}
              sub={data.totals.due ? `${pct((data.totals.collected / data.totals.due) * 100, 0)} of rent due` : undefined} to="/payments?tab=recent" />
            <KpiCard accent="copper" icon={<Receipt />} label="Expenses" value={money(data.totals.expenses)} to={`/expenses?month=${data.month}`} />
            <KpiCard accent="slate" icon={<BarChart3 />} label="Operating profit" value={money(data.totals.profit)} tone={data.totals.profit >= 0 ? 'good' : 'bad'}
              sub={data.totals.collected ? `Margin ${pct((data.totals.profit / data.totals.collected) * 100)}` : undefined} />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
            <Panel title="Collected vs expenses (6 months)"><TrendChart data={data.trend} height={280} /></Panel>
            <Panel title={`Expense mix · ${data.label}`}>
              <ul className="space-y-3">
                {data.expense_categories.map((c) => (
                  <li key={c.category}>
                    <div className="flex justify-between text-sm"><span>{titleCase(c.category)}</span><span className="tabular-nums">{money(c.total)}</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-muted">
                      <div className="h-1.5 rounded-full bg-copper" style={{ width: `${(c.total / (data.totals.expenses || 1)) * 100}%` }} />
                    </div>
                  </li>
                ))}
                {data.expense_categories.length === 0 && <p className="text-sm text-muted-foreground">No expenses this month.</p>}
              </ul>
            </Panel>
          </div>

          <Panel title={`Profit & loss by building · ${data.label}`} className="mt-6" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Building</TableHead>
                    <TableHead>Manager</TableHead>
                    <TableHead className="text-right">Rent due</TableHead>
                    <TableHead className="text-right">Collected</TableHead>
                    <TableHead className="text-right">Expenses</TableHead>
                    <TableHead className="text-right">Profit</TableHead>
                    <TableHead className="pr-4 text-right">Margin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.buildings.map((b) => (
                    <TableRow key={b.building_id}>
                      <TableCell className="pl-4"><Link to={`/buildings/${b.building_id}`} className="font-medium text-primary hover:underline">{b.building}</Link>
                        <span className="ml-2 text-muted-foreground">{b.name}</span></TableCell>
                      <TableCell>{b.manager_name ?? '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(b.due)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(b.collected)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Link to={`/expenses?building=${b.building_id}&month=${data.month}`} className="hover:underline">{money(b.expenses)}</Link></TableCell>
                      <TableCell className={cn('text-right font-medium tabular-nums', b.profit < 0 && 'text-maintenance')}>{money(b.profit)}</TableCell>
                      <TableCell className="pr-4 text-right tabular-nums">{b.margin_pct == null ? '—' : pct(b.margin_pct)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell className="pl-4 font-semibold" colSpan={2}>Portfolio</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{money(data.totals.due)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{money(data.totals.collected)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{money(data.totals.expenses)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{money(data.totals.profit)}</TableCell>
                    <TableCell className="pr-4" />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </Panel>
        </>
      )}
    </>
  )
}
