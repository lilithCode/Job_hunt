// Fills the profile from a JSON file: npm run load-profile -- data/my-profile.json
import fs from 'node:fs'
import path from 'node:path'
import { getProfile, saveProfile, saveSettings, getSettings } from '../src/lib/db.ts'
import { addDoc, listDocs, removeDoc, type NewDoc } from '../src/lib/docs.ts'
import type { Profile, Search } from '../src/lib/types.ts'

const file = process.argv[2]
if (!file) throw new Error('Give the path of a JSON file. See profile.example.json')
const { profile, search, documents = [] } = JSON.parse(fs.readFileSync(file, 'utf8')) as {
  profile: Partial<Profile>; search?: Partial<Search>; documents?: (Omit<NewDoc, 'bytes'> & { file?: string })[]
}
saveProfile({ ...getProfile(), ...profile })
if (search) saveSettings({ search: { ...getSettings().search, ...search } })
for (const { file: from, ...d } of documents) {
  // running it twice replaces the document instead of adding a copy
  for (const old of listDocs().filter((x) => x.kind === d.kind && x.title === d.title)) removeDoc(old.id)
  addDoc({ ...d, ...(from ? { filename: d.filename || path.basename(from), bytes: new Uint8Array(fs.readFileSync(path.resolve(path.dirname(file), from))) } : {}) })
}
console.log(`Saved the profile of ${profile.firstName} ${profile.lastName} with ${listDocs().length} documents.`)
