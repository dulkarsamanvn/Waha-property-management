import { Columns3, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import { EmptyState, ErrorState, LoadingBlock, Pager } from '@/components/common'
import { SearchInput } from '@/components/filters'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Paginated } from '@/lib/types'
import { cn } from '@/lib/utils'

export interface Column<T> {
  id: string
  header: string
  cell: (row: T) => ReactNode
  align?: 'left' | 'right'
  /** extra classes for the body cell */
  className?: string
  /** false = always shown, not listed in the Columns menu */
  hideable?: boolean
  defaultHidden?: boolean
}

interface Prefs {
  hidden: string[]
  widths: Record<string, number>
}

const MIN_WIDTH = 64

function loadPrefs(tableId: string, columns: Column<unknown>[]): Prefs {
  try {
    const raw = localStorage.getItem(`waha:table:${tableId}`)
    if (raw) return JSON.parse(raw) as Prefs
  } catch { /* corrupted entry: fall back to defaults */ }
  return { hidden: columns.filter((c) => c.defaultHidden).map((c) => c.id), widths: {} }
}

/**
 * Server-paginated table: title + total, search, a Columns menu to show/hide columns,
 * drag the right edge of a header to resize (double-click resets). Choices are saved per table.
 */
export function DataTable<T>({
  tableId, title, data, error, isFetching, columns, rowKey, search, toolbar, onPage, label,
  pageSize = 25, emptyTitle = 'Nothing found', emptyDescription,
}: {
  tableId: string
  title: ReactNode
  data: Paginated<T> | undefined
  error?: unknown
  isFetching?: boolean
  columns: Column<T>[]
  rowKey: (row: T) => string | number
  search?: { value: string; onChange: (v: string) => void; placeholder: string }
  /** extra controls next to the search box */
  toolbar?: ReactNode
  onPage: (page: number) => void
  label: string
  pageSize?: number
  emptyTitle?: string
  emptyDescription?: string
}) {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs(tableId, columns as Column<unknown>[]))
  useEffect(() => { localStorage.setItem(`waha:table:${tableId}`, JSON.stringify(prefs)) }, [tableId, prefs])

  const visible = columns.filter((c) => !prefs.hidden.includes(c.id))
  const hideable = columns.filter((c) => c.hideable !== false)
  const toggle = (id: string, show: boolean) => setPrefs((p) => {
    const hidden = show ? p.hidden.filter((h) => h !== id) : [...p.hidden, id]
    // never hide the last visible column
    return columns.some((c) => !hidden.includes(c.id)) ? { ...p, hidden } : p
  })
  const reset = () => setPrefs({ hidden: columns.filter((c) => c.defaultHidden).map((c) => c.id), widths: {} })

  // ---- column resizing
  const drag = useRef<{ id: string; startX: number; startW: number } | null>(null)
  const onMove = useCallback((e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const w = Math.max(MIN_WIDTH, Math.round(d.startW + e.clientX - d.startX))
    setPrefs((p) => ({ ...p, widths: { ...p.widths, [d.id]: w } }))
  }, [])
  const onUp = useCallback(() => {
    drag.current = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }, [onMove])
  const startResize = (id: string) => (e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault()
    const th = e.currentTarget.parentElement as HTMLElement
    drag.current = { id, startX: e.clientX, startW: th.offsetWidth }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }
  const resetWidth = (id: string) => setPrefs((p) => {
    const widths = { ...p.widths }
    delete widths[id]
    return { ...p, widths }
  })

  const offset = data ? (data.page - 1) * pageSize : 0
  const thBase = 'relative h-10 border-r border-border px-3 text-left align-middle text-xs font-semibold whitespace-nowrap text-foreground last:border-r-0'

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
      {/* header: title + count, search, columns */}
      <div className="flex flex-col gap-3 border-b px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold text-foreground">{title}</h2>
          <p className="text-xs text-muted-foreground">
            {data ? `${data.count.toLocaleString()} total ${data.count === 1 ? 'entry' : 'entries'}` : 'Loading…'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          {search && <SearchInput value={search.value} onChange={search.onChange} placeholder={search.placeholder} className="w-full sm:w-72" />}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
              <Columns3 /> Columns
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Show columns</DropdownMenuLabel>
                {hideable.map((c) => (
                  <DropdownMenuCheckboxItem key={c.id} checked={!prefs.hidden.includes(c.id)}
                    onCheckedChange={(v) => toggle(c.id, Boolean(v))}>
                    {c.header}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={reset}><RotateCcw /> Reset columns and widths</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {error ? <div className="p-4"><ErrorState error={error} /></div>
        : !data ? <div className="p-4"><LoadingBlock /></div>
          : data.results.length === 0 ? <EmptyState title={emptyTitle} description={emptyDescription} />
            : (
              <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
                <table className="w-full caption-bottom border-collapse text-sm">
                  <thead className="bg-muted/60">
                    <tr className="border-b">
                      <th className={cn(thBase, 'w-14 text-center')}>S/No</th>
                      {visible.map((c) => {
                        const w = prefs.widths[c.id]
                        return (
                          <th key={c.id} className={cn(thBase, c.align === 'right' && 'text-right')}
                            style={w ? { width: w, minWidth: w, maxWidth: w } : undefined}>
                            <span className="block truncate">{c.header}</span>
                            <span
                              role="separator"
                              aria-orientation="vertical"
                              aria-label={`Resize ${c.header} column`}
                              title="Drag to resize · double-click to reset"
                              onPointerDown={startResize(c.id)}
                              onDoubleClick={() => resetWidth(c.id)}
                              className="absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize hover:bg-primary/30"
                            />
                          </th>
                        )
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {data.results.map((row, i) => (
                      <tr key={rowKey(row)} className="border-b transition-colors last:border-b-0 hover:bg-muted/40">
                        <td className="border-r px-3 py-2.5 text-center text-xs tabular-nums text-muted-foreground">{offset + i + 1}</td>
                        {visible.map((c) => {
                          const w = prefs.widths[c.id]
                          return (
                            <td key={c.id}
                              className={cn('border-r px-3 py-2.5 align-middle last:border-r-0', c.align === 'right' && 'text-right', w && 'truncate', c.className)}
                              style={w ? { width: w, minWidth: w, maxWidth: w } : undefined}>
                              {c.cell(row)}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

      {data && data.results.length > 0 && (
        <div className="border-t px-4 pb-3">
          <Pager page={data.page} totalPages={data.total_pages} count={data.count} label={label} onPage={onPage} />
        </div>
      )}
    </div>
  )
}

/** Small muted icon in front of a cell value, as in the reference table. */
export function IconText({ icon, children, className }: { icon: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', className)}>
      <span className="text-muted-foreground [&_svg]:size-3.5">{icon}</span>
      {children}
    </span>
  )
}
