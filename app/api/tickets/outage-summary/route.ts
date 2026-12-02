import { departmentLabel } from '@/lib/display'
import { buildOutageTechnicianFallback, tallyOutageVotes } from '@/lib/outage-confirm'
import { getActor, serviceClient } from '@/lib/server-auth'

const DIRECT_MODEL = 'claude-haiku-5-5'

function stripQuotes(value: string) {
  const trimmed = value.trim()
  if (trimmed.length >= 2) {
    const quote = trimmed[0]
    if ((quote === '"' || quote === "'") && trimmed.endsWith(quote)) return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

async function oneSentence(prompt: string, request: Request) {
  const gatewayKey = stripQuotes(process.env.AI_GATEWAY_API_KEY || '')
  const anthropicKey = stripQuotes(process.env.ANTHROPIC_API_KEY || '')
  const oidc = Boolean(request.headers.get('x-vercel-oidc-token') || stripQuotes(process.env.VERCEL_OIDC_TOKEN || ''))
  const model = stripQuotes(process.env.ANTHROPIC_MODEL || '') || DIRECT_MODEL

  const system = 'اكتب جملة عربية واحدة فقط للفني. لا تغيّر أولوية البلاغ ولا حالته. لا تذكر JSON.'
  const user = prompt.slice(0, 1200)

  if (gatewayKey || oidc) {
    const res = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(gatewayKey ? { Authorization: `Bearer ${gatewayKey}` } : {})
      },
      body: JSON.stringify({
        model,
        max_tokens: 120,
        temperature: 0.2,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ]
      })
    }).catch(() => null)
    if (res?.ok) {
      const data = await res.json().catch(() => null) as { choices?: Array<{ message?: { content?: string } }> }
      const text = (data?.choices?.[0]?.message?.content || '').trim().replace(/\s+/g, ' ')
      if (text.length >= 8 && text.length <= 220) return text
    }
  }

  if (anthropicKey.startsWith('sk-ant-')) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model,
        max_tokens: 120,
        temperature: 0.2,
        system,
        messages: [{ role: 'user', content: user }]
      })
    }).catch(() => null)
    if (res?.ok) {
      const data = await res.json().catch(() => null) as { content?: Array<{ text?: string }> }
      const text = (data?.content?.[0]?.text || '').trim().replace(/\s+/g, ' ')
      if (text.length >= 8 && text.length <= 220) return text
    }
  }

  return ''
}

export async function GET(request: Request) {
  const actor = await getActor(request)
  if (!actor) return Response.json({ error: 'يلزم تسجيل الدخول.' }, { status: 401 })
  const staff = actor.role === 'admin' || actor.role === 'technician' || actor.role === 'manager'
  if (!staff) return Response.json({ error: 'غير متاح.' }, { status: 403 })

  const ticketId = new URL(request.url).searchParams.get('ticketId') || ''
  if (!ticketId) return Response.json({ error: 'حدد البلاغ.' }, { status: 400 })

  const admin = serviceClient()
  const { data: ticket } = await admin
    .from('tickets')
    .select('id, title, affected_department, is_outage')
    .eq('id', ticketId)
    .maybeSingle()
  if (!ticket?.id || !ticket.is_outage) return Response.json({ error: 'ليس بلاغ تعطل قسم.' }, { status: 404 })

  const { data: events } = await admin
    .from('ticket_events')
    .select('id, actor_name, note, created_at')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true })
  const tally = tallyOutageVotes(events || [], actor.id)
  const fallback = buildOutageTechnicianFallback(ticket.title || '', ticket.affected_department || '', tally.yes)
  const prompt = [
    'لخص للفني بلاغ تعطل قسم بجملة واحدة.',
    `القسم: ${departmentLabel(ticket.affected_department)}`,
    `الوصف: ${(ticket.title || '').slice(0, 300)}`,
    `عدد من أكدوا «عندي نفس العطل»: ${tally.yes}`,
    `عدد من قالوا «ما عندي»: ${tally.no}`
  ].join('\n')
  const sentence = (await oneSentence(prompt, request)) || fallback

  return Response.json({ sentence, yes: tally.yes, no: tally.no, critical: tally.critical })
}