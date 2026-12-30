// For someone who forgot their password: npm run reset-link -- person@example.com
import { findPerson, resetToken } from '../src/lib/accounts.ts'

const id = findPerson(process.argv[2] || '')
if (!id) throw new Error('There is no account with this email.')
console.log(`Works once, for 24 hours: /reset#${resetToken(id)}`)
