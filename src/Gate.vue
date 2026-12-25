<script setup lang="ts">
import { onMounted, ref, nextTick } from 'vue'
import { CodeXml, LogOut, Moon, Sun } from '@lucide/vue'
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
function showButton() {
  const google = (window as any).google
  if (!google || !loginBox.value) return
  google.accounts.id.initialize({
    client_id: googleId,
    callback: async ({ credential }: { credential: string }) => {
      try {
        const u = await api('login', credential)
        if (account.value && account.value !== u.id) {
          await api('logout')
          warning.value = '請選擇原帳號以復原未儲存的內容。'
          return
        }
        warning.value = ''
        account.value = u.id
        name.value = u.name
        expired.value = false
      } catch (e) {
        message(e)
      }
    },
  })
  google.accounts.id.renderButton(loginBox.value, {
    theme: 'outline',
    size: 'large',
    width: 260,
    locale: 'zh_TW',
  })
}
async function start() {
  try {
    const { user, clientId } = await api('session')
    if (user) {
      account.value = user.id
      name.value = user.name
    }
    googleId = clientId
    if (!clientId) throw Error('尚未設定 Google 登入，請聯絡管理員。')
    await nextTick()
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.onload = showButton
    s.onerror = () => (warning.value = '無法載入 Google 登入，請重新整理。')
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
    location.replace(location.pathname)
  } catch (e) {
    message(e)
  }
}
onMounted(start)
</script>
<template>
  <header>
    <div class="wrap row">
      <strong class="logo"><CodeXml />CodeMentor</strong><span class="spacer"></span
      ><span v-if="!expired" class="muted">{{ name }}</span
      ><button class="icon" aria-label="切換明暗" @click="toggleTheme">
        <Sun v-if="dark" /><Moon v-else /></button
      ><button v-if="account" class="plain" @click="logout"><LogOut />登出</button>
    </div>
  </header>
  <div v-if="warning" class="alert" role="alert" @click="warning = ''">{{ warning }}　×</div>
  <main v-show="!account || expired" class="landing wrap">
    <section>
      <small>CODEMENTOR　/　程式學習教室</small>
      <h1>{{ expired ? '重新登入，繼續編輯' : '每一版，都是進步。' }}</h1>
      <p>
        {{
          expired
            ? '請使用原帳號登入。未儲存的內容仍在此分頁，請勿重新整理。'
            : '管理班級作業、記錄解題思路，和老師一起回顧每一次修改。'
        }}
      </p>
      <p v-if="loading">正在確認登入狀態…</p>
      <div ref="loginBox" class="google"></div>
    </section>
    <div class="art" aria-hidden="true">
      <div>
        <i></i><i></i><i></i>
        <pre><b>function</b> solve(input) {
  <b>const</b> steps = []
  <em>// 找到自己的解法</em>
  <b>return</b> steps
}</pre>
        <span>✓　已儲存新版本</span>
      </div>
    </div>
  </main>
  <div v-if="account" v-show="!expired" id="classroom"><Classroom /></div>
</template>
