// Moves the data from before accounts into the first account: npm run first-account -- you@example.com
import fs from 'node:fs'
import path from 'node:path'
import { addPerson, resetToken } from '../src/lib/accounts.ts'
import { asPerson, DATA_DIR, db, get, run, saveServerKey, transaction } from '../src/lib/db.ts'

const email = process.argv[2]
if (!email) throw new Error('Give the email for the first account.')
if (!get(`select 1 from sqlite_master where name = 'applications'`)) throw new Error('There is no old data to move.')
const backup = path.join(DATA_DIR, 'jobs-before-accounts.db')
if (fs.existsSync(backup)) throw new Error(`${backup} is already there, so this was run before.`)
db().prepare('vacuum into ?').run(backup)
fs.chmodSync(backup, 0o600)

const id = addPerson(email, '', { owner: true, dailyMax: 1000 }), count = (t: string) => get<{ n: number }>(`select count(*) n from ${t}`)!.n
const TABLES = ['documents', 'applications', 'answers'], before = TABLES.map(count).join()
asPerson(id, () => transaction(() => {
  run(`insert into main.kv select key, value from shared.kv where key in ('profile', 'settings')`)
  for (const t of TABLES) {
    const columns = db().prepare(`select name from pragma_table_info('${t}', 'main')`).all().map((c) => c.name).join(', ')
    run(`insert into main.${t} (${columns}) select ${columns} from shared.${t}`)
  }
}))
const after = asPerson(id, () => TABLES.map((t) => count(`main.${t}`)).join())
if (after !== before) throw new Error(`The numbers don't match (${before} and ${after}). Nothing old was removed.`)

const old = get<{ value: string }>(`select value from kv where key = 'settings'`), key = old && JSON.parse(old.value).rapidApiKey
if (key) saveServerKey(key)
asPerson(id, () => run(`update main.kv set value = json_remove(value, '$.rapidApiKey') where key = 'settings'`))
for (const dir of ['files', 'shots']) if (fs.existsSync(path.join(DATA_DIR, dir))) fs.cpSync(path.join(DATA_DIR, dir), path.join(DATA_DIR, 'people', id, dir), { recursive: true })
transaction(() => { for (const t of [...TABLES].reverse()) run(`drop table ${t}`); run(`delete from kv where key in ('profile', 'settings')`) })
for (const dir of ['files', 'shots']) fs.rmSync(path.join(DATA_DIR, dir), { recursive: true, force: true })
console.log(`Moved ${after} documents, applications and answers. Choose a password within 24 hours at: /reset#${resetToken(id)}`)
