import { ImapFlow } from 'imapflow'
import PostalMime from 'postal-mime'
import { allPeople } from './accounts.ts'
import { asPerson, get, person, readKv, run, writeKv } from './db.ts'
import { lock, unlock } from './secret.ts'
import { htmlToText } from './text.ts'
import { saveMail } from './track.ts'
import { stopped as resting } from './usage.ts'

const DAY = 86_400_000, EVERY = 5 * 60_000
// last is the newest email already read, so each one is read once
type Box = { address: string; secret: string; validity: string; last: number; since: number; checkedAt: number; error: string; stopped: boolean }
export type MailState = { connected: boolean; address: string; checkedAt: number; error: string; stopped: boolean; reading: boolean }

export class MailError extends Error {}
const store = globalThis as unknown as { jobHuntMail?: boolean; jobHuntMailBusy?: Set<string> }
const reading = (store.jobHuntMailBusy ??= new Set())

export function mailState(): MailState {
  const b = readKv<Box>('mail')
  return { connected: !!b.secret, address: b.address || '', checkedAt: b.checkedAt || 0, error: b.error || '', stopped: !!b.stopped, reading: reading.has(person()) }
}
export const disconnect = () => void run(`delete from kv where key = 'mail'`)

function client(user: string, pass: string) {
  // only tests set this, to use a pretend mail server
  const test = process.env.JOB_HUNT_IMAP_TEST?.split(':')
  const c = new ImapFlow({
    ...(test ? { host: test[0], port: Number(test[1]), secure: false, doSTARTTLS: false } : { host: 'imap.gmail.com', port: 993, secure: true }),
    auth: { user, pass }, logger: false, disableAutoIdle: true, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  })
  // a dropped connection also fails the call that is waiting, which is where it is handled
  c.on('error', () => {})
  return c
}

const WRONG = 'Gmail did not accept this. Use the 16 letter app password, not your normal Gmail password.'
const AGAIN = 'The app password does not work anymore. Connect your email again.'
const wrong = (e: unknown) => !!(e as { authenticationFailed?: boolean }).authenticationFailed

export async function connect(address: unknown, password: unknown) {
  const user = String(address || '').trim().toLowerCase(), pass = String(password || '').replace(/\s/g, '')
  if (!/^[^\s@]{1,100}@[^\s@]{1,100}$/.test(user)) throw new MailError('Check the email address.')
  if (!/^[a-z]{16}$/i.test(pass)) throw new MailError(WRONG)
  const c = client(user, pass)
  try { await c.connect() } catch (e) { throw new MailError(wrong(e) ? WRONG : 'Gmail did not answer. Try again in a minute.') } finally { await c.logout().catch(() => c.close()) }
  const first = get<{ t: number | null }>('select min(created_at) t from applications')!.t || Date.now()
  writeKv('mail', { address: user, secret: lock(pass), validity: '', last: 0, since: Math.max(first - DAY, Date.now() - 90 * DAY), checkedAt: 0, error: '', stopped: false } satisfies Box)
}

// Gmail does the first sorting, so emails that have nothing to do with jobs are never downloaded
const ABOUT = '{application applying applied applicant candidate candidacy interview position role "hiring team" recruiting bewerbung}'

export async function readMail() {
  const me = person(), box = readKv<Box>('mail') as Box
  if (!box.secret || box.stopped || reading.has(me)) return
  let pass = ''
  try { pass = unlock(box.secret) } catch { return writeKv('mail', { ...box, stopped: true, error: AGAIN }) }
  reading.add(me)
  const c = client(box.address, pass)
  let error = '', stopped = false, { validity, last } = box
  try {
    await c.connect()
    // All Mail also has archived emails. readOnly means nothing is marked as read
    const all = (await c.list()).find((b) => b.specialUse === '\\All')?.path || 'INBOX'
    const open = await c.mailboxOpen(all, { readOnly: true })
    // Gmail numbered its emails again, so start over. Saved ones are not added twice
    if (String(open.uidValidity) !== validity) { validity = String(open.uidValidity); last = 0 }
    const since = new Date(box.since), gmail = c.capabilities.has('X-GM-EXT-1')
    const found = (await c.search({ uid: `${last + 1}:*`, ...(gmail ? { gmraw: `after:${Math.floor(box.since / 1000)} ${ABOUT}` } : { since }) }, { uid: true })) || []
    const uids = found.filter((u) => u > last).sort((a, b) => a - b).slice(0, 1000)
    if (uids.length) for await (const m of c.fetch(uids, { uid: true, internalDate: true, source: { maxLength: 400_000 } }, { uid: true })) {
      const p = await PostalMime.parse(m.source!).catch(() => null)
      const at = new Date(m.internalDate || p?.date || 0).getTime()
      if (p?.from?.address && at >= box.since) saveMail({ id: p.messageId || `${validity}/${m.uid}`, from: p.from.address, name: p.from.name || '', subject: p.subject || '', text: p.text?.trim() || htmlToText(p.html || '', 20_000), at })
      last = Math.max(last, m.uid)
    }
  } catch (e) {
    // asking again with a wrong password would lock the mailbox
    stopped = wrong(e)
    error = stopped ? AGAIN : 'Gmail did not answer the last time. It is tried again every 5 minutes.'
    if (!stopped) console.error('mail', (e as Error).message)
  } finally {
    await c.logout().catch(() => c.close())
    reading.delete(me)
  }
  // disconnected while it was reading, so don't bring it back
  if (readKv<Box>('mail').secret === box.secret) writeKv('mail', { ...box, validity, last, checkedAt: error ? box.checkedAt : Date.now(), error, stopped })
}

export function startMail() {
  if (store.jobHuntMail) return
  store.jobHuntMail = true
  const all = async () => { if (!resting()) for (const id of allPeople()) await asPerson(id, readMail).catch((e) => console.error('mail', (e as Error).message)) }
  void all()
  setInterval(() => void all(), EVERY)
}
