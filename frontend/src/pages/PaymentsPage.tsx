import { CalendarDays, CreditCard, DoorOpen, Hash, MessageCircle, Phone, UserRound, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { PageHeader, Pill } from '@/components/common'
import { DataTable, IconText, type Column } from '@/components/DataTable'
import { BulkReminderDialog, RecordPaymentDialog, ReminderButton } from '@/components/dialogs'
import { BuildingSelect, FilterBar, Tabs } from '@/components/filters'
import { Button } from '@/components/ui/button'
import { formatDate, money, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { OverdueRow, Paginated, Payment } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'
import { cn } from '@/lib/utils'

function roomLink(r: { building: number; room: number; building_code: string; room_number: string }) {
  return (
    <IconText icon={<DoorOpen />}>
      <Link to={`/buildings/${r.building}?room=${r.room}`} className="hover:underline">{r.building_code} · {r.room_number}</Link>
    </IconText>
  )
}

const RECENT_COLUMNS: Column<Payment>[] = [
  { id: 'date', header: 'Date', cell: (p) => <IconText icon={<CalendarDays />}>{formatDate(p.paid_on)}</IconText> },
  {
    id: 'tenant', header: 'Tenant', hideable: false,
    cell: (p) => <Link to={`/agreements/${p.agreement}`} className="font-medium text-primary hover:underline">{p.tenant_name}</Link>,
  },
  { id: 'room', header: 'Room', cell: (p) => <IconText icon={<DoorOpen />}>{p.building_code} · {p.room_number}</IconText> },
  { id: 'method', header: 'Method', cell: (p) => <IconText icon={<CreditCard />}>{titleCase(p.method)}</IconText> },
  { id: 'reference', header: 'Reference', cell: (p) => <IconText icon={<Hash />} className="text-muted-foreground">{p.reference || '—'}</IconText> },
  { id: 'recorded_by', header: 'Recorded by', cell: (p) => <IconText icon={<UserRound />} className="text-muted-foreground">{p.recorded_by_name}</IconText> },
  { id: 'amount', header: 'Amount', align: 'right', hideable: false, className: 'font-semibold tabular-nums', cell: (p) => money(p.amount) },
]

export function PaymentsPage() {
  const { get, set, page } = useUrlParams()
  const tab = get('tab', 'overdue')
  const building = get('building')
  const search = get('search')
  const [paying, setPaying] = useState<OverdueRow | null>(null)
  const [selected, setSelected] = useState<Set<string | number>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)
  // a different filter means a different list: start a fresh selection
  useEffect(() => setSelected(new Set()), [tab, building, search])

  const overdue = useGet<Paginated<OverdueRow>>(tab === 'overdue' ? '/payments/overdue/' : null, { building, search, page })
  const recent = useGet<Paginated<Payment>>(tab === 'recent' ? '/payments/' : null, { building, search, page })
  const pageTotal = overdue.data?.results.reduce((s, r) => s + r.balance, 0) ?? 0

  const overdueColumns: Column<OverdueRow>[] = [
    {
      id: 'tenant', header: 'Tenant', hideable: false,
      cell: (r) => <Link to={`/agreements/${r.id}`} className="font-medium text-primary hover:underline">{r.tenant_name}</Link>,
    },
    { id: 'phone', header: 'Phone', cell: (r) => <IconText icon={<Phone />} className="text-muted-foreground">{r.tenant_phone}</IconText> },
    {
      id: 'room', header: 'Room',
      cell: (r) => <>{roomLink(r)}{r.status === 'ENDED' && <Pill className="ml-2 bg-muted">Moved out</Pill>}</>,
    },
    { id: 'balance', header: 'Balance', align: 'right', className: 'font-semibold tabular-nums text-maintenance', cell: (r) => money(r.balance) },
    {
      id: 'days', header: 'Days overdue', align: 'right',
      cell: (r) => (
        <span className={cn('font-medium tabular-nums', r.days_overdue > 60 ? 'text-maintenance' : r.days_overdue > 30 ? 'text-reserved' : 'text-foreground')}>
          {r.days_overdue} days
        </span>
      ),
    },
    { id: 'since', header: 'Oldest unpaid', cell: (r) => <IconText icon={<CalendarDays />}>{formatDate(r.oldest_unpaid_due)}</IconText> },
    { id: 'last_payment', header: 'Last payment', cell: (r) => <IconText icon={<CalendarDays />} className="text-muted-foreground">{formatDate(r.last_payment_on)}</IconText> },
    {
      id: 'actions', header: 'Actions', align: 'right', hideable: false,
      cell: (r) => (
        <div className="flex justify-end gap-1.5">
          <ReminderButton agreementId={r.id} />
          <Button size="sm" onClick={() => setPaying(r)}><Wallet /> Record payment</Button>
        </div>
      ),
    },
  ]

  const searchProps = { value: search, onChange: (v: string) => set({ search: v }), placeholder: 'Search by tenant or room' }

  return (
    <>
      <PageHeader title="Payments" description="Tenants with unpaid rent, and every payment recorded." />
      <FilterBar>
        <Tabs value={tab} onChange={(v) => set({ tab: v })} tabs={[
          { value: 'overdue', label: 'Overdue', count: overdue.data?.count },
          { value: 'recent', label: 'Recent payments' },
        ]} />
        <BuildingSelect value={building} onChange={(v) => set({ building: v })} className="sm:w-64" />
      </FilterBar>

      {tab === 'overdue' ? (
        <DataTable
          tableId="payments-overdue" label="tenants" columns={overdueColumns} rowKey={(r) => r.id}
          title={<>Overdue rent {overdue.data && <span className="ml-1 text-sm font-normal text-muted-foreground">· {money(pageTotal)} on this page, largest first</span>}</>}
          data={overdue.data} error={overdue.error} isFetching={overdue.isFetching}
          onPage={(p) => set({ page: p }, false)} search={searchProps}
          emptyTitle="No overdue rent" emptyDescription="Every tenant in this view is up to date."
          selection={{
            selected, onChange: setSelected,
            actions: <Button size="sm" onClick={() => setBulkOpen(true)}><MessageCircle /> Send reminders ({selected.size})</Button>,
          }}
        />
      ) : (
        <DataTable
          tableId="payments-recent" title="Recent payments" label="payments" columns={RECENT_COLUMNS} rowKey={(p) => p.id}
          data={recent.data} error={recent.error} isFetching={recent.isFetching}
          onPage={(p) => set({ page: p }, false)} search={searchProps} emptyTitle="No payments found"
        />
      )}

      <BulkReminderDialog open={bulkOpen} onOpenChange={setBulkOpen} agreementIds={[...selected].map(Number)}
        onDone={() => setSelected(new Set())} />

      {paying && (
        <RecordPaymentDialog open={!!paying} onOpenChange={(o) => !o && setPaying(null)} agreementId={paying.id}
          tenantName={`${paying.tenant_name} · ${paying.building_code} ${paying.room_number}`} balance={paying.balance} />
      )}
    </>
  )
}
