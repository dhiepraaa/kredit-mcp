import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { ClaudeUsage, ElevenUsage, HistPoint, Pending, Snapshot, Usage, UsageEntry, Warned } from '../types'

const PANE = 'kredit-mcp'
const TITLE = 'Kredit MCP'
const POLL_MS = 60_000
const CC_MIN = 20
const EL_MIN_RATIO = 0.1

const snap = atom({ plugin: 'kredit-mcp', key: 'snap' } as const, {} as Snapshot, { shape: 'snap-1' })
const log = atom({ plugin: 'kredit-mcp', key: 'log' } as const, [] as UsageEntry[], { shape: 'log-1' })
const session = atom({ plugin: 'kredit-mcp', key: 'session' } as const, { cc: 0, el: 0 } as Usage, {
  shape: 'session-1',
})
const warned = atom({ plugin: 'kredit-mcp', key: 'warned' } as const, { cc: false, el: false } as Warned, {
  shape: 'warned-1',
})
const pending = atom({ plugin: 'kredit-mcp', key: 'pending' } as const, {} as Pending, { shape: 'pending-1' })
const hist = atom({ plugin: 'kredit-mcp', key: 'hist' } as const, [] as HistPoint[], { shape: 'hist-1' })
const tick = atom({ plugin: 'kredit-mcp', key: 'tick' } as const, 0, { shape: 'tick-1' })
const claude = atom({ plugin: 'kredit-mcp', key: 'claude' } as const, { limits: [] } as ClaudeUsage, {
  shape: 'claude-1',
})

type UsageLike = {
  rateLimits: { kind: string; percentUsed: number; resetsAt?: string }[]
  context: { percent?: number }
  cost?: { usd: number }
}
const toClaude = (u: UsageLike, at: number): ClaudeUsage => ({
  limits: u.rateLimits.map(r => ({ kind: r.kind, used: r.percentUsed, resetsAt: r.resetsAt })),
  ctx: u.context.percent,
  usd: u.cost?.usd,
  at,
})
const LIMIT_NAME: Record<string, string> = { five_hour: 'Sesi 5 jam', seven_day: 'Mingguan', spend_limit: 'Batas biaya' }
const sisaIso = (iso: string | undefined, now: number) => {
  if (!iso) return ''
  const ms = Date.parse(iso) - now
  if (!Number.isFinite(ms) || ms <= 0) return 'segera'
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  return h >= 24 ? `${Math.floor(h / 24)}h ${h % 24}j` : `${h}j ${m}m`
}

const C = {
  card: '#161b26',
  text: '#e5e7eb',
  muted: '#94a3b8',
  track: '#2a3142',
  green: '#4ade80',
  teal: '#2dd4bf',
  amber: '#fbbf24',
  red: '#f87171',
  blue: '#60a5fa',
  badgeBg: '#3b2a6b',
  badge: '#c4b5fd',
}
const toneOf = (left: number) => (left < 0.1 ? C.red : left < 0.3 ? C.amber : C.green)
const SPARK = '▁▂▃▄▅▆▇█'
const spark = (values: number[], width: number) => {
  const v = values.slice(-width)
  if (v.length === 0) return ''
  const lo = Math.min(...v)
  const hi = Math.max(...v)
  return v.map(x => SPARK[hi === lo ? 3 : Math.round(((x - lo) / (hi - lo)) * 7)] ?? '▁').join('')
}
const ago = (from: number, now: number) => {
  const s = Math.max(0, Math.round((now - from) / 1000))
  return s < 60 ? `${s} dtk` : `${Math.round(s / 60)} mnt`
}
const sisaWaktu = (unixReset: number, now: number) => {
  const ms = unixReset * 1000 - now
  if (ms <= 0) return 'segera'
  const d = Math.floor(ms / 86_400_000)
  const h = Math.floor((ms % 86_400_000) / 3_600_000)
  return d > 0 ? `${d}h ${h}j` : `${h}j`
}

const FREE = /^(get_|list_|show_|search_|estimate_|check_|find_|load_|account_|creative_get|creative_list|agents_(get|list|count|query|search|read|semantic))/

