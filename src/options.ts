import type { InjectionKey } from 'vue'
import type { Messages } from './locale'
import { defaultColors, defaultFonts, defaultFontSizes, defaultToolbar, type CustomButton, type FontOption, type ToolbarItem } from './types'

/** Options that can be set for the whole app or for a single editor. */
export interface HtmlEditorOptions {
  /** Groups of toolbar buttons. */
  toolbar?: ToolbarItem[][]
  /** Buttons from the plugin options and from the editor prop are combined. */
  customButtons?: Record<string, CustomButton>
  locale?: 'ru' | 'en' | Partial<Messages>
  placeholder?: string
  height?: number | string
  minHeight?: number | string
  maxHeight?: number | string
  /** Uploads a file to the server and returns its URL. Without it, images are embedded as data: URLs. */
  uploadImage?: (file: File) => Promise<string>
  /** Maximum image size in bytes. */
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
  /** Name of the global component. Defaults to HtmlEditor. */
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

/** Editor prop → plugin option → built-in value. Values are read on access, so reactivity is preserved. */
export function resolveProps(own: Readonly<HtmlEditorProps>, shared: HtmlEditorOptions): ResolvedProps {
  return new Proxy({} as ResolvedProps, {
    get(_, key) {
      if (key === 'customButtons') return { ...shared.customButtons, ...own.customButtons }
      const k = key as keyof HtmlEditorOptions
      return own[k] ?? shared[k] ?? builtin[k as keyof Builtin]
    },
  })
}
