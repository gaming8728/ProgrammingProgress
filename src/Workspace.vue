<script setup lang="ts">
const copyText = (text: string) => navigator.clipboard.writeText(text)
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { Send, Save, Sparkles, Copy, ExternalLink } from '@lucide/vue'
import { decode } from './lib/assignment'
import Prism from 'prismjs'
import 'prismjs/components/prism-typescript'
import 'prismjs/components/prism-python'
import 'prismjs/components/prism-c'
import 'prismjs/components/prism-cpp'
import 'prismjs/themes/prism-tomorrow.css'
import { analyzeCodeWithAI } from './lib/aiAnalyzer'
import { api, message, warning, state, time } from './lib/client'
const props = defineProps<{
  topic: {
    id: string
    title: string
    description: string
    url: string
    owner: string | null
    due: number
    firstSent: number | null
  }
  review?: { status: string }
  saving: boolean
  uid: string
  student?: string
  classTitle?: string
}>()
const emit = defineEmits(['saved', 'approve', 'reject'])
const assignment = props.topic.owner ? undefined : decode(props.topic.description)
const testIndex = ref(-1)
const test = computed(() => assignment?.config.cases[testIndex.value])
const previous = ref<string>()
const compare = ref(true)
const gutter = ref<HTMLElement>()
const diff = computed(() => {
  const a = previous.value?.split('\n') ?? [],
    b = code.value.split('\n')
  const rows: { line: string; sign: string; num: number }[] = []
  let i = 0,
    j = 0
  // Bound lookahead for large student files.
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      rows.push({ line: b[j]!, sign: ' ', num: ++j })
      i++
      continue
    }
    const add = b.slice(j, j + 60).indexOf(a[i]!)
    const remove = a.slice(i, i + 60).indexOf(b[j]!)
    if (j < b.length && (i === a.length || (add >= 0 && (remove < 0 || add < remove))))
      rows.push({ line: b[j]!, sign: '+', num: ++j })
    else rows.push({ line: a[i]!, sign: '-', num: ++i })
  }
  return rows
})
const scope = { topic: props.topic.id, uid: props.uid }
const history = ref<any[]>([]),
  version = ref(''),
  label = ref('初始解法'),
  code = ref(''),
  notes = ref(''),
  analysis = ref(''),
  comment = ref(''),
  comments = ref<any[]>([])
const first = ref(props.topic.firstSent),
  busy = ref(false),
  dirty = ref(false),
  hint = ref(''),
  language = ref(assignment?.config.language || 'typescript'),
  preview = ref(!!props.student)
const filename = ref(''),
  input = ref(''),
  output = ref(''),
  running = ref(false)
function detect(file: string) {
  return /\.py$/i.test(file) ? 'python' : file.endsWith('.c') ? 'c' : 'cpp'
}
async function upload(event: Event) {
  const element = event.target as HTMLInputElement
  const file = element.files?.[0]
  element.value = ''
  if (!file) return
  await act(async () => {
    if (!/^.+\.(py|c|cpp|cc|cxx)$/i.test(file.name) || file.name.length > 180 || file.size > 800000)
      throw Error('請選擇 800 KB 內的 Python、C 或 C++ 原始檔')
    const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    if (!source.trim() || source.includes('\0') || source.length > 200000)
      throw Error('請選擇非空白、20 萬字元內的 UTF-8 程式檔')
    if (code.value && code.value !== source && !confirm('以檔案內容取代目前程式碼？')) return
    code.value = source
    filename.value = file.name
    language.value = detect(file.name)
    dirty.value = true
    request = crypto.randomUUID()
    hint.value = ''
  })
}
let worker: Worker | undefined, timer: number
function stop(result = '') {
  worker?.terminate()
  worker = undefined
  clearTimeout(timer)
  running.value = false
  output.value = result
}
onUnmounted(() => stop())
watch([code, input, language], () => stop(), { flush: 'sync' })
function run() {
  try {
    worker = new Worker(new URL('./runner.ts', import.meta.url), { type: 'module' })
    running.value = true
    output.value = '本機執行中，首次需下載約 26–29 MB…'
    worker.onmessage = (e) => stop(e.data)
    worker.onerror = (e) => stop(e.message || '無法載入執行環境')
    timer = window.setTimeout(() => stop('執行逾時'), 60000)
    worker.postMessage({ language: language.value, code: code.value, input: input.value })
  } catch (e) {
    stop(String(e))
  }
}
const highlight = computed(() =>
  Prism.highlight(code.value, Prism.languages[language.value]!, language.value),
)
let request = crypto.randomUUID(),
  loading = false,
  lastSubmit = false
