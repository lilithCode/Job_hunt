const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', bull: '•', hellip: '...' }

export const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all
    const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
  })

export function htmlToText(html: string, max = 8000) {
  // some feeds escape their HTML twice
  let s = /&lt;\/?[a-z]/i.test(html) ? decode(html) : html
  s = s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<(br|\/p|\/div|\/h\d|\/ul|\/ol|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  return decode(s).replace(/[ \t\r\f\v\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max)
}

export const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9+]+/g, ' ').trim()

export const dupeKey = (company: string, title: string) =>
  norm(company).replace(/\b(inc|llc|ltd|gmbh|corp|co|com|io|labs?)\b/g, '').replace(/ /g, '') + '|' + norm(title)
