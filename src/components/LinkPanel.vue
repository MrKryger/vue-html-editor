<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { LinkData } from '../core/Editor'
import type { Messages } from '../locale'

const props = defineProps<{ initial: LinkData; editing: boolean; withText: boolean; t: Messages; submit: (d: LinkData) => boolean }>()
const href = ref(props.initial.href)
const text = ref(props.initial.text ?? '')
const newTab = ref(props.initial.newTab ?? false)
const error = ref(false)
const input = ref<HTMLInputElement>()
onMounted(() => input.value?.focus({ preventScroll: true }))

function apply() {
  error.value = !props.submit({ href: href.value, text: props.withText ? text.value.trim() : undefined, newTab: newTab.value })
}
</script>

<template>
  <!-- A div rather than a form: the editor is often placed inside a form, and nested forms are not allowed -->
  <div class="vhe-form" @keydown.enter.prevent.stop="apply">
    <label class="vhe-field">
      <span>{{ t.url }}</span>
      <input ref="input" v-model="href" type="text" inputmode="url" placeholder="https://" @input="error = false" />
    </label>
    <p v-if="error" class="vhe-error" role="alert">{{ t.badUrl }}</p>
    <label v-if="withText" class="vhe-field">
      <span>{{ t.linkText }}</span>
      <input v-model="text" type="text" />
    </label>
    <label class="vhe-check"><input v-model="newTab" type="checkbox" /> {{ t.newTab }}</label>
    <button type="button" class="vhe-primary" @click="apply">{{ editing ? t.save : t.insert }}</button>
  </div>
</template>
