import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-hunt-track-'))
process.env.JOB_HUNT_DATA = dir
const { addPerson } = await import('../src/lib/accounts.ts'), D = await import('../src/lib/db.ts'), T = await import('../src/lib/track.ts')
const { news, subscribe } = await import('../src/lib/alerts.ts'), { saveJobs } = await import('../src/lib/sources/index.ts'), M = await import('../src/lib/mail.ts')
after(() => fs.rmSync(dir, { recursive: true, force: true }))

const HOUR = 3_600_000, now = Date.now(), sentAt = now - 48 * HOUR
const JOBS: [string, string, string?][] = [
  ['Toastly', 'Software Engineer II, Backend'], ['Q4x Inc.', 'Software Engineer, Embedded Systems (AI Task Creation)'], ['Q4x Inc.', 'Software Engineer, Aerospace (AI Task Creation)'],
  ['Clario', 'Research Engineer, AI Evals'], ['Clario', 'Product Engineer, Healthcare Operations'], ['Clario', 'AI Researcher / Engineer'],
  ['Silver', 'Forward Deployed Engineer'], ['HeyOla AI AG', 'Founder Associate Intern'], ['Northwind', 'Data Analyst', 'needs_you'], ['Northwind', 'Data Engineer', 'needs_answers'],
]
saveJobs(JOBS.map(([company, title], i) => ({ source: 'lever', sourceId: `x/${i}`, title, company, location: 'Remote', remote: true, url: `https://jobs.lever.co/x/${i}`, ats: 'lever', postedAt: now })))
const ids = JOBS.map(([company, title]) => D.get<{ id: number }>('select id from jobs where company = ? and title = ?', company, title)!.id)
const person = (email: string) => {
  const id = addPerson(email)
  D.asPerson(id, () => JOBS.forEach(([, , status], i) => D.run('insert into applications (id, job_id, status, created_at, updated_at, applied_at) values (?, ?, ?, ?, ?, ?)', i + 1, ids[i], status || 'applied', sentAt + i * HOUR, sentAt, status ? null : sentAt + i * HOUR)))
  return id
}
let n = 0
const mail = (from: string, name: string, subject: string, text: string, at = now - HOUR) => ({ id: `<${n++}@x>`, from, name, subject, text, at })
const NO = 'We have carefully reviewed your resume. After thorough consideration, we regret to inform you that we will not be moving forward with your application at this time. We are unable to provide additional feedback.'
const stage = (id: number) => T.tracking().list.find((r) => r.id === id)?.stage

test('emails are read the right way', () => {
  const kind = (subject: string, text = '') => T.readKind({ subject, text })?.kind ?? null
  assert.equal(kind('Your application', NO), 'rejected')
  for (const t of ['Thank you for your interest. We’ve decided to move forward with other candidates.', 'Unfortunately, you have not been selected for this role.', 'We will not be proceeding with your candidacy, but if you see another role please apply.',
    'We have chosen to proceed with candidates whose experience is a closer match.', 'The position has been filled.', 'Leider können wir dich für diese Stelle nicht berücksichtigen.']) assert.equal(kind('Update', t), 'rejected', t)
  for (const t of ['Thanks for applying! If there is a match, we will reach out to schedule an interview.', 'We have received your application. If you are not selected, we will keep your resume on file.',
    'Thank you for your application. Our team will review it and we will contact selected candidates to arrange a call.', 'Vielen Danke für deine Bewerbung.']) assert.equal(kind('Hello', t), 'received', t)
  for (const t of ['We would love to speak with you about the role.', 'Please book a 30 minute call with our recruiter.', 'Pick a slot: https://calendly.com/acme/intro']) assert.equal(kind('Hello', `Thanks for applying. ${t}`), 'interview', t)
  assert.equal(kind('Reminder: Verify your account to finalise your application'), 'todo')
  assert.equal(kind('Next step', 'Please complete the online assessment by Friday.'), 'todo')
  assert.equal(kind('Good news', 'We are delighted to offer you the position.'), 'offer')
  assert.equal(kind('Security code for your application to Toastly', 'Copy and paste this code into the security code field on your application: 12345678'), null)
  assert.equal(kind('Your videos last week: 11 views', '16 min watched.'), null)
})

