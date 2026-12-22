<script setup lang="ts">
import { nextTick, ref } from 'vue'
import type { Messages } from '../locale'
import Icon from './Icon.vue'

const props = defineProps<{ t: Messages; multiple: boolean; submitLabel: string; submitUrl: (url: string) => boolean }>()
const emit = defineEmits<{ files: [files: File[]] }>()
const tab = ref<'upload' | 'url'>('upload')
const url = ref('')
const error = ref(false)
const over = ref(false)
const urlInput = ref<HTMLInputElement>()

function openUrl() {
  tab.value = 'url'
  void nextTick(() => urlInput.value?.focus({ preventScroll: true }))
}
function choose(list: FileList | null | undefined) {
  if (list?.length) emit('files', Array.from(list))
}
function apply() {
  error.value = !props.submitUrl(url.value)
}
</script>

<template>
  <div class="vhe-form">
    <div class="vhe-tabs">
      <button type="button" :class="{ 'is-active': tab === 'upload' }" @click="tab = 'upload'">{{ t.uploadTab }}</button>
      <button type="button" :class="{ 'is-active': tab === 'url' }" @click="openUrl">{{ t.urlTab }}</button>
    </div>
    <label
      v-if="tab === 'upload'"
      class="vhe-drop"
      :class="{ 'is-over': over }"
      @dragover.prevent="over = true"
      @dragleave="over = false"
      @drop.prevent.stop="((over = false), choose($event.dataTransfer?.files))"
    >
      <Icon name="upload" />
      <span>{{ t.dropImage }}</span>
      <input type="file" accept="image/*" :multiple="multiple" @change="choose(($event.target as HTMLInputElement).files)" />
    </label>
    <div v-else class="vhe-form" @keydown.enter.prevent.stop="apply">
      <label class="vhe-field">
        <span>{{ t.url }}</span>
        <input ref="urlInput" v-model="url" type="text" inputmode="url" placeholder="https://" @input="error = false" />
      </label>
      <p v-if="error" class="vhe-error" role="alert">{{ t.errUrl }}</p>
      <button type="button" class="vhe-primary" @click="apply">{{ submitLabel }}</button>
    </div>
  </div>
</template>
