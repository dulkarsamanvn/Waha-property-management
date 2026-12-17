import { Play, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { EmptyState, ErrorState, LoadingBlock, NativeSelect, PageHeader, Pager, Panel, StatePill, StatusBadge } from '@/components/common'
import { CompleteMaintenanceDialog, NewMaintenanceDialog } from '@/components/dialogs'
import { BuildingSelect, FilterBar, SearchInput, Tabs } from '@/components/filters'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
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
        <SearchInput value={search} onChange={(v) => set({ search: v })} placeholder="Description, assignee, room" className="sm:w-64" />
      </FilterBar>

      <Panel bodyClassName="p-0">
        {error ? <div className="p-4"><ErrorState error={error} /></div> : !data ? <div className="p-4"><LoadingBlock /></div>
          : data.results.length === 0 ? <EmptyState title="No maintenance requests" description="Nothing matches these filters." /> : (
            <div className={isFetching ? 'overflow-x-auto opacity-70' : 'overflow-x-auto'}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Request</TableHead>
                    <TableHead>Room</TableHead>
                    <TableHead>Priority</TableHead>
                    <TableHead>Assigned to</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Cost</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead className="pr-4 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.results.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="max-w-64 pl-4">
                        <p className="truncate font-medium text-foreground" title={m.description}>{m.description}</p>
                        {m.blocks_room && <p className="text-xs text-maintenance">Room unavailable during work</p>}
                      </TableCell>
                      <TableCell>
                        <Link to={`/buildings/${m.building}?room=${m.room}`} className="text-primary hover:underline">{m.building_code} · {m.room_number}</Link>
                        <div className="mt-0.5"><StatusBadge status={m.room_status} /></div>
                      </TableCell>
                      <TableCell><StatePill value={m.priority} /></TableCell>
                      <TableCell>{m.assignee || <span className="text-muted-foreground">Unassigned</span>}</TableCell>
                      <TableCell><StatePill value={m.status} /></TableCell>
                      <TableCell className="text-right tabular-nums">
                        {m.actual_cost != null ? money(m.actual_cost) : m.estimated_cost != null ? <span className="text-muted-foreground">est. {money(m.estimated_cost)}</span> : '—'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        Created {formatDate(m.created_at)}{m.completed_at && <><br />Done {formatDate(m.completed_at)}</>}
                      </TableCell>
                      <TableCell className="pr-4">
                        <div className="flex justify-end gap-1.5">
                          {m.status === 'OPEN' && (
                            <Button size="sm" variant="outline" disabled={start.isPending} onClick={() => start.mutate({ id: m.id })}><Play /> Start</Button>
                          )}
                          {m.status !== 'DONE' && <Button size="sm" onClick={() => setCompleting(m)}>Complete</Button>}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        {data && <div className="px-4 pb-3"><Pager page={data.page} totalPages={data.total_pages} count={data.count} label="requests"
          onPage={(p) => set({ page: p }, false)} /></div>}
      </Panel>

      <NewMaintenanceDialog open={creating} onOpenChange={setCreating} buildings={user?.buildings ?? []} />
      {completing && (
        <CompleteMaintenanceDialog open={!!completing} onOpenChange={(o) => !o && setCompleting(null)} request={completing} />
      )}
    </>
  )
}
