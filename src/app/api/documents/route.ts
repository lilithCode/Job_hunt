import { addDoc } from '@/lib/docs.ts'
import { bad, ok } from '@/lib/http.ts'
import { mine } from '@/lib/session.ts'
import type { Doc } from '@/lib/types.ts'

export const POST = mine(async (req) => {
  const f = await req.formData()
  const text = (k: string) => String(f.get(k) || '').trim()
  const file = f.get('file')
  const hasFile = file instanceof File && file.size > 0
  const kind: Doc['kind'] = text('kind') === 'resume' ? 'resume' : 'certificate'
  if (kind === 'certificate' && !hasFile && !text('title')) return bad('Give the certificate a name or choose a file.')
  try {
    const id = addDoc({ kind, title: text('title'), issuer: text('issuer'), issued: text('issued'), link: text('link'), ...(hasFile ? { filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : {}) })
    return ok({ id })
  } catch (e) {
    return bad(e instanceof Error ? e.message : 'The file could not be saved.')
  }
})
