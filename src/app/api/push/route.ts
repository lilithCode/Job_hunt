import { keys, send, subscribe, unsubscribe } from '@/lib/alerts.ts'
import { bad, ok } from '@/lib/http.ts'
import { mine } from '@/lib/session.ts'

export const GET = mine(() => ok({ key: keys().publicKey }))
export const POST = mine(async (req) => {
  if (!subscribe(await req.json())) return bad('This browser uses a notification service we do not support.')
  await send({ title: 'Notifications are on', body: 'You will hear about new jobs and your applications here.', url: '/', tag: 'hello' })
  return ok()
})
export const DELETE = mine(async (req) => { unsubscribe(String((await req.json()).endpoint || '')); return ok() })
