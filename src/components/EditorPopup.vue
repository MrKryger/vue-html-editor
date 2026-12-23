<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{
  anchor: Element
  /** Editor root: coordinates are relative to it. */
  root: HTMLElement
  /** Document area: context panels stay within it. */
  bounds?: HTMLElement | null
  placement?: 'below' | 'above'
  /** Changes when the position has to be recalculated. */
  tick?: number
}>()

const el = ref<HTMLElement>()
// Until the first calculation, use opacity rather than visibility: a hidden field cannot receive focus
const pos = ref<Record<string, string>>({ left: '0px', top: '0px', opacity: '0' })
const GAP = 6

function place() {
  if (!el.value || !props.anchor.isConnected) return
  const root = props.root.getBoundingClientRect()
  const a = props.anchor.getBoundingClientRect()
  const { offsetWidth: w, offsetHeight: h } = el.value
  const vw = document.documentElement.clientWidth
  const vh = window.innerHeight

  let minTop = 0
  let maxBottom = vh
  let visible = true
  if (props.bounds) {
    const b = props.bounds.getBoundingClientRect()
    minTop = Math.max(0, b.top)
    visible = a.bottom > b.top && a.top < b.bottom
  }
  const above = a.top - h - GAP
  const below = a.bottom + GAP
  let top: number
  if (props.placement === 'above') {
    if (above >= minTop) top = above
    else if (below + h <= maxBottom) top = below
    else top = Math.max(minTop + GAP, maxBottom - h - GAP)
  } else top = below + h > maxBottom && above >= 0 ? above : below

  // Horizontally, stay inside the editor or, if it is narrow, inside the window
  const maxLeft = Math.min(vw, Math.max(root.right, root.left + w)) - w
  const left = Math.max(Math.max(0, root.left), Math.min(a.left, maxLeft))
  pos.value = {
    left: `${left - root.left - props.root.clientLeft}px`,
    top: `${top - root.top - props.root.clientTop}px`,
    visibility: visible ? 'visible' : 'hidden',
  }
}

let observer: ResizeObserver | undefined
onMounted(() => {
  place()
  observer = new ResizeObserver(place)
  observer.observe(el.value!)
  observer.observe(props.root)
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place, true)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', place, true)
})
watch(() => [props.anchor, props.tick], () => nextTick(place))
</script>

<template>
  <div ref="el" class="vhe-popup" :style="pos"><slot /></div>
</template>
