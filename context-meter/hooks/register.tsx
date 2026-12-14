import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Meter } from '../types'

// Read-only: everything here comes from $.session.usage(). No network
// ("summary" estimates locally; "full" would call the token-count API),
// no files, no processes.

const PANE = 'context-meter'
const TITLE = 'Context usage'
const AMBER_AT = 10
const RED_AT = 25

const meter = atom({ plugin: 'context-meter', key: 'meter' } as const, null)

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}

export function readout(m: Meter | null): string {
  if (m === null) return 'ctx …'
  const used = m.tokens === null ? '–' : formatTokens(m.tokens)
  const base = used
  return m.costUsd === null ? base : `${base} · ${formatCost(m.costUsd, m.costApprox)}`
}

export function formatCost(usd: number, approx = false): string {
  const s = usd < 10 ? usd.toFixed(2) : usd < 100 ? usd.toFixed(1) : String(Math.round(usd))
  return `~$${s}${approx ? '+' : ''}`
}

export function colorFor(percent: number | null): 'warning' | 'error' | undefined {
  if (percent === null || percent < AMBER_AT) return undefined
  return percent > RED_AT ? 'error' : 'warning'
}

async function refresh($: EngineInterface): Promise<void> {
  const { context, cost } = await $.session.usage({ breakdown: 'summary' })
  const b = context.breakdown
  const next: Meter = {
    tokens: context.tokens ?? null,
    window: context.window,
    percent: context.percent ?? null,
    categories: (b?.categories ?? []).map(c => ({ name: c.name, tokens: c.tokens, kind: c.kind })),
    memoryFiles: (b?.memoryFiles ?? []).map(f => ({ path: f.path, tokens: f.tokens })),
    breakdownMax: b?.rawMaxTokens ?? null,
    costUsd: cost?.usd ?? null,
    costApprox: cost?.hasUnknownPrice === true,
  }
  await update($, meter, () => next)
}

function share(tokens: number, of: number | null): string {
  return of ? `${((tokens / of) * 100).toFixed(1)}%` : ''
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'context-meter',
      description: 'Show the context window breakdown in a pane',
    })
    await refresh($)

    return next(e)
  })

  // Fires after each main-thread turn (and on rate-limit moves).
  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('context') || e.changed.includes('cost')) await refresh($)

    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    await refresh($)

    return result
  })

  on('command.run', { command: 'context-meter' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })

    return { text: 'Context breakdown opened.' }
  })

  // The prompt footer's mode labels: the engine's modes are kept, the readout follows them.
  on('ui.render', { component: 'SessionMode' }, async ($, e) => {
    const m = await read($, meter)
    const modes = e.props.modes

    const { Box, Text, Button } = $.ui.resolve(e)
    const color = colorFor(m?.percent ?? null)

    return (
      <Box key="context-meter" gap={1}>
        {modes.length > 0 && <Text dimColor>{modes.join(' & ')} ·</Text>}
        <Button key="context-meter-open" plain onPress={() => $.ui.open({ id: PANE, title: TITLE })}>
          <Text color={color} dimColor={color === undefined}>
            {readout(m)}
          </Text>
        </Button>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const m = await read($, meter)
    const { Box, Text } = $.ui.resolve(e)

    if (m === null) return <Text dimColor>No usage measured yet.</Text>

    const color = colorFor(m.percent)
    const nameWidth = Math.max(12, ...m.categories.map(c => c.name.length)) + 2

    return (
      <Box flexDirection="column">
        <Text color={color} bold>
          {readout(m)}
        </Text>
        <Text dimColor>
          {m.tokens === null
            ? 'No API response yet in this window.'
            : 'Input tokens of the last API response (exact).'}
        </Text>
        {m.costUsd !== null && (
          <Text dimColor>
            Session cost {formatCost(m.costUsd, m.costApprox)}: a local list-price estimate, not the bill (on a
            subscription, nothing is charged per dollar).
          </Text>
        )}
        <Text> </Text>
        <Text bold>By category (estimated)</Text>
        {m.categories.length === 0 && <Text dimColor>Breakdown unavailable.</Text>}
        {m.categories.map(c => (
          <Box flexDirection="row">
            <Box width={nameWidth}>
              <Text dimColor={c.kind !== 'used'}>{c.name}</Text>
            </Box>
            <Box width={8}>
              <Text>{formatTokens(c.tokens)}</Text>
            </Box>
            <Text dimColor>{c.kind === 'deferred' ? 'not in window' : share(c.tokens, m.breakdownMax)}</Text>
          </Box>
        ))}
        {m.memoryFiles.length > 0 && <Text> </Text>}
        {m.memoryFiles.length > 0 && <Text bold>Memory files</Text>}
        {m.memoryFiles.map(f => (
          <Text>
            {formatTokens(f.tokens)} <Text dimColor>{f.path}</Text>
          </Text>
        ))}
        <Text> </Text>
        <Text dimColor>
          Categories are local estimates (/context summary mode), refreshed after each turn
          {m.breakdownMax !== null && m.breakdownMax !== m.window
            ? `; shares are of the ${formatTokens(m.breakdownMax)} compaction window`
            : ''}
          .
        </Text>
      </Box>
    )
  })
}
