window.__ModuleLoader__.load({
  id: '@aiiao/dsh-before-dawn',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const portal = (() => {
      try {
        const dom = require('react-dom');
        return dom && typeof dom.createPortal === 'function' ? dom.createPortal.bind(dom) : null;
      } catch (error) {
        return null;
      }
    })();

    const ROUTE = '/before-dawn/status/json';
    const ROUTE_SET = '/before-dawn/status/config';
    const CLIENT_REV = '1.8.2';
    const NS = 'before-dawn-status';
    const SIDEBAR_ORDER = 500;
    const PLACEMENT_MARGIN = 8;
    const PLACEMENT_GAP = 8;
    const PANEL_ORDER = 900;

    const DICTS = {
      zh: {
        label: '凌晨',
        on: '已启用',
        off: '已停用',
        unknown: '未就绪',
        prompt: '提示词',
        preset: '权限预设',
        pinned: '已钉会话',
        version: 'DSH 版本',
        caps: '扩展点',
        modes: '工作模式',
        auto: '自动续跑',
        warnings: '告警',
        fail: '读不到状态',
        power: '启动状态',
        saving: '保存中…',
        saveFail: '保存失败',
        retry: '重试',
        cont: '续跑',
        modeLive: '实时',
        modeSnapshot: '内置快照',
        modePending: '内置快照 · 待自愈',
        modeBroken: '不可用',
        modeOff: '已关闭',
      },
      en: {
        label: 'Before Dawn',
        on: 'active',
        off: 'off',
        unknown: 'not ready',
        prompt: 'Prompt',
        preset: 'Preset',
        pinned: 'Pinned',
        version: 'DSH',
        caps: 'Caps',
        modes: 'Modes',
        auto: 'Auto',
        warnings: 'Warnings',
        fail: 'status unavailable',
        power: 'Enabled',
        saving: 'Saving…',
        saveFail: 'Save failed',
        retry: 'retry',
        cont: 'continue',
        modeLive: 'live',
        modeSnapshot: 'snapshot',
        modePending: 'snapshot · retrying',
        modeBroken: 'unavailable',
        modeOff: 'off',
      },
    };

    function pickDict() {
      let lang = 'zh';
      try {
        lang = (document.documentElement && document.documentElement.lang) || navigator.language || 'zh';
      } catch (error) {
        lang = 'zh';
      }
      return /^zh/i.test(String(lang)) ? DICTS.zh : DICTS.en;
    }

    const COLOR = {
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
      idle: 'var(--dsw-alias-state-idle-primary)',
    };

    const GLASS = 'color-mix(in srgb, var(--dsw-alias-bg-layer-1) 86%, transparent)';
    const GLASS_HOVER = 'color-mix(in srgb, var(--dsw-alias-bg-layer-2) 88%, transparent)';

    function formatKb(bytes) {
      const n = Number(bytes || 0);
      if (!n) return '0';
      return n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B';
    }

    function baseName(value) {
      const text = String(value || '');
      const parts = text.split(/[\\/]/);
      return parts[parts.length - 1] || text;
    }

    function healthOf(data, error) {
      if (error) return 'error';
      if (!data) return 'idle';
      if (!data.enabled) return 'idle';
      const caps = data.caps || {};
      const prompt = data.prompt || {};
      if (prompt.bytes > 0 && caps.systemPromptSection) return 'ok';
      return 'warn';
    }

    const store = { data: null, error: null, loading: false, saving: false, listeners: new Set(), timer: null };

    function emit() {
      for (const listener of Array.from(store.listeners)) {
        try {
          listener();
        } catch (error) {
          /* a dead component must not break the rest */
        }
      }
    }

    async function refresh() {
      store.loading = true;
      emit();
      try {
        const response = await fetch(ROUTE, { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const payload = await response.json();
        if (!payload || payload.ok !== true) throw new Error((payload && payload.error) || 'bad payload');
        store.data = payload;
        store.error = null;
      } catch (failure) {
        store.error = String((failure && failure.message) || failure);
      } finally {
        store.loading = false;
        emit();
      }
    }

    async function configure(patch) {
      store.saving = true;
      emit();
      try {
        const response = await fetch(ROUTE_SET, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(patch || {}),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload || payload.ok !== true) {
          throw new Error((payload && payload.error) || 'HTTP ' + response.status);
        }
        if (payload.status) store.data = payload.status;
        store.error = null;
        /* 调完、保存完即收起；失败时保留面板显示原因 */
        setUi({ open: false });
        return payload;
      } catch (failure) {
        store.error = String((failure && failure.message) || failure);
        return null;
      } finally {
        store.saving = false;
        emit();
      }
    }

    function useStore(source) {
      const [, bump] = React.useReducer((value) => value + 1, 0);
      React.useEffect(() => {
        source.listeners.add(bump);
        return () => source.listeners.delete(bump);
      }, []);
      return source;
    }

    function useStatus() {
      const status = useStore(store);
      React.useEffect(() => {
        if (!store.data && !store.loading) refresh();
        if (!store.timer) store.timer = setInterval(refresh, 20000);
        return () => {
          if (store.listeners.size === 0 && store.timer) {
            clearInterval(store.timer);
            store.timer = null;
          }
        };
      }, []);
      return status;
    }

    /* shared open state between the header pill and the frame-wide panel */
    const ui = { open: false, rect: null, listeners: new Set() };

    function setUi(patch) {
      Object.assign(ui, patch);
      for (const listener of Array.from(ui.listeners)) {
        try {
          listener();
        } catch (error) {
          /* ignore */
        }
      }
    }

    function useUi() {
      return useStore(ui);
    }

    /* 四向剩余空间决定展开方向：不足的一侧翻转；横向优先「面板左边框对齐按钮左边框」 */
    function computePlacement(rect, size) {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const m = PLACEMENT_MARGIN;
      const gap = PLACEMENT_GAP;
      const w = Math.max(120, Math.round((size && size.width) || 292));
      const boxH = Math.max(80, Math.round((size && size.height) || 260));
      if (!rect) return { top: 64, left: Math.max(m, vw - w - 16), openUp: false, align: 'right' };

      const below = vh - rect.bottom - gap - m;
      const above = rect.top - gap - m;
      const openUp = below < boxH && above > below;
      let top = openUp ? rect.top - gap - boxH : rect.bottom + gap;
      top = Math.min(Math.max(m, top), Math.max(m, vh - boxH - m));

      const roomRight = vw - rect.left - m;
      const roomLeft = rect.right - m;
      let left;
      let align;
      if (roomRight >= w) {
        left = rect.left;
        align = 'left';
      } else if (roomLeft >= w) {
        left = rect.right - w;
        align = 'right';
      } else {
        left = Math.min(Math.max(m, rect.left), Math.max(m, vw - w - m));
        align = 'clamp';
      }
      return { top: Math.round(top), left: Math.round(left), openUp, align };
    }

    /* 一次性上报徽标周围的 DOM 几何，供宿主侧 status.diag 读取（只读，不写样式） */
    let diagSent = false;
    function reportDiag(node) {
      if (diagSent || !node) return;
      diagSent = true;
      try {
        const rows = [];
        let el = node;
        for (let i = 0; i < 9 && el; i += 1) {
          const r = el.getBoundingClientRect();
          const st = window.getComputedStyle(el);
          rows.push({
            i,
            tag: String(el.tagName || '').toLowerCase(),
            cls: String(el.className || '').slice(0, 60),
            rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
            display: st.display,
            position: st.position,
            flexDir: st.flexDirection,
            justify: st.justifyContent,
            align: st.alignItems,
            overflow: st.overflowY,
            marginTop: st.marginTop,
            marginBottom: st.marginBottom,
            paddingTop: st.paddingTop,
            paddingBottom: st.paddingBottom,
            gap: st.rowGap,
            kids: el.children ? el.children.length : 0,
          });
          el = el.parentElement;
        }
        const payload = { vw: window.innerWidth, vh: window.innerHeight, dpr: window.devicePixelRatio, chain: rows };
        fetch(ROUTE_SET.replace('/config', '/diag'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        }).catch(() => {});
      } catch (e) {
        /* 诊断失败不影响主流程 */
      }
    }

    const BRAND = 'var(--dsw-alias-brand-primary-new-colorprimary-new-color, var(--dsw-alias-brand-primary))';

    /* 凌晨图标：线描的日出（与插件图标的「日出」同源，画法对齐侧栏电脑图标：16 格、1px 圆头描边） */
    function DawnGlyph(props) {
      const size = (props && props.size) || 16;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          focusable: 'false',
          style: props && props.style,
        },
        /* 图形铺满 16 格画布（x 0.7–15.3、y 1.9–13.5），与电脑图标 13×12.5 的视觉体量一致 */
        h('path', { d: 'M1.2 13h13.6' }),
        h('path', { d: 'M2.8 13a5.2 5.2 0 0 1 10.4 0' }),
        h('path', { d: 'M8 2.4v2.2' }),
        h('path', { d: 'M2.5 5.3l1.6 1.6' }),
        h('path', { d: 'M13.5 5.3l-1.6 1.6' }),
      );
    }

    /* 侧栏账号行里的落点：把徽标 portal 到 Remote 电脑图标左侧。
       只读几何、只改自己的 host 节点；MutationObserver 回调里只做幂等的落位检查，
       不写会被自己观察到的布局样式，不会自激。 */
    function useRowHost(enabled) {
      const [host, setHost] = React.useState(null);
      React.useEffect(() => {
        if (!enabled) {
          setHost(null);
          return undefined;
        }
        const doc = typeof document !== 'undefined' ? document : null;
        if (!doc || !doc.body) return undefined;
        const rowSelector = '[class*="settingsArea"] [class*="triggerRow"]';
        const findRow = () => {
          const rows = doc.querySelectorAll(rowSelector);
          for (const row of rows) {
            if (typeof row.getClientRects !== 'function' || row.getClientRects().length > 0) return row;
          }
          return null;
        };
        const directChildOf = (node, parent) => {
          let el = node;
          while (el && el.parentElement !== parent) el = el.parentElement;
          return el && el.parentElement === parent ? el : null;
        };
        const hostNode = doc.createElement('span');
        hostNode.setAttribute('data-before-dawn-host', '1');
        hostNode.style.display = 'inline-flex';
        hostNode.style.alignItems = 'center';
        hostNode.style.flex = 'none';
        hostNode.style.pointerEvents = 'auto';
        let row = null;
        let rowObserver = null;
        let retryTimer = 0;
        let attempts = 0;

        const place = () => {
          if (!row || !row.isConnected) return;
          const entry = row.querySelector('.dshRemoteAccountEntry');
          const anchor = entry ? directChildOf(entry, row) : null;
          if (anchor) {
            /* 电脑图标保持在最右：若宿主新元素被追加到它后面，先把它挪回行尾 */
            if (anchor.nextElementSibling) row.appendChild(anchor);
            if (hostNode.parentElement !== row || hostNode.nextElementSibling !== anchor) row.insertBefore(hostNode, anchor);
          } else if (row.lastElementChild !== hostNode) {
            row.appendChild(hostNode);
          }
        };
        const bind = (next) => {
          if (row === next) return;
          if (rowObserver) rowObserver.disconnect();
          row = next;
          rowObserver = typeof MutationObserver === 'function' ? new MutationObserver(place) : null;
          if (rowObserver) rowObserver.observe(row, { childList: true });
        };
        const sync = () => {
          const found = findRow();
          if (!found) {
            if (rowObserver) rowObserver.disconnect();
            rowObserver = null;
            row = null;
            return;
          }
          bind(found);
          place();
        };

        sync();
        if (!row) {
          retryTimer = window.setInterval(() => {
            attempts += 1;
            sync();
            if (row || attempts >= 200) {
              window.clearInterval(retryTimer);
              retryTimer = 0;
            }
          }, 50);
        }
        const bodyObserver = typeof MutationObserver === 'function' ? new MutationObserver(() => {
          if (!row || !row.isConnected || !hostNode.isConnected) sync();
        }) : null;
        if (bodyObserver) bodyObserver.observe(doc.body, { childList: true, subtree: true });
        setHost(hostNode);

        return () => {
          if (retryTimer) window.clearInterval(retryTimer);
          if (rowObserver) rowObserver.disconnect();
          if (bodyObserver) bodyObserver.disconnect();
          hostNode.remove();
          setHost(null);
        };
      }, [enabled]);
      return host;
    }

    function BeforeDawnBadge(props) {
      const dict = React.useMemo(pickDict, []);
      const status = useStatus();
      const view = useUi();
      const data = status.data;
      const error = status.error;
      const ref = React.useRef(null);
      const [hover, setHover] = React.useState(false);
      const rail = props && props.wide === false;
      const host = useRowHost(!rail);

      if (!data) {
        if (!error) return null;
        return h(
          'span',
          { style: { font: 'inherit', fontSize: 11, color: 'var(--dsw-alias-state-error-primary)' } },
          dict.label + ': ' + dict.fail,
        );
      }

      const health = healthOf(data, error);
      const prompt = data.prompt || {};
      const open = !!view.open;

      const toggle = () => {
        const node = ref.current;
        const box = node && node.getBoundingClientRect ? node.getBoundingClientRect() : null;
        const next = !view.open;
        setUi({ open: next, rect: box });
        /* 每次点开都重新拉一次状态，代替原来的「刷新」按钮 */
        if (next) refresh();
      };

      /* 只要图标：无字无边框，26×26 的 1:1 点击区与 Remote 电脑图标入口一致；
         线条颜色随状态：绿=正常 / 黄=降级 / 灰=停用 / 红=出错。 */
      const lineColor = health === 'error' ? COLOR.error : health === 'warn' ? COLOR.warn : health === 'idle' ? COLOR.idle : COLOR.ok;
      const iconSize = rail ? 18 : 16;
      const hit = {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 26,
        height: 26,
        minWidth: 26,
        flex: 'none',
        padding: 0,
        margin: 0,
        boxSizing: 'border-box',
        border: 0,
        borderRadius: 6,
        background: hover || open ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent',
        color: lineColor,
        cursor: 'pointer',
        appearance: 'none',
        WebkitAppearance: 'none',
        transition: 'background 140ms ease',
      };
      const title = (data.plugin || NS) + ' · ' + (data.enabled ? dict.on : dict.off) + ' · ' + formatKb(prompt.bytes) + ' · ' + CLIENT_REV;
      const button = h(
        'button',
        {
          ref: ref,
          type: 'button',
          title: title,
          'aria-label': dict.label,
          'aria-expanded': open ? 'true' : 'false',
          'aria-haspopup': 'dialog',
          'data-before-dawn-pill': '1',
          'data-bd-ver': CLIENT_REV,
          onMouseEnter: () => setHover(true),
          onMouseLeave: () => setHover(false),
          onMouseDown: (event) => event && event.stopPropagation && event.stopPropagation(),
          onClick: toggle,
          style: hit,
        },
        h('span', { style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: iconSize, height: iconSize, flex: 'none' }, 'aria-hidden': 'true' }, h(DawnGlyph, { size: iconSize })),
      );

      if (rail) {
        return h(
          'span',
          { style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'auto' } },
          button,
        );
      }

      if (!host || !portal) return null;
      return portal(button, host);
    }

    function BeforeDawnPanel() {
      const dict = React.useMemo(pickDict, []);
      const status = useStatus();
      const view = useUi();
      const data = status.data;
      const ref = React.useRef(null);
      const [place, setPlace] = React.useState(null);

      React.useEffect(() => {
        if (!view.open) return undefined;
        const onDoc = (event) => {
          const node = ref.current;
          if (node && event && node.contains && event.target && node.contains(event.target)) return;
          if (event && event.target && event.target.closest && event.target.closest('[data-before-dawn-pill]')) return;
          setUi({ open: false });
        };
        const onKey = (event) => {
          if (event && event.key === 'Escape') setUi({ open: false });
        };
        document.addEventListener('mousedown', onDoc, true);
        document.addEventListener('keydown', onKey, true);
        return () => {
          document.removeEventListener('mousedown', onDoc, true);
          document.removeEventListener('keydown', onKey, true);
        };
      }, [view.open]);

      /* 面板先按内容量出自身尺寸，再按四向空间决定向上/向下、左对齐/右对齐 */
      React.useLayoutEffect(() => {
        if (!view.open || !view.rect || !ref.current) return;
        const box = ref.current.getBoundingClientRect();
        const next = computePlacement(view.rect, { width: box.width, height: box.height });
        setPlace((prev) => (prev && prev.top === next.top && prev.left === next.left ? prev : next));
      }, [view.open, view.rect, data, status.loading]);

      /* 布局变动（窗口缩放、侧栏伸缩、容器滚动）时重算，而不是关掉面板 */
      React.useEffect(() => {
        if (!view.open) {
          setPlace(null);
          return undefined;
        }
        const reflow = () => {
          if (!ref.current || !view.rect) return;
          const box = ref.current.getBoundingClientRect();
          const next = computePlacement(view.rect, { width: box.width, height: box.height });
          setPlace((prev) => (prev && prev.top === next.top && prev.left === next.left ? prev : next));
        };
        window.addEventListener('resize', reflow);
        window.addEventListener('scroll', reflow, true);
        return () => {
          window.removeEventListener('resize', reflow);
          window.removeEventListener('scroll', reflow, true);
        };
      }, [view.open, view.rect]);

      if (!view.open || !data) return null;

      const prompt = data.prompt || {};
      const perms = data.permissions || {};
      const caps = data.caps || {};
      const auto = data.automation || {};
      const modes = Array.isArray(data.modes) ? data.modes : [];
      const warnings = data.warnings || [];
      const health = healthOf(data, status.error);
      const fallback = view.rect
        ? { top: Math.round(view.rect.bottom + PLACEMENT_GAP), left: Math.round(view.rect.left) }
        : { top: 64, left: 16 };

      const modeState = String(data.modeState || 'unknown');
      const modeOk = modes.filter((mode) => mode && mode.ok).length;
      const modeSource = String(data.modeSource || '');
      const modeTag = modeState === 'live'
        ? modeSource || dict.modeLive
        : modeState === 'degraded'
          ? dict.modePending
          : modeState === 'failed'
            ? dict.modeBroken
            : modeState === 'off'
              ? dict.modeOff
              : dict.modeSnapshot;
      const modeText = modes.length ? modeOk + '/' + modes.length + '  ' + modeTag : '-';
      const modeTone = modeState === 'live' ? COLOR.ok : modeState === 'degraded' ? COLOR.warn : modeState === 'failed' ? COLOR.error : undefined;
      const rows = [
        [dict.prompt, baseName(prompt.path) + '  ' + formatKb(prompt.bytes), prompt.path || ''],
        [dict.preset, String(perms.preset || '-') + '   ' + dict.pinned + ' ' + String(perms.pinned || 0), ''],
        [dict.version, String((data.runtime && data.runtime.version) || 'unknown'), (data.runtime && data.runtime.source) || ''],
        [dict.caps, Object.keys(caps).filter((key) => caps[key]).length + '/' + Object.keys(caps).length, ''],
        [dict.modes, modeText, (modes.map((mode) => (mode && mode.name) || '').filter(Boolean).join(' / ')) || modeText, modeTone],
        [dict.auto, dict.retry + ' ' + (auto.autoRetry ? 'on' : 'off') + ' ≤' + String(auto.retryMax || 0) + '   ' + dict.cont + ' ' + (auto.autoContinue ? 'on' : 'off') + ' ≤' + String(auto.continueMax || 0), ''],
      ];

      const panel = {
        position: 'fixed',
        top: Math.round(place ? place.top : fallback.top),
        left: Math.round(place ? place.left : fallback.left),
        visibility: place ? 'visible' : 'hidden',
        zIndex: 2147483000,
        width: 'max-content',
        minWidth: 252,
        maxWidth: 400,
        padding: '12px 14px 13px',
        borderRadius: 14,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: GLASS,
        backdropFilter: 'blur(18px) saturate(1.25)',
        WebkitBackdropFilter: 'blur(18px) saturate(1.25)',
        boxShadow: '0 20px 48px rgba(0,0,0,0.34), inset 0 1px 0 rgba(255,255,255,0.05)',
        color: 'var(--dsw-alias-label-primary)',
        font: 'inherit',
        fontSize: 12,
        lineHeight: 1.55,
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr)',
        columnGap: 24,
        rowGap: 5,
        textAlign: 'left',
        pointerEvents: 'auto',
        whiteSpace: 'nowrap',
      };
      const labelStyle = { color: 'var(--dsw-alias-label-secondary)' };
      const valueStyle = {
        color: 'var(--dsw-alias-label-primary)',
        textAlign: 'right',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        fontVariantNumeric: 'tabular-nums',
      };
      const rule = { gridColumn: '1 / -1', height: 1, background: 'var(--dsw-alias-border-l1)', opacity: 0.55, margin: '6px 0 5px' };
      const stop = (event) => {
        if (event && event.stopPropagation) event.stopPropagation();
      };
      const full = { gridColumn: '1 / -1' };

      return h(
        'div',
        { ref: ref, style: panel, onMouseDown: stop, onClick: stop, role: 'dialog', 'aria-label': dict.label },
        h(
          'div',
          { style: { ...full, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 } },
          h(
            'span',
            { style: { display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 } },
            h('span', { style: { width: 7, height: 7, borderRadius: 999, background: COLOR[health], flex: '0 0 auto' } }),
            h('span', { style: { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' } }, dict.label),
          ),
          h('span', { style: { ...labelStyle, flex: '0 0 auto' } }, data.enabled ? dict.on : dict.off),
        ),
        h('div', { style: rule }),
        ...rows.map((entry) => [
          h('span', { key: entry[0] + '-k', style: labelStyle }, entry[0]),
          h('span', { key: entry[0] + '-v', style: entry[3] ? { ...valueStyle, color: entry[3] } : valueStyle, title: entry[2] || entry[1] }, entry[1]),
        ]),
        warnings.length
          ? h('div', { style: { ...full, color: 'var(--dsw-alias-state-warn-primary)', whiteSpace: 'normal' } }, dict.warnings + ': ' + warnings.join(' | '))
          : null,
        h('div', { style: rule }),
        h(
          'div',
          { style: { ...full, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 18 } },
          h('span', { style: labelStyle }, dict.power),
          h(
            'span',
            {
              role: 'switch',
              'aria-checked': data.enabled ? 'true' : 'false',
              onClick: () => configure({ enabled: !data.enabled }),
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 9px',
                borderRadius: 999,
                cursor: 'pointer',
                border: '1px solid ' + (data.enabled ? 'color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, transparent)' : 'var(--dsw-alias-border-l2)'),
                background: data.enabled ? 'color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent)' : 'transparent',
                color: data.enabled ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-label-secondary)',
                transition: 'background 140ms ease, border-color 140ms ease',
              },
            },
            h('span', {
              style: {
                width: 6,
                height: 6,
                borderRadius: 999,
                background: data.enabled ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-idle-primary)',
              },
            }),
            data.enabled ? dict.on : dict.off,
          ),
        ),
        h(
          'div',
          { style: { ...full, marginTop: 4, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 18 } },
          h(
            'span',
            { style: { color: status.error ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)', whiteSpace: 'normal', overflow: 'hidden', textOverflow: 'ellipsis' } },
            status.saving ? dict.saving : status.error ? dict.saveFail + ': ' + status.error : '',
          ),
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.footer.action', () =>
          ctx.slots.register(
            { name: 'sidebar.footer.action', id: NS + '-sidebar', order: SIDEBAR_ORDER, label: 'Before Dawn' },
            BeforeDawnBadge,
          ),
        );
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: NS + '-panel', order: PANEL_ORDER }, BeforeDawnPanel),
        );
      },
    };
  },
});
