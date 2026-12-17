import { CalendarDays, UserRound } from 'lucide-react'

import { NativeSelect, PageHeader, Pill } from '@/components/common'
import { DataTable, IconText, type Column } from '@/components/DataTable'
import { BuildingSelect, FilterBar } from '@/components/filters'
import { formatDateTime, titleCase } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { AuditLogItem, Paginated } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'
import { describe } from '@/pages/DashboardPage'

const ACTIONS = ['TENANT_ONBOARDED', 'PAYMENT_RECORDED', 'AGREEMENT_RENEWED', 'TENANT_CHECKED_OUT', 'MAINTENANCE_CREATED', 'MAINTENANCE_STARTED',
  'MAINTENANCE_COMPLETED', 'EXPENSE_RECORDED', 'REMINDER_SENT', 'REVIEW_SUBMITTED', 'REVIEW_RESPONDED', 'BUILDING_CREATED', 'BUILDING_UPDATED',
  'BUILDING_REASSIGNED', 'BUILDING_DEACTIVATED', 'BUILDING_ACTIVATED', 'MANAGER_CREATED', 'MANAGER_UPDATED', 'MANAGER_DEACTIVATED', 'MANAGER_ACTIVATED', 'PASSWORD_CHANGED', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET', 'ASSISTANT_QUESTION', 'LOGIN']

const COLUMNS: Column<AuditLogItem>[] = [
  { id: 'when', header: 'When', cell: (a) => <IconText icon={<CalendarDays />} className="text-muted-foreground">{formatDateTime(a.created_at)}</IconText> },
  { id: 'who', header: 'User', cell: (a) => <IconText icon={<UserRound />}>{a.user_name ?? '—'}</IconText> },
  { id: 'action', header: 'Action', hideable: false, className: 'font-medium text-foreground', cell: (a) => titleCase(a.action) },
  { id: 'building', header: 'Building', cell: (a) => a.building_code ? <Pill className="bg-secondary">{a.building_code}</Pill> : '—' },
  { id: 'details', header: 'Details', className: 'text-muted-foreground', cell: (a) => describe(a.details) || `${a.entity} #${a.entity_id}` },
  { id: 'entity', header: 'Record', defaultHidden: true, className: 'text-muted-foreground', cell: (a) => `${a.entity} #${a.entity_id}` },
]

export function ActivityPage() {
  const { get, set, page } = useUrlParams()
  const action = get('action')
  const building = get('building')
  const { data, error, isFetching } = useGet<Paginated<AuditLogItem>>('/activity/', { action, building, page })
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
      <DataTable
        tableId="activity" title="All activity" label="entries" columns={COLUMNS} rowKey={(a) => a.id}
        data={data} error={error} isFetching={isFetching} onPage={(p) => set({ page: p }, false)}
        emptyTitle="No activity yet"
      />
    </>
  )
}
