import { createClient } from '@libsql/client/web'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { classroom } from '../server/classroom.ts'

const db = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN })
const teacher = 'qa-' + randomUUID(),
  student = 'qa-' + randomUUID(),
  version = randomUUID()
const go = (user, action, p) => classroom(db, user, action, p)
const write = (sql, ...args) => ({ sql, args })
try {
  await db.batch([teacher, student].map((uid) => write('INSERT INTO cm_users VALUES(?,?)', uid, 'QA')))
  const cid = await go(teacher, 'create', { title: 'QA' })
  const { invite } = await go(teacher, 'board', { cid })
  await go(student, 'join', { invite, name: 'QA', number: '001', seat: 1 })
  const topic = await go(teacher, 'topic', { cid, title: 'QA', task: true, due: Date.now() + 300000 })
  const save = {
    topic,
    code: 'return 1',
    label: 'QA',
    notes: '',
    analysis: '',
    filename: 'main.py',
    submit: true,
    request: version,
  }
  await go(student, 'save', save)
  await go(student, 'save', save)
  assert.equal((await go(teacher, 'board', { cid })).sent.length, 1)
  assert.equal((await go(teacher, 'work', { cid, uid: student }))[0].versions, 1)
  await go(teacher, 'comment', { uid: student, topic, version, body: 'QA' })
  assert.equal((await go(student, 'version', { topic, version })).comments.length, 1)
  await go(teacher, 'remove', { cid, uid: student })
  await assert.rejects(go(student, 'version', { topic, version }), (e) => e.status === 403)
  console.log('Turso class, join, submission, retry, review, comment and removal passed')
} finally {
  await db.batch(
    [
      write('DELETE FROM cm_comments WHERE version=?', version),
      write('DELETE FROM cm_submissions WHERE version=?', version),
      write('DELETE FROM cm_sources WHERE version=?', version),
      write('DELETE FROM cm_versions WHERE id=?', version),
      write('DELETE FROM cm_topics WHERE cid IN (SELECT id FROM cm_classes WHERE teacher=?)', teacher),
      write('DELETE FROM cm_members WHERE uid=?', student),
      write('DELETE FROM cm_classes WHERE teacher=?', teacher),
      write('DELETE FROM cm_users WHERE id IN (?,?)', student, teacher),
    ],
    'write',
  )
  console.log('Test records removed')
  db.close()
}
