import test from 'node:test'
import assert from 'node:assert/strict'
import { levelOf, minYears, regionFit } from '../src/lib/classify.ts'
import { boardsIn, isOffLimits, opensOutside, parseAtsUrl } from '../src/lib/ats.ts'
import { rolesOf } from '../src/lib/roles.ts'
import { countriesIn } from '../src/lib/countries.ts'
import { htmlToText } from '../src/lib/text.ts'

test('level from title', () => {
  for (const [t, want] of [['Software Engineering Intern', 'intern'], ['Junior React Developer', 'junior'], ['Graduate Software Engineer', 'junior'], ['Software Engineer', 'mid'],
    ['Sr. Backend Engineer', 'senior'], ['Desenvolvedor(a) Full Stack S\u00eanior', 'senior'], ['Desenvolvedora Python J\u00fanior', 'junior'],
    ['Estagi\u00e1rio de Desenvolvimento', 'intern'], ['Gerente de Projetos', 'senior'], ['Werkstudent Softwareentwicklung', 'intern'], ['Staff ML Engineer', 'senior'], ['Engineering Manager', 'senior'], ['Internal Tools Engineer', 'mid']]) assert.equal(levelOf(t), want, t)
})

test('years of experience', () => {
  assert.equal(minYears('You have 3+ years of experience with React.'), 3)
  assert.equal(minYears('2-4 years of professional experience. 5+ years experience is a plus'), 2)
  assert.equal(minYears('Founded 12 years ago, we have grown for the last 5 years.'), null)
  assert.equal(minYears('At least 1 year building web apps'), 1)
})

test('who can take the job', () => {
  const home = ['Pakistan', 'Asia', 'APAC']
  for (const [where, want] of [['Remote', 'unclear'], ['', 'unclear'], ['Worldwide', 'open'], ['Remote (Global)', 'open'], ['Anywhere in the World', 'open'], ['Anywhere in the US', 'closed'],
    ['Remote, APAC', 'open'], ['Lahore, Pakistan', 'open'], ['Remote, Netherlands', 'closed'], ['San Francisco', 'closed'], ['USA, Canada, Pakistan', 'open'], ['Home based - Worldwide', 'open']]) {
    assert.equal(regionFit(where, home), want, where)
  }
})

test('roles from title', () => {
  assert.ok(rolesOf('AI Engineer').includes('ai'))
  assert.deepEqual(rolesOf('AI Sales Manager'), [])
  assert.deepEqual(rolesOf('REACT Threat Analyst'), [])
  assert.ok(rolesOf('Full-Stack Developer (React)').includes('fullstack'))
  assert.ok(!rolesOf('React Native Developer').includes('frontend'))
})

test('hiring page links', () => {
  const id = '6ed76ce8-4156-4b60-b120-403538bd66cd'
  assert.equal(parseAtsUrl(`https://jobs.lever.co/acme/${id}?lever-source=x`)?.applyUrl, `https://jobs.lever.co/acme/${id}/apply`)
  assert.equal(parseAtsUrl(`https://jobs.ashbyhq.com/Acme/${id}`)?.applyUrl, `https://jobs.ashbyhq.com/Acme/${id}/application`)
  assert.equal(parseAtsUrl('https://boards.greenhouse.io/acme/jobs/123')?.applyUrl, 'https://job-boards.greenhouse.io/embed/job_app?for=acme&token=123')
  assert.equal(parseAtsUrl('https://boards.greenhouse.io/embed/job_app?token=9&for=acme')?.slug, 'acme')
  assert.equal(parseAtsUrl('https://www.linkedin.com/jobs/view/1'), null)
  assert.deepEqual(boardsIn('see https://jobs.ashbyhq.com/linear and https://boards.greenhouse.io/embed/job_board?for=acme').map((b) => b.slug), ['acme', 'linear'])
  assert.ok(isOffLimits('https://pk.linkedin.com/jobs') && isOffLimits('https://www.indeed.com/x') && !isOffLimits('https://notlinkedin.example/'))
})

test('countries in text', () => {
  assert.deepEqual(countriesIn('Are you able to work in the US?'), ['United States'])
  assert.deepEqual(countriesIn('Tell us about yourself'), [])
  assert.deepEqual(countriesIn('Lahore'), ['Pakistan'])
})

test('html becomes plain text', () => assert.equal(htmlToText('&lt;p&gt;Hi &amp;amp; bye&lt;/p&gt;&lt;ul&gt;&lt;li&gt;One&lt;/li&gt;&lt;/ul&gt;'), 'Hi & bye\n\n• One'))

test('on a server every job opens in your own browser', () => {
  const link = 'https://jobs.lever.co/acme/1'
  assert.equal(opensOutside(link), false)
  assert.equal(opensOutside('https://himalayas.app/jobs/1'), true)
  process.env.JOB_HUNT_SERVER = '1'
  try { assert.equal(opensOutside(link), true) } finally { delete process.env.JOB_HUNT_SERVER }
})
