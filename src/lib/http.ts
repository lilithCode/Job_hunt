export const ok = (data: unknown = { ok: true }) => Response.json(data)
export const bad = (message: string, status = 400) => Response.json({ error: message }, { status })
export const idOf = async (c: { params: Promise<{ id: string }> }) => Number((await c.params).id) || 0
