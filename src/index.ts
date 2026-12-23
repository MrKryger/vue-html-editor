import type { App, Plugin } from 'vue'
import HtmlEditor from './components/HtmlEditor.vue'
import { optionsKey, type PluginOptions } from './options'

/** app.use(HtmlEditorPlugin, { ...shared options }) */
export const HtmlEditorPlugin: Plugin<[PluginOptions?]> = {
  install(app: App, options: PluginOptions = {}) {
    const { componentName = 'HtmlEditor', ...shared } = options
    app.provide(optionsKey, shared)
    app.component(componentName, HtmlEditor)
  },
}
export default HtmlEditorPlugin

export { HtmlEditor }
export type { HtmlEditorOptions, HtmlEditorProps, PluginOptions } from './options'
export { Editor } from './core/Editor'
export type { Align, EditorState, ImageAlign, ImageErrorCode, InlineCommand, LinkData } from './core/Editor'
export { sanitizeHtml } from './core/sanitize'
export { formatHtml } from './core/formatHtml'
export { en, ru, type Messages } from './locale'
export { defaultColors, defaultFonts, defaultFontSizes, defaultToolbar } from './types'
export type { BuiltinButton, CustomButton, FontOption, ToolbarItem } from './types'

// Type hints for the global <HtmlEditor> in templates
declare module 'vue' {
  interface GlobalComponents {
    HtmlEditor: typeof HtmlEditor
  }
}
