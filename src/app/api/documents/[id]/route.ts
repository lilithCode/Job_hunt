import fs from 'node:fs'
import { docFile, editDoc, makeDefault, removeDoc } from '@/lib/docs.ts'
import { bad, idOf, ok } from '@/lib/http.ts'
import { mine } from '@/lib/session.ts'

type C = { params: Promise<{ id: string }> }

export const GET = mine(async (_, __, c: C) => {
  const d = docFile(await idOf(c))
  if (!d || !fs.existsSync(d.path)) return bad('This file is gone.', 404)
  const view = /^(image|application\/pdf)/.test(d.mime) ? 'inline' : 'attachment'
  return new Response(new Uint8Array(fs.readFileSync(d.path)), {
    headers: { 'content-type': d.mime, 'x-content-type-options': 'nosniff', 'content-disposition': `${view}; filename*=UTF-8''${encodeURIComponent(d.filename)}` },
  })
})
export const PATCH = mine(async (req, _, c: C) => {
  const id = await idOf(c), body = await req.json()
  if (body.isDefault) makeDefault(id)
  editDoc(id, body)
  return ok()
})
export const DELETE = mine(async (_, __, c: C) => {
  removeDoc(await idOf(c))
  return ok()
})
