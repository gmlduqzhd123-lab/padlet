# 완료 검수표

## 지금 상태 (2026-12-24 · 앱 버전 2026.12.18-9)

- 이 문서는 **검수 기준**이다. 날짜별 검수 결과는 [`docs/ACCEPTANCE_LOG.md`](docs/ACCEPTANCE_LOG.md)에 최신순으로 적는다.
- 현재 시험 명령과 결과는 `README.md`의 ‘자동 시험’ 표가 기준이다. 모두 가상 자료·헤드리스 브라우저·로컬 임시 출처다.
- 아래 AC 표에서 ‘해당 없음’으로 적힌 항목은 2026-12-16에 삭제한 링크/API 수집 기능의 것이다.
- AC 표의 ‘지키는 시험’ 열은 그 기준을 지금 지키는 시험 파일과, 실행하면 PASS 줄에 나오는 시험 이름이다. 2026-12-24에 시험 파일을 읽고 확인한 것만 적었다. ‘수동’은 자동 시험이 없어 사람이 확인해야 하는 것, ‘없음’은 지키는 시험이 없는 것이다. 시험 이름을 바꾸면 이 열도 고친다.
- 지금까지 확인하지 못한 것은 아래 ‘확인하지 못한 것’ 한곳에 모아 둔다.

## 기록 규칙

각 시험에는 날짜, 브라우저/실행 환경, 사용한 가상 또는 승인된 비식별 데이터, 절차, 관찰 결과, PASS/FAIL/NOT_RUN을 기록한다. 테스트하지 않은 항목을 추정하여 PASS로 표시하지 않는다. mock 성공과 실제 API 성공을 별도 표로 관리한다. (실제 API 시험은 2026-12-16 삭제로 해당 없음. 지금은 가짜 폴더·브라우저 흉내로 한 시험과 실제 환경에서의 확인을 구분해 적는다.)

## 핵심 기능

| ID | 조건과 실행 | 기대 결과 | 지키는 시험 |
|---|---|---|---|
| AC-01 | GitHub Pages의 저장소 하위 경로에서 앱을 연다. | index.html과 상대경로 CSS/JS가 로드되고 필수 서버가 없다. | `tests/run.cjs` “relative assets at /repo/”(로컬 임시 서버의 하위 경로). 공개 Pages는 배포 뒤 `tests/pages.cjs`를 손으로 돌린다 |
| AC-02 | 100개 가상 게시물 XLSX/CSV와 대응 파일을 넣는다. | 제목·본문·섹션·출처·첨부 관계가 유지되고 원문 결측값이 조작되지 않는다. | `tests/run.cjs` “… 100 posts, missing fields, attachment 2/3, ambiguous, hyperlink”(CSV·XLSX 각각), “download ZIP independently decompressed and verified” |
| AC-03 | 한글·따옴표·쉼표·빈 줄·목록을 가진 긴 본문을 넣는다. | CSV 파싱과 문단 변환 후 의미 있는 줄바꿈과 글자가 보존된다. | `tests/run.cjs`의 같은 시험(한글·따옴표·쉼표·빈 줄·목록이 든 가상 본문 한 건. 글자로 견주는 것은 ‘숫자 123 유지’ 줄뿐이다); `tests/ux2.cjs` “EUC-KR CSV decoded automatically and the user is told”; `tests/safe.cjs`(따옴표 짝이 맞지 않는 CSV는 오류) |
| AC-04 (해당 없음 · 2026-12-16 API 삭제) | INVALID_API_KEY, NOT_ADMIN, NOT_PAYING_USER 모의 응답을 각각 사용한다. | 공급자 코드를 구분하고 엉뚱한 원인으로 안내하지 않는다. | 해당 없음 |
| AC-05 (해당 없음 · 2026-12-16 API 삭제) | 원격 fetch가 일반 네트워크 오류로 실패하도록 한다. | CORS라고 단정하거나 가짜 게시물을 만들지 않고 대안으로 전환한다. | 해당 없음 |
| AC-06 | 첨부 3개 중 1개를 실패시킨다. | 다른 2개와 본문은 처리되고 미확보 목록에 정확히 1개가 남는다. | `tests/run.cjs` “… attachment 2/3 …”, “manual ambiguous match”, “download ZIP independently decompressed and verified”(`수집결과.json`의 미확보 1). ‘실패’는 올리지 않은 파일로 흉내 낸다 |
| AC-07 | 지원 환경에서 사용자가 폴더를 허용한다. | 새 작업 하위 폴더에만 쓰고 스트림 종료 후 saved가 된다. | 실제 폴더는 수동(NOT_RUN). 가짜 폴더로는 파일 하나를 쓰는 함수만 본다: `tests/run.cjs` “folder mock close then saved”, “folder mock failure”, “directory mock failure recorded”. 저장 묶음 전체가 새 하위 폴더에만 쓰이는지를 보는 시험은 없음(재창작 묶음만 `tests/extras.cjs`가 가짜 폴더로 본다) |
| AC-08 | 폴더 API 없이 ZIP을 받는다. | ZIP이 정상 열리며 앱은 다운로드 시작을 디스크 저장 확인으로 오인하지 않는다. | `tests/run.cjs` “download ZIP independently decompressed and verified”(‘다운로드 시작만 확인’ 안내 포함), “50MiB attachment ZIP roundtrip”; `tests/keep.cjs`(나눠 받기) |
| AC-09 | 폴더 선택을 취소한다. | 현재 정리 자료가 남고 다시 선택/ZIP 경로를 안내한다. | `tests/run.cjs` “folder cancellation mock retains project”(가짜 폴더 선택 취소) |

