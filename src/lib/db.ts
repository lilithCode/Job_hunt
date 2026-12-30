import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_SETTINGS, EMPTY_PROFILE } from './defaults.ts'
import type { Profile, Settings } from './types.ts'

export const DATA_DIR = process.env.JOB_HUNT_DATA || path.join(/* turbopackIgnore: true */ process.cwd(), 'data')
export const FILES_DIR = path.join(DATA_DIR, 'files')
export const SHOTS_DIR = path.join(DATA_DIR, 'shots')

const SCHEMA = `
create table if not exists kv (key text primary key, value text not null);
create table if not exists documents (
  id integer primary key, kind text not null, title text not null default '', issuer text not null default '',
  issued text not null default '', link text not null default '', filename text not null default '',
  stored text not null default '', mime text not null default '', size integer not null default 0,
  is_default integer not null default 0, created_at integer not null
);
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
create table if not exists applications (
  id integer primary key, job_id integer not null unique references jobs (id), status text not null,
  step text not null default '', reason text not null default '', missing text not null default '[]',
  sent text not null default '[]', shot text not null default '', assist integer not null default 0,
  attempts integer not null default 0, created_at integer not null, updated_at integer not null, applied_at integer,
  confirmed integer not null default 0
);
create index if not exists applications_status on applications (status);
create table if not exists answers (
  key text primary key, label text not null, type text not null, options text not null default '[]',
  answer text not null, updated_at integer not null
);
create table if not exists sources (
  name text primary key, checked_at integer not null default 0, found integer not null default 0, error text not null default ''
);
`

const store = globalThis as unknown as { jobHuntDb?: DatabaseSync }

export function db(): DatabaseSync {
  if (store.jobHuntDb) return store.jobHuntDb
  for (const dir of [DATA_DIR, FILES_DIR, SHOTS_DIR]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const d = new DatabaseSync(path.join(DATA_DIR, 'jobs.db'))
  d.exec('pragma journal_mode = wal; pragma busy_timeout = 5000; pragma foreign_keys = on;')
  d.exec(SCHEMA)
  // columns added after the first version: when a job board post was looked up, and the company's own post it matched
  for (const sql of [
    'alter table jobs add column looked_at integer not null default 0',
    'alter table jobs add column same_as integer',
    'alter table jobs add column closed_at integer not null default 0',
    "alter table companies add column etag text not null default ''",
    'alter table applications add column confirmed integer not null default 0',
  ]) {
    try { d.exec(sql) } catch { /* already there */ }
  }
  store.jobHuntDb = d
  return d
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

function readKv<T>(key: string): Partial<T> {
  const row = get<{ value: string }>('select value from kv where key = ?', key)
  return row ? JSON.parse(row.value) : {}
}
const writeKv = (key: string, value: unknown) =>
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
