import { Building2, History, MoreHorizontal, Pencil, Power, RotateCcw, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import {
  AddBuildingDialog, AddManagerDialog, type BuildingBasics, DeactivateBuildingDialog, DeactivateManagerDialog,
  EditBuildingDialog, EditManagerDialog, type ManagerRow,
} from '@/components/adminDialogs'
import { ManagerHistoryDialog } from '@/components/AssignmentHistory'
import { ErrorState, LoadingBlock, NativeSelect, PageHeader, Panel, Pill } from '@/components/common'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDateTime } from '@/lib/format'
import { useGet, useWrite } from '@/lib/queries'

interface Assignment { id: number; code: string; name: string; area: string; manager: number | null; manager_name: string | null }
interface InactiveBuilding { id: number; code: string; name: string; area: string; floors: number; total_rooms: number }

function RowMenu({ label, onEdit, onDeactivate, onHistory }: {
  label: string
  onEdit: () => void
  onDeactivate: () => void
  onHistory?: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${label}`} />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44 p-1">
        <DropdownMenuItem onClick={onEdit} className="py-1.5"><Pencil /> Edit</DropdownMenuItem>
        {onHistory && <DropdownMenuItem onClick={onHistory} className="py-1.5"><History /> View history</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onDeactivate} className="py-1.5"><Power /> Deactivate</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Owner only (the API returns 403 to managers). Moving a building changes who can see it immediately. */
export function AssignmentsPage() {
  const assignments = useGet<Assignment[]>('/assignments/')
  const managers = useGet<ManagerRow[]>('/managers/')
  const inactiveManagers = useGet<ManagerRow[]>('/managers/', { status: 'inactive' })
  const inactiveBuildings = useGet<InactiveBuilding[]>('/buildings/', { status: 'inactive' })
  const [draft, setDraft] = useState<Record<number, string>>({})
  const [adding, setAdding] = useState<'manager' | 'building' | null>(null)
  const [editBuilding, setEditBuilding] = useState<BuildingBasics | null>(null)
  const [offBuilding, setOffBuilding] = useState<BuildingBasics | null>(null)
  const [editManager, setEditManager] = useState<ManagerRow | null>(null)
  const [offManager, setOffManager] = useState<ManagerRow | null>(null)
  const [historyOf, setHistoryOf] = useState<{ id: number; name: string } | null>(null)

  const save = useWrite<{ id: number; manager: number }, Assignment>('patch', (b) => `/assignments/${b.id}/`, {
    success: (r) => `${r.code} is now managed by ${r.manager_name}`,
    onSuccess: (r) => setDraft((d) => { const n = { ...d }; delete n[r.id]; return n }),
  })
  const reactivateBuilding = useWrite<{ id: number }, { code: string }>('post', (b) => `/buildings/${b.id}/activate/`, {
    success: (b) => `${b.code} reactivated. Assign a manager to give them access.`,
  })
  const reactivateManager = useWrite<{ id: number }, { name: string }>('post', (m) => `/managers/${m.id}/activate/`, {
    success: (m) => `${m.name} can sign in again. Assign buildings to give them access.`,
  })

  if (assignments.error) return <ErrorState error={assignments.error} />
  const deactivatedCount = (inactiveBuildings.data?.length ?? 0) + (inactiveManagers.data?.length ?? 0)

  return (
    <>
      <PageHeader title="Managers & buildings" description="Add, edit and deactivate managers and buildings, and change who is responsible for each building. Access follows the assignment at once."
        actions={<>
          <Button variant="outline" onClick={() => setAdding('manager')}><UserPlus /> Add manager</Button>
          <Button onClick={() => setAdding('building')}><Building2 /> Add building</Button>
        </>} />
      <AddManagerDialog open={adding === 'manager'} onOpenChange={(o) => setAdding(o ? 'manager' : null)} />
      <AddBuildingDialog open={adding === 'building'} onOpenChange={(o) => setAdding(o ? 'building' : null)} />
      <EditBuildingDialog building={editBuilding} onClose={() => setEditBuilding(null)} />
      <DeactivateBuildingDialog building={offBuilding} onClose={() => setOffBuilding(null)} />
      <EditManagerDialog manager={editManager} onClose={() => setEditManager(null)} />
      <ManagerHistoryDialog manager={historyOf} onClose={() => setHistoryOf(null)} />
      <DeactivateManagerDialog manager={offManager} managers={managers.data ?? []} onClose={() => setOffManager(null)} />

      {!assignments.data || !managers.data ? <LoadingBlock /> : (
        <div className="grid gap-6">
          <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
            <Panel title="Building assignments" bodyClassName="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Building</TableHead>
                    <TableHead className="hidden md:table-cell">Area</TableHead>
                    <TableHead>Manager</TableHead>
                    <TableHead className="w-28 pr-4 text-right"><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {assignments.data.map((a) => {
                    const value = draft[a.id] ?? String(a.manager ?? '')
                    const changed = value !== String(a.manager ?? '')
                    return (
                      <TableRow key={a.id}>
                        <TableCell className="pl-4">
                          <Link to={`/buildings/${a.id}`} className="font-medium text-primary hover:underline">{a.code}</Link>
                          <span className="ml-2 text-muted-foreground">{a.name}</span>
                        </TableCell>
                        <TableCell className="hidden text-muted-foreground md:table-cell">{a.area}</TableCell>
                        <TableCell>
                          <NativeSelect value={value} onChange={(e) => setDraft((d) => ({ ...d, [a.id]: e.target.value }))} aria-label={`Manager for ${a.code}`}
                            placeholder="Unassigned (owner only)">
                            {managers.data.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          </NativeSelect>
                        </TableCell>
                        <TableCell className="pr-4">
                          <div className="flex items-center justify-end gap-1">
                            {changed && value && (
                              <Button size="sm" disabled={save.isPending} onClick={() => save.mutate({ id: a.id, manager: Number(value) })}>Save</Button>
                            )}
                            <RowMenu label={a.code} onEdit={() => setEditBuilding(a)} onDeactivate={() => setOffBuilding(a)} />
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </Panel>

            <Panel title="Managers" bodyClassName="p-0">
              {managers.data.length === 0 ? (
                <p className="px-5 py-6 text-sm text-muted-foreground">No active managers. Add one to delegate buildings.</p>
              ) : (
                <ul className="divide-y">
                  {managers.data.map((m) => (
                    <li key={m.id} className="flex items-start gap-3 px-5 py-4">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-foreground">{m.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{m.last_login ? `Last signed in ${formatDateTime(m.last_login)}` : 'Never signed in'}</p>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {m.buildings.length ? m.buildings.map((b) => <Pill key={b.id} className="bg-secondary">{b.code}</Pill>)
                            : <span className="text-xs text-muted-foreground">No buildings</span>}
                        </div>
                      </div>
                      <RowMenu label={m.name} onEdit={() => setEditManager(m)} onDeactivate={() => setOffManager(m)} onHistory={() => setHistoryOf(m)} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {deactivatedCount > 0 && (
            <Panel title={`Deactivated (${deactivatedCount})`} bodyClassName="p-0">
              <ul className="divide-y">
                {inactiveBuildings.data?.map((b) => (
                  <li key={`b${b.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                    <Building2 className="size-4 text-muted-foreground" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <span className="font-medium text-foreground">{b.code}</span> <span className="text-muted-foreground">{b.name}</span>
                      <p className="text-xs text-muted-foreground">Building · {b.area} · {b.floors} floors · {b.total_rooms} rooms</p>
                    </div>
                    <Pill className="bg-muted text-muted-foreground">Deactivated</Pill>
                    <Button size="sm" variant="outline" disabled={reactivateBuilding.isPending} onClick={() => reactivateBuilding.mutate({ id: b.id })}>
                      <RotateCcw /> Reactivate
                    </Button>
                  </li>
                ))}
                {inactiveManagers.data?.map((m) => (
                  <li key={`m${m.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                    <UserPlus className="size-4 text-muted-foreground" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <span className="font-medium text-foreground">{m.name}</span>
                      <p className="text-xs text-muted-foreground">Manager · {m.email}</p>
                    </div>
                    <Pill className="bg-muted text-muted-foreground">Deactivated</Pill>
                    <Button size="sm" variant="ghost" onClick={() => setHistoryOf(m)}><History /> History</Button>
                    <Button size="sm" variant="outline" disabled={reactivateManager.isPending} onClick={() => reactivateManager.mutate({ id: m.id })}>
                      <RotateCcw /> Reactivate
                    </Button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}
    </>
  )
}
