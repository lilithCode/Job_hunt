'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Doc, Profile } from '@/lib/types'
import { call, useApi } from '../api'

type Data = { profile: Profile; docs: Doc[]; countries: string[] }
type Text = { [K in keyof Profile]: Profile[K] extends string ? K : never }[keyof Profile]

export default function ProfilePage() {
  const { data, error, load } = useApi<Data>('profile')
  const [p, setP] = useState<Profile | null>(null)
  const [state, setState] = useState<'' | 'changed' | 'saving' | 'saved'>('')
  const [note, setNote] = useState('')
  const first = useRef(true)

  useEffect(() => { if (data && !p) setP(data.profile) }, [data, p])
  // saves by itself shortly after you stop typing
  useEffect(() => {
    if (!p) return
    if (first.current) { first.current = false; return }
    setState('changed')
    const t = setTimeout(async () => {
      setState('saving')
      try { await call('profile', 'PUT', p); setState('saved'); setNote('') } catch (e) { setNote((e as Error).message); setState('changed') }
    }, 700)
    return () => clearTimeout(t)
  }, [p])
  useEffect(() => {
    if (state !== 'changed' && state !== 'saving') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [state])

  if (!p || !data) return <p className="py-20 text-soft" role="status">{error || 'Loading...'}</p>
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP({ ...p, [k]: v })
  const text = (k: Text, label: string, more: { hint?: string; type?: string; placeholder?: string; wide?: boolean } = {}) => (
    <Line key={k} label={label} {...more} value={p[k] as string} set={(v) => set(k, v as never)} />
  )
  const blanks = ([['salary', 'expected salary'], ['noticePeriod', 'notice period'], ['startDate', 'start date'], ['yearsExperience', 'years of experience'], ['relocate', 'relocation'], ['postalCode', 'postal code']] as [Text, string][]).filter(([k]) => !p[k]).map(([, l]) => l)
  const resumes = data.docs.filter((d) => d.kind === 'resume'), certs = data.docs.filter((d) => d.kind !== 'resume')

  return (
    <>
      <div className="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-4 bg-paper px-4 pt-10 pb-3 sm:-mx-6 sm:px-6">
        <h1 className="text-3xl font-semibold">Profile</h1>
        <p role="status" className="text-soft">{state === 'saved' ? 'All changes saved' : state ? 'Saving...' : ''}</p>
      </div>
      <p className="max-w-prose text-soft">Every application is filled from this page. Changes save by themselves.</p>
      {note && <p role="alert" className="mt-4 rounded-xl bg-wait-wash px-5 py-3 text-wait">{note}</p>}
      {blanks.length > 0 && <p className="mt-4 max-w-prose rounded-xl bg-wait-wash px-5 py-3 text-wait">Still blank: {blanks.join(', ')}. Many forms ask for these, so filling them in means fewer jobs stop to ask you.</p>}

      <Part title="Resume" about="The one marked as used is attached to every application.">
        {resumes.map((d) => <DocRow key={d.id} d={d} load={load} say={setNote} />)}
        <Upload kind="resume" label={resumes.length ? 'Upload another resume' : 'Upload your resume'} accept=".pdf,.doc,.docx" load={load} say={setNote} />
      </Part>

      <Part title="About you">
        <Grid>{text('firstName', 'First name')}{text('lastName', 'Last name')}{text('preferredName', 'Name you go by', { hint: 'Leave blank to use your first name' })}{text('email', 'Email', { type: 'email' })}
          <div className="grid grid-cols-[5.5rem_1fr] gap-3">{text('phoneCode', 'Code', { placeholder: '+92' })}{text('phone', 'Phone', { type: 'tel' })}</div>
          {text('yearsExperience', 'Years of work experience', { placeholder: '1' })}</Grid>
        {text('headline', 'Headline', { wide: true })}
        <Area label="Summary" value={p.summary} set={(v) => set('summary', v)} />
      </Part>

      <Part title="Links"><Grid>{text('linkedin', 'LinkedIn', { type: 'url' })}{text('github', 'GitHub', { type: 'url' })}{text('portfolio', 'Portfolio', { type: 'url' })}</Grid></Part>

      <Part title="Where you live and can work" about="This decides which jobs you see, and how visa questions are answered.">
        <Grid>
          {text('street', 'Street address')}{text('city', 'City')}{text('state', 'State or province')}{text('postalCode', 'Postal code')}
          <Pick label="Country" value={p.country} set={(v) => set('country', v)} options={data.countries} />
          <Pick label="Would you relocate for a job?" value={p.relocate} set={(v) => set('relocate', v as Profile['relocate'])} options={['yes', 'no']} names={{ yes: 'Yes', no: 'No' }} />
        </Grid>
        <Tags label="Countries where you can work without a visa" hint='Forms that ask about any other country get "no", and "yes, I need sponsorship".' value={p.workCountries} set={(v) => set('workCountries', v)} options={data.countries} />
        <Tags label="Job locations that are open to you" hint="Used when the Jobs page hides jobs listed for other countries. Add regions that include you, like Asia or APAC." value={p.openRegions} set={(v) => set('openRegions', v)} />
      </Part>

      <Part title="Pay and start date" about="Leave any of these blank and you'll be asked when a form needs it.">
        <Grid>{text('salary', 'Expected salary', { placeholder: 'USD 800 per month' })}{text('noticePeriod', 'Notice period', { placeholder: '1 month' })}{text('startDate', 'Earliest start date', { placeholder: 'Within 2 weeks' })}</Grid>
      </Part>

      <Part title="Skills and languages">
        <Tags label="Skills" hint="The first six go in your cover letter." value={p.skills} set={(v) => set('skills', v)} />
        <Rows label="language" list={p.languages} set={(v) => set('languages', v)} blank={{ name: '', level: '' }} fields={[['name', 'Language'], ['level', 'Level, like Fluent']]} />
      </Part>
      <Part title="Experience" about="Newest first. Forms use the first one as your latest job.">
        <Rows label="job" list={p.experience} set={(v) => set('experience', v)} blank={{ title: '', company: '', start: '', end: '', description: '' }} fields={[['title', 'Job title'], ['company', 'Company'], ['start', 'From'], ['end', 'To, or Present'], ['description', 'What you did']]} />
      </Part>
      <Part title="Projects"><Rows label="project" list={p.projects} set={(v) => set('projects', v)} blank={{ name: '', url: '', description: '' }} fields={[['name', 'Name'], ['url', 'Link'], ['description', 'About it']]} /></Part>
      <Part title="Education"><Rows label="school" list={p.education} set={(v) => set('education', v)} blank={{ school: '', degree: '', field: '', start: '', end: '' }} fields={[['school', 'School'], ['degree', 'Degree'], ['field', 'Subject'], ['start', 'From'], ['end', 'To']]} /></Part>

      <Part title="Certificates">
        {certs.map((d) => <DocRow key={d.id} d={d} load={load} say={setNote} />)}
        <Upload kind="certificate" label="Add a certificate" accept=".pdf,.png,.jpg,.jpeg,.webp" load={load} say={setNote} />
      </Part>

      <Part title="Cover letter" about="Used when a form has a box for one. The words in { } are filled in for each job.">
        <Area label="Letter" value={p.coverLetter} set={(v) => set('coverLetter', v)} />
      </Part>

      <Part title="Background questions" about={'Some companies ask these for their own records. Leave them blank and the app picks "prefer not to say".'}>
        <Grid>{text('gender', 'Gender')}{text('race', 'Ethnicity')}{text('disability', 'Disability')}{text('veteran', 'Military service')}</Grid>
      </Part>
    </>
  )
}

const Part = ({ title, about, children }: { title: string; about?: string; children: ReactNode }) => (
  <section className="mt-8 grid gap-5 rounded-xl bg-sheet p-5 sm:p-7"><div><h2 className="text-xl font-semibold">{title}</h2>{about && <p className="max-w-prose text-soft">{about}</p>}</div>{children}</section>
)
const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">{children}</div>

function Line({ label, hint, value, set, type = 'text', placeholder }: { label: string; hint?: string; value: string; set: (v: string) => void; type?: string; placeholder?: string }) {
  return <label className="block min-w-0"><span className="text-sm text-soft">{label}</span><input className="line" type={type} value={value} placeholder={placeholder} onChange={(e) => set(e.target.value)} />{hint && <span className="text-sm text-soft">{hint}</span>}</label>
}
const Area = ({ label, value, set }: { label: string; value: string; set: (v: string) => void }) => <label className="block"><span className="text-sm text-soft">{label}</span><textarea className="line mt-1" value={value} onChange={(e) => set(e.target.value)} /></label>
const Pick = ({ label, value, set, options, names }: { label: string; value: string; set: (v: string) => void; options: string[]; names?: Record<string, string> }) => (
  <label className="block"><span className="text-sm text-soft">{label}</span><select className="line" value={value} onChange={(e) => set(e.target.value)}><option value="">Not set</option>{options.map((o) => <option key={o} value={o}>{names?.[o] || o}</option>)}</select></label>
)

function Tags({ label, hint, value, set, options }: { label: string; hint?: string; value: string[]; set: (v: string[]) => void; options?: string[] }) {
  const [word, setWord] = useState('')
  const add = (w: string) => { const t = w.trim(); if (t && !value.includes(t)) set([...value, t]); setWord('') }
  return (
    <div role="group" aria-label={label}>
      <p className="text-sm text-soft">{label}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {value.map((v) => <button key={v} type="button" className="chip min-h-9! bg-paper!" onClick={() => set(value.filter((x) => x !== v))} aria-label={`Remove ${v}`}>{v} <span aria-hidden className="text-soft">×</span></button>)}
        {options ? <select className="line w-44!" aria-label={`Add to ${label}`} value="" onChange={(e) => add(e.target.value)}><option value="">Add a country</option>{options.filter((o) => !value.includes(o)).map((o) => <option key={o}>{o}</option>)}</select>
          : <input className="line w-44!" placeholder="Add, then press Enter" aria-label={`Add to ${label}`} value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(word) } }} onBlur={() => add(word)} />}
      </div>
      {hint && <p className="mt-2 text-sm text-soft">{hint}</p>}
    </div>
  )
}

