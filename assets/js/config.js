// 앱 버전. tools/set-version.cjs가 index.html과 모든 불러오기 주소의 ?v= 값과 함께 바꾼다.
export const APP_VERSION = "2026.12.18-9";
export const LIMITS = Object.freeze({
  input: 100 * 1024 ** 2,
  file: 50 * 1024 ** 2,
  expanded: 500 * 1024 ** 2,
  entries: 5000,
  text: 20 * 1024 ** 2,
  post: 1024 ** 2,
  zip: 100 * 1024 ** 2,
  // 엑셀 시트 하나에서 만드는 칸 수(내용이 있는 줄마다 그 줄의 마지막 내용 칸까지 센 합). 빈 줄은 세지 않는다.
  sheetCells: 5000000,
});
