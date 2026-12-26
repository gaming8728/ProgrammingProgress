<script setup lang="ts">
const copyText = (text: string) => navigator.clipboard.writeText(text)
import { computed, ref, onMounted, onUnmounted, nextTick, watchEffect } from 'vue'
import {
  Plus,
  ArrowLeft,
  Users,
  BookOpen,
  Lock,
  RefreshCw,
  ChevronRight,
  Clipboard,
  GraduationCap,
} from '@lucide/vue'
import { account, api, time, state, message, warning } from './lib/client'
import { defaults, encode, decode } from './lib/assignment'
import Workspace from './Workspace.vue'
type Class = {
  id: string
  title: string
  teacherName: string
  description: string
  teaching: number
  students: number
  pending: number
  deadline: number
  seat: number
}
type Person = { name: string; uid: string; seat: number; number: string; practices: number }
type Topic = {
  id: string
  title: string
  owner: string | null
  due: number
  firstSent: number | null
  description: string
  url: string
  versions: number
}
type Board = {
  invite: string | null
  people: Person[]
  tasks: Topic[]
  sent: { uid: string; topic: string; firstSent: number }[]
}
const classes = ref<Class[]>([]),
  current = ref<Class>(),
  board = ref<Board>(),
  student = ref<Person>(),
  topics = ref<Topic[]>([]),
  selected = ref<Topic>()
const page = ref('home'),
  busy = ref(false),
  modal = ref(''),
  form = ref<Record<string, any>>({}),
  preview = ref<any>(),
  filter = ref('全部'),
  search = ref(''),
  task = ref(''),
  tab = ref('全部'),
  copied = ref(false)
const ctx = computed(() => ({ cid: current.value?.id || '', uid: student.value?.uid || '' }))
const active = computed(() => board.value?.tasks.find((t) => t.id === task.value))
const submitted = computed(
  () => new Map(board.value?.sent.filter((x) => x.topic === task.value).map((x) => [x.uid, x.firstSent])),
)
function status(s: Person) {
  return state(submitted.value.get(s.uid) || null, active.value?.due || 0)
}
const people = computed(
  () =>
    board.value?.people.filter(
      (s) =>
        [s.name, s.number, s.seat].join(' ').toLowerCase().includes(search.value.toLowerCase()) &&
        (filter.value === '全部' || status(s) === filter.value),
    ) || [],
)
const visible = computed(() =>
  topics.value.filter(
    (t) =>
      tab.value === '全部' ||
      (t.owner ? tab.value === '自主練習' : tab.value === (t.firstSent ? '已交' : '待交')),
  ),
)
const link = computed(() => location.origin + '/?join=' + board.value?.invite)
async function run(fn: () => Promise<void>) {
  if (busy.value) return
  failed.value = false
  notice.value = ''
  warning.value = ''
  busy.value = true
  try {
    await fn()
  } catch (e) {
    failed.value = true
    message(e)
  } finally {
    busy.value = false
  }
}
type Practice = Topic & {
  cid: string | null
  category: string
  status: string
  revision: number
  updated: number
  created: number
  mine: number
  author: string
  reason: string
}
const items = ref<Practice[]>([]),
  members = ref<{ cid: string; name: string; me: number; at: number }[]>([])
const initialized = ref(false),
  failed = ref(false),
  notice = ref(''),
  expanded = ref(false)
const exercises = computed(() => items.value.filter((x) => x.owner))
const group = (cid: string) => exercises.value.filter((x) => (x.cid || '') === cid)
const local = computed(() => group(ctx.value.cid))
const categories = computed(() => {
  const buckets = new Map<string, Practice[]>()
  for (const t of exercises.value) {
    const rows = buckets.get(t.category) ?? []
    rows.push(t)
    buckets.set(t.category, rows)
  }
  return Array.from(buckets, ([name, rows]) => ({ name, rows })).sort((a, b) => b.rows.length - a.rows.length)
})
function progress(rows: Practice[]) {
  const done = rows.filter((x) => x.status === (x.cid ? '已核准' : '已完成')).length
  const total = rows.length
  return {
    done,
    total,
    rate: total ? Math.round((done / total) * 100) : 0,
    text: total ? done + '/' + total + ' 題 · ' + Math.round((done / total) * 100) + '%' : '尚未開始',
  }
}
const total = computed(() => progress(exercises.value))
const pending = (id: string) => group(id).filter((x) => x.status === '待審核').length
const teachers = computed(() => classes.value.filter((x) => x.teaching))
function ago(at: number) {
  const min = Math.floor((Date.now() - at) / 60000)
  return min < 1
    ? '剛剛'
    : min < 60
      ? min + ' 分鐘前'
      : min < 1440
        ? Math.floor(min / 60) + ' 小時前'
        : Math.floor(min / 1440) + ' 天前'
}
const keyword = ref(''),
  category = ref(''),
  order = ref('最近更新'),
  stateTab = ref('全部')
