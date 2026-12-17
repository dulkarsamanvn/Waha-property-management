import { CalendarDays, DoorOpen, Phone } from 'lucide-react'
import { Link } from 'react-router-dom'

import { NativeSelect, PageHeader, StatePill } from '@/components/common'
import { DataTable, IconText, type Column } from '@/components/DataTable'
import { BuildingSelect, FilterBar } from '@/components/filters'
import { formatDate, money, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { Agreement, Paginated } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'
import { cn } from '@/lib/utils'

function daysLeft(end: string) {
  return Math.ceil((new Date(end).getTime() - Date.now()) / 86_400_000)
}

const COLUMNS: Column<Agreement>[] = [
  {
    id: 'tenant', header: 'Tenant', hideable: false,
    cell: (a) => <Link to={`/agreements/${a.id}`} className="font-medium text-primary hover:underline">{a.tenant_name}</Link>,
  },
  { id: 'phone', header: 'Phone', defaultHidden: true, cell: (a) => <IconText icon={<Phone />}>{a.tenant_phone}</IconText> },
  {
    id: 'room', header: 'Room',
    cell: (a) => <IconText icon={<DoorOpen />}><Link to={`/buildings/${a.building}?room=${a.room}`} className="hover:underline">{a.building_code} · {a.room_number}</Link></IconText>,
  },
  { id: 'start', header: 'Start date', cell: (a) => <IconText icon={<CalendarDays />}>{formatDate(a.start_date)}</IconText> },
  {
    id: 'end', header: 'End date',
    cell: (a) => {
      const left = daysLeft(a.end_date)
      return (
        <IconText icon={<CalendarDays />}>
          {formatDate(a.end_date)}
          {a.status === 'ACTIVE' && left >= 0 && left <= 90 && (
            <span className={cn('text-xs font-medium', left <= 30 ? 'text-maintenance' : 'text-reserved')}>{left}d left</span>
          )}
        </IconText>
      )
    },
  },
  { id: 'frequency', header: 'Frequency', defaultHidden: true, cell: (a) => titleCase(a.frequency) },
  {
    id: 'rent', header: 'Rent', align: 'right', className: 'tabular-nums',
    cell: (a) => <>{money(a.rent_amount)} <span className="text-xs text-muted-foreground">/{titleCase(a.frequency).replace(/ly$/, '').toLowerCase()}</span></>,
  },
  { id: 'deposit', header: 'Deposit', align: 'right', defaultHidden: true, className: 'tabular-nums', cell: (a) => money(a.deposit) },
  {
    id: 'balance', header: 'Balance', align: 'right', className: 'tabular-nums',
    cell: (a) => <span className={cn(a.balance > 0 && 'font-semibold text-maintenance')}>{money(a.balance)}</span>,
  },
  { id: 'status', header: 'Status', cell: (a) => <StatePill value={a.status} /> },
]

export function AgreementsPage() {
  const { get, set, page } = useUrlParams()
  const expiring = get('expiring_within')
  const status = get('status', expiring ? '' : 'ACTIVE')
  const building = get('building')
  const search = get('search')
  const { data, error, isFetching } = useGet<Paginated<Agreement>>('/agreements/', {
    status, building, search, expiring_within: expiring, page, ordering: expiring ? 'end_date' : '-start_date',
  })

  return (
    <>
      <PageHeader title="Agreements" description="Rental agreements, their terms and current balance. Open one to renew or check out." />
      <FilterBar>
        <NativeSelect value={expiring} onChange={(e) => set({ expiring_within: e.target.value })} aria-label="Expiring" className="sm:w-52">
          <option value="">Any end date</option>
          <option value="30">Ending within 30 days</option>
          <option value="60">Ending within 60 days</option>
          <option value="90">Ending within 90 days</option>
        </NativeSelect>
        <NativeSelect value={status} onChange={(e) => set({ status: e.target.value })} aria-label="Status" className="sm:w-36" disabled={!!expiring}>
          <option value="">All statuses</option><option value="ACTIVE">Active</option><option value="ENDED">Ended</option>
        </NativeSelect>
        <BuildingSelect value={building} onChange={(v) => set({ building: v })} className="sm:w-64" />
      </FilterBar>
      <DataTable
        tableId="agreements" title={expiring ? `Agreements ending within ${expiring} days` : 'All agreements'} label="agreements"
        columns={COLUMNS} rowKey={(a) => a.id} data={data} error={error} isFetching={isFetching}
        onPage={(p) => set({ page: p }, false)}
        search={{ value: search, onChange: (v) => set({ search: v }), placeholder: 'Search by tenant or room' }}
        emptyTitle="No agreements match"
      />
    </>
  )
}
