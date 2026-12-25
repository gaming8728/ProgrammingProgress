<script setup lang="ts">
const copyText = (text: string) => navigator.clipboard.writeText(text)
import { computed, ref, onMounted } from 'vue'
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
import { api, time, state, message, warning } from './lib/client'
import Workspace from './Workspace.vue'
type Class = {
  id: string
  title: string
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
  warning.value = ''
  busy.value = true
  try {
    await fn()
  } catch (e) {
    message(e)
  } finally {
    busy.value = false
  }
}
function open(kind: string) {
  form.value = {}
  modal.value = kind
  preview.value = null
}
function close() {
  modal.value = ''
  warning.value = ''
  history.replaceState(null, '', location.pathname)
}
async function home() {
  classes.value = await api('home')
  current.value = undefined
  student.value = undefined
  board.value = undefined
  selected.value = undefined
  page.value = 'home'
  close()
}
async function showClass(c?: Class, s?: Person) {
  const teaching = c?.teaching && !s
  const data = await api(teaching ? 'board' : 'work', { cid: c?.id || '', uid: s?.uid || '' })
  if (teaching) {
    if (c?.id !== current.value?.id) {
      task.value = ''
      search.value = ''
    }
    board.value = data
    filter.value = '全部'
    if (!data.tasks.some((t: Topic) => t.id === task.value)) task.value = data.tasks[0]?.id || ''
  } else {
    topics.value = data
    tab.value = '全部'
  }
  student.value = s
  current.value = c
  selected.value = undefined
  page.value = teaching ? 'board' : 'work'
  copied.value = false
}
async function checkInvite() {
  preview.value = await api('preview', form.value)
  if (preview.value.known) {
    const id = preview.value.id
    await home()
    await showClass(classes.value.find((c) => c.id === id))
  }
}
onMounted(() =>
  run(async () => {
    const code = new URLSearchParams(location.search).get('join')
    classes.value = await api('home')
    if (code) {
      open('加入班級')
      form.value.invite = code
      await checkInvite()
    }
  }),
)
function send() {
  run(async () => {
    const f = form.value
    if (modal.value === '加入班級' && !preview.value) return checkInvite()
    if (['建立班級', '加入班級'].includes(modal.value)) {
      const id = await api(modal.value === '建立班級' ? 'create' : 'join', f)
      await home()
      await showClass(classes.value.find((c) => c.id === id))
      return
    }
    const assignment = modal.value === '指派作業' || modal.value === '編輯作業'
    const cid = assignment ? current.value?.id : f.cid
    const id = await api(f.topic ? 'editTopic' : 'topic', {
      ...f,
      cid,
      task: assignment,
      due: assignment ? new Date(f.due).getTime() : null,
    })
    close()
    await showClass(classes.value.find((c) => c.id === cid))
    if (assignment) task.value = id
    else if (!f.topic) selected.value = topics.value.find((t) => t.id === id)
  })
}
function practice() {
  open('新增練習')
  form.value.cid = ''
}
function editTopic(t: Topic, task = false) {
  open(task ? '編輯作業' : '編輯練習')
  const date = new Date(t.due)
  form.value = {
    topic: t.id,
    cid: current.value?.id || '',
    title: t.title,
    url: t.url,
    description: t.description,
    due: task ? new Date(t.due - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : undefined,
  }
}
function deletePractice() {
  if (!confirm('確定刪除此練習及其所有版本和留言？刪除後無法復原。')) return
  run(async () => {
    await api('deletePractice', { topic: form.value.topic })
    close()
    await showClass(current.value)
  })
}
function changeInvite(disable: boolean) {
  if (!confirm(disable ? '停用邀請後，原連結與代碼將失效。' : '要產生新代碼嗎？原連結與代碼將失效。')) return
  run(async () => {
    await api('invite', { ...ctx.value, disable })
    await showClass(current.value)
  })
}
function remove(s: Person) {
  if (confirm('要移除 ' + s.name + ' 嗎？對方將無法再進入本班。'))
    run(async () => {
      await api('remove', { ...ctx.value, uid: s.uid })
      await showClass(current.value)
    })
}
function refresh() {
  run(() => (page.value === 'home' ? home() : showClass(current.value, student.value)))
}
const workspace = ref<InstanceType<typeof Workspace>>()
function back() {
  if (workspace.value?.leaving() && !confirm('離開會捨棄尚未儲存的內容，確定離開？')) return
  run(() =>
    selected.value
      ? showClass(current.value, student.value)
      : student.value
        ? showClass(current.value)
        : home(),
  )
}
async function inspect(s: Person) {
  await showClass(current.value, s)
  selected.value = topics.value.find((t) => t.id === task.value)
}
</script>
<template>
  <main class="wrap" :aria-busy="busy">
    <nav class="row">
      <button v-if="page !== 'home'" class="plain" @click="back">
        <ArrowLeft />{{ selected ? '題目列表' : student ? '班級名單' : '我的教室' }}</button
      ><small v-else>WORKSPACE　/　學習空間</small> <span class="spacer" /><button
        v-if="!selected"
        class="icon"
        aria-label="重新整理"
        @click="refresh"
      >
        <RefreshCw />
      </button>
    </nav>
    <Workspace
      ref="workspace"
      v-if="selected"
      :topic="selected"
      :uid="ctx.uid"
      :student="student?.name"
      :class-title="current?.title"
    />
    <template v-else>
      <div class="row heading">
        <div>
          <small v-if="current"
            >{{ current.teaching ? '教師' : '學生' }}　/　{{ student ? current.title : '班級教室' }}</small
          >
          <h1>{{ page === 'home' ? '我的教室' : student?.name || current?.title || '私人練習' }}</h1>
        </div>
        <span class="spacer" />
        <template v-if="page === 'home'"
          ><button @click="open('加入班級')">加入班級</button
          ><button class="primary" @click="open('建立班級')"><Plus />建立班級</button></template
        >
        <button v-else-if="page === 'board'" class="primary" @click="open('指派作業')">
          <Plus />指派作業
        </button>
        <button v-else-if="!student" class="primary" @click="practice"><Plus />新增練習</button>
      </div>
      <div v-if="page === 'home'" class="grid">
        <button class="card private" @click="run(() => showClass())">
          <Lock />
          <h2>私人練習</h2>
          <span>只有你能查看</span><ChevronRight />
        </button>
        <button v-for="c in classes" :key="c.id" class="card" @click="run(() => showClass(c))">
          <GraduationCap v-if="c.teaching" /><Users v-else />
          <h2>{{ c.title }}</h2>
          <small v-if="!c.teaching">{{
            c.pending ? c.pending + ' 份待交 · ' + time(c.deadline) + ' 截止' : '沒有待交作業'
          }}</small>
          <span>{{
            c.teaching ? '老師 · ' + c.students + ' 位學生' : '學生 · ' + c.seat + ' 號'
          }}</span><ChevronRight />
        </button>
      </div>
      <template v-else-if="page === 'board' && board">
        <div class="panel row">
          <Users /><strong>邀請學生</strong><code>{{ board.invite || '邀請已停用' }}</code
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
          <button @click="changeInvite(false)">{{ board.invite ? '重設代碼' : '啟用邀請' }}</button><button
            v-if="board.invite"
            class="plain"
            @click="changeInvite(true)"
          >
            停用
          </button>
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
            <small>{{ k }}</small><b>{{
              board.people.filter((s) => k === '全部' || status(s) === k).length
            }}</b>
          </button>
        </div>
        <section class="panel">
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
      <template v-else>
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
            <button class="item" @click="selected = t">
              <BookOpen />
              <div>
                <strong>{{ t.title }}</strong><small
                  >{{ t.owner ? '自主練習' : time(t.due) + ' 截止' }} · {{ t.versions }} 個版本</small
                >
              </div>
              <span class="spacer" /><span v-if="!t.owner" :class="state(t.firstSent, t.due)">{{
                state(t.firstSent, t.due)
              }}</span
              ><ChevronRight />
            </button>
            <button v-if="!student && t.owner" @click="editTopic(t)" class="plain">編輯</button>
          </div>
          <p v-if="!visible.length" class="empty">這裡還沒有題目。</p>
        </section>
      </template></template
    >
  </main>
  <div v-if="modal" class="shade">
    <form class="panel dialog" @submit.prevent="send">
      <h2>{{ modal }}</h2>
      <template v-if="modal === '加入班級'">
        <label v-if="!preview">班級代碼<input v-model.trim="form.invite" maxlength="24" required /></label>
        <template v-else
          ><p>{{ preview.title }} · {{ preview.teacherName }} 老師</p>
          <label>姓名<input required maxlength="60" v-model.trim="form.name" /></label
          ><label>學號<input required maxlength="40" v-model.trim="form.number" /></label
          ><label
            >座號<input
              type="number"
              min="1"
              max="9999"
              v-model.number="form.seat"
              required /></label></template
      ></template>
      <template v-else>
        <label
          >{{ modal === '建立班級' ? '班級名稱' : '題目名稱'
          }}<input v-model.trim="form.title" required maxlength="80"
        /></label>
        <template v-if="modal !== '建立班級'"
          ><label v-if="modal === '新增練習'"
            >分享範圍<select v-model="form.cid">
              <option value="">私人 · 僅自己可見</option>
              <option v-for="c in classes.filter((c) => !c.teaching)" :value="c.id" :key="c.id">
                {{ c.title }} · 分享給老師
              </option>
            </select></label
          >
          <label v-else-if="modal !== '編輯練習'"
            >截止時間（本地時間）<input v-model="form.due" type="datetime-local" required
          /></label>
          <small v-if="modal === '編輯作業'">修改截止時間後，系統會依首次繳交時間重新判定遲交。</small>
          <label
            >題目連結<input v-model="form.url" type="url" placeholder="https://" maxlength="2000" /></label
          ><label>說明<textarea v-model="form.description" rows="4" maxlength="4000" /></label></template
      ></template>
      <div class="row">
        <button
          type="button"
          v-if="modal === '編輯練習'"
          class="plain danger"
          :disabled="busy"
          @click="deletePractice"
        >
          刪除練習
        </button>
        <button type="button" :disabled="busy" @click="close">取消</button
        ><button class="primary" :disabled="busy">
          {{ busy ? '處理中…' : modal === '加入班級' && !preview ? '確認班級' : modal }}
        </button>
      </div>
    </form>
  </div>
</template>
