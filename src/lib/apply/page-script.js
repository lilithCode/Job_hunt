// Runs inside the application page. Finds every question and describes it.
(() => {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const text = (n) => {
    if (!n) return ''
    const c = n.cloneNode(true)
    c.querySelectorAll('script,style,svg,select,textarea,button,[role=listbox],[role=alert],.error-message,.error').forEach((x) => x.remove())
    return clean(c.textContent)
  }
  const shown = (el) => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 1 && r.height > 1 && r.right > 0
  }
  // file and choice inputs are often hidden behind a styled label
  const near = (el) => { for (let n = el, i = 0; n && i < 4; n = n.parentElement, i++) if (shown(n)) return true; return false }

  function findRoot() {
    const score = (n) => n.querySelectorAll('input:not([type=hidden]),select,textarea').length + (n.querySelector('input[type=file]') ? 20 : 0)
    const real = (n) => n.querySelector('input[type=file]') || (n.querySelector('input[type=email],input[name*=email i],input[id*=email i]') && score(n) > 3)
    const ashby = document.querySelector('.ashby-application-form-container')
    if (ashby) return ashby.parentElement
    const form = [...document.forms].filter(real).sort((a, b) => score(b) - score(a))[0]
    return form || (real(document.body) ? document.body : null)
  }

  const byIds = (ids) => clean((ids || '').split(/\s+/).map((i) => text(document.getElementById(i))).join(' '))

  // a lone "Yes" box only makes sense with the question above it
  const tickLabel = (el) => {
    const own = optionLabel(el)
    return own.length > 12 ? own : clean(`${labelFor(el) === own ? above(el.closest('label') || el) : labelFor(el)} ${own}`)
  }
  const fileLabel = (el) => {
    const box = el.closest('[role=group]')
    const l = (box && byIds(box.getAttribute('aria-labelledby'))) || labelFor(el)
    return l.replace(/\b(attach|upload|drop|choose file|accepted file|couldn|analyzing).*$/i, '') || 'file'
  }

  function labelFor(el) {
    const own = el.closest('.application-question')?.querySelector('.application-label')
    if (own) return text(own)
    const entry = el.closest('[data-field-path]')?.querySelector('label, legend')
    if (entry) return text(entry)
    if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (text(l)) return text(l) }
    const ids = byIds(el.getAttribute('aria-labelledby'))
    if (ids) return ids
    if (el.labels?.length && text(el.labels[0])) return text(el.labels[0])
    if (clean(el.getAttribute('aria-label'))) return clean(el.getAttribute('aria-label'))
    return above(el) || clean(el.placeholder) || clean(el.name)
  }

  // the closest text that sits before the field
  function above(el) {
    for (let n = el, i = 0; n && i < 5; n = n.parentElement, i++) {
      for (let s = n.previousElementSibling; s; s = s.previousElementSibling) {
        if (s.querySelector('input:not([type=hidden]),select,textarea')) break
        const t = text(s)
        if (t && t.length < 400) return t
      }
    }
    return ''
  }

  function groupLabel(inputs) {
    const el = inputs[0]
    const lever = el.closest('.application-question')?.querySelector('.application-label')
    if (lever) return text(lever)
    const entry = el.closest('[data-field-path]')
    if (entry) { const l = entry.querySelector('label, legend'); if (l) return text(l) }
    const box = el.closest('[role=radiogroup],[role=group],fieldset')
    if (box) {
      const t = byIds(box.getAttribute('aria-labelledby')) || text(box.querySelector('legend')) || clean(box.getAttribute('aria-label'))
      if (t) return t
    }
    let n = el.parentElement
    while (n && !inputs.every((i) => n.contains(i))) n = n.parentElement
    return above(n || el)
  }

  function optionLabel(el) {
    const l = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
    return text(l) || text(el.closest('label')) || byIds(el.getAttribute('aria-labelledby')) || clean(el.getAttribute('aria-label')) || clean(el.value)
  }

  const starred = (el, label) =>
    el.required || el.getAttribute('aria-required') === 'true' || /[*✱]/.test(label) ||
    !!el.closest('[role=radiogroup][aria-required=true],[role=group][aria-required=true]') ||
    /required/i.test(el.closest('[data-field-path]')?.querySelector('label, legend')?.className || '') ||
    !!el.closest('.application-question')?.querySelector('.application-label .required')

  const hintFor = (el) => {
    const d = byIds(el.getAttribute('aria-describedby')?.split(/\s+/).filter((i) => /descr|hint/i.test(i)).join(' '))
    return (d || text(el.closest('[data-field-path]')?.querySelector('[class*=description]'))).slice(0, 400)
  }

  let next = 1
  const tag = (el) => el.getAttribute('data-jh') || (el.setAttribute('data-jh', String(next)), String(next++))

  function scan() {
    const root = findRoot()
    if (!root) return null
    const fields = [], done = new Set()
    const add = (el, type, label, options = []) => {
      const l = clean(label).slice(0, 600)
      fields.push({ id: tag(el), type, label: l, hint: hintFor(el), options: options.map((o) => clean(o).slice(0, 200)), required: starred(el, l), name: el.name || el.id || '' })
    }
    // Yes / No drawn as two buttons
    for (const box of root.querySelectorAll('[data-field-path]')) {
      const b = [...box.querySelectorAll('button')].filter((x) => /^(yes|no)$/i.test(clean(x.textContent)))
      if (b.length !== 2) continue
      box.querySelectorAll('input').forEach((i) => done.add(i))
      add(box, 'yesno', text(box.querySelector('label, legend')), b.map((x) => x.textContent))
      fields[fields.length - 1].required = /required/i.test(box.querySelector('label, legend')?.className || '') || !!box.querySelector('input[required]')
    }
    for (const el of root.querySelectorAll('input,select,textarea')) {
      const t = (el.type || '').toLowerCase()
      if (done.has(el) || el.disabled || ['hidden', 'submit', 'button', 'image', 'reset', 'search', 'password'].includes(t)) continue
      if (t === 'file') {
        if (el.closest('[class*=autofill i],[data-ui*=autofill i]') || !near(el)) continue
        add(el, 'file', fileLabel(el))
        continue
      }
      if (t === 'radio' || t === 'checkbox') {
        if (!near(el)) continue
        const entry = el.closest('[data-field-path],fieldset')
        const group = [...root.querySelectorAll(`input[type=${t}]`)].filter((x) =>
          (el.name && x.name === el.name) || (t === 'checkbox' && entry && entry.contains(x) && x.closest('[data-field-path],fieldset') === entry))
        group.forEach((x) => done.add(x))
        if (t === 'checkbox' && group.length < 2) add(el, 'checkbox', tickLabel(el))
        else {
          add(el, t === 'radio' ? 'radio' : 'checks', groupLabel(group), group.map(optionLabel))
          const f = fields[fields.length - 1]
          f.ids = group.map(tag)
          f.required = f.required || group.some((x) => x.required)
        }
        continue
      }
      if (!shown(el) || el.getAttribute('aria-hidden') === 'true') continue
      if (el.tagName === 'SELECT') {
        add(el, 'select', labelFor(el), [...el.options].filter((o) => o.value && !o.disabled).map((o) => o.textContent))
      } else if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list') {
        add(el, 'combo', labelFor(el))
      } else {
        add(el, el.tagName === 'TEXTAREA' ? 'textarea' : ['email', 'tel', 'url', 'number', 'date'].includes(t) ? t : 'text', labelFor(el))
      }
    }
    return fields
  }

  const errors = () => [...document.querySelectorAll('[aria-invalid=true],[role=alert],.error-message,[class*=error i]')]
    .filter(shown).map((e) => (e.getAttribute('aria-invalid') === 'true' ? labelFor(e) : text(e))).filter((t) => t && t.length < 200).slice(0, 6)

  const submitButton = () => {
    const root = findRoot()?.parentElement || document.body
    const b = [...root.querySelectorAll('button,input[type=submit],[role=button]')].filter(shown)
    const name = (x) => clean(x.textContent || x.value)
    const hit = b.find((x) => /^(submit|send)( my| your)? application$/i.test(name(x))) || b.find((x) => /^(submit|apply|apply now|send|send application)$/i.test(name(x)))
    return hit ? tag(hit) : null
  }

  const state = () => {
    const body = clean(document.body?.innerText).slice(0, 30000)
    const puzzle = [...document.querySelectorAll('iframe')].some((f) => {
      const r = f.getBoundingClientRect()
      return /hcaptcha|recaptcha|turnstile|challenges\.cloudflare/i.test(f.src) && shown(f) && r.width > 200 && r.height > 200 && r.top < innerHeight && r.bottom > 0
    })
    return {
      url: location.href,
      done: /thank(s| you) for (applying|your (application|interest in joining|submission))|application (was |has been |is )?(successfully )?(submitted|received|sent)|(we have|we've|we) received your application|your application is on its way/i.test(body),
      closed: /no longer (accepting|open|available)|job (not found|is closed|has been closed)|position (has been|is) (filled|closed)|page (you requested was )?not found/i.test(body),
      code: /(security|verification) code/i.test(body) && !!document.querySelector('input[id*=security i],input[name*=code i],input[autocomplete=one-time-code]'),
      puzzle,
    }
  }

  window.__jobHunt = { scan, errors, submitButton, state }
})()
