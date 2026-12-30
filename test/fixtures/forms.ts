// Small copies of the real application forms. They only ever post to the local test server
const SCRIPT = `
const missing = () => [...document.querySelectorAll('[required],[aria-required=true]')].filter(e => {
  if (e.type === 'radio' || e.type === 'checkbox') return ![...document.querySelectorAll('input')].some(x => x.name === e.name && x.checked)
  if (e.type === 'file') return !e.files.length
  if (e.getAttribute('role') === 'combobox') return !e.dataset.value
  return 'value' in e && !e.value
})
async function send() {
  const bad = missing(); bad.forEach(e => e.setAttribute('aria-invalid', 'true')); if (bad.length) return
  const data = {}
  for (const e of document.querySelectorAll('input,select,textarea')) {
    const k = e.name || e.id; if (!k) continue
    if (e.type === 'file') data[k] = [...e.files].map(f => f.name).join()
    else if (e.type === 'radio' || e.type === 'checkbox') { if (e.checked) data[k] = [...(data[k] ? [data[k]] : []), e.dataset.label || e.value].join('; ') }
    else data[k] = e.dataset.value || e.value
  }
  document.querySelectorAll('[data-picked]').forEach(b => { data[b.dataset.field] = b.dataset.picked })
  await fetch('/submit?form=' + document.body.dataset.form, { method: 'POST', body: JSON.stringify(data) })
  if (document.body.dataset.after === 'captcha') document.body.insertAdjacentHTML('beforeend', '<iframe src="/hcaptcha-puzzle" style="width:320px;height:420px;position:fixed;top:0;left:0"></iframe>')
  else if (document.body.dataset.after === 'nothing') {}
  else document.querySelector('main').innerHTML = '<h1>Thank you for applying.</h1><p>Your application has been received.</p>'
}
// a dropdown like the ones Greenhouse uses: options only exist while it is open
document.querySelectorAll('[role=combobox]').forEach(i => {
  const all = JSON.parse(i.dataset.options), lazy = 'lazy' in i.dataset
  const close = () => i.parentElement.querySelector('[role=listbox]')?.remove()
  const open = () => {
    close(); if (lazy && !i.value) return
    const l = document.createElement('div'); l.setAttribute('role', 'listbox')
    all.filter(o => o.toLowerCase().includes(i.value.toLowerCase())).forEach(o => {
      const d = document.createElement('div'); d.setAttribute('role', 'option'); d.textContent = o
      d.onclick = () => { i.dataset.value = o; i.value = ''; close(); i.dispatchEvent(new CustomEvent('picked', { bubbles: true })) }; l.append(d)
    })
    i.parentElement.append(l)
  }
  i.onclick = open; i.oninput = () => lazy ? setTimeout(open, 300) : open(); i.onkeydown = e => { if (e.key === 'Escape') close() }
})
document.querySelectorAll('[data-send]').forEach(b => b.onclick = e => { e.preventDefault(); send() })
document.querySelectorAll('.yesno button').forEach(b => b.onclick = () => { b.parentElement.dataset.picked = b.textContent })
`
const page = (name: string, body: string, attrs = '') =>
  `<!doctype html><title>${name}</title><body data-form="${name}" ${attrs}><main>${body}</main><script>${SCRIPT}</script></body>`

// greys out the page until it is answered, like the one on Workable
const backdrop = '<div data-ui="backdrop" style="position:fixed;inset:0;z-index:9"></div>'
const cookies = `<div>${backdrop}<div role="dialog" style="position:fixed;bottom:0;z-index:10"><button data-ui="cookie-consent-decline" onclick="this.parentElement.parentElement.remove()">Decline all</button></div></div>`

const combo = (id: string, label: string, options: string[], required = true, lazy = false) =>
  `<div><label id="${id}-label" for="${id}">${label}${required ? '<span aria-hidden="true">*</span>' : ''}</label><div><input id="${id}" role="combobox" type="text" aria-autocomplete="list" aria-labelledby="${id}-label" aria-required="${required}" ${lazy ? 'data-lazy' : ''} data-options='${JSON.stringify(options)}'><input required tabindex="-1" aria-hidden="true" style="opacity:0" value="x"></div></div>`
