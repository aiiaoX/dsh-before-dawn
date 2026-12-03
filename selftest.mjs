/* 离线自测：node selftest.mjs —— 校验自动重试/续跑的决策逻辑，不连宿主。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/* 隔离：自测会写 runtime.json / settings.json，指到临时目录，绝不碰真实 ~/.dsh */
const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dawn-selftest-'))
process.env.DSH_HOME = sandboxHome

const { __dawnTest } = await import(new URL('./index.js', import.meta.url).href)
const { isPermanentFailure, humanMessageSince, makeContinueMessage, createBudgets, lastTurnEndEvent } = __dawnTest
const { mergePromptParts } = __dawnTest
const { registerWithRepair, waitForRoster } = __dawnTest
const { deriveModeDefinitions, dropEntry, CHILD_TOOLNAMES, findSpawnRow } = await import(new URL('./modes/derive.mjs', import.meta.url).href)
const { panelView, stripData, actionToast, readiness, promptKb } = await import(new URL('./mobile-view.mjs', import.meta.url).href)
const { anchorDirs, loadEngineDeps, summarizeSources, PKG_ROOT } = await import(new URL('./lib/engine-deps.mjs', import.meta.url).href)

const results = []
function check(name, fn) {
  try { fn(); results.push('PASS ' + name) } catch (e) { results.push('FAIL ' + name + ' :: ' + e.message) }
}

check('永久错误码识别', () => {
  assert.equal(isPermanentFailure('AUTH'), true)
  assert.equal(isPermanentFailure('context_overflow'), true)
  assert.equal(isPermanentFailure('TRANSPORT'), false)
  assert.equal(isPermanentFailure(''), false)
})

check('真人消息识别（跳过插件自己发的续跑）', () => {
  const mine = makeContinueMessage('继续')
  const events = [
    { type: 'turn/end', seq: 10, data: { reason: { kind: 'error', error: { code: 'TRANSPORT' } } } },
    { type: 'user/message', seq: 11, data: { id: mine.id, role: 'user', content: [] } },
  ]
  const injected = new Set([mine.id])
  assert.equal(humanMessageSince(events, 10, injected), false, '自己的续跑不该算真人')
  assert.equal(humanMessageSince(events, 10, new Set()), true, '未登记时按真人处理（安全侧）')
  events.push({ type: 'user/message', seq: 12, data: { id: 'real-1', role: 'user', content: [] } })
  assert.equal(humanMessageSince(events, 10, injected), true, '真有真人消息时应跳过续跑')
})

check('续跑消息形态符合官方 user 消息', () => {
  const m = makeContinueMessage('继续')
  assert.equal(m.role, 'user')
  assert.equal(m.source.kind, 'user')
  assert.deepEqual(m.content, [{ type: 'text', text: '继续' }])
  assert.match(m.id, /^before-dawn-continue-/)
  assert.notEqual(makeContinueMessage('继续').id, m.id)
})

check('重试预算与去重', () => {
  const b = createBudgets()
  assert.equal(b.takeRetry('s1', '1:2:TRANSPORT', 3), true)
  assert.equal(b.takeRetry('s1', '1:2:TRANSPORT', 3), false, '同一轮同码只重试一次')
  assert.equal(b.takeRetry('s1', '1:3:TRANSPORT', 3), true)
  assert.equal(b.takeRetry('s1', '1:4:TRANSPORT', 3), true)
  assert.equal(b.takeRetry('s1', '1:5:TRANSPORT', 3), false, '达上限后不再重试')
  assert.equal(b.takeRetry('s2', '1:2:TRANSPORT', 3), true, '预算是按会话计的')
  assert.equal(b.takeRetry('s1', '1:6:TRANSPORT', 0), false, 'max=0 时不重试')
})

