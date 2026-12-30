import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allowed } from '../src/lib/gate.ts'

const OWN = 'server.example.net:8443', FRONT = 'name.example.app'
const ask = (host: string, origin: string | null = null, site: string | null = null, api = true, own = OWN, front = FRONT) => allowed({ host, origin, site, api }, own, front)

test('own addresses can use the app', () => {
  assert.ok(ask('localhost:4800', 'http://localhost:4800', 'same-origin'))
  assert.ok(ask(OWN, `https://${OWN}`, 'same-origin'))
  assert.ok(ask(OWN))
})

test('the public address works with and without the port', () => {
  assert.ok(ask('server.example.net', `https://${FRONT}`, 'same-origin'))
  assert.ok(ask(OWN, `https://${FRONT}`, 'same-origin'))
  assert.ok(ask('server.example.net'))
})

test('everything else is refused', () => {
  assert.ok(!ask('server.example.net', 'https://evil.example'))
  assert.ok(!ask(OWN, 'https://evil.example'))
  // another app on the same server, without the port
  assert.ok(!ask('server.example.net', 'https://server.example.net'))
  assert.ok(!ask('evil.example', `https://${FRONT}`))
  assert.ok(!ask('localhost:4800', `https://${FRONT}`))
  assert.ok(!ask(OWN, null, 'cross-site'))
  assert.ok(!ask('', null))
  // no public address set, so the name without the port is unknown
  assert.ok(!ask('server.example.net', null, null, true, OWN, ''))
})