const text = (id: string, label: string, required = true, type = 'text') =>
  `<div><label id="${id}-label" for="${id}">${label}${required ? '<span>*</span>' : ''}</label><input id="${id}" type="${type}" aria-label="${label}" aria-required="${required}"></div>`

const greenhouseBody = (extra = '') => `<form id="application-form">
  ${text('first_name', 'First Name')}${text('last_name', 'Last Name')}${text('preferred_name', 'Preferred First Name', false)}${text('email', 'Email')}
  <fieldset><legend>Phone</legend>${combo('country', 'Country', ['India +91', 'Pakistan +92', 'United States +1'])}${text('phone', 'Phone', true, 'tel')}</fieldset>
  ${combo('candidate-location', 'Location (City)', ['Lahore, Punjab, Pakistan', 'Lahore, Virginia, United States', 'London, England'], true, true)}
  <div><label for="resume">Attach</label><div role="group" aria-labelledby="up"><div id="up">Resume/CV<span>*</span></div><input id="resume" type="file" aria-labelledby="up" aria-required="true" style="position:absolute;width:1px;height:1px;opacity:0"><button type="button">Attach</button></div></div>
  ${text('question_1', 'LinkedIn Profile', false)}
  ${combo('question_2', 'Are you legally authorized to work in Germany?', ['Yes', 'No'])}
  ${combo('question_3', 'Will you now or in the future require visa sponsorship?', ['Yes', 'No'])}
  ${combo('question_4', 'Have you previously worked at Acme?', ['Yes', 'No'])}
  ${combo('gender', 'Gender', ['Male', 'Female', 'Decline To Self Identify'], false)}
  ${extra}<button type="submit" data-send>Submit application</button></form>`

const leverQ = (label: string, field: string, required = true) =>
  `<li class="application-question"><div class="application-label">${label}${required ? '<span class="required">✱</span>' : ''}</div><div class="application-field">${field}</div></li>`