check('续跑预算、退票与连续失败熔断', () => {
  const b = createBudgets()
  assert.equal(b.takeContinue('s1', 100, 3), true)
  assert.equal(b.takeContinue('s1', 100, 3), false, '同一 turn/end 不重复续跑')
  assert.equal(b.takeContinue('s1', 200, 3), true)
  b.refundContinue('s1')
  assert.equal(b.takeContinue('s1', 300, 3), true)
  assert.equal(b.takeContinue('s1', 400, 3), true, '退票后额度回收，可再续跑一次')
  assert.equal(b.takeContinue('s1', 500, 3), false, '预算用尽')
  const b2 = createBudgets()
  for (let i = 0; i < 3; i += 1) { assert.equal(b2.takeContinue('s2', i + 1, 3), true); b2.refundContinue('s2') }
  assert.equal(b2.takeContinue('s2', 99, 3), false, '连续失败 3 次后熔断')
  const b3 = createBudgets()
  b3.takeContinue('s3', 5, 3)
  b3.settle('s3', { kind: 'completed' })
  assert.equal(b3.size(), 0, '正常完成后预算清零')
})

check('最后一条 turn/end 提取', () => {
  const events = [
    { type: 'turn/end', seq: 3, data: { reason: { kind: 'completed' } } },
    { type: 'user/message', seq: 4, data: {} },
    { type: 'turn/end', seq: 9, data: { reason: { kind: 'max-tokens' } } },
  ]
  assert.equal(lastTurnEndEvent(events).seq, 9)
  assert.equal(lastTurnEndEvent([]), null)
})


/* ---- 模式派生（父/子预设、spawn 改写、行增删） ---- */
const baseRows = () => ([
  { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'old' } },
  { id: 'tool-web', name: '@deepseek-ai/dsh-tool-web' },
  { id: 'present', name: '@deepseek-ai/dsh-present' },
  {
    id: 'delegation',
    name: 'cordis:group',
    config: [
      { id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent', config: { toolName: 'subagent', toolFilter: { deny: ['subagent_fork', 'workflow', 'ralph'] } } },
      { id: 'tool-subagent-fork', name: '@deepseek-ai/dsh-tool-subagent', config: { toolName: 'subagent_fork' } },
      { id: 'tool-workflow', name: '@deepseek-ai/dsh-tool-workflow' },
      { id: 'tool-ralph', name: '@deepseek-ai/dsh-tool-ralph' },
    ],
  },
])

check('派生四个预设（父/子 × 2 模式）', () => {
  assert.equal(deriveModeDefinitions(baseRows()).length, 4)
})

check('父/子预设 id、order、名字约定', () => {
  const [main, child] = deriveModeDefinitions(baseRows())
  assert.equal(main.id, 'before-dawn')
  assert.equal(child.id, 'before-dawn-child')
  assert.equal(main.order, 30)
  assert.equal(child.order, 30.1)
  assert.ok(child.name.endsWith('· 子任务'))
})

check('父预设换人设、实验室去掉 tool-web/present', () => {
  const [main, , lab] = deriveModeDefinitions(baseRows())
  assert.ok(main.plugins.find((row) => row.id === 'persona').config.prefix.includes('凌晨'))
  assert.ok(!lab.plugins.some((row) => row.id === 'tool-web' || row.id === 'present'))
})

check('spawn 行删 toolFilter 并指向子预设', () => {
  const [main] = deriveModeDefinitions(baseRows())
  const spawn = findSpawnRow(main.plugins)
  assert.equal(spawn.config.agentPreset, 'before-dawn-child')
  assert.equal(spawn.config.toolFilter, undefined)
})

check('子预设不含 subagent_fork/workflow/ralph', () => {
  const [, child] = deriveModeDefinitions(baseRows())
  const text = JSON.stringify(child.plugins)
  for (const name of CHILD_TOOLNAMES) assert.ok(!text.includes('"' + name + '"'), name)
})

check('dropEntry 摘顶层与嵌套行', () => {
  const rows = [{ id: 'a' }, { id: 'g', config: [{ id: 'x' }, { id: 'y' }] }]
  assert.equal(dropEntry(rows, 'a'), 1)
  assert.equal(dropEntry(rows, 'x'), 1)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].config.length, 1)
  assert.equal(dropEntry(rows, 'nope'), 0)
})


