<script setup lang="ts">
const copyText = (text: string) => navigator.clipboard.writeText(text)
import { computed, ref, onMounted, onUnmounted, nextTick, watchEffect } from 'vue'
import { Plus, ArrowLeft, CodeXml, RefreshCw, Moon, Sun, LogOut, Ellipsis } from '@lucide/vue'
import StatusPill from './StatusPill.vue'
import ProgressCard from './ProgressCard.vue'
defineProps<{ name: string; dark: boolean; linkable: boolean }>()
defineEmits(['theme', 'logout', 'bind'])
import { account, mode, api, time, message, warning } from './lib/client'
import { defaults, encode, decode, validLink } from './lib/assignment'
import TopicFields from './TopicFields.vue'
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
  sent: { uid: string; topic: string; status: string; firstSent: number }[]
}
const modeKey = 'classroom-mode:' + account.value
const teachingMode = computed(() => mode.value === 'teacher')
const allClasses = ref<Class[]>([])
const classes = computed(() => allClasses.value.filter((c) => !!c.teaching === teachingMode.value))
function setMode(next: 'teacher' | 'student') {
  mode.value = next
  try {
    localStorage.setItem(modeKey, next)
  } catch {
    warning.value = '無法記住模式選擇'
  }
}
function switchMode() {
  run(async () => {
    await home()
    setMode(teachingMode.value ? 'student' : 'teacher')
    await sync()
  })
}
const current = ref<Class>(),
  board = ref<Board>(),
  student = ref<Person>(),
  topics = ref<Topic[]>([]),
  selected = ref<Topic>()
const page = ref('home'),
  busy = ref(false),
  modal = ref(''),
  form = ref<Record<string, any>>({}),
  preview = ref<any>(),
  section = ref(0)
const ctx = computed(() => ({ cid: current.value?.id || '', uid: student.value?.uid || '' }))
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
  failed = ref(false),
  notice = ref('')
const local = computed(() => items.value.filter((x) => (x.cid || '') === ctx.value.cid))
const privateRows = computed(() => items.value.filter((x) => !x.cid))
const categories = computed(() =>
  Array.from(new Set(privateRows.value.map((t) => t.category))).sort(
    (a, b) => suggestions.indexOf(a) - suggestions.indexOf(b),
  ),
)
const ownTasks = computed(() => items.value.filter((x) => !x.owner))
const todo = computed(() =>
  items.value
    .filter((x) => (!x.owner || x.mine) && ['需修正', '待繳交'].includes(x.status))
    .sort((a, b) => (a.status === b.status ? a.due - b.due : a.status === '需修正' ? -1 : 1)),
)
function progress(rows: Practice[]) {
  const done = rows.filter((x) => x.status === (x.cid ? '已核准' : '已完成')).length
  const total = rows.length,
    rate = total ? Math.round((done * 100) / total) : 0
  return { done, total, rate, text: done + '/' + total + ' 題 · ' + rate + '%' }
}
const total = computed(() => progress([...privateRows.value, ...ownTasks.value]))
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
  stateTab = ref('全部')
const states = computed(() =>
  current.value ? ['全部', '待繳交', '待審核', '需修正', '已核准'] : ['全部', '練習中', '已完成'],
)
const filtered = computed(() =>
  local.value.filter(
    (t) =>
      (!current.value || !t.owner) &&
      (!category.value || t.category === category.value) &&
      (stateTab.value === '全部' || stateTab.value === t.status) &&
      (t.title + ' ' + t.category).toLowerCase().includes(keyword.value.trim().toLowerCase()),
  ),
)
function clear() {
  keyword.value = category.value = ''
  stateTab.value = '全部'
}
const settings = ref(defaults())
const boards = ref<Record<string, Board>>({})

