import type { Editor } from './core/Editor'

export type BuiltinButton =
  | 'undo' | 'redo' | 'paragraph' | 'fontFamily' | 'fontSize' | 'bold' | 'italic' | 'underline' | 'strike' | 'sub' | 'sup'
  | 'color' | 'background' | 'clear' | 'align' | 'ul' | 'ol' | 'indent' | 'outdent' | 'quote' | 'link' | 'image' | 'table'
  | 'hr' | 'insertHtml' | 'code' | 'fullscreen'

/** Имя встроенной кнопки или ключ из customButtons. */
export type ToolbarItem = BuiltinButton | (string & {})

export interface CustomButton {
  title: string
  /** SVG-разметка иконки. Если не задана, показывается title. Передавайте только доверенную строку. */
  icon?: string
  action(editor: Editor): void
}

export interface FontOption {
  label: string
  value: string
}

export const defaultToolbar: ToolbarItem[][] = [
  ['undo', 'redo'],
  ['paragraph', 'fontFamily', 'fontSize'],
  ['bold', 'italic', 'underline', 'strike', 'sub', 'sup'],
  ['color', 'background', 'clear'],
  ['align', 'ul', 'ol', 'outdent', 'indent', 'quote'],
  ['link', 'image', 'table', 'hr', 'insertHtml'],
  ['code', 'fullscreen'],
]

export const defaultFonts: FontOption[] = [
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Tahoma', value: 'Tahoma, Geneva, sans-serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace' },
]

export const defaultFontSizes = [10, 12, 14, 16, 18, 20, 24, 30, 36, 48, 60]

export const defaultColors = [
  '#000000', '#434343', '#666666', '#999999', '#cccccc', '#efefef', '#ffffff',
  '#b3261e', '#c75300', '#a87900', '#2e7d32', '#00796b', '#1a5fb4', '#6a3fb5',
  '#e5534b', '#f08c3a', '#f2c230', '#5cb860', '#3bb5a5', '#4a90e2', '#9b6dde',
  '#fbdad7', '#fde5d0', '#fdf3c7', '#dcf1dd', '#d3f0ec', '#dbe9fb', '#e9dffa',
]
