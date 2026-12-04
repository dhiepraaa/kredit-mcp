import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'kredit-mcp',
  component: 'Pane',
  requestId: 'kredit-mcp',
  props: {
    title: 'Kredit MCP',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const text = (t: string) => ({ value: { content: [{ type: 'text', text: t }], isError: false } })

test('panel menampilkan saldo Creative Claw dan ElevenLabs', async ($, on) => {
  let cc = 88
  const clock = mock.clock(on)
  mock.store(on)
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: {} as never }))
  on('command.register', () => ({ value: { command: 'kredit-mcp' } }))
  let opened = 0
  on('ui.open', () => {
    opened++
    return { value: { isPlaced: true } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.list', () => ({
    value: [
      { name: 'Read' },
      { name: 'mcp__creative_claw__get_credits_balance' },
      { name: 'mcp__eleven_labs__account_get_usage' },
    ],
  }) as never)
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 200000, tokens: 50000, percent: 25 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 23, resetsAt: '2027-01-01T00:00:00Z' },
        { kind: 'seven_day', percentUsed: 95 },
      ],
      cost: { usd: 1.5 },
    },
  }) as never)
  const servers: string[] = []
  on('mcp.call', (_, e) => {
    servers.push(`${e.server}/${e.tool}`)
    if (e.tool === 'get_credits_balance') return text(`Credits balance: ${cc}`)
    if (e.tool === 'account_get_usage')
      return text(
        JSON.stringify({
          tier: 'starter',
          character_count: 598,
          character_limit: 36493,
          next_character_count_reset_unix: 1799047422,
          voice_slots_used: 2,
          voice_limit: 10,
          current_overage: { amount: '0', currency: 'usd' },
        }),
      )
    if (e.tool === 'agents_list') return text(JSON.stringify({ agents: [], has_more: false }))
    return text('')
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(1000)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(servers).toContain('creative_claw/get_credits_balance')
  expect(servers).toContain('eleven_labs/account_get_usage')
  expect((await ui.find({ type: 'Text', text: /^88$/ }))?.text).toBe('88')
  expect((await ui.find({ type: 'Text', text: /^98%$/ }))?.text).toBe('98%')
  expect((await ui.find({ type: 'Text', text: /^77%$/ }))?.props.color).toBe('#4ade80')
  expect((await ui.find({ type: 'Text', text: /^5%$/ }))).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /Mingguan · sisa 5%/ }))?.text).toMatch(/terpakai 95%/)
  expect((await ui.find({ type: 'Text', text: /konteks sesi/ }))?.text).toMatch(/\$1\.50/)
  expect((await ui.find({ type: 'Text', text: /sisa 35\.895 kar/ }))?.text).toMatch(/reset/)
  await ui.unmount()

  cc = 80
  await clock.advance(61_000)
  const ui2 = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui2.find({ type: 'Text', text: /luar Claude/ }))?.text).toBe('Creative Claw · luar Claude')
  await ui2.unmount()

  const chip = await $.ui.mount({
    plugin: 'kredit-mcp',
    surface: 'desktop',
    component: 'BesidePrompt',
    props: { maxColumns: 40, floatRows: 0, floatColumns: 80, isWorking: false, view: {} },
  } as never)
  expect((await chip.find({ type: 'Text', text: /^80$/ }))?.text).toBe('80')
  expect((await chip.find({ type: 'Text', text: /^98%$/ }))?.text).toBe('98%')
  await chip.unmount()

  const before = opened
  const menu = await $.ui.mount({ plugin: 'kredit-mcp', surface: 'desktop', component: 'ContextMenu', props: {} })
  await menu.press({ key: 'kredit-open' })
  await clock.advance(10)
  expect(opened).toBe(before + 1)
  await menu.unmount()
})