const states = computed(() =>
  current.value ? ['全部', '待審核', '已核准', '已退回'] : ['全部', '未完成', '已完成'],
)
const results = computed(() =>
  local.value.filter(
    (t) =>
      (!category.value || category.value === t.category) &&
      (t.title + ' ' + t.category).toLowerCase().includes(keyword.value.trim().toLowerCase()),
  ),
)
const byState = (key: string) => results.value.filter((t) => key === '全部' || t.status === key)
const filtered = computed(() =>
  byState(stateTab.value).sort((a, b) =>
    order.value === '標題'
      ? a.title.localeCompare(b.title, 'zh-TW')
      : order.value === '建立時間'
        ? b.created - a.created
        : b.updated - a.updated,
  ),
)
function clear() {
  keyword.value = category.value = ''
  stateTab.value = '全部'
  order.value = '最近更新'
}
const settings = ref(defaults())
const boards = ref<Record<string, Board>>({})
const supervised = computed(() =>
  exercises.value.filter((t) => !t.mine && teachers.value.some((c) => c.id === t.cid)),
)
const queue = computed(() =>
  items.value.filter((t) => (t.owner ? t.mine && t.status === '已退回' : !t.firstSent)),
)
const reviewing = computed(() =>
  current.value?.teaching && student.value
    ? local.value.find((t) => t.id === selected.value?.id && t.owner === student.value?.uid)
    : undefined,
)
const activity = ref<number[]>([])
const partial = ref(false)
const collecting = ref(false)
const previews = ref<Record<string, string>>({})
async function showNotes(t: Practice) {
  if (!current.value?.teaching || !t.owner) return
  const key = t.id
  if (key in previews.value) {
    delete previews.value[key]
    return
  }
  const cache = previews.value
  cache[key] = '讀取中…'
  try {
    const data = await api('history', { topic: key, uid: t.owner, latest: true })
    if (key in cache) cache[key] = data.latest?.notes || '尚未填寫解題思路'
  } catch {
    cache[key] = '讀取失敗，請收合後重試'
  }
}
// History without latest returns metadata only. Limit concurrent requests and discard stale results.
async function collectActivity() {
  const cache = boards.value
  const teaching = teachers.value.length > 0
  const jobs: Array<() => Promise<void>> = []
  const stamps: number[] = []
  collecting.value = true
  partial.value = false
  activity.value = []
  function versions(topic: string, uid = '') {
    jobs.push(async () => {
      const rows = await api('history', { topic, uid })
      for (const v of rows) if (!teaching || v.sent) stamps.push(teaching ? v.sent : v.created)
    })
  }
  for (const c of teachers.value)
    jobs.push(async () => {
      const b: Board = await api('board', { cid: c.id })
      cache[c.id] = b
      for (const x of b.sent) versions(x.topic, x.uid)
    })
  if (!teaching)
    for (const t of items.value) {
      if (t.versions && t.updated >= Date.now() - 7 * 86400000) versions(t.id)
    }
  async function worker() {
    while (cache === boards.value && jobs.length) {
      try {
        await jobs.shift()!()
      } catch {
        if (cache === boards.value) partial.value = true
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  if (cache === boards.value) {
    activity.value = stamps
    collecting.value = false
  }
}
const days = computed(() => {
  const stamps = activity.value
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date()
    date.setDate(date.getDate() - 6 + i)
    return {
      day: '日一二三四五六'[date.getDay()],
      count: stamps.filter((x) => new Date(x).toDateString() === date.toDateString()).length,
    }
  })
})
const streak = computed(() => {
  const recent = days.value.slice().reverse()
  if (!recent[0]?.count) recent.shift()
  return recent.findIndex((x) => !x.count) === -1 ? recent.length : recent.findIndex((x) => !x.count)
})
function jump(t: Practice) {
  const c = classes.value.find((c) => c.id === t.cid)
  if (!c) return
  run(async () => {
    await showClass(c, undefined, false)
    selected.value = t
    route()
  })
}
async function sync() {
  const data = await api('dashboard')
  classes.value = data.classes
  items.value = data.items
  members.value = (data.members ?? []).filter((m: { cid: string }) =>
    teachers.value.some((c) => c.id === m.cid),
  )
  boards.value = {}
  previews.value = {}
  void collectActivity()

  current.value = classes.value.find((c) => c.id === current.value?.id)
  initialized.value = true
  failed.value = false
  changed.value = false
}
function route(replace = false) {
  const path = page.value === 'home' ? '/' : current.value ? '/classes/' + current.value.id : '/private'
  const q = new URLSearchParams()
  if (stateTab.value !== '全部') q.set('status', stateTab.value)
  if (student.value) q.set('student', student.value.uid)
  if (selected.value) q.set('topic', selected.value.id)
  const url = path + (q.size ? '?' + q : '')
  if (url !== location.pathname + location.search)
    history[replace ? 'replaceState' : 'pushState'](null, '', url)
}
watchEffect(() => {
  document.title =
    (selected.value?.title ||
      student.value?.name ||
      current.value?.title ||
      (page.value === 'home' ? '我的教室' : '私人練習')) + ' · CodeMentor'
})
function pick(t: Topic) {
  if (busy.value) return
  selected.value = t
  route()
}
function openPractice(t: Practice) {
  if (t.mine) pick(t)
  else {
    const person = board.value?.people.find((p) => p.uid === t.owner)
    if (person)
      run(async () => {
        await showClass(current.value, person, false)
        selected.value = t
        route()
      })
  }
}
async function restore() {
  const q = new URLSearchParams(location.search)
  const c = classes.value.find((x) => location.pathname === '/classes/' + x.id)
  if (!c && location.pathname !== '/private') {
    await home(false)
    return
  }
  await showClass(c, undefined, false)
  const person = board.value?.people.find((p) => p.uid === q.get('student'))
  if (person) await showClass(c, person, false)
  const key = q.get('status') || '全部'
  if (states.value.includes(key)) stateTab.value = key
  selected.value = [...topics.value, ...local.value.filter((t) => t.mine)].find(
    (t) => t.id === q.get('topic'),
  )
  route(true)
}
function pop() {
  if (
    busy.value ||
    !dismiss() ||
    (workspace.value?.leaving() && !confirm('離開會捨棄未儲存內容，確定離開？'))
  ) {
    route()
    return
  }
  run(async () => {
    if (changed.value) await sync()
    await restore()
  })
}
onUnmounted(() => window.removeEventListener('popstate', pop))
async function home(push = true) {
  current.value = undefined
  student.value = undefined
  board.value = undefined
  selected.value = undefined
  page.value = 'home'
  clear()
  close()
  if (push) route()
}
async function showClass(c?: Class, s?: Person, push = true) {
  if (s && !c?.teaching) return
  const teaching = c?.teaching && !s
  if (c?.id !== current.value?.id) {
    task.value = ''
    search.value = ''
  }
  student.value = s
  current.value = c
  selected.value = undefined
  page.value = teaching ? 'board' : 'work'
  board.value = undefined
  topics.value = []
  copied.value = false
  tab.value = '全部'
  clear()
  if (push) route()
  if (teaching) {
    const data = await api('board', { cid: c.id })
    boards.value[c.id] = data
    board.value = data
    filter.value = '全部'
    if (!data.tasks.some((t: Topic) => t.id === task.value)) task.value = data.tasks[0]?.id || ''
  } else if (s) topics.value = await api('work', ctx.value)
  else topics.value = items.value.filter((t) => !t.owner && t.cid === c?.id)
}
function change(t: Practice, approve: boolean, reason = '') {
  run(async () => {
    if (t.cid && (!current.value?.teaching || current.value.id !== t.cid)) return
    const old = t.status
    if (!t.cid) t.status = approve ? '已完成' : '未完成'
    try {
      t.status = await api(t.cid ? 'review' : 'complete', {
        topic: t.id,
        done: approve,
        approve,
        reason,
        revision: t.revision,
      })
    } catch (e) {
      t.status = old
      throw e
    }
    t.reason = reason
    t.updated = Date.now()
    close()
    notice.value = t.title + ' · ' + t.status
  })
}
function leave() {
  if (confirm('退出後將無法查看班級練習，資料會保留，重新加入可接續。確定退出？'))
    run(async () => {
      await api('leave', ctx.value)
      await home()
      await sync()
    })
}
function copyInvite() {
  run(async () => {
    await copyText(board.value!.invite!)
    notice.value = '已複製邀請碼'
  })
}
const initial = ref(''),
  errors = ref<Record<string, string>>({})
let trigger: HTMLElement | null = null
function dismiss() {
  if (!modal.value) return true
  if (
    busy.value ||
    (JSON.stringify([form.value, settings.value]) !== initial.value && !confirm('捨棄已填寫的內容？'))
  )
    return false
  close()
  return true
}
function open(kind: string) {
  warning.value = ''
  trigger = document.activeElement as HTMLElement
  errors.value = {}
  form.value = {}
  settings.value = defaults()
  modal.value = kind
  preview.value = null
  nextTick(() => {
    initial.value = JSON.stringify([form.value, settings.value])
    document.querySelector<HTMLElement>('.dialog input,.dialog textarea')?.focus()
  })
}
function close() {
  if (modal.value) {
    modal.value = ''
    nextTick(() => trigger?.isConnected && trigger.focus())
  }
  warning.value = ''
  if (new URLSearchParams(location.search).has('join')) history.replaceState(null, '', location.pathname)
}
function practice(cat = '') {
  open('新增練習')
  form.value = { cid: ctx.value.cid, category: cat }
}
function validate() {
  const f = form.value
  const err: Record<string, string> = {}
  if (modal.value === '加入班級') {
    if (!f.invite) err.invite = '請填寫班級代碼'
    if (preview.value) {
      if (!f.name) err.name = '請填寫姓名'
      if (!f.number) err.number = '請填寫學號'
      if (!Number.isInteger(f.seat) || f.seat < 1 || f.seat > 9999) err.seat = '請填寫有效座號'
    }
  } else if (modal.value !== '退回練習') {
    if (!f.title) err.title = '請填寫標題'
    if (modal.value.includes('練習') && !f.category?.trim()) err.category = '請填寫分類'
    if (modal.value.includes('作業') && !f.due) err.due = '請設定截止時間'
    if (f.url) {
      try {
        if (!/^https?:$/.test(new URL(f.url).protocol)) throw Error()
      } catch {
        err.url = '請填寫完整的 http 或 https 網址'
      }
    }
  }
  errors.value = err
  return !Object.keys(err).length
}

const suggestions = ['陣列', '字串', '迴圈']
function reviewList() {
  clear()
  stateTab.value = '待審核'
  route()
  document.getElementById('reviews')?.scrollIntoView?.()
}
function trap(e: KeyboardEvent) {
  const nodes = Array.from(
    (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(
      'button:not(:disabled),input,select,textarea,summary',
    ),
  ).filter((x) => x.getClientRects().length)
  if (e.shiftKey && document.activeElement === nodes[0]) {
    e.preventDefault()
    nodes.at(-1)?.focus()
  } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
    e.preventDefault()
    nodes[0]?.focus()
  }
}

async function checkInvite() {
  preview.value = await api('preview', form.value)
  if (preview.value.known) {
    const id = preview.value.id
    await home(false)
    await showClass(classes.value.find((c) => c.id === id))
  }
}
onMounted(() =>
  run(async () => {
    const code = new URLSearchParams(location.search).get('join')
    window.addEventListener('popstate', pop)
    await sync()
    if (!code) await restore()
    if (code) {
      open('加入班級')
      form.value.invite = code
      await checkInvite()
    }
  }),
)
const draftKey = computed(() => JSON.stringify(['assignment', account.value, current.value?.id]))
function newAssignment() {
  if (!current.value?.teaching) return
  open('指派作業')
  try {
    const saved = sessionStorage.getItem(draftKey.value)
    if (saved) {
      const draft = JSON.parse(saved)
      form.value = draft.form
      settings.value = draft.settings
    }
  } catch {
    warning.value = '無法載入本分頁的草稿'
  }
}
function saveDraft() {
  try {
    const draft = JSON.stringify({ form: form.value, settings: settings.value })
    sessionStorage.setItem(draftKey.value, draft)
    close()
    notice.value = '草稿已暫存於此分頁，再次指派作業時會載入'
  } catch {
    warning.value = '無法在此分頁儲存草稿'
  }
}
function send() {
  if (!validate()) return
  if (modal.value === '退回練習') return change(form.value.target, false, form.value.reason || '')
  run(async () => {
    const f = form.value
    if (modal.value === '編輯班級') {
      await api('settings', { ...f, cid: ctx.value.cid })
      close()
      await sync()
      return
    }
    if (modal.value === '加入班級' && !preview.value) return checkInvite()
    if (['建立班級', '加入班級'].includes(modal.value)) {
      const id = await api(modal.value === '建立班級' ? 'create' : 'join', f)
      await sync()
      close()
      await showClass(classes.value.find((c) => c.id === id))
      return
    }
    const assignment = modal.value === '指派作業' || modal.value === '編輯作業'
    if (assignment && !current.value?.teaching) return
    const description = assignment ? encode(f.description, settings.value) : f.description
    if (description?.length > 4000) throw Error('說明與測資合計超過 4000 字，請縮短內容')
    const cid = assignment ? current.value?.id : f.cid
    const id = await api(f.topic ? 'editTopic' : 'topic', {
      ...f,
      cid,
      description,
      task: assignment,
      due: assignment ? new Date(f.due).getTime() : null,
    })
    if (assignment && !f.topic) {
      try {
        sessionStorage.removeItem(draftKey.value)
      } catch {
        /* Session storage may be disabled. */
      }
    }
    close()
    if (current.value?.id === cid && current.value?.teaching) {
      await Promise.all([sync(), showClass(current.value)])
    } else {
      await sync()
      await showClass(classes.value.find((c) => c.id === cid))
    }
    if (assignment) task.value = id
    else notice.value = f.topic ? '已更新練習' : '已新增練習到' + (current.value?.title || '私人練習')
  })
}
function editTopic(t: Topic, task = false) {
  open(task ? '編輯作業' : '編輯練習')
  if (task) settings.value = decode(t.description).config
  const date = new Date(t.due)
  form.value = {
    category: (t as Practice).category,
    topic: t.id,
    cid: current.value?.id || '',
    title: t.title,
    url: t.url,
    description: task ? decode(t.description).text : t.description,
    due: task ? new Date(t.due - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : undefined,
  }
}
function deletePractice() {
  if (!confirm('確定刪除此練習及其所有版本和留言？刪除後無法復原。')) return
  run(async () => {
    await api('deletePractice', { topic: form.value.topic })
    close()
    await sync()
    await showClass(current.value)
  })
}
function changeInvite(disable: boolean) {
  if (!confirm(disable ? '停用邀請後，原連結與代碼將失效。' : '要產生新代碼嗎？原連結與代碼將失效。')) return
  run(async () => {
    await api('invite', { ...ctx.value, disable })
    board.value = await api('board', ctx.value)
    boards.value[ctx.value.cid] = board.value!
  })
}
function remove(s: Person) {
  if (confirm('要移除 ' + s.name + ' 嗎？對方將無法再進入本班。'))
    run(async () => {
      await api('remove', { ...ctx.value, uid: s.uid })
      await sync()
      await showClass(current.value)
    })
}
function refresh() {
  run(async () => {
    await sync()
    await restore()
  })
}
const changed = ref(false)
const workspace = ref<InstanceType<typeof Workspace>>()
function back() {
  if (workspace.value?.leaving() && !confirm('離開會捨棄尚未儲存的內容，確定離開？')) return
  run(async () => {
    if (selected.value) {
      selected.value = undefined
      route()
      if (changed.value) await sync()
      if (!student.value) topics.value = items.value.filter((t) => !t.owner && t.cid === current.value?.id)
    } else if (student.value) await showClass(current.value)
    else await home()
  })
}
async function inspect(s: Person) {
  await showClass(current.value, s, false)
  selected.value = topics.value.find((t) => t.id === task.value)
  route()
}
</script>
<template>
  <main
    class="wrap"
    :class="{ boardLayout: page === 'board' && board && current?.teaching }"
    :aria-busy="busy"
    :inert="!!modal"
  >
    <nav class="row">
      <button v-if="page !== 'home'" class="plain" @click="back">
        <ArrowLeft />{{ selected ? '題目列表' : student ? '班級名單' : '我的教室' }}</button
      ><small v-else>{{ teachers.length ? '學習與教學空間' : '學生學習空間' }}</small>
      <button v-if="!selected && page !== 'work' && !student" class="plain" @click="run(() => showClass())">
        私人練習
      </button>
      <span class="spacer" /><button
        v-if="!selected"
        class="icon"
        title="重新整理"
        aria-label="重新整理"
        @click="refresh"
      >
        <RefreshCw />
      </button>
    </nav>
    <div v-if="busy" class="working" role="status">處理中…</div>
    <div v-if="notice" role="status" class="notice">{{ notice }}</div>
    <button v-if="failed && !busy" @click="refresh">重新載入資料</button>
    <div
      v-if="busy && (!initialized || (page === 'board' && !board) || (student && !topics.length))"
      class="skeleton"
      aria-label="正在載入"
    ></div>
    <Workspace
      v-else-if="selected"
      :key="selected.id"
      ref="workspace"
      @saved="changed = true"
      :topic="selected"
      :review="reviewing"
      :saving="busy"
      @approve="reviewing && change(reviewing, true)"
      @reject="() => {
        open('退回練習')
        form = { target: reviewing }
      }"
      :uid="ctx.uid"
      :student="student?.name"
      :class-title="current?.title"
    />
    <template v-else>
      <div class="row heading">
        <div>
          <small v-if="!current && page !== 'home'">只有你能查看 · 自主解題筆記</small
          ><small v-if="current"
            >{{ current.teaching ? '教師' : '學生' }}　/　{{ student ? current.title : '班級教室' }}</small
          >
          <h1>{{ page === 'home' ? '我的教室' : student?.name || current?.title || '私人練習空間' }}</h1>
        </div>
        <span class="spacer" />
        <template v-if="page === 'home'"
          ><button :class="{ primary: total.total }" @click="open('加入班級')">加入班級</button
          ><button v-if="!teachers.length" class="primary" @click="practice()"><Plus />新增練習題</button
          ><button
            v-if="teachers.length || !classes.length"
            :class="{ primary: teachers.length }"
            @click="open('建立班級')"
          >
            <Plus />建立班級
          </button></template
        >
        <button v-if="page === 'board' && current?.teaching" class="primary" @click="newAssignment">
          <Plus />指派作業
        </button>
        <button v-if="page !== 'home' && !student" class="primary" @click="practice()">
          <Plus />新增練習
        </button>
      </div>
      <template v-if="page === 'home' && initialized">
        <div v-if="teachers.length" class="grid">
          <section class="panel">
            待批改練習<strong class="rate">{{
              supervised.filter((t) => t.status === '待審核').length
            }}</strong>
          </section>
          <section class="panel">
            班級學生人次<strong class="rate">{{ teachers.reduce((n, c) => n + c.students, 0) }}</strong
            >{{ teachers.length }} 個班級
          </section>
          <section class="panel">
            班級練習完成率<strong class="rate">{{ progress(supervised).rate }}%</strong
            >{{ progress(supervised).done }} / {{ supervised.length }} 題
          </section>
        </div>
        <section class="overview">
          <section class="panel" v-if="!teachers.length">
            <h2>學習進度</h2>
            <strong class="rate">{{ total.total ? total.rate + '%' : '尚未開始' }}</strong>
            <p v-if="total.total">已完成 {{ total.done }} 題，共 {{ total.total }} 題</p>
            <button v-else class="primary" @click="practice()">新增第一題練習</button>
            <p>
              私人練習　{{ progress(group('')).text }}<br />班級練習　{{
                progress(exercises.filter((t) => t.cid)).text
              }}
            </p>
            <small>只計自主練習，老師可查看所教班級的進度。</small>
            <details v-if="total.total">
              <summary>分類進度</summary>
              <div v-for="g in categories.slice(0, expanded ? undefined : 5)" :key="g.name" class="meter">
                {{ g.name }}　{{ progress(g.rows).done }}/{{ g.rows.length }}
                <progress :aria-label="g.name" :value="progress(g.rows).rate" max="100"></progress>
              </div>
              <button v-if="categories.length > 5" @click="expanded = !expanded">
                {{ expanded ? '收合' : '展開全部分類' }}
              </button>
            </details>
          </section>
          <section class="panel">
            <h2>{{ teachers.length ? '近 7 日學生版本繳交' : '近 7 日解題紀錄' }}</h2>
            <small>{{
              collecting
                ? '統計中…'
                : partial
                  ? '部分紀錄無法載入'
                  : teachers.length
                    ? '共 ' + days.reduce((n, d) => n + d.count, 0) + ' 次提交'
                    : '儲存版本 · 連續 ' + streak + ' 天'
            }}</small>
            <div class="chart">
              <div v-for="d in days">
                {{ d.count
                }}<i
                  :style="{ height: 4 + (80 * d.count) / Math.max(1, ...days.map((x) => x.count)) + 'px' }"
                />{{ d.day }}
              </div>
            </div>
          </section>
          <section class="panel" v-if="teachers.length">
            <h2>學生最新動態</h2>
            <p v-for="t in supervised.slice(0, 3)">
              {{ t.title }} · v{{ t.versions
              }}<small>{{ t.author }} · {{ t.status }} · {{ ago(t.updated) }}</small>
            </p>
            <small v-if="!supervised.length">尚無學生練習</small>
          </section>
          <section class="panel" v-else>
            <h2>待處理事項</h2>
            <button class="snapshot" v-for="t in queue" @click="jump(t)">
              {{ t.title
              }}<small>{{ t.owner ? '已退回 · ' + (t.reason || '請修正') : time(t.due) + ' 截止' }}</small>
            </button>
            <p v-if="!queue.length">目前沒有待處理事項</p>
          </section>
        </section></template
      >
      <div v-if="page === 'home' && teachers.length" class="row heading">
        <span v-if="!teachers.some((c) => pending(c.id))">目前沒有待審核的練習</span>
        <button
          v-for="c in teachers.filter((x) => pending(x.id))"
          :key="c.id"
          @click="
            run(async () => {
              await showClass(c, undefined, false)
              await nextTick()
              reviewList()
            })
          "
        >
          {{ c.title }} · 待審核 {{ pending(c.id) }}
        </button>
      </div>
      <section v-if="current && !student" class="classInfo">
        <p v-if="current.description">{{ current.description }}</p>
        <div class="row">
          <details v-if="current.teaching">
            <summary>
              班級成員 {{ current.students + 1 }} 位 · 我是{{ current.teaching ? '老師' : '學生' }}
            </summary>
            <p>{{ current.teacherName }} · 老師 {{ current.teaching ? '（我）' : '' }}</p>
            <p v-for="(m, i) in members.filter((x) => x.cid === current?.id)" :key="i">
              {{ m.name }} · 學生 {{ m.me ? '（我）' : '' }} {{ m.at ? time(m.at) + ' 加入' : '' }}
            </p>
          </details>
          <button
            v-if="current.teaching"
            @click="
              () => {
                open('編輯班級')
                form = { title: current?.title, description: current?.description }
              }
            "
          >
            編輯班級
          </button>
          <template v-else
            ><span>我是學生 · 座號 {{ current.seat }}</span
            ><button class="danger" @click="leave">退出班級</button>
            <p class="notice">
              班級自主練習與筆記僅供你與授課老師查看。請在題目內查看老師的版本留言。
            </p></template
          >
          <button v-if="current.teaching" @click="reviewList">待審核 {{ pending(current.id) }}</button>
        </div>
      </section>
      <section v-if="page === 'home' && teachers.length && queue.length" class="panel">
        <h2>我的待處理事項</h2>
        <button v-for="t in queue" class="snapshot" @click="jump(t)">
          {{ t.title }} · {{ t.owner ? '已退回' : '待交' }}
        </button>
      </section>
      <div v-if="page === 'home'" class="grid">
        <button class="card private" @click="run(() => showClass())">
          <Lock />
          <h2>私人練習</h2>
          <span>只有你能查看 · {{ progress(group('')).text }}</span
          ><ChevronRight />
        </button>
        <button v-for="c in classes" :key="c.id" class="card" @click="run(() => showClass(c))">
          <GraduationCap v-if="c.teaching" /><Users v-else />
          <h2>{{ c.title }}</h2>
          <code v-if="c.teaching && boards[c.id]?.invite">{{ boards[c.id]?.invite }}</code>
          <span>{{ progress(group(c.id)).text }}</span
          ><small v-if="group(c.id).length"
            >最近更新 {{ ago(Math.max(...group(c.id).map((t) => t.updated))) }}</small
          >
          <small v-if="!c.teaching">{{
            c.pending ? c.pending + ' 份待交 · ' + time(c.deadline) + ' 截止' : '沒有待交作業'
          }}</small>
          <span>{{ c.teaching ? '老師 · ' + c.students + ' 位學生' : '學生 · ' + c.seat + ' 號' }}</span
          ><ChevronRight />
        </button>
      </div>
      <template v-else-if="page === 'board' && board && current?.teaching">
        <div class="panel row">
          <button v-if="board.invite" @click="copyInvite">複製邀請碼</button><Users /><strong>邀請學生</strong
          ><code>{{ board.invite || '邀請已停用' }}</code
          ><span class="spacer" />
          <button
            v-if="board.invite"
            @click="
              run(async () => {
                await copyText(link)
                copied = true
              })
            "
          >
            <Clipboard />{{ copied ? '已複製' : '複製連結' }}
          </button>
          <button @click="changeInvite(false)">{{ board.invite ? '重設代碼' : '啟用邀請' }}</button
          ><button v-if="board.invite" class="plain" @click="changeInvite(true)">停用</button>
        </div>
        <div class="row heading">
          <h2>繳交概況</h2>
          <select v-if="board.tasks.length" v-model="task" aria-label="選擇作業" @change="filter = '全部'">
            <option v-for="a in board.tasks" :key="a.id" :value="a.id">{{ a.title }}</option></select
          ><span v-if="active" class="muted">{{ time(active.due) }} 截止</span
          ><span v-else>尚未指派作業</span>
          <button v-if="active" @click="editTopic(active, true)">編輯作業</button>
        </div>
        <div v-if="active" class="stats">
          <div>
            <small>完成率</small
            ><b>{{
              board.people.length ? Math.round((submitted.size / board.people.length) * 100) + '%' : '—'
            }}</b>
          </div>
          <button
            v-for="k in ['全部', '準時', '遲交', '未交']"
            :key="k"
            :class="{ chosen: filter === k }"
            @click="filter = k"
          >
            <small>{{ k }}</small
            ><b>{{ board.people.filter((s) => k === '全部' || status(s) === k).length }}</b>
          </button>
        </div>
        <section class="panel roster">
          <div class="row">
            <h2>學生名單</h2>
            <span class="spacer" /><input v-model="search" type="search" placeholder="搜尋座號、姓名或學號" />
          </div>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>座號</th>
                  <th>姓名</th>
                  <th>學號</th>
                  <th>自主練習</th>
                  <th>作業狀態</th>
                  <th>管理</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="s in people" :key="s.uid">
                  <td>{{ s.seat }}</td>
                  <td>
                    <button class="plain" @click="run(() => showClass(current, s))">{{ s.name }} ›</button>
                  </td>
                  <td>{{ s.number }}</td>
                  <td>{{ s.practices }} 題</td>
                  <td>
                    <button v-if="active" :class="status(s)" @click="run(() => inspect(s))">
                      {{ status(s) }} <ChevronRight />
                    </button>
                    <span v-else>—</span>
                  </td>
                  <td><button class="plain danger" @click="remove(s)">移除</button></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="!people.length" class="empty">
            {{ board.people.length ? '查無符合的學生' : '分享上方連結或代碼，邀請第一位學生。' }}
          </p>
        </section>
      </template>
      <template v-else-if="page === 'work' && (student || topics.length)">
        <h2 v-if="current">{{ student ? '學生解題紀錄' : '老師指派作業' }}</h2>
        <div v-if="current" class="row tabs">
          <button
            v-for="x in ['全部', '待交', '已交', '自主練習']"
            :key="x"
            :class="{ chosen: tab === x }"
            @click="tab = x"
          >
            {{ x }}
          </button>
        </div>
        <section class="panel">
          <div class="topicRow" v-for="t in visible" :key="t.id">
            <button class="item" @click="pick(t)">
              <BookOpen />
              <div>
                <strong>{{ t.title }}</strong
                ><small>{{ t.owner ? '自主練習' : time(t.due) + ' 截止' }} · {{ t.versions }} 個版本</small>
              </div>
              <span class="spacer" /><span v-if="!t.owner" :class="state(t.firstSent, t.due)">{{
                state(t.firstSent, t.due)
              }}</span
              ><ChevronRight />
            </button>
            <button v-if="!student && t.owner" @click="editTopic(t)" class="plain">編輯</button>
          </div>
          <p v-if="!visible.length" class="empty">沒有符合的作業。</p>
        </section>
      </template>
      <div class="grid" v-if="page === 'work' && !current">
        <div class="panel">
          已完成題數<b class="rate">{{ progress(local).done }} / {{ local.length }}</b>
        </div>
        <div class="panel">
          累積版本紀錄<b class="rate">{{ local.reduce((n, t) => n + t.versions, 0) }}</b>
        </div>
        <div class="panel">
          練習分類<b class="rate">{{ new Set(local.map((t) => t.category)).size }}</b>
        </div>
      </div>
      <section id="reviews" v-if="!student && page !== 'home' && initialized" class="panel practices">
        <div class="row">
          <h2>{{ current?.teaching ? '班級練習 · 審核佇列' : current ? '班級練習' : '私人練習' }}</h2>
          <span>{{ progress(local).text }}</span>
        </div>
        <template v-if="local.length">
          <div class="row tools">
            <input type="search" placeholder="搜尋標題或分類" aria-label="搜尋標題或分類" v-model="keyword" />
            <select aria-label="篩選分類" v-model="category">
              <option value="">全部分類</option>
              <option v-for="k in new Set(local.map((t) => t.category))" :key="k">{{ k }}</option>
            </select>
            <select aria-label="排序" v-model="order">
              <option>最近更新</option>
              <option>建立時間</option>
              <option>標題</option>
            </select>
          </div>
          <div class="row tabs">
            <button
              v-for="k in states"
              :key="k"
              :class="{ chosen: stateTab === k }"
              @click="
                () => {
                  stateTab = k
                  route()
                }
              "
            >
              {{ k }} {{ byState(k).length }}
            </button>
          </div>
          <small v-if="current"
            >待審核（等老師確認） · 已核准（老師確認完成） · 已退回（修正後重新送出）</small
          >
          <div class="row tabs">
            <button
              v-for="k in new Set(local.map((t) => t.category))"
              :class="{ chosen: category === k }"
              @click="category = category === k ? '' : k"
            >
              {{ k }} · {{ local.filter((t) => t.category === k).length }}
            </button>
          </div>
          <div :class="{ grid: !current }">
            <div class="row exercise" v-for="t in filtered" :key="t.id">
              <button class="item" @click="openPractice(t)">
                <BookOpen />
                <div>
                  <strong>{{ t.title }}</strong>
                  <small
                    >{{ t.category }} · {{ t.status }} · {{ t.author || '我' }} · {{ ago(t.updated) }}</small
                  >
                  <small class="excerpt" v-if="t.description">{{ t.description }}</small
                  ><span class="badge">v{{ t.versions }}</span
                  ><span v-if="t.reason" class="danger">退回原因：{{ t.reason }}</span>
                </div>
              </button>
              <button v-if="!current" :disabled="busy" @click="change(t, t.status !== '已完成')">
                {{ t.status === '已完成' ? '標記未完成' : '標記完成' }}
              </button>
              <button v-if="t.mine" @click="editTopic(t)">
                {{ t.status === '已退回' ? '編輯後重新送審' : '編輯' }}
              </button>
              <button v-if="current?.teaching && t.versions" @click="showNotes(t)">
                {{ t.id in previews ? '收合' : '預覽思路' }}
              </button>
              <p class="description snapshot" v-if="current?.teaching && t.id in previews">
                {{ previews[t.id] }}
              </p>
              <template v-if="current?.teaching && t.status === '待審核'">
                <button :disabled="busy" class="primary" @click="change(t, true)">核准</button>
                <button
                  :disabled="busy"
                  @click="
                    () => {
                      open('退回練習')
                      form = { target: t }
                    }
                  "
                >
                  退回
                </button>
              </template>
            </div>
          </div>
          <p v-if="!filtered.length">
            找不到符合的練習
            <button
              @click="
                () => {
                  clear()
                  route()
                }
              "
            >
              清除篩選
            </button>
          </p>
        </template>
        <template v-else
          ><p>
            {{
              current
                ? '班級自主練習由作者和老師查看，其他同學看不到你的程式碼。'
                : '在這裡記錄自己的解法，只有你看得到。'
            }}
          </p>
          <div class="row">
            <button class="primary" @click="practice()">新增第一題練習</button>
            <button v-for="k in suggestions" :key="k" @click="practice(k)">{{ k }}</button>
            <button v-if="board?.invite" @click="copyInvite">複製邀請碼邀請學生</button>
          </div></template
        >
      </section>
    </template>
  </main>
  <div v-if="modal" class="shade" @click.self="dismiss" @keydown.esc.prevent="dismiss" @keydown.tab="trap">
    <form
      class="panel dialog"
      :class="{ assignment: modal.includes('作業') }"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialogTitle"
      novalidate
      @submit.prevent="send"
    >
      <h2 id="dialogTitle">{{ modal }}</h2>
      <template v-if="modal === '加入班級'">
        <label v-if="!preview"
          >班級代碼（必填）<input v-model.trim="form.invite" maxlength="24" /><small class="danger">{{
            errors.invite
          }}</small></label
        >
        <template v-else
          ><p>{{ preview.title }} · {{ preview.teacherName }} 老師</p>
          <label v-for="(text, key) in { name: '姓名', number: '學號', seat: '座號' }" :key="key"
            >{{ text }}（必填）<input
              :type="key === 'seat' ? 'number' : 'text'"
              v-model.trim="form[key]"
              :maxlength="key === 'name' ? 60 : 40"
            /><small class="danger">{{ errors[key] }}</small></label
          ></template
        ></template
      >
      <label v-else-if="modal === '退回練習'"
        >{{ form.target.title }} · 退回原因（選填）<textarea
          rows="4"
          maxlength="1000"
          placeholder="告訴學生可以怎麼改進"
          v-model="form.reason"
        ></textarea>
      </label>
      <template v-else>
        <label
          >{{ modal.includes('班級') ? '班級名稱' : '標題' }}（必填）<input
            maxlength="80"
            v-model.trim="form.title"
          /><small class="danger">{{ errors.title }}</small></label
        >
        <label v-if="modal === '編輯班級'"
          >班級描述（選填）<textarea v-model="form.description" maxlength="1000"></textarea>
        </label>
        <template v-if="!modal.includes('班級')">
          <template v-if="modal.includes('練習')">
            <label v-if="!form.topic"
              >歸屬（必填）<select v-model="form.cid">
                <option value="">私人練習</option>
                <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.title }}</option>
              </select></label
            >
            <label
              >分類（必填）<input
                list="cats"
                v-model.trim="form.category"
                maxlength="40"
                placeholder="選擇或輸入分類"
              /><datalist id="cats">
                <option
                  v-for="k in new Set([...suggestions, ...categories.map((g) => g.name)])"
                  :key="k"
                  :value="k"
                /></datalist
              ><small class="danger">{{ errors.category }}</small></label
            >
          </template>
          <label v-else
            >截止時間（必填）<input type="datetime-local" v-model="form.due" /><small class="danger">{{
              errors.due
            }}</small></label
          >
          <section v-if="modal.includes('作業')" class="settings">
            <h2>作業設定</h2>
            <label>題目分類<input v-model="settings.category" maxlength="40" /></label>
            <label
              >預設語言<select v-model="settings.language">
                <option value="python">Python</option>
                <option value="cpp">C++</option>
                <option value="c">C</option>
              </select></label
            >
            <label><input type="checkbox" v-model="settings.required" /> 繳交時必填解題思路</label>
            <h3>自動測試案例</h3>
            <div class="row" v-for="(test, i) in settings.cases">
              <label>輸入 {{ i + 1 }}<textarea v-model="test.input" /></label
              ><label>預期輸出<textarea v-model="test.expected" /></label
              ><button type="button" @click="settings.cases.splice(i, 1)">移除</button>
            </div>
            <button type="button" @click="settings.cases.push({ input: '', expected: '' })">
              ＋ 新增測資
            </button>
            <small>{{ encode(form.description, settings).length }} / 4000 字（含說明與設定）</small>
          </section>
          <details :open="!!form.topic || modal.includes('作業')">
            <summary>{{ modal.includes('作業') ? '題目說明與要求' : '更多欄位（選填）' }}</summary>
            <label
              >題目連結（選填）<input
                type="url"
                v-model.trim="form.url"
                maxlength="2000"
                placeholder="https://"
              /><small class="danger">{{ errors.url }}</small></label
            >
            <label
              >{{ modal.includes('作業') ? '題目說明' : '解題思路／說明（選填）'
              }}<textarea v-model="form.description" maxlength="4000"></textarea>
            </label>
            <template v-if="modal === '新增練習'"
              ><label>程式碼（選填）<textarea v-model="form.code" maxlength="200000"></textarea></label
              ><label>備註（選填）<textarea v-model="form.notes" maxlength="20000"></textarea></label
            ></template>
          </details>
          <p v-if="modal === '新增練習'">
            將新增到：{{ classes.find((c) => c.id === form.cid)?.title || '私人練習' }}
          </p>
        </template></template
      >
      <p v-if="warning" role="alert" class="danger">{{ warning }}</p>
      <div class="row">
        <button
          v-if="modal === '編輯練習'"
          type="button"
          class="plain danger"
          :disabled="busy"
          @click="deletePractice"
        >
          刪除練習
        </button>
        <button v-if="modal === '指派作業'" type="button" :disabled="busy" @click="saveDraft">
          儲存草稿（此分頁）
        </button>
        <button type="button" :disabled="busy" @click="dismiss">取消</button>
        <button class="primary" :disabled="busy">
          {{
            busy
              ? '處理中…'
              : modal === '加入班級' && !preview
                ? '確認班級'
                : modal === '編輯練習' && form.cid
                  ? '儲存並重新送審'
                  : modal
          }}
        </button>
      </div>
    </form>
  </div>
</template>
