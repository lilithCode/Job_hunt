const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

type Call = { host: string; origin: string | null; site: string | null; api: boolean }

// own is the address of this server, front is the public address before it, like name.vercel.app
export function allowed({ host, origin, site, api }: Call, own = process.env.JOB_HUNT_HOST, front = process.env.JOB_HUNT_PUBLIC) {
  const homes: string[] = []
  if (LOCAL.test(host)) homes.push(`http://${host}`)
  if (own && host === own) homes.push(`https://${own}`)
  // the public address passes people on without the port
  if (own && front && [own, own.replace(/:\d+$/, '')].includes(host)) homes.push(`https://${front}`)
  if (!homes.length || (origin && !homes.includes(origin))) return false
  return !(api && site && !['same-origin', 'none'].includes(site))
}
