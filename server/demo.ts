import { createClient } from '@libsql/client'
import { randomUUID, randomBytes, scryptSync } from 'node:crypto'
import { install } from './schema.js'
import { classroom } from './classroom.js'
import { makeHandler } from '../api/app.js'
import { defaults, encode } from '../src/lib/assignment.js'

// This fixture is never connected to the configured Turso database.
export async function demoHandler() {
  const db = createClient({ url: 'file::memory:' })
  await install(db)
  const call = (id: string, action: string, p: Record<string, unknown>) =>
    classroom(db, id, action, p) as Promise<any>
  for (const id of ['teacher', 'student']) {
    const salt = randomBytes(16).toString('hex')
    const secret = scryptSync(id, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 67108864 }).toString('hex')
    await db.execute({
      sql: 'INSERT INTO cm_credentials(login,uid,salt,secret) VALUES(?,?,?,?)',
      args: [id + '@code.mentor', id, salt, secret],
    })
    await db.execute({
      sql: 'INSERT INTO cm_users VALUES(?,?)',
      args: [id, id === 'teacher' ? id : '林小安'],
    })
    for (const [i, title] of [
      '合併區間 Merge Intervals',
      '無重複字元的最長子字串',
      '爬樓梯問題 Climbing Stairs',
      '最大子陣列和 Kadane',
      '有效括號 Valid Parentheses',
      '零錢兌換 Coin Change',
    ].entries()) {
      const topic = await call(id, 'topic', { title, category: ['陣列', '字串', '動態規劃'][i % 3] })
      if (i % 2 === 0) await call(id, 'complete', { topic, done: true })
    }
  }
  const cid = await call('teacher', 'create', { title: 'CodeMentor 測試班' })
  const { invite } = await call('teacher', 'board', { cid })
  const names = ['林小安', '王小明', '陳品蓁', '李明哲', '張欣怡', '郭子涵', '吳家豪', '劉雅婷']
  for (const [i, name] of names.entries())
    await call(i ? 's' + i : 'student', 'join', { name, seat: i + 1, number: String(i + 1), invite })
  const config = {
    ...defaults(),
    category: '陣列',
    cases: [
      { input: '2 7 11 15\n9', expected: '1 2' },
      { input: '2 3 4\n6', expected: '1 3' },
      { input: '-1 0\n-1', expected: '1 2' },
    ],
  }
  const code =
    'nums = list(map(int, input().split()))\ntarget = int(input())\nleft, right = 0, len(nums) - 1\nwhile left < right:\n    total = nums[left] + nums[right]\n    if total == target:\n        print(left + 1, right + 1)\n        break\n    if total < target:\n        left += 1\n    else:\n        right -= 1'
  for (const [i, title] of [
    '陣列雙指標練習',
    '迴文字串判斷',
    '字串反轉',
    '費氏數列記憶化遞迴',
    '第 4 週作業：雙指標實作',
  ].entries()) {
    const description =
      i === 0 || i === 4
        ? encode('給定遞增排序的陣列與目標值，找出總和等於目標值的兩數，輸出從 1 起算的位置。', config)
        : encode(title, { ...defaults(), category: i === 3 ? '動態規劃' : '字串' })
    const topic = await call('teacher', 'topic', {
      cid,
      title,
      task: true,
      description,
      due: Date.now() + 604800000,
    })
    if (i === 4) continue
    for (const uid of i === 0 ? ['student', 's1'] : i === 1 ? ['student', 's2'] : ['student']) {
      let version = ''
      const count = i === 0 ? (uid === 'student' ? 3 : 2) : 1
      for (let j = 1; j <= count; j++) {
        version = await call(uid, 'save', {
          topic,
          request: randomUUID(),
          submit: true,
          filename: 'solve.py',
          label: ['初版解法', '雙指標', '修正邊界判斷'][j - 1],
          notes: i === 0 ? '利用排序特性，從兩端向內逼近，時間複雜度 O(n)。' : title,
          analysis: '',
          code:
            i === 0
              ? j === 3
                ? code
                : j === 2
                  ? code.replace('left <', 'left <=')
                  : '# 初版\nprint(1, 2)'
              : [
                  '',
                  's = input()\nprint(s == s[::-1])',
                  'print(input()[::-1])',
                  'def fib(n):\n    return n if n < 2 else fib(n-1)+fib(n-2)',
                ][i],
        })
      }
      if (uid === 'student' && i > 0)
        await call('teacher', 'review', {
          uid,
          topic,
          version,
          approve: i !== 3,
          reason: i === 3 ? '請補齊負數邊界判斷' : '',
        })
    }
  }
  return makeHandler(
    () => db,
    async () => {
      throw Error('示範環境未啟用 Google')
    },
  )
}
