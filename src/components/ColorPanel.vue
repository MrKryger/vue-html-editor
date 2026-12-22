<script setup lang="ts">
import type { Messages } from '../locale'
defineProps<{ colors: string[]; current?: string; t: Messages }>()
const emit = defineEmits<{ pick: [color: string] }>()
</script>

<template>
  <div class="vhe-colors">
    <button
      v-for="c in colors"
      :key="c"
      type="button"
      class="vhe-swatch"
      :style="{ background: c }"
      :title="c"
      :aria-label="c"
      @mousedown.prevent
      @click="emit('pick', c)"
    />
  </div>
  <div class="vhe-row">
    <button type="button" class="vhe-textbtn" @mousedown.prevent @click="emit('pick', '')">{{ t.resetColor }}</button>
    <label class="vhe-custom-color">
      {{ t.customColor }}
      <input type="color" value="#1a5fb4" @change="emit('pick', ($event.target as HTMLInputElement).value)" />
    </label>
  </div>
</template>
