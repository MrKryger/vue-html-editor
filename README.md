# vue-html-editor

WYSIWYG-редактор HTML для Vue 3 и TypeScript, по возможностям близкий к Froala. Код написан с нуля; единственная зависимость — DOMPurify для защиты от XSS.

## Запуск демо

```bash
npm install
npm run dev
```

Другие команды: `npm test`, `npm run typecheck`, `npm run build` (собирает `dist/`).

## Подключение к другому проекту

1. Установите готовый архив (путь укажите свой):

```bash
npm install ../vue-html-editor/vue-html-editor-0.2.0.tgz
```

Ставьте именно архив, а не папку: при установке папкой npm делает симлинк, и в проекте могут оказаться две копии Vue. Архив можно положить внутрь проекта, например в `vendor/`, чтобы установка работала у коллег и в CI.

2. Подключите плагин в `main.ts`:

```ts
import { createApp } from 'vue'
import HtmlEditorPlugin from 'vue-html-editor'
import 'vue-html-editor/style.css'
import App from './App.vue'

async function uploadImage(file: File): Promise<string> {
  const body = new FormData()
  body.append('file', file)
  const res = await fetch('/api/images', { method: 'POST', body })
  if (!res.ok) throw new Error('upload failed')
  return (await res.json()).url
}

createApp(App).use(HtmlEditorPlugin, { locale: 'ru', uploadImage }).mount('#app')
```

3. Используйте в любом компоненте, импорт не нужен:

```vue
<script setup lang="ts">
import { ref } from 'vue'
const html = ref('<p>Привет</p>')
</script>

<template>
  <HtmlEditor v-model="html" />
</template>
```

В настройках плагина можно задать любое свойство из таблицы ниже, кроме `modelValue` и `disabled`. Свойство, переданное самому редактору, важнее общей настройки, а `customButtons` объединяются. `componentName` меняет имя глобального компонента.

Плагин необязателен: можно импортировать компонент напрямую, `import { HtmlEditor } from 'vue-html-editor'`.

### Обновление

Измените код, поднимите `version` в `package.json`, выполните `npm pack` (сборка запустится сама) и установите новый архив в проекте.

Без `uploadImage` картинки встраиваются в HTML как `data:URL`. Для продакшена лучше загружать их на сервер, иначе документ быстро разрастается.

Сохранённый HTML выводите внутри блока с классом `vhe-view`, чтобы таблицы и списки выглядели так же, как в редакторе:

```html
<div class="vhe-view" v-html="html" />
```

Редактор очищает HTML в браузере, но сервер должен очищать его ещё раз: запрос можно отправить и в обход редактора.

## Свойства

| Свойство | Тип | По умолчанию |
| --- | --- | --- |
| `modelValue` | `string` | `''` |
| `toolbar` | `ToolbarItem[][]` | все кнопки |
| `customButtons` | `Record<string, CustomButton>` | `{}` |
| `locale` | `'ru' \| 'en' \| Partial<Messages>` | `'ru'` |
| `placeholder` | `string` | `''` |
| `disabled` | `boolean` | `false` |
| `height`, `minHeight`, `maxHeight` | `number \| string` | `minHeight: 200` |
| `uploadImage` | `(file: File) => Promise<string>` | встраивание в HTML |
| `maxImageSize` | `number`, байты | 10 МБ |
| `allowedTags`, `allowedAttrs` | `string[]`, в дополнение к безопасным | `[]` |
| `fonts`, `fontSizes`, `colors` | списки для меню | см. `src/types.ts` |
| `counter` | `boolean` | `true` |

События: `update:modelValue`, `focus`, `blur`, `ready(editor)`, `imageUploaded(url, file)`, `imageError(code, error)`.

Методы через `ref`: `getHtml`, `setHtml`, `insertHtml`, `insertImage`, `insertTable`, `undo`, `redo`, `focus`, `toggleCode`, `toggleFullscreen`. Все команды ядра доступны в `editor`.

## Своя панель и свои кнопки

```vue
<HtmlEditor
  v-model="html"
  :toolbar="[['bold', 'italic'], ['link', 'image', 'table'], ['signature'], ['code']]"
  :custom-buttons="{ signature: { title: 'Подпись', action: (e) => e.insertHtml('<p>С уважением, …</p>') } }"
/>
```

## Клавиши

| Клавиши | Действие |
| --- | --- |
| Ctrl/Cmd + B, I, U | жирный, курсив, подчёркнутый |
| Ctrl/Cmd + K | ссылка |
| Ctrl/Cmd + Z, Ctrl/Cmd + Shift + Z | отменить, повторить |
| Tab, Shift + Tab | следующая или предыдущая ячейка; уровень списка |
| Shift + щелчок по ячейке | выделить диапазон ячеек |
| ↑ в первой строке таблицы, с которой начинается документ | абзац над таблицей |
| Ctrl/Cmd + щелчок по ссылке | открыть ссылку |

## Оформление

Цвета и отступы задаются CSS-переменными на `.vhe`: `--vhe-accent`, `--vhe-border`, `--vhe-surface`, `--vhe-radius`, `--vhe-z`, `--vhe-sticky-top` (отступ липкой панели от верха страницы) и другими, см. `src/style.css`.

Иконки взяты из набора [Lucide](https://lucide.dev), лицензия ISC.
