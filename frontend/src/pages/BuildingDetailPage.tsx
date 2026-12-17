import { ArrowLeft, MoreHorizontal, Pencil, Power, Search, UserCog, Wrench } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { useAuth } from '@/auth/AuthProvider'
import { RefreshButton,
  ErrorState, HealthBadge, LinkButton, LoadingBlock, Pager, Panel, ROOM_STATUS_ORDER, Stat, roomStatusClass,
} from '@/components/common'
import { BuildingHistoryPanel } from '@/components/AssignmentHistory'
import { type BuildingBasics, DeactivateBuildingDialog, EditBuildingDialog } from '@/components/adminDialogs'
import { NewMaintenanceDialog } from '@/components/dialogs'
import { RoomPanel } from '@/components/RoomPanel'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { money, pct } from '@/lib/format'
import { useGet } from '@/lib/queries'
import type { BuildingDetail, Paginated, Room } from '@/lib/types'
import { cn } from '@/lib/utils'

const STATUS_LABEL: Record<string, string> = {
  AVAILABLE: 'Available', OCCUPIED: 'Occupied', RESERVED: 'Reserved', MAINTENANCE: 'Maintenance',
}

export function BuildingDetailPage() {
  const { id } = useParams()
  const { user, isOwner } = useAuth()
  const navigate = useNavigate()
  const [editing, setEditing] = useState<BuildingBasics | null>(null)
  const [deactivating, setDeactivating] = useState<BuildingBasics | null>(null)
  const [params, setParams] = useSearchParams()
  const floor = params.get('floor') ?? ''
  const status = params.get('status') ?? ''
  const page = Number(params.get('page') ?? 1)
  const roomId = params.get('room')
  const [search, setSearch] = useState(params.get('search') ?? '')
  const [maintOpen, setMaintOpen] = useState(false)

  // all filters live in the URL, so a drill-down link or a refresh keeps the view
  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    if (!('page' in patch)) next.delete('page')
    setParams(next, { replace: true })
  }

  // debounce the search box
  useEffect(() => {
    const t = setTimeout(() => { if ((params.get('search') ?? '') !== search) update({ search: search || null }) }, 300)
    return () => clearTimeout(t)
  }, [search]) // eslint-disable-line react-hooks/exhaustive-deps

  const building = useGet<BuildingDetail>(`/buildings/${id}/`)
  const rooms = useGet<Paginated<Room>>(building.data ? '/rooms/' : null, {
    building: id, floor, status, search: params.get('search') ?? '', page,
    page_size: 100, // room tiles: a whole floor (~35 rooms) fits on one page
  })

  if (building.error) return <ErrorState error={building.error} onRetry={building.refetch} />
  if (building.isLoading || !building.data) return <LoadingBlock rows={10} />
  const b = building.data
  const floorRow = b.floor_summary.find((f) => String(f.floor) === floor)
  const counts = floorRow ?? {
    available: b.vacant_rooms, occupied: b.occupied_rooms, reserved: b.reserved_rooms, maintenance: b.maintenance_rooms,
    total: b.total_rooms,
  }

  return (
    <>
      <div className="mb-4">
        <Link to="/buildings" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> All buildings
        </Link>
      </div>

      {isOwner && <>
        <EditBuildingDialog building={editing} onClose={() => setEditing(null)} />
        <DeactivateBuildingDialog building={deactivating} onClose={() => setDeactivating(null)}
          onDeactivated={() => navigate('/buildings', { replace: true })} />
      </>}

      {/* header + stats strip */}
      <div className="mb-6 rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-copper">{b.code}</span>
              <HealthBadge score={b.health_score} />
            </div>
            <h1 className="text-2xl font-semibold text-foreground">{b.name}</h1>
            <p className="text-sm text-muted-foreground">{b.area} · {b.floors} floors · Manager: {b.manager_name ?? 'Unassigned'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <RefreshButton />
            <Button variant="outline" onClick={() => setMaintOpen(true)}><Wrench /> Maintenance request</Button>
            <LinkButton to={`/payments?tab=overdue&building=${b.id}`} variant="outline">Overdue tenants</LinkButton>
            <LinkButton to={`/onboarding?building=${b.id}`}>New tenant</LinkButton>
            {isOwner && (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label={`More actions for ${b.code}`} />}>
                  <MoreHorizontal />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52 p-1">
                  <DropdownMenuItem className="py-1.5" onClick={() => setEditing(b)}><Pencil /> Edit building</DropdownMenuItem>
                  <DropdownMenuItem className="py-1.5" onClick={() => navigate('/assignments')}><UserCog /> Change manager</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" className="py-1.5" onClick={() => setDeactivating(b)}><Power /> Deactivate building</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Occupancy" value={<span className={b.occupancy_rate < 75 ? 'text-maintenance' : ''}>{pct(b.occupancy_rate)}</span>} />
          <Stat label="Rooms" value={`${b.occupied_rooms} / ${b.total_rooms}`} />
          <Stat label="Expected income / month" value={money(b.expected_monthly_income)} />
          <Stat label="Collected this month" value={money(b.collected_this_month)} />
          <Stat label="Outstanding" value={<Link to={`/payments?tab=overdue&building=${b.id}`}
            className={cn('hover:underline', b.collection_rate < 85 && 'text-maintenance')}>{money(b.outstanding)}</Link>} />
          <Stat label="Expenses this month" value={<Link to={`/expenses?building=${b.id}`} className="hover:underline">{money(b.expenses_this_month)}</Link>} />
        </div>
      </div>

      <Panel bodyClassName="p-4">
        {/* floor tabs: navigate hundreds of rooms without scrolling */}
        <div className="-mx-1 flex gap-1 overflow-x-auto pb-3" role="tablist" aria-label="Floors">
          <FloorTab active={!floor} onClick={() => update({ floor: null })} label="All floors" sub={`${b.total_rooms}`} />
          {b.floor_summary.map((f) => (
            <FloorTab key={f.floor} active={floor === String(f.floor)} onClick={() => update({ floor: String(f.floor) })}
              label={`F${f.floor}`} sub={`${f.available} free`} />
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t pt-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
            <StatusChip active={!status} onClick={() => update({ status: null })} label="All" count={counts.total} />
            {ROOM_STATUS_ORDER.map((s) => (
              <StatusChip key={s} status={s} active={status === s} onClick={() => update({ status: status === s ? null : s })}
                label={STATUS_LABEL[s]} count={counts[s.toLowerCase() as 'available']} />
            ))}
          </div>
          <div className="relative md:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Room number or tenant name"
              className="bg-card pl-8" aria-label="Search rooms" />
          </div>
        </div>

        <div className="mt-4">
          {rooms.error ? <ErrorState error={rooms.error} /> : !rooms.data ? <LoadingBlock rows={4} /> : rooms.data.results.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No rooms match these filters.</p>
          ) : (
            <div className={cn('grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2 transition-opacity', rooms.isFetching && 'opacity-60')}>
              {rooms.data.results.map((r) => (
                <button
                  key={r.id}
                  onClick={() => update({ room: String(r.id), page: String(page) })}
                  className={cn('rounded-lg border px-2 py-2 text-left transition hover:-translate-y-px hover:shadow-sm focus-visible:outline-2 focus-visible:outline-ring',
                    roomStatusClass(r.status), roomId === String(r.id) && 'ring-2 ring-foreground')}
                  title={`${r.number} · ${STATUS_LABEL[r.status]}${r.tenant_name ? ` · ${r.tenant_name}` : ''}`}
                >
                  <div className="text-sm font-semibold tabular-nums">{r.number}</div>
                  <div className="truncate text-[11px] opacity-80">{r.tenant_name ?? `${r.room_type} · ${STATUS_LABEL[r.status]}`}</div>
                </button>
              ))}
            </div>
          )}
          {rooms.data && (
            <Pager page={rooms.data.page} totalPages={rooms.data.total_pages} count={rooms.data.count} label="rooms"
              onPage={(p) => update({ page: String(p) })} />
          )}
        </div>
      </Panel>

      {isOwner && <BuildingHistoryPanel buildingId={b.id} />}

      <RoomPanel roomId={roomId} onClose={() => update({ room: null, page: String(page) })} />
      <NewMaintenanceDialog open={maintOpen} onOpenChange={setMaintOpen}
        buildings={user?.buildings.filter((x) => x.id === b.id) ?? []} />
    </>
  )
}

function FloorTab({ active, onClick, label, sub }: { active: boolean; onClick: () => void; label: string; sub: string }) {
  return (
    <button role="tab" aria-selected={active} onClick={onClick}
      className={cn('shrink-0 rounded-lg border px-3 py-1.5 text-left text-sm transition',
        active ? 'border-foreground bg-foreground text-background' : 'bg-card text-foreground hover:border-primary')}>
      <div className="font-medium leading-tight">{label}</div>
      <div className={cn('text-[11px] leading-tight', active ? 'text-background/70' : 'text-muted-foreground')}>{sub}</div>
    </button>
  )
}

function StatusChip({ active, onClick, label, count, status }: {
  active: boolean
  onClick: () => void
  label: string
  count: number
  status?: string
}) {
  return (
    <button onClick={onClick} aria-pressed={active}
      className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition',
        status ? roomStatusClass(status) : 'bg-card text-foreground', active ? 'ring-2 ring-foreground ring-offset-1' : 'opacity-90 hover:opacity-100')}>
      {label} <span className="tabular-nums opacity-75">{count}</span>
    </button>
  )
}
