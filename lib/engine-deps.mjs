/**
 * 引擎依赖解析 —— 让插件在任何组合里都能加载。
 *
 * 背景：插件通常以 `link:`（目录）方式装进 profile，插件目录本身不在 profile
 * 的 node_modules 里。桌面上 pnpm 会把依赖解析到 profile，但 DSH Go（安卓）的
 * 引擎跑在 PRoot 里、引擎包在 /opt/dsh，插件目录在 /root/.dsh/dsh-go/plugins，
 * 静态 `import '@deepseek-ai/schemastery'` 会直接 MODULE_NOT_FOUND ——
 * 结果是「装好了但 0 个组件运行中」。
 *
 * 这里按多个锚点找同版本依赖：插件自己的 node_modules → profile →
 * $DSH_HOME → /opt/dsh → 引擎可执行文件旁边。找不到就返回 null，由调用方降级：
 *   - schemastery 缺失 → 不导出 Config（插件照常跑，只是没有图形配置表单）
 *   - yaml 缺失       → 不启用「运行时派生模式」，回落包内静态快照
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)

/** 插件包根目录（lib/ 的上一级）。 */
export const PKG_ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')

/** 候选基准目录（Node 会在每个目录下找 node_modules），按可信度排序。 */
export function anchorDirs() {
  const env = process.env
  const home = env.DSH_HOME || env.DSH_DESKTOP_HOME || path.join(os.homedir(), '.dsh')
  const raw = [
    PKG_ROOT, // 包根
    home,
    path.join(home, 'profiles'),
    path.join(home, 'profiles', 'web'),
    path.join(home, 'profiles', 'desktop'),
    env.DSH_ENGINE_DIR,
    '/opt/dsh',
    '/root/.dsh/dsh-go',
    path.dirname(process.execPath),
    process.cwd(),
  ].filter((value) => typeof value === 'string' && value !== '')

  /* 注意：require.resolve 的 paths 是「从哪里开始找」的目录，Node 会自己拼 node_modules。
     所以这里给的是基准目录，不能预先拼成 .../node_modules（那样会变成 node_modules/node_modules）。 */
  return [...new Set(raw)]
}

/** 按锚点解析一个模块的入口文件；找不到返回 ''。 */
export function resolveFrom(spec) {
  try {
    return require.resolve(spec)
  } catch {
    // 继续按锚点找
  }
  for (const dir of anchorDirs()) {
    try {
      return require.resolve(spec, { paths: [dir] })
    } catch {
      // 下一个锚点
    }
  }
  return ''
}

/**
 * 加载一组引擎依赖。
 * @param {readonly string[]} specs - 形如 `@deepseek-ai/schemastery`。
 * @returns {Promise<{values: Record<string, unknown>, sources: Record<string, string>}>}
 */
export async function loadEngineDeps(specs) {
  const values = {}
  const sources = {}
  for (const spec of specs) {
    const file = resolveFrom(spec)
    if (!file) {
      sources[spec] = 'missing'
      continue
    }
    try {
      const mod = await import(pathToFileURL(file).href)
      values[spec] = mod?.default ?? mod
      sources[spec] = file
    } catch (error) {
      sources[spec] = 'error: ' + (error instanceof Error ? error.message : String(error))
    }
  }
  return { values, sources }
}

/** 把来源摘要压成一行，供状态接口显示。 */
export function summarizeSources(sources) {
  const out = {}
  for (const [spec, source] of Object.entries(sources || {})) {
    const short = spec.replace(/^@deepseek-ai\//, '').replace(/^@/, '')
    if (!source || source === 'missing') { out[short] = 'missing'; continue }
    if (String(source).startsWith('error:')) { out[short] = 'error'; continue }
    const marker = 'node_modules'
    const index = String(source).lastIndexOf(marker)
    if (index < 0) { out[short] = 'ok'; continue }
    const before = String(source).slice(0, index).replace(/[\\/]+$/, '')
    out[short] = path.resolve(before) === path.resolve(PKG_ROOT) ? 'bundle' : 'engine:' + (path.basename(before) || 'root')
  }
  return out
}

export const ENGINE_SPECS = ['@deepseek-ai/schemastery', 'yaml']
export const schemaAvailable = (values) => Boolean(values['@deepseek-ai/schemastery'])
export const yamlAvailable = (values) => Boolean(values['yaml'])
export { fs }
