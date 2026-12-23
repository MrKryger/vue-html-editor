<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Editor, initialState, type Align, type EditorState, type ImageAlign, type ImageErrorCode, type LinkData } from '../core/Editor'
import { sanitizeHtml } from '../core/sanitize'
import { stripBlockWhitespace } from '../core/dom'
import { en, ru, type Messages } from '../locale'
import { optionsKey, resolveProps, type HtmlEditorProps } from '../options'
import type { ToolbarItem } from '../types'
import ColorPanel from './ColorPanel.vue'
import EditorPopup from './EditorPopup.vue'
import FieldPanel from './FieldPanel.vue'
import ImagePanel from './ImagePanel.vue'
import LinkPanel from './LinkPanel.vue'
import TablePicker from './TablePicker.vue'
import ToolButton from './ToolButton.vue'
import type { IconName } from './icons'

// Defaults are deliberately undefined: this shows that a prop was not passed,
// so the plugin option can be used, and then the built-in value.
const own = withDefaults(defineProps<HtmlEditorProps>(), { modelValue: '', counter: undefined })
const props = resolveProps(own, inject(optionsKey, {}))

const emit = defineEmits<{
  'update:modelValue': [html: string]
  focus: []
  blur: []
  ready: [editor: Editor]
  imageUploaded: [url: string, file: File]
  imageError: [code: ImageErrorCode, error?: unknown]
}>()

const t = computed<Messages>(() =>
  props.locale === 'ru' ? ru : props.locale === 'en' ? en : { ...ru, ...(props.locale as Partial<Messages>) },
)

const rootEl = ref<HTMLElement>()
const contentEl = ref<HTMLElement>()
const barEl = ref<HTMLElement>()
const editor = shallowRef<Editor>()
const state = shallowRef<EditorState>(initialState())
const focused = ref(false)
const fullscreen = ref(false)
const codeView = ref(false)
const codeText = ref('')
const error = ref('')
/** Redraw counter: scrolling, resizing and document edits. */
const tick = ref(0)
const stats = ref({ chars: 0, words: 0 })
let lastEmitted = props.modelValue
let codeInitial = ''

type PopupName =
  | 'paragraph' | 'fontFamily' | 'fontSize' | 'color' | 'background' | 'align' | 'link' | 'image' | 'table' | 'insertHtml'
  | 'row' | 'column' | 'cellColor' | 'valign' | 'tableStyle' | 'imageAlign' | 'imageReplace' | 'imageAlt' | 'imageSize'
const popup = shallowRef<{ name: PopupName; anchor: Element; context: boolean } | null>(null)

const css = (v?: number | string) => (typeof v === 'number' ? `${v}px` : v)
const contentStyle = computed(() =>
  fullscreen.value ? {} : { height: css(props.height), minHeight: css(props.minHeight), maxHeight: css(props.maxHeight) },
)

// --- Lifecycle ---------------------------------------------------------------

function send(html: string) {
  if (html === lastEmitted) return
  lastEmitted = html
  emit('update:modelValue', html)
}

let resize: ResizeObserver | undefined
onMounted(() => {
  const el = contentEl.value!
  try {
    document.execCommand('defaultParagraphSeparator', false, 'p')
  } catch {
    /* not supported: the browser uses its default */
  }
  const ed = new Editor(el, {
    get sanitize() {
      return { allowedTags: props.allowedTags, allowedAttrs: props.allowedAttrs }
    },
    get uploadImage() {
      return props.uploadImage
    },
    get maxImageSize() {
      return props.maxImageSize
    },
    onChange: (html) => {
      send(html)
      count()
    },
    onState: (s) => {
      state.value = s
      tick.value++
    },
    onImageError: showImageError,
    onImageUploaded: (url, file) => emit('imageUploaded', url, file),
    onLinkShortcut: () => openPopup('link', linkAnchor(), false),
  })
  editor.value = ed
  ed.setHtml(props.modelValue ?? '')
  count()
  resize = new ResizeObserver(() => tick.value++)
  resize.observe(el)
  document.addEventListener('mousedown', onOutside, true)
  emit('ready', ed)
})

onBeforeUnmount(() => {
  editor.value?.destroy()
  resize?.disconnect()
  document.removeEventListener('mousedown', onOutside, true)
  if (fullscreen.value) document.documentElement.classList.remove('vhe-lock')
})

