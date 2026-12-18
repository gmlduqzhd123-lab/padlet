// 개발용 정적 검사 설정(앱 실행에는 필요 없음). 사용법은 README의 ‘개발’ 절을 본다.
// 화면 코드가 여러 모듈로 나뉘어 있어, 빠진 가져오기(import)나 오타 난 이름은 그 줄이 실행될 때에야
// 오류가 난다. 이 검사가 그런 것을 미리 잡는다. 다른 패키지를 불러오지 않도록 전역 이름을 직접 적는다.
const names = (list) => Object.fromEntries(list.map((n) => [n, "readonly"]));
const shared = [
  "URL", "Blob", "Request", "TextDecoder", "TextEncoder", "AbortController", "crypto",
  "fetch", "caches", "setTimeout", "clearTimeout", "atob", "btoa", "navigator", "location", "self",
];
const page = [
  "document", "window", "matchMedia", "createImageBitmap", "isSecureContext", "DataTransfer", "DOMParser", "Event", "Worker", "IntersectionObserver",
];
// 엑셀·압축 라이브러리는 Worker가 importScripts로 올린 전역이다(assets/vendor).
const vendor = ["XLSX", "fflate"];
const rules = {
  "no-undef": "error",
  "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
  "no-const-assign": "error",
  "no-import-assign": "error",
  "no-dupe-keys": "error",
  "no-redeclare": "error",
  "no-unreachable": "error",
};
export default [
  { ignores: ["assets/vendor/**", "tests/**", "tools/**", "docs/**"] },
  {
    files: ["assets/js/**/*.js"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: names([...shared, ...page, ...vendor]) },
    rules,
  },
  {
    files: ["assets/js/import-worker.js", "sw.js"],
    languageOptions: { ecmaVersion: 2024, sourceType: "script", globals: names([...shared, ...vendor, "importScripts"]) },
    rules,
  },
];