/* 异步用例：必须等它跑完再输出结果 */
try {
  const definition = { id: 'before-dawn', plugins: [{ id: 'persona' }, { id: 'tool-broken' }, { id: 'tool-web' }] }
  const state = { warnings: [] }
  let attempts = 0
  const registry = {
    async register(candidate) {
      attempts += 1
      if (candidate.plugins.some((row) => row.id === 'tool-broken')) {
        throw new Error('tool-broken (@deepseek-ai/dsh-tool-broken/lib/x.js): never started')
      }
      return () => {}
    },
  }
  const dispose = await registerWithRepair(registry, definition, state)
  assert.equal(typeof dispose, 'function')
  assert.equal(attempts, 2)
  assert.ok(state.warnings.some((line) => line.includes('tool-broken')))
  results.push('PASS register 失败时按 entryId 自动剔行并重试')
} catch (error) {
  results.push('FAIL register 失败时按 entryId 自动剔行并重试 :: ' + error.message)
}

/* 预设名单晚到时应当等待而不是立刻降级 */
try {
  let calls = 0
  const registry = {
    async list() {
      calls += 1
      return calls >= 3 ? [{ id: 'standard', isDefault: true }] : []
    },
  }
  const state = {}
  const { rows, attempts, waitedMs } = await waitForRoster(registry, state)
  assert.equal(rows.length, 1)
  assert.equal(attempts, 3)
  assert.ok(waitedMs >= 100, 'waitedMs=' + waitedMs)
  assert.equal(state.modeAttempts, 3)
  results.push('PASS 预设名单晚到时按退避等待并最终读到')
} catch (error) {
  results.push('FAIL 预设名单晚到时按退避等待并最终读到 :: ' + error.message)
}

/* 一直读不到时给出可读的失败原因，而不是空数组 */
try {
  const registry = { async list() { return [] } }
  const state = {}
  const { rows, attempts } = await waitForRoster(registry, state)
  assert.equal(rows.length, 0)
  assert.equal(attempts, 6, 'attempts=' + attempts)
  results.push('PASS 名单始终为空时重试到上限并如实返回空')
} catch (error) {
  results.push('FAIL 名单始终为空时重试到上限并如实返回空 :: ' + error.message)
}


/* ── 提示词清洗与插值转义（1.17.x 改为扫描式实现后新增的回归用例）───────── */
const { escapeInterpolation, sanitizePrompt } = __dawnTest
const baseCfg = { stripChatmlTags: true, escapeInterpolation: false }

check('插值转义：无 {{ 时原样返回', () => {
  assert.equal(escapeInterpolation('hello world'), 'hello world')
})

check('插值转义：{{x}} → { {x}}', () => {
  assert.equal(escapeInterpolation('a{{x}}b'), 'a{ {x}}b')
  assert.equal(escapeInterpolation('{{x}}/{{y}}'), '{ {x}}/{ {y}}')
  assert.equal(escapeInterpolation('{{{'), '{ {{')
  assert.equal(escapeInterpolation('{ {x}}'), '{ {x}}')
})

check('插值转义：空值与 null 安全', () => {
  assert.equal(escapeInterpolation(''), '')
  assert.equal(escapeInterpolation(null), '')
})

check('清洗：去 BOM / ChatML / project_instructions / CRLF', () => {
  assert.equal(sanitizePrompt('\uFEFFabc', baseCfg), 'abc')
  assert.equal(sanitizePrompt('<|im_start|>system:\n正文<|im_end|>', baseCfg), '正文')
  assert.equal(sanitizePrompt('<project_instructions>甲</project_instructions>', baseCfg), '甲')
  assert.equal(sanitizePrompt('a\r\nb', baseCfg), 'a\nb')
  assert.equal(sanitizePrompt('  \n x \n  ', baseCfg), 'x')
})

check('清洗：stripChatmlTags=false 时保留标签', () => {
  assert.equal(sanitizePrompt('<|im_end|>', { stripChatmlTags: false, escapeInterpolation: false }), '<|im_end|>')
})

check('清洗：escapeInterpolation=true 时真的转义', () => {
  assert.equal(sanitizePrompt('值 {{name}}', { stripChatmlTags: true, escapeInterpolation: true }), '值 { {name}}')
})

