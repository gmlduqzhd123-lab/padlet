// 오프라인 대비: 앱 파일(화면·스크립트·글꼴)만 이 기기에 보관하는 서비스 워커를 등록한다.
// 사용자가 올린 자료는 보관하지 않는다. 보관이 끝난 것을 확인했을 때만 화면 하단과 앱 설치 안내 창에 알린다.
import { APP_VERSION } from "./config.js?v=2026.12.18-9";

async function kept() {
  // 지금 화면과 같은 버전의 보관함에 화면 파일이 들어 있는지 직접 확인한다.
  if (!(await caches.has("padlet-app-" + APP_VERSION))) return false;
  const cache = await caches.open("padlet-app-" + APP_VERSION);
  return !!(await cache.match(new URL("index.html", document.baseURI).href));
}

async function setup() {
  const status = document.getElementById("offlineStatus");
  if (!status || !("serviceWorker" in navigator) || !window.isSecureContext)
    return;
  try {
    await navigator.serviceWorker.register("./sw.js?v=2026.12.18-9");
    await navigator.serviceWorker.ready;
    if (await kept()) {
      status.textContent =
        "📴 앱 파일을 이 기기에 보관해 인터넷이 끊겨도 다시 열 수 있습니다. 올린 자료는 보관하지 않습니다.";
      // 앱 설치 안내 창도 같은 사실을 말하게 한다(보관을 확인하기 전에는 ‘지원하면’이라고만 적혀 있다).
      const note = document.getElementById("installOfflineNote");
      if (note)
        note.textContent =
          "앱 화면 파일은 이 기기에 보관해 두어, 인터넷이 끊겨도 앱 화면을 다시 열 수 있어요.";
    }
  } catch {
    // 등록하지 못해도 앱은 그대로 쓸 수 있다(인터넷이 있을 때). 알릴 것이 없으므로 조용히 둔다.
  }
}

if (typeof document !== "undefined") setup();
