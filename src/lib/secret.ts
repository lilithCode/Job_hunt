import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR, person } from './db.ts'

// the key is in its own file, so a copy of a database alone can't be read
function key() {
  const file = path.join(DATA_DIR, 'secret.key')
  if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' })
  return fs.readFileSync(file)
}

export function lock(text: string) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv).setAAD(Buffer.from(person()))
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
}
export function unlock(saved: string) {
  const b = Buffer.from(saved, 'base64'), d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)).setAAD(Buffer.from(person())).setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
}
