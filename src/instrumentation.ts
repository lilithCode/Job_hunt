export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { startWorker } = await import('./lib/apply/worker.ts')
  const { startAlerts } = await import('./lib/alerts.ts')
  const { startAuto } = await import('./lib/auto.ts')
  const { startMail } = await import('./lib/mail.ts')
  const { refresh } = await import('./lib/sources/index.ts')
  startWorker()
  startAlerts()
  startAuto()
  startMail()
  const read = () => refresh().catch((e) => console.error('refresh', e))
  void read()
  // each source has its own minimum wait, so this only reads the ones that are due
  setInterval(read, 60_000)
}
