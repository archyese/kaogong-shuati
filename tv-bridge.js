/* TermVerse 内嵌主题桥 — 部署侧新增文件（上游无此文件，不构成合并冲突）
 *
 * 机制：
 *  - TermVerse 打开 iframe 时带 ?tv_theme=light|dark，并在加载后/切换时
 *    postMessage({type:'tv:theme', theme}) 到本窗口
 *  - 首帧前的主题由 Dockerfile 注入 index.html <head> 的内联脚本处理（防闪错色）
 *  - 本脚本负责：内嵌时屏蔽应用自带主题按钮（主题由外部统一控制），
 *    收到 tv:theme 后用与 TermVerse revealWorkspace 同款的圆形扩散动画切换
 *  - 圆心与平台一致：同源可读父窗口 DOM，实时定位 TermVerse 的主题切换按钮，
 *    把按钮中心映射为本 iframe 坐标系下的圆心（按钮在顶栏时为 iframe 上方，
 *    圆从上边缘外扩进来，与平台动画视觉连续）；定位失败退回视口中心
 *  - 独立直开（非 iframe 且无 tv_theme 参数）时本脚本完全不介入，保持原生行为
 */
(function () {
  'use strict';

  var embedded = false;
  try { embedded = window.self !== window.top; } catch (e) { embedded = true; }
  var q = null;
  try { q = new URLSearchParams(location.search).get('tv_theme'); } catch (e) {}
  var inTv = embedded || q === 'dark' || q === 'light';
  if (!inTv) return; // 独立访问：原生行为，零干预

  /* ---- 动画所需样式（与 TermVerse workspace.css 的 view-transition 规则同构） ---- */
  var style = document.createElement('style');
  style.id = 'tv-theme-vt-style';
  style.textContent = [
    '::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal}',
    'html[data-tv-theme-vt="active"]::view-transition-group(root){animation-duration:var(--tv-theme-vt-duration)}',
    'html[data-tv-theme-vt="active"]::view-transition-new(root){clip-path:var(--tv-theme-vt-clip-from)}'
  ].join('');
  document.documentElement.appendChild(style);

  /* ---- 屏蔽应用自带切换按钮（#btn-theme）：内嵌时主题由 TermVerse 外部控制 ---- */
  function hideThemeBtn() {
    var b = document.getElementById('btn-theme');
    if (b) b.style.display = 'none';
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', hideThemeBtn);
  } else {
    hideThemeBtn();
  }

  /* ---- 主题状态 ---- */
  function currentTheme() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t === 'dark' || t === 'light') return t;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function applyThemeRaw(next) {
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (e) { /* 隐私模式等 */ }
  }

  /* ---- 圆心：优先取 TermVerse 主题按钮在本 iframe 坐标系的位置 ---- */
  function toggleOriginFromParent() {
    try {
      if (window.top === window.self) return null;
      var pdoc = window.parent.document;
      // AnimatedThemeToggler 的按钮：aria-label/title 两种状态两种文案，精确匹配优先
      var btn = pdoc.querySelector(
        '[aria-label="切换浅色主题"],[aria-label="切换深色主题"],' +
        '[title="切换浅色主题"],[title="切换深色主题"]'
      );
      if (!btn) btn = pdoc.querySelector('[aria-label*="主题"],[title*="主题"]'); // 文案变化时的兜底
      if (!btn) return null;
      var fe = window.frameElement;
      if (!fe) return null;
      var br = btn.getBoundingClientRect();
      var fr = fe.getBoundingClientRect();
      var x = br.left + br.width / 2 - fr.left;
      var y = br.top + br.height / 2 - fr.top;
      if (!isFinite(x) || !isFinite(y)) return null;
      return { x: x, y: y };
    } catch (e) { return null; } // 跨源/异常一律退回中心
  }

  /* ---- 圆形扩散动画（圆心=平台切换按钮位置，与 TermVerse revealWorkspace 同款） ---- */
  function revealFromCenter(next, t0) {
    var root = document.documentElement;
    if (root.dataset.tvThemeVt === 'active') { applyThemeRaw(next); return; } // 上一次动画未结束
    var startVT = document.startViewTransition;
    if (
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      typeof startVT === 'function'
    ) {
      var w = window.innerWidth, h = window.innerHeight;
      var o = toggleOriginFromParent() || { x: w / 2, y: h / 2 };
      var x = o.x, y = o.y; // y 可能为负（按钮在 iframe 上方顶栏）：圆从上边缘外扩
      var radius = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)); // 覆盖全视口所需半径
      var px = (x / w) * 100 + '%';
      var py = (y / h) * 100 + '%';
      var toR = (radius / (Math.hypot(w, h) / Math.SQRT2)) * 100 + '%';
      var clipFrom = 'circle(0% at ' + px + ' ' + py + ')';
      var clipTo = 'circle(' + toR + ' at ' + px + ' ' + py + ')';

      root.dataset.tvThemeVt = 'active';
      root.style.setProperty('--tv-theme-vt-duration', '420ms');
      root.style.setProperty('--tv-theme-vt-clip-from', clipFrom);

      var applied = false;
      var apply = function () { if (!applied) { applied = true; applyThemeRaw(next); } };
      var cleanup = function () {
        delete root.dataset.tvThemeVt;
        root.style.removeProperty('--tv-theme-vt-duration');
        root.style.removeProperty('--tv-theme-vt-clip-from');
      };
      try {
        var tr = startVT.call(document, apply);
        tr.finished.then(cleanup, function () { cleanup(); apply(); });
        tr.ready.then(function () {
          if (root.dataset.tvThemeVt !== 'active') return;
          var anim = root.animate(
            { clipPath: [clipFrom, clipTo] },
            { duration: 420, easing: 'ease-in-out', fill: 'forwards', pseudoElement: '::view-transition-new(root)' }
          );
          /* 相位对齐：直接读父窗口正在跑的同款 view-transition 动画进度，
           * 把本帧进度跳到与平台一致（两边快照就绪耗时的差异被完全抵消）；
           * 读不到（跨源/平台未动画）则按本地已流逝时间-1帧兜底 */
          try {
            var pa = null;
            if (window.parent && window.parent !== window.self) {
              var list = window.parent.document.getAnimations();
              for (var i = 0; i < list.length; i++) {
                var tgt = list[i].effect && list[i].effect.target;
                if (tgt && tgt.pseudoElement === '::view-transition-new(root)') { pa = list[i]; break; }
              }
            }
            if (pa && typeof pa.currentTime === 'number' && pa.currentTime > 0) {
              anim.currentTime = Math.min(pa.currentTime, 419);
            } else if (t0) {
              var lag = performance.now() - t0;
              if (lag > 16) anim.currentTime = Math.min(lag - 16, 419);
            }
          } catch (e) { /* 对齐失败: 从头播, 只是慢一拍, 无功能影响 */ }
        }).catch(function () { /* ready 失败则退化为直接切换 */ });
      } catch (e) { cleanup(); apply(); }
    } else {
      applyThemeRaw(next); // 无 View Transitions / 减少动态偏好：直接切
    }
  }

  function setTheme(next, animate, t0) {
    if (next !== 'dark' && next !== 'light') return;
    if (next === currentTheme()) return; // 与当前一致：不重复、不空放动画
    if (animate) revealFromCenter(next, t0);
    else applyThemeRaw(next);
  }

  /* ---- 启动兜底（正常已由 head 内联脚本在首帧前处理） ---- */
  if (q === 'dark' || q === 'light') setTheme(q, false);

  /* ---- 与平台同帧起跑（消除断层）：TermVerse 的 revealWorkspace 在
   *    startViewTransition 之前派发 workspace:theme-vt-start（父 window 上），
   *    同源可听，比 postMessage 早 1-3 帧。收到即按「当前主题取反」预测目标
   *    立刻开跑；随后 postMessage 到达时主题已在切换中/已切，setTheme 自然校准 ---- */
  function onParentVtStart() {
    try {
      revealFromCenter(currentTheme() === 'dark' ? 'light' : 'dark', performance.now());
    } catch (e) { /* iframe 已销毁等：静默 */ }
  }
  try {
    if (window.parent && window.parent !== window.self) {
      window.parent.addEventListener('workspace:theme-vt-start', onParentVtStart);
    }
  } catch (e) { /* 跨源不可听：仅靠 postMessage 路径 */ }

  /* ---- 主题对齐看门狗：隐藏期(冻结/丢消息/重载旧参数)过后的补课 ----
   *    rAF 链在 display:none/不可见时自动暂停, 恢复渲染的第一帧立即补查;
   *    可见期间每 ~800ms 读父窗口 data-theme(同源直读), 不一致则无动画快照对齐 */
  function syncFromParent() {
    try {
      if (document.documentElement.dataset.tvThemeVt === 'active') return; // 圆形动画进行中: 不抢写(防快照污染), 事后由看门狗收敛
      if (window.top === window.self) return;
      var t = window.parent.document.documentElement.getAttribute('data-theme');
      if ((t === 'dark' || t === 'light') && t !== currentTheme()) {
        applyThemeRaw(t); // 补课路径: 直接对齐, 不放动画(动画由事件/消息路径负责)
      }
    } catch (e) { /* 读不到: 保持现状 */ }
  }
  function watchdog() {
    syncFromParent();
    setTimeout(function () { requestAnimationFrame(watchdog); }, 800);
  }
  try { requestAnimationFrame(watchdog); } catch (e) {}
  /* 隐藏期兜底定时对账: display:none 只停渲染不停定时器;
   * MutationObserver 回调在无任务的隐藏 iframe 里可能悬着, 250ms 直读保证提前换好是确定的 */
  try { setInterval(syncFromParent, 250); } catch (e) {}

  /* ---- 零可见错误态(同源 MutationObserver, 微任务时机=渲染前) ----
   *    1) 观察父窗口 <html> 的 data-theme: 主题一变(哪怕本 iframe 正被隐藏)
   *       微任务立即对齐 —— 切回标签页时早已是正确主题, 不存在先旧后新的闪烁;
   *    2) 观察本 iframe 的祖先元素 class/style/hidden: TermVerse 显示/隐藏 tab
   *       改祖先属性, 回调在渲染前触发, 切回可见的第一帧前完成对齐 */
  function observeParentDom() {
    try {
      if (window.top === window.self || typeof MutationObserver !== 'function') return;
      var mo = new MutationObserver(function () { syncFromParent(); });
      mo.observe(window.parent.document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      var el = window.frameElement && window.frameElement.parentElement;
      for (var i = 0; el && i < 6; i++) {
        mo.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
        el = el.parentElement;
      }
    } catch (e) { /* 跨源/异常: 只靠看门狗 */ }
  }
  observeParentDom();

  /* ---- 接收 TermVerse 的主题消息 ---- */
  window.addEventListener('message', function (ev) {
    var d = ev && ev.data;
    if (!d || d.type !== 'tv:theme') return;
    var next = d.theme === 'dark' ? 'dark' : (d.theme === 'light' ? 'light' : null);
    if (!next) return;
    // 只信父窗口/外部窗口的消息；自身 echo 忽略
    try {
      if (ev.source === window.self) return;
    } catch (e) { /* 跨源访问 source 可能抛异常，忽略检查 */ }
    setTheme(next, true, performance.now());
  });
})();
