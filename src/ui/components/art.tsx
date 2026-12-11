// Decorative inline artwork (no image files, so the single-file build stays offline).

/** Isometric box truck, drawn from three visible faces. */
function IsoTruck({ x, y, color, flip }: { x: number; y: number; color: [string, string, string]; flip?: boolean }) {
  const [top, side, front] = color
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}>
      <ellipse cx="4" cy="22" rx="38" ry="9" fill="#10213f" opacity="0.08" />
      <path d="M-34 -10 L-12 -22 L18 -7 L-4 5 Z" fill={top} />
      <path d="M-34 -10 L-4 5 L-4 24 L-34 9 Z" fill={side} />
      <path d="M-4 5 L18 -7 L18 12 L-4 24 Z" fill={front} />
      <path d="M18 2 L30 -4 L42 2 L30 8 Z" fill="#f1f5fb" />
      <path d="M18 2 L30 8 L30 22 L18 16 Z" fill="#c3d2ec" />
      <path d="M30 8 L42 2 L42 16 L30 22 Z" fill="#dbe6f7" />
      <path d="M32 10 L40 6 L40 11 L32 15 Z" fill="#456cab" />
      {[[-25, 14], [-12, 21], [24, 20], [38, 17]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r="4.5" fill="#1e293b" />)}
    </g>
  )
}

export function RoadScene({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 140" className={className} aria-hidden focusable="false">
      <g stroke="#e8e9ee" strokeWidth="26" fill="none">
        <path d="M30 0 L310 140" /><path d="M310 0 L30 140" />
      </g>
      <g stroke="#ffffff" strokeWidth="2" strokeDasharray="8 8" fill="none">
        <path d="M30 0 L310 140" /><path d="M310 0 L30 140" />
      </g>
      <IsoTruck x={96} y={30} color={['#93c5fd', '#3b82f6', '#2563eb']} />
      <IsoTruck x={252} y={28} color={['#fde68a', '#fbbf24', '#d97706']} flip />
      <IsoTruck x={92} y={104} color={['#d8b4fe', '#a855f7', '#7e22ce']} flip />
      <IsoTruck x={258} y={102} color={['#fde68a', '#f59e0b', '#b45309']} />
    </svg>
  )
}

export function SideTruck({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 52" className={className} aria-hidden focusable="false">
      <g stroke="#7c4a03" strokeWidth="2" strokeLinecap="round"><path d="M2 18h12M6 26h9M4 34h11" /></g>
      <rect x="20" y="6" width="46" height="32" rx="3" fill="#fff7e0" stroke="#7c4a03" strokeWidth="2" />
      <path d="M66 16h14l10 11v11H66z" fill="#456cab" stroke="#7c4a03" strokeWidth="2" strokeLinejoin="round" />
      <path d="M70 20h9l6 7H70z" fill="#dbe6f7" />
      {[32, 46, 78].map(cx => <circle key={cx} cx={cx} cy="40" r="7" fill="#1e293b" stroke="#fff7e0" strokeWidth="2" />)}
    </svg>
  )
}
