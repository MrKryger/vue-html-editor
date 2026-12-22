<script setup lang="ts">
import { ref } from 'vue'
import type { Messages } from '../locale'

defineProps<{ t: Messages }>()
const emit = defineEmits<{ pick: [rows: number, cols: number, header: boolean] }>()
const ROWS = 8
const COLS = 10
const hover = ref([0, 0])
const header = ref(true)
</script>

<template>
  <div class="vhe-form">
    <div class="vhe-grid" :style="{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }" @mouseleave="hover = [0, 0]">
      <template v-for="r in ROWS" :key="r">
        <button
          v-for="c in COLS"
          :key="c"
          type="button"
          :class="{ 'is-on': r <= hover[0] && c <= hover[1] }"
          :aria-label="`${r} × ${c}`"
          @mousedown.prevent
          @mouseenter="hover = [r, c]"
          @focus="hover = [r, c]"
          @click="emit('pick', r, c, header)"
        />
      </template>
    </div>
    <div class="vhe-grid-label">{{ hover[0] ? `${hover[0]} × ${hover[1]}` : '\u00a0' }}</div>
    <label class="vhe-check"><input v-model="header" type="checkbox" /> {{ t.headerRow }}</label>
  </div>
</template>
