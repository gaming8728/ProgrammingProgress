import type { Client, InValue } from '@libsql/client/web'
import { randomBytes, randomUUID } from 'node:crypto'

export class Problem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export function check(value: unknown, msg = '沒有操作權限', status = 403): asserts value {
  if (!value) throw new Problem(status, msg)
}
function field(v: unknown, max = 120, required = true) {
  check(typeof v === 'string' && v.length <= max && (!required || v.trim()), '請檢查必填欄位和長度', 400)
  return v
}
const invite = () => randomBytes(6).toString('hex').toUpperCase()
const reads = ['home', 'preview', 'board', 'work', 'history', 'version']
const summary = (teacher = false) => `SELECT t.id,t.title,t.description,t.url,t.due,t.created,t.owner,t.cid,
 (SELECT min(sent) FROM cm_submissions WHERE topic=t.id AND uid=?) AS firstSent,
 (SELECT count(*) FROM cm_versions v WHERE v.topic=t.id AND v.uid=? ${teacher ? 'AND (t.owner IS NOT NULL OR EXISTS(SELECT 1 FROM cm_submissions s WHERE s.version=v.id))' : ''}) AS versions FROM cm_topics t`

export async function classroom(
  db: Client,
  user: string,
  action: string,
  p: Record<string, any>,
  clock = Date.now,
) {
  const tx = await db.transaction(reads.includes(action) ? 'read' : 'write')
  const all = async (sql: string, ...args: InValue[]) => (await tx.execute({ sql, args })).rows
  const one = async (sql: string, ...args: InValue[]) => (await all(sql, ...args))[0]
  const cid = typeof p.cid === 'string' ? p.cid : ''
  const topic = typeof p.topic === 'string' ? p.topic : ''
  const uid = typeof p.uid === 'string' && p.uid ? p.uid : user
  async function access(id: string) {
    const c = await one(
      `SELECT c.*,m.name,m.seat,m.number FROM cm_classes c LEFT JOIN cm_members m
    ON m.cid=c.id AND m.uid=? AND m.active=1 WHERE c.id=?`,
      user,
      id,
    )
    check(c && (c.teacher === user || c.name))
    return c
  }
  async function run() {
    if (action === 'home')
      return all(
        `SELECT c.id,c.title,c.teacher=? AS teaching,m.seat,
 (SELECT count(*) FROM cm_members WHERE cid=c.id AND active=1) AS students,
 (SELECT count(*) FROM cm_topics t WHERE t.cid=m.cid AND t.owner IS NULL AND NOT EXISTS
   (SELECT 1 FROM cm_submissions s WHERE s.uid=m.uid AND s.topic=t.id)) AS pending,
 (SELECT min(t.due) FROM cm_topics t WHERE t.cid=m.cid AND t.owner IS NULL AND NOT EXISTS
   (SELECT 1 FROM cm_submissions s WHERE s.uid=m.uid AND s.topic=t.id)) AS deadline
 FROM cm_classes c LEFT JOIN cm_members m ON m.cid=c.id AND m.uid=? AND m.active=1
 WHERE c.teacher=? OR m.uid IS NOT NULL ORDER BY c.rowid DESC`,
        user,
        user,
        user,
      )
    if (action === 'create') {
      const id = randomUUID()
      await all('INSERT INTO cm_classes VALUES(?,?,?,?)', id, field(p.title, 80).trim(), user, invite())
      return id
    }
    if (action === 'preview' || action === 'join') {
      const c = await one(
        'SELECT c.id,c.title,u.name AS teacherName,c.teacher FROM cm_classes c JOIN cm_users u ON c.teacher=u.id WHERE invite=?',
        field(p.invite, 24).trim().toUpperCase(),
      )
      check(c, '邀請無效或已停用', 404)
      const known =
        c.teacher === user ||
        !!(await one('SELECT 1 FROM cm_members WHERE cid=? AND uid=? AND active=1', c.id, user))
      if (action === 'preview') return { id: c.id, title: c.title, teacherName: c.teacherName, known }
      if (known) return c.id
      const number = field(p.number, 40).trim().toUpperCase()
      check(Number.isInteger(p.seat) && p.seat > 0 && p.seat <= 9999, '座號須為正整數', 400)
      check(
        !(await one(
          'SELECT 1 FROM cm_members WHERE cid=? AND active=1 AND (number=? OR seat=?)',
          c.id,
          number,
          p.seat,
        )),
        '學號或座號重複，請聯絡老師',
        409,
      )
      await all(
        `INSERT INTO cm_members VALUES(?,?,?,?,?,1) ON CONFLICT(cid,uid) DO UPDATE SET name=excluded.name,number=excluded.number,seat=excluded.seat,active=1`,
        c.id,
        user,
        field(p.name, 60).trim(),
        number,
        p.seat,
      )
      return c.id
    }
    if (['invite', 'remove', 'board'].includes(action)) {
      const c = await access(cid)
      check(c.teacher === user)
      if (action === 'invite')
        return all('UPDATE cm_classes SET invite=? WHERE id=?', p.disable ? null : invite(), cid)
      if (action === 'remove') return all('UPDATE cm_members SET active=0 WHERE cid=? AND uid=?', cid, uid)
      return {
        invite: c.invite,
        people: await all(
          `SELECT m.uid,m.name,m.number,m.seat,(SELECT count(*) FROM cm_topics WHERE owner=m.uid AND cid=m.cid) AS practices FROM cm_members m WHERE cid=? AND active=1 ORDER BY seat`,
          cid,
        ),
        tasks: await all(
          'SELECT id,title,due,url,description FROM cm_topics WHERE cid=? AND owner IS NULL ORDER BY created DESC',
          cid,
        ),
        sent: await all(
          `SELECT s.topic,s.uid,min(s.sent) AS firstSent FROM cm_submissions s JOIN cm_topics t ON t.id=s.topic JOIN cm_members m ON m.cid=t.cid AND m.uid=s.uid WHERE t.cid=? AND m.active=1 GROUP BY s.topic,s.uid`,
          cid,
        ),
      }
    }
    if (action === 'work') {
      if (!cid) {
        check(uid === user)
        return all(summary() + ' WHERE t.cid IS NULL AND t.owner=? ORDER BY t.created DESC', user, user, user)
      }
      const c = await access(cid)
      if (c.teacher === user)
        check(await one('SELECT 1 FROM cm_members WHERE cid=? AND uid=? AND active=1', cid, uid))
      else check(uid === user)
      return all(
        summary(c.teacher === user) +
          ' WHERE t.cid=? AND (t.owner IS NULL OR t.owner=?) ORDER BY t.created DESC',
        uid,
        uid,
        cid,
        uid,
      )
    }
    if (action === 'topic' || action === 'editTopic') {
      const c = cid ? await access(cid) : null
      const task = p.task === true
      if (task) check(c?.teacher === user)
      else check(c?.teacher !== user)
      const url = field(p.url || '', 2000, false).trim()
      check(!url || /^https?:\/\//i.test(url), '網址須以 http 或 https 開頭', 400)
      check(!task || (Number.isSafeInteger(p.due) && p.due > 0), '請設定截止時間', 400)
      if (action === 'editTopic') {
        const original = await one('SELECT * FROM cm_topics WHERE id=?', topic)
        check(original && original.cid === (cid || null) && original.owner === (task ? null : user))
        await all(
          'UPDATE cm_topics SET title=?,description=?,url=?,due=? WHERE id=?',
          field(p.title, 160).trim(),
          field(p.description || '', 4000, false),
          url,
          task ? p.due : null,
          topic,
        )
        return topic
      }
      const id = randomUUID()
      await all(
        'INSERT INTO cm_topics VALUES(?,?,?,?,?,?,?,?)',
        id,
        cid || null,
        task ? null : user,
        field(p.title, 160).trim(),
        field(p.description || '', 4000, false),
        url,
        task ? p.due : null,
        clock(),
      )
      return id
    }
    const t = await one('SELECT * FROM cm_topics WHERE id=?', topic)
    check(t)
    const c = t.cid ? await access(String(t.cid)) : null
    const teacher = c?.teacher === user
    if (teacher) check(await one('SELECT 1 FROM cm_members WHERE cid=? AND uid=? AND active=1', t.cid, uid))
    else check(uid === user)
    check(!t.owner || t.owner === uid)
    if (action === 'deletePractice') {
      check(t.owner === user && !teacher)
      await all('DELETE FROM cm_comments WHERE version IN (SELECT id FROM cm_versions WHERE topic=?)', topic)
      await all('DELETE FROM cm_versions WHERE topic=?', topic)
      return all('DELETE FROM cm_topics WHERE id=? AND owner=?', topic, user)
    }
    const visible = teacher && !t.owner ? ' AND s.sent IS NOT NULL' : ''
    const versions =
      ' FROM cm_versions v LEFT JOIN cm_submissions s ON v.id=s.version WHERE v.topic=? AND v.uid=?' + visible
    if (action === 'history')
      return all(
        'SELECT v.id,v.label,v.created,s.sent' + versions + ' ORDER BY v.created DESC,v.rowid DESC',
        topic,
        uid,
      )
    if (action === 'save') {
      check(!teacher && (!p.submit || !t.owner))
      const request = field(p.request, 64)
      check(/^[a-f0-9-]{36}$/.test(request), '請求編號不正確', 400)
      const existing = await one('SELECT id,topic,uid FROM cm_versions WHERE id=?', request)
      if (existing) {
        check(existing.topic === topic && existing.uid === user)
        return request
      }
      const now = clock()
      await all(
        'INSERT INTO cm_versions VALUES(?,?,?,?,?,?,?,?)',
        request,
        topic,
        user,
        field(p.label, 80),
        field(p.code, 200000, !!p.submit),
        field(p.notes, 20000, false),
        field(p.analysis, 16000, false),
        now,
      )
      if (p.submit) await all('INSERT INTO cm_submissions VALUES(?,?,?,?)', request, topic, user, now)
      return request
    }
    const version = field(p.version, 64)
    const v = await one('SELECT v.*,s.sent' + versions + ' AND v.id=?', topic, uid, version)
    check(v)
    if (action === 'comment') {
      await all(
        'INSERT INTO cm_comments VALUES(?,?,?,?,?)',
        randomUUID(),
        version,
        user,
        field(p.body, 4000).trim(),
        clock(),
      )
    } else check(action === 'version', '無效請求', 400)
    return {
      ...v,
      comments: await all(
        'SELECT body,created,author=? AS student FROM cm_comments WHERE version=? ORDER BY created,rowid',
        uid,
        version,
      ),
    }
  }
  try {
    const result = await run()
    await tx.commit()
    return result
  } catch (e) {
    if (!tx.closed) await tx.rollback()
    throw e
  } finally {
    tx.close()
  }
}
