import fs from 'node:fs'
import path from 'node:path'
import { SHOTS_DIR } from '@/lib/db.ts'
import { bad, idOf } from '@/lib/http.ts'

export async function GET(_: Request, c: { params: Promise<{ id: string }> }) {
  const file = path.join(SHOTS_DIR, `${await idOf(c)}.jpg`)
  if (!fs.existsSync(file)) return bad('No picture was saved.', 404)
  return new Response(new Uint8Array(fs.readFileSync(file)), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } })
}
