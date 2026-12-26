<script setup lang="ts">
import { onMounted, ref, nextTick } from 'vue'
import { CodeXml, Eye, Moon, Sun } from '@lucide/vue'
import Classroom from './Classroom.vue'
import { account, expired, api, message, warning } from './lib/client'
const name = ref(''),
  loginBox = ref<HTMLElement>(),
  loading = ref(true),
  dark = ref(localStorage.theme === 'dark')
function theme() {
  document.documentElement.classList.toggle('dark', dark.value)
  localStorage.theme = dark.value ? 'dark' : 'light'
}
theme()
function toggleTheme() {
  dark.value = !dark.value
  theme()
}
let googleId = ''
const popup = new URLSearchParams(window.location.search).get('signin') === 'popup'
const status = ref('')
const ready = ref(false)
const canLink = ref(false),
  linking = ref(false),
  linkBox = ref<HTMLElement>()
const login = ref(''),
  password = ref(''),
  confirmation = ref(''),
  visible = ref(false),
  register = ref(false),
  sending = ref(false)
async function accept(u: any) {
  if (account.value && account.value !== u.id) {
    await api('logout')
    throw Error('請選擇原帳號以復原未儲存的內容。')
  }
  warning.value = password.value = confirmation.value = ''
  visible.value = register.value = false
  account.value = u.id
  name.value = u.name
  canLink.value = u.canLink
  expired.value = linking.value = false
}
function switchForm() {
  register.value = !register.value
  confirmation.value = password.value = warning.value = ''
  visible.value = false
}
async function signIn() {
  if (register.value && confirmation.value !== password.value) return
  sending.value = true
  try {
    await accept(
      register.value
        ? await api('register', login.value, password.value, confirmation.value)
        : await api('password', login.value, password.value),
    )
  } catch (e) {
    message(e)
  } finally {
    sending.value = false
  }
}
async function bind() {
  linking.value = !linking.value
  await nextTick()
  if (linking.value && ready.value) renderButton(linkBox.value)
}
function switchLogin() {
  if (account.value) return
  const url = new URL(window.location.href)
  if (popup) url.searchParams.delete('signin')
  else url.searchParams.set('signin', 'popup')
  window.location.replace(url.href)
}
function showButton() {
  const google = (window as any).google
  if (!google?.accounts?.id || !loginBox.value) throw Error('Google 登入元件無法使用。')
  google.accounts.id.initialize({
    client_id: googleId,
    use_fedcm_for_button: !popup,
    callback: async ({ credential }: { credential: string }) => {
      status.value = '正在驗證 Google 帳號…'
      try {
        if (linking.value && !expired.value && account.value) {
          await api('link', credential)
          canLink.value = linking.value = false
          warning.value = 'Google 帳號已綁定'
        } else await accept(await api('login', credential))
      } catch (e) {
        message(e)
      } finally {
        status.value = ''
      }
    },
  })
  renderButton()
}
function renderButton(box = loginBox.value) {
  if (!box) return
  box.replaceChildren()
  status.value = ''
  ;(window as any).google.accounts.id.renderButton(box, {
    click_listener: () => {
      warning.value = ''
      status.value = '等待 Google 確認… 若未出現帳號選單，請允許彈出式視窗後再試。'
    },
    theme: 'outline',
    size: 'large',
    width: 260,
    locale: 'zh_TW',
  })
  ready.value = true
}
async function start() {
  loading.value = true
  warning.value = ''
  try {
    const { user, clientId } = await api('session')
    if (user) {
      account.value = user.id
      name.value = user.name
      canLink.value = user.canLink
    }
    googleId = clientId
    if (!clientId) return
    await nextTick()
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.onload = () => {
      try {
        showButton()
      } catch (e) {
        message(e)
      }
    }
    s.onerror = () => {
      if (!account.value || expired.value)
        warning.value = '無法載入 Google 登入，請檢查網路或內容封鎖設定後重試。'
    }
    document.head.appendChild(s)
  } catch (e) {
    message(e)
  } finally {
    loading.value = false
  }
}
async function logout() {
  if (!confirm('確定登出？尚未儲存的內容將會捨棄。')) return
  try {
    await api('logout')
    location.replace('/')
  } catch (e) {
    message(e)
  }
}
onMounted(start)
const demo = ref(2)
const samples = [
  [
    '雙迴圈',
    'for (let i = 0; i < a.length; i++) {\n  for (let j = i + 1; j < a.length; j++) {\n    if (a[i] + a[j] === target) return [i, j]\n  }\n}',
  ],
  [
    '建立索引',
    'const index = new Map()\nfor (const [i, n] of a.entries()) {\n  const j = index.get(target - n)\n  if (j !== undefined) return [j, i]\n  index.set(n, i)\n}',
  ],
  [
    '有序陣列 · 雙指標',
    'let l = 0, r = a.length - 1\nwhile (l < r) {\n  const sum = a[l] + a[r]\n  if (sum === target) return [l, r]\n  if (sum < target) l++\n  else r--\n}',
  ],
] as const
</script>
<template>
  <header v-if="!account || expired">
    <div class="wrap row">
      <strong class="logo"><CodeXml />CodeMentor</strong><span class="spacer" /><button
        title="切換明暗"
        @click="toggleTheme"
      >
        <Sun v-if="dark" /><Moon v-else />
      </button>
    </div>
  </header>
  <div v-if="warning" class="alert" role="alert" @click="warning = ''">{{ warning }} ×</div>
  <main v-show="!account || expired" class="landing wrap">
    <section class="stack">
      <h1>{{ expired ? '重新登入，繼續編輯' : '每一版，都是進步。' }}</h1>
      <p>
        {{
          expired
            ? '請使用原帳號登入。未儲存的內容仍在此分頁，請勿重新整理。'
            : '管理班級作業、記錄解題思路，和老師一起回顧每一次修改。'
        }}
      </p>
      <div class="panel stack login">
        <p v-if="loading">確認登入狀態…</p>
        <button v-else-if="!googleId && warning" @click="start">重新連線</button>
        <form v-if="!loading" @submit.prevent="signIn" class="stack">
          <div class="switch" v-if="!account">
            <button
              v-for="(title, i) in ['登入帳號', '註冊帳號']"
              type="button"
              :class="{ chosen: register === !!i }"
              :disabled="sending"
              @click="register !== !!i && switchForm()"
            >
              {{ title }}
            </button>
          </div>
          <label
            >{{ register ? 'Gmail 地址' : 'Email'
            }}<input
              v-model.trim="login"
              required
              autocomplete="username"
              inputmode="email"
              autocapitalize="none"
              :spellcheck="false"
              :type="register ? 'email' : 'text'"
              :pattern="register ? '[a-zA-Z0-9.]+@[gG][mM][aA][iI][lL][.][cC][oO][mM]' : undefined"
              :title="register ? '請使用 @gmail.com 地址' : '信箱或帳號'"
              placeholder="name@gmail.com"
          /></label>
          <label
            >密碼<input
              v-model="password"
              :type="visible ? 'text' : 'password'"
              required
              :minlength="register ? 10 : 7"
              maxlength="128"
              :autocomplete="register ? 'new-password' : 'current-password'"
              :placeholder="register ? '10–128 字元' : '請輸入密碼'" /><button
              class="plain eye"
              type="button"
              :aria-pressed="visible"
              @click="visible = !visible"
            >
              <Eye :aria-label="visible ? '隱藏密碼' : '顯示密碼'" /></button
          ></label>
          <label v-if="register"
            >確認密碼<input
              v-model="confirmation"
              :type="visible ? 'text' : 'password'"
              required
              autocomplete="new-password"
              maxlength="128"
              placeholder="再次輸入密碼"
          /></label>
          <div v-if="register && confirmation && confirmation !== password" role="alert">
            兩次輸入的密碼不一致
          </div>

          <div class="row">
            <button class="primary" :disabled="sending || (register && password !== confirmation)">
              {{ register ? '建立帳號' : '登入教室' }}
            </button>
          </div>
        </form>
        <div ref="loginBox" class="google"></div>
        <div role="status" aria-live="polite">{{ status }}</div>
        <div v-if="!loading && googleId" class="row">
          <button v-if="!ready" class="plain" @click="start">重新載入 Google 登入</button>
          <button v-else class="plain" @click="renderButton()">重試登入</button>
          <button v-if="!account" class="plain" @click="switchLogin">
            {{ popup ? '改用瀏覽器登入' : '改用彈出式視窗' }}
          </button>
        </div>

        <div v-if="!register && !account" class="row">
          <button
            v-for="role in ['student', 'teacher']"
            :disabled="sending"
            @click="
              () => {
                login = role + '@code.mentor'
                password = role
                warning = ''
              }
            "
          >
            示範帳號：{{ role === 'student' ? '學生' : '老師' }}
          </button>
        </div>
        <center v-if="!register">使用註冊信箱或示範帳號登入</center>
      </div>
    </section>
    <section class="panel sample">
      <div class="row">
        <strong>陣列雙指標練習 · twoSum.js</strong><span class="spacer" /><button
          v-for="(_, i) in samples"
          :class="{ chosen: i === demo }"
          @click="demo = i"
        >
          v{{ i + 1 }}</button
        ><span v-if="demo === 2" class="badge 已核准">已核准</span>
      </div>
      <pre><em>// v{{demo+1}} · {{samples[demo]![0]}}</em>
function solve(a, target) {
<span v-for="(line,i) in samples[demo]![1].split('\n')"><b>{{i+2}}</b>  {{line}}<br></span>}</pre>
      <div class="row">
        <div class="spacer">
          <strong>學生解題思路</strong>
          <p>
            {{
              ['逐對比對兩數之和。', '用索引查找差值。', '從陣列兩端向中間逼近，將時間複雜度降至 O(n)。'][
                demo
              ]
            }}
          </p>
        </div>
        <div class="spacer">
          <strong>老師批改回饋</strong>
          <p>
            {{
              ['試著減少重複比對。', '還能利用排序特性節省空間嗎？', '邊界條件很清楚，這版可以直接通過！'][
                demo
              ]
            }}
          </p>
        </div>
      </div>
    </section>
  </main>
  <div v-if="account" v-show="!expired">
    <Classroom
      :name="name"
      :dark="dark"
      :linkable="canLink && ready"
      @theme="toggleTheme"
      @logout="logout"
      @bind="bind"
      ><div v-show="linking" class="panel">
        請選擇要綁定的 Google 帳號
        <div ref="linkBox" />
        {{ status }}
      </div></Classroom
    >
  </div>
</template>
