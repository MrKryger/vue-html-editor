<script setup lang="ts">
import { onMounted, ref } from 'vue'

const props = defineProps<{ label: string; value: string; submitLabel: string; error: string; multiline?: boolean; placeholder?: string; submit: (v: string) => boolean }>()
const text = ref(props.value)
const failed = ref(false)
const input = ref<HTMLInputElement | HTMLTextAreaElement>()
onMounted(() => input.value?.focus({ preventScroll: true }))
function apply() {
  failed.value = !props.submit(text.value)
}
</script>

<template>
  <div class="vhe-form" :class="{ 'is-wide': multiline }">
    <label class="vhe-field">
      <span>{{ label }}</span>
      <textarea
        v-if="multiline"
        ref="input"
        v-model="text"
        rows="8"
        spellcheck="false"
        :placeholder="placeholder"
        @keydown.ctrl.enter.prevent="apply"
        @keydown.meta.enter.prevent="apply"
      />
      <input v-else ref="input" v-model="text" type="text" :placeholder="placeholder" @input="failed = false" @keydown.enter.prevent.stop="apply" />
    </label>
    <p v-if="failed && error" class="vhe-error" role="alert">{{ error }}</p>
    <button type="button" class="vhe-primary" @click="apply">{{ submitLabel }}</button>
  </div>
</template>
