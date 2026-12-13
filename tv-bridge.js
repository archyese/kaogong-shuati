/* TermVerse 内嵌主题桥 — 部署侧新增文件（上游无此文件，不构成合并冲突）
 *
 * 机制：
 *  - TermVerse 打开 iframe 时带 ?tv_theme=light|dark，并在加载后/切换时
 *    postMessage({type:'tv:theme', theme}) 到本窗口
 *  - 首帧前的主题由 Dockerfile 注入 index.html <head> 的内联脚本处理（防闪错色）
 *  - 本脚本负责：内嵌时屏蔽应用自带主题按钮（主题由外部统一控制），
 *    收到 tv:theme 后用与 TermVerse revealWorkspace 同款的圆形扩散动画切换
 *    （View Transitions API + circle clip-path，420ms ease-in-out，从视口中心扩散）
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

  /* ---- 圆形扩散动画（同 TermVerse 平台主题切换观感） ---- */
  function revealFromCenter(next) {
    var root = document.documentElement;
    if (root.dataset.tvThemeVt === 'active') { applyThemeRaw(next); return; } // 上一次动画未结束
    var startVT = document.startViewTransition;
    if (
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      typeof startVT === 'function'
    ) {
      var w = window.innerWidth, h = window.innerHeight;
      var x = w / 2, y = h / 2;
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
          root.animate(
            { clipPath: [clipFrom, clipTo] },
            { duration: 420, easing: 'ease-in-out', fill: 'forwards', pseudoElement: '::view-transition-new(root)' }
          );
        }).catch(function () { /* ready 失败则退化为直接切换 */ });
      } catch (e) { cleanup(); apply(); }
    } else {
      applyThemeRaw(next); // 无 View Transitions / 减少动态偏好：直接切
    }
  }

  function setTheme(next, animate) {
    if (next !== 'dark' && next !== 'light') return;
    if (next === currentTheme()) return; // 与当前一致：不重复、不空放动画
    if (animate) revealFromCenter(next);
    else applyThemeRaw(next);
  }

  /* ---- 启动兜底（正常已由 head 内联脚本在首帧前处理） ---- */
  if (q === 'dark' || q === 'light') setTheme(q, false);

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
    setTheme(next, true);
  });
})();
