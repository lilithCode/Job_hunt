'use client'
import { useState } from 'react'
import type { Settings } from '@/lib/types'
import { call, plural, since, useApi } from '../api'

type Source = { id: string; label: string; home: string; every?: number; companies?: number; checked_at?: number; found?: number; error?: string }
type Data = { settings: Omit<Settings, 'rapidApiKey' | 'search'>; hasKey: boolean; browser: string | null; sources: Source[] }

const NUMBERS = [
  ['dailyLimit', 'Applications per day', 'Up to 1,000. The rest wait until tomorrow.'],
  ['perCompany', 'Applications per company', 'Some companies reject people who send more than two.'],
  ['perCompanyDays', 'Days before applying to a company again', ''],
  ['parallel', 'Forms filled at the same time', 'Between 1 and 6. More uses more memory.'],
  ['gapSeconds', 'Seconds between applications to the same hiring system', 'Going too fast makes sites show a captcha.'],
] as const

export default function SettingsPage() {
  const { data, error, load, setData } = useApi<Data>('settings', 10_000)
  const [key, setKey] = useState('')
  const [note, setNote] = useState('')
  if (!data) return <p className="py-20 text-soft" role="status">{error || 'Loading...'}</p>
  const s = data.settings
  async function save(patch: Partial<Settings>) {
    setData((d) => d && { ...d, settings: { ...d.settings, ...patch } })
    try { await call('settings', 'PUT', patch); setNote('Saved'); await load() } catch (e) { setNote((e as Error).message) }
  }
  return (
    <>
      <div className="flex items-baseline justify-between pt-10"><h1 className="text-3xl font-semibold">Settings</h1><p role="status" className="text-soft">{note}</p></div>
      {!data.browser && <p role="alert" className="mt-5 rounded-xl bg-wait-wash px-5 py-3 text-wait">Chrome was not found, so the app can't fill forms. Install Google Chrome, then restart the app.</p>}

      <section className="mt-6 grid gap-6 rounded-xl bg-sheet p-5 sm:p-7">
        <h2 className="text-xl font-semibold">Applying</h2>
        {NUMBERS.map(([k, label, hint]) => (
          <label key={k} className="flex items-center justify-between gap-6"><span>{label}{hint && <span className="block text-sm text-soft">{hint}</span>}</span>
            <input key={s[k]} type="number" className="line w-20! shrink-0 text-right tabular-nums" defaultValue={s[k]} onBlur={(e) => { if (Number(e.target.value) !== s[k]) void save({ [k]: Number(e.target.value) }) }} /></label>
        ))}
        <Switch on={s.acceptTerms} set={(v) => save({ acceptTerms: v })} label="Agree to privacy notices for me" hint="Ticks required boxes like “I have read the privacy policy”. Any other promise is still left for you to answer." />
        <Switch on={s.sendCoverLetter} set={(v) => save({ sendCoverLetter: v })} label="Add my cover letter when there is a box for it" />
      </section>

      <section className="mt-6 rounded-xl bg-sheet p-5 sm:p-7">
        <h2 className="text-xl font-semibold">LinkedIn and Indeed jobs</h2>
        <p className="mt-1 max-w-prose text-soft">Both sites ban bots and restrict accounts that use them, so this app never logs in to them. With a free JSearch key it lists their jobs and applies on the company's own page when there is one.</p>
        <ol className="mt-4 list-decimal pl-5"><li>Open <a className="underline underline-offset-4" href="https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch" target="_blank" rel="noreferrer">JSearch on RapidAPI</a> and sign up.</li><li>Choose the free plan and copy your key.</li><li>Paste it here.</li></ol>
        <form className="mt-4 flex max-w-xl items-end gap-3" onSubmit={(e) => { e.preventDefault(); void save({ rapidApiKey: key }); setKey('') }}>
          <label className="grow"><span className="text-sm text-soft">{data.hasKey ? 'A key is saved. Paste a new one to replace it' : 'JSearch key'}</span><input className="line" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <button className="btn" disabled={!key.trim()}>Save key</button>
        </form>
        {data.hasKey && <button className="btn-text -ml-2" onClick={() => save({ rapidApiKey: '' })}>Remove the key</button>}
      </section>

      <section className="mt-6 rounded-xl bg-sheet p-5 sm:p-7">
        <h2 className="text-xl font-semibold">Job sources</h2>
        <p className="mt-1 max-w-prose text-soft">Checked again and again while the app is open. Some sites ask to be read only a few times a day.</p>
        <ul className="mt-4">{data.sources.map((x) => {
          const on = !s.offSources.includes(x.id), needsKey = x.id === 'jsearch' && !data.hasKey
          return (
            <li key={x.id} className="border-b border-line py-3 last:border-0">
              <Switch on={on && !needsKey} disabled={needsKey} set={(v) => save({ offSources: v ? s.offSources.filter((o) => o !== x.id) : [...s.offSources, x.id] })} label={x.label}
                hint={needsKey ? 'Needs a key, see above' : x.error || [x.companies && plural(x.companies, 'company page'), x.checked_at ? `read ${since(x.checked_at)}, ${plural(x.found || 0, 'job')}` : 'not read yet', x.every && `every ${x.every < 60 ? `${x.every} minutes` : plural(x.every / 60, 'hour')}`].filter(Boolean).join(', ')} warn={!!x.error} />
            </li>
          )
        })}</ul>
      </section>
    </>
  )
}

function Switch({ on, set, label, hint, disabled, warn }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string; disabled?: boolean; warn?: boolean }) {
  return (
    <label className="flex items-center justify-between gap-6"><span>{label}{hint && <span className={`block max-w-prose text-sm ${warn ? 'text-wait' : 'text-soft'}`}>{hint}</span>}</span>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} /></label>
  )
}