watch(
  [label, code, notes, analysis],
  () => {
    if (!loading) {
      dirty.value = true
      request = crypto.randomUUID()
      hint.value = ''
    }
  },
  { flush: 'sync' },
)
watch(
  code,
  () => {
    if (!loading) {
      analysis.value = ''
      filename.value = ''
    }
  },
  { flush: 'sync' },
)
function leaving() {
  return busy.value || dirty.value || !!comment.value
}
function guard(e: BeforeUnloadEvent) {
  if (leaving()) e.preventDefault()
}
defineExpose({ leaving })
async function act(fn: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  warning.value = ''
  try {
    await fn()
  } catch (e) {
    message(e)
  } finally {
    busy.value = false
  }
}
async function load(id: string) {
  const v = await api('version', { ...scope, version: id })
  applyVersion(id, v)
}
function applyVersion(id: string, v: any) {
  previous.value = undefined
  const prior = history.value[history.value.findIndex((x) => x.id === id) + 1]
  if (props.student && prior)
    api('version', { ...scope, version: prior.id })
      .then((v) => {
        if (version.value === id) previous.value = v.code
      })
      .catch(() => {
        if (version.value === id) hint.value = '無法取得上一版'
      })
  loading = true
  stop()
  version.value = id
  label.value = v.label
  code.value = v.code
  filename.value = v.filename || ''
  language.value = filename.value ? detect(filename.value) : assignment?.config.language || 'typescript'
  notes.value = v.notes
  analysis.value = v.analysis
  comments.value = v.comments
  comment.value = ''
  dirty.value = false
  hint.value = ''
  loading = false
  request = crypto.randomUUID()
}
function refresh() {
  act(async () => {
    const { list, latest } = await api('history', { ...scope, latest: true })
    history.value = list
    if (latest) applyVersion(latest.id, latest)
  })
}
onMounted(() => {
  window.addEventListener('beforeunload', guard)
  refresh()
})
onUnmounted(() => window.removeEventListener('beforeunload', guard))
function choose(id: string) {
  if (id !== version.value && (!leaving() || confirm('切換版本會捨棄未儲存的內容，確定切換？')))
    act(() => load(id))
}
function save(submit: boolean) {
  act(async () => {
    if (submit && assignment?.config.required && !notes.value.trim()) throw Error('請填寫解題思路')
    if (lastSubmit !== submit) {
      request = crypto.randomUUID()
      lastSubmit = submit
    }
    const { id, list } = await api('save', {
      withHistory: true,
      ...scope,
      request,
      submit,
      label: label.value,
      code: code.value,
      filename: filename.value,
      notes: notes.value,
      analysis: analysis.value,
    })
    history.value = list
    const sent = list.find((v: any) => v.id === id)?.sent
    if (sent && !first.value) first.value = sent
    version.value = id
    comments.value = []
    dirty.value = false
    request = crypto.randomUUID()
    emit('saved')
    hint.value = sent ? '已繳交' : '已儲存新版本'
  })
}
function send() {
  act(async () => {
    const v = await api('comment', { ...scope, version: version.value, body: comment.value })
    comments.value = v.comments
    comment.value = ''
  })
}
function analyze() {
  act(async () => {
    const r = await analyzeCodeWithAI(code.value, props.topic.title)
    analysis.value = '時間 ' + r.timeComplexity + '　空間 ' + r.spaceComplexity + '\n' + r.aiSuggestion
  })
}
</script>
<template>
  <small>{{ classTitle || '私人練習' }}　/　{{ student || '我的解題紀錄' }}</small>
  <div class="row heading">
    <h1>{{ topic.title }}</h1>
    <a v-if="topic.url" :href="topic.url" target="_blank" rel="noopener noreferrer"
      ><ExternalLink />開啟題目</a
    ><span class="spacer" /><span v-if="topic.due" :class="state(first, topic.due)"
      >{{ time(topic.due) }} 截止 · {{ state(first, topic.due) }}</span
    >
  </div>
  <div class="split">
    <aside>
      <section class="panel">
        <h2>題目說明 {{ assignment?.config.category }}</h2>
        <p class="description">{{ assignment?.text ?? topic.description }}</p>
        <p v-for="(x, n) in assignment?.config.cases" class="description">
          測資 {{ n + 1 }} · 輸入 {{ x.input }} 預期 {{ x.expected }}
        </p>
        <h2>{{ student ? '學生' : '我的' }}解題思路 {{ assignment?.config.required ? '（必填）' : '' }}</h2>
        <label
          >解題筆記<textarea
            v-model="notes"
            :readonly="!!student"
            :disabled="busy"
            rows="4"
            maxlength="20000"
          />
        </label>
      </section>
      <section v-if="classTitle" class="panel">
        <h2>版本留言</h2>
        <p v-if="!version || (!topic.owner && !history.find((v) => v.id === version)?.sent)">
          請先{{ topic.owner ? '儲存版本' : '繳交作業' }}再留言。
        </p>
        <template v-else
          ><p v-for="c in comments" :key="c.created" class="description">
            <small>{{ c.student ? '學生' : '老師' }} · {{ time(c.created) }}</small
            >{{ c.body }}
          </p>
          <div class="row" v-if="student">
            <button
              v-for="tag in ['時間複雜度佳', '邊界條件清楚', '請補註解']"
              :disabled="busy"
              @click="comment = (comment + ' ' + tag).trim().slice(0, 4000)"
            >
              {{ tag }}
            </button>
          </div>
          <textarea
            aria-label="留言"
            placeholder="留言給對方…"
            v-model="comment"
            rows="3"
            maxlength="4000"
            :disabled="busy"
          /><button :disabled="busy || !comment.trim() || dirty" @click="send">送出留言</button
          ><small v-if="dirty">請先儲存，留言會保留供新版使用。</small></template
        >
      </section>
      <section class="panel analysis">
        <h2>複雜度分析</h2>
        <p class="description">{{ analysis || '尚無分析結果' }}</p>
        <template v-if="!student"
          ><button :disabled="busy || !code.trim()" @click="analyze"><Sparkles />Gemini 分析</button
          ><small>送出題名和程式碼，請勿包含密碼或金鑰。</small></template
        >
      </section>
    </aside>
    <div>
      <div class="row" v-if="review">
        <span class="badge">{{ review.status }}</span
        ><template v-if="review.status === '待審核' && (!history.length || version === history[0]?.id)"
          ><button :disabled="saving || busy" @click="$emit('reject')">退回修正</button
          ><button class="primary" :disabled="saving || busy" @click="$emit('approve')">
            核准通過
          </button></template
        >
      </div>
      <section v-if="student && !version" class="panel empty">
        {{ busy ? '讀取中…' : '尚無可審閱的版本。' }} <button @click="refresh">重新讀取</button>
      </section>
      <div v-else>
        <section class="panel">
          <div class="row">
            <h2>程式碼</h2>
            <span class="spacer" /><select :disabled="!!filename" v-model="language" aria-label="語法高亮">
              <option v-for="l in ['typescript', 'javascript', 'python', 'cpp', 'c']" :key="l">
                {{ l }}
              </option>
            </select>
            <button v-if="!student" @click="preview = !preview">{{ preview ? '編輯' : '預覽' }}</button>
            <button
              class="icon"
              aria-label="複製"
              @click="
                act(async () => {
                  await copyText(code)
                  hint = '已複製'
                })
              "
            >
              <Copy />
            </button>
          </div>
          <label v-if="!student"
            >上傳程式檔案（Python、C、C++）<input
              type="file"
              accept=".py,.c,.cpp,.cc,.cxx"
              :disabled="busy"
              @change="upload"
          /></label>
          <p v-if="filename">{{ filename }}</p>
          <small v-else-if="!topic.owner && !student">正式繳交前請上傳檔案，修改程式碼後須重新上傳。</small>
          <label v-if="!student">版本名稱<input v-model="label" :disabled="busy" maxlength="80" /></label>

          <button v-if="student && previous !== undefined" @click="compare = !compare">
            {{ compare ? '查看原始碼' : '比較上一版' }}
          </button>
          <small v-if="student">{{ hint }}</small>
          <pre
            class="diff"
            v-if="student && compare && previous !== undefined"
          ><span v-for="r in diff" :class="{added:r.sign==='+',removed:r.sign==='-'}">{{String(r.num).padStart(4)}} {{r.sign}} {{r.line}}<br></span></pre>
          <div v-else class="source">
            <pre ref="gutter">{{
              code
                .split('\n')
                .map((_, n) => n + 1)
                .join('\n')
            }}</pre>
            <pre
              v-if="preview"
              class="editor"
              wrap="off"
              @scroll="gutter && (gutter.scrollTop = ($event.target as HTMLElement).scrollTop)"
            ><code v-html="highlight"/></pre>
            <textarea
              v-else
              class="editor"
              wrap="off"
              @scroll="gutter && (gutter.scrollTop = ($event.target as HTMLElement).scrollTop)"
              aria-label="程式碼"
              v-model="code"
              :disabled="busy"
              spellcheck="false"
              placeholder="// 從這裡開始寫程式"
              maxlength="200000"
            />
          </div>
          <p v-if="!student" class="muted">
            {{ busy ? '處理中…' : dirty ? '尚未儲存' : hint || '每次儲存都會新增版本' }}
            {{
              !topic.owner
                ? ' · 儲存草稿不會繳交'
                : classTitle
                  ? ' · 老師可見，儲存新版會重新送審'
                  : ' · 僅自己可見'
            }}
          </p>
          <div v-if="!student" class="row">
            <button :disabled="busy || !label.trim()" @click="save(false)">
              <Save />{{ topic.owner ? '儲存版本' : '儲存草稿' }}
            </button>
            <button
              v-if="!topic.owner"
              :disabled="busy || !filename || !code.trim() || !label.trim()"
              class="primary"
              @click="save(true)"
            >
              <Send />{{ first ? '重新繳交' : '繳交作業' }}
            </button>
          </div>

          <section v-if="!student">
            <h3>測試案例</h3>
            <div class="row">
              <button
                v-for="(x, n) in assignment?.config.cases"
                :class="{ chosen: n === testIndex }"
                @click="() => {
                  testIndex = n
                  input = x.input
                  stop()
                }"
              >
                案例 {{ n + 1 }}
              </button>
            </div>
            <div>
              <label
                >標準輸入<textarea
                  v-model="input"
                  rows="3"
                  maxlength="32000"
                  placeholder="輸入測資，每行一筆"
                ></textarea>
              </label>
              <button v-if="running" @click="stop('已停止')">停止執行</button>
              <small v-else-if="!filename">上傳 Python、C 或 C++ 檔後可執行測試</small
              ><button v-else @click="run">本機測試</button>
              <pre
                v-if="output"
                role="status"
                style="white-space: pre-wrap; overflow: auto; max-height: 18rem"
                >{{ output }}</pre
              >
            </div>

            <p v-if="test">
              預期輸出 {{ test.expected }}
              <b v-if="output && !running && input === test.input">{{
                output.startsWith('結束代碼 0\n') &&
                output.split('\n').slice(1).join('\n').trim() === test.expected.trim()
                  ? '通過'
                  : '未通過'
              }}</b>
            </p>
          </section>
        </section>
      </div>
    </div>
    <aside class="panel timeline">
      <h2>{{ student ? '學生修改歷程' : '版本回顧' }}</h2>
      <small v-if="!history.length">尚無版本</small>
      <div class="row tabs">
        <button
          v-for="(v, i) in history"
          :key="v.id"
          :disabled="busy"
          :class="{ chosen: version === v.id }"
          @click="choose(v.id)"
        >
          v{{ history.length - i }} · {{ v.label }} {{ v.sent ? '✓' : '' }}
          <small>{{ time(v.created) }}</small>
        </button>
      </div>
    </aside>
  </div>
</template>