let busy = false

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const tanggal = (unix: number) => {
  const d = new Date(unix * 1000)
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`
}
const ribuan = (n: number) => {
  const s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return n < 0 ? `-${s}` : s
}
const bar = (ratio: number, width = 20) => {
  const full = Math.max(ratio > 0 ? 1 : 0, Math.min(width, Math.round(ratio * width)))
  return '█'.repeat(full) + '░'.repeat(width - full)
}
// Kolom nama selebar tetap (huruf mono) supaya semua bar mulai di kolom yang sama.
const NAME_COL = 12
const LOG_COL = 20
const fit = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s.padEnd(n, ' '))
const textOf = (r: { content: { text?: string }[]; isError?: boolean }) =>
  r.content.map(b => b.text ?? '').join('\n')

// Server MCP dicari dari nama tool-nya, jadi mod jalan di akun siapa pun.
const found: { cc?: string; el?: string } = {}
const PROBE = { cc: 'get_credits_balance', el: 'account_get_usage' } as const
const serverOf = (toolName: string, tool: string) =>
  toolName.startsWith('mcp__') && toolName.endsWith(`__${tool}`)
    ? toolName.slice(5, toolName.length - tool.length - 2)
    : undefined

async function callSvc($: EngineInterface, svc: 'cc' | 'el', tool: string, args: Record<string, unknown>) {
  const known = found[svc]
  if (known) return $.mcp.call(known, tool, args)
  const names = (await $.tool.list()).map(t => t.name)
  const candidates = names.map(n => serverOf(n, PROBE[svc])).filter((s): s is string => !!s)
  if (candidates.length === 0) throw new Error('konektor belum terhubung')
  let last: unknown
  for (const server of candidates) {
    try {
      const r = await $.mcp.call(server, tool, args)
      if (!r.isError) {
        found[svc] = server
        return r
      }
      last = new Error(textOf(r).slice(0, 120))
    } catch (err) {
      last = err
    }
  }
  throw last instanceof Error ? last : new Error('konektor tidak menjawab')
}

async function fetchCreativeClaw($: EngineInterface): Promise<number> {
  const r = await callSvc($, 'cc', 'get_credits_balance', {})
  const t = textOf(r)
  if (r.isError) throw new Error(t.slice(0, 120))
  const m = t.match(/balance[^\d-]*(-?[\d.,]+)/i) ?? t.match(/(-?\d[\d.,]*)/)
  if (!m) throw new Error('format saldo tidak dikenal')
  return Number((m[1] ?? '').replace(/,/g, ''))
}

async function fetchEleven($: EngineInterface): Promise<ElevenUsage> {
  const r = await callSvc($, 'el', 'account_get_usage', {})
  const t = textOf(r)
  if (r.isError) throw new Error(t.slice(0, 120))
  const u = JSON.parse(t)
  let agents = '?'
  try {
    const a = await callSvc($, 'el', 'agents_list', { page_size: 100 })
    const j = JSON.parse(textOf(a))
    agents = `${(j.agents ?? []).length}${j.has_more ? '+' : ''}`
  } catch {
    agents = '?'
  }
  return {
    used: Number(u.character_count ?? 0),
    limit: Number(u.character_limit ?? 0),
    reset: Number(u.next_character_count_reset_unix ?? 0),
    tier: String(u.tier ?? '-'),
    slots: Number(u.voice_slots_used ?? 0),
    slotLimit: Number(u.voice_limit ?? 0),
    overage: `${u.current_overage?.amount ?? '0'} ${String(u.current_overage?.currency ?? 'usd').toUpperCase()}`,
    agents,
  }
}

async function addUsage($: EngineInterface, entry: UsageEntry) {
  await update($, log, list => [entry, ...list].slice(0, 30))
  await update($, session, s => ({ ...s, [entry.svc]: s[entry.svc] + entry.cost }))
  const key = dayKey(entry.at)
  const today = ((await $.store.get('today')) ?? {}) as { day?: string; cc?: number; el?: number }
  const base = today.day === key ? today : { day: key, cc: 0, el: 0 }
  await $.store.set('today', { ...base, [entry.svc]: (base[entry.svc] ?? 0) + entry.cost })
}

async function warn($: EngineInterface, svc: 'cc' | 'el', isLow: boolean, text: string) {
  const w = await read($, warned)
  if (isLow && !w[svc]) {
    $.ui.toast(text)
    void $.ui.notify(text, { title: 'Kredit MCP', key: `low-${svc}` })
  }
  if (isLow !== w[svc]) await update($, warned, x => ({ ...x, [svc]: isLow }))
}

async function refresh($: EngineInterface) {
  if (busy) return
  busy = true
  try {
    const prev = await read($, snap)
    const now = await $.clock.now()
    const next: Snapshot = { ...prev, at: now }

    try {
      const cc = await fetchCreativeClaw($)
      next.cc = cc
      next.ccErr = undefined
      if (prev.cc !== undefined && cc < prev.cc) {
        const p = await read($, pending)
        await addUsage($, { at: now, svc: 'cc', what: p.cc ?? 'di luar Claude', cost: prev.cc - cc, isOutside: !p.cc })
        await update($, pending, x => ({ ...x, cc: undefined }))
      }
      await warn($, 'cc', cc < CC_MIN, `Creative Claw tinggal ${ribuan(cc)} kredit`)
    } catch (err) {
      next.ccErr = String((err as Error)?.message ?? err)
    }

    try {
      const el = await fetchEleven($)
      next.el = el
      next.elErr = undefined
      if (prev.el && el.used > prev.el.used && el.reset === prev.el.reset) {
        const p = await read($, pending)
        await addUsage($, {
          at: now,
          svc: 'el',
          what: p.el ?? 'di luar Claude',
          cost: el.used - prev.el.used,
          isOutside: !p.el,
        })
        await update($, pending, x => ({ ...x, el: undefined }))
      }
      const left = el.limit > 0 ? (el.limit - el.used) / el.limit : 1
      await warn($, 'el', left < EL_MIN_RATIO, `ElevenLabs tinggal ${ribuan(el.limit - el.used)} karakter`)
    } catch (err) {
      next.elErr = String((err as Error)?.message ?? err)
    }

    await update($, snap, () => next)
    await update($, hist, h => [...h, { at: now, cc: next.cc, elUsed: next.el?.used }].slice(-48))
    if (next.cc !== undefined) {
      const peak = Number((await $.store.get('ccPeak')) ?? 0)
      if (next.cc > peak) await $.store.set('ccPeak', next.cc)
    }
  } finally {
    busy = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'kredit-mcp', description: 'Buka panel sisa kredit MCP' })
    void $.ui.open({ id: PANE, title: TITLE })
    void refresh($).catch(() => undefined)
    $.clock.every(POLL_MS, () => void refresh($).catch(() => undefined))
    $.clock.every(15_000, () => void update($, tick, t => t + 1).catch(() => undefined))
    void (async () => {
      const u = await $.session.usage()
      const now = await $.clock.now()
      await update($, claude, () => toClaude(u, now))
    })().catch(() => undefined)
    return started
  })

  on('session.measure', async ($, e, next) => {
    const result = await next(e)
    const now = await $.clock.now()
    await update($, claude, () => toClaude(e, now)).catch(() => undefined)
    return result
  })

  on('command.run', { command: 'kredit-mcp' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    void refresh($).catch(() => undefined)
    return { text: 'Panel Kredit MCP dibuka.' }
  })

  on('tool.call', async ($, e, next) => {
    const server = e.tool.startsWith('mcp__') ? e.tool.slice(5, e.tool.lastIndexOf('__')) : ''
    const svc = !server
      ? undefined
      : server === found.cc
        ? 'cc'
        : server === found.el
          ? 'el'
          : undefined
    const result = await next(e)
    if (!svc) return result
    const name = e.tool.split('__').pop() ?? e.tool
    if (FREE.test(name)) return result
    const label = `${svc === 'cc' ? 'Creative Claw' : 'ElevenLabs'} · ${name.replace(/^creative_/, '').replace(/_/g, ' ')}`
    await update($, pending, x => ({ ...x, [svc]: label })).catch(() => undefined)
    refresh($).catch(() => undefined)
    return result
  })

  // A. Chip saldo di samping kotak chat
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const s = await read($, snap)
    if (s.cc === undefined && !s.el) return next(e)
    const peak = Math.max(Number((await $.store.get('ccPeak')) ?? 0), s.cc ?? 0)
    const ccTone = s.cc === undefined ? C.muted : toneOf(peak > 0 ? s.cc / peak : 1)
    const elLeft = s.el && s.el.limit > 0 ? (s.el.limit - s.el.used) / s.el.limit : undefined
    const elTone = elLeft === undefined ? C.muted : toneOf(elLeft)
    const cc = s.cc === undefined ? '–' : ribuan(s.cc)
    const el = elLeft === undefined ? '–' : `${Math.round(elLeft * 100)}%`
    const five = (await read($, claude)).limits.find(l => l.kind === 'five_hour')
    const clLeft = five ? Math.max(0, 100 - five.used) : undefined
    const cl = clLeft === undefined ? '' : `${Math.round(clLeft)}%`
    const full = `CC ${cc} · EL ${el}${cl ? ` · Claude ${cl}` : ''}`.length
    if (e.props.maxColumns < `CC ${cc} · EL ${el}`.length) return next(e)
    const showCl = cl !== '' && e.props.maxColumns >= full
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Text color={C.muted}>CC </Text>
        <Text bold color={ccTone}>{cc}</Text>
        <Text color={C.muted}> · EL </Text>
        <Text bold color={elTone}>{el}</Text>
        {showCl && <Text color={C.muted}> · Claude </Text>}
        {showCl && <Text bold color={toneOf((clLeft ?? 100) / 100)}>{cl}</Text>}
      </Box>
    )
  })

  // B. Baris di menu klik kanan
  on('ui.render', { component: 'ContextMenu' }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const open = async () => {
      await $.ui.open({ id: PANE, title: TITLE })
      void refresh($).catch(() => undefined)
    }
    return (
      <Box flexDirection="column">
        <Button key="kredit-open" onPress={() => void open().catch(() => undefined)}>
          Buka Kredit MCP <Text dimColor>Panel saldo Creative Claw & ElevenLabs</Text>
        </Button>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    await read($, tick)
    const s = await read($, snap)
    const list = await read($, log)
    const used = await read($, session)
    const points = await read($, hist)
    const now = await $.clock.now()
    const today = ((await $.store.get('today')) ?? {}) as { day?: string; cc?: number; el?: number }
    const peak = Math.max(Number((await $.store.get('ccPeak')) ?? 0), s.cc ?? 0)
    const isToday = today.day === dayKey(now)
    const cols = Math.max(24, Math.min(60, Number((e.props as { bodyColumns?: number })?.bodyColumns ?? 36) - 4))
    const small = Math.max(8, Math.round(cols * 0.38))

    const Bar = ({ ratio, color, width }: { ratio: number; color: string; width: number }) => {
      const r = Math.max(0, Math.min(1, ratio))
      const full = r > 0 ? Math.max(1, Math.round(r * width)) : 0
      return (
        <Box flexDirection="row">
          <Text mono color={color}>{'█'.repeat(full)}</Text>
          <Text mono color={C.track}>{'█'.repeat(width - full)}</Text>
        </Box>
      )
    }
    const Label = ({ children }: { children: unknown }) => (
      <Text bold color={C.text} size="footnote">
        {children as string}
      </Text>
    )
    const Sub = ({ children }: { children: unknown }) => (
      <Text color={C.muted} size="caption">
        {children as string}
      </Text>
    )

    const ccLeft = peak > 0 && s.cc !== undefined ? s.cc / peak : 0
    const ccTone = toneOf(ccLeft)
    const cu = await read($, claude)

    const el = s.el
    const elLeftChars = el ? el.limit - el.used : 0
    const elLeft = el && el.limit > 0 ? elLeftChars / el.limit : 0
    const period = 30.44 * 86_400_000
    const start = el ? el.reset * 1000 - period : now
    const elapsed = Math.max(0.01, Math.min(1, (now - start) / period))
    const elDays = Math.max(1, (now - start) / 86_400_000)
    const elPerDay = el ? el.used / elDays : 0
    const pace = el && el.limit > 0 ? (el.used / el.limit - elapsed) * 100 : 0
    const elTone = toneOf(elLeft)

    const ccSeries = points.map(p => p.cc).filter((x): x is number => x !== undefined)
    const elSeries = points.map(p => p.elUsed).filter((x): x is number => x !== undefined)
    const maxCost = Math.max(1, ...list.slice(0, 5).map(u => u.cost))

    return (
      <Box flexDirection="column" backgroundColor={C.card} borderStyle="round" borderColor={C.track} padding="md" gap="md">
        <Box flexDirection="row" justifyContent="space-between" alignItems="center">
          <Box flexDirection="row" gap="sm" alignItems="center">
            <Text color={s.ccErr || s.elErr ? C.amber : C.green}>●</Text>
            <Text bold color={C.text}>KREDIT MCP</Text>
            <Box backgroundColor={C.badgeBg} paddingX="sm">
              <Text bold color={C.badge} size="caption">LIVE 60s</Text>
            </Box>
          </Box>
          <Button label="Refresh" onPress={() => void refresh($).catch(() => undefined)}>
            {s.at ? `update ${ago(s.at, now)}` : 'memuat…'}
          </Button>
        </Box>

        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end">
            <Box flexDirection="row" gap="sm" alignItems="center">
              <Label>CLAUDE</Label>
              <Box backgroundColor={C.badgeBg} paddingX="sm">
                <Text bold color={C.badge} size="caption">PLAN</Text>
              </Box>
            </Box>
            <Text bold size="title" color={cu.limits[0] ? toneOf(1 - cu.limits[0].used / 100) : C.muted}>
              {cu.limits[0] ? `${Math.round(100 - cu.limits[0].used)}%` : '…'}
            </Text>
          </Box>
          {cu.limits.length === 0 && (
            <Sub>Belum ada data limit (muncul setelah respons Claude berikutnya, hanya untuk akun langganan).</Sub>
          )}
          {cu.limits.map(l => {
            const left = Math.max(0, 100 - l.used) / 100
            return (
              <Box key={l.kind} flexDirection="column">
                <Bar ratio={left} color={toneOf(left)} width={cols} />
                <Sub>
                  {`${LIMIT_NAME[l.kind] ?? l.kind} · sisa ${Math.round(left * 100)}% · terpakai ${l.used}%${l.resetsAt ? ` · reset ${sisaIso(l.resetsAt, now)}` : ''}`}
                </Sub>
              </Box>
            )
          })}
          {(cu.ctx !== undefined || cu.usd !== undefined) && (
            <Sub>
              {[
                cu.ctx !== undefined ? `konteks sesi terisi ${cu.ctx}%` : '',
                cu.usd !== undefined ? `estimasi biaya sesi $${cu.usd.toFixed(2)} (bukan tagihan)` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Sub>
          )}
        </Box>

        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end">
            <Label>CREATIVE CLAW</Label>
            {s.ccErr ? (
              <Text color={C.red} size="caption">gagal cek</Text>
            ) : (
              <Text bold size="title" color={ccTone}>
                {s.cc === undefined ? '…' : ribuan(s.cc)}
              </Text>
            )}
          </Box>
          <Bar ratio={ccLeft} color={ccTone} width={cols} />
          <Sub>
            {s.ccErr
              ? s.ccErr
              : `kredit · ${Math.round(ccLeft * 100)}% dari puncak ${ribuan(peak)} · sesi −${ribuan(used.cc)} · hari ini −${ribuan(isToday ? today.cc ?? 0 : 0)}`}
          </Sub>
        </Box>

        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end">
            <Box flexDirection="row" gap="sm" alignItems="center">
              <Label>ELEVENLABS</Label>
              {el && (
                <Box backgroundColor={C.badgeBg} paddingX="sm">
                  <Text bold color={C.badge} size="caption">{el.tier.toUpperCase()}</Text>
                </Box>
              )}
            </Box>
            {s.elErr ? (
              <Text color={C.red} size="caption">gagal cek</Text>
            ) : (
              <Text bold size="title" color={elTone}>
                {el ? `${Math.round(elLeft * 100)}%` : '…'}
              </Text>
            )}
          </Box>
          <Bar ratio={elLeft} color={elTone} width={cols} />
          <Sub>
            {s.elErr
              ? s.elErr
              : el
                ? `sisa ${ribuan(elLeftChars)} kar · reset ${sisaWaktu(el.reset, now)} · ${ribuan(elPerDay)}/hari · ${pace >= 0 ? '+' : ''}${pace.toFixed(0)}% vs pace`
                : ''}
          </Sub>
        </Box>

        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end">
            <Label>HIGGSFIELD</Label>
            <Text bold size="title" color={C.muted}>—</Text>
          </Box>
          <Bar ratio={0} color={C.muted} width={cols} />
          <Sub>belum terhubung · kartu aktif setelah MCP Higgsfield tersambung</Sub>
        </Box>

        <Box flexDirection="column" gap="xs" borderStyle="single" borderColor={C.track} paddingTop="sm">
          {[
            {
              name: 'Voice slot',
              ratio: el && el.slotLimit > 0 ? el.slots / el.slotLimit : 0,
              value: el ? `${el.slots}/${el.slotLimit}` : '–',
              color: el && el.slotLimit > 0 ? toneOf(1 - el.slots / el.slotLimit) : C.teal,
            },
            { name: 'Agent aktif', ratio: el && el.agents !== '0' ? 1 : 0, value: el?.agents ?? '–', color: C.teal },
            {
              name: 'Overage',
              ratio: el && !el.overage.startsWith('0 ') ? 1 : 0,
              value: el?.overage ?? '–',
              color: el && !el.overage.startsWith('0 ') ? C.amber : C.teal,
            },
            {
              name: 'Hari ini',
              ratio: isToday && (today.el ?? 0) > 0 && el ? Math.min(1, (today.el ?? 0) / Math.max(1, elPerDay * 2)) : 0,
              value: `${ribuan(isToday ? today.el ?? 0 : 0)} kar`,
              color: C.teal,
            },
          ].map(row => (
            <Box key={row.name} flexDirection="row" alignItems="center" gap="sm">
              <Text mono color={C.teal}>●</Text>
              <Text mono color={C.text} bold>{fit(row.name, NAME_COL)}</Text>
              <Bar ratio={row.ratio} color={row.color} width={small} />
              <Text color={row.color} size="caption" bold>{row.value}</Text>
            </Box>
          ))}
        </Box>

        <Box flexDirection="column" gap="xs">
          <Text color={C.muted} size="caption" bold>PEMAKAIAN TERAKHIR · SESI INI</Text>
          {list.length === 0 && <Sub>Belum ada pemakaian sejak panel dibuka.</Sub>}
          {list.slice(0, 5).map(u => {
            const color = u.isOutside ? C.amber : C.blue
            const who = u.isOutside ? `${u.svc === 'cc' ? 'Creative Claw' : 'ElevenLabs'} · luar Claude` : u.what
            return (
              <Box key={`${u.at}-${u.svc}`} flexDirection="row" alignItems="center" gap="sm">
                <Text mono color={color}>●</Text>
                <Text mono color={C.text} bold>{fit(who.replace(/^Creative Claw/, 'CC').replace(/^ElevenLabs/, 'EL'), LOG_COL)}</Text>
                <Bar ratio={u.cost / maxCost} color={color} width={small} />
                <Text color={color} size="caption" bold>
                  {clock(u.at).slice(0, 5)} · −{ribuan(u.cost)} {u.svc === 'cc' ? 'kr' : 'kar'}
                </Text>
              </Box>
            )
          })}
        </Box>

        <Box flexDirection="column">
          <Text mono color={C.blue}>{spark(elSeries.length > 1 ? elSeries : ccSeries, cols) || '▁'.repeat(cols)}</Text>
          <Sub>{elSeries.length > 1 ? 'tren karakter ElevenLabs terpakai' : 'tren mulai tergambar setelah beberapa kali cek'}</Sub>
        </Box>
      </Box>
    )
  })
}
