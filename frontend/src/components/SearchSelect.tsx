import { Popover } from '@base-ui/react/popover'
import { Check, ChevronDown, Search } from 'lucide-react'
import {
  Children, Fragment, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode,
} from 'react'

import type { FieldValues, Path, PathValue, UseFormReturn } from 'react-hook-form'

import { cn } from '@/lib/utils'

interface Option {
  value: string
  label: string
  disabled?: boolean
}

/** Reads <option value>label</option> children (fragments and arrays included). */
function readOptions(children: ReactNode): Option[] {
  const out: Option[] = []
  const walk = (nodes: ReactNode) => Children.forEach(nodes, (child) => {
    if (!isValidElement(child)) return
    const el = child as ReactElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>
    if (el.type === Fragment) return walk(el.props.children)
    if (el.type === 'option') {
      const label = Children.toArray(el.props.children).join('')
      out.push({ value: String(el.props.value ?? label), label, disabled: el.props.disabled })
    }
  })
  walk(children)
  return out
}

/** The shape of a native change event that call sites read (`e.target.value`). */
export interface SelectChange {
  target: { value: string; name?: string }
}

/**
 * Dropdown with a search box, used for every select in the app.
 * Takes the same props as a native <select> (value, onChange(e), <option> children), so call sites stay simple.
 */
export function NativeSelect({
  value, onChange, children, className, disabled, name, id, placeholder = 'Select…', ...aria
}: {
  value?: string | number
  onChange?: (e: SelectChange) => void
  children: ReactNode
  className?: string
  disabled?: boolean
  name?: string
  id?: string
  placeholder?: string
  'aria-label'?: string
  'aria-invalid'?: boolean
}) {
  const options = useMemo(() => readOptions(children), [children])
  const current = options.find((o) => o.value === String(value ?? ''))
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()

  const q = query.trim().toLowerCase()
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options

  // opening: clear the search and start on the selected option
  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(Math.max(0, options.findIndex((o) => o.value === String(value ?? ''))))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setActive(0) }, [query])
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  const choose = (o: Option) => {
    if (o.disabled) return
    onChange?.({ target: { value: o.value, name } })
    setOpen(false)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, shown.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) choose(shown[active]) }
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        id={id}
        disabled={disabled}
        aria-label={aria['aria-label']}
        aria-invalid={aria['aria-invalid']}
        aria-haspopup="listbox"
        className={cn(
          'flex h-10 min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-left text-sm text-foreground outline-none transition-colors',
          'hover:border-primary/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
          'aria-invalid:border-destructive data-[popup-open]:border-ring data-[popup-open]:ring-3 data-[popup-open]:ring-ring/30',
          'disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
      >
        <span className={cn('truncate', !current && 'text-muted-foreground')}>{current?.label ?? placeholder}</span>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-50">
          <Popover.Popup
            className="w-(--anchor-width) min-w-56 origin-(--transform-origin) overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none transition-[transform,opacity] duration-100 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0"
          >
            <div className="border-b p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onKeyDown}
                  placeholder="Search…"
                  aria-label="Search options"
                  aria-controls={listId}
                  aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
                  className="h-10 w-full rounded-lg border border-primary/40 bg-card pr-3 pl-9 text-sm outline-none focus:border-ring focus:ring-3 focus:ring-ring/30"
                />
              </div>
            </div>
            <ul ref={listRef} id={listId} role="listbox" className="max-h-64 overflow-y-auto py-1">
              {shown.length === 0 && <li className="px-4 py-3 text-sm text-muted-foreground">No matches</li>}
              {shown.map((o, i) => {
                const selected = o.value === String(value ?? '')
                return (
                  <li
                    key={o.value}
                    id={`${listId}-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={o.disabled}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(o)}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 text-sm last:border-b-0',
                      i === active && 'bg-muted',
                      selected && 'bg-occupied-bg font-medium text-foreground',
                      o.disabled && 'cursor-not-allowed opacity-50',
                    )}
                  >
                    <span className="truncate">{o.label}</span>
                    {selected && <Check className="size-4 shrink-0 text-primary" />}
                  </li>
                )
              })}
            </ul>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/**
 * Connects a NativeSelect to react-hook-form: the value comes from the form and changes go through
 * setValue, so validation and server errors keep working. Usage: <NativeSelect {...bindSelect(form, 'method')}>
 */
export function bindSelect<T extends FieldValues>(
  form: UseFormReturn<T>,
  name: Path<T>,
  after?: (value: string) => void,
): { value: string; name: string; onChange: (e: SelectChange) => void } {
  const value = form.watch(name)
  return {
    name,
    value: value == null ? '' : String(value),
    onChange: (e) => {
      form.setValue(name, e.target.value as PathValue<T, Path<T>>, { shouldValidate: form.formState.isSubmitted, shouldDirty: true })
      after?.(e.target.value)
    },
  }
}
