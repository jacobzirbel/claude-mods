import { expect, test } from 'claude-code/testing'
import type { SessionUsage } from 'claude-code'

import { cacheColor, cacheLabel, colorFor, formatLeft, formatTokens, readout } from './register'

const WINDOW = 1_000_000
const CLOCK = 1_700_000_000_000

function usage(tokens: number): SessionUsage {
  return {
    startedAt: 0,
    rateLimits: [],
    context: {
      tokens,
      window: WINDOW,
      percent: Math.round((tokens / WINDOW) * 100),
      breakdown: {
        categories: [
          { name: 'System prompt', tokens: 3_000, color: 'promptBorder', isDeferred: false, kind: 'used' },
          { name: 'Messages', tokens: tokens - 3_000, color: 'permission', isDeferred: false, kind: 'used' },
          { name: 'Free space', tokens: WINDOW - tokens, color: 'inactive', isDeferred: false, kind: 'free' },
        ],
        totalTokens: tokens,
        maxTokens: WINDOW,
        rawMaxTokens: WINDOW,
        autocompactSource: 'model-default',
        percentage: Math.round((tokens / WINDOW) * 100),
        gridRows: [],
        model: 'test',
        memoryFiles: [{ path: 'CLAUDE.md', type: 'Project', tokens: 900 }],
        mcpTools: [],
        agents: [],
        isAutoCompactEnabled: true,
        apiUsage: null,
      },
    },
    promptCache: { isWarm: true, expiresAt: CLOCK + 300_000, ttl: '5m', recacheTokens: tokens },
  } as unknown as SessionUsage
}

test('formats tokens compactly', () => {
  expect(formatTokens(950)).toBe('950')
  expect(formatTokens(420_000)).toBe('420k')
  expect(formatTokens(1_000_000)).toBe('1M')
  expect(formatTokens(1_500_000)).toBe('1.5M')
})

test('colour shifts at 10% and past 25%', () => {
  expect(colorFor(null)).toBeUndefined()
  expect(colorFor(9)).toBeUndefined()
  expect(colorFor(10)).toBe('warning')
  expect(colorFor(25)).toBe('warning')
  expect(colorFor(26)).toBe('error')
})

test('readout before the first response', () => {
  expect(readout(null)).toBe('ctx …')
  expect(
    readout({
      tokens: null,
      window: WINDOW,
      percent: null,
      categories: [],
      memoryFiles: [],
      breakdownMax: null,
      costUsd: 1.234,
      costApprox: false,
      cache: null,
    }),
  ).toBe('– · ~$1.23')
})

test('cache countdown', () => {
  const c = { expiresAt: 300_000, ttl: '5m' as const, recacheTokens: 40_000 }
  expect(formatLeft(299_001)).toBe('5:00')
  expect(formatLeft(61_000)).toBe('1:01')
  expect(formatLeft(3_600_000)).toBe('1h00')
  expect(cacheLabel(null, 0)).toBeNull()
  expect(cacheLabel({ ...c, expiresAt: null }, 0)).toBeNull()
  expect(cacheLabel(c, 0)).toBe('cache 5:00')
  expect(cacheLabel(c, 300_000)).toBe('cache cold')
  expect(cacheColor(c, 0)).toBeUndefined()
  expect(cacheColor(c, 250_000)).toBe('warning')
  expect(cacheColor(c, 400_000)).toBe('error')
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`footer readout follows each turn (${surface})`, async ($, on) => {
    let tokens = 50_000
    const opened: string[] = []
    on('session.usage', () => ({ value: usage(tokens) }))
    on('clock.now', () => ({ value: CLOCK }))
    on('clock.every', () => ({ deny: 'no ticks in this test' }))
    on('session.measure', ($, e) => ({ changed: e.changed }))
    on('ui.open', ($, e) => {
      opened.push(e.id)
      return { value: { isPlaced: true } }
    })

    const measure = () =>
      $.session.measure({ context: usage(tokens).context, rateLimits: [], changed: ['context'] })

    await measure()
    const ui = await $.ui.mount({
      plugin: 'context-meter',
      surface,
      component: 'SessionMode',
      props: { modes: ['focus'] },
    })
    expect((await ui.find({ key: 'context-meter-open' }))?.text).toBe('50k')
    expect((await ui.find({ key: 'context-meter-cache' }))?.text).toBe('· cache 5:00')

    tokens = 420_000
    await measure()
    expect((await ui.find({ key: 'context-meter-open' }))?.text).toBe('420k')

    await ui.press({ key: 'context-meter-open' })
    expect(opened).toEqual(['context-meter'])
  })
}
