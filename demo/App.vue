<script setup lang="ts">
import { ref } from 'vue'
import { HtmlEditor } from '../src'

const html = ref(`<h2>Отчёт за квартал</h2>
<p>Текст можно сделать <strong>жирным</strong>, <em>курсивом</em> или добавить <a href="https://vuejs.org">ссылку</a>.</p>
<table style="width: 100%">
  <thead><tr><th>Товар</th><th>Количество</th><th>Сумма</th></tr></thead>
  <tbody>
    <tr><td>Клавиатура</td><td>12</td><td>36 000 ₽</td></tr>
    <tr><td>Монитор</td><td>5</td><td>90 000 ₽</td></tr>
    <tr><td>Мышь</td><td>20</td><td>18 000 ₽</td></tr>
  </tbody>
</table>
<p>Выделите несколько ячеек мышью, чтобы объединить их.</p>`)
</script>

<template>
  <main>
    <HtmlEditor v-model="html" placeholder="Начните писать…" :min-height="360" />
    <h2>Значение v-model</h2>
    <pre>{{ html }}</pre>
  </main>
</template>

<style>
body { margin: 0; font-family: system-ui, sans-serif; color: #22262c; }
main { max-width: 960px; margin: 0 auto; padding: 24px 16px 64px; }
main > h2 { margin: 32px 0 8px; font-size: 16px; }
main > pre { margin: 0; padding: 12px; background: #f3f4f6; border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; }
</style>
