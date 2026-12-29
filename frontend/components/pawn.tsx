export const COLORS = ["#2b6fe0", "#ffc21f", "#12a37a", "#ff7a1a", "#8a4fd6", "#19b5d6", "#f04f93", "#8fc31f", "#b8693a", "#5a6b8c", "#ff9d8a", "#1c4f8f"]
const INK = "#3a0820"
const MOUTHS = ["M41 53q9 9 18 0", "M43 55h14", "M42 54q8 6 15 0", "M44 53q6 8 12 0"]
const EYES = [9, 8, 7, 9]

type Look = {
  /** Which of the four faces. */
  face?: number
  lookX?: number
  lookY?: number
  mask?: boolean
  sad?: boolean
  peek?: boolean
}

export function PawnBody({ fill, face = 0, lookX = 0, lookY = 0, mask, sad, peek }: Look & { fill: string }) {
  const f = face % 4
  const mouth = sad ? "M41 58q9-8 18 0" : mask ? "M42 55q10 6 17-2" : MOUTHS[f]
  const eye = (x: number) => <ellipse cx={x} cy="36" rx="7" ry={mask ? 6 : EYES[f]} fill="#fff" />
  return (
    <>
      <g fill={fill}>
        <rect x="10" y="126" width="80" height="19" rx="9" />
        <path d="M38 68C38 100 24 110 19 130H81C76 110 62 100 62 68z" />
        <rect x="29" y="64" width="42" height="11" rx="5.5" />
        <circle cx="50" cy="38" r="31" />
      </g>
      <g fill={INK} opacity=".2">
        <path d="M60 8.700A31 31 0 0 1 60 67.300A44 44 0 0 0 60 8.700z" />
        <path d="M53 75H62C63 101 76 111 81 126H66C61 108 55 98 53 75z" />
        <path d="M66 126h15a9.500 9.500 0 0 1 0 19H66z" />
      </g>
      <ellipse cx="36" cy="18" rx="8" ry="4.5" fill="#fff" opacity=".5" transform="rotate(-35 36 18)" />
      {mask && <path d="M18 27Q34 22 50 29Q66 22 82 27Q84 47 66 48Q56 48 50 41Q44 48 34 48Q16 47 18 27z" fill={INK} />}
      {eye(38)}
      {eye(62)}
      <g className={peek ? "peek" : undefined} fill={INK}>
        <circle cx={38 + lookX} cy={36 + lookY} r="3.6" />
        <circle cx={62 + lookX} cy={36 + lookY} r="3.6" />
      </g>
      <path d={mouth} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />
    </>
  )
}

export function Pawn({ color, className = "", ...look }: Look & { color: number; className?: string }) {
  return (
    <svg className={`pawn ${className}`} viewBox="0 0 100 148" aria-hidden="true">
      <PawnBody fill={COLORS[color % COLORS.length]} face={color} {...look} />
    </svg>
  )
}

const CROWD: { x: number; y: number; scale: number; fill: string; look: Look }[] = [
  { x: 38, y: 40, scale: 0.85, fill: COLORS[4], look: { lookX: 3, lookY: 1, face: 1 } },
  { x: 276, y: 40, scale: 0.85, fill: COLORS[2], look: { lookX: -3, lookY: 1, face: 2 } },
  { x: 112, y: 18, scale: 0.85, fill: COLORS[3], look: { lookX: 2, lookY: 2, face: 3 } },
  { x: 204, y: 18, scale: 0.85, fill: COLORS[5], look: { lookX: -2, lookY: 2 } },
  { x: -2, y: 104, scale: 1.05, fill: COLORS[1], look: { lookX: 3 } },
  { x: 298, y: 104, scale: 1.05, fill: COLORS[0], look: { lookX: -3, face: 1 } },
  { x: 130, y: 60, scale: 1.4, fill: "#fff", look: { mask: true, lookX: -3.5, peek: true } },
]

export function CrowdScene() {
  return (
    <svg viewBox="0 0 400 270" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      {CROWD.map(({ x, y, scale, fill, look }) => (
        <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${scale})`}>
          <ellipse cx="54" cy="143" rx="52" ry="10" fill={INK} opacity=".28" />
          <PawnBody fill={fill} {...look} />
        </g>
      ))}
    </svg>
  )
}
