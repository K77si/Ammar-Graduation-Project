import { createElement, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'

const LRI = '\u2066'
const PDI = '\u2069'

/** Wrap Latin digits, email, or other LTR tokens for embedding in Arabic RTL UI. */
export function ltr(value: string | number | null | undefined): string {
  if (value == null || value === '') return ''
  return `${LRI}${String(value)}${PDI}`
}

const isolateStyle: CSSProperties = { unicodeBidi: 'isolate' }

type LtrProps = HTMLAttributes<HTMLElement> & {
  as?: 'span' | 'b' | 'small' | 'p'
  children: ReactNode
}

/** Renders children LTR inside RTL Arabic layout without BiDi reordering. */
export function Ltr({ as: Tag = 'span', children, style, dir = 'ltr', ...rest }: LtrProps) {
  return createElement(Tag, { dir, style: { ...isolateStyle, ...style }, ...rest }, children)
}