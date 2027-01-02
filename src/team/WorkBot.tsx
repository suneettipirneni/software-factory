import './workBot.css'

export function WorkBot({ mode }: { mode: 'typing' | 'reading' | 'testing' | 'working' }) {
  return (
    <svg
      aria-hidden="true"
      className="work-bot"
      data-mode={mode}
      width="32"
      height="22"
      viewBox="0 0 32 22"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.45"
    >
      <g className="bot-head" stroke="#b9acf8">
        <path d="M9 6V3l2-1M1 10v3m16-3v3" />
        <rect x="3" y="6" width="12" height="10" rx="3.5" fill="#25223d" />
        <path className="bot-eyes" stroke="#91efdf" strokeWidth="2" d="M8 10.5v1.8m4-1.8v1.8" />
      </g>
      {mode === 'typing' ? (
        <g stroke="#b9acf8">
          <path d="M7 20h20l-2-3H10Z" fill="#4c447e" />
          <path d="M21 14h7l3-10h-1l-3 9" />
          <path className="bot-key" stroke="#98efdc" strokeWidth="2.5" d="M12 15h2" />
          <path className="bot-key second" stroke="#98efdc" strokeWidth="2.5" d="M18 15h2" />
        </g>
      ) : mode === 'reading' ? (
        <g stroke="#b9acf8">
          <path d="M20 4h10v15H20z" fill="#27243b" />
          <path d="M23 8h4m-4 3h4m-4 3h2" />
          <path className="bot-scan" d="M19 8h12" stroke="#98efdc" />
        </g>
      ) : (
        <g stroke="#b9acf8">
          <rect x="19" y="5" width="12" height="12" rx="2" fill="#27243b" />
          <path
            className="bot-run"
            stroke="#98efdc"
            pathLength="1"
            d={mode === 'testing' ? 'M21 12h2l1-4 2 6 1-3h2' : 'M22 9l2 2-2 2m4 0h2'}
          />
        </g>
      )}
    </svg>
  )
}