test('an email lands on the right application', () => {
  D.asPerson(person('a@example.com'), () => {
    T.saveMail(mail('no-reply@toastly.com', 'no-reply', 'Thanks for applying to Toastly!', 'Thanks for your interest.', sentAt + HOUR))
    assert.equal(stage(1), 'received')
    T.saveMail(mail('no-reply@ashbyhq.com', 'no-reply', 'Update on your Software Engineer II, Backend application with Toastly', NO))
    assert.equal(stage(1), 'rejected')
    // four jobs at one company, only the named one changes
    T.saveMail(mail('no-reply@ashbyhq.com', 'Q4x Inc. Hiring Team', 'Q4x - We reviewed your application for Software Engineer, Embedded Systems (AI Task Creation)', NO))
    assert.deepEqual([stage(2), stage(3)], ['rejected', 'applied'])
    // one email about two jobs
    T.saveMail(mail('jobs@clario.ai', 'Clario', 'Update on your Research Engineer and Product Engineer applications', 'Hey, we will not be moving forward with either application.'))
    assert.deepEqual([stage(4), stage(5), stage(6)], ['rejected', 'rejected', 'applied'])
    T.saveMail(mail('noreply@join.example', 'noreply', 'Reminder: Verify your account to finalise your application to HeyOla AI AG', ''))
    assert.equal(stage(8), 'todo')
    // a normal word that is also a company name
    assert.equal(T.saveMail(mail('shop@jewels.example', 'Jewels', 'Your order', 'Your silver ring application was received.')), 0)
    assert.equal(stage(7), 'applied')
    assert.equal(T.saveMail(mail('no-reply@toastly.com', 'Toastly', 'Thanks for applying to Toastly!', '', sentAt - 5 * HOUR)), 0, 'from before the application')
    assert.equal(T.saveMail(mail('x@other.example', 'Other', 'Thanks for applying to Other', NO)), 0, 'a company that is not in the list')
  })
})

test('when the job is not clear, the person decides', () => {
  D.asPerson(person('b@example.com'), () => {
    T.saveMail(mail('jobs@clario.ai', 'Clario', 'Your application to Clario', NO))
    assert.deepEqual([stage(4), stage(5), stage(6)], ['applied', 'applied', 'applied'])
    const [u] = T.tracking().unsure
    assert.deepEqual(u.choices.map((c) => c.id).sort(), [4, 5, 6])
    T.placeMail(u.id, 6)
    assert.equal(stage(6), 'rejected')
    assert.equal(T.tracking().unsure.length, 0)
    T.placeMail(u.id, null)
    assert.equal(stage(6), 'applied')
    // the same email read again stays ignored
    T.saveMail({ ...mail('jobs@clario.ai', 'Clario', 'Your application to Clario', NO), id: D.get<{ m: string }>('select mail_id m from events where id = ?', u.id)!.m })
    assert.equal(T.tracking().unsure.length, 0)
  })
})

test('a receipt marks a job as sent, but only when it names that job', () => {
  D.asPerson(person('c@example.com'), () => {
    const status = (id: number) => D.get<{ status: string }>('select status from applications where id = ?', id)!.status
    T.saveMail(mail('jobs@northwind.example', 'Northwind', 'Thanks for applying to Northwind', 'We have received your application.'))
    assert.deepEqual([status(9), status(10)], ['needs_you', 'needs_answers'])
    T.saveMail(mail('jobs@northwind.example', 'Northwind', 'Thanks for applying: Data Analyst', 'We have received your application.'))
    assert.deepEqual([status(9), status(10)], ['applied', 'needs_answers'])
  })
})

