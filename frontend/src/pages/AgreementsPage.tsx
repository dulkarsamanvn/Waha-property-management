import { Link } from 'react-router-dom'

import { EmptyState, ErrorState, LoadingBlock, NativeSelect, PageHeader, Pager, Panel, StatePill } from '@/components/common'
import { BuildingSelect, FilterBar, SearchInput } from '@/components/filters'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, money, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { Agreement, Paginated } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'
import { cn } from '@/lib/utils'

export function AgreementsPage() {
  const { get, set, page } = useUrlParams()
  const expiring = get('expiring_within')
  const status = get('status', expiring ? '' : 'ACTIVE')
  const building = get('building')
  const search = get('search')
  const { data, error, isFetching } = useGet<Paginated<Agreement>>('/agreements/', {
    status, building, search, expiring_within: expiring, page, ordering: expiring ? 'end_date' : '-start_date',
  })
  const today = new Date()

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
        <SearchInput value={search} onChange={(v) => set({ search: v })} placeholder="Tenant or room" className="sm:w-60" />
      </FilterBar>

      <Panel bodyClassName="p-0">
        {error ? <div className="p-4"><ErrorState error={error} /></div> : !data ? <div className="p-4"><LoadingBlock /></div>
          : data.results.length === 0 ? <EmptyState title="No agreements match" /> : (
            <div className={cn('overflow-x-auto', isFetching && 'opacity-70')}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Tenant</TableHead>
                    <TableHead>Room</TableHead>
                    <TableHead>Term</TableHead>
                    <TableHead className="text-right">Rent</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                    <TableHead className="pr-4">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.results.map((a) => {
                    const daysLeft = Math.ceil((new Date(a.end_date).getTime() - today.getTime()) / 86_400_000)
                    return (
                      <TableRow key={a.id}>
                        <TableCell className="pl-4"><Link to={`/agreements/${a.id}`} className="font-medium text-primary hover:underline">{a.tenant_name}</Link></TableCell>
                        <TableCell>{a.building_code} · {a.room_number}</TableCell>
                        <TableCell>
                          {formatDate(a.start_date)} – {formatDate(a.end_date)}
                          {a.status === 'ACTIVE' && daysLeft <= 90 && daysLeft >= 0 && (
                            <span className={cn('ml-2 text-xs font-medium', daysLeft <= 30 ? 'text-maintenance' : 'text-reserved')}>{daysLeft} days left</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(a.rent_amount)} <span className="text-xs text-muted-foreground">/{titleCase(a.frequency).slice(0, -2) || 'period'}</span></TableCell>
                        <TableCell className={cn('text-right tabular-nums', a.balance > 0 && 'font-semibold text-maintenance')}>{money(a.balance)}</TableCell>
                        <TableCell className="pr-4"><StatePill value={a.status} /></TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        {data && <div className="px-4 pb-3"><Pager page={data.page} totalPages={data.total_pages} count={data.count} label="agreements"
          onPage={(p) => set({ page: p }, false)} /></div>}
      </Panel>
    </>
  )
}
