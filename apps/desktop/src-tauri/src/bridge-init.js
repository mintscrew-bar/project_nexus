// 넥서스 데스크톱 앱 다리 — 앱 본체가 모든 페이지에 넣지만, 넥서스 출처에서만 다리를 연다.
// 사이트 쪽 형태: apps/web/src/lib/desktop.ts 의 NexusDesktopBridge.
// 롤 클라이언트를 직접 부르는 통로는 없다 — 본체가 정리한 상태만 준다.
(function () {
  var SITE_ORIGIN = "__NEXUS_SITE_ORIGIN__";
  // 본창이면 true — 앱 틀(제목 표시줄·메뉴)을 그린다. 보조 창(방송 조작 패널 등)은 기본 테두리를 쓰는 평범한 사이트 창
  var FRAME = __NEXUS_FRAME__;
  if (location.origin !== SITE_ORIGIN) return;
  // 윈도우(WebView2)는 이 코드를 iframe 에도 넣는다 — 앱 화면 속 미리보기(방송 화면)는 앱이 아니다.
  // 다리를 열어 두면 미리보기가 본창 테두리·창 조작을 건드린다
  if (window.self !== window.top) return;
  // 앱 표시 — 문서가 만들어지는 즉시 붙여, 사이트 머리글·바닥글을 첫 화면부터 CSS 로 숨긴다(번쩍임 방지).
  // 앱 틀 자체는 사이트가 하이드레이션 뒤 그린다.
  var markDesktop = function () {
    var el = document.documentElement;
    if (el && !el.classList.contains("nexus-desktop")) el.classList.add("nexus-desktop");
  };
  if (FRAME) markDesktop();
  // 문서가 막 생긴 순간엔 <html> 이 아직 없을 수 있다 — 생기면 바로 붙인다
  if (FRAME && !document.documentElement && typeof MutationObserver !== "undefined") {
    var htmlWatch = new MutationObserver(function () {
      if (document.documentElement) {
        markDesktop();
        htmlWatch.disconnect();
      }
    });
    htmlWatch.observe(document, { childList: true });
  }
  var internals = window.__TAURI_INTERNALS__;
  if (!internals || window.nexusDesktop) return;
  var invoke = function (cmd, args) {
    return internals.invoke(cmd, args || {});
  };
  var bridge = {
    version: function () { return invoke("desktop_version"); },
    status: function () { return invoke("desktop_status"); },
    // 상태 알림 — 2초마다 물어보고 바뀌었을 때만 부른다(이벤트 내부 API 에 기대지 않으려고)
    onStatus: function (cb) {
      var last = null;
      var alive = true;
      var tick = function () {
        if (!alive) return;
        invoke("desktop_status")
          .then(function (s) {
            var key = JSON.stringify(s);
            if (alive && key !== last) {
              last = key;
              cb(s);
            }
          })
          .catch(function () {})
          .finally(function () {
            if (alive) setTimeout(tick, 2000);
          });
      };
      tick();
      return function () { alive = false; };
    },
    pair: function (key) { return invoke("desktop_pair", { key: key }); },
    unpair: function () { return invoke("desktop_unpair"); },
    openExternal: function (url) { return invoke("desktop_open_external", { url: url }); },
    setAutostart: function (on) { return invoke("desktop_set_autostart", { on: on }); },
    getAutostart: function () { return invoke("desktop_get_autostart"); },
    // 앱 틀(제목 표시줄) — 기본 제목 표시줄을 끄고 사이트가 그린다
    windowMinimize: function () { return invoke("desktop_window_minimize"); },
    windowToggleMaximize: function () { return invoke("desktop_window_toggle_maximize"); },
    // 본창 크기 — 롤 클라이언트처럼 세 가지 중에서(있으면 고정 크기 앱: 최대화 없음)
    windowSize: function () { return invoke("desktop_window_size"); },
    windowSetSize: function (id) { return invoke("desktop_window_set_size", { id: id }); },
    windowClose: function () { return invoke("desktop_window_close"); },
    windowStartDrag: function () { return invoke("desktop_window_start_drag"); },
    // 앱 틀이 그려지면 기본 테두리를 숨기고, 앱 틀이 없는 화면이면 다시 보인다
    windowSetNativeFrame: function (show) { return invoke("desktop_window_set_native_frame", { show: show }); },
    // 받아 둔 새 버전을 설치하고 다시 켠다 — 밴픽·게임 중이면 본체가 거절한다
    installUpdate: function () { return invoke("desktop_install_update"); },
  };
  Object.defineProperty(window, "nexusDesktop", { value: Object.freeze(bridge), writable: false });
})();
