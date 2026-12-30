import fs from 'node:fs'
import path from 'node:path'
import { shotsDir } from '@/lib/db.ts'
import { bad, idOf } from '@/lib/http.ts'
import { mine } from '@/lib/session.ts'

export const GET = mine(async (_, __, c: { params: Promise<{ id: string }> }) => {
  const file = path.join(shotsDir(), `${await idOf(c)}.jpg`)
  if (!fs.existsSync(file)) return bad('No picture was saved.', 404)
  return new Response(new Uint8Array(fs.readFileSync(file)), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } })
})
