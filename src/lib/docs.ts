import fs from 'node:fs'
import path from 'node:path'
import { all, filesDir, get, run } from './db.ts'
import type { Doc } from './types.ts'

const TYPES: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
}
const RESUME = ['pdf', 'doc', 'docx']
const MAX = 10 * 1024 * 1024, ALL = 50 * 1024 * 1024
const FIELDS = 'id, kind, title, issuer, issued, link, filename, mime, size, is_default, created_at'

export type NewDoc = { kind: Doc['kind']; title?: string; issuer?: string; issued?: string; link?: string; filename?: string; bytes?: Uint8Array }

export const listDocs = () => all<Doc>(`select ${FIELDS} from documents order by kind desc, is_default desc, issued desc, id`)

export function addDoc(d: NewDoc): number {
  if (get<{ n: number }>('select count(*) n from documents')!.n >= 40) throw new Error('You can keep 40 documents. Remove one first.')
  let stored = '', mime = '', size = 0
  const filename = path.basename(d.filename || '')
  if (d.bytes) {
    const ext = path.extname(filename).slice(1).toLowerCase()
    if (!TYPES[ext] || (d.kind === 'resume' && !RESUME.includes(ext))) throw new Error(d.kind === 'resume' ? 'Use a PDF or Word file for your resume.' : 'Use a PDF, Word or image file.')
    if (d.bytes.length > MAX) throw new Error('That file is over 10 MB.')
    if (get<{ n: number }>('select coalesce(sum(size), 0) n from documents')!.n + d.bytes.length > ALL) throw new Error('Your files are over 50 MB together. Remove one first.')
    // kept in its own folder so the original name is what the company sees
    const dir = crypto.randomUUID()
    fs.mkdirSync(path.join(filesDir(), dir), { recursive: true, mode: 0o700 })
    stored = path.join(dir, filename)
    fs.writeFileSync(path.join(filesDir(), stored), d.bytes, { mode: 0o600 })
    mime = TYPES[ext]
    size = d.bytes.length
  } else if (d.kind === 'resume') throw new Error('Choose a file first.')
  const r = run(
    'insert into documents (kind, title, issuer, issued, link, filename, stored, mime, size, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    d.kind, d.title || filename.replace(/\.\w+$/, ''), d.issuer || '', d.issued || '', d.link || '', filename, stored, mime, size, Date.now())
  const id = Number(r.lastInsertRowid)
  if (d.kind === 'resume') makeDefault(id)
  return id
}

export function makeDefault(id: number) {
  run(`update documents set is_default = (id = ?) where kind = 'resume'`, id)
}

export function editDoc(id: number, d: Partial<Pick<Doc, 'title' | 'issuer' | 'issued' | 'link'>>) {
  for (const k of ['title', 'issuer', 'issued', 'link'] as const) if (typeof d[k] === 'string') run(`update documents set ${k} = ? where id = ?`, d[k], id)
}

export function docFile(id: number) {
  const d = get<Doc & { stored: string }>('select * from documents where id = ?', id)
  return d?.stored ? { ...d, path: path.join(filesDir(), d.stored) } : null
}

export function removeDoc(id: number) {
  const f = docFile(id)
  if (f) fs.rmSync(path.dirname(f.path), { recursive: true, force: true })
  run('delete from documents where id = ?', id)
  const left = get<{ id: number }>(`select id from documents where kind = 'resume' order by is_default desc, id desc limit 1`)
  if (left) makeDefault(left.id)
}
