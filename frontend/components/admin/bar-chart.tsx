"use client"

import { useEffect, useRef, useState } from "react"
import { formatDay, niceMax, stack, sum, ticks } from "@/lib/admin"

export type Series<K extends string> = { key: K; label: string; color: string }
export type ChartDay<K extends string> = { date: string; values: Record<K, number> }

const H = 220
const PAD = { top: 12, right: 8, bottom: 26, left: 36 }

/** Bars per day, stacked by series in a fixed order, with a tooltip for the day under the pointer or the arrow keys. */
export function BarChart<K extends string>({ title, days, series, height = H }: { title: string; days: ChartDay<K>[]; series: Series<K>[]; height?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = (w: number) => setWidth(Math.max(240, Math.round(w)))
    measure(el.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const keys = series.map((s) => s.key)
  const totals = days.map((d) => sum(d.values))
  const max = niceMax(Math.max(0, ...totals))
  const plotW = width - PAD.left - PAD.right
  const plotH = height - PAD.top - PAD.bottom
  const band = plotW / Math.max(1, days.length)
  const gap = band > 8 ? 2 : band > 3 ? 1 : 0
  // Thin bars even for a week: at most 36 px, centred in the day.
  const barW = Math.min(36, Math.max(1, band - gap))
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH
  const labelEvery = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor(plotW / 56))))
  const colorOf = Object.fromEntries(series.map((s) => [s.key, s.color])) as Record<K, string>

  const pick = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect()
    if (!rect) return
    const i = Math.floor((clientX - rect.left - PAD.left) / band)
    setHover(i >= 0 && i < days.length ? i : null)
  }

  const day = hover === null ? null : days[hover]
  const tipLeft = hover === null ? 0 : Math.min(Math.max(PAD.left + hover * band + band / 2, 80), width - 80)

  return (
    <figure className="a-chart">
      <figcaption>
        <span className="a-chart-title">{title}</span>
        {series.length > 1 && (
          <span className="a-legend">
            {series.map((s) => (
              <span key={s.key}><i style={{ background: s.color }} aria-hidden />{s.label}</span>
            ))}
          </span>
        )}
      </figcaption>
      <div ref={box} className="a-chart-box" onPointerMove={(e) => pick(e.clientX)} onPointerLeave={() => setHover(null)}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${title}: ${days.length} dana, najviše ${Math.max(0, ...totals)} u danu. Strelicama biraš dan.`}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
            e.preventDefault()
            const by = e.key === "ArrowLeft" ? -1 : 1
            setHover((h) => Math.min(days.length - 1, Math.max(0, (h ?? (by > 0 ? -1 : days.length)) + by)))
          }}
          onBlur={() => setHover(null)}
        >
          {ticks(max).map((t) => (
            <g key={t}>
              <line className="a-grid" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
              <text className="a-axis" x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}</text>
            </g>
          ))}
          {hover !== null && <rect className="a-hover" x={PAD.left + hover * band} y={PAD.top} width={band} height={plotH} />}
          {days.map((d, i) => {
            const x = PAD.left + i * band + (band - barW) / 2
            const segments = stack(d.values, keys)
            return (
              <g key={d.date}>
                {segments.map((s, j) => {
                  const top = y(s.to)
                  // A pixel of surface between the segments of one bar.
                  const h = y(s.from) - top - (j > 0 ? 1 : 0)
                  return (
                    <rect
                      key={s.key}
                      x={x}
                      y={top}
                      width={barW}
                      height={Math.max(h, 0.5)}
                      fill={colorOf[s.key]}
                      rx={j === segments.length - 1 && barW >= 6 ? 2 : 0}
                    />
                  )
                })}
              </g>
            )
          })}
          <line className="a-base" x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} />
          {days.map((d, i) =>
            (days.length - 1 - i) % labelEvery === 0 ? (
              <text key={d.date} className="a-axis" x={Math.min(Math.max(PAD.left + i * band + band / 2, PAD.left + 16), width - PAD.right - 16)} y={height - 8} textAnchor="middle">
                {formatDay(d.date)}
              </text>
            ) : null,
          )}
        </svg>
        {day && (
          <div className="a-tip" style={{ left: tipLeft }} role="status">
            <b>{formatDay(day.date)}</b>
            {series.map((s) => (
              <span key={s.key}>
                {series.length > 1 && <i style={{ background: s.color }} aria-hidden />}
                {s.label} <b>{day.values[s.key] ?? 0}</b>
              </span>
            ))}
            {series.length > 1 && <span className="a-tip-total">Ukupno <b>{sum(day.values)}</b></span>}
          </div>
        )}
      </div>
      <details className="a-table-view">
        <summary>Prikaži kao tablicu</summary>
        <div className="a-scroll">
          <table className="a-plain">
            <thead>
              <tr>
                <th>Dan</th>
                {series.map((s) => <th key={s.key}>{s.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <td>{formatDay(d.date)}</td>
                  {series.map((s) => <td key={s.key}>{d.values[s.key] ?? 0}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}
