import { EmptyState, ErrorState, LoadingBlock, NativeSelect, PageHeader, Pager, Panel, Pill } from '@/components/common'
import { BuildingSelect, FilterBar } from '@/components/filters'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDateTime, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { AuditLogItem, Paginated } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'
import { describe } from '@/pages/DashboardPage'

const ACTIONS = ['TENANT_ONBOARDED', 'PAYMENT_RECORDED', 'AGREEMENT_RENEWED', 'TENANT_CHECKED_OUT', 'MAINTENANCE_CREATED', 'MAINTENANCE_STARTED',
  'MAINTENANCE_COMPLETED', 'EXPENSE_RECORDED', 'REMINDER_SENT', 'REVIEW_SUBMITTED', 'REVIEW_RESPONDED', 'BUILDING_REASSIGNED', 'LOGIN']

export function ActivityPage() {
  const { get, set, page } = useUrlParams()
  const action = get('action')
  const building = get('building')
  const { data, error } = useGet<Paginated<AuditLogItem>>('/activity/', { action, building, page })
  return (
    <>
      <PageHeader title="Activity log" description="Every change is recorded in the same database transaction as the change itself." />
      <FilterBar>
        <NativeSelect value={action} onChange={(e) => set({ action: e.target.value })} className="sm:w-60" aria-label="Action">
          <option value="">All actions</option>
          {ACTIONS.map((a) => <option key={a} value={a}>{titleCase(a)}</option>)}
        </NativeSelect>
        <BuildingSelect value={building} onChange={(v) => set({ building: v })} className="sm:w-60" />
      </FilterBar>
      <Panel bodyClassName="p-0">
        {error ? <div className="p-4"><ErrorState error={error} /></div> : !data ? <div className="p-4"><LoadingBlock /></div>
          : data.results.length === 0 ? <EmptyState title="No activity yet" /> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">When</TableHead>
                  <TableHead>Who</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Building</TableHead>
                  <TableHead className="pr-4">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.results.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="pl-4 whitespace-nowrap text-muted-foreground">{formatDateTime(a.created_at)}</TableCell>
                    <TableCell>{a.user_name ?? '—'}</TableCell>
                    <TableCell className="font-medium text-foreground">{titleCase(a.action)}</TableCell>
                    <TableCell>{a.building_code ? <Pill className="bg-secondary">{a.building_code}</Pill> : '—'}</TableCell>
                    <TableCell className="pr-4 text-muted-foreground">{describe(a.details) || `${a.entity} #${a.entity_id}`}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        {data && <div className="px-4 pb-3"><Pager page={data.page} totalPages={data.total_pages} count={data.count} label="entries"
          onPage={(p) => set({ page: p }, false)} /></div>}
      </Panel>
    </>
  )
}