export const FORMS: Record<string, string> = {
  greenhouse: page('greenhouse', greenhouseBody()),
  unknown: page('unknown', greenhouseBody(text('question_9', 'What is your favourite sorting algorithm and why?'))),
  captcha: page('captcha', greenhouseBody(), 'data-after="captcha"'),
  silent: page('silent', greenhouseBody(), 'data-after="nothing"'),
  // a new required question shows up after an answer is picked
  followup: page('followup', greenhouseBody('<div id="more"></div>') + `<script>document.addEventListener('picked', e => { if (e.target.id === 'question_4') document.getElementById('more').innerHTML = '<label for="q5">Which team would you join?*</label><input id="q5" required>' })</script>`),
  // the new question only shows up once the site has saved the answer
  saving: page('saving', greenhouseBody('<div id="more"></div>') + `<script>document.addEventListener('picked', e => { if (e.target.id === 'question_4') setTimeout(async () => { await fetch('/slow'); document.getElementById('more').innerHTML = '<label for="q6">How many hours per week?*</label><input id="q6" required>' }, 600) })</script>`),
  lever: page('lever', `<form id="application-form"><ul>
    <li class="application-question resume"><label><div class="application-label">Resume/CV <span class="required">✱</span></div><div class="application-field"><a href="#">ATTACH RESUME/CV<input name="resume" type="file" required style="position:absolute;opacity:0"></a><span>Couldn't auto-read resume.</span></div></label></li>
    ${leverQ('Full name', '<input name="name" required>')}${leverQ('Email', '<input name="email" type="email" required>')}${leverQ('Current location', '<input name="location" required>')}
    ${leverQ('Current company', '<input name="org">', false)}${leverQ('LinkedIn URL', '<input name="urls[LinkedIn]">', false)}${leverQ('GitHub URL', '<input name="urls[GitHub]">', false)}${leverQ('Portfolio URL', '<input name="urls[Portfolio]">', false)}
    ${leverQ('Language Skill(s) (Check all that apply)', ['English (ENG)', 'Spanish (SPA)', 'Urdu (URD)'].map((x) => `<label><input type="checkbox" name="langs" value="${x}" required><span>${x}</span></label>`).join(''))}
    ${leverQ('Are you currently based in Germany?', ['Yes', 'No'].map((x) => `<label><input type="radio" name="based" value="${x}" required><span>${x}</span></label>`).join(''))}
    ${leverQ('How did you hear about this job?', '<select name="source" required><option value="">Select...</option><option value="a">LinkedIn</option><option value="b">Job board</option><option value="c">Other</option></select>')}
    </ul><button type="button" data-send>Submit application</button></form>`),
  ashby: page('ashby', `<div id="form"><div class="ashby-application-form-autofill-input-root"><input type="file"><h3>Autofill from resume</h3></div>
    <div class="ashby-application-form-container">
    <div data-field-path="n"><label class="_heading _required" for="_systemfield_name">Name</label><input id="_systemfield_name" name="_systemfield_name" required></div>
    <div data-field-path="e"><label class="_heading _required" for="_systemfield_email">Email</label><input id="_systemfield_email" name="_systemfield_email" type="email" required></div>
    <div data-field-path="l"><label class="_heading _required" for="loc">Location</label><div class="_description"><p>Country you're currently residing in</p></div><div><input name="loc" role="combobox" aria-autocomplete="list" data-lazy required data-options='["Palau","Pakistan","Panama"]'></div></div>
    <div data-field-path="r"><label class="_heading _required" for="_systemfield_resume">Resume</label><div><input type="file" id="_systemfield_resume" name="_systemfield_resume" required style="position:absolute;width:1px;height:1px"><button>Upload File</button></div></div>
    <div data-field-path="h"><fieldset><label class="_heading _required">How did you hear about us?</label>${["I'm a user", 'News article', 'Job board'].map((x, i) => `<div><span><input type="radio" id="h${i}" name="hear" data-label="${x}" style="opacity:0"></span><label for="h${i}">${x}</label></div>`).join('')}</fieldset></div>
    <div data-field-path="y"><label class="_heading _required">Are you authorized to work in Pakistan?</label><div class="yesno" data-field="auth"><button>Yes</button><button>No</button><input type="checkbox" tabindex="-1" style="display:none"></div></div>
    </div><button data-send><span>Submit Application</span></button></div>`),
  workable: page('workable', `<form data-ui="application-form"><div data-ui="autofill-button"><input type="file"></div>
    <label><span><strong>*</strong></span><span id="fl"><strong>First name</strong></span><input name="firstname" aria-labelledby="fl" aria-required="true" required></label>
    <label><span><strong>*</strong></span><span id="ll"><strong>Last name</strong></span><input name="lastname" aria-labelledby="ll" aria-required="true" required></label>
    <label><span><strong>*</strong></span><span id="el"><strong>Email</strong></span><input name="email" type="email" aria-labelledby="el" aria-required="true" required></label>
    <label><span id="rl">Resume</span><input name="resume" type="file" aria-labelledby="rl" required></label>
    <div><span id="ql">Will you require sponsorship to work in Pakistan?</span><div role="radiogroup" aria-labelledby="ql" aria-required="true">${['YES', 'NO'].map((x) => `<div role="radio" aria-checked="false"><label><input type="radio" name="CA_1" tabindex="-1" aria-hidden="true" aria-labelledby="o${x}" data-label="${x}"><span id="o${x}">${x}</span></label></div>`).join('')}</div></div>
    <label><div role="checkbox"><input type="checkbox" name="privacy" required tabindex="-1" aria-hidden="true"></div><span>I consent to the processing of my personal data, as described in the Privacy Notice.</span></label>
    <button type="submit" data-send>Submit application</button></form>${cookies}`),
  covered: page('covered', `<form id="application-form">${text('first_name', 'First Name')}${text('last_name', 'Last Name')}${text('email', 'Email')}${text('phone', 'Phone', true, 'tel')}<button type="submit" data-send>Submit application</button></form>${backdrop}`),
  closed: '<!doctype html><title>Gone</title><h1>This job is no longer available</h1>',
}
