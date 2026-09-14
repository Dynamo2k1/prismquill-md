export function PrismLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand" aria-label="PrismQuill MD">
      <svg className="brand-mark" viewBox="0 0 48 48" role="img" aria-hidden="true">
        <defs>
          <linearGradient id="prism-gradient" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop stopColor="#8b5cf6" />
            <stop offset="0.48" stopColor="#3b82f6" />
            <stop offset="1" stopColor="#22d3a7" />
          </linearGradient>
        </defs>
        <path d="M25.6 4.7c7.3 3 12.8 8 16.6 15-4.7 9.6-12.6 17.1-23.7 22.5l2.8-14.1-11.5 7.4 4.3-13.2-9.4-2.4C10.9 12 17.9 7 25.6 4.7Z" fill="url(#prism-gradient)" />
        <path d="m14 22.3 13.4 3.4-8.8 16.5M21.3 28.1l10.9-9.5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" opacity=".92" />
      </svg>
      {!compact && <div><strong>PrismQuill</strong><span>MD</span></div>}
    </div>
  )
}
