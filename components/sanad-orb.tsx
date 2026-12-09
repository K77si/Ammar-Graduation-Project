export function SanadOrb({ size = 36 }: { size?: number }) {
  const blur = Math.max(6, size * 0.16)
  const dot = (scale: number) => size * scale
  return (
    <span className="sanad-orb" style={{ width: size, height: size }} aria-hidden="true">
      <span className="sanad-orb-blur" style={{ filter: `blur(${blur}px)` }}>
        <i style={{ width: dot(0.46), height: dot(0.46), background: '#8b5cf6' }} />
        <i style={{ width: dot(0.34), height: dot(0.34), background: '#c4b5fd' }} />
        <i style={{ width: dot(0.5), height: dot(0.5), background: '#6d28d9' }} />
        <i style={{ width: dot(0.28), height: dot(0.28), background: '#ddd6fe' }} />
      </span>
    </span>
  )
}
