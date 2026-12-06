/* inapp.js — APK wiring shim. The engine above is the approved aether-animations
   build (byte-identical except the AETHER_LIVE gate line that skips the scripted
   demo). This file only: hides the demo-only chrome (the app provides the real
   top bar and type bar — never rebuilt here), fits the transcript to the panel
   viewport, and forwards status/retry to the native bridge. */
(function () {
  var css = document.createElement('style');
  css.textContent = [
    'html.in-app .aether-head, html.in-app .composer, html.in-app .demo-bar { display: none !important; }',
    'html.in-app body { overflow: hidden; }',
    'html.in-app #transcript { height: calc(100vh - 46px); }'
  ].join('\n');
  document.documentElement.appendChild(css);
  document.documentElement.classList.add('in-app');

  function stopDemo() {
    try { Sched.stop(); Sched.queue.length = 0; } catch (e) {}
    try { resetAll(); } catch (e) {}
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', stopDemo);
  } else { stopDemo(); }

  window.AetherRun = {
    emit: function (ev) { try { RunBus.emit(ev); } catch (e) {} },
    reset: function () { try { stopDemo(); } catch (e) {} }
  };

  RunBus.on('now', function (ev) {
    try {
      var n = document.querySelectorAll('.tool-item').length;
      var composed = (ev.step ? ev.step + ' \u00b7 ' : '') + (n ? n + ' steps' : '');
      window.AetherNative && AetherNative.status(ev.text || composed);
    } catch (e) {}
  });

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.classList && (t.classList.contains('em-retry') || t.classList.contains('eb-retry'))) {
      try { window.AetherNative && AetherNative.retry(); } catch (err) {}
    }
  });
})();
