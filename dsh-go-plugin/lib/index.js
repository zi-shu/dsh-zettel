/**
 * dsh-go native memory panel.
 *
 * The App draws a declared panel and the composer strip; this Host plugin
 * serves their data and handles taps. It reads and controls dsh-zettel through
 * the optional `zettelMemory` service, so either package can be installed
 * independently.
 */

const PANEL_ID = 'memory'
const CONFIRM_WINDOW_MS = 60_000
const POLL_MS = 2500
const ENTRY_PREVIEW = 20

function isEnglish(locale) {
  return String(locale ?? '').toLowerCase().startsWith('en')
}

function tr(locale, zh, en) {
  return isEnglish(locale) ? en : zh
}

function clip(text, limit) {
  const value = String(text ?? '')
  return value.length > limit ? `${value.slice(0, Math.max(0, limit - 1))}…` : value
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function formatTime(timestamp, locale) {
  if (!timestamp) return tr(locale, '从未', 'never')
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return tr(locale, '未知时间', 'unknown time')
  try {
    return date.toLocaleString(isEnglish(locale) ? 'en-US' : 'zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ')
  }
}

function formatBytes(size) {
  const value = Number(size) || 0
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

function outcomeLabel(outcome, locale) {
  switch (outcome) {
    case 'completed': return tr(locale, '已完成', 'completed')
    case 'partial': return tr(locale, '部分完成', 'partial')
    case 'failed': return tr(locale, '失败', 'failed')
    case 'cancelled': return tr(locale, '已取消', 'cancelled')
    case 'budget': return tr(locale, '预算到头', 'budget reached')
    case 'interrupted': return tr(locale, '上次中断', 'interrupted')
    default: return outcome ? String(outcome) : tr(locale, '未知', 'unknown')
  }
}

function lastResultText(status, locale) {
  const last = status.lastResult
  const at = status.lastConsolidatedAt ?? last?.at ?? null
  if (!last && !at) return tr(locale, '从未整理', 'never')
  const parts = [formatTime(at, locale)]
  if (last?.outcome) parts.push(outcomeLabel(last.outcome, locale))
  const failures = Array.isArray(last?.failures) ? last.failures.length : 0
  if (failures > 0) parts.push(tr(locale, `失败 ${failures}`, `failed ${failures}`))
  if (Number(last?.remaining) > 0) parts.push(tr(locale, `剩余 ${last.remaining}`, `left ${last.remaining}`))
  return parts.join(' · ')
}

function modelText(status, locale) {
  const model = status.model
  let route = ''
  if (model && model.provider && model.model) route = `${model.provider}/${model.model}`
  if (!route && status.defaultModel) route = status.defaultModel
  if (model?.reasoningEffort) route += ` · ${model.reasoningEffort}`
  return route || tr(locale, '未配置', 'not set')
}

function categoriesText(status, locale) {
  const categories = Array.isArray(status.categories) ? status.categories : []
  if (categories.length === 0) return tr(locale, '（无）', '(none)')
  return clip(categories.map(category => `${category.label ?? category.name} ${category.entries}`).join(' · '), 160)
}

function entryItems(status, locale) {
  const entries = Array.isArray(status.entries) ? status.entries : []
  const items = entries.slice(0, ENTRY_PREVIEW).map(entry => ({
    title: entry.path,
    subtitle: formatBytes(entry.size),
  }))
  if (items.length === 0) {
    return [{
      title: tr(locale, '尚无条目', 'No entries yet'),
      subtitle: tr(locale, '告诉 AI 记住一件事试试', 'Ask the AI to remember something'),
    }]
  }
  const more = Number(status.entryCount ?? entries.length) - items.length
  if (more > 0) {
    items.push({
      title: tr(locale, `还有 ${more} 条`, `${more} more`),
      subtitle: tr(locale, '可在 Web 记忆页或对话里查看', 'See the Web memory page or ask in chat'),
    })
  }
  return items
}

function recentText(status, locale) {
  const lines = Array.isArray(status.log) ? status.log.slice(-3) : []
  if (lines.length === 0) return `${tr(locale, '最近记录', 'Recent')}\n${tr(locale, '暂无整理记录', 'No consolidation log yet')}`
  return `${tr(locale, '最近记录', 'Recent')}\n${lines.map(line => clip(line, 140)).join('\n')}`
}

function runningText(run, locale) {
  if (!run) return ''
  const current = run.current ? `：${clip(run.current, 32)}` : ''
  return tr(locale, `正在整理 ${run.done}/${run.total}${current}`, `Consolidating ${run.done}/${run.total}${current}`)
}

function panelData(status, locale, pendingConfirmUntil) {
  const notice = (() => {
    if (!status) {
      return {
        text: tr(locale, '未找到 dsh-zettel 记忆插件', 'The dsh-zettel memory plugin is not loaded'),
        tone: 'warn',
      }
    }
    if (!status.enabled) {
      return {
        text: tr(locale, '记忆已关闭：不注入、不整理', 'Memory is off: no injection, no consolidation'),
        tone: 'warn',
      }
    }
    if (pendingConfirmUntil > Date.now()) {
      return {
        text: tr(locale, '这次整理内容较多，再点一次「记忆整理」确认', 'Large batch: tap Consolidate again to confirm'),
        tone: 'warn',
      }
    }
    if (status.run) {
      return { text: runningText(status.run, locale), tone: 'info' }
    }
    return { text: tr(locale, '记忆注入已开启', 'Memory injection is on'), tone: 'good' }
  })()
  return {
    notice: notice.text,
    noticeTone: notice.tone,
    entryCount: status?.entryCount ?? '—',
    categoryCount: Array.isArray(status?.categories) ? status.categories.length : '—',
    keyValues: [
      [tr(locale, '类目', 'Categories'), categoriesText(status ?? {}, locale)],
      [tr(locale, '上次整理', 'Last consolidation'), lastResultText(status ?? {}, locale)],
      [tr(locale, '整理模型', 'Consolidation model'), modelText(status ?? {}, locale)],
      [tr(locale, '记忆目录', 'Memory folder'), status?.memoryDir ?? '—'],
    ],
    entryItems: entryItems(status ?? {}, locale),
    recentText: status ? recentText(status, locale) : `${tr(locale, '最近记录', 'Recent')}\n${tr(locale, '等待记忆插件加载…', 'Waiting for the memory plugin…')}`,
  }
}

function buildView(locale) {
  return {
    type: 'stack',
    title: tr(locale, '记忆', 'Memory'),
    children: [
      { type: 'callout', text: { $: 'data.notice' }, tone: { $: 'data.noticeTone' } },
      {
        type: 'row',
        children: [
          { type: 'metric', label: tr(locale, '条目', 'Entries'), value: { $: 'data.entryCount' } },
          { type: 'metric', label: tr(locale, '类目', 'Categories'), value: { $: 'data.categoryCount' } },
        ],
      },
      { type: 'keyValue', items: { $: 'data.keyValues' } },
      {
        type: 'actions',
        items: [
          { label: tr(locale, '记忆整理', 'Consolidate'), action: 'consolidate', style: 'primary' },
          { label: tr(locale, '取消整理', 'Cancel'), action: 'cancel' },
          { label: tr(locale, '刷新', 'Refresh'), action: 'refresh' },
        ],
      },
      { type: 'text', text: tr(locale, '条目', 'Entries'), tone: 'muted' },
      { type: 'list', items: { $: 'data.entryItems' } },
      { type: 'text', text: { $: 'data.recentText' }, tone: 'muted' },
    ],
  }
}

function reasonToast(reason, locale) {
  switch (reason) {
    case 'disabled': return tr(locale, '记忆已关闭', 'Memory is off')
    case 'nothing-pending': return tr(locale, '没有待整理的会话', 'Nothing pending')
    case 'already-running': return tr(locale, '已经在整理中', 'Already running')
    case 'no-model': return tr(locale, '没有可用的默认模型', 'No default model')
    case 'no-session-query': return tr(locale, '宿主缺少会话查询服务', 'Session query is unavailable')
    default: return tr(locale, '整理没有开始', 'Consolidation did not start')
  }
}

export const name = 'local-zettel'

export function apply(ctx) {
  ctx.inject(['dshGo'], (scoped) => {
    let pendingConfirmUntil = 0
    const memory = () => scoped.get('zettelMemory')

    scoped.dshGo.panel(PANEL_ID, {
      view: (_scope, caps) => buildView(caps?.locale),
      data: (_scope, emit, caps) => {
        const locale = caps?.locale
        let stopped = false
        let busy = false
        const tick = async () => {
          if (stopped || busy) return
          busy = true
          try {
            const service = memory()
            if (!service) {
              emit(panelData(null, locale, pendingConfirmUntil))
              return
            }
            const status = await service.status()
            if (!stopped) emit(panelData(status, locale, pendingConfirmUntil))
          } catch (error) {
            if (!stopped) {
              emit({
                ...panelData(null, locale, pendingConfirmUntil),
                notice: clip(tr(locale, '读取记忆状态失败：', 'Could not read memory status: ') + errorMessage(error), 80),
                noticeTone: 'bad',
              })
            }
          } finally {
            busy = false
          }
        }
        void tick()
        const timer = setInterval(() => { void tick() }, POLL_MS)
        return () => {
          stopped = true
          clearInterval(timer)
        }
      },
      actions: {
        consolidate: (_scope, event) => {
          const service = memory()
          if (!service) return { toast: tr(event?.locale, '记忆插件未加载', 'Memory plugin is not loaded') }
          const confirm = pendingConfirmUntil > Date.now()
          return {
            pending: {
              label: tr(event?.locale, '正在准备整理…', 'Preparing consolidation…'),
              timeoutMs: 60_000,
            },
            result: async () => {
              try {
                const outcome = await service.consolidate({ confirm })
                if (outcome.started) {
                  pendingConfirmUntil = 0
                  return { toast: tr(event?.locale, '已开始整理', 'Consolidation started') }
                }
                if (outcome.reason === 'needs-confirm') {
                  pendingConfirmUntil = Date.now() + CONFIRM_WINDOW_MS
                  return { toast: tr(event?.locale, '内容较多，再点一次确认', 'Large batch — tap again to confirm') }
                }
                pendingConfirmUntil = 0
                return { toast: reasonToast(outcome.reason, event?.locale) }
              } catch (error) {
                pendingConfirmUntil = 0
                return { toast: clip(tr(event?.locale, '整理失败：', 'Consolidation failed: ') + errorMessage(error), 40) }
              }
            },
          }
        },
        cancel: (_scope, event) => {
          const service = memory()
          if (!service) return { toast: tr(event?.locale, '记忆插件未加载', 'Memory plugin is not loaded') }
          pendingConfirmUntil = 0
          try {
            const outcome = service.cancel()
            return { toast: outcome.cancelled
              ? tr(event?.locale, '已请求取消整理', 'Cancellation requested')
              : tr(event?.locale, '当前没有整理任务', 'No run in progress') }
          } catch (error) {
            return { toast: clip(tr(event?.locale, '取消失败：', 'Cancel failed: ') + errorMessage(error), 40) }
          }
        },
        refresh: () => ({ refresh: true }),
      },
    })
  })
}
