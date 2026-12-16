export type MeterCategory = {
  name: string
  tokens: number
  kind: 'used' | 'free' | 'buffer' | 'deferred'
}

export type MeterMemoryFile = { path: string; tokens: number }

export type MeterCache = {
  /** When the prompt cache lapses unless a request reads it first ($.clock.now() ms); null when nothing is cached. */
  expiresAt: number | null
  ttl: '5m' | '1h'
  /** Tokens the next request writes again if the cache has gone cold. */
  recacheTokens: number | null
}

export type Meter = {
  /** Input tokens of the last API response; null before the first one. */
  tokens: number | null
  window: number
  percent: number | null
  /** /context's rows, estimated locally (breakdown "summary"). */
  categories: MeterCategory[]
  memoryFiles: MeterMemoryFile[]
  /** The window the breakdown measures against (may be the compaction window). */
  breakdownMax: number | null
  /** Estimated session cost in USD (/cost's figure); null where there is no ledger. */
  costUsd: number | null
  /** True when some model had no known price and was priced at another's rates. */
  costApprox: boolean
  /** The main conversation's prompt cache; null before the first response. */
  cache: MeterCache | null
}

declare module 'claude-code' {
  interface PluginState {
    'context-meter': { meter: Meter | null; now: number }
  }
}