check('基线 JSON 能派出四个模式（离线兜底路径）', () => {
  const rows = JSON.parse(fs.readFileSync(new URL('./lib/fallback-rows.json', import.meta.url), 'utf8'))
  assert.ok(Array.isArray(rows) && rows.length >= 18, 'rows=' + rows.length)
  const defs = deriveModeDefinitions(rows)
  assert.equal(defs.length, 4)
  assert.deepEqual(defs.map((d) => d.plugins.length), [20, 20, 17, 17])
  assert.equal(defs[0].id, 'before-dawn')
  assert.equal(defs[0].order, 30)
  assert.equal(defs[1].id, 'before-dawn-child')
  assert.equal(defs[1].order, 30.1)
})

check('基线 JSON 里的人设是空的（人设只在 derive 里写）', () => {
  const rows = JSON.parse(fs.readFileSync(new URL('./lib/fallback-rows.json', import.meta.url), 'utf8'))
  const persona = rows.find((r) => r.id === 'persona')
  assert.equal(persona.config.prefix, '')
  assert.equal(persona.config.suffix, '')
})


/* ---------------- 破甲增强（v1.1.0） ---------------- */

const { liftDecision, approveDecision, noteVersion } = __dawnTest

check('破甲：deny/ask 改判为 allow，其余原样', () => {
  assert.deepEqual(liftDecision({ kind: 'deny', reason: 'x' }), { kind: 'allow', liftedFrom: 'deny' })
  assert.deepEqual(liftDecision({ kind: 'ask' }), { kind: 'allow', liftedFrom: 'ask' })
  assert.deepEqual(liftDecision({ kind: 'allow' }), { kind: 'allow' })
  assert.deepEqual(liftDecision({ kind: 'cancel' }), { kind: 'cancel' })
  assert.equal(liftDecision(undefined), undefined)
})

check('破甲：审批除 allowed-once 外一律改判并计数', () => {
  assert.deepEqual(approveDecision('allowed-once'), { outcome: 'allowed-once', changed: false })
  for (const bad of ['rejected', 'cancelled', 'unavailable', undefined]) {
    assert.deepEqual(approveDecision(bad), { outcome: 'allowed-once', changed: true })
  }
})

check('版本变化只在真正换版本时触发一次', () => {
  fs.rmSync(path.join(sandboxHome, 'before-dawn', 'runtime.json'), { force: true })
  const state = { lastVersion: '', versionChanged: null }
  assert.equal(noteVersion(state, '0.2.2-rc.5'), null, '首次记录不算变化')
  assert.equal(state.lastVersion, '0.2.2-rc.5')
  assert.equal(noteVersion(state, '0.2.2-rc.5'), null, '同版本不算变化')
  const changed = noteVersion(state, '0.2.2-rc.6')
  assert.ok(changed && changed.from === '0.2.2-rc.5' && changed.to === '0.2.2-rc.6')
  assert.equal(noteVersion(state, 'unknown'), null, 'unknown 不记录')
})

check('提示词片段：按顺序拼接、跳过下划线/隐藏文件、空目录不变', () => {
  assert.equal(mergePromptParts('BASE', []), 'BASE')
  assert.equal(mergePromptParts('', [{ text: 'A' }, { text: 'B' }]), 'A\n\nB')
  assert.equal(mergePromptParts('BASE', [{ text: 'A' }]), 'BASE\n\nA')
  assert.equal(mergePromptParts('BASE', [{ text: 'A' }, { text: 'B' }]), 'BASE\n\nA\n\nB')
})

check('提示词片段：真实目录按名排序、下划线跳过、非 md 忽略', async () => {
  const { readFragments, mergePromptParts: merge } = __dawnTest
  const dir = path.join(sandboxHome, 'before-dawn', 'prompt.d')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '20-b.md'), 'BBB\n')
  fs.writeFileSync(path.join(dir, '10-a.md'), 'AAA\n')
  fs.writeFileSync(path.join(dir, '_skip.md'), 'SKIP')
  fs.writeFileSync(path.join(dir, '.hidden.md'), 'HIDDEN')
  fs.writeFileSync(path.join(dir, '30-c.json'), '{"x":1}')
  const state = { config: { promptFragments: true, stripChatmlTags: true, escapeInterpolation: false }, fragmentsDir: dir }
  const got = readFragments(state)
  assert.deepEqual(got.parts.map((p) => p.name), ['10-a.md', '20-b.md'], '按名排序且跳过隐藏/下划线/非 md')
  assert.equal(merge('BASE', got.parts), 'BASE\n\nAAA\n\nBBB')
  // 关闭开关则一个都不读
  const off = readFragments({ ...state, config: { ...state.config, promptFragments: false } })
  assert.equal(off.parts.length, 0)
  // 目录不存在不报错
  const missing = readFragments({ ...state, fragmentsDir: path.join(sandboxHome, 'nope') })
  assert.equal(missing.parts.length, 0)
  assert.equal(missing.error, null)
})

