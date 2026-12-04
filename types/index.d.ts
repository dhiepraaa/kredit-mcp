export type ElevenUsage = {
  used: number
  limit: number
  reset: number
  tier: string
  slots: number
  slotLimit: number
  overage: string
  agents: string
}

export type Snapshot = {
  cc?: number
  ccErr?: string
  el?: ElevenUsage
  elErr?: string
  at?: number
}

export type UsageEntry = {
  at: number
  svc: 'cc' | 'el'
  what: string
  cost: number
  isOutside: boolean
}

export type Usage = { cc: number; el: number }

export type Warned = { cc: boolean; el: boolean }

export type Pending = { cc?: string; el?: string }

export type HistPoint = { at: number; cc?: number; elUsed?: number }

export type ClaudeLimit = { kind: string; used: number; resetsAt?: string }

export type ClaudeUsage = { limits: ClaudeLimit[]; ctx?: number; usd?: number; at?: number }

declare module 'claude-code' {
  interface PluginState {
    'kredit-mcp': {
      snap: Shaped<Snapshot>
      log: Shaped<UsageEntry[]>
      session: Shaped<Usage>
      warned: Shaped<Warned>
      pending: Shaped<Pending>
      hist: Shaped<HistPoint[]>
      tick: Shaped<number>
      claude: Shaped<ClaudeUsage>
    }
  }
}
