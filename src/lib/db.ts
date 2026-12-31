import { AsyncLocalStorage } from 'node:async_hooks'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_SETTINGS, EMPTY_PROFILE } from './defaults.ts'
import type { Profile, Settings } from './types.ts'

export const DATA_DIR = process.env.JOB_HUNT_DATA || path.join(/* turbopackIgnore: true */ process.cwd(), 'data')

// Everyone sees the same jobs, so they are in one file: jobs.db.
// What a person saves is in their own file and folder: people/<id>. No query can reach someone else's
const SHARED = `
create table if not exists kv (key text primary key, value text not null);
create table if not exists jobs (
  id integer primary key, source text not null, source_id text not null, dupe_key text not null,
  title text not null, company text not null, location text not null default '', remote integer not null default 0,
  url text not null, apply_url text not null default '', ats text not null default '', publisher text not null default '',
  description text not null default '', salary text not null default '', posted_at integer not null,
  date_only integer not null default 0, first_seen_at integer not null, roles text not null default '',
  level text not null default 'mid', min_years integer, closed integer not null default 0, closed_at integer not null default 0,
  detailed integer not null default 0, looked_at integer not null default 0, same_as integer, unique (source, source_id)
);
create index if not exists jobs_posted on jobs (posted_at);
create index if not exists jobs_dupe on jobs (dupe_key);
create table if not exists companies (
  ats text not null, slug text not null, name text not null default '', origin text not null default 'list',
  checked_at integer not null default 0, missing integer not null default 0, primary key (ats, slug)
);
create table if not exists sources (
  name text primary key, checked_at integer not null default 0, found integer not null default 0, error text not null default ''
);
`

const PRIVATE = `
create table if not exists devices (endpoint text primary key, sub text not null, added_at integer not null);
create table if not exists kv (key text primary key, value text not null);
create table if not exists documents (
  id integer primary key, kind text not null, title text not null default '', issuer text not null default '',
  issued text not null default '', link text not null default '', filename text not null default '',
  stored text not null default '', mime text not null default '', size integer not null default 0,
  is_default integer not null default 0, created_at integer not null
);
create table if not exists applications (
  id integer primary key, job_id integer not null unique, status text not null,
  step text not null default '', reason text not null default '', missing text not null default '[]',
  sent text not null default '[]', shot text not null default '', assist integer not null default 0,
  attempts integer not null default 0, created_at integer not null, updated_at integer not null, applied_at integer,
  confirmed integer not null default 0
);
create index if not exists applications_status on applications (status);
create table if not exists events (
  id integer primary key, app_id integer references applications (id) on delete cascade, kind text not null, at integer not null,
  added_at integer not null, sender text not null default '', subject text not null default '', quote text not null default '',
  mail_id text unique, maybe text not null default '[]'
);
create table if not exists answers (
  key text primary key, label text not null, type text not null, options text not null default '[]',
  answer text not null, updated_at integer not null
);
`

const store = globalThis as unknown as { jobHuntDb?: DatabaseSync; jobHuntPeople?: Map<string, DatabaseSync>; jobHuntWho?: AsyncLocalStorage<string | undefined> }
const who = (store.jobHuntWho ??= new AsyncLocalStorage())
const open = (store.jobHuntPeople ??= new Map())
const JOBS_DB = path.join(DATA_DIR, 'jobs.db')
const SETUP = 'pragma journal_mode = wal; pragma busy_timeout = 5000; pragma foreign_keys = on;'

export const asPerson = <T>(id: string, fn: () => T): T => who.run(id, fn)
// for work on the shared job list, where nobody's data may be used
export const asNobody = <T>(fn: () => T): T => who.run(undefined, fn)
// for scripts and tests, which work for one person from start to end
export const stayAs = (id: string) => who.enterWith(id)
export function person(): string {
  const id = who.getStore()
  if (!id) throw new Error('No person is logged in here')
  return id
}

function folder(id = person()) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error('Bad person id')
  return path.join(DATA_DIR, 'people', id)
}
export const filesDir = () => path.join(folder(), 'files')
export const shotsDir = () => path.join(folder(), 'shots')

function shared(): DatabaseSync {
  if (store.jobHuntDb) return store.jobHuntDb
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
  const d = new DatabaseSync(JOBS_DB)
  d.exec(SETUP)
  d.exec(SHARED)
  // columns added after the first version: when a job board post was looked up, and the company's own post it matched
  for (const sql of [
    'alter table jobs add column looked_at integer not null default 0',
    'alter table jobs add column same_as integer',
    'alter table jobs add column closed_at integer not null default 0',
    "alter table companies add column etag text not null default ''",
  ]) {
    try { d.exec(sql) } catch { /* already there */ }
  }
  return (store.jobHuntDb = d)
}

export function makePerson(id: string) {
  for (const dir of ['files', 'shots']) fs.mkdirSync(path.join(folder(id), dir), { recursive: true, mode: 0o700 })
  const d = new DatabaseSync(path.join(folder(id), 'private.db'))
  d.exec(SETUP)
  d.exec(PRIVATE)
  d.close()
}

function personal(id: string): DatabaseSync {
  let d = open.get(id)
  if (!d) {
    // never made here, or a deleted account would come back
    const file = path.join(folder(id), 'private.db')
    if (!fs.existsSync(file)) throw new Error('This account is gone')
    shared()
    d = new DatabaseSync(file)
    d.exec(SETUP)
    d.exec(PRIVATE)
    d.prepare('attach ? as shared').run(JOBS_DB)
    if (open.size >= 60) { const [old, first] = open.entries().next().value!; first.close(); open.delete(old) }
  }
  // the one used last goes to the end, so the oldest is closed first
  open.delete(id)
  open.set(id, d)
  return d
}

export function forget(id: string) {
  open.get(id)?.close()
  open.delete(id)
  fs.rmSync(folder(id), { recursive: true, force: true })
}

export function db(): DatabaseSync {
  const id = who.getStore()
  return id ? personal(id) : shared()
}

type Param = string | number | null
export const all = <T>(sql: string, ...p: Param[]) => db().prepare(sql).all(...p).map((r) => ({ ...r })) as T[]
export const get = <T>(sql: string, ...p: Param[]) => {
  const row = db().prepare(sql).get(...p)
  return row ? ({ ...row } as T) : undefined
}
export const run = (sql: string, ...p: Param[]) => db().prepare(sql).run(...p)

export function transaction<T>(fn: () => T): T {
  db().exec('begin immediate')
  try {
    const out = fn()
    db().exec('commit')
    return out
  } catch (e) {
    db().exec('rollback')
    throw e
  }
}

export function readKv<T>(key: string): Partial<T> {
  const row = get<{ value: string }>('select value from kv where key = ?', key)
  return row ? JSON.parse(row.value) : {}
}
export const writeKv = (key: string, value: unknown) =>
  run('insert into kv values (?, ?) on conflict (key) do update set value = excluded.value', key, JSON.stringify(value))

export const getProfile = (): Profile => ({ ...EMPTY_PROFILE, ...readKv<Profile>('profile') })
export const saveProfile = (p: Profile) => writeKv('profile', p)

export function getSettings(): Settings {
  const s = readKv<Settings>('settings')
  return { ...DEFAULT_SETTINGS, ...s, search: { ...DEFAULT_SETTINGS.search, ...s.search } }
}
export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  writeKv('settings', next)
  return next
}

// the JSearch key belongs to the server, because its jobs go in the shared list
export const serverKey = () => asNobody(() => readKv<{ jsearch: string }>('server').jsearch || '')
export const saveServerKey = (jsearch: string) => asNobody(() => writeKv('server', { jsearch }))
