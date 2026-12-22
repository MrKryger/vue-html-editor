import type { InjectionKey } from 'vue'
import type { Messages } from './locale'
import { defaultColors, defaultFonts, defaultFontSizes, defaultToolbar, type CustomButton, type FontOption, type ToolbarItem } from './types'

/** Настройки, которые можно задать и для всего приложения, и для отдельного редактора. */
export interface HtmlEditorOptions {
  /** Группы кнопок панели. */
  toolbar?: ToolbarItem[][]
  /** Кнопки из настроек плагина и из свойства редактора объединяются. */
  customButtons?: Record<string, CustomButton>
  locale?: 'ru' | 'en' | Partial<Messages>
  placeholder?: string
  height?: number | string
  minHeight?: number | string
  maxHeight?: number | string
  /** Загружает файл на сервер и возвращает URL. Без неё картинки встраиваются как data:URL. */
  uploadImage?: (file: File) => Promise<string>
  /** Максимальный размер картинки в байтах. */
  maxImageSize?: number
  allowedTags?: string[]
  allowedAttrs?: string[]
  fonts?: FontOption[]
  fontSizes?: number[]
  colors?: string[]
  counter?: boolean
}

export interface HtmlEditorProps extends HtmlEditorOptions {
  modelValue?: string
  disabled?: boolean
}

export interface PluginOptions extends HtmlEditorOptions {
  /** Имя глобального компонента. По умолчанию HtmlEditor. */
  componentName?: string
}

export const optionsKey: InjectionKey<HtmlEditorOptions> = Symbol('vue-html-editor')

const builtin = {
  toolbar: defaultToolbar,
  locale: 'ru' as NonNullable<HtmlEditorOptions['locale']>,
  placeholder: '',
  minHeight: 200 as number | string,
  maxImageSize: 10 * 1024 * 1024,
  allowedTags: [] as string[],
  allowedAttrs: [] as string[],
  fonts: defaultFonts,
  fontSizes: defaultFontSizes,
  colors: defaultColors,
  counter: true,
}

type Builtin = typeof builtin
export type ResolvedProps = Omit<HtmlEditorProps, keyof Builtin | 'customButtons'> & Builtin & { customButtons: Record<string, CustomButton> }

/** Свойство редактора → настройка плагина → встроенное значение. Реактивность сохраняется: значения читаются при обращении. */
export function resolveProps(own: Readonly<HtmlEditorProps>, shared: HtmlEditorOptions): ResolvedProps {
  return new Proxy({} as ResolvedProps, {
    get(_, key) {
      if (key === 'customButtons') return { ...shared.customButtons, ...own.customButtons }
      const k = key as keyof HtmlEditorOptions
      return own[k] ?? shared[k] ?? builtin[k as keyof Builtin]
    },
  })
}
