import { useNavigate } from 'react-router-dom'
import {
  Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis,
  YAxis,
} from 'recharts'

import { money, moneyCompact, pct } from '@/lib/format'
import type { BuildingStats, TrendRow } from '@/lib/types'

/*
  Chart colours: steps of the Waha palette with enough saturation to read as colour,
  validated for colour-blind separation (scripts/validate_palette.js):
    SERIES_1 steel, SERIES_2 copper: values per theme in index.css (--chart-1/--chart-2)
*/
export const SERIES_1 = 'var(--chart-1)'
export const SERIES_2 = 'var(--chart-2)'
const AXIS = 'var(--chart-axis)'
const GRID = 'var(--chart-grid)'

const axisProps = { stroke: AXIS, fontSize: 12, tickLine: false, axisLine: false } as const

function ChartTooltip({ active, payload, label, format }: {
  active?: boolean
  payload?: { name?: string; value?: number; color?: string; payload?: Record<string, unknown> }[]
  label?: string
  format: (v: number) => string
}) {
  if (!active || !payload?.length) return null
  const title = (payload[0].payload?.name as string | undefined) ?? label
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-semibold text-foreground">{title}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 text-foreground">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto font-medium tabular-nums">{format(Number(p.value))}</span>
        </p>
      ))}
    </div>
  )
}

/** One bar per building, one colour; click a bar to open the building. */
export function BuildingBars({ data, metric, label, format, threshold, thresholdLabel, height = 260 }: {
  data: BuildingStats[]
  metric: 'occupancy_rate' | 'outstanding' | 'operating_profit' | 'collection_rate'
  label: string
  format: (v: number) => string
  threshold?: number
  thresholdLabel?: string
  height?: number
}) {
  const navigate = useNavigate()
  const rows = data.map((b) => ({ id: b.id, code: b.code, name: `${b.code} ${b.name}`, value: Number(b[metric]) }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 20, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="code" {...axisProps} interval={0} />
        <YAxis {...axisProps} width={metric === 'occupancy_rate' || metric === 'collection_rate' ? 40 : 64}
          tickFormatter={(v) => (metric.endsWith('_rate') ? `${v}%` : moneyCompact(v).replace('AED ', ''))}
          domain={metric.endsWith('_rate') ? [0, 100] : [0, 'auto']} />
        <Tooltip cursor={{ fill: 'rgba(55,106,146,0.08)' }} content={<ChartTooltip format={format} />} />
        {threshold !== undefined && (
          <ReferenceLine y={threshold} stroke={AXIS} strokeDasharray="4 4"
            label={{ value: thresholdLabel, position: 'insideTopRight', fill: AXIS, fontSize: 11 }} />
        )}
        <Bar dataKey="value" name={label} fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={44} cursor="pointer"
          onClick={(d) => { const id = (d as unknown as { id?: number }).id; if (id) navigate(`/buildings/${id}`) }}>
          <LabelList dataKey="value" position="top" fontSize={11} fill={AXIS}
            formatter={(v: unknown) => (metric.endsWith('_rate') ? pct(Number(v), 0) : moneyCompact(Number(v)).replace('AED ', ''))} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Collected vs expenses per month: same unit (AED), one axis, two lines labelled at their ends. */
export function TrendChart({ data, height = 260 }: { data: TrendRow[]; height?: number }) {
  const last = data.length - 1
  const endLabel = (name: string, color: string) => (props: { index?: number; x?: number | string; y?: number | string }) => {
    if (props.index !== last) return null
    return <text x={Number(props.x) + 8} y={Number(props.y) + 4} fill={color} fontSize={11} fontWeight={600}>{name}</text>
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 12, right: 72, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" {...axisProps} />
        <YAxis {...axisProps} width={64} tickFormatter={(v) => moneyCompact(v).replace('AED ', '')} />
        <Tooltip content={<ChartTooltip format={(v) => money(v)} />} cursor={{ stroke: AXIS, strokeDasharray: '3 3' }} />
        <Legend verticalAlign="top" align="left" height={28} iconType="plainline"
          formatter={(v) => <span className="text-xs text-foreground">{v}</span>} />
        <Line type="monotone" dataKey="collected" name="Rent collected" stroke={SERIES_1} strokeWidth={2}
          dot={{ r: 4, fill: SERIES_1, stroke: 'var(--card)', strokeWidth: 2 }} activeDot={{ r: 6 }}
          label={endLabel('Collected', SERIES_1)} />
        <Line type="monotone" dataKey="expenses" name="Expenses" stroke={SERIES_2} strokeWidth={2}
          dot={{ r: 4, fill: SERIES_2, stroke: 'var(--card)', strokeWidth: 2 }} activeDot={{ r: 6 }}
          label={endLabel('Expenses', SERIES_2)} />
      </LineChart>
    </ResponsiveContainer>
  )
}