## 안전성과 데이터 정확성

| ID | 조건과 실행 | 기대 결과 | 지키는 시험 |
|---|---|---|---|
| AC-10 (API 키 부분 해당 없음 · 2026-12-16 API 삭제) | 식별 가능한 가상 API 키를 입력하고 저장소·스토리지·내보내기·로그·요청을 조사한다. | 허용 API 출처 외 유출 0건. 페이지 새로고침 후 키 영구 복원 없음. | API 키 부분은 해당 없음. 자료가 남지 않는 것: `tests/run.cjs` “no link/API UI and connect-src limited to same origin”, “browser storage stays empty after import and save”; `tests/offline.cjs` “after importing and saving fictional data: no post text in any cache, no local/session storage, no IndexedDB”. 저장소에 자료가 올라가지 않았는지는 수동 |
| AC-11 | script/img onerror/위험 링크·경로 탈출 파일명·수식 시작 셀을 넣는다. | 스크립트 실행·외부 자동 요청·출력 경로 탈출·수식 실행 없음. | `tests/run.cjs` “local data requests zero and XSS zero”, “path ../x” 등 경로 넷, “reserved NFC”, “csv formula”, “zip traversal”, “ZIP symlink rejected”; `tests/keep.cjs` “values from a work file are shown as text only; no script runs and no object pollution” |
| AC-12 | 실제 해제 용량이 예산을 초과하는 ZIP을 넣는다. | 선언된 크기만 믿지 않고 실제 바이트 기준으로 중단한다. | `tests/run.cjs` “actual unzip byte budget”, “malformed ZIP rejected”; `tests/safe.cjs` “size and ZIP limits explain the limit and the next step; raw errors are wrapped” |
| AC-13 | 동일 파일명 첨부가 여러 개 존재하도록 한다. | 임의 매칭·덮어쓰기 없이 ambiguous로 남고 사용자가 확인한다. | `tests/run.cjs` “… 100 posts, missing fields, attachment 2/3, ambiguous, hyperlink”, “manual ambiguous match”; `tests/fixes.cjs` “linked attachment can be unlinked and relinked; sizes human-readable” |
| AC-14 | 원본 전체가 아닌 일부 게시물 내보내기 자료를 넣는다. | ‘내보내기 파일 기준’ 범위만 표시하고 전체 보드 완료라고 하지 않는다. | 일부. ‘내보내기 파일 기준’ 줄이 인쇄·워드 문서에 들어가는 것은 `tests/ux2.cjs` “print document holds selected posts only and is the sole print content”와 `tests/word.cjs`가 본다. ‘전체 보드 완료’라는 말이 어디에도 없는지를 보는 시험은 없음(수동) |
| AC-15 | 날짜/제목 누락, 취소선, 변경하면 안 되는 숫자를 넣는다. | 원문은 유지하고 사본에서만 문단 정리. 없는 날짜·성과를 생성하지 않는다. | `tests/run.cjs` “… 100 posts, missing fields …”(‘숫자 123 유지’, 없는 값은 ‘원본에 정보 없음’); `tests/more.cjs` “editing changes only the organised text, survives JSON reopen, and can be reverted”; 취소선은 `tests/t03.cjs`가 재창작 준비 안에서만 본다(`[삭제 표시: …]`) |
| AC-16 | 핵심 문장 발췌를 실행한다. | 원문에 존재하는 문장만 나오며 원문 위치·ID와 순서를 확인할 수 있다. | `tests/t03.cjs` “AC-16 excerpts are verbatim source sentences in order with positions; short post untouched” |
| AC-17 | 개인정보 검토 후 재창작 묶음을 생성한다. | 검토한 텍스트만 포함하고 원본 이미지·실명 매핑표·API 키가 자동 포함되지 않는다. | `tests/t03.cjs` “AC-17 bundle holds only reviewed text: no attachments, authors, links, names or unreviewed posts”; `tests/extras.cjs` “MOCK folder save writes 4 bundle files into a new subfolder only; cancel keeps review state”(가짜 폴더) |
| AC-18 | 앱 자산을 로드한 뒤 로컬 가져오기·정리·출력을 실행한다. | 자료 처리용 원격 요청 0건이며 외부 이미지도 자동 로딩하지 않는다. | `tests/run.cjs` “local data requests zero and XSS zero”, “standalone read HTML offline and no remote resource requests”; `tests/design.cjs`·`extras.cjs`·`fixes.cjs`·`keep.cjs`·`layout.cjs`·`offline.cjs`·`t03.cjs`·`ux2.cjs`의 “zero page errors and zero external requests”, `tests/more.cjs` “no page errors and no requests outside the local origin”, `tests/structure.cjs` “zero page errors, zero failed file loads and zero external requests”; `tests/roster.cjs`·`book.cjs`·`folio.cjs`·`word.cjs`·`boards.cjs`·`browsers.cjs`는 같은 확인(다른 출처로 나간 요청 0건)을 다른 이름의 시험 안에서 하고 `tests/safe.cjs`에는 이 확인이 없다; `tests/offline.cjs`(브라우저의 오프라인 흉내) |
| AC-19 (해당 없음 · 2026-12-16 API 삭제, 실행된 적 없음) | 승인된 실보드와 유효한 사용자 키로 실제 Pages 출처에서 시험한다. | 본문 읽기·첨부정보 읽기·파일 바이트 확보·저장 결과를 별도 확인한다. 미실행이면 NOT_RUN. | 해당 없음 |
| AC-20 | 환경 제약 때문에 일부 시험을 수행할 수 없다. | 시험 실행이나 성공을 꾸미지 않고 이유와 재현 절차를 남긴다. | 수동(보고할 때 사람이 지킨다) |

