import { createApp, h, nextTick, reactive } from 'vue'
import { beforeAll, describe, expect, it } from 'vitest'
import HtmlEditorPlugin, { HtmlEditor, type HtmlEditorProps, type PluginOptions } from '../src'

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

function mount(options: PluginOptions | null, props: HtmlEditorProps = {}) {
  const el = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => h(HtmlEditor, props) })
  if (options) app.use(HtmlEditorPlugin, options)
  app.mount(el)
  return { el, app }
}
const items = (el: Element) => Array.from(el.querySelectorAll('[data-item]')).map((b) => b.getAttribute('data-item'))

describe('plugin', () => {
  it('works without the plugin using built-in options', () => {
    const { el } = mount(null)
    expect(items(el)).toContain('table')
    expect(el.querySelector('.vhe-footer')).not.toBeNull()
  })
  it('applies shared options', () => {
    const { el } = mount({ toolbar: [['bold', 'sign']], counter: false, placeholder: 'Текст', customButtons: { sign: { title: 'S', action() {} } } })
    expect(items(el)).toEqual(['bold', 'sign'])
    expect(el.querySelector('.vhe-footer')).toBeNull()
    expect(el.querySelector('.vhe-content')!.getAttribute('data-placeholder')).toBe('Текст')
  })
  it('an editor prop takes priority and stays reactive', async () => {
    const props = reactive<HtmlEditorProps>({ counter: true, toolbar: [['italic']] })
    const { el } = mount({ counter: false, toolbar: [['bold']] }, props)
    expect(items(el)).toEqual(['italic'])
    expect(el.querySelector('.vhe-footer')).not.toBeNull()
    props.toolbar = undefined
    await nextTick()
    expect(items(el)).toEqual(['bold'])
  })
  it('registers the component under a custom name', () => {
    const app = createApp({})
    app.use(HtmlEditorPlugin, { componentName: 'RichText' })
    expect(app.component('RichText')).toBe(HtmlEditor)
  })
})
