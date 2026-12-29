import test from 'node:test'
import assert from 'node:assert/strict'

import { apply } from '../dsh-go-plugin/lib/index.js'

const STATUS = {
  enabled: true,
  entryCount: 2,
  categories: [{ name: 'projects', label: '项目', entries: 2 }],
  entries: [
    { path: 'projects/a.md', size: 100, mtime: 1 },
    { path: 'projects/b.md', size: 2048, mtime: 2 },
  ],
  memoryDir: '/root/.dsh/memory',
  lastConsolidatedAt: 1_700_000_000_000,
  lastResult: { outcome: 'completed', failures: [], remaining: 0, at: 1_700_000_000_000 },
  run: null,
  model: { provider: 'deepseek-account', model: 'deepseek-flash', source: 'config', reasoningEffort: 'max' },
  defaultModel: 'deepseek-account/deepseek-flash',
  log: ['[2026-12-29] 整理结束：completed 成功 2'],
}

function mount(memory) {
  let panel
  const scoped = {
    get(name) {
      return name === 'zettelMemory' ? memory : undefined
    },
    dshGo: {
      panel(id, def) {
        panel = { id, def }
      },
    },
  }
  apply({
    inject(services, callback) {
      assert.deepEqual(services, ['dshGo'])
      callback(scoped)
    },
  })
  assert.ok(panel)
  return panel
}

async function firstEmit(panel, locale = 'zh-CN') {
  let cancel
  let resolve
  const ready = new Promise(done => { resolve = done })
  cancel = panel.def.data({}, value => resolve(value), { locale })
  const data = await ready
  cancel?.()
  return data
}

test('native panel view exposes localized controls', () => {
  const panel = mount({ status: async () => STATUS, consolidate: async () => ({ started: true }), cancel: () => ({ cancelled: false }) })
  assert.equal(panel.id, 'memory')
  const zh = panel.def.view({}, { locale: 'zh-CN' })
  const en = panel.def.view({}, { locale: 'en-US' })
  assert.equal(zh.title, '记忆')
  assert.equal(en.title, 'Memory')
  const actions = zh.children.find(child => child.type === 'actions')
  assert.deepEqual(actions.items.map(item => item.action), ['consolidate', 'cancel', 'refresh'])
})

test('native panel data comes from the memory service and falls back without it', async () => {
  const panel = mount({ status: async () => STATUS, consolidate: async () => ({ started: true }), cancel: () => ({ cancelled: false }) })
  const data = await firstEmit(panel)
  assert.equal(data.entryCount, 2)
  assert.equal(data.categoryCount, 1)
  assert.equal(data.notice, '记忆注入已开启')
  assert.equal(data.entryItems.length, 2)
  assert.match(data.recentText, /整理结束/)

  const missing = await firstEmit(mount(undefined))
  assert.equal(missing.entryCount, '—')
  assert.match(missing.notice, /未找到/)
})

test('native panel consolidate confirms large batches on a second tap', async () => {
  const calls = []
  let first = true
  const service = {
    status: async () => STATUS,
    consolidate: async ({ confirm }) => {
      calls.push(confirm)
      if (first) {
        first = false
        return { started: false, reason: 'needs-confirm' }
      }
      return { started: true }
    },
    cancel: () => ({ cancelled: false }),
  }
  const panel = mount(service)
  const deferred = panel.def.actions.consolidate({}, { locale: 'zh-CN' })
  assert.ok(deferred.pending)
  assert.deepEqual(await deferred.result(), { toast: '内容较多，再点一次确认' })
  const second = panel.def.actions.consolidate({}, { locale: 'zh-CN' })
  assert.deepEqual(await second.result(), { toast: '已开始整理' })
  assert.deepEqual(calls, [false, true])
  assert.deepEqual(panel.def.actions.cancel({}, { locale: 'zh-CN' }), { toast: '当前没有整理任务' })
})
