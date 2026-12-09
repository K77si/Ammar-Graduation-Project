export function SanadMark({ size = 48 }: { size?: number }) {
  return (
    <img
      src="/brand/sanad-mark.png"
      alt=""
      width={size}
      height={size}
      aria-hidden="true"
      draggable={false}
      style={{ width: size, height: size, objectFit: 'contain', display: 'block' }}
    />
  )
}