## 추가 회귀 사례

아래 사례를 점검한다. ‘지키는 시험’은 2026-12-24에 시험 파일을 읽고 적은 것이다.

| 사례 | 지키는 시험 |
|---|---|
| 이름 없는 게시물 | `tests/run.cjs` “standard JSON blank title and zero-byte attachment” |
| 본문 없는 첨부 게시물 | 없음(‘[본문 없음]’ 표시를 보는 시험을 찾지 못했다) |
| 섹션 없는 보드 | 없음 |
| 댓글 제외/포함 | `tests/more.cjs` “comments are excluded by default and included only when chosen” |
| 게시물 0개 | `tests/more.cjs` “header-only file is reported as an error, not as a finished result” |
| 하나의 파일을 여러 게시물이 참조 | `tests/boards.cjs`(여러 보드를 합칠 때 함께 쓰는 첨부를 한 번만 잇는지). 보드 하나 안에서의 경우는 없음 |
| 첨부 0바이트 | `tests/run.cjs` “standard JSON blank title and zero-byte attachment” |
| 외부 보기 링크 | `tests/more.cjs` “URL attachment shows a user-clicked link and next step; no request is sent to it” |
| 필터된 내보내기 | AC-14와 같다(일부만 자동 시험) |
| 알려지지 않은 열 이름 | `tests/run.cjs` “unknown columns require manual map”, `tests/more.cjs` “spaced column names are recognised; unused columns and missing fields are announced” |
| CSV 시간대 불명확 | 없음. 작성일을 적힌 글자 그대로 보여 주는지는 `tests/more.cjs`·`tests/ux2.cjs`가 날짜 글자로 확인한다 |
| 새로고침 후 저장 위치 재선택 | 없음. 폴더 위치를 브라우저에 남기지 않는 것은 `tests/offline.cjs`(저장소·IndexedDB 비어 있음)가 지킨다. 실제 새로고침 뒤의 폴더 선택은 수동 |
| 로그인 HTML을 반환하는 다운로드 링크, 만료된 서명 URL, 미확정 Content-Length, 다운로드 도중 취소 | 해당 없음(2026-12-16 삭제). 앱이 원격 파일을 내려받지 않는다 |
| 비공개·관리자 권한 없는 보드, 예약·검토 대기 게시물 | 해당 없음(2026-12-16 삭제). 앱이 보드에 접속하지 않는다 |
| 기존 manifest와 파일 불일치 | 해당 없음. manifest를 읽어 이어 가는 기능은 만들지 않았다. 대신하는 ‘작업 이어하기 파일’은 `tests/keep.cjs` “tampered or newer work files are refused with a plain Korean message”가 지킨다 |

