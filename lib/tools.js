/**
 * Model-facing memory tools.
 *
 * These are plain tool definitions rather than definitions built with
 * @deepseek-ai/dsh-tools, so the plugin keeps its no-dependency, no-build setup.
 * The handlers are supplied by the Host entry and use the live config, library
 * lock state, and consolidation controller.
 */

const MAX_WRITE_OPS = 64

function textRender(_args, value) {
  return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }]
}

function defineTool(options) {
  return {
    name: options.name,
    description: options.description,
    parameters: options.parameters,
    output: {
      schema: { type: 'string' },
      render: textRender,
    },
    execute: options.execute,
  }
}

function json(value) {
  return JSON.stringify(value)
}

const PATH_DESCRIPTION = '记忆库内的相对路径，例如 projects/foo.md、profile.md 或 preferences.md；不要传绝对路径。'

const WRITE_DESCRIPTION = [
  '修改 DSH 记忆库（本地 Markdown）。',
  '只在用户明确说记住、存一下、改一下、忘掉，或说「以后都这样」时使用；不要自动保存闲聊。',
  'ops 按顺序执行，支持 append、write、str_replace、delete、rename；',
  '路径必须位于记忆库内，写入会经过路径、单条目大小、敏感信息检查。',
  '写入前先用 zettel_read 读要改的文件；已有条目用 append 或 str_replace，只有确实重写整个文件时才用 write + overwrite。',
  'delete 需要设置 allowDelete 打开；没有打开时会返回 delete-disabled。',
].join(' ')

export function createMemoryTools(handlers) {
  return [
    defineTool({
      name: 'zettel_status',
      description: '查看 DSH 记忆库的状态：是否启用、条目数、类目、条目路径、上次整理结果和当前整理进度。只读；需要最新目录或确认整理状态时使用。',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      async execute() {
        return json(await handlers.status())
      },
    }),
    defineTool({
      name: 'zettel_read',
      description: '读取 DSH 记忆库中的一个 Markdown 文件。path 是库内相对路径；返回原文，超长会截断。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path'],
        properties: {
          path: { type: 'string', description: PATH_DESCRIPTION },
        },
      },
      async execute(args) {
        const path = args?.path
        if (typeof path !== 'string' || path.trim().length === 0) throw new Error('path 必须是非空的记忆库相对路径')
        return handlers.read(path.trim())
      },
    }),
    defineTool({
      name: 'zettel_write',
      description: WRITE_DESCRIPTION,
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['ops'],
        properties: {
          ops: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_WRITE_OPS,
            description: '要依次执行的记忆库动作。',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['op'],
              properties: {
                op: {
                  type: 'string',
                  enum: ['append', 'write', 'str_replace', 'delete', 'rename'],
                  description: 'append 追加行；write 新建或合并/覆盖写入；str_replace 精确替换；delete 删除文件；rename 改名。',
                },
                path: { type: 'string', description: PATH_DESCRIPTION },
                title: { type: 'string', description: 'write 新文件时的标题；省略时用文件名。' },
                lines: {
                  type: 'array',
                  items: { type: 'string' },
                  description: '要追加或写入的事实行；程序会补上 - [stated] 前缀。',
                },
                old: { type: 'string', description: 'str_replace：要替换的原文；必须在文件中只出现一次。' },
                new: { type: 'string', description: 'str_replace：替换后的文字；留空表示删除该段。' },
                overwrite: { type: 'boolean', description: 'write：为 true 时覆盖整个文件；省略时对已有文件做合并追加。' },
                categoryLabel: { type: 'string', description: '新建类目时的中文显示名，2 至 6 字。' },
                from: { type: 'string', description: 'rename：旧路径。' },
                to: { type: 'string', description: 'rename：新路径。' },
              },
            },
          },
        },
      },
      async execute(args) {
        const ops = args?.ops
        if (!Array.isArray(ops) || ops.length === 0) throw new Error('ops 必须是非空数组')
        if (ops.length > MAX_WRITE_OPS) throw new Error(`一次最多 ${MAX_WRITE_OPS} 个 ops`)
        for (const op of ops) {
          if (op === null || typeof op !== 'object' || typeof op.op !== 'string') {
            throw new Error('每个 op 都必须是带字符串 op 字段的对象')
          }
        }
        return json(await handlers.write(ops))
      },
    }),
    defineTool({
      name: 'zettel_consolidate',
      description: [
        '手动开始一次 DSH 记忆整理：从待整理会话中提取长期事实并写入记忆库。',
        '只在用户明确要求整理记忆时使用。',
        '整理在后台执行；用 zettel_status 看进度。',
        '如果返回 needs-confirm，先向用户确认，再调用并传 confirm: true。',
      ].join(' '),
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          confirm: {
            type: 'boolean',
            description: '只有在用户确认本次较大整理的字符开销后才设为 true；通常省略。',
          },
        },
      },
      async execute(args) {
        if (args?.confirm !== undefined && typeof args.confirm !== 'boolean') {
          throw new Error('confirm 必须是布尔值')
        }
        return json(await handlers.consolidate(args?.confirm === true))
      },
    }),
  ]
}

export const MEMORY_TOOL_NAMES = [
  'zettel_status',
  'zettel_read',
  'zettel_write',
  'zettel_consolidate',
]
