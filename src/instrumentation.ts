export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { startWorker } = await import('./lib/apply/worker.ts')
  const { refresh } = await import('./lib/sources/index.ts')
  startWorker()
  const read = () => refresh().catch((e) => console.error('refresh', e))
  void read()
  // each source has its own minimum wait, so this only reads the ones that are due
  setInterval(read, 5 * 60_000)
}
