import { departmentLabel, unpackSitePlace } from '@/lib/display'

export type PlaceRepeat = {
  key: string
  place: string
  building: string
  floor: string
  department: string
  fault: string
  count: number
  detail: string
}

const FAULT_PHRASE: Record<string, string> = {
  طابعة: 'عطل الطابعة',
  شبكة: 'عطل الشبكة',
  حساب: 'عطل الحساب',
  جهاز: 'عطل الجهاز',
  برامج: 'عطل البرامج'
}

export function placeLabel(sitePlace?: string | null) {
  const site = unpackSitePlace(sitePlace)
  const bits = [site.building && `المبنى ${site.building}`, site.floor && `الدور ${site.floor}`].filter(Boolean)
  if (bits.length) return bits.join('، ')
  return site.place.trim()
}

function timesLabel(count: number) {
  if (count === 2) return 'مرتين'
  if (count >= 3 && count <= 10) return `${count} مرات`
  return `${count} مرة`
}

function sameMonth(value: string | null | undefined, now: Date) {
  const date = new Date(value || '')
  if (Number.isNaN(date.getTime())) return false
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()
}

export function recurringPlaces(
  tickets: Array<{ created_at?: string | null; site_place?: string | null; fault_type?: string | null; status?: string | null; department?: string | null }>,
  nowMs: number
) {
  const now = new Date(nowMs)
  const groups = new Map<string, { place: string; building: string; floor: string; department: string; fault: string; count: number }>()
  for (const ticket of tickets) {
    if (ticket.status === 'ملغاة') continue
    if (!sameMonth(ticket.created_at, now)) continue
    const site = unpackSitePlace(ticket.site_place)
    const place = placeLabel(ticket.site_place)
    if (!place) continue
    const department = departmentLabel(ticket.department)
    const fault = (ticket.fault_type || '').trim() || 'أخرى'
    const key = `${place}·${department}·${fault}`
    const current = groups.get(key) || { place, building: site.building, floor: site.floor, department, fault, count: 0 }
    current.count += 1
    groups.set(key, current)
  }
  return [...groups.entries()]
    .filter(([, item]) => item.count >= 2)
    .map(([key, item]) => {
      const kind = FAULT_PHRASE[item.fault] || (item.fault === 'أخرى' ? 'العطل' : `عطل ${item.fault}`)
      return {
        key,
        place: item.place,
        building: item.building,
        floor: item.floor,
        department: item.department,
        fault: item.fault,
        count: item.count,
        detail: `${kind} تكرر ${timesLabel(item.count)} هذا الشهر.`
      }
    })
    .sort((a, b) => b.count - a.count || a.place.localeCompare(b.place, 'ar'))
}
