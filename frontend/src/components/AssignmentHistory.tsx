import { History } from 'lucide-react'
import { Link } from 'react-router-dom'

import { LoadingBlock, Panel, Pill } from '@/components/common'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, money, number } from '@/lib/format'
import { useGet } from '@/lib/queries'

export interface AssignmentPeriod {
  id: number
  building: number
  building_code: string
  building_name: string
  manager: number | null
  manager_name: string | null
  started_at: string
  ended_at: string | null
  current: boolean
  days: number
  assigned_by: string | null
  collected: number
  payments: number
}

interface ManagerHistory {
  manager: number
  manager_name: string
  total_collected: number
  total_payments: number
  credited_this_month: number
  periods: AssignmentPeriod[]
}

const CREDIT_NOTE = 'Each payment is credited to whoever managed the building on the payment date.'

function PeriodsTable({ periods, subject }: { periods: AssignmentPeriod[]; subject: 'manager' | 'building' }) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">{subject === 'manager' ? 'Manager' : 'Building'}</TableHead>
            <TableHead>Period</TableHead>
            <TableHead className="text-right">Days</TableHead>
            <TableHead className="text-right">Payments</TableHead>
            <TableHead className="pr-4 text-right">Collected</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {periods.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="pl-4">
                {subject === 'manager' ? (
                  <span className={p.manager_name ? 'font-medium text-foreground' : 'text-muted-foreground'}>
                    {p.manager_name ?? 'Unassigned (owner)'}
                  </span>
                ) : (
                  <Link to={`/buildings/${p.building}`} className="font-medium text-primary hover:underline">
                    {p.building_code} <span className="font-normal text-muted-foreground">{p.building_name}</span>
                  </Link>
                )}
                {p.current && <Pill className="ml-2 bg-occupied-bg text-primary">Current</Pill>}
              </TableCell>
              <TableCell className="whitespace-nowrap text-muted-foreground">
                {formatDate(p.started_at)} – {p.ended_at ? formatDate(p.ended_at) : 'now'}
                {p.assigned_by && <span className="block text-xs">Assigned by {p.assigned_by}</span>}
              </TableCell>
              <TableCell className="text-right tabular-nums">{number(p.days)}</TableCell>
              <TableCell className="text-right tabular-nums">{number(p.payments)}</TableCell>
              <TableCell className="pr-4 text-right font-medium tabular-nums">{money(p.collected)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/** Owner only: every manager the building has had, with the payments made while each was in charge. */
export function BuildingHistoryPanel({ buildingId }: { buildingId: number }) {
  const periods = useGet<AssignmentPeriod[]>(`/buildings/${buildingId}/assignments/`)
  return (
    <Panel title="Manager history" className="mt-6" bodyClassName="p-0"
      action={<span className="hidden text-xs text-muted-foreground sm:inline">{CREDIT_NOTE}</span>}>
      {!periods.data ? <div className="p-4"><LoadingBlock rows={2} /></div> : <PeriodsTable periods={periods.data} subject="manager" />}
    </Panel>
  )
}

/** Owner only: the buildings a manager has run over time, and what was collected under them. */
export function ManagerHistoryDialog({ manager, onClose }: { manager: { id: number; name: string } | null; onClose: () => void }) {
  const history = useGet<ManagerHistory>(manager ? `/managers/${manager.id}/history/` : null)
  const h = history.data?.manager === manager?.id ? history.data : undefined
  return (
    <Dialog open={!!manager} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-foreground"><History className="size-5 text-primary" /> {manager?.name}: assignment history</DialogTitle>
          <DialogDescription>{CREDIT_NOTE} Moving a building later does not change what was credited before.</DialogDescription>
        </DialogHeader>
        {!h ? <LoadingBlock rows={3} /> : (
          <>
            <div className="grid grid-cols-3 gap-3">
              {[
                ['Collected (all periods)', money(h.total_collected)],
                ['Payments', number(h.total_payments)],
                ['Credited this month', money(h.credited_this_month)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border bg-muted/40 px-4 py-3">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="text-lg font-semibold text-foreground tabular-nums">{value}</p>
                </div>
              ))}
            </div>
            {h.periods.length === 0
              ? <p className="text-sm text-muted-foreground">No buildings assigned yet.</p>
              : <div className="max-h-[50vh] overflow-y-auto rounded-lg border"><PeriodsTable periods={h.periods} subject="building" /></div>}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
