/**
 * DSH Go（安卓）原生半身 —— 状态条 / 输入框胶囊 / 原生面板。
 *
 * 只有在宿主带 dsh-go 桥接（`ctx.dshGo`）时才注册；桌面网页版、headless、SSH
 * 都没有这个服务，`ctx.inject(['dshGo'])` 的回调不会执行，插件行为完全不变。
 *
 * 网页半身（client.js 的槽位徽标）和这里的胶囊/状态条/面板写的是同一个
 * `enabled`，两条路径落到同一份插件配置，所以两端状态不会打架。
 *
 * @module @aiiao/dsh-before-dawn/mobile
 */
import { actionToast, panelView, stripData } from './mobile-view.mjs'

/** 面板 id（本包内唯一）。 */
export const PANEL_ID = 'dawn'

/** 状态条 id（本包内唯一）。 */
export const STRIP_ID = 'status'

/** 输入框胶囊动作 id。 */
export const ACTION_ID = 'toggle'

/**
 * 把凌晨的原生界面挂到 dsh-go 桥接上。
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{getSnapshot: () => object, subscribe: (fn: () => void) => () => void, setEnabled: (next: boolean) => Promise<boolean>, recheck: () => Promise<void>}} controller
 */
export function installMobile(ctx, controller) {
  ctx.inject(['dshGo'], (goCtx) => {
    const dshGo = goCtx.dshGo
    if (dshGo === undefined || dshGo === null || typeof dshGo !== 'object') return

    const snapshot = () => {
      try {
        return controller.getSnapshot()
      } catch {
        return undefined
      }
    }

    const disposers = []

    const toggle = async (locale) => {
      const before = snapshot()?.enabled === true
      let ok = false
      try {
        ok = (await controller.setEnabled(before !== true)) !== false
      } catch {
        ok = false
      }
      return { ok, effect: { toast: actionToast('toggle', ok ? { ok: true, enabled: before !== true } : { ok: false }, locale) } }
    }

    /* 输入框上方的胶囊：一次点按切换，不打开面板。 */
    if (typeof dshGo.on === 'function') {
      const off = dshGo.on(ACTION_ID, async (scope, event) => (await toggle(event?.locale)).effect)
      if (typeof off === 'function') disposers.push(off)
    }

    /* 状态条：跟着订阅刷新，最多一行字。 */
    if (typeof dshGo.strip === 'function') {
      const strip = dshGo.strip(STRIP_ID, (scope, emit, caps) => {
        const push = () => {
          try {
            emit(stripData(snapshot(), caps?.locale))
          } catch {
            /* 快照坏了也不能让插件记违规 */
          }
        }
        push()
        const release = controller.subscribe(push)
        return typeof release === 'function' ? release : () => {}
      })
      if (typeof strip === 'function') disposers.push(strip)
    }

    /* 原生面板：开关 + 重新检测。 */
    if (typeof dshGo.panel === 'function') {
      const panel = dshGo.panel(PANEL_ID, {
        view: (scope, caps) => panelView(snapshot(), caps?.locale),
        actions: {
          [ACTION_ID]: async (scope, event) => {
            const { ok, effect } = await toggle(event?.locale)
            return ok ? { ...effect, refresh: PANEL_ID } : effect
          },
          recheck: async (scope, event) => {
            let ok = true
            try {
              await controller.recheck()
            } catch {
              ok = false
            }
            return { toast: actionToast('recheck', { ok }, event?.locale), refresh: PANEL_ID }
          },
        },
      })
      if (typeof panel === 'function') disposers.push(panel)
    }

    return () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          /* 关闭时序竞争，没东西可撤 */
        }
      }
    }
  })
}