test('a change by hand counts until a newer email comes', () => {
  const at = (kind: string, t: number, mail_id: string | null = 'm') => ({ kind, at: t, mail_id }) as Parameters<typeof T.stageOf>[0][number]
  assert.equal(T.stageOf([]), 'applied')
  assert.equal(T.stageOf([at('rejected', 2), at('received', 3)]), 'rejected')
  assert.equal(T.stageOf([at('todo', 1), at('received', 2)]), 'received')
  assert.equal(T.stageOf([at('rejected', 1), at('applied', 2, null)]), 'applied')
  assert.equal(T.stageOf([at('interview', 1, null), at('rejected', 2)]), 'rejected')
})

test('answers from companies are told as alerts, old ones are not', () => {
  D.asPerson(person('d@example.com'), () => {
    subscribe({ endpoint: 'https://fcm.googleapis.com/fcm/send/d', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } })
    news()
    T.saveMail(mail('no-reply@toastly.com', 'Toastly', 'Your Toastly application', NO))
    T.saveMail(mail('a@silver.example', 'Silver', 'Forward Deployed Engineer at Silver', 'We would love to speak with you.'))
    T.saveMail(mail('no-reply@ashbyhq.com', 'Q4x', 'Q4x: Software Engineer, Aerospace (AI Task Creation)', NO, now - 47 * HOUR + 60_000))
    const out = news(Date.now() + 60_000).filter((a) => a.url === '/tracking')
    assert.deepEqual(out.map((a) => a.title), ['A company wants to talk to you', '2 companies said no'])
    assert.equal(news(Date.now() + 120_000).filter((a) => a.url === '/tracking').length, 0)
  })
})

