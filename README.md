# vue-html-editor

English | [Русский](README.ru.md)

A WYSIWYG HTML editor for Vue 3 and TypeScript. You bind a string of HTML with `v-model`, and the editor keeps it clean and up to date.

- **Tables:** insert from a grid, add and remove rows and columns, select cells with the mouse, merge and split them, set backgrounds, drag column borders, copy and paste cells
- **Text:** bold, italic, underline, strikethrough, fonts, sizes, colors, headings, lists, alignment, quotes
- **Images:** upload, insert by URL, paste or drop; resize, align, add alt text and links
- **Links:** create, edit and remove; unsafe addresses such as `javascript:` are rejected
- **HTML:** insert a snippet at the cursor or edit the full source
- **Paste cleanup** for Word and Google Docs, undo and redo, fullscreen mode, English and Russian interface

It adds about 45 KB (gzip) to an app that already uses Vue. The only runtime dependency is [DOMPurify](https://github.com/cure53/DOMPurify), which protects against XSS.

## Contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Showing saved HTML](#showing-saved-html)
- [Security](#security)
- [Uploading images](#uploading-images)
- [Props](#props)
- [Events](#events)
- [Methods](#methods)
- [Toolbar](#toolbar)
- [Languages](#languages)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Styling](#styling)
- [Loading on demand](#loading-on-demand)
- [Development](#development)

## Installation

Requires Vue 3.4 or later.

```bash
npm install https://github.com/MrKryger/vue-html-editor/releases/download/v0.2.0/vue-html-editor-0.2.0.tgz
```

You can also install a local copy of the archive:

```bash
npm install ./vendor/vue-html-editor-0.2.0.tgz
```

Install the archive, not the repository or its folder. The repository does not contain the built files, and installing a folder creates a symlink that can leave your app with two copies of Vue.

## Quick start

Register the plugin once:

```ts
// main.ts
import { createApp } from 'vue'
import HtmlEditorPlugin from 'vue-html-editor'
import 'vue-html-editor/style.css'
import App from './App.vue'

createApp(App).use(HtmlEditorPlugin, { locale: 'en' }).mount('#app')
```

Then use the component anywhere:

```vue
<script setup lang="ts">
import { ref } from 'vue'

const html = ref('<p>Hello</p>')
</script>

<template>
  <HtmlEditor v-model="html" placeholder="Start writing…" />
</template>
```

The interface is in Russian unless you set `locale: 'en'`.

The plugin options accept every prop except `modelValue` and `disabled`, and apply to all editors in the app. A prop set on an editor overrides the plugin option; `customButtons` from both places are combined. Use `componentName` to register the component under another name.

The plugin is optional. You can import the component directly instead:

```ts
import { HtmlEditor } from 'vue-html-editor'
import 'vue-html-editor/style.css'
```

## Showing saved HTML

Put the saved HTML inside an element with the `vhe-view` class, on a page that loads `style.css`. Without it, tables have no borders and lists may look different.

```html
<div class="vhe-view" v-html="html" />
```

## Security

The editor sanitizes HTML in the browser: it removes scripts, event handlers and unsafe links. **Sanitize it again on the server**, because a request can be sent without using the editor.

`allowedTags` and `allowedAttrs` add to the safe list. For example, to allow embedded videos:

```vue
<HtmlEditor v-model="html" :allowed-tags="['iframe']" :allowed-attrs="['allowfullscreen']" />
```

Allowing `iframe` lets users embed any site, so check the addresses on the server.

## Uploading images

By default, images are embedded in the HTML as `data:` URLs, which quickly makes documents large. In production, pass a function that uploads the file and returns its URL:

```ts
async function uploadImage(file: File): Promise<string> {
  const body = new FormData()
  body.append('file', file)
  const res = await fetch('/api/images', { method: 'POST', body })
  if (!res.ok) throw new Error('Upload failed')
  return (await res.json()).url
}

createApp(App).use(HtmlEditorPlugin, { locale: 'en', uploadImage }).mount('#app')
```

If the function throws, the editor shows a message and emits `imageError`.

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `modelValue` | `string` | `''` | The HTML, used with `v-model`. An empty document is an empty string. |
| `disabled` | `boolean` | `false` | Makes the editor read-only. |
| `toolbar` | `ToolbarItem[][]` | all buttons | Groups of toolbar buttons. |
| `customButtons` | `Record<string, CustomButton>` | `{}` | Your own buttons. |
| `locale` | `'ru' \| 'en' \| Partial<Messages>` | `'ru'` | Interface language. |
| `placeholder` | `string` | `''` | Text shown while the editor is empty. |
| `height`, `maxHeight` | `number \| string` | – | Size of the content area. A number means pixels. |
| `minHeight` | `number \| string` | `200` | Minimum height of the content area. |
| `uploadImage` | `(file: File) => Promise<string>` | – | Uploads a file and returns its URL. |
| `maxImageSize` | `number` | `10485760` | Largest image file, in bytes (10 MB). |
| `allowedTags` | `string[]` | `[]` | Extra HTML tags to allow. |
| `allowedAttrs` | `string[]` | `[]` | Extra HTML attributes to allow. |
| `fonts` | `{ label: string; value: string }[]` | 6 common fonts | Font menu. `value` is a CSS `font-family`. |
| `fontSizes` | `number[]` | `10` to `60` | Font size menu, in pixels. |
| `colors` | `string[]` | 28 colors | Color palette. |
| `counter` | `boolean` | `true` | Shows the word and character count. |

## Events

| Event | Arguments | When |
| --- | --- | --- |
| `update:modelValue` | `html: string` | The content changed. |
| `ready` | `editor: Editor` | The editor is mounted. |
| `focus`, `blur` | – | Focus entered or left the editor, including its panels. |
| `imageUploaded` | `url: string, file: File` | `uploadImage` returned a URL. |
| `imageError` | `code, error?` | An image was not added. `code` is `'type'`, `'size'`, `'upload'` or `'url'`. |

## Methods

Call them through a template ref:

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { HtmlEditor } from 'vue-html-editor'

const html = ref('')
const editorRef = ref<InstanceType<typeof HtmlEditor>>()

function addSignature() {
  editorRef.value?.insertHtml('<p>Best regards</p>')
}
</script>

<template>
  <HtmlEditor ref="editorRef" v-model="html" />
  <button type="button" @click="addSignature">Add signature</button>
</template>
```

| Method | Description |
| --- | --- |
| `getHtml()` | Returns the current HTML. |
| `setHtml(html)` | Replaces the content. The user can undo it. |
| `insertHtml(html)` | Inserts HTML at the cursor. |
| `insertImage(url, alt?)` | Inserts an image. |
| `insertTable(rows, cols, header?)` | Inserts a table. A header row is added on top of `rows`. |
| `undo()`, `redo()` | Moves through the history. |
| `focus()` | Focuses the editor and restores the last selection. |
| `toggleCode()` | Switches between the editor and the HTML source. |
| `toggleFullscreen()` | Turns fullscreen mode on or off. |

### Editor commands

The `Editor` object has the full set of commands. You get it from `editorRef.value.editor`, the `ready` event, or a custom button.

| Area | Commands |
| --- | --- |
| Text | `toggleInline(command)`, `setInlineStyle(property, value)`, `clearFormat()`, `insertText(text)` |
| Blocks | `setBlock(tag)`, `setAlign(align)`, `toggleList('ul' \| 'ol')`, `indent(1 \| -1)`, `toggleQuote()`, `insertHr()` |
| Links | `setLink({ href, text?, newTab? })`, `unlink()`, `selectedText()` |
| Images | `insertImageFiles(files)`, `updateImage({ src?, alt?, width? })`, `setImageAlign(align)`, `removeImage()` |
| Tables | `insertRow('above' \| 'below')`, `insertColumn('left' \| 'right')`, `deleteRow()`, `deleteColumn()`, `mergeCells()`, `splitCell('columns' \| 'rows')`, `toggleTableHeader()`, `setCellStyle(property, value)`, `toggleTableClass(name)`, `deleteTable()` |
| Content | `getText()`, `getFormattedHtml()` |

Table commands act on the selected cells, or on the cell with the cursor. `setLink` returns `false` if the address is not allowed.

## Toolbar

Pass groups of button names to choose what is shown and in what order:

```vue
<HtmlEditor v-model="html" :toolbar="[['bold', 'italic'], ['link', 'image', 'table'], ['code']]" />
```

Available buttons:

`undo` `redo` `paragraph` `fontFamily` `fontSize` `bold` `italic` `underline` `strike` `sub` `sup` `color` `background` `clear` `align` `ul` `ol` `outdent` `indent` `quote` `link` `image` `table` `hr` `insertHtml` `code` `fullscreen`

### Custom buttons

Describe the button in `customButtons`, then add its name to `toolbar`:

```vue
<script setup lang="ts">
import { ref } from 'vue'
import type { CustomButton } from 'vue-html-editor'

const html = ref('')
const buttons: Record<string, CustomButton> = {
  signature: {
    title: 'Signature',
    action: (editor) => editor.insertHtml('<p>Best regards</p>'),
  },
}
</script>

<template>
  <HtmlEditor v-model="html" :toolbar="[['bold', 'italic'], ['signature']]" :custom-buttons="buttons" />
</template>
```

Set `icon` to an SVG string to show an icon instead of the title. The string is inserted as is, so never build it from user input.

For anything more complex, use the `toolbar-end` slot. It receives `editor` and `state`, where `state` describes the current selection:

```vue
<HtmlEditor v-model="html">
  <template #toolbar-end="{ state }">
    <span v-if="state.cells.length">Cells selected: {{ state.cells.length }}</span>
  </template>
</HtmlEditor>
```

## Languages

English and Russian are built in. To change some labels or add a language, pass an object. Missing labels fall back to Russian, so start from `en`:

```ts
import HtmlEditorPlugin, { en } from 'vue-html-editor'

app.use(HtmlEditorPlugin, { locale: { ...en, bold: 'Strong' } })
```

All keys are listed in [`src/locale.ts`](src/locale.ts).

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Ctrl/Cmd + B, I, U | Bold, italic, underline |
| Ctrl/Cmd + Shift + X | Strikethrough |
| Ctrl/Cmd + K | Link |
| Ctrl/Cmd + Z | Undo |
| Ctrl/Cmd + Shift + Z, Ctrl/Cmd + Y | Redo |
| Tab, Shift + Tab in a table | Next or previous cell. Tab in the last cell adds a row. |
| Tab, Shift + Tab in a list | Change the list level |
| Shift + click on a cell | Select a range of cells |
| ↑ in the first row of a table that starts the document | Add a paragraph above the table |
| Ctrl/Cmd + click on a link | Open the link |
| Esc | Close a panel or leave fullscreen mode |

## Styling

Override the CSS variables on `.vhe`:

```css
.vhe {
  --vhe-accent: #7a3fb5;
  --vhe-accent-soft: #efe6f9;
  --vhe-radius: 0;
}
```

| Variable | Default | Used for |
| --- | --- | --- |
| `--vhe-accent` | `#1a5fb4` | Active buttons, focus, selection frame |
| `--vhe-accent-soft` | `#e3edf9` | Background of active buttons |
| `--vhe-border` | `#d3d7dd` | Borders |
| `--vhe-text` | `#22262c` | Text |
| `--vhe-muted` | `#626b77` | Secondary text |
| `--vhe-surface` | `#fff` | Background |
| `--vhe-hover` | `#eef0f3` | Button hover |
| `--vhe-error` | `#b3261e` | Error messages |
| `--vhe-radius` | `6px` | Corner radius |
| `--vhe-z` | `10` | Base `z-index` of the toolbar and panels |
| `--vhe-sticky-top` | `0px` | Offset of the sticky toolbar, for pages with a fixed header |

Load your CSS after `vue-html-editor/style.css`, or your values may be overridden.

## Loading on demand

If only some pages need the editor, load it there instead of registering the plugin:

```ts
import { defineAsyncComponent } from 'vue'

const HtmlEditor = defineAsyncComponent(async () => {
  await import('vue-html-editor/style.css')
  return (await import('vue-html-editor')).HtmlEditor
})
```

Plugin options do not apply in this case, so pass settings such as `locale` and `uploadImage` as props.

## Development

```bash
npm install
npm run dev        # demo page
npm test           # unit tests
npm run typecheck
npm run build      # builds dist/
npm pack           # builds and creates the archive for a release
```

To release a new version, update `version` in `package.json`, run `npm pack`, and attach the archive to a GitHub release tagged `v<version>`.

The editor has been tested in Chromium. Firefox and Safari have not been tested yet.

## Credits

Icons are from [Lucide](https://lucide.dev), under the ISC license.
