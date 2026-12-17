import { CalendarDays, DoorOpen, HardHat, Play, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { NativeSelect, PageHeader, StatePill, StatusBadge } from '@/components/common'
import { DataTable, IconText, type Column } from '@/components/DataTable'
import { CompleteMaintenanceDialog, NewMaintenanceDialog } from '@/components/dialogs'
import { BuildingSelect, FilterBar, Tabs } from '@/components/filters'
import { Button } from '@/components/ui/button'
import { formatDate, money } from '@/lib/format'
import { useGet, useWrite } from '@/lib/queries'
import type { MaintenanceItem, Paginated } from '@/lib/types'
import { useUrlParams } from '@/lib/useUrlParams'

export function MaintenancePage() {
  const { user } = useAuth()
  const { get, set, page } = useUrlParams()
  const view = get('open') === 'true' ? 'open' : get('status') === 'DONE' ? 'done' : get('open') === 'false' ? 'all' : 'open'
  const building = get('building')
  const priority = get('priority')
  const search = get('search')
  // ?new=1 opens the form (used by the dashboard's quick actions)
  const creating = get('new') === '1'
  const setCreating = (open: boolean) => set({ new: open ? '1' : null }, false)
  const [completing, setCompleting] = useState<MaintenanceItem | null>(null)

  const { data, error, isFetching } = useGet<Paginated<MaintenanceItem>>('/maintenance/', {
    open: view === 'open' ? 'true' : undefined, status: view === 'done' ? 'DONE' : undefined,
    building, priority, search, page,
  })
  const start = useWrite<{ id: number }>('post', (b) => `/maintenance/${b.id}/start/`, { success: 'Work started' })

  const columns: Column<MaintenanceItem>[] = [
    {
      id: 'description', header: 'Request', hideable: false,
      cell: (m) => (
        <div className="max-w-72">
          <p className="truncate font-medium text-foreground" title={m.description}>{m.description}</p>
          {m.blocks_room && <p className="text-xs text-maintenance">Room unavailable during work</p>}
        </div>
      ),
    },
    {
      id: 'room', header: 'Room',
      cell: (m) => <IconText icon={<DoorOpen />}><Link to={`/buildings/${m.building}?room=${m.room}`} className="text-primary hover:underline">{m.building_code} · {m.room_number}</Link></IconText>,
    },
    { id: 'room_status', header: 'Room status', cell: (m) => <StatusBadge status={m.room_status} /> },
    { id: 'priority', header: 'Priority', cell: (m) => <StatePill value={m.priority} /> },
    {
      id: 'assignee', header: 'Assigned to',
      cell: (m) => <IconText icon={<HardHat />}>{m.assignee || <span className="text-muted-foreground">Unassigned</span>}</IconText>,
    },
    { id: 'status', header: 'Status', cell: (m) => <StatePill value={m.status} /> },
    {
      id: 'cost', header: 'Cost', align: 'right', className: 'tabular-nums',
      cell: (m) => m.actual_cost != null ? money(m.actual_cost)
        : m.estimated_cost != null ? <span className="text-muted-foreground">est. {money(m.estimated_cost)}</span> : '—',
    },
    { id: 'created', header: 'Created', cell: (m) => <IconText icon={<CalendarDays />}>{formatDate(m.created_at)}</IconText> },
    {
      id: 'completed', header: 'Completed', defaultHidden: true,
      cell: (m) => <IconText icon={<CalendarDays />} className="text-muted-foreground">{m.completed_at ? formatDate(m.completed_at) : '—'}</IconText>,
    },
    { id: 'created_by', header: 'Logged by', defaultHidden: true, cell: (m) => m.created_by_name },
    {
      id: 'actions', header: 'Actions', align: 'right', hideable: false,
      cell: (m) => (
        <div className="flex justify-end gap-1.5">
          {m.status === 'OPEN' && (
            <Button size="sm" variant="outline" disabled={start.isPending} onClick={() => start.mutate({ id: m.id })}><Play /> Start</Button>
          )}
          {m.status !== 'DONE' ? <Button size="sm" onClick={() => setCompleting(m)}>Complete</Button>
            : <span className="text-xs text-muted-foreground">Done</span>}
        </div>
      ),
    },
  ]

  return (
    <>
      <PageHeader title="Maintenance" description="Register, assign and track maintenance. Blocking requests take the room out of service until done."
        actions={<Button onClick={() => setCreating(true)}><Plus /> New request</Button>} />
      <FilterBar>
        <Tabs value={view} onChange={(v) => set({ open: v === 'open' ? 'true' : v === 'all' ? 'false' : null, status: v === 'done' ? 'DONE' : null })}
          tabs={[{ value: 'open', label: 'Open' }, { value: 'done', label: 'Completed' }, { value: 'all', label: 'All' }]} />
        <BuildingSelect value={building} onChange={(v) => set({ building: v })} className="sm:w-60" />
        <NativeSelect value={priority} onChange={(e) => set({ priority: e.target.value })} aria-label="Priority" className="sm:w-36">
          <option value="">Any priority</option><option value="URGENT">Urgent</option><option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option><option value="LOW">Low</option>
        </NativeSelect>
      </FilterBar>

      <DataTable
        tableId="maintenance" label="requests" columns={columns} rowKey={(m) => m.id}
        title={view === 'open' ? 'Open requests' : view === 'done' ? 'Completed requests' : 'All requests'}
        data={data} error={error} isFetching={isFetching} onPage={(p) => set({ page: p }, false)}
        search={{ value: search, onChange: (v) => set({ search: v }), placeholder: 'Search description, assignee or room' }}
        emptyTitle="No maintenance requests" emptyDescription="Nothing matches these filters."
      />

      <NewMaintenanceDialog open={creating} onOpenChange={setCreating} buildings={user?.buildings ?? []} />
      {completing && (
        <CompleteMaintenanceDialog open={!!completing} onOpenChange={(o) => !o && setCompleting(null)} request={completing} />
      )}
    </>
  )
}
