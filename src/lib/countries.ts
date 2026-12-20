const CODES = 'AF AL DZ AR AM AU AT AZ BH BD BY BE BO BA BR BG KH CM CA CL CN CO CR HR CU CY CZ DK DO EC EG SV EE ET FI FR GE DE GH GR GT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KW KG LA LV LB LY LT LU MY MV MT MX MD MN ME MA MM NP NL NZ NI NG MK NO OM PK PS PA PY PE PH PL PT QA RO RU RW SA SN RS SG SK SI ZA KR ES LK SD SE CH SY TW TJ TZ TH TN TR TM UG UA AE GB US UY UZ VE VN YE ZM ZW'.split(' ')
const names = new Intl.DisplayNames('en', { type: 'region' })

export const COUNTRIES = CODES.map((c) => names.of(c)!.replace('Türkiye', 'Turkey').replace('Hong Kong SAR China', 'Hong Kong').replace('Palestinian Territories', 'Palestine').replace('Myanmar (Burma)', 'Myanmar').replace('Bosnia & Herzegovina', 'Bosnia and Herzegovina')).sort()

const ALIASES: [RegExp, string][] = [
  [/\bU\.?S\.?(A\.?)?(?![a-z])|\bUnited States\b|\bAmerica\b(?!s)/, 'United States'],
  [/\bU\.?K\.?(?![a-z])|\b(Great Britain|England|Scotland|Wales)\b/, 'United Kingdom'],
  [/\bUAE\b|\b(Dubai|Abu Dhabi)\b/, 'United Arab Emirates'],
  [/\b(Lahore|Karachi|Islamabad|Rawalpindi)\b/, 'Pakistan'],
  [/\b(San Francisco|New York|Seattle|Austin|Boston|Chicago|Los Angeles|Palo Alto|Mountain View|Denver|Atlanta)\b|, (CA|NY|WA|TX|MA|IL|CO|GA|FL|VA|NC|PA|OR|AZ|UT|NJ|MD|OH|MI|MN|DC)\b/, 'United States'],
  [/\bLondon\b/, 'United Kingdom'], [/\b(Berlin|Munich)\b/, 'Germany'], [/\bParis\b/, 'France'], [/\bToronto|Vancouver\b/, 'Canada'],
  [/\b(Bangalore|Bengaluru|Mumbai|Hyderabad|Delhi|Pune)\b/, 'India'], [/\bDublin\b/, 'Ireland'], [/\bAmsterdam\b/, 'Netherlands'],
]

// every country a piece of text names
export function countriesIn(text: string): string[] {
  const found = new Set<string>()
  for (const c of COUNTRIES) if (new RegExp(`\\b${c}\\b`, 'i').test(text)) found.add(c)
  for (const [re, c] of ALIASES) if (re.test(text)) found.add(c)
  return [...found]
}
