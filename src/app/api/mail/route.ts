import { bad, ok } from '@/lib/http.ts'
import { limit, AccountError } from '@/lib/accounts.ts'
import { connect, disconnect, MailError, mailState, readMail } from '@/lib/mail.ts'
import { mine } from '@/lib/session.ts'

export const dynamic = 'force-dynamic'

export const GET = mine((_, me) => ok({ ...mailState(), allowed: !!me.owner }))

// an app password opens a whole mailbox, so for now the server only keeps the owner's
export const POST = mine(async (req, me) => {
  if (!me.owner) return bad('Connecting an email is not open to everyone yet.', 403)
  const b = (await req.json()) as { address?: string; password?: string }
  try {
    limit(`mail:${me.id}`, 10, 15)
    if (b.password !== undefined) await connect(b.address, b.password)
  } catch (e) {
    if (e instanceof MailError || e instanceof AccountError) return bad(e.message)
    throw e
  }
  // the first time can take a minute, so the page doesn't wait for it
  void readMail().catch((e) => console.error('mail', (e as Error).message))
  return ok(mailState())
})

export const DELETE = mine(() => { disconnect(); return ok() })
