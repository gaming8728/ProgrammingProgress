import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'
import { createClient, type Client } from '@libsql/client/web'
import { classroom, check, Problem } from '../server/classroom.js'
import { analyze } from '../server/ai.js'

const google = new OAuth2Client()
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
let db: Client
function connect() {
  return (db ??= createClient({
    url: process.env.TURSO_DATABASE_URL!.trim(),
    authToken: process.env.TURSO_AUTH_TOKEN!.trim(),
  }))
}
async function identity(credential: string, audience: string) {
  const ticket = await google.verifyIdToken({ idToken: credential, audience }).catch(() => null)
  const info = ticket?.getPayload()
  check(info?.sub, 'Google 登入驗證失敗', 401)
  return { id: info.sub, name: info.name || '使用者' }
}
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 67108864 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  )
}
export function makeHandler(open: () => Client, verify: typeof identity) {
  return async (req: IncomingMessage & { body?: any }, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'private, no-store')
    function send(status: number, data: unknown) {
      res.statusCode = status
      res.end(JSON.stringify(data))
    }
    try {
      check(
        req.method === 'POST' &&
          req.headers['x-codementor'] === '1' &&
          req.headers['content-type']?.startsWith('application/json'),
      )
      const { action, args, mode } = req.body || {}
      check(typeof action === 'string' && Array.isArray(args), '無效請求', 400)
      const cookie = req.headers.cookie?.match(/(?:^|;\s*)cm_session=([a-f0-9]{64})/)?.[1] || ''
      const hash = digest(cookie)
      const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
      const db = open()
      const setCookie = (value: string, seconds: number) =>
        res.setHeader(
          'Set-Cookie',
          'cm_session=' +
            value +
            '; Path=/; SameSite=Lax; HttpOnly; Max-Age=' +
            seconds +
            (process.env.VERCEL ? '; Secure' : ''),
        )
      if (action === 'logout') {
        await db.execute({ sql: 'DELETE FROM cm_sessions WHERE token=?', args: [hash] })
        setCookie('', 0)
        return send(200, null)
      }
      async function googleProfile() {
        check(clientId, '尚未設定 Google 登入', 503)
        check(typeof args[0] === 'string' && args[0].length < 10000, '憑證無效', 400)
        return verify(args[0], clientId)
      }
      if (['login', 'register', 'password'].includes(action)) {
        let profile
        if (action === 'login') {
          const g = await googleProfile()
          const [linked] = await db.batch(
            [
              { sql: 'SELECT uid FROM cm_credentials WHERE google=?', args: [g.id] },
              {
                sql: 'INSERT OR IGNORE INTO cm_users SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM cm_credentials WHERE google=?)',
                args: [g.id, g.name, g.id],
              },
            ],
            'write',
          )
          profile = { id: String(linked.rows[0]?.uid ?? g.id), name: g.name }
        } else {
          const [raw, password, confirmation] = args
          const address = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
          const demo = action === 'password' && ['teacher@code.mentor', 'student@code.mentor'].includes(address)
          const legacy = action === 'password' && /^[a-z0-9_]{3,32}$/.test(address)
          const login = legacy ? address : address.replace(/\.(?=[^@]*@)/g, '')
          check(
            demo || legacy ||
              (/^[a-z0-9]+(?:\.[a-z0-9]+)*@gmail\.com$/.test(address) &&
                /^[a-z0-9]{6,30}@gmail\.com$/.test(login)),
            '請輸入有效的 Gmail 地址',
            400,
          )
          if (action === 'register') check(password === confirmation, '兩次輸入的密碼不一致', 400)
          check(
            typeof password === 'string' && password.length >= (demo ? 7 : 10) && password.length <= 128,
            '密碼須為 10–128 字元',
            400,
          )
          const now = Date.now()
          const ip = process.env.VERCEL
            ? (req.headers['x-vercel-forwarded-for'] ?? req.headers['x-forwarded-for'])
            : req.socket?.remoteAddress
          const limits = await db.batch(
            [
              { sql: 'DELETE FROM cm_attempts WHERE until<=?', args: [now] },
              ...[digest(String(ip ?? login)), login].map((key) => ({
                sql: 'INSERT INTO cm_attempts VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET total=total+1 RETURNING total',
                args: [key, now + 600000],
              })),
            ],
            'write',
          )
          check(
            Number(limits[1].rows[0].total) <= 100 && Number(limits[2].rows[0].total) <= 15,
            '嘗試次數過多，請稍後再試',
            429,
          )
          const row = (await db.execute({ sql: 'SELECT * FROM cm_credentials WHERE login=?', args: [login] }))
            .rows[0]
          const salt = String(row?.salt ?? randomBytes(16).toString('hex'))
          const key = await derive(password, salt)
          if (action === 'register') {
            const id = 'local-' + randomBytes(24).toString('hex')
            const created = await db.execute({
              sql: 'INSERT OR IGNORE INTO cm_credentials(login,uid,salt,secret) VALUES(?,?,?,?)',
              args: [login, id, salt, key.toString('hex')],
            })
            check(created.rowsAffected, '帳號已被使用', 409)
            profile = { id, name: login.split('@')[0] }
          } else {
            check(row && timingSafeEqual(key, Buffer.from(String(row.secret), 'hex')), '帳號或密碼錯誤', 400)
            profile = { id: String(row.uid), name: demo ? (address.startsWith('teacher') ? 'teacher' : '林小安') : login }
          }
        }
        const token = randomBytes(32).toString('hex')
        const lifetime = 7 * 86400
        await db.batch(
          [
            {
              sql: 'INSERT INTO cm_users VALUES(?,?) ON CONFLICT(id) DO NOTHING',
              args: [profile.id, profile.name],
            },
            { sql: 'DELETE FROM cm_sessions WHERE token=? OR expires<=?', args: [hash, Date.now()] },
            {
              sql: 'INSERT INTO cm_sessions VALUES(?,?,?)',
              args: [digest(token), profile.id, Date.now() + lifetime * 1000],
            },
          ],
          'write',
        )
        setCookie(token, lifetime)
        const u = (await db.execute({ sql: 'SELECT * FROM cm_users WHERE id=?', args: [profile.id] })).rows[0]
        return send(200, await publicUser(u))
      }
      async function publicUser(u: Record<string, unknown>) {
        const id = String(u.id)
        const canLink =
          id.startsWith('local-') &&
          !!(
            await db.execute({
              sql: 'SELECT 1 FROM cm_credentials WHERE uid=? AND google IS NULL',
              args: [id],
            })
          ).rows.length
        return { id: digest(id), name: u.name, canLink }
      }
      const user = cookie
        ? (
            await db.execute({
              sql: 'SELECT u.* FROM cm_users u JOIN cm_sessions s ON u.id=s.uid WHERE s.token=? AND expires>?',
              args: [hash, Date.now()],
            })
          ).rows[0]
        : null
      if (action === 'session') return send(200, { clientId, user: user ? await publicUser(user) : null })
      check(user, '登入已逾期，請重新登入', 401)
      const uid = String(user.id)
      check(req.headers['x-account'] === digest(uid), '帳號已變更，請重新登入', 401)
      if (action === 'link') {
        const g = await googleProfile()
        const linked = await db.execute({
          sql: 'UPDATE OR IGNORE cm_credentials SET google=? WHERE uid=? AND google IS NULL AND NOT EXISTS (SELECT 1 FROM cm_users WHERE id=?)',
          args: [g.id, uid, g.id],
        })
        check(linked.rowsAffected, '此帳號已綁定或 Google 已有獨立帳號，無法合併', 409)
        return send(200, null)
      }
      if (action === 'analyze') {
        const [code, title] = args
        check(
          typeof code === 'string' &&
            code.length <= 32000 &&
            typeof title === 'string' &&
            title.length <= 500,
          '程式過長',
          400,
        )
        const period = Math.floor(Date.now() / 3600000)
        const usage = await db.execute({
          sql: 'INSERT INTO cm_usage VALUES(?,?,1) ON CONFLICT(uid,period) DO UPDATE SET total=total+1 RETURNING total',
          args: [uid, period],
        })
        check(Number(usage.rows[0].total) <= 30, '已達每小時分析上限', 429)
        return send(200, await analyze(code, title))
      }
      const topicChange = action === 'topic' || action === 'editTopic'
      if (action === 'create' || (topicChange && args[0]?.task === true))
        check(mode === 'teacher', '請切換至老師模式', 403)
      else if (topicChange || ['preview', 'join', 'complete', 'deletePractice', 'save'].includes(action))
        check(mode === 'student', '請切換至學生模式', 403)
      return send(200, await classroom(db, uid, action, args[0] || {}))
    } catch (e) {
      if (e instanceof Problem) return send(e.status, { error: e.message })
      if (e instanceof Error && e.message === 'gemini-quota') return send(429, { error: 'Gemini 額度不足' })
      return send(502, { error: '連線失敗，請稍後重試' })
    }
  }
}
export default makeHandler(connect, identity)