function Rows<T extends Record<string, string>>({ label, list, set, blank, fields }: { label: string; list: T[]; set: (v: T[]) => void; blank: T; fields: [keyof T & string, string][] }) {
  return (
    <div className="grid gap-6">
      {list.map((row, i) => (
        <div key={i} className="grid gap-3 border-l-2 border-line pl-4">
          <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {fields.map(([k, name]) => {
              const put = (v: string) => set(list.map((r, n) => (n === i ? { ...r, [k]: v } : r)))
              return k === 'description' ? <div key={k} className="sm:col-span-2"><Area label={name} value={row[k]} set={put} /></div> : <Line key={k} label={name} value={row[k]} set={put} />
            })}
          </div>
          <button type="button" className="btn-text -ml-2 justify-self-start" onClick={() => set(list.filter((_, n) => n !== i))}>Remove this {label}</button>
        </div>
      ))}
      <button type="button" className="btn justify-self-start" onClick={() => set([...list, { ...blank }])}>Add a {label}</button>
    </div>
  )
}

function DocRow({ d, load, say }: { d: Doc; load: () => void; say: (s: string) => void }) {
  const run = async (f: Promise<unknown>) => { try { await f; load() } catch (e) { say((e as Error).message) } }
  const about = [d.issuer, d.issued, d.kind === 'resume' && d.filename].filter(Boolean).join(', ')
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line pb-4">
      {d.mime.startsWith('image/') && <img src={`/api/documents/${d.id}`} alt="" className="h-12 w-16 rounded object-cover" />}
      <div className="min-w-0 basis-52 grow"><p className="font-semibold [overflow-wrap:anywhere]">{d.title}</p>{about && <p className="text-soft [overflow-wrap:anywhere]">{about}</p>}</div>
      {d.kind === 'resume' && (d.is_default ? <span className="rounded-full bg-sent-wash px-3 py-1 text-sm font-semibold text-sent">Used for applications</span> : <button className="btn-text" onClick={() => run(call(`documents/${d.id}`, 'PATCH', { isDefault: true }))}>Use this one</button>)}
      {d.filename && <a className="btn-text flex items-center" href={`/api/documents/${d.id}`} target="_blank" rel="noreferrer">Open</a>}
      {d.link && <a className="btn-text flex items-center" href={d.link} target="_blank" rel="noreferrer">Proof</a>}
      <button className="btn-text" onClick={() => { if (confirm(`Delete "${d.title}"?`)) void run(call(`documents/${d.id}`, 'DELETE')) }}>Delete</button>
    </div>
  )
}

