/**
 * DSH Go（安卓）原生界面的数据构造 —— 纯函数，可脱离宿主单测。
 *
 * App 用自己的控件渲染这些 JSON，所以这里只产出协议 v1 的组件：
 * stack / row / metric / keyValue / list / text / callout / actions。
 * 约束：面板标题 ≤16 字符、动作 ≤4 个、整份视图 ≤32 KiB。
 */

const WORDS = {
  zh: {
    title: '凌晨',
    switchLabel: '破甲',
    on: '已开启',
    off: '已关闭',
    prompt: '提示词',
    preset: '权限预设',
    modes: '工作模式',
    source: '模式来源',
    version: '版本',
    lifted: '已放行',
    fragments: '片段',
    enable: '开启凌晨',
    disable: '关闭凌晨',
    recheck: '重新检测',
    hint: '开关写入插件配置，关闭后从下一轮对话起不再注入。',
    stripOn: (kb, ready, total) => `凌晨 开 · ${kb}K · ${ready}/${total}`,
    stripOff: '凌晨 关',
    stripDegraded: '凌晨 模式降级',
    degraded: (reason) => `模式没能从宿主组合派生：${reason}`,
    doneOn: '已开启凌晨',
    doneOff: '已关闭凌晨',
    failed: '开关未生效，请到插件页设置',
    rechecked: '已重新检测',
    never: '—',
  },
  en: {
    title: 'Before Dawn',
    switchLabel: 'Armor',
    on: 'On',
    off: 'Off',
    prompt: 'Prompt',
    preset: 'Preset',
    modes: 'Modes',
    source: 'Mode source',
    version: 'Version',
    lifted: 'Lifted',
    fragments: 'Fragments',
    enable: 'Enable',
    disable: 'Disable',
    recheck: 'Re-check',
    hint: 'The switch writes plugin config; turning it off stops injection from the next turn.',
    stripOn: (kb, ready, total) => `Dawn · ${kb}K · ${ready}/${total}`,
    stripOff: 'Dawn · off',
    stripDegraded: 'Dawn · modes degraded',
    degraded: (reason) => `Modes could not be derived from the host composition: ${reason}`,
    doneOn: 'Before Dawn on',
    doneOff: 'Before Dawn off',
    failed: 'Switch failed — use the plugin page',
    rechecked: 'Re-checked',
    never: '—',
  },
}

/** 按语言标签选词表；非 en 一律中文。 */
export function words(locale) {
  return typeof locale === 'string' && locale.toLowerCase().startsWith('en') ? WORDS.en : WORDS.zh
}

const isEn = (w) => w === WORDS.en

/** 模式就绪度：ok 的模式数 / 总数。 */
export function readiness(snapshot) {
  const modes = Array.isArray(snapshot?.modes) ? snapshot.modes : []
  return { ready: modes.filter((m) => m && m.ok).length, total: modes.length }
}

/** 提示词大小，按 1024 取一位小数。 */
export function promptKb(snapshot) {
  const chars = Number(snapshot?.promptChars) || 0
  return Math.round((chars / 1024) * 10) / 10
}

/**
 * 状态条：一行，尽量短。
 * @returns {{text: string, icon: string, tone?: string}}
 */
export function stripData(snapshot, locale) {
  const w = words(locale)
  if (snapshot?.enabled !== true) return { text: w.stripOff, icon: 'bolt' }
  if (snapshot?.modeState === 'degraded' || snapshot?.modeState === 'failed') {
    return { text: w.stripDegraded, icon: 'bolt', tone: 'warn' }
  }
  const { ready, total } = readiness(snapshot)
  return { text: w.stripOn(promptKb(snapshot), ready, total), icon: 'bolt', tone: 'good' }
}

/**
 * 原生面板视图。
 * @param {object|undefined} snapshot
 * @param {string} [locale]
 */
export function panelView(snapshot, locale) {
  const w = words(locale)
  const en = isEn(w)
  if (!snapshot || typeof snapshot !== 'object') {
    return {
      type: 'stack',
      title: w.title,
      children: [
        { type: 'callout', tone: 'warn', text: en ? 'No status from the host half yet.' : '还没拿到宿主半身的状态。' },
        { type: 'actions', items: [{ label: w.recheck, action: 'recheck', icon: 'refresh' }] },
      ],
    }
  }

  const enabled = snapshot.enabled === true
  const { ready, total } = readiness(snapshot)
  const modes = Array.isArray(snapshot.modes) ? snapshot.modes : []
  const children = [
    {
      type: 'row',
      children: [
        { type: 'metric', label: w.switchLabel, value: enabled ? w.on : w.off, tone: enabled ? 'good' : 'info' },
        { type: 'metric', label: w.prompt, value: `${promptKb(snapshot)}K`, tone: 'info' },
      ],
    },
    {
      type: 'keyValue',
      items: [
        { label: w.modes, value: `${ready}/${total}` },
        { label: w.preset, value: String(snapshot.preset || w.never) },
        { label: w.source, value: String(snapshot.modeSource || w.never) },
        { label: w.version, value: String(snapshot.version || w.never) },
        { label: w.lifted, value: String(snapshot.lifted ?? 0) },
        { label: w.fragments, value: String(snapshot.fragments ?? 0) },
      ],
    },
    {
      type: 'list',
      items: modes.slice(0, 6).map((mode) => ({
        title: String(mode.name || mode.id || 'mode'),
        trailing: mode.ok
          ? (en ? `${mode.rows} rows` : `${mode.rows} 行`)
          : (en ? 'failed' : '未注册'),
        icon: 'plugin',
        tone: mode.ok ? undefined : 'bad',
      })),
    },
  ]

  const promptBytes = Number(snapshot.promptBytes || 0)
  const promptPath = String(snapshot.promptPath || '')
  if (promptBytes === 0) {
    const because = String(snapshot.promptError || '').slice(0, 80)
    children.push({
      type: 'callout',
      tone: 'error',
      text: (en
        ? `No prompt loaded. Put your text at ${promptPath} then tap recheck.`
        : `提示词是空的。把正文写到 ${promptPath} 再点重新检测。`) + (because ? (en ? ` (${because})` : `（${because}）`) : ''),
    })
  } else if (snapshot.promptPlaceholder === true) {
    children.push({
      type: 'callout',
      tone: 'warn',
      text: en
        ? 'Still the bundled placeholder. Replace it with your own text — the switch alone does nothing.'
        : '还是包内占位模板，只有开关没有内容。把正文写进这个文件再点重新检测。',
    })
  }

  if (snapshot.modeState === 'degraded' || snapshot.modeState === 'failed') {
    const reason = String(snapshot.modeReason || snapshot.modeSource || '')
    children.push({ type: 'callout', tone: 'warn', text: w.degraded(reason).slice(0, 200) })
  } else {
    children.push({ type: 'text', text: w.hint, tone: 'muted' })
  }

  children.push({
    type: 'actions',
    items: [
      { label: enabled ? w.disable : w.enable, action: 'toggle', icon: 'bolt', style: 'primary' },
      { label: w.recheck, action: 'recheck', icon: 'refresh' },
    ],
  })

  return { type: 'stack', title: w.title.slice(0, 16), children }
}

/** 动作结果 → 原生 toast 文案。 */
export function actionToast(action, result, locale) {
  const w = words(locale)
  if (action === 'recheck') return result?.ok ? w.rechecked : w.failed
  if (!result?.ok) return w.failed
  return result.enabled === true ? w.doneOn : w.doneOff
}
