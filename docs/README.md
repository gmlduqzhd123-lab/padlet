# docs 폴더 안내

현재 앱의 사용법·구조·시험 결과는 저장소 루트의 `README.md`가 기준이다. 이 폴더에는 그것을 보조하는 문서와 지난 기록이 있다.

| 문서 | 성격 |
|---|---|
| `PRIVACY.md` | 현재도 적용되는 개인정보·세션 정책 |
| `CHANGELOG.md` | 날짜별 변경 기록. 오래된 것이 위, 새것이 아래. 각 절의 시험 결과와 화면 설명은 작성 당시 기준 |
| `ACCEPTANCE_LOG.md` | 날짜별 검수 기록(최신순). 검수 기준과 ‘확인하지 못한 것’ 모음은 루트 `ACCEPTANCE.md` |
| `TASKS_LOG.md` | 차수별 진행 기록(최신순). 구현 순서와 지금 상태는 루트 `TASKS.md` |
| `vendor-hashes.json` | 앱에 포함한 라이브러리·글꼴 파일의 SHA-256(현재 기준) |
| `archive/` | 지난 보고서와 초기 문서. **현재 앱의 기준이 아니다** |

## archive 폴더

2026-12-18(9차)에 루트와 `docs/`에 흩어져 있던 지난 문서를 한곳으로 옮겼다. 내용은 고치지 않았다.

| 문서 | 성격 |
|---|---|
| `Padlet_Organizer_PRD.md` | 초기 요구사항 원문. 현재 기준은 루트 `PRD.md` |
| `CODEX_START.md`, `FEASIBILITY_TEMPLATE.md` | 개발 시작 안내와 연동 가능성 검토 양식(2026-10) |
| `FEASIBILITY.md`, `ATTACHMENT_SCHEMA_REVIEW.json` | T-00 연동 가능성 검토(2026-10 기록) |
| `T02_REPORT.md`, `T02_FIX_REPORT.md`, `T02_*_RESULTS.json`, `CONNECTION_UX_REPORT.md` | T-02 공식 API 수집 구현·수정 기록(2026-10). 이 기능은 2026-12-16에 코드째 삭제되어 현재 앱에 없다 |
| `DEPLOYMENT_REPORT.md`, `DESIGN_A_REPORT.md`, `DESIGN_A_DEPLOYMENT_REPORT.md` | 2026-10 배포·디자인 기록. 이후 2화면 개편으로 화면이 달라졌다 |
| `TEST_REPORT.md`, `TEST_RESULTS.json` | 2화면 개편 이전 화면 기준의 시험 기록 |
| `PRD_REMOVED_SECTIONS_2026-12-24.md` | 2026-12-24에 루트 `PRD.md`에서 뺀 절을 글자 그대로 옮긴 것. 삭제한 링크/API 수집 요구(FR-01~FR-05, AC-04·AC-05·AC-19 등)와 2026-10의 화면 설계·출력 구조·데이터 모델·개발 계획이 들어 있다. `PRD.md`의 ‘docs/archive 참조’가 가리키는 문서다 |