const normal = (s: string) => (s === '已退回' ? '需修正' : s === '未完成' ? '練習中' : s)
function pending(c: Class) {
  if (!c.teaching) return items.value.filter((t) => t.cid === c.id && t.status === '待審核').length
  const b = boards.value[c.id]
  return (
    (b?.sent.filter((x) => x.status === '待審核').length || 0) +
    items.value.filter((t) => t.cid === c.id && t.owner && !t.mine && t.status === '待審核').length
  )
}
function summary(c: Class, uid?: string) {
  if (!c.teaching) return progress(ownTasks.value.filter((t) => t.cid === c.id))
  const b = boards.value[c.id]
  const n = b?.tasks.length || 0
  const done =
    b?.tasks.filter((t) =>
      b.sent.some((x) => x.topic === t.id && (!uid || x.uid === uid) && x.status === '已核准'),
    ).length || 0
  const rate = n ? Math.round((done * 100) / n) : 0
  return { done, total: n, rate, text: done + '/' + n + ' 題 · ' + rate + '%' }
}
const metrics = computed(() => [
  ['待審核', teachers.value.reduce((n, c) => n + pending(c), 0) + ' 份', '前往審核佇列'],
  ['學生', teachers.value.reduce((n, c) => n + c.students, 0) + ' 位', '查看名單'],
  [
    '班級作業核准',
    teachers.value.reduce((n, c) => n + summary(c).done, 0) +
      '/' +
      teachers.value.reduce((n, c) => n + summary(c).total, 0),
    '查看作業',
  ],
])
const reviews = computed(() => {
  const b = board.value
  if (!b) return []
  return b.people.flatMap((person) =>
    [
      ...b.tasks.filter((t) =>
        b.sent.some((x) => x.uid === person.uid && x.topic === t.id && x.status === '待審核'),
      ),
      ...local.value.filter((t) => t.owner === person.uid && t.status === '待審核'),
    ].map((topic) => ({ topic, person })),
  )
})
function statusOf(t: Topic) {
  if (t.owner) return items.value.find((x) => x.id === t.id)?.status || '練習中'
  if (student.value)
    return normal(
      boards.value[ctx.value.cid]?.sent.find((x) => x.topic === t.id && x.uid === student.value?.uid)
        ?.status || '待繳交',
    )
  return (t as Practice).status
}
const assignments = computed(() => {
  const b = board.value
  if (!b) return []
  const byTopic = new Map<string, Map<string, string>>()
  for (const s of b.sent) {
    if (!byTopic.has(s.topic)) byTopic.set(s.topic, new Map())
    byTopic.get(s.topic)!.set(s.uid, normal(s.status))
  }
  return b.tasks.map((task) => {
    const submissions = byTopic.get(task.id)
    const roster = b.people.map((person) => ({ person, status: submissions?.get(person.uid) || '待繳交' }))
    const count = (status: string) => roster.filter((r) => r.status === status).length
    return {
      task,
      roster,
      missing: count('待繳交'),
      pending: count('待審核'),
      approved: count('已核准'),
      revise: count('需修正'),
    }
  })
})
function changeTab(index: number) {
  section.value = index
  route()
}
function enter(c?: Class, index = c?.teaching ? 3 : 0) {
  section.value = index
  run(() => showClass(c))
}
function metric(index: number) {
  const c =
    teachers.value.find((c) => (index === 0 ? pending(c) : index === 1 ? c.students : summary(c).total)) ||
    teachers.value[0]
  if (c) enter(c, index === 2 ? 3 : index)
}
function archive() {
  if (confirm('封存後全班將無法存取，需由管理員協助復原。確定封存？'))
    run(async () => {
      await api('archive', ctx.value)
      await home()
      await sync()
    })
}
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
  allClasses.value = data.classes
  if (!mode.value) {
    let saved
    try {
      saved = localStorage.getItem(modeKey)
    } catch {
      /* Storage unavailable */
    }
    mode.value =
      saved === 'teacher' || saved === 'student'
        ? saved
        : allClasses.value.some((c) => c.teaching)
          ? 'teacher'
          : 'student'
  }
  items.value = data.items.map((t: Practice) => ({
    ...t,
    status: t.owner ? normal(t.status) : t.firstSent ? normal(t.status || '待審核') : '待繳交',
    category: t.owner ? t.category : decode(t.description).config.category,
  }))
  boards.value = Object.fromEntries(
    await Promise.all(teachers.value.map(async (c) => [c.id, await api('board', { cid: c.id })])),
  )
  current.value = classes.value.find((c) => c.id === current.value?.id)
  failed.value = false
  changed.value = false
}
function route(replace = false) {
  const path = page.value === 'home' ? '/' : current.value ? '/classes/' + current.value.id : '/private'
  const q = new URLSearchParams()
  if (current.value?.teaching && section.value !== 3) q.set('tab', String(section.value))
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
async function restore() {
  const q = new URLSearchParams(location.search)
  const c = classes.value.find((x) => location.pathname === '/classes/' + x.id)
  if (!c && (teachingMode.value || location.pathname !== '/private')) {
    await home(false)
    return
  }
  await showClass(c, undefined, false)
  section.value = c?.teaching && !['0', '1', '2'].includes(q.get('tab') || '') ? 3 : Number(q.get('tab')) || 0
  const person = board.value?.people.find((p) => p.uid === q.get('student'))
  if (person) await showClass(c, person, false)
  const key = normal(q.get('status') || '全部')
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
  section.value = 0
  page.value = 'home'
  clear()
  close()
  if (push) route()
}
async function showClass(c?: Class, s?: Person, push = true) {
  if (!!c?.teaching !== teachingMode.value || (s && !c?.teaching)) return
  const teaching = c?.teaching && !s

  student.value = s
  current.value = c
  selected.value = undefined
  page.value = teaching ? 'board' : 'work'
  board.value = undefined
  topics.value = []
  clear()
  if (push) route()
  if (teaching) {
    const data = boards.value[c.id] || (await api('board', { cid: c.id }))
    boards.value[c.id] = data
    board.value = data
  } else if (s) topics.value = await api('work', ctx.value)
  else topics.value = items.value.filter((t) => !t.owner && t.cid === c?.id)
}
function complete(t: Practice) {
  run(async () => {
    t.status = normal(await api('complete', { topic: t.id, done: t.status !== '已完成' }))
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
  if (teachingMode.value || current.value || page.value !== 'work') return
  open('新增練習')
  form.value = { cid: ctx.value.cid, category: cat || '陣列' }
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey.value) || 'null')
    if (d?.kind === '新增練習') {
      form.value = d.form
      settings.value = d.settings
    }
  } catch {
    warning.value = '無法載入草稿'
  }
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
  } else {
    if (!f.title) err.title = '請填寫標題'
    if (!modal.value.includes('班級') && !f.category?.trim()) err.category = '請填寫分類'
    if (modal.value.includes('作業') && !f.due) err.due = '請設定截止時間'
    if (modal.value.includes('作業') && settings.value.testUrl && !validLink(settings.value.testUrl))
      err.testUrl = '請填寫完整的 http 或 https 網址'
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

const suggestions = ['陣列', '字串', '動態規劃', '遞迴']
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
    mode.value = ''
    if (code) setMode('student')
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
  form.value = { cid: '', category: '陣列' }
  try {
    const saved = sessionStorage.getItem(draftKey.value)
    if (saved) {
      const draft = JSON.parse(saved)
      if (draft.kind !== '指派作業') return
      form.value = draft.form
      settings.value = draft.settings
    }
  } catch {
    warning.value = '無法載入本分頁的草稿'
  }
}
function saveDraft() {
  try {
    const draft = JSON.stringify({ kind: modal.value, form: form.value, settings: settings.value })
    sessionStorage.setItem(draftKey.value, draft)
    close()
    notice.value = '草稿已暫存於此分頁，重新開啟表單時會載入'
  } catch {
    warning.value = '無法在此分頁儲存草稿'
  }
}
function send() {
  if (!validate()) return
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
      section.value = teachingMode.value ? 3 : 0
      await showClass(classes.value.find((c) => c.id === id))
      return
    }
    const assignment = modal.value === '指派作業' || modal.value === '編輯作業'
    if (assignment && !current.value?.teaching) return
    settings.value.category = f.category || ''
    const description = encode(f.description, settings.value)
    if (description?.length > 4000) throw Error('說明與測資合計超過 4000 字，請縮短內容')
    const cid = assignment ? current.value?.id : f.cid
    await api(f.topic ? 'editTopic' : 'topic', {
      ...f,
      code: !assignment && !f.topic ? settings.value.starter : undefined,
      cid,
      description,
      task: assignment,
      due: assignment ? new Date(f.due).getTime() : null,
    })
    if (!f.topic) {
      try {
        sessionStorage.removeItem(draftKey.value)
      } catch {
        /* Session storage may be disabled. */
      }
    }
    close()
    if (current.value?.id === cid && current.value?.teaching) {
      await sync()
      await showClass(current.value)
      section.value = 3
      route(true)
    } else {
      await sync()
      await showClass(classes.value.find((c) => c.id === cid))
    }
    if (!assignment)
      notice.value = f.topic ? '已更新練習' : '已新增練習到' + (current.value?.title || '私人練習')
  })
}
function editTopic(t: Topic, task = false) {
  open(task ? '編輯作業' : '編輯練習')
  settings.value = decode(t.description).config
  const date = new Date(t.due)
  form.value = {
    category: settings.value.category || (t as Practice).category,
    topic: t.id,
    cid: current.value?.id || '',
    title: t.title,
    url: t.url,
    description: decode(t.description).text,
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
      if (student.value) {
        await showClass(current.value)
        return
      }
      topics.value = items.value.filter((t) => !t.owner && t.cid === current.value?.id)
    } else if (student.value) await showClass(current.value)
    else await home()
  })
}
function inspect(person: Person, t: Topic) {
  run(async () => {
    await showClass(current.value, person, false)
    selected.value = topics.value.find((x) => x.id === t.id)
    route()
  })
}
const creating = computed(() => ['指派作業', '新增練習', '編輯作業', '編輯練習'].includes(modal.value))
const assigning = computed(() => modal.value.includes('作業'))
</script>
<template>
  <div v-show="!creating" :inert="!!modal">
    <header v-if="!selected">
      <div class="wrap row shell">
        <strong class="logo"><CodeXml />CodeMentor</strong>
        <nav class="row">
          <button class="plain" :class="{ chosen: page === 'home' || current }" @click="run(() => home())">
            我的教室</button
          ><button
            v-if="!teachingMode"
            class="plain"
            :class="{ chosen: page === 'work' && !current }"
            @click="enter()"
          >
            私人練習
          </button>
        </nav>
        <span class="spacer" /><span class="user">{{ name }}</span>
        <button title="重新整理" @click="refresh"><RefreshCw /></button
        ><button title="切換明暗" @click="$emit('theme')"><Sun v-if="dark" /><Moon v-else /></button
        ><button class="plain" title="登出" @click="$emit('logout')"><LogOut />登出</button>
      </div>
    </header>
    <Workspace
      v-if="selected"
      :key="selected.id"
      ref="workspace"
      :topic="selected"
      :uid="ctx.uid"
      :student="student?.name"
      :seat="student?.seat"
      :class-title="current?.title"
      :status="statusOf(selected)"
      :revision="items.find((t) => t.id === selected?.id)?.revision"
      @back="back"
      @saved="changed = true"
      @reviewed="
        () => {
          changed = true
          back()
        }
      "
    />
    <main
      v-else
      class="wrap stack studio"
      :aria-busy="busy"
      :class="{ narrow: current && !current.teaching }"
    >
      <p v-if="busy" role="status">處理中…</p>
      <button v-if="failed && !busy" @click="refresh">重新載入資料</button>
      <p v-if="notice" role="status">{{ notice }}</p>
      <template v-if="page === 'home'">
        <div class="row">
          <h1 class="spacer">我的教室</h1>
          <div class="switch" role="group" aria-label="切換模式">
            <button
              v-for="(label, i) in ['學生模式', '老師模式']"
              :key="label"
              :aria-pressed="teachingMode === !!i"
              :class="{ chosen: teachingMode === !!i }"
              :disabled="busy"
              @click="teachingMode !== !!i && switchMode()"
            >
              {{ label }}
            </button>
          </div>
          <button v-if="!teachingMode" class="plain" @click="open('加入班級')">加入班級</button>
          <button v-if="teachingMode" class="primary" @click="open('建立班級')"><Plus />建立班級</button>
        </div>
        <p v-if="teachingMode && !classes.length">尚未建立班級。建立班級後即可邀請學生、指派全班作業。</p>
        <section v-if="teachers.length" class="panel metrics">
          <button v-for="(m, i) in metrics" class="plain" @click="metric(i)">
            <div>
              {{ m[0] }}
              <h1>{{ m[1] }}</h1>
            </div>
            <span>{{ m[2] }} →</span>
          </button>
        </section>
        <section v-if="!teachingMode" class="panel">
          <div class="row">
            <h2 class="spacer">待處理事項</h2>
            共 {{ todo.length }} 項
          </div>
          <button v-for="t in todo" class="line plain" @click="jump(t)">
            <div class="spacer">
              {{ t.title }} <StatusPill :status="t.status" />
              <p>
                {{ t.reason || classes.find((c) => c.id === t.cid)?.title }}
                {{ t.due ? time(t.due) + ' 截止' : '' }}
              </p>
            </div>
            {{ t.status === '需修正' ? '前往修正' : '開始作答' }} →
          </button>
        </section>
        <section v-if="!teachingMode" class="panel row">
          <div class="spacer">
            個人進度（僅計算自己的練習與作業）
            <h2>已完成 {{ total.text }}</h2>
          </div>
          <div v-for="(rows, i) in [privateRows, ownTasks]" class="stat">
            {{ i ? '班級作業' : '私人練習' }}
            <h2>{{ progress(rows).done }}/{{ rows.length }}</h2>
          </div>
        </section>
        <div class="cards" :class="{ teacher: teachingMode }">
          <div v-if="teachers.length" class="stack">
            <ProgressCard
              v-for="c in classes"
              :title="c.title"
              :pending="pending(c)"
              :progress="summary(c)"
              :detail="c.students + ' 位學生'"
              teacher
              @click="enter(c)"
            />
          </div>
          <ProgressCard
            v-if="!teachingMode"
            detail="只有你能查看"
            :progress="progress(privateRows)"
            @click="enter()"
          />
          <template v-if="!teachingMode"
            ><ProgressCard
              v-for="c in classes"
              :title="c.title"
              :detail="name + ' · 座號 ' + c.seat"
              :pending="pending(c)"
              :progress="summary(c)"
              @click="enter(c)"
          /></template>
        </div>
        <details v-if="linkable">
          <summary>帳號與教室設定</summary>
          <button v-if="linkable" @click="$emit('bind')">綁定 Google</button><slot />
        </details>
      </template>
      <template v-else-if="current?.teaching && board">
        <div>
          <button class="plain" @click="back"><ArrowLeft />返回我的教室</button>
          <div class="row">
            <div class="spacer">
              <h1>{{ current.title }}</h1>
              <p>{{ current.students }} 位學生 · {{ current.description || '查看學生作業與版本' }}</p>
            </div>
            <button class="primary" @click="newAssignment">指派作業</button>
          </div>
        </div>
        <nav class="row tabs" aria-label="班級功能">
          <button
            class="plain"
            :class="{ chosen: section === 3 }"
            @click="changeTab(3)"
          >
            班級作業 ({{ board.tasks.length }})
          </button>
          <button
            v-for="(text, i) in [
              '審核佇列 (' + reviews.length + ')',
              '學生名單 (' + board.people.length + ')',
              '班級設定',
            ]"
            class="plain"
            :class="{ chosen: section === i }"
            @click="changeTab(i)"
          >
            {{ text }}
          </button>
        </nav>
        <section class="panel" v-if="section === 0">
          <p v-if="!reviews.length">目前沒有待審核項目</p>
          <div class="line" v-for="r in reviews">
            <div class="spacer">
              <strong>{{ r.topic.title }}</strong> <StatusPill status="待審核" />
              <p>{{ r.person.name }}</p>
            </div>
            <button @click="inspect(r.person, r.topic)">查看批改</button>
          </div>
        </section>
        <section class="panel" v-else-if="section === 1">
          <h2>學生名單</h2>
          <div class="line" v-for="s in board.people">
            <button class="plain" @click="run(() => showClass(current, s))">
              座號 {{ s.seat }}　{{ s.name }}
            </button>
            <p class="spacer">已完成 {{ summary(current, s.uid).text }}</p>
            <button title="移除學生" @click="remove(s)">移除</button>
          </div>
        </section>
        <section class="panel stack" v-else-if="section === 2">
          <h2>班級邀請碼</h2>
          <div v-if="board.invite" class="row">
            <code>{{ board.invite }}</code><button @click="copyInvite">複製邀請碼</button
            ><button
              @click="
                run(async () => {
                  await copyText(link)
                  notice = '已複製連結'
                })
              "
            >
              複製連結
            </button>
          </div>
          <div class="row">
            <button
              @click="
                () => {
                  open('編輯班級')
                  form = { title: current?.title, description: current?.description }
                }
              "
            >
              編輯班級</button
            ><button @click="changeInvite(false)">重設邀請碼</button
            ><button v-if="board.invite" @click="changeInvite(true)">停用邀請</button
            ><button class="danger" @click="archive">封存班級</button>
          </div>
        </section>
        <section v-else class="stack">
          <div v-if="!assignments.length" class="panel">
            <h2>還沒有作業</h2>
            <p>點選「指派作業」發布第一份作業，全班學生就能開始作答。</p>
          </div>
          <article v-for="a in assignments" :key="a.task.id" class="panel stack assignment">
            <div class="row">
              <div class="spacer">
                <h2>{{ a.task.title }}</h2>
                <p>
                  {{ time(a.task.due) }} 截止
                  <span class="danger" v-if="a.task.due < Date.now()"> · 已截止</span>
                </p>
              </div>
              <button @click="editTopic(a.task, true)">編輯作業</button>
            </div>
            <div>
              <strong>已繳交 {{ a.roster.length - a.missing }} / {{ a.roster.length }} 人</strong>
              <progress
                aria-label="繳交進度"
                :max="a.roster.length || 1"
                :value="a.roster.length - a.missing"
              />
              <div class="row">
                <span>未繳 {{ a.missing }}</span
                ><span>待審核 {{ a.pending }}</span> <span>需修正 {{ a.revise }}</span
                ><span>已核准 {{ a.approved }}</span>
              </div>
            </div>
            <details v-if="a.roster.length">
              <summary>查看繳交名單與批改</summary>
              <div class="line" v-for="r in a.roster" :key="r.person.uid">
                <span class="spacer">{{ r.person.seat }}　{{ r.person.name }}</span>
                <StatusPill :status="r.status" />
                <button v-if="r.status !== '待繳交'" @click="inspect(r.person, a.task)">
                  {{ r.status === '待審核' ? '查看批改' : '查看版本' }}
                </button>
              </div>
            </details>
            <p v-else>尚無學生加入，請到班級設定複製邀請連結。</p>
          </article>
        </section>
      </template>
      <section v-else-if="student" class="panel">
        <button class="plain" @click="back">← 返回名單</button>
        <h2>{{ student.name }}</h2>
        <button v-for="t in topics" class="plain line" @click="pick(t)">
          {{ t.title }} <StatusPill :status="statusOf(t)" /> 查看版本 →
        </button>
      </section>
      <template v-else-if="!current?.teaching">
        <div>
          <button v-if="current" class="plain" @click="back"><ArrowLeft />返回我的教室</button>
          <div class="row">
            <div class="spacer">
              <div class="row">
                <h1>{{ current?.title || '私人練習' }}</h1>
                <details v-if="current">
                  <summary title="更多操作"><Ellipsis /></summary>
                  <button class="danger" @click="leave">退出班級</button>
                </details>
              </div>
              <p>
                {{
                  current
                    ? '座號 ' + current.seat + ' · ' + current.students + ' 位學生 · 老師可查看你的作業與版本'
                    : '只有你能查看 · 已完成 ' + progress(privateRows).text
                }}
              </p>
            </div>
            <button v-if="!current" class="primary" @click="practice()"><Plus />新增私人練習</button>
          </div>
        </div>
        <template v-if="current"
          ><section class="panel" v-for="key in ['待繳交', '需修正']">
            <div class="row">
              <h2 class="spacer">{{ key === '待繳交' ? '待繳交作業' : '需要修正' }}</h2>
              {{ local.filter((t) => !t.owner && t.status === key).length }} 題
            </div>
            <div class="line" v-for="t in local.filter((t) => !t.owner && t.status === key)">
              <div class="spacer">
                <strong>{{ t.title }}</strong> <StatusPill :status="key" />
                <p>{{ t.reason || time(t.due) + ' 截止' }}</p>
              </div>
              <button @click="pick(t)">{{ key === '待繳交' ? '開始作答' : '修改並重送' }}</button>
            </div>
          </section></template
        >
        <section v-else class="panel row filters">
          <button v-for="k in ['', ...categories]" :class="{ chosen: category === k }" @click="category = k">
            {{ k || '全部' }} {{ privateRows.filter((t) => !k || t.category === k).length }}</button
          ><span class="spacer" /><input
            type="search"
            v-model="keyword"
            placeholder="搜尋題目或分類"
            aria-label="搜尋"
          />
        </section>
        <section class="panel">
          <div v-if="current" class="row">
            <h2>我的班級作業</h2>
            <p class="spacer">已完成 {{ summary(current).text }}</p>
            <div class="switch">
              <button
                v-for="k in states"
                :class="{ chosen: stateTab === k }"
                @click="
                  () => {
                    stateTab = k
                    route()
                  }
                "
              >
                {{ k }} {{ local.filter((t) => !t.owner && (k === '全部' || t.status === k)).length }}
              </button>
            </div>
          </div>
          <p v-if="!filtered.length">目前沒有符合的題目</p>
          <div class="line" v-for="t in filtered">
            <button class="plain spacer" @click="pick(t)">
              <div class="spacer">
                {{ t.title }} <StatusPill :status="t.status" />
                <p>{{ t.category }} · {{ ago(t.updated) }}更新</p>
              </div>
              {{
                current
                  ? t.status === '已核准'
                    ? '回顧版本'
                    : '繼續編輯'
                  : t.status === '已完成'
                    ? '回顧筆記'
                    : '繼續練習'
              }}
              →
            </button>
            <details v-if="!current">
              <summary title="更多操作"><Ellipsis /></summary>
              <button @click="complete(t)">
                {{ t.status === '已完成' ? '恢復練習' : '標為已完成' }}</button><button @click="editTopic(t)">
                編輯
              </button>
            </details>
          </div>
        </section>
        <section v-if="current && local.some((t) => t.owner)" class="panel">
          <h2>自主練習</h2>
          <div class="line" v-for="t in local.filter((t) => t.owner)">
            <button class="plain spacer" @click="pick(t)">
              {{ t.title }} <StatusPill :status="t.status" /></button
            ><button @click="editTopic(t)">編輯</button>
          </div>
        </section>
      </template>
    </main>
  </div>
  <div
    v-if="modal"
    :class="creating ? 'shade full' : 'shade'"
    @click.self="dismiss"
    @keydown.esc.prevent="dismiss"
    @keydown.tab="trap"
  >
    <form
      class="panel dialog stack"
      :class="{ assignment: modal.includes('作業') }"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialogTitle"
      novalidate
      @submit.prevent="send"
    >
      <header v-if="creating">
        <div class="row">
          <button class="plain" type="button" @click="dismiss">
            <ArrowLeft />返回{{ current ? '班級' : '' }}</button
          ><span class="spacer">{{ current?.title }}</span
          ><button type="button" v-if="!form.topic" class="plain" @click="saveDraft">儲存草稿</button
          ><button class="primary" :disabled="busy">
            {{ form.topic ? '儲存變更' : assigning ? '發布作業給學生' : '新增自主練習' }}
          </button>
        </div>
      </header>
      <h2 id="dialogTitle">{{ creating && !form.topic ? '建立題目' : modal }}</h2>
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
      <template v-else-if="!creating"
        ><label
          >班級名稱<input v-model.trim="form.title" maxlength="80" /><small class="danger">{{
            errors.title
          }}</small></label
        ><label v-if="modal === '編輯班級'"
          >班級描述<textarea v-model="form.description" maxlength="1000" /></label
      ></template>
      <template v-else>
        <TopicFields
          v-model:form="form"
          v-model:settings="settings"
          :classes="classes"
          :assigning="assigning"
          :modal="modal"
          :errors="errors"
          :categories="[...suggestions, ...categories]"
          @remove="deletePractice"
        />
      </template>
      <p v-if="warning" role="alert" class="danger">{{ warning }}</p>
      <div v-if="!creating" class="row">
        <button type="button" @click="dismiss">取消</button
        ><button class="primary" :disabled="busy">
          {{ modal === '加入班級' && !preview ? '確認班級' : modal }}
        </button>
      </div>
    </form>
  </div>
</template>