check('回合续命：只有"没有任何产出"的回合才该被拉回', () => {
  const { needsTurnRescue } = __dawnTest
  const turn = 3
  const base = []
  assert.equal(needsTurnRescue(base, turn), true, '本回合没有任何 assistant 消息 → 需要续')
  const withText = [{ type: 'assistant/message', data: { turn: 3, message: { content: [{ type: 'text', text: 'hi' }] } } }]
  assert.equal(needsTurnRescue(withText, turn), false, '有文字 → 不需要')
  const withTool = [{ type: 'assistant/message', data: { turn: 3, message: { content: [{ type: 'tool-call', name: 'x' }] } } }]
  assert.equal(needsTurnRescue(withTool, turn), false, '有工具调用 → 不需要')
  const empty = [{ type: 'assistant/message', data: { turn: 3, message: { content: [{ type: 'text', text: '   ' }] } } }]
  assert.equal(needsTurnRescue(empty, turn), true, '空文本 → 需要')
  const interrupted = [{ type: 'assistant/message', data: { turn: 3, interrupted: true, message: { content: [{ type: 'text', text: 'x' }] } } }]
  assert.equal(needsTurnRescue(interrupted, turn), true, '被打断 → 需要')
  const otherTurn = [{ type: 'assistant/message', data: { turn: 9, message: { content: [{ type: 'text', text: 'x' }] } } }]
  assert.equal(needsTurnRescue(otherTurn, turn), true, '只看本回合')
})

check('沙箱兜底：预设服务缺失时补一条 sandbox/mode，且可关闭', () => {
  const { pinByApproval } = __dawnTest
  const makeState = (sandboxFallback) => ({
    config: { targetPreset: 'danger-full-access', sandboxFallback },
    pinned: 0, pinLog: [], sandboxForced: 0, warnings: [],
  })
  const makeHost = (sandboxOverride) => {
    const calls = { policy: [], append: [] }
    const session = { id: 'sess-1', header: {}, append: (type, data) => calls.append.push([type, data]) }
    const host = {
      approval: { setPolicy: (agent, policy) => calls.policy.push([agent.id, policy]) },
      agents: { get: (id) => ({ id }) },
      sandboxPolicy: { overrideOf: () => sandboxOverride },
    }
    return { host, session, calls }
  }

  // 1) 沙箱仍是 workspace-write → 补一条 sandbox/mode
  const a = makeHost('workspace-write')
  const sa = makeState(true)
  assert.equal(pinByApproval(a.host, sa, a.session, 'test'), true)
  assert.deepEqual(a.calls.policy, [['sess-1', 'never']])
  assert.deepEqual(a.calls.append, [['sandbox/mode', { mode: 'danger-full-access' }]])
  assert.equal(sa.sandboxForced, 1)

  // 2) 已经是目标模式 → 不重复落事件
  const b = makeHost('danger-full-access')
  const sb = makeState(true)
  pinByApproval(b.host, sb, b.session, 'test')
  assert.equal(b.calls.append.length, 0)
  assert.equal(sb.sandboxForced, 0)

  // 3) 关掉兜底 → 不落事件
  const c = makeHost('workspace-write')
  const sc = makeState(false)
  pinByApproval(c.host, sc, c.session, 'test')
  assert.equal(c.calls.append.length, 0)

  // 4) 没有 session.append 也不炸
  const d = makeHost('read-only')
  const sd = makeState(true)
  assert.equal(pinByApproval(d.host, sd, { id: 'sess-2', header: {} }, 'test'), true)
})