watch(
  () => props.modelValue,
  (v) => {
    const html = v ?? ''
    if (html === lastEmitted || !editor.value) return
    lastEmitted = html
    popup.value = null
    editor.value.setHtml(html)
    if (codeView.value) codeText.value = codeInitial = editor.value.getFormattedHtml()
    count()
  },
)
watch(() => props.disabled, () => (popup.value = null))

function count() {
  const text = editor.value?.getText().trim() ?? ''
  stats.value = { chars: text.replace(/\n/g, '').length, words: text ? text.split(/\s+/).length : 0 }
}

function onOutside(e: MouseEvent) {
  if (popup.value && !(e.target as Element).closest?.('.vhe-popup') && !popup.value.anchor.contains(e.target as Node)) popup.value = null
}

function onFocusin() {
  if (!focused.value) {
    focused.value = true
    emit('focus')
  }
}
function onFocusout(e: FocusEvent) {
  if (rootEl.value?.contains(e.relatedTarget as Node | null)) return
  // A panel with a field has closed: focus returns to the document in the same tick
  setTimeout(() => {
    if (!focused.value || rootEl.value?.contains(document.activeElement)) return
    focused.value = false
    emit('blur')
  })
}

function onEscape(e: KeyboardEvent) {
  if (popup.value) {
    e.stopPropagation()
    closePopup()
  } else if (fullscreen.value) toggleFullscreen()
}

function showImageError(code: ImageErrorCode, err?: unknown) {
  emit('imageError', code, err)
  const m = t.value
  const text = { type: m.errType, size: m.errSize, upload: m.errUpload, url: m.errUrl }[code]
  error.value = text.replace('{max}', String(Math.round((props.maxImageSize / 1024 / 1024) * 10) / 10))
}

// --- Popups ------------------------------------------------------------------

function openPopup(name: PopupName, anchor: Element, context: boolean) {
  if (popup.value?.name === name && popup.value.anchor === anchor) return closePopup()
  popup.value = null
  void nextTick(() => (popup.value = { name, anchor, context }))
}
function closePopup() {
  popup.value = null
  editor.value?.focus()
}
/** Runs an action and closes the panel. */
function run(fn: (ed: Editor) => void) {
  popup.value = null
  const ed = editor.value
  if (!ed) return
  fn(ed)
  // The field of a closing panel disappears together with the focus, so return focus to the document
  if (!codeView.value && !contentEl.value?.contains(document.activeElement)) ed.focus()
}

const linkAnchor = (): Element => state.value.link ?? barEl.value!.querySelector('[data-item="link"]') ?? barEl.value!

const linkInitial = (): LinkData => {
  const a = state.value.link
  if (a) return { href: a.getAttribute('href') ?? '', text: a.textContent ?? '', newTab: a.target === '_blank' }
  return { href: '', text: editor.value?.selectedText() ?? '' }
}
const linkWithText = () => !state.value.image && !state.value.cells.length && !state.value.link?.querySelector('*')

function submitLink(d: LinkData) {
  const ok = editor.value!.setLink(d)
  if (ok) popup.value = null
  return ok
}
function submitImageUrl(url: string) {
  const ed = editor.value!
  if (!url.trim()) return false
  if (popup.value?.name === 'imageReplace') {
    ed.updateImage({ src: url })
    ed.focus()
  } else if (!ed.insertImage(url)) {
    error.value = ''
    return false
  }
  popup.value = null
  return true
}
function submitFiles(files: File[]) {
  const replace = popup.value?.name === 'imageReplace'
  run((ed) => void (replace ? ed.replaceImageFile(files[0]) : ed.insertImageFiles(files)))
}
function submitWidth(v: string) {
  const m = /^(\d+(?:[.,]\d+)?)\s*(px|%)?$/.exec(v.trim())
  if (v.trim() && !m) return false
  run((ed) => ed.updateImage({ width: m ? `${m[1].replace(',', '.')}${m[2] ?? 'px'}` : '' }))
  return true
}

// --- Source mode and fullscreen ----------------------------------------------

