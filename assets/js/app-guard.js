// 예상하지 못한 오류가 나도 화면이 조용히 멈춘 것처럼 보이지 않게 안내 띠를 띄운다.
// 다른 스크립트보다 먼저 실행되며, 오류 내용은 이 화면에만 보이고 어디로도 보내지 않는다.
(function () {
  "use strict";
  var shown = false;
  function show(title, body, detail) {
    var box = document.getElementById("appError");
    if (!box || shown) return;
    shown = true;
    document.getElementById("appErrorTitle").textContent = title;
    document.getElementById("appErrorBody").textContent = body;
    var more = document.getElementById("appErrorMore");
    if (detail) {
      document.getElementById("appErrorDetail").textContent =
        String(detail).slice(0, 300);
      more.hidden = false;
    } else more.hidden = true;
    box.hidden = false;
  }
  var RELOAD =
    "인터넷 연결을 확인한 뒤 페이지를 새로고침해 주세요. (컴퓨터: Ctrl+F5 · 휴대폰: 탭을 닫고 다시 열기)";
  function started() {
    return document.documentElement.dataset.appReady === "1";
  }
  function unexpected(detail) {
    if (!started()) show("앱을 시작하지 못했습니다", RELOAD, detail);
    else if (document.body.classList.contains("has-project"))
      show(
        "예상하지 못한 문제가 생겼습니다",
        "화면의 자료는 그대로일 수 있습니다. 먼저 [ZIP 파일로 바로 다운로드]로 보관해 두고, 같은 문제가 계속되면 페이지를 새로고침해 주세요.",
        detail,
      );
    else
      show(
        "예상하지 못한 문제가 생겼습니다",
        "방금 하던 일을 다시 한 번 해 보세요. 같은 문제가 계속되면 페이지를 새로고침해 주세요.",
        detail,
      );
  }
  // 캡처 단계에서 들으면 스크립트·스타일 파일을 불러오지 못한 경우도 함께 잡힌다.
  window.addEventListener(
    "error",
    function (event) {
      var target = event.target;
      if (target && target !== window) {
        var tag = target.tagName;
        if (tag === "SCRIPT" || tag === "LINK")
          show("앱 파일을 불러오지 못했습니다", RELOAD, "");
        return; // 그림 등 다른 자원은 각 화면에서 따로 처리한다.
      }
      var message = String(event.message || "");
      if (/ResizeObserver loop/.test(message)) return;
      unexpected(message);
    },
    true,
  );
  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    if (reason && reason.name === "AbortError") return; // 사용자가 직접 취소한 경우
    unexpected(reason && reason.message ? reason.message : String(reason || ""));
  });
  document.addEventListener("DOMContentLoaded", function () {
    var close = document.getElementById("appErrorClose");
    if (close)
      close.addEventListener("click", function () {
        document.getElementById("appError").hidden = true;
        shown = false;
      });
  });
})();