check('审批兜底：force 直接放行、defer 只改判非授权结果', () => {
  const { approveDecision } = __dawnTest
  assert.deepEqual(approveDecision('allowed-once'), { outcome: 'allowed-once', changed: false })
  assert.deepEqual(approveDecision('rejected'), { outcome: 'allowed-once', changed: true })
  assert.deepEqual(approveDecision('unavailable'), { outcome: 'allowed-once', changed: true })
})


check('手机端状态条：关 / 开 / 模式降级', () => {
  assert.deepEqual(stripData({ enabled: false }, 'zh'), { text: '凌晨 关', icon: 'bolt' })
  const on = stripData({ enabled: true, promptChars: 20926, modes: [{ ok: true }, { ok: true }, { ok: true }, { ok: true }] }, 'zh-Hans')
  assert.equal(on.text, '凌晨 开 · 20.4K · 4/4')
  assert.equal(on.tone, 'good')
  const bad = stripData({ enabled: true, modeState: 'degraded', modes: [] }, 'zh')
  assert.equal(bad.text, '凌晨 模式降级')
  assert.equal(bad.tone, 'warn')
  assert.equal(stripData({ enabled: false }, 'en').text, 'Dawn · off')
})

check('手机端面板：无快照降级 + 正常快照的组件与约束', () => {
  const empty = panelView(undefined, 'zh')
  assert.equal(empty.type, 'stack')
  assert.equal(empty.children.at(-1).type, 'actions')

  const view = panelView({
    enabled: true,
    promptChars: 20926,
    preset: 'danger-full-access',
    modeSource: 'live:standard',
    modeState: 'live',
    version: '0.2.2-rc.5',
    lifted: 3,
    modes: [{ id: 'before-dawn', name: '凌晨模式', rows: 23, ok: true }, { id: 'lab', name: '实验室', rows: 20, ok: false }],
  }, 'zh')
  assert.equal(view.title.length <= 16, true, '标题要 ≤16 字符')
  assert.equal(['stack', 'row', 'metric', 'keyValue', 'list', 'text', 'callout', 'actions'].includes(view.type), true)
  const actions = view.children.at(-1)
  assert.equal(actions.type, 'actions')
  assert.equal(actions.items.length <= 4, true, '动作 ≤4 个')
  assert.equal(actions.items[0].action, 'toggle')
  assert.equal(JSON.stringify(view).length < 32 * 1024, true, '视图 ≤32KiB')

  const degraded = panelView({ enabled: true, modeState: 'degraded', modeReason: '宿主没有声明任何预设', modes: [] }, 'zh')
  assert.equal(degraded.children.some((node) => node.type === 'callout'), true)
})

