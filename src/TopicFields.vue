<script setup lang="ts">
import { encode, type defaults } from './lib/assignment'
defineProps<{
  assigning: boolean
  classes: { id: string; title: string; teaching: number }[]
  categories: string[]
  errors: Record<string, string>
  modal: string
}>()
const form = defineModel<Record<string, any>>('form', { required: true })
const settings = defineModel<ReturnType<typeof defaults>>('settings', { required: true })
defineEmits<{ remove: [] }>()
</script>
<template>
  <p>
    {{
      assigning
        ? '全班必交需審核，發布後所有學生皆須完成並送出給老師批改。'
        : '自己練習不計入班級進度，私人練習只有你能查看。'
    }}
  </p>
  <label
    >{{ assigning ? '作業' : '練習' }}標題<input maxlength="160" v-model.trim="form.title" /><small
      class="danger"
      >{{ errors.title }}</small
    ></label
  >
  <div class="row">
    <label class="spacer"
      >分類<input list="cats" v-model.trim="form.category" maxlength="40" /><datalist id="cats">
        <option v-for="k in new Set(categories)" :value="k" /></datalist
      ><small class="danger">{{ errors.category }}</small></label
    >
    <label v-if="assigning" class="spacer"
      >截止時間<input type="datetime-local" v-model="form.due" /><small class="danger">{{
        errors.due
      }}</small></label
    >
    <label v-else-if="!form.topic" class="spacer"
      >歸屬<select v-model="form.cid">
        <option value="">私人練習</option>
        <option v-for="c in classes.filter((c) => !c.teaching)" :value="c.id">{{ c.title }}</option>
      </select></label
    >
  </div>
  <label>題目連結<input type="url" placeholder="https://" v-model.trim="form.url" maxlength="2000" /></label>
  <label v-if="assigning"
    >測資或評分網站連結（選填）<input
      type="url"
      placeholder="https://"
      v-model.trim="settings.testUrl"
      maxlength="2000"
    /><small class="danger">{{ errors.testUrl }}</small></label
  >
  <label>題目說明<textarea rows="6" v-model="form.description" maxlength="4000" /></label>
  <details class="settings">
    <summary>本機測資（選填） · {{ settings.cases.length }} 筆</summary>
    <p>每筆填入標準輸入和預期輸出。學生可在自己的瀏覽器執行，所有測資都會公開給學生。</p>
    <div class="row" v-for="(test, i) in settings.cases">
      <label class="spacer">輸入 {{ i + 1 }}<textarea v-model="test.input" /></label>
      <label class="spacer">預期輸出<textarea v-model="test.expected" /></label>
      <button type="button" @click="settings.cases.splice(i, 1)">移除</button>
    </div>
    <button type="button" @click="settings.cases.push({ input: '', expected: '' })">＋ 新增測資</button>
    <small>{{ encode(form.description, settings).length }} / 4000 字（含說明與設定）</small>
  </details>
  <details class="settings">
    <summary>更多設定（選填）</summary>
    <label
      >程式語言<select v-model="settings.language">
        <option value="python">Python</option>
        <option value="cpp">C++</option>
        <option value="c">C</option>
      </select></label
    >
    <label>起始程式碼<textarea class="starter" v-model="settings.starter" /></label>

    <label v-if="assigning"><input type="checkbox" v-model="settings.required" /> 強制填寫解題思路</label>

    <label v-if="modal === '新增練習'">備註<textarea v-model="form.notes" /></label>
    <small>{{ encode(form.description, settings).length }} / 4000 字（含說明與設定）</small>
  </details>
  <p class="danger">{{ errors.url }}</p>
  <button v-if="modal === '編輯練習'" type="button" class="danger" @click="$emit('remove')">刪除練習</button>
</template>
