import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA_DIR, forget, makePerson } from './db.ts'

// Logins only. What a person saves is in their own folder, see db.ts
const SCHEMA = `
create table if not exists people (
  id text primary key, email text not null unique, hash text not null default '', owner integer not null default 0,
  daily_max integer not null default 25, created_at integer not null, seen_at integer not null
);
create table if not exists sessions (token text primary key, person text not null references people (id) on delete cascade, expires_at integer not null);
create table if not exists resets (token text primary key, person text not null references people (id) on delete cascade, expires_at integer not null);
`
const DAY = 86_400_000
export const SESSION_DAYS = 30
export type Person = { id: string; email: string; owner: number; daily_max: number }

const store = globalThis as unknown as { jobHuntAccounts?: DatabaseSync; jobHuntTries?: Map<string, number[]> }
function db() {
  if (store.jobHuntAccounts) return store.jobHuntAccounts
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
  const d = new DatabaseSync(path.join(DATA_DIR, 'accounts.db'))
  d.exec('pragma journal_mode = wal; pragma busy_timeout = 5000; pragma foreign_keys = on;')
  d.exec(SCHEMA)
  return (store.jobHuntAccounts = d)
}

// only a hash of each token is saved, so a copy of the database can't be used to log in
const hashed = (token: string) => createHash('sha256').update(token).digest('hex')
const scrypted = (password: string, salt: string) => new Promise<Buffer>((ok, no) =>
  scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 128 * 1024 * 1024 }, (e, key) => (e ? no(e) : ok(key))))
async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${(await scrypted(password, salt)).toString('hex')}`
}
async function samePassword(password: string, hash: string) {
  // an unknown email takes just as long, so it can't be told apart from a wrong password
  const [salt, key] = (hash || `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':')
  return timingSafeEqual(await scrypted(password, salt), Buffer.from(key, 'hex')) && !!hash
}

export class AccountError extends Error {}
const tidy = (email: unknown) => String(email || '').trim().toLowerCase()
function checkPassword(password: unknown): asserts password is string {
  if (typeof password !== 'string' || password.length < 10) throw new AccountError('Use a password with at least 10 characters.')
  if (password.length > 200) throw new AccountError('That password is too long.')
}

// ponytail: counted in memory, enough for one server. Move it to the database if there is ever a second one
export function limit(key: string, max: number, minutes: number) {
  const tries = (store.jobHuntTries ??= new Map<string, number[]>()), now = Date.now()
  if (tries.size > 10_000) tries.clear()
  const recent = (tries.get(key) || []).filter((t) => now - t < minutes * 60_000)
  if (recent.length >= max) throw new AccountError('Too many tries. Wait a few minutes and try again.')
  tries.set(key, [...recent, now])
}

export function addPerson(email: string, hash = '', extra: { owner?: boolean; dailyMax?: number } = {}) {
  const id = randomUUID(), now = Date.now()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(tidy(email)) || email.length > 200) throw new AccountError('Check the email address.')
  if (db().prepare('select 1 from people where email = ?').get(tidy(email))) throw new AccountError('There is already an account with this email. Log in instead.')
  db().prepare('insert into people values (?, ?, ?, ?, ?, ?, ?)').run(id, tidy(email), hash, extra.owner ? 1 : 0, extra.dailyMax ?? 25, now, now)
  makePerson(id)
  return id
}

export async function signUp(email: unknown, password: unknown) {
  checkPassword(password)
  if (allPeople().length >= (Number(process.env.JOB_HUNT_MAX_PEOPLE) || 100)) throw new AccountError('Job Hunt is full right now. Please try again later.')
  return startSession(addPerson(tidy(email), await hashPassword(password)))
}

export async function logIn(email: unknown, password: unknown) {
  // checking a password is slow on purpose, so all logins together have a limit too
  limit('login', 300, 5)
  limit(`login:${tidy(email)}`, 10, 15)
  const p = db().prepare('select id, hash from people where email = ?').get(tidy(email)) as { id: string; hash: string } | undefined
  if (!(await samePassword(String(password || '').slice(0, 200), p?.hash || ''))) throw new AccountError('Wrong email or password.')
  store.jobHuntTries?.delete(`login:${tidy(email)}`)
  return startSession(p!.id)
}

function startSession(person: string) {
  const token = randomBytes(32).toString('base64url'), now = Date.now()
  db().prepare('delete from sessions where expires_at < ?').run(now)
  db().prepare('insert into sessions values (?, ?, ?)').run(hashed(token), person, now + SESSION_DAYS * DAY)
  db().prepare('update people set seen_at = ? where id = ?').run(now, person)
  return token
}

export function whoIs(token: string | undefined): Person | null {
  if (!token) return null
  const p = db().prepare('select p.id, p.email, p.owner, p.daily_max from sessions s join people p on p.id = s.person where s.token = ? and s.expires_at > ?').get(hashed(token), Date.now())
  return p ? ({ ...p } as Person) : null
}
export const logOut = (token: string) => void db().prepare('delete from sessions where token = ?').run(hashed(token))

export const allPeople = () => (db().prepare('select id from people').all() as { id: string }[]).map((p) => p.id)
export const ownerId = () => (db().prepare('select id from people where owner = 1 limit 1').get() as { id: string } | undefined)?.id
export const findPerson = (email: string) => (db().prepare('select id from people where email = ?').get(tidy(email)) as { id: string } | undefined)?.id
export const dailyMax = (id: string) => (db().prepare('select daily_max n from people where id = ?').get(id) as { n: number } | undefined)?.n ?? 0

// a link for a new password, used once
export function resetToken(person: string, hours = 24) {
  const token = randomBytes(32).toString('base64url')
  db().prepare('insert into resets values (?, ?, ?)').run(hashed(token), person, Date.now() + hours * 3_600_000)
  return token
}
export async function resetPassword(token: unknown, password: unknown) {
  checkPassword(password)
  const hash = await hashPassword(password)
  const r = db().prepare('delete from resets where token = ? and expires_at > ? returning person').get(hashed(String(token || '')), Date.now()) as { person: string } | undefined
  if (!r) throw new AccountError('This link was already used or is too old. Ask for a new one.')
  return changeTo(r.person, hash)
}
export async function changePassword(person: Person, old: unknown, password: unknown) {
  await confirm(person, old)
  checkPassword(password)
  return changeTo(person.id, await hashPassword(password))
}
// every other device is logged out
function changeTo(person: string, hash: string) {
  db().prepare('update people set hash = ? where id = ?').run(hash, person)
  db().prepare('delete from sessions where person = ?').run(person)
  db().prepare('delete from resets where person = ?').run(person)
  return startSession(person)
}
async function confirm(person: Person, password: unknown) {
  limit(`confirm:${person.id}`, 10, 15)
  const { hash } = db().prepare('select hash from people where id = ?').get(person.id) as { hash: string }
  if (!(await samePassword(String(password || '').slice(0, 200), hash))) throw new AccountError('Wrong password.')
}

// the login, the profile, the files and the history all go
export async function removePerson(person: Person, password: unknown) {
  await confirm(person, password)
  db().prepare('delete from people where id = ?').run(person.id)
  forget(person.id)
}