// a very small mail server that writes down every command
function gmail(pass: string, mails: { uid: number; raw: string; at: number }[]) {
  const said: string[] = []
  const server = net.createServer((s) => {
    const w = (x: string) => s.write(x)
    let buf = ''
    s.on('error', () => {}); w('* OK ready\r\n')
    s.on('data', (d) => {
      buf += d.toString('latin1')
      for (let i; (i = buf.indexOf('\r\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2)
        const [tag, cmd = '', ...rest] = line.split(' '), args = rest.join(' '), name = cmd.toUpperCase() === 'UID' ? `UID ${rest[0].toUpperCase()}` : cmd.toUpperCase()
        said.push(/LOGIN|AUTH/.test(name) ? name : `${name} ${args}`.trim())
        const ok = (x = '') => w(`${x}${tag} OK done\r\n`)
        if (name === 'CAPABILITY') ok('* CAPABILITY IMAP4rev1 X-GM-EXT-1 SPECIAL-USE\r\n')
        else if (name === 'LOGIN') args.includes(pass) ? ok() : w(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`)
        else if (name === 'LIST') ok(args.endsWith('""') ? '* LIST (\\Noselect) "/" "/"\r\n' : '* LIST (\\HasNoChildren) "/" "INBOX"\r\n* LIST (\\All \\HasNoChildren) "/" "[Gmail]/Alle Nachrichten"\r\n')
        else if (name === 'EXAMINE') w(`* ${mails.length} EXISTS\r\n* OK [UIDVALIDITY 7] ok\r\n* OK [UIDNEXT 99] ok\r\n${tag} OK [READ-ONLY] done\r\n`)
        // like the real one, "9:*" always gives at least the newest email
        else if (name === 'UID SEARCH') { const from = Number(args.match(/(\d+):\*/)?.[1] || 1); const hit = mails.filter((m) => m.uid >= from); ok(`* SEARCH ${(hit.length ? hit : mails.slice(-1)).map((m) => m.uid).join(' ')}\r\n`) }
        else if (name === 'UID FETCH') {
          const want = rest[1].split(',').flatMap((r) => { const [a, b = a] = r.split(':').map(Number); return Array.from({ length: b - a + 1 }, (_, k) => a + k) })
          for (const [k, m] of mails.entries()) if (want.includes(m.uid)) w(`* ${k + 1} FETCH (UID ${m.uid} INTERNALDATE "${new Date(m.at).toUTCString().replace(/^\w+, (\d+) (\w+) (\d+) ([\d:]+) GMT$/, '$1-$2-$3 $4 +0000')}" BODY[]<0> {${Buffer.byteLength(m.raw)}}\r\n${m.raw})\r\n`)
          ok()
        } else if (name === 'LOGOUT') { w(`* BYE\r\n${tag} OK bye\r\n`); s.end() } else ok()
      }
    })
  })
  return new Promise<{ said: string[]; close: () => void }>((r) => server.listen(0, '127.0.0.1', () => { process.env.JOB_HUNT_IMAP_TEST = `127.0.0.1:${(server.address() as net.AddressInfo).port}`; r({ said, close: () => server.close() }) }))
}

test('Gmail is only read, once per email, and the password is not saved as text', { timeout: 30_000 }, async () => {
  const pass = 'abcdabcdabcdabcd', raw = (subject: string, body: string, type = 'text/plain') => `From: Toastly <no-reply@toastly.com>\r\nSubject: ${subject}\r\nMessage-ID: <${subject.length}@toastly.com>\r\nContent-Type: ${type}; charset=utf-8\r\n\r\n${body}\r\n`
  const mails = [{ uid: 5, raw: raw('Thanks for applying to Toastly!', 'Thanks for your interest.'), at: now - 40 * HOUR }, { uid: 8, raw: raw('Your Toastly application', `<p>Hi,</p><p>${NO}</p>`, 'text/html'), at: now - HOUR }]
  const box = await gmail(pass, mails), me = person('e@example.com')
  try {
    await D.asPerson(me, async () => {
      await assert.rejects(M.connect('me@gmail.com', 'my normal password'), /16 letter app password/)
      await assert.rejects(M.connect('me@gmail.com', 'zzzz zzzz zzzz zzzz'), /16 letter app password/)
      assert.equal(M.mailState().connected, false)
      await M.connect('me@gmail.com', 'abcd abcd abcd abcd')
      await M.readMail()
      assert.equal(M.mailState().error, '')
      assert.equal(stage(1), 'rejected')
      assert.equal(T.tracking().list.find((r) => r.id === 1)!.events.length, 2)
      await M.readMail()
      assert.equal(box.said.filter((c) => c.startsWith('UID FETCH')).length, 1, 'read once')
      assert.ok(!fs.readFileSync(path.join(dir, 'people', me, 'private.db')).includes(pass) && !D.get<{ value: string }>(`select value from kv where key = 'mail'`)!.value.includes(pass))
      assert.equal(fs.statSync(path.join(dir, 'secret.key')).mode & 0o777, 0o600)
    })
    assert.ok(box.said.some((c) => c.startsWith('EXAMINE') && c.includes('Alle Nachrichten')), box.said.join('\n'))
    assert.ok(box.said.some((c) => c.includes('X-GM-RAW')))
    assert.ok(!box.said.some((c) => /^(UID )?(SELECT|STORE|COPY|MOVE|EXPUNGE|APPEND|DELETE)/.test(c)), box.said.join('\n'))
    // someone else's saved password can't be opened, and a wrong one is not tried again and again
    const other = person('f@example.com')
    const saved = D.asPerson(me, () => D.readKv<{ secret: string }>('mail'))
    await D.asPerson(other, async () => { D.writeKv('mail', saved); await M.readMail(); assert.deepEqual([M.mailState().stopped, M.mailState().reading], [true, false]) })
    box.close()
    const changed = await gmail('nopenopenopenope', [])
    await D.asPerson(me, async () => { await M.readMail(); assert.equal(M.mailState().stopped, true); const tries = changed.said.length; await M.readMail(); assert.equal(changed.said.length, tries); M.disconnect(); assert.equal(M.mailState().connected, false) })
    changed.close()
  } finally { box.close(); delete process.env.JOB_HUNT_IMAP_TEST }
})
