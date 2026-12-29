import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createMemoryTools, MEMORY_TOOL_NAMES } from '../lib/tools.js'
import { applyOps, ensureLibrary, readEntry, validateEntryPath } from '../lib/store.js'

const CONFIG = {
  allowDelete: false,
  allowNewCategory: true,
  singleEntryLimitBytes: 8192,
  sensitiveGuard: true,
}

function handlers(root) {
  return {
    status: async () => ({ enabled: true, entryCount: 1, entries: ['projects/alpha.md'] }),
    read: async (rel) => {
      const validated = validateEntryPath(rel, { requireSlugCategory: false })
      if (!validated.ok) return `读取失败：${validated.reason}`
      const body = await readEntry(root, validated.rel)
      return body === undefined ? '读取失败：文件不存在' : body
    },
    write: async (ops) => applyOps(root, ops, CONFIG),
    consolidate: async (confirm) => ({ started: true, confirm }),
  }
}

function byName(tools) {
  return Object.fromEntries(tools.map(tool => [tool.name, tool]))
}

test('memory tool definitions expose the model contract', () => {
  const tools = createMemoryTools(handlers('/tmp'))
  assert.deepEqual(tools.map(tool => tool.name), MEMORY_TOOL_NAMES)
  for (const tool of tools) {
    assert.equal(typeof tool.description, 'string')
    assert.ok(tool.description.length > 0)
    assert.equal(tool.parameters.type, 'object')
    assert.equal(tool.output.schema.type, 'string')
    assert.equal(typeof tool.output.render, 'function')
    assert.equal(typeof tool.execute, 'function')
  }
  assert.equal(byName(tools).zettel_write.parameters.properties.ops.maxItems, 64)
})

test('zettel_status and zettel_consolidate serialize handler results', async () => {
  const tools = byName(createMemoryTools(handlers('/tmp')))
  assert.match(await tools.zettel_status.execute({}), /"entryCount":1/)
  const consolidated = JSON.parse(await tools.zettel_consolidate.execute({ confirm: true }))
  assert.deepEqual(consolidated, { started: true, confirm: true })
  await assert.rejects(tools.zettel_consolidate.execute({ confirm: 'yes' }), /confirm/)
})

test('zettel_write applies real library ops and zettel_read reads them back', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'zettel-tools-'))
  try {
    await ensureLibrary(root)
    const tools = byName(createMemoryTools(handlers(root)))
    const written = JSON.parse(await tools.zettel_write.execute({
      ops: [{ op: 'write', path: 'projects/alpha.md', title: 'Alpha', lines: ['喜欢吃面'] }],
    }))
    assert.equal(written.applied.length, 1)
    const body = await readEntry(root, 'projects/alpha.md')
    assert.match(body, /- \[stated\] 喜欢吃面/)
    assert.equal(await tools.zettel_read.execute({ path: 'projects/alpha.md' }), body)

    const sensitive = JSON.parse(await tools.zettel_write.execute({
      ops: [{ op: 'append', path: 'projects/alpha.md', lines: ['身份证 11010519491231002X'] }],
    }))
    assert.equal(sensitive.rejectedSensitive, 1)
    assert.equal(sensitive.applied.length, 0)

    const deleted = JSON.parse(await tools.zettel_write.execute({
      ops: [{ op: 'delete', path: 'projects/alpha.md' }],
    }))
    assert.equal(deleted.rejected[0].reason, 'delete-disabled')
    assert.match(await tools.zettel_read.execute({ path: '../outside.md' }), /读取失败/)
  } finally {
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('zettel_write rejects malformed ops before touching the library', async () => {
  const tools = byName(createMemoryTools(handlers('/tmp')))
  await assert.rejects(tools.zettel_write.execute({ ops: [] }), /ops/)
  await assert.rejects(tools.zettel_write.execute({ ops: [{ path: 'projects/a.md' }] }), /op/)
  await assert.rejects(tools.zettel_read.execute({ path: '  ' }), /path/)
})
