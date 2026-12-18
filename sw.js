// 오프라인용 앱 파일 보관(서비스 워커).
// 보관하는 것: 이 앱의 화면·스크립트·글꼴·아이콘처럼 누구에게나 같은 ‘앱 파일’뿐이다.
// 보관하지 않는 것: 사용자가 올린 게시물·첨부·작업 내용. 그런 자료는 이 파일을 거치지도 않는다
// (앱은 자료를 네트워크로 보내지 않고 탭의 메모리에서만 다룬다).
// VERSION과 아래 목록의 ?v= 값은 tools/set-version.cjs가 config.js의 APP_VERSION과 함께 바꾼다.
const VERSION = "2026.12.18-8";
const PREFIX = "padlet-app-";
const CACHE = PREFIX + VERSION;
const v = (path) => `${path}?v=${VERSION}`;
// 앱이 직접 만든 파일은 버전 꼬리표를 붙인 주소 그대로 보관한다. vendor·글꼴·아이콘은 파일 이름이 곧 버전이다.
const SHELL = [
  "index.html",
  "manifest.webmanifest",
  "qr.svg",
  v("assets/css/base.css"),
  v("assets/css/start.css"),
  v("assets/css/result.css"),
  v("assets/css/list-detail.css"),
  v("assets/css/drawers.css"),
  v("assets/css/dialogs.css"),
  v("assets/css/print.css"),
  v("assets/css/overrides.css"),
  v("assets/js/app-guard.js"),
  v("assets/js/app-install.js"),
  v("assets/js/app-offline.js"),
  v("assets/js/app-qr.js"),
  v("assets/js/app.js"),
  v("assets/js/book.js"),
  v("assets/js/folio.js"),
  v("assets/js/config.js"),
  v("assets/js/export.js"),
  v("assets/js/import-worker.js"),
  v("assets/js/local-import.js"),
  v("assets/js/rewrite-prep.js"),
  v("assets/js/rewrite-ui.js"),
  v("assets/js/roster.js"),
  v("assets/js/security.js"),
  v("assets/js/boards.js"),
  v("assets/js/ui-boards.js"),
  v("assets/js/docx.js"),
  v("assets/js/ui-word.js"),
  v("assets/js/ui-book.js"),
  v("assets/js/ui-folio.js"),
  v("assets/js/ui-print.js"),
  v("assets/js/ui-detail.js"),
  v("assets/js/ui-docs.js"),
  v("assets/js/ui-dom.js"),
  v("assets/js/ui-import.js"),
  v("assets/js/ui-list.js"),
  v("assets/js/ui-project.js"),
  v("assets/js/ui-roster.js"),
  v("assets/js/ui-sample.js"),
  v("assets/js/ui-save.js"),
  v("assets/js/ui-state.js"),
  v("assets/js/ui-view.js"),
  v("assets/js/worker-client.js"),
  "assets/vendor/fflate-0.8.2.js",
  "assets/vendor/xlsx-0.20.3.min.js",
  "assets/fonts/Pretendard-Medium.subset.woff2",
  "assets/fonts/Pretendard-Bold.subset.woff2",
  "assets/icons/icon-192.png",
  "assets/icons/icon-512.png",
  "assets/icons/icon-maskable-512.png",
  "assets/icons/apple-touch-icon.png",
];
const SCOPE = new URL("./", self.location).href;
const INDEX = new URL("index.html", SCOPE).href;

// 설치: 목록 전체를 새로 받아 이 버전의 보관함에 넣는다. 하나라도 실패하면 설치하지 않는다
// (반쯤 채워진 보관함으로 오프라인 화면이 깨지는 일을 막는다).
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(
        SHELL.map(async (path) => {
          const url = new URL(path, SCOPE).href;
          const response = await fetch(new Request(url, { cache: "reload" }));
          if (!response.ok) throw Error("앱 파일을 받지 못함: " + path);
          await cache.put(url, response);
        }),
      );
    })(),
  );
  // skipWaiting은 부르지 않는다. 열려 있는 옛 화면은 옛 보관함을 그대로 쓰고,
  // 새 버전은 그 화면들이 모두 닫힌 뒤에 넘겨받는다(옛 화면과 새 파일이 섞이지 않게).
});

// 넘겨받기: 이 앱의 옛 버전 보관함만 지운다. 다른 이름의 보관함은 건드리지 않는다.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

// 화면(index.html)은 인터넷이 되면 항상 새로 받는다. 끊겼거나 서버 오류일 때만 보관해 둔 화면을 준다.
async function page(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response.status < 500) return response;
  } catch {
    // 아래에서 보관본으로 대신한다.
  } finally {
    clearTimeout(timer);
  }
  const kept = await caches.match(INDEX);
  if (kept) return kept;
  return fetch(request);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // 같은 출처의 이 앱 주소만 다룬다. 그 밖의 요청은 브라우저가 평소대로 처리한다.
  if (!/^https?:$/.test(url.protocol) || !url.href.startsWith(SCOPE)) return;
  if (request.mode === "navigate") {
    const path = url.href.slice(SCOPE.length).split(/[?#]/)[0];
    if (path === "" || path === "index.html") event.respondWith(page(request));
    return;
  }
  // 앱 파일은 주소에 버전이 들어 있으므로 보관본이 있으면 그대로 쓰고, 없으면 평소대로 받는다.
  event.respondWith(
    caches.match(request).then((kept) => kept || fetch(request)),
  );
});
