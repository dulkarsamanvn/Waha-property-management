import { Wallet } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { EmptyState, ErrorState, LoadingBlock, PageHeader, Pager, Panel, Pill } from '@/components/common'
import { RecordPaymentDialog, ReminderButton } from '@/components/dialogs'
import { BuildingSelect, FilterBar, SearchInput, Tabs } from '@/components/filters'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, money, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { OverdueRow, Paginated, Payment } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'
import { cn } from '@/lib/utils'

export function PaymentsPage() {
  const { get, set, page } = useUrlParams()
  const tab = get('tab', 'overdue')
  const building = get('building')
  const search = get('search')
  const [paying, setPaying] = useState<OverdueRow | null>(null)

  const overdue = useGet<Paginated<OverdueRow>>(tab === 'overdue' ? '/payments/overdue/' : null, { building, search, page })
  const recent = useGet<Paginated<Payment>>(tab === 'recent' ? '/payments/' : null, { building, search, page })
  const total = overdue.data?.results.reduce((s, r) => s + r.balance, 0) ?? 0

  return (
    <>
      <PageHeader title="Payments" description="Tenants with unpaid rent, and every payment recorded." />
      <FilterBar>
        <Tabs value={tab} onChange={(v) => set({ tab: v })} tabs={[
          { value: 'overdue', label: 'Overdue', count: overdue.data?.count },
          { value: 'recent', label: 'Recent payments' },
        ]} />
        <BuildingSelect value={building} onChange={(v) => set({ building: v })} className="sm:w-64" />
        <SearchInput value={search} onChange={(v) => set({ search: v })} placeholder="Tenant or room" className="sm:w-64" />
      </FilterBar>

      {tab === 'overdue' ? (
        <Panel bodyClassName="p-0" title={overdue.data ? `${overdue.data.count.toLocaleString()} tenants owe rent` : 'Overdue'}
          action={overdue.data && <span className="text-xs text-muted-foreground">This page: {money(total)} · largest balances first</span>}>
          {overdue.error ? <div className="p-4"><ErrorState error={overdue.error} /></div> : !overdue.data ? <div className="p-4"><LoadingBlock /></div>
            : overdue.data.results.length === 0 ? <EmptyState title="No overdue rent" description="Every tenant in this view is up to date." /> : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">Tenant</TableHead>
                      <TableHead>Room</TableHead>
                      <TableHead className="text-right">Balance</TableHead>
                      <TableHead>Overdue since</TableHead>
                      <TableHead>Last payment</TableHead>
                      <TableHead className="pr-4 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {overdue.data.results.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="pl-4">
                          <Link to={`/agreements/${r.id}`} className="font-medium text-primary hover:underline">{r.tenant_name}</Link>
                          <div className="text-xs text-muted-foreground">{r.tenant_phone}</div>
                        </TableCell>
                        <TableCell>
                          <Link to={`/buildings/${r.building}?room=${r.room}`} className="hover:underline">{r.building_code} · {r.room_number}</Link>
                          {r.status === 'ENDED' && <Pill className="ml-2 bg-muted">Moved out</Pill>}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-maintenance">{money(r.balance)}</TableCell>
                        <TableCell>
                          <span className={cn('font-medium', r.days_overdue > 60 ? 'text-maintenance' : r.days_overdue > 30 ? 'text-reserved' : 'text-foreground')}>
                            {r.days_overdue} days
                          </span>
                          <div className="text-xs text-muted-foreground">since {formatDate(r.oldest_unpaid_due)}</div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{formatDate(r.last_payment_on)}</TableCell>
                        <TableCell className="pr-4">
                          <div className="flex justify-end gap-1.5">
                            <ReminderButton agreementId={r.id} />
                            <Button size="sm" onClick={() => setPaying(r)}><Wallet /> Record payment</Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          {overdue.data && <div className="px-4 pb-3"><Pager page={overdue.data.page} totalPages={overdue.data.total_pages}
            count={overdue.data.count} label="tenants" onPage={(p) => set({ page: p }, false)} /></div>}
        </Panel>
      ) : (
        <Panel bodyClassName="p-0">
          {recent.error ? <div className="p-4"><ErrorState error={recent.error} /></div> : !recent.data ? <div className="p-4"><LoadingBlock /></div> : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Date</TableHead>
                    <TableHead>Tenant</TableHead>
                    <TableHead>Room</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Recorded by</TableHead>
                    <TableHead className="pr-4 text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recent.data.results.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="pl-4">{formatDate(p.paid_on)}</TableCell>
                      <TableCell><Link to={`/agreements/${p.agreement}`} className="text-primary hover:underline">{p.tenant_name}</Link></TableCell>
                      <TableCell>{p.building_code} · {p.room_number}</TableCell>
                      <TableCell>{titleCase(p.method)}</TableCell>
                      <TableCell className="text-muted-foreground">{p.reference || '—'}</TableCell>
                      <TableCell className="text-muted-foreground">{p.recorded_by_name}</TableCell>
                      <TableCell className="pr-4 text-right font-medium tabular-nums">{money(p.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {recent.data && <div className="px-4 pb-3"><Pager page={recent.data.page} totalPages={recent.data.total_pages}
            count={recent.data.count} label="payments" onPage={(p) => set({ page: p }, false)} /></div>}
        </Panel>
      )}

      {paying && (
        <RecordPaymentDialog open={!!paying} onOpenChange={(o) => !o && setPaying(null)} agreementId={paying.id}
          tenantName={`${paying.tenant_name} · ${paying.building_code} ${paying.room_number}`} balance={paying.balance} />
      )}
    </>
  )
}
