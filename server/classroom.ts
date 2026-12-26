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
  if (action === 'board') {
    const args = [typeof p.cid === 'string' ? p.cid : '', user]
    const [access, people, tasks, sent] = await db.batch(
      [
        {
          sql: 'SELECT invite FROM cm_classes WHERE id=? AND teacher=? AND id NOT IN (SELECT cid FROM cm_archived)',
          args,
        },
        {
          sql: `SELECT m.uid,m.name,m.number,m.seat,(SELECT count(*) FROM cm_topics WHERE owner=m.uid AND cid=m.cid) AS practices FROM cm_members m WHERE cid=? AND EXISTS(SELECT 1 FROM cm_classes WHERE id=m.cid AND teacher=?) AND active=1 ORDER BY seat`,
          args,
        },
        {
          sql: 'SELECT id,title,due,url,description FROM cm_topics WHERE cid=? AND EXISTS(SELECT 1 FROM cm_classes WHERE id=cm_topics.cid AND teacher=?) AND owner IS NULL ORDER BY created DESC',
          args,
        },
        {
          sql: `SELECT s.topic,s.uid,(SELECT min(sent) FROM cm_submissions WHERE topic=s.topic AND uid=s.uid) AS firstSent,coalesce(r.status,'待審核') AS status,r.reason FROM cm_submissions s LEFT JOIN cm_reviews r ON r.version=s.version JOIN cm_topics t ON t.id=s.topic JOIN cm_members m ON m.cid=t.cid AND m.uid=s.uid WHERE t.cid=? AND EXISTS(SELECT 1 FROM cm_classes WHERE id=t.cid AND teacher=?) AND m.active=1 AND s.rowid=(SELECT rowid FROM cm_submissions WHERE topic=s.topic AND uid=s.uid ORDER BY sent DESC,rowid DESC LIMIT 1)`,
          args,
        },
      ],
      'read',
    )
    check(access.rows[0])
    return { invite: access.rows[0].invite, people: people.rows, tasks: tasks.rows, sent: sent.rows }
  }
  if (action === 'dashboard') {
    // Students can see assignments and their own work. Teachers see active authors only.
    const visibility = `FROM cm_topics t LEFT JOIN cm_classes c ON c.id=t.cid
      LEFT JOIN cm_members m ON m.cid=t.cid AND m.uid=?1 AND m.active=1
      LEFT JOIN cm_members a ON a.cid=t.cid AND a.uid=t.owner AND a.active=1
      LEFT JOIN cm_progress g ON g.topic=t.id
      LEFT JOIN cm_submissions sub ON sub.rowid=(SELECT rowid FROM cm_submissions WHERE topic=t.id AND uid=?1 ORDER BY sent DESC,rowid DESC LIMIT 1)
      LEFT JOIN cm_reviews r ON r.version=sub.version
      WHERE (c.id IS NULL OR c.id NOT IN (SELECT cid FROM cm_archived)) AND ((t.cid IS NULL AND t.owner=?1) OR (m.uid IS NOT NULL AND (t.owner IS NULL OR t.owner=?1))
      OR (c.teacher=?1 AND (a.uid IS NOT NULL OR t.owner=?1)))`
    const [classes, items, members, events] = await db.batch(
      [
        {
          sql: `SELECT c.id,c.title,(SELECT description FROM cm_details WHERE cid=c.id) AS description,(SELECT name FROM cm_users WHERE id=c.teacher) AS teacherName,c.teacher=? AS teaching,m.seat,
 (SELECT count(*) FROM cm_members WHERE cid=c.id AND active=1) AS students,
 (SELECT count(*) FROM cm_topics t WHERE t.cid=m.cid AND t.owner IS NULL AND NOT EXISTS
   (SELECT 1 FROM cm_submissions s WHERE s.uid=m.uid AND s.topic=t.id)) AS pending,
 (SELECT min(t.due) FROM cm_topics t WHERE t.cid=m.cid AND t.owner IS NULL AND NOT EXISTS
   (SELECT 1 FROM cm_submissions s WHERE s.uid=m.uid AND s.topic=t.id)) AS deadline
 FROM cm_classes c LEFT JOIN cm_members m ON m.cid=c.id AND m.uid=? AND m.active=1
 WHERE (c.teacher=? OR m.uid IS NOT NULL) AND c.id NOT IN (SELECT cid FROM cm_archived) ORDER BY c.rowid DESC`,
          args: [user, user, user],
        },
        {
          sql: `SELECT t.*,coalesce(g.updated,t.created) AS revision,a.name AS author,t.owner=?1 AS mine,coalesce(g.category,'未分類') AS category,
      CASE WHEN t.owner IS NULL THEN coalesce(r.status,CASE WHEN sub.version IS NULL THEN '待繳交' ELSE '待審核' END)
       ELSE coalesce(g.status,CASE WHEN t.cid IS NULL THEN '未完成' ELSE '待審核' END) END AS status,coalesce(r.reason,g.reason) AS reason,
      max(coalesce(g.updated,t.created),coalesce((SELECT max(created) FROM cm_versions WHERE topic=t.id AND uid=coalesce(t.owner,?1)),t.created)) AS updated,
      (SELECT count(*) FROM cm_versions WHERE topic=t.id AND uid=coalesce(t.owner,?1)) AS versions,
      (SELECT min(sent) FROM cm_submissions WHERE topic=t.id AND uid=?1) AS firstSent
      ${visibility} ORDER BY updated DESC`,
          args: [user],
        },
        {
          sql: `SELECT a.cid,a.name,a.uid=?1 AS me,j.at FROM cm_members a LEFT JOIN cm_joined j ON j.cid=a.cid AND j.uid=a.uid
      JOIN cm_classes c ON c.id=a.cid WHERE a.active=1 AND (c.teacher=?1 OR EXISTS(SELECT 1 FROM cm_members WHERE cid=a.cid AND uid=?1 AND active=1)) ORDER BY a.seat`,
          args: [user],
        },
        {
          sql: `SELECT title,kind,at FROM (SELECT t.id,t.title ${visibility}) v JOIN cm_events e ON e.topic=v.id ORDER BY at DESC,e.rowid DESC LIMIT 3`,
          args: [user],
        },
      ],
      'read',
    )
    return { classes: classes.rows, items: items.rows, members: members.rows, events: events.rows }
  }
  const tx = await db.transaction(reads.includes(action) ? 'read' : 'write')
  const all = async (sql: string, ...args: InValue[]) => (await tx.execute({ sql, args })).rows
  const one = async (sql: string, ...args: InValue[]) => (await all(sql, ...args))[0]
  const cid = typeof p.cid === 'string' ? p.cid : ''
  const topic = typeof p.topic === 'string' ? p.topic : ''
  const uid = typeof p.uid === 'string' && p.uid ? p.uid : user
  async function access(id: string) {
    const c = await one(
      `SELECT c.*,m.name,m.seat,m.number FROM cm_classes c LEFT JOIN cm_members m
    ON m.cid=c.id AND m.uid=? AND m.active=1 WHERE c.id=? AND c.id NOT IN (SELECT cid FROM cm_archived)`,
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
 WHERE (c.teacher=? OR m.uid IS NOT NULL) AND c.id NOT IN (SELECT cid FROM cm_archived) ORDER BY c.rowid DESC`,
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
      check(c.teacher !== user, '無法加入自己授課的班級', 400)
      const known = !!(await one('SELECT 1 FROM cm_members WHERE cid=? AND uid=? AND active=1', c.id, user))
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
      await all('INSERT OR REPLACE INTO cm_joined VALUES(?,?,?)', c.id, user, clock())
      return c.id
    }
    if (action === 'archive') {
      const c = await access(cid)
      check(c.teacher === user)
      await all('UPDATE cm_classes SET invite=NULL WHERE id=?', cid)
      return all('INSERT INTO cm_archived VALUES(?)', cid)
    }
    if (['invite', 'remove'].includes(action)) {
      const c = await access(cid)
      check(c.teacher === user)
      if (action === 'invite')
        return all('UPDATE cm_classes SET invite=? WHERE id=?', p.disable ? null : invite(), cid)
      return all('UPDATE cm_members SET active=0 WHERE cid=? AND uid=?', cid, uid)
    }
    if (action === 'leave' || action === 'settings') {
      const c = await access(cid)
      if (action === 'leave') {
        check(c.teacher !== user)
        return all('UPDATE cm_members SET active=0 WHERE cid=? AND uid=?', cid, user)
      }
      check(c.teacher === user)
      await all('UPDATE cm_classes SET title=? WHERE id=?', field(p.title, 80).trim(), cid)
      return all(
        'INSERT OR REPLACE INTO cm_details VALUES(?,?)',
        cid,
        field(p.description || '', 1000, false),
      )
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
      async function record(id: string, created: boolean) {
        if (task) return
        const old = await one('SELECT * FROM cm_progress WHERE topic=?', id)
        const status = cid ? '待審核' : old?.status || '未完成'
        const now = clock()
        await all(
          'INSERT OR REPLACE INTO cm_progress VALUES(?,?,?,?,?)',
          id,
          field(p.category ?? old?.category ?? '未分類', 40).trim(),
          status,
          '',
          now,
        )
        await all(
          'INSERT INTO cm_events VALUES(?,?,?)',
          id,
          created ? '新增' : cid ? '重新送審' : '編輯',
          now,
        )
        if (created && (p.code || p.notes))
          await all(
            'INSERT INTO cm_versions VALUES(?,?,?,?,?,?,?,?)',
            randomUUID(),
            id,
            user,
            '初始解法',
            field(p.code || '', 200000, false),
            field(p.notes || '', 20000, false),
            '',
            now,
          )
      }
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
        await record(topic, false)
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
      await record(id, true)
      return id
    }
    const t = await one('SELECT * FROM cm_topics WHERE id=?', topic)
    check(t)
    const c = t.cid ? await access(String(t.cid)) : null
    const teacher = c?.teacher === user && t.owner !== user
    if (action === 'review') {
      check(teacher && typeof p.approve === 'boolean')
      const reason = field(p.reason || '', 1000, !p.approve).trim()
      const author = t.owner || uid
      check(await one('SELECT 1 FROM cm_members WHERE cid=? AND uid=? AND active=1', t.cid, author))
      const latest = t.owner
        ? await one(
            'SELECT id FROM cm_versions WHERE topic=? AND uid=? ORDER BY created DESC,rowid DESC LIMIT 1',
            topic,
            author,
          )
        : await one(
            'SELECT version AS id FROM cm_submissions WHERE topic=? AND uid=? ORDER BY sent DESC,rowid DESC LIMIT 1',
            topic,
            author,
          )
      if (!t.owner || p.version) check(latest && latest.id === p.version, '版本已變更，請重新整理', 409)
      if (reason && latest)
        await all('INSERT INTO cm_comments VALUES(?,?,?,?,?)', randomUUID(), latest.id, user, reason, clock())
      if (!t.owner) {
        check(!(await one('SELECT 1 FROM cm_reviews WHERE version=?', p.version)), '已批改，請重新整理', 409)
        const status = p.approve ? '已核准' : '已退回'
        await all('INSERT INTO cm_reviews VALUES(?,?,?)', p.version, status, reason)
        return status
      }
    }
    if (action === 'complete' || action === 'review') {
      check(t.owner)
      const old = await one('SELECT * FROM cm_progress WHERE topic=?', topic)
      if (action === 'complete') check(!t.cid && t.owner === user && typeof p.done === 'boolean')
      else {
        check(
          c?.teacher === user &&
            (t.owner === user ||
              (await one('SELECT 1 FROM cm_members WHERE cid=? AND uid=? AND active=1', t.cid, t.owner))),
        )
        check(!old || old.status === '待審核', '狀態已更新，請重新整理', 409)
        check(typeof p.approve === 'boolean')
        if (p.revision !== undefined)
          check(p.revision === (old?.updated ?? t.created), '練習已變更，請重新整理再審核', 409)
      }
      const status = t.cid ? (p.approve ? '已核准' : '已退回') : p.done ? '已完成' : '未完成'
      const at = clock()
      await all(
        'INSERT OR REPLACE INTO cm_progress VALUES(?,?,?,?,?)',
        topic,
        old?.category || '未分類',
        status,
        status === '已退回' ? field(p.reason || '', 1000, false) : '',
        at,
      )
      await all('INSERT INTO cm_events VALUES(?,?,?)', topic, status, at)
      return status
    }
    if (teacher) check(await one('SELECT 1 FROM cm_members WHERE cid=? AND uid=? AND active=1', t.cid, uid))
    else check(uid === user)
    check(!t.owner || t.owner === uid)
    if (action === 'deletePractice') {
      check(t.owner === user && !teacher)
      await all('DELETE FROM cm_progress WHERE topic=?', topic)
      await all('DELETE FROM cm_events WHERE topic=?', topic)
      await all('DELETE FROM cm_comments WHERE version IN (SELECT id FROM cm_versions WHERE topic=?)', topic)
      await all('DELETE FROM cm_sources WHERE version IN (SELECT id FROM cm_versions WHERE topic=?)', topic)
      await all('DELETE FROM cm_versions WHERE topic=?', topic)
      return all('DELETE FROM cm_topics WHERE id=? AND owner=?', topic, user)
    }
    const visible = teacher && !t.owner ? ' AND s.sent IS NOT NULL' : ''
    const versions =
      ' FROM cm_versions v LEFT JOIN cm_submissions s ON v.id=s.version WHERE v.topic=? AND v.uid=?' + visible
    const history = () =>
      all(
        'SELECT v.id,v.label,v.created,s.sent' + versions + ' ORDER BY v.created DESC,v.rowid DESC',
        topic,
        uid,
      )
    // Keep existing submissions readable during the screenshot schema rollout.
    const hasResults = () => one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cm_results'")
    const resultColumn = async () =>
      (await hasResults())
        ? '(SELECT image FROM cm_results WHERE version=v.id) AS screenshot'
        : 'NULL AS screenshot'
    if (action === 'history') {
      const list = await history()
      if (!p.latest) return list
      const id = list[0]?.id
      const latest = id
        ? await one(
            'SELECT v.*,f.filename,' +
              (await resultColumn()) +
              ' FROM cm_versions v LEFT JOIN cm_sources f ON f.version=v.id WHERE v.id=?',
            id,
          )
        : null
      const comments = latest
        ? await all(
            'SELECT body,created,author=? AS student FROM cm_comments WHERE version=? ORDER BY created,rowid',
            uid,
            id,
          )
        : []
      return { list, latest: latest ? { ...latest, comments } : null }
    }
    if (action === 'save') {
      check(!teacher && (!p.submit || !t.owner))
      const request = field(p.request, 64)
      check(/^[a-f0-9-]{36}$/.test(request), '請求編號不正確', 400)
      const existing = await one('SELECT id,topic,uid FROM cm_versions WHERE id=?', request)
      if (existing) {
        check(existing.topic === topic && existing.uid === user)
        return p.withHistory ? { id: request, list: await history() } : request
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
      if (t.owner && t.cid) {
        await all(
          "INSERT INTO cm_progress VALUES(?,'未分類','待審核','',?) ON CONFLICT(topic) DO UPDATE SET status='待審核',reason='',updated=excluded.updated",
          topic,
          now,
        )
        await all("INSERT INTO cm_events VALUES(?,'送審',?)", topic, now)
      }
      if (p.submit || p.filename) {
        const file = field(p.filename, 180)
        check(
          /^[^/\\\x00-\x1f]+\.(py|c|cpp|cc|cxx)$/i.test(file) && !p.code.includes('\0'),
          '請上傳 Python、C 或 C++ 原始檔',
          400,
        )
        await all('INSERT INTO cm_sources VALUES(?,?)', request, file)
      }
      if (p.screenshot) {
        check(!t.owner)
        check(await hasResults(), '評分截圖功能尚未啟用，請移除截圖後重試或聯絡老師', 503)
        const image = field(p.screenshot, 1000000)
        const prefix = 'data:image/jpeg;base64,'
        const data = image.slice(prefix.length)
        check(
          image.startsWith(prefix) && /^[A-Za-z0-9+/]+={0,2}$/.test(data) && data.length % 4 === 0,
          '截圖格式錯誤',
          400,
        )
        const bytes = Buffer.from(data, 'base64')
        check(
          bytes.length > 32 &&
            bytes.readUIntBE(0, 3) === 0xffd8ff &&
            bytes.readUInt16BE(bytes.length - 2) === 0xffd9,
          '截圖格式錯誤',
          400,
        )
        await all('INSERT INTO cm_results VALUES(?,?)', request, image)
      }
      if (p.submit) await all('INSERT INTO cm_submissions VALUES(?,?,?,?)', request, topic, user, now)
      return p.withHistory ? { id: request, list: await history() } : request
    }
    const version = field(p.version, 64)
    const v = await one(
      'SELECT v.*,s.sent,' +
        (await resultColumn()) +
        ',(SELECT filename FROM cm_sources WHERE version=v.id) AS filename' +
        versions +
        ' AND v.id=?',
      topic,
      uid,
      version,
    )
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
