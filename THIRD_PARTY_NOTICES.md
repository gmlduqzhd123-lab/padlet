# 포함 라이브러리와 글꼴

## 라이브러리

검토일 2026-10-08. 런타임 CDN 요청 없음. 아래 제작자 배포본을 assets/vendor에 포함하고 버전을 고정했다. DOMPurify는 넣지 않았다. 원문 HTML은 inert DOM으로 텍스트만 추출하고 화면은 textContent, 출력 HTML은 escaping하여 실행 태그/원격 리소스를 넣지 않는다.

| 라이브러리 | 버전 | 라이선스 | 공급 경로 |
|---|---|---|---|
| SheetJS CE | 0.20.3 | Apache-2.0 | https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js |
| fflate | 0.8.2 | MIT | https://registry.npmjs.org/fflate/-/fflate-0.8.2.tgz 의 package/umd/index.js |

제작자 문서: https://docs.sheetjs.com/docs/getting-started/installation/standalone/ 및 https://github.com/101arrowz/fflate . 라이선스 전문은 vendor의 xlsx-LICENSE.txt와 fflate-LICENSE.txt에 보관했다. XLSX 수식/매크로를 실행하지 않는다. fflate의 streaming Unzip으로 실제 해제 바이트를 센다. 전체 자료는 메모리에 보관되며 대용량 무제한 지원을 의미하지 않는다.

SHA-256은 동봉 파일 기준이며 docs/vendor-hashes.json에 기록한다. 검토는 배포 출처·라이선스·고정 버전·실제 동작 시험 범위이며 보안 감사 인증이 아니다.

## 글꼴

검토일 2026-12-18. 런타임에 글꼴을 밖에서 받아 오지 않는다. 아래 제작자 배포본을 `assets/fonts`에 그대로 포함했다(이 저장소에서 다시 만들거나 줄이지 않았다).

| 글꼴 | 버전 | 라이선스 | 공급 경로 |
|---|---|---|---|
| Pretendard (Medium, Bold 부분 글꼴) | 1.3.9 (글꼴 안 표기 Version 1.309) | SIL Open Font License 1.1 | https://github.com/orioncactus/pretendard 의 v1.3.9 `packages/pretendard/dist/web/static/woff2-subset/` |

- 포함 파일: `Pretendard-Medium.subset.woff2`(보통 글자: 굵기 400·500), `Pretendard-Bold.subset.woff2`(굵은 글자: 굵기 600·700·800). 2026-12-18에 두 파일의 SHA-256이 위 경로의 v1.3.9 파일과 같은 것을 확인했다.
- 2026-12-18(9차)에 `Pretendard-ExtraBold.subset.woff2`를 뺐다. 가장 굵은 제목·숫자(굵기 800)는 Bold 파일로 그린다.
- 저작권: Copyright (c) 2021, Kil Hyung-jin (https://github.com/orioncactus/pretendard), with Reserved Font Name Pretendard. 라이선스 전문은 `assets/fonts/Pretendard-LICENSE.txt`에 보관했다(v1.3.9 저장소의 LICENSE).
- SHA-256은 docs/vendor-hashes.json에 함께 기록한다.
