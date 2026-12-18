// 앱 버전. tools/set-version.cjs가 index.html과 모든 불러오기 주소의 ?v= 값과 함께 바꾼다.
export const APP_VERSION = "2026.12.18-4";
export const LIMITS = Object.freeze({
  input: 100 * 1024 ** 2,
  file: 50 * 1024 ** 2,
  expanded: 500 * 1024 ** 2,
  entries: 5000,
  text: 20 * 1024 ** 2,
  post: 1024 ** 2,
  zip: 100 * 1024 ** 2,
});