function Upload({ kind, label, accept, load, say }: { kind: Doc['kind']; label: string; accept: string; load: () => void; say: (s: string) => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  async function send(form: FormData) {
    setBusy(true)
    form.set('kind', kind)
    try { await call('documents', 'POST', form); say(''); setOpen(false); load() } catch (e) { say((e as Error).message) } finally { setBusy(false) }
  }
  if (kind === 'resume') {
    return (
      <label className="btn relative justify-self-start has-focus-visible:outline-3 has-focus-visible:outline-fresh">{busy ? 'Uploading...' : label}
        <input type="file" accept={accept} className="absolute inset-0 cursor-pointer opacity-0" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; const d = new FormData(); d.set('file', f); void send(d); e.target.value = '' }} />
      </label>
    )
  }
  if (!open) return <button className="btn justify-self-start" onClick={() => setOpen(true)}>{label}</button>
  return (
    <form className="grid gap-5 rounded-lg bg-paper p-5" onSubmit={(e) => { e.preventDefault(); void send(new FormData(e.currentTarget)) }}>
      <Grid>
        {([['title', 'Certificate name'], ['issuer', 'Given by'], ['issued', 'Date'], ['link', 'Link to proof']] as const).map(([k, l]) => <label key={k} className="block"><span className="text-sm text-soft">{l}</span><input name={k} className="line" type={k === 'link' ? 'url' : 'text'} required={k === 'title'} /></label>)}
      </Grid>
      <input type="file" name="file" accept={accept} aria-label="Certificate file" className="file:btn file:mr-4" />
      <div className="flex gap-2"><button className="btn btn-main" disabled={busy}>{busy ? 'Saving...' : 'Save certificate'}</button><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  )
}