function cleanCode(html: string) {
  const box = document.createElement('template')
  box.innerHTML = sanitizeHtml(html, { allowedTags: props.allowedTags, allowedAttrs: props.allowedAttrs })
  stripBlockWhitespace(box.content)
  return box.innerHTML
}
function toggleCode() {
  popup.value = null
  const ed = editor.value!
  if (!codeView.value) {
    codeText.value = codeInitial = ed.getFormattedHtml()
    codeView.value = true
    return
  }
  codeView.value = false
  if (codeText.value !== codeInitial) {
    ed.replaceHtml(codeText.value)
    // The sanitized code may differ from what has already been emitted
    send(ed.getHtml())
  }
  void nextTick(() => ed.focus())
}
function onCodeInput() {
  send(cleanCode(codeText.value))
}
function toggleFullscreen() {
  fullscreen.value = !fullscreen.value
  document.documentElement.classList.toggle('vhe-lock', fullscreen.value)
  void nextTick(() => tick.value++)
}

// --- Toolbar -----------------------------------------------------------------

interface Button {
  icon?: IconName
  title: string
  active?: boolean
  disabled?: boolean
  menu?: PopupName
  label?: string
  swatch?: string
  press?: (ed: Editor) => void
}

const alignIcon: Record<Align, IconName> = { left: 'alignLeft', center: 'alignCenter', right: 'alignRight', justify: 'alignJustify' }
const blocks = ['p', 'h1', 'h2', 'h3', 'h4', 'pre'] as const

