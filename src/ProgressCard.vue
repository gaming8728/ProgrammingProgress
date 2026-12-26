<script setup lang="ts">
import { Lock, GraduationCap, ArrowRight } from '@lucide/vue'
defineProps<{
  title?: string
  detail: string
  pending?: number
  progress: { text: string; rate: number }
  teacher?: boolean
}>()
</script>
<template>
  <button class="panel stack card" :class="{ soft: teacher && !title }">
    <div class="row">
      <component :is="title ? GraduationCap : Lock" />
      <div class="spacer">
        <h2>{{ title || '私人練習' }}</h2>
        <p>{{ detail }}</p>
      </div>
      <span v-if="pending" class="badge 待審核">待審核 {{ pending }}</span
      ><ArrowRight v-else />
    </div>
    <progress max="100" :value="progress.rate" />
    <div class="row">
      <span class="spacer">{{ teacher && title ? '班級作業：' : '' }}已完成 {{ progress.text }}</span
      ><strong>{{ title ? '進入班級' : '進入私人練習' }} →</strong>
    </div>
  </button>
</template>
