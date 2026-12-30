import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { getChanged } from '../src/lib/sources/http.ts'

test('a page is only downloaded again when it changed', async () => {
  let tag = '"one"', jobs = ['a']
  // answers like Lever: "no-cache" always gets the whole page
  const server = http.createServer((q, r) => {
    const same = q.headers['if-none-match'] === tag && !/no-cache/.test(q.headers['cache-control'] || '')
    r.writeHead(same ? 304 : 200, { etag: tag }).end(same ? undefined : JSON.stringify(jobs))
  }).listen(0, '127.0.0.1')
  await new Promise((ok) => server.once('listening', ok))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  try {
    const first = await getChanged<string[]>(url)
    assert.deepEqual(first, { data: ['a'], etag: '"one"' })
    assert.deepEqual(await getChanged<string[]>(url, first.etag), { etag: '"one"' })
    tag = '"two"'; jobs = ['a', 'b']
    assert.deepEqual(await getChanged<string[]>(url, first.etag), { data: ['a', 'b'], etag: '"two"' })
  } finally { server.close(); server.closeAllConnections() }
})