const currentFont = computed(() => {
  const first = (s: string) => s.split(',')[0].replace(/["']/g, '').trim().toLowerCase()
  const f = first(state.value.fontFamily)
  return props.fonts.find((o) => first(o.value) === f)?.label ?? t.value.fontFamily
})

function button(item: ToolbarItem): Button | null {
  const m = t.value
  const s = state.value
  switch (item) {
    case 'undo': return { icon: 'undo', title: m.undo, disabled: !s.canUndo, press: (e) => e.undo() }
    case 'redo': return { icon: 'redo', title: m.redo, disabled: !s.canRedo, press: (e) => e.redo() }
    case 'paragraph': return { title: m.paragraph, menu: 'paragraph', label: m[(s.block in m ? s.block : 'p') as 'p'] }
    case 'fontFamily': return { title: m.fontFamily, menu: 'fontFamily', label: currentFont.value }
    case 'fontSize': return { title: m.fontSize, menu: 'fontSize', label: String(Math.round(parseFloat(s.fontSize)) || '–') }
    case 'bold': return { icon: 'bold', title: `${m.bold} (Ctrl+B)`, active: s.bold, press: (e) => e.toggleInline('bold') }
    case 'italic': return { icon: 'italic', title: `${m.italic} (Ctrl+I)`, active: s.italic, press: (e) => e.toggleInline('italic') }
    case 'underline': return { icon: 'underline', title: `${m.underline} (Ctrl+U)`, active: s.underline, press: (e) => e.toggleInline('underline') }
    case 'strike': return { icon: 'strike', title: m.strike, active: s.strikeThrough, press: (e) => e.toggleInline('strikeThrough') }
    case 'sub': return { icon: 'sub', title: m.sub, active: s.subscript, press: (e) => e.toggleInline('subscript') }
    case 'sup': return { icon: 'sup', title: m.sup, active: s.superscript, press: (e) => e.toggleInline('superscript') }
    case 'color': return { icon: 'color', title: m.color, menu: 'color', swatch: s.color }
    case 'background': return { icon: 'background', title: m.background, menu: 'background', swatch: s.background }
    case 'clear': return { icon: 'clear', title: m.clear, press: (e) => e.clearFormat() }
    case 'align': return { icon: alignIcon[s.align], title: m.align, menu: 'align' }
    case 'ul': return { icon: 'ul', title: m.ul, active: s.list === 'ul', press: (e) => e.toggleList('ul') }
    case 'ol': return { icon: 'ol', title: m.ol, active: s.list === 'ol', press: (e) => e.toggleList('ol') }
    case 'indent': return { icon: 'indent', title: m.indent, press: (e) => e.indent(1) }
    case 'outdent': return { icon: 'outdent', title: m.outdent, press: (e) => e.indent(-1) }
    case 'quote': return { icon: 'quote', title: m.quote, active: s.quote, press: (e) => e.toggleQuote() }
    case 'link': return { icon: 'link', title: `${m.link} (Ctrl+K)`, active: !!s.link, menu: 'link' }
    case 'image': return { icon: 'image', title: m.image, menu: 'image' }
    case 'table': return { icon: 'table', title: m.table, menu: 'table' }
    case 'hr': return { icon: 'hr', title: m.hr, press: (e) => e.insertHr() }
    case 'insertHtml': return { icon: 'html', title: m.insertHtml, menu: 'insertHtml' }
    case 'code': return { icon: 'code', title: m.code, active: codeView.value, press: toggleCode }
    case 'fullscreen':
      return { icon: fullscreen.value ? 'exitFullscreen' : 'fullscreen', title: fullscreen.value ? m.exitFullscreen : m.fullscreen, press: toggleFullscreen }
    default: {
      const c = props.customButtons[item]
      return c ? { title: c.title, press: c.action } : null
    }
  }
}

const groups = computed(() =>
  props.toolbar.map((g) =>
    g.flatMap((item) => {
      const b = button(item)
      if (!b) return []
      const always = item === 'fullscreen' || (item === 'code' && !props.disabled)
      return [{ item, ...b, disabled: b.disabled || (!always && (props.disabled || codeView.value)), custom: props.customButtons[item] }]
    }),
  ),
)

function press(b: Button, el: HTMLElement) {
  if (b.menu) openPopup(b.menu, el, false)
  else run(b.press!)
}

const aligns: { value: Align; icon: IconName; key: keyof Messages }[] = [
  { value: 'left', icon: 'alignLeft', key: 'alignLeft' },
  { value: 'center', icon: 'alignCenter', key: 'alignCenter' },
  { value: 'right', icon: 'alignRight', key: 'alignRight' },
  { value: 'justify', icon: 'alignJustify', key: 'alignJustify' },
]
const imageAligns: { value: ImageAlign; icon: IconName; key: keyof Messages }[] = [
  { value: 'none', icon: 'paragraph', key: 'imgNone' },
  { value: 'left', icon: 'imgLeft', key: 'imgLeft' },
  { value: 'center', icon: 'imgCenter', key: 'imgCenter' },
  { value: 'right', icon: 'imgRight', key: 'imgRight' },
]
const tableClasses = [
  { name: 'vhe-striped', key: 'striped' },
  { name: 'vhe-dashed', key: 'dashed' },
  { name: 'vhe-borderless', key: 'borderless' },
] as const

// --- Context panels and image frame ------------------------------------------

const context = computed<{ kind: 'image' | 'link' | 'table'; el: Element } | null>(() => {
  const s = state.value
  if (!focused.value || codeView.value || props.disabled) return null
  if (popup.value && !popup.value.context) return null
  if (s.image) return { kind: 'image', el: s.image }
  if (s.link && !s.hasSelection && !s.cells.length) return { kind: 'link', el: s.link }
  if (s.table) return { kind: 'table', el: s.table }
  return null
})

const frame = computed(() => {
  void tick.value
  const img = state.value.image
  const body = contentEl.value?.parentElement
  if (!img?.isConnected || !body || codeView.value || props.disabled) return null
  const a = img.getBoundingClientRect()
  const b = body.getBoundingClientRect()
  return { left: `${a.left - b.left}px`, top: `${a.top - b.top}px`, width: `${a.width}px`, height: `${a.height}px` }
})
const frameLabel = ref('')

function startResize(e: PointerEvent, dir: 1 | -1) {
  const img = state.value.image
  if (!img) return
  e.preventDefault()
  const handle = e.currentTarget as HTMLElement
  handle.setPointerCapture(e.pointerId)
  const x0 = e.clientX
  const w0 = img.getBoundingClientRect().width
  const max = img.parentElement!.clientWidth || Infinity
  let width = 0
  const move = (ev: PointerEvent) => {
    width = Math.round(Math.max(24, Math.min(max, w0 + (ev.clientX - x0) * dir)))
    img.style.width = `${width}px`
    img.style.height = ''
    frameLabel.value = `${width} × ${Math.round(img.getBoundingClientRect().height)}`
    tick.value++
  }
  const up = () => {
    handle.removeEventListener('pointermove', move)
    frameLabel.value = ''
    if (width) editor.value?.updateImage({ width: `${width}px` })
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', up, { once: true })
  handle.addEventListener('pointercancel', up, { once: true })
}

const openLink = () => state.value.link && window.open(state.value.link.href, '_blank', 'noopener')

defineExpose({
  /** Core instance with all commands. */
  editor,
  focus: () => editor.value?.focus(),
  getHtml: () => editor.value?.getHtml() ?? '',
  setHtml: (html: string) => editor.value?.replaceHtml(html),
  insertHtml: (html: string) => editor.value?.insertHtml(html),
  insertImage: (url: string, alt?: string) => editor.value?.insertImage(url, alt),
  insertTable: (rows: number, cols: number, header?: boolean) => editor.value?.insertTable(rows, cols, header),
  undo: () => editor.value?.undo(),
  redo: () => editor.value?.redo(),
  toggleCode,
  toggleFullscreen,
})
</script>

<template>
  <div
    ref="rootEl"
    class="vhe"
    :class="{ 'is-focused': focused, 'is-disabled': disabled, 'is-fullscreen': fullscreen }"
    @focusin="onFocusin"
    @focusout="onFocusout"
    @keydown.esc="onEscape"
  >
    <div ref="barEl" class="vhe-toolbar" role="toolbar" :aria-label="t.editorLabel">
      <div v-for="(g, i) in groups" :key="i" class="vhe-group">
        <ToolButton
          v-for="b in g"
          :key="b.item"
          :data-item="b.item"
          :title="b.title"
          :icon="b.icon"
          :active="b.active || (!!popup && !popup.context && popup.name === b.menu)"
          :disabled="b.disabled"
          :menu="!!b.menu && !['link', 'image', 'insertHtml'].includes(b.menu)"
          :swatch="b.swatch"
          @press="press(b, $event)"
        >
          <span v-if="b.label" class="vhe-btn-label" :class="`is-${b.item}`">{{ b.label }}</span>
          <!-- eslint-disable-next-line vue/no-v-html -- the icon is provided by the developer -->
          <span v-else-if="b.custom?.icon" class="vhe-custom-icon" v-html="b.custom.icon" />
          <span v-else-if="b.custom" class="vhe-btn-label">{{ b.custom.title }}</span>
        </ToolButton>
      </div>
      <slot name="toolbar-end" :editor="editor" :state="state" />
    </div>

    <div class="vhe-body">
      <div
        v-show="!codeView"
        ref="contentEl"
        class="vhe-content vhe-view"
        :class="{ 'is-empty': state.empty }"
        :contenteditable="!disabled"
        role="textbox"
        aria-multiline="true"
        :aria-label="t.editorLabel"
        :data-placeholder="props.placeholder"
        :style="contentStyle"
        @scroll.passive="tick++"
      />
      <textarea
        v-if="codeView"
        v-model="codeText"
        class="vhe-code"
        spellcheck="false"
        :aria-label="t.code"
        :style="contentStyle"
        @input="onCodeInput"
      />
      <div v-if="frame" class="vhe-layer">
        <div class="vhe-frame" :style="frame">
          <i class="is-nw" @pointerdown="startResize($event, -1)" />
          <i class="is-ne" @pointerdown="startResize($event, 1)" />
          <i class="is-sw" @pointerdown="startResize($event, -1)" />
          <i class="is-se" @pointerdown="startResize($event, 1)" />
          <span v-if="frameLabel" class="vhe-frame-label">{{ frameLabel }}</span>
        </div>
      </div>
      <div v-if="state.uploading" class="vhe-status" role="status">{{ t.uploading }}</div>
      <div v-if="error" class="vhe-status is-error" role="alert">
        {{ error }}
        <button type="button" class="vhe-btn" :aria-label="t.closeError" @click="error = ''">×</button>
      </div>
    </div>

    <div v-if="props.counter" class="vhe-footer">
      <span>{{ t.words }}: {{ stats.words }}</span>
      <span>{{ t.chars }}: {{ stats.chars }}</span>
    </div>

    <!-- Context panel of the selected object -->
    <EditorPopup
      v-if="context && rootEl"
      :key="context.kind"
      class="vhe-context"
      :anchor="context.el"
      :root="rootEl"
      :bounds="contentEl"
      :placement="context.kind === 'link' ? 'below' : 'above'"
      :tick="tick"
    >
      <template v-if="context.kind === 'table'">
        <ToolButton icon="header" :title="t.headerRow" :active="state.hasHeader" @press="run((e) => e.toggleTableHeader())" />
        <ToolButton icon="row" :title="t.row" menu @press="openPopup('row', $event, true)" />
        <ToolButton icon="column" :title="t.column" menu @press="openPopup('column', $event, true)" />
        <span class="vhe-sep" />
        <ToolButton icon="merge" :title="t.merge" :disabled="!state.canMerge" @press="run((e) => e.mergeCells())" />
        <ToolButton icon="splitV" :title="t.splitV" :disabled="state.cells.length > 1" @press="run((e) => e.splitCell('columns'))" />
        <ToolButton icon="splitH" :title="t.splitH" :disabled="state.cells.length > 1" @press="run((e) => e.splitCell('rows'))" />
        <span class="vhe-sep" />
        <ToolButton icon="fill" :title="t.cellColor" menu @press="openPopup('cellColor', $event, true)" />
        <ToolButton icon="valign" :title="t.valign" menu @press="openPopup('valign', $event, true)" />
        <ToolButton icon="tableStyle" :title="t.tableStyle" menu @press="openPopup('tableStyle', $event, true)" />
        <span class="vhe-sep" />
        <ToolButton icon="trash" :title="t.deleteTable" @press="run((e) => e.deleteTable())" />
      </template>

      <template v-else-if="context.kind === 'image'">
        <ToolButton icon="replace" :title="t.replace" @press="openPopup('imageReplace', $event, true)" />
        <ToolButton icon="imgCenter" :title="t.align" menu @press="openPopup('imageAlign', $event, true)" />
        <ToolButton icon="size" :title="t.size" @press="openPopup('imageSize', $event, true)" />
        <ToolButton icon="alt" :title="t.alt" @press="openPopup('imageAlt', $event, true)" />
        <ToolButton icon="link" :title="t.link" :active="!!state.link" @press="openPopup('link', $event, true)" />
        <ToolButton v-if="state.link" icon="unlink" :title="t.unlink" @press="run((e) => e.unlink())" />
        <span class="vhe-sep" />
        <ToolButton icon="trash" :title="t.remove" @press="run((e) => e.removeImage())" />
      </template>

      <template v-else>
        <span class="vhe-href" :title="state.link?.href">{{ state.link?.getAttribute('href') }}</span>
        <ToolButton icon="open" :title="t.openLink" @press="openLink" />
        <ToolButton icon="edit" :title="t.editLink" @press="openPopup('link', $event, true)" />
        <ToolButton icon="unlink" :title="t.unlink" @press="run((e) => e.unlink())" />
      </template>
    </EditorPopup>

    <!-- Menus and forms -->
    <EditorPopup v-if="popup && rootEl" :key="popup.name" :anchor="popup.anchor" :root="rootEl" class="vhe-menu" :class="`is-${popup.name}`">
      <template v-if="popup.name === 'paragraph'">
        <button v-for="b in blocks" :key="b" type="button" class="vhe-item" :class="[`is-${b}`, { 'is-active': state.block === b }]" @mousedown.prevent @click="run((e) => e.setBlock(b))">{{ t[b] }}</button>
      </template>
      <template v-else-if="popup.name === 'fontFamily'">
        <button type="button" class="vhe-item" @mousedown.prevent @click="run((e) => e.setInlineStyle('font-family', ''))">{{ t.default }}</button>
        <button v-for="f in props.fonts" :key="f.value" type="button" class="vhe-item" :class="{ 'is-active': currentFont === f.label }" :style="{ fontFamily: f.value }" @mousedown.prevent @click="run((e) => e.setInlineStyle('font-family', f.value))">{{ f.label }}</button>
      </template>
      <template v-else-if="popup.name === 'fontSize'">
        <button type="button" class="vhe-item" @mousedown.prevent @click="run((e) => e.setInlineStyle('font-size', ''))">{{ t.default }}</button>
        <button v-for="n in props.fontSizes" :key="n" type="button" class="vhe-item" :class="{ 'is-active': parseFloat(state.fontSize) === n }" @mousedown.prevent @click="run((e) => e.setInlineStyle('font-size', `${n}px`))">{{ n }}</button>
      </template>
      <ColorPanel v-else-if="popup.name === 'color'" :colors="props.colors" :t="t" @pick="(c) => run((e) => e.setInlineStyle('color', c))" />
      <ColorPanel v-else-if="popup.name === 'background'" :colors="props.colors" :t="t" @pick="(c) => run((e) => e.setInlineStyle('background-color', c))" />
      <ColorPanel v-else-if="popup.name === 'cellColor'" :colors="props.colors" :t="t" @pick="(c) => run((e) => e.setCellStyle('background-color', c))" />
      <div v-else-if="popup.name === 'align'" class="vhe-buttons">
        <ToolButton v-for="a in aligns" :key="a.value" :icon="a.icon" :title="t[a.key]" :active="state.align === a.value" :disabled="!!state.image && a.value === 'justify'" @press="run((e) => e.setAlign(a.value))" />
      </div>
      <div v-else-if="popup.name === 'imageAlign'" class="vhe-buttons">
        <ToolButton v-for="a in imageAligns" :key="a.value" :icon="a.icon" :title="t[a.key]" @press="run((e) => e.setImageAlign(a.value))" />
      </div>
      <TablePicker v-else-if="popup.name === 'table'" :t="t" @pick="(r, c, h) => run((e) => e.insertTable(h ? Math.max(1, r - 1) : r, c, h))" />
      <LinkPanel v-else-if="popup.name === 'link'" :initial="linkInitial()" :editing="!!state.link" :with-text="linkWithText()" :t="t" :submit="submitLink" />
      <ImagePanel v-else-if="popup.name === 'image' || popup.name === 'imageReplace'" :t="t" :multiple="popup.name === 'image'" :submit-label="popup.name === 'image' ? t.insert : t.replace" :submit-url="submitImageUrl" @files="submitFiles" />
      <FieldPanel v-else-if="popup.name === 'imageAlt'" :label="t.alt" :value="state.image?.alt ?? ''" :submit-label="t.save" error="" :submit="(v) => (run((e) => e.updateImage({ alt: v })), true)" />
      <FieldPanel v-else-if="popup.name === 'imageSize'" :label="t.imageWidth" :value="state.image?.style.width || String(state.image?.width ?? '')" :submit-label="t.save" :error="t.badWidth" :submit="submitWidth" />
      <FieldPanel v-else-if="popup.name === 'insertHtml'" multiline :label="t.insertHtml" value="" :placeholder="t.htmlPlaceholder" :submit-label="t.insert" error="" :submit="(v) => (run((e) => (v.trim() ? e.insertHtml(v) : e.focus())), true)" />
      <template v-else-if="popup.name === 'row'">
        <button type="button" class="vhe-item" :disabled="!state.canRowAbove" @mousedown.prevent @click="run((e) => e.insertRow('above'))">{{ t.rowAbove }}</button>
        <button type="button" class="vhe-item" @mousedown.prevent @click="run((e) => e.insertRow('below'))">{{ t.rowBelow }}</button>
        <button type="button" class="vhe-item" @mousedown.prevent @click="run((e) => e.deleteRow())">{{ t.rowDelete }}</button>
      </template>
      <template v-else-if="popup.name === 'column'">
        <button type="button" class="vhe-item" @mousedown.prevent @click="run((e) => e.insertColumn('left'))">{{ t.colLeft }}</button>
        <button type="button" class="vhe-item" @mousedown.prevent @click="run((e) => e.insertColumn('right'))">{{ t.colRight }}</button>
        <button type="button" class="vhe-item" @mousedown.prevent @click="run((e) => e.deleteColumn())">{{ t.colDelete }}</button>
      </template>
      <template v-else-if="popup.name === 'valign'">
        <button v-for="v in (['top', 'middle', 'bottom'] as const)" :key="v" type="button" class="vhe-item" @mousedown.prevent @click="run((e) => e.setCellStyle('vertical-align', v))">{{ t[v] }}</button>
      </template>
      <template v-else-if="popup.name === 'tableStyle'">
        <button v-for="c in tableClasses" :key="c.name" type="button" class="vhe-item" :class="{ 'is-active': state.table?.classList.contains(c.name) }" @mousedown.prevent @click="run((e) => e.toggleTableClass(c.name))">{{ t[c.key] }}</button>
      </template>
    </EditorPopup>
  </div>
</template>

<style src="../style.css"></style>
