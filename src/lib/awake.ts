// people who may have something in the queue, so the worker doesn't open everyone's data every second
const store = globalThis as unknown as { jobHuntAwake?: Set<string> }
export const awake = (store.jobHuntAwake ??= new Set<string>())
export const wake = (id: string) => void awake.add(id)