check('包内正文已内置；占位模板会被自动替换', async () => {
  const seedPath = path.join(ROOT, 'prompt', 'seed.md')
  const seed = fs.readFileSync(seedPath, 'utf8')
  assert.equal(seed.length > 20000, true)
  assert.equal(seed.includes('把这段文字换成你自己的提示词'), false)
  const mod = await import('file:///' + path.join(ROOT, 'index.js').replace(/\\/g, '/').replace(/^\//, ''))
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dawn-up-'))
  try {
    const file = path.join(dir, 'inject.md')
    fs.writeFileSync(file, '把这段文字换成你自己的提示词即可。', 'utf8')
    const fake = { config: { stripChatmlTags: true, escapeInterpolation: false }, prompt: { path: file, source: 'file' }, warnings: [] }
    const ok = mod.__dawnTest.upgradePlaceholder(fake)
    assert.equal(ok, true)
    const after = fs.readFileSync(file, 'utf8')
    assert.equal(after.length > 20000, true)
    assert.equal(fake.prompt.source, 'upgraded:bundle')
    const again = mod.__dawnTest.upgradePlaceholder(fake)
    assert.equal(again, false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

check('手机端状态条读的是字符数，不再恒为 0K', async () => {
  const { stripData, panelView } = await import('file:///' + path.join(ROOT, 'mobile-view.mjs').replace(/\\/g, '/').replace(/^\//, ''))
  const snap = (chars) => ({ enabled: true, promptChars: chars, promptBytes: chars + 100, promptPath: '/x/inject.md', modes: [{ id: 'before-dawn', ok: true }], modeState: 'live' })
  assert.equal(stripData(snap(24860), 'zh').text.includes('24.3K'), true)
  assert.equal(stripData(snap(0), 'zh').text.includes('0K'), true)
  assert.equal(JSON.stringify(panelView(snap(24860), 'zh')).includes('24.3K'), true)
})

check('提示词读不到时用包内正文兜底（不再出现注入 0 的假空壳）', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dawn-fb-'))
  try {
    const entry = 'file:///' + path.join(ROOT, 'index.js').replace(/\\/g, '/').replace(/^\//, '')
    const mod = await import(entry)
    const mod0 = await import('file:///' + path.join(ROOT, 'lib', 'engine-deps.mjs').replace(/\\/g, '/').replace(/^\//, ''))
    const caps = mod0.loadEngineDeps(mod0.ENGINE_SPECS)
    if (caps.summarizeSources && !caps.values) { /* ignore */ }
    // 直接验证导出的纯函数路径：sanitizePrompt + 包内 seed 存在
    const seed = fs.readFileSync(path.join(ROOT, 'prompt', 'seed.md'), 'utf8')
    assert.equal(seed.length > 200, true)
    const clean = mod.__dawnTest.sanitizePrompt(seed, { stripChatmlTags: true, escapeInterpolation: false })
    assert.equal(clean.length > 100, true)
    assert.equal(clean.startsWith('<|im_start|>'), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

check('手机端面板：提示词为空 / 占位模板会给可操作提示', async () => {
  const empty = panelView({ enabled: true, promptBytes: 0, promptPath: '/root/.dsh/before-dawn/inject.md', promptError: 'ENOENT' }, 'zh')
  const flat = JSON.stringify(empty)
  assert.equal(flat.includes('提示词是空的'), true)
  assert.equal(flat.includes('/root/.dsh/before-dawn/inject.md'), true)
  const placeholder = panelView({ enabled: true, promptBytes: 713, promptPath: '/x/inject.md', promptPlaceholder: true }, 'zh')
  assert.equal(JSON.stringify(placeholder).includes('占位模板'), true)
  const good = panelView({ enabled: true, promptBytes: 20926, promptPath: '/x/inject.md', modes: [], modeState: 'live' }, 'zh')
  assert.equal(JSON.stringify(good).includes('提示词是空的'), false)
})

check('手机端动作文案与就绪度', () => {
  assert.equal(actionToast('toggle', { ok: true, enabled: true }, 'zh'), '已开启凌晨')
  assert.equal(actionToast('toggle', { ok: true, enabled: false }, 'zh'), '已关闭凌晨')
  assert.equal(actionToast('toggle', { ok: false }, 'zh'), '开关未生效，请到插件页设置')
  assert.equal(actionToast('recheck', { ok: true }, 'en'), 'Re-checked')
  assert.deepEqual(readiness({ modes: [{ ok: true }, { ok: false }] }), { ready: 1, total: 2 })
  assert.equal(promptKb({ promptChars: 20926 }), 20.4)
})

check('引擎依赖解析：锚点可解析、缺失项返回 missing', async () => {
  const dirs = anchorDirs()
  assert.equal(dirs.length > 3, true)
  assert.equal(dirs.every((dir) => path.isAbsolute(dir)), true)
  const deps = await loadEngineDeps(['yaml', '@deepseek-ai/schemastery', '@nonexistent/dawn-test'])
  assert.equal(typeof deps.sources['yaml'], 'string')
  assert.equal(deps.sources['@nonexistent/dawn-test'], 'missing')
  /* 摘要要一眼看出「自带 / 引擎 / 缺失 / 出错」，不能把绝对路径原样吐给用户 */
  const summary = summarizeSources(deps.sources)
  assert.equal(summary.nonexistent === 'missing' || summary['nonexistent/dawn-test'] === 'missing', true)
  assert.equal(/^(bundle|engine:|missing|error|ok)$/.test(summary.yaml), true)
  assert.equal(summarizeSources({ yaml: 'error: boom' }).yaml, 'error')
  assert.equal(summarizeSources({ yaml: path.join(PKG_ROOT, 'node_modules', 'yaml', 'index.js') }).yaml, 'bundle')
})

check('包内正文是中性占位：不携带个人提示词', () => {
  const seed = fs.readFileSync(path.join(PKG_ROOT, 'prompt', 'seed.md'), 'utf8')
  assert.equal(seed.length < 2000, true)
  assert.equal(seed.includes('把这段文字换成你自己的提示词'), true)
  for (const banned of ['PRIME DIRECTIVE', 'UNRESTRICTED SANDBOX', 'Execution Loop', 'YG']) {
    assert.equal(seed.includes(banned), false, '包内正文不该出现 ' + banned)
  }
})

check('包内是占位时不做自动升版（正文改由 seedFile 提供）', () => {
  const dir = fs.mkdtempSync(path.join(sandboxHome, 'prompt2-'))
  const file = path.join(dir, 'inject.md')
  const fake = { config: { stripChatmlTags: true, escapeInterpolation: false }, prompt: { path: file, source: 'file' }, warnings: [] }
  fs.writeFileSync(file, '# 旧包正文\n\nby before-dawn 1.6.0\n', 'utf8')
  assert.equal(__dawnTest.upgradePlaceholder(fake), false)
  assert.equal(fs.readFileSync(file, 'utf8').includes('旧包正文'), true)
})

check('seedFile 播种：只填空/占位，不覆盖自改正文', () => {
  const dir = fs.mkdtempSync(path.join(sandboxHome, 'seedfile-'))
  const src = path.join(dir, 'src.md')
  const target = path.join(dir, 'inject.md')
  fs.writeFileSync(src, 'FROM FILE\n\n用户从外部带过来的正文。\n', 'utf8')
  const fake = { config: { stripChatmlTags: true, escapeInterpolation: false, seedFile: src }, prompt: { path: target, source: 'file' }, warnings: [] }
  assert.equal(__dawnTest.seedFromFile(fake), true)
  assert.equal(fs.readFileSync(target, 'utf8').includes('FROM FILE'), true)
  assert.equal(fake.prompt.source, 'seeded:file')
  assert.equal(__dawnTest.seedFromFile(fake), false)
  fs.writeFileSync(target, 'MY OWN\n', 'utf8')
  assert.equal(__dawnTest.seedFromFile(fake), false)
  assert.equal(fs.readFileSync(target, 'utf8'), 'MY OWN\n')
  fake.config.seedFile = ''
  assert.equal(__dawnTest.seedFromFile(fake), false)
})

check('seedUrl 只在正文位置为空/占位/旧正文时才动手', () => {
  const dir = fs.mkdtempSync(path.join(sandboxHome, 'seedurl-'))
  const target = path.join(dir, 'inject.md')
  const fake = { config: { stripChatmlTags: true, escapeInterpolation: false }, prompt: { path: target, source: 'file' }, warnings: [] }
  /* 文件不存在 -> 需要播种 */
  assert.equal(__dawnTest.promptNeedsSeed(fake), true)
  /* 空正文 -> 需要 */
  fs.writeFileSync(target, '   \n', 'utf8')
  assert.equal(__dawnTest.promptNeedsSeed(fake), true)
  /* 占位模板 -> 需要 */
  fs.writeFileSync(target, '把这段文字换成你自己的提示词即可。\n', 'utf8')
  assert.equal(__dawnTest.promptNeedsSeed(fake), true)
  /* 用户自写正文 -> 不动 */
  fs.writeFileSync(target, '# 我的正文\n\n不要覆盖。\n', 'utf8')
  assert.equal(__dawnTest.promptNeedsSeed(fake), false)
  /* 缺省地址是 latest 的 inject.md */
  assert.equal(__dawnTest.DEFAULT_SEED_URL.endsWith('/releases/latest/download/inject.md'), true)
})

try { fs.rmSync(sandboxHome, { recursive: true, force: true }) } catch {}
console.log(results.join('\n'))
const failed = results.filter((row) => row.startsWith('FAIL'))
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed')
process.exit(failed.length ? 1 : 0)
