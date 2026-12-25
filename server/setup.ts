import { createClient } from '@libsql/client/web'
import { install } from './schema.js'
import { classroom } from './classroom.js'
const db = createClient({
  url: process.env.TURSO_DATABASE_URL!.trim(),
  authToken: process.env.TURSO_AUTH_TOKEN!.trim(),
})
await install(db)
await classroom(db, 'schema-health-check', 'home', {})
console.log('Classroom schema ready')
db.close()