## 출시 구분

- 지금 출시 상태는 ‘로컬 정리 기능 제공’ 하나다. 가상 자료로 한 자동 시험과 실제 환경에서의 확인을 구분하고, 확인하지 못한 것은 아래 표에 둔다.
- 개인정보 유출, 원문 손상, 실제 실패의 성공 처리, 사용자 파일 덮어쓰기 오류는 출시 차단 항목이다.
- 해당 없음(2026-12-16 삭제): ‘로컬 처리 검수와 실제 API 연동 검수를 구분한다’, ‘AC-19 미실행 상태에서는 링크 자동 수집 검증 완료라고 표시하지 않는다’, 출시 차단 항목 가운데 ‘키 유출’. 링크/API 수집과 API 키 입력이 앱에 없다. 다시 만들면 이 줄들을 되살린다.

## 확인하지 못한 것 (NOT_RUN · UNVERIFIED)

자동 시험은 가상 자료와 헤드리스 브라우저로 한다. 아래는 시험하지 못했거나 시험으로 대신할 수 없는 것이다. 확인하면 날짜·환경·결과를 `docs/ACCEPTANCE_LOG.md`에 적고 여기서 지운다.

| 구분 | 확인하지 못한 것 | 지금까지 대신 본 것 |
|---|---|---|
| 실제 자료 | 실제 패들렛 내보내기 파일의 열 이름·날짜 형식·댓글 시트 | 가상 CSV/XLSX |
| 실기기 | 아이폰·아이패드·안드로이드에서의 터치, 홈 화면에 설치한 앱, 아이폰 사파리의 앱 파일 보관 기간, 사진이 많은 자료의 속도·메모리 | 브라우저의 터치·화면 폭 흉내, 가상 3,000건 속도(PC) |
| 실제 브라우저 | 사파리·삼성 인터넷·파이어폭스 제품에서의 동작, 쪽 나눔·쪽 번호·그림 다시 그리기 | 2026-12-18부터 Playwright의 Firefox·WebKit(리눅스 빌드)으로 주요 경로만 확인. 실제 제품·기기는 아님 |
| 인쇄 | 실제 인쇄 창과 프린터 출력, 휴대폰에서의 인쇄 | 헤드리스 Chromium이 만든 PDF의 쪽 수와 눈으로 본 쪽 모양 |
| 워드 문서 | MS 워드(윈도우·맥·모바일·웹)에서 열고 고치기, 한글(한컴오피스)·구글 문서에서의 모양, 맑은 고딕이 없는 기기의 글꼴 | OOXML 스키마 검사, LibreOffice로 바꾼 PDF를 눈으로 확인 |
| 저장 | 실제 OS 폴더 선택 창과 디스크 쓰기, 내려받은 파일의 실제 이름(한글 이름)과 저장 위치 | 가짜 폴더, ‘다운로드 시작’과 받은 바이트 |
| 조작 | 실제 끌어다 놓기, 화면 낭독기 실사용(접근성 인증 아님) | 끌어다 놓기 흉내, 이름표·제목 단계·키보드 점검 |
| 오프라인 | 실제 인터넷 끊김 | 브라우저의 오프라인 흉내 |
| 배포 | 새 버전의 공개 Pages 동작 | 병합·배포 뒤 `node tests/pages.cjs`로 확인(버전별 결과는 README 시험 표) |
| 속도 | 기준 PC를 정해 잰 가져오기·저장 시간(PRD 16장의 목표), 기기별로 다룰 수 있는 자료 크기 | `tests/run.cjs`가 가상 100건·약 50MiB 자료의 가져오기 시간을 출력만 한다(합격 기준 아님, 기록한 수치 없음) |
| 새로고침 | 자료를 올린 채 새로고침·탭 닫기를 할 때 브라우저의 이탈 안내가 실제로 뜨는지 | 없음(자동 시험 없음) |
| 공개 자료 | 저장소·배포 대상에 실제 사용자 자료가 없는지 | 시험 자료는 시험 파일이 만드는 가상 자료다. 저장소 전체를 훑는 자동 검사는 없다(수동) |
| 저장소 설정 | `main` 보호 규칙(시험을 통과해야 병합) | 저장소 Settings → Branches에서 직접 해야 한다 |

## 검수 기록

날짜별 검수 결과는 [`docs/ACCEPTANCE_LOG.md`](docs/ACCEPTANCE_LOG.md)에 최신순으로 적는다. 그 기록의 시험 개수·화면 설명은 작성 당시 기준이다.
