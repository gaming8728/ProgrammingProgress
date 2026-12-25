<script setup lang="ts">
const copyText = (text: string) => navigator.clipboard.writeText(text)
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { Send, Save, Sparkles, Copy, ExternalLink } from '@lucide/vue'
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
  uid: string
  student?: string
  classTitle?: string
}>()
const emit = defineEmits(['saved'])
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
  language = ref('typescript'),
  preview = ref(!!props.student)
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
    if (!loading) analysis.value = ''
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
  loading = true
  version.value = id
  label.value = v.label
  code.value = v.code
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
  <p class="description">{{ topic.description }}</p>
  <div class="row tabs">
    <button
      v-for="(v, i) in history"
      :key="v.id"
      :disabled="busy"
      :class="{ chosen: version === v.id }"
      @click="choose(v.id)"
    >
      v{{ history.length - i }} · {{ v.label }} {{ v.sent ? '✓' : '' }} <small>{{ time(v.created) }}</small>
    </button>
  </div>
  <section v-if="student && !version" class="panel empty">
    {{ busy ? '讀取中…' : '尚無可審閱的版本。' }} <button @click="refresh">重新讀取</button>
  </section>
  <div v-else class="split">
    <section class="panel">
      <div class="row">
        <h2>程式碼</h2>
        <span class="spacer" /><select v-model="language" aria-label="語法高亮">
          <option v-for="l in ['typescript', 'javascript', 'python', 'cpp', 'c']" :key="l">{{ l }}</option>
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
      <label v-if="!student">版本名稱<input v-model="label" :disabled="busy" maxlength="80" /></label>
      <pre v-if="preview" class="editor"><code v-html="highlight"/></pre>
      <textarea
        v-else
        class="editor"
        aria-label="程式碼"
        v-model="code"
        :disabled="busy"
        spellcheck="false"
        placeholder="// 從這裡開始寫程式"
        maxlength="200000"
      />
      <label
        >解題筆記<textarea
          v-model="notes"
          :readonly="!!student"
          :disabled="busy"
          rows="4"
          maxlength="20000"
        />
      </label>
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
          :disabled="busy || !code.trim() || !label.trim()"
          class="primary"
          @click="save(true)"
        >
          <Send />{{ first ? '重新繳交' : '繳交作業' }}
        </button>
      </div>
    </section>
    <aside>
      <section class="panel">
        <h2>複雜度分析</h2>
        <p class="description">{{ analysis || '尚無分析結果' }}</p>
        <template v-if="!student"
          ><button :disabled="busy || !code.trim()" @click="analyze"><Sparkles />Gemini 分析</button
          ><small>送出題名和程式碼，請勿包含密碼或金鑰。</small></template
        >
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
    </aside>
  </div>
</template>
