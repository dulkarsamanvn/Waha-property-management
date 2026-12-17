import { Building2, ChevronRight, Plus, User } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { AddBuildingDialog } from '@/components/adminDialogs'

import { ErrorState, HealthBadge, LoadingBlock, PageHeader } from '@/components/common'
import { Button } from '@/components/ui/button'
import { money, number, pct } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { BuildingStats } from '@/lib/types'
import { cn } from '@/lib/utils'

function OccupancyBar({ b }: { b: BuildingStats }) {
  // stacked share of rooms by status, same colours as the room grid
  const parts = [
    { key: 'Occupied', value: b.occupied_rooms, className: 'bg-occupied' },
    { key: 'Reserved', value: b.reserved_rooms, className: 'bg-reserved' },
    { key: 'Maintenance', value: b.maintenance_rooms, className: 'bg-maintenance' },
    { key: 'Available', value: b.vacant_rooms, className: 'bg-available' },
  ]
  return (
    <div className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full" role="img"
      aria-label={parts.map((p) => `${p.key} ${p.value}`).join(', ')}>
      {parts.map((p) => p.value > 0 && (
        <div key={p.key} className={p.className} style={{ width: `${(p.value / b.total_rooms) * 100}%` }} title={`${p.key}: ${p.value}`} />
      ))}
    </div>
  )
}

export function BuildingsPage() {
  const { isOwner } = useAuth()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const { data, isLoading, error, refetch } = useGet<BuildingStats[]>('/buildings/')
  if (error) return <ErrorState error={error} onRetry={refetch} />
  return (
    <>
      <PageHeader title="Buildings" description="Live figures for each building you manage. Open one to see its rooms."
        actions={isOwner && <Button onClick={() => setAdding(true)}><Plus /> Add building</Button>} />
      {isOwner && <AddBuildingDialog open={adding} onOpenChange={setAdding} onCreated={(id) => navigate(`/buildings/${id}`)} />}
      {isLoading || !data ? <LoadingBlock rows={8} /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((b) => (
            <Link key={b.id} to={`/buildings/${b.id}`}
              className="group rounded-xl border bg-card p-5 shadow-xs transition hover:border-primary/50 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 place-items-center rounded-lg bg-secondary text-primary"><Building2 className="size-5" /></div>
                  <div>
                    <p className="text-xs font-semibold text-copper">{b.code}</p>
                    <p className="font-semibold text-foreground">{b.name}</p>
                    <p className="text-xs text-muted-foreground">{b.area}</p>
                  </div>
                </div>
                <HealthBadge score={b.health_score} />
              </div>

              <div className="mt-4 flex items-baseline justify-between">
                <span className={cn('text-2xl font-semibold tabular-nums', b.occupancy_rate < 75 ? 'text-maintenance' : 'text-foreground')}>
                  {pct(b.occupancy_rate)}
                </span>
                <span className="text-xs text-muted-foreground">{number(b.occupied_rooms)} / {number(b.total_rooms)} rooms occupied</span>
              </div>
              <div className="mt-2"><OccupancyBar b={b} /></div>
              <div className="mt-1.5 flex gap-3 text-xs text-muted-foreground">
                <span>{b.vacant_rooms} vacant</span><span>{b.reserved_rooms} reserved</span><span>{b.maintenance_rooms} maintenance</span>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-4 text-sm">
                <div><dt className="text-xs text-muted-foreground">Expected income / month</dt><dd className="font-medium tabular-nums">{money(b.expected_monthly_income)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Collected this month</dt><dd className="font-medium tabular-nums">{money(b.collected_this_month)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Outstanding</dt>
                  <dd className={cn('font-medium tabular-nums', b.collection_rate < 85 && 'text-maintenance')}>{money(b.outstanding)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Expenses this month</dt><dd className="font-medium tabular-nums">{money(b.expenses_this_month)}</dd></div>
              </dl>

              <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5"><User className="size-3.5" /> {b.manager_name ?? 'Unassigned'}</span>
                <span className="flex items-center gap-0.5 font-medium text-primary">Rooms <ChevronRight className="size-3.5 transition group-hover:translate-x-0.5" /></span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  )
}
