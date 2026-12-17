import { useState } from 'react'
import { Link } from 'react-router-dom'

import { ErrorState, LoadingBlock, NativeSelect, PageHeader, Panel, Pill } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useGet, useWrite } from '@/lib/queries'
import type { BuildingRef } from '@/lib/types'

interface Assignment { id: number; code: string; name: string; area: string; manager: number | null; manager_name: string | null }
interface Manager { id: number; email: string; name: string; buildings: BuildingRef[] }

/** Owner only (the API returns 403 to managers). Moving a building changes who can see it immediately. */
export function AssignmentsPage() {
  const assignments = useGet<Assignment[]>('/assignments/')
  const managers = useGet<Manager[]>('/managers/')
  const [draft, setDraft] = useState<Record<number, string>>({})
  const save = useWrite<{ id: number; manager: number }, Assignment>('patch', (b) => `/assignments/${b.id}/`, {
    success: (r) => `${r.code} is now managed by ${r.manager_name}`,
    onSuccess: (r) => setDraft((d) => { const n = { ...d }; delete n[r.id]; return n }),
  })

  if (assignments.error) return <ErrorState error={assignments.error} />
  return (
    <>
      <PageHeader title="Managers & buildings" description="Change which manager is responsible for each building. Access follows the assignment at once." />
      {!assignments.data || !managers.data ? <LoadingBlock /> : (
        <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
          <Panel title="Building assignments" bodyClassName="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Building</TableHead>
                  <TableHead>Manager</TableHead>
                  <TableHead className="pr-4 text-right" />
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
                      <TableCell>
                        <NativeSelect value={value} onChange={(e) => setDraft((d) => ({ ...d, [a.id]: e.target.value }))} aria-label={`Manager for ${a.code}`}>
                          {managers.data.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </NativeSelect>
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        {changed && (
                          <Button size="sm" disabled={save.isPending} onClick={() => save.mutate({ id: a.id, manager: Number(value) })}>Save</Button>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </Panel>
          <Panel title="Managers">
            <ul className="space-y-4">
              {managers.data.map((m) => (
                <li key={m.id}>
                  <p className="font-medium text-foreground">{m.name}</p>
                  <p className="text-xs text-muted-foreground">{m.email}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {m.buildings.length ? m.buildings.map((b) => <Pill key={b.id} className="bg-secondary">{b.code}</Pill>)
                      : <span className="text-xs text-muted-foreground">No buildings</span>}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </>
  )
}
