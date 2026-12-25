# 완료 검수표

## 지금 상태 (2026-12-24 · 앱 버전 2026.12.24)

- 이 문서는 **검수 기준**이다. 날짜별 검수 결과는 [`docs/ACCEPTANCE_LOG.md`](docs/ACCEPTANCE_LOG.md)에 최신순으로 적는다.
- 현재 시험 명령과 결과는 `README.md`의 ‘자동 시험’ 표가 기준이다. 모두 가상 자료·헤드리스 브라우저·로컬 임시 출처다.
- 아래 AC 표에서 ‘해당 없음’으로 적힌 항목은 2026-12-16에 삭제한 링크/API 수집 기능의 것이다.
- AC 표의 ‘지키는 시험’ 열은 그 기준을 지금 지키는 시험 파일과, 실행하면 PASS 줄에 나오는 시험 이름이다. 2026-12-24에 시험 파일을 읽고 확인한 것만 적었고, 버전 2026.12.24에서 더한 시험의 이름은 같은 날의 실행 기록(PASS 줄)에서 옮겼다(이름 안의 걸린 시간처럼 실행마다 달라지는 부분은 ‘…’로 줄였다). ‘수동’은 자동 시험이 없어 사람이 확인해야 하는 것, ‘없음’은 지키는 시험이 없는 것이다. 시험 이름을 바꾸면 이 열도 고친다.
- 버전 2026.12.24의 검수 결과는 `docs/ACCEPTANCE_LOG.md`의 16차 기록에 있다. Firefox·WebKit(`other-browsers`)과 고친 CI 설정(따로 도는 `version` 작업의 버전 꼬리표·버전 올림 검사, `browser-tests`의 계산 시험과 끝까지 도는 시험 반복문)은 PR 20과 병합 뒤 `main`의 CI에서 통과했고, 공개 Pages 시험은 배포 뒤(2026-12-25 UTC) 4 PASS였다(`docs/ACCEPTANCE_LOG.md`의 ‘16차 배포 확인’).
- 지금까지 확인하지 못한 것은 아래 ‘확인하지 못한 것’ 한곳에 모아 둔다.

## 기록 규칙

각 시험에는 날짜, 브라우저/실행 환경, 사용한 가상 또는 승인된 비식별 데이터, 절차, 관찰 결과, PASS/FAIL/NOT_RUN을 기록한다. 테스트하지 않은 항목을 추정하여 PASS로 표시하지 않는다. mock 성공과 실제 API 성공을 별도 표로 관리한다. (실제 API 시험은 2026-12-16 삭제로 해당 없음. 지금은 가짜 폴더·브라우저 흉내로 한 시험과 실제 환경에서의 확인을 구분해 적는다.)

## 핵심 기능

| ID | 조건과 실행 | 기대 결과 | 지키는 시험 |
|---|---|---|---|
| AC-01 | GitHub Pages의 저장소 하위 경로에서 앱을 연다. | index.html과 상대경로 CSS/JS가 로드되고 필수 서버가 없다. | `tests/run.cjs` “relative assets at /repo/”(로컬 임시 서버의 하위 경로). 공개 Pages는 배포 뒤 `tests/pages.cjs`를 손으로 돌린다 |
| AC-02 | 100개 가상 게시물 XLSX/CSV와 대응 파일을 넣는다. | 제목·본문·섹션·출처·첨부 관계가 유지되고 원문 결측값이 조작되지 않는다. | `tests/run.cjs` “… 100 posts, missing fields, attachment 2/3, ambiguous, hyperlink”(CSV·XLSX 각각), “download ZIP independently decompressed and verified” |
| AC-03 | 한글·따옴표·쉼표·빈 줄·목록을 가진 긴 본문을 넣는다. | CSV 파싱과 문단 변환 후 의미 있는 줄바꿈과 글자가 보존된다. | `tests/run.cjs`의 같은 시험(한글·따옴표·쉼표·빈 줄·목록이 든 가상 본문 한 건. 글자로 견주는 것은 ‘숫자 123 유지’ 줄뿐이다); `tests/ux2.cjs` “EUC-KR CSV decoded automatically and the user is told”; `tests/safe.cjs`(따옴표 짝이 맞지 않는 CSV는 오류), “angle-bracket text (…) survives in body, comments, search and the organized view; real HTML still becomes text; tags nested 60,000 deep do not stall the page; nothing runs or loads”(괄호 안은 시험이 넣는 꺾쇠 글의 예) |
| AC-04 (해당 없음 · 2026-12-16 API 삭제) | INVALID_API_KEY, NOT_ADMIN, NOT_PAYING_USER 모의 응답을 각각 사용한다. | 공급자 코드를 구분하고 엉뚱한 원인으로 안내하지 않는다. | 해당 없음 |
| AC-05 (해당 없음 · 2026-12-16 API 삭제) | 원격 fetch가 일반 네트워크 오류로 실패하도록 한다. | CORS라고 단정하거나 가짜 게시물을 만들지 않고 대안으로 전환한다. | 해당 없음 |
| AC-06 | 첨부 3개 중 1개를 실패시킨다. | 다른 2개와 본문은 처리되고 미확보 목록에 정확히 1개가 남는다. | `tests/run.cjs` “… attachment 2/3 …”, “manual ambiguous match”, “download ZIP independently decompressed and verified”(`수집결과.json`의 미확보 1). ‘실패’는 올리지 않은 파일로 흉내 낸다 |
| AC-07 | 지원 환경에서 사용자가 폴더를 허용한다. | 새 작업 하위 폴더에만 쓰고 스트림 종료 후 saved가 된다. | 실제 폴더는 수동(NOT_RUN). 아래는 모두 가짜 폴더이고 쓰기 실패는 흉내 낸 것이다. 파일 하나를 쓰는 함수: `tests/run.cjs` “folder mock close then saved”, “folder mock failure”, “directory mock failure recorded”. 저장 묶음 전체: `tests/extras.cjs` “FAKE folder save, all writes ok: green check with the number of files actually closed”, “FAKE folder save, 2 simulated write failures: no green check; says saved/failed counts, the failed paths and where the list is; each path counted once”, “FAKE folder save, 100 simulated failures: first three paths shown, the rest as a count”, “FAKE folder save, failure list itself not written: the message does not point to a list”, “FAKE folder save, only 수집결과.json fails: the manifest left in the folder records the failure (diskConfirmed false), matching the screen”, “FAKE folder save, every write fails: says nothing was saved (no green check, no file count)”. ‘새 하위 폴더 밖에는 쓰지 않는다’를 이름에 밝힌 시험은 재창작 묶음의 “MOCK folder save writes 4 bundle files into a new subfolder only; cancel keeps review state”뿐이다 |
| AC-08 | 폴더 API 없이 ZIP을 받는다. | ZIP이 정상 열리며 앱은 다운로드 시작을 디스크 저장 확인으로 오인하지 않는다. | `tests/run.cjs` “download ZIP independently decompressed and verified”(‘다운로드 시작만 확인’ 안내 포함), “50MiB attachment ZIP roundtrip”; `tests/keep.cjs`(나눠 받기) |
| AC-09 | 폴더 선택을 취소한다. | 현재 정리 자료가 남고 다시 선택/ZIP 경로를 안내한다. | `tests/run.cjs` “folder cancellation mock retains project”(가짜 폴더 선택 취소); `tests/extras.cjs` “FAKE folder picker cancelled: nothing written; the message names the real ZIP button” |

## 안전성과 데이터 정확성

| ID | 조건과 실행 | 기대 결과 | 지키는 시험 |
|---|---|---|---|
| AC-10 (API 키 부분 해당 없음 · 2026-12-16 API 삭제) | 식별 가능한 가상 API 키를 입력하고 저장소·스토리지·내보내기·로그·요청을 조사한다. | 허용 API 출처 외 유출 0건. 페이지 새로고침 후 키 영구 복원 없음. | API 키 부분은 해당 없음. 자료가 남지 않는 것: `tests/run.cjs` “no link/API UI and connect-src limited to same origin”, “browser storage stays empty after import and save”; `tests/offline.cjs` “after importing and saving fictional data: no post text in any cache, no local/session storage, no IndexedDB”; 처음으로 돌아간 뒤 화면 속에 자료가 남지 않는 것은 `tests/layout.cjs` “reset empties the hidden list, detail, roster table and missing list, ‘이 글만 보기’ label, combined documents and file preview”. 저장소에 자료가 올라가지 않았는지는 수동 |
| AC-11 | script/img onerror/위험 링크·경로 탈출 파일명·수식 시작 셀을 넣는다. | 스크립트 실행·외부 자동 요청·출력 경로 탈출·수식 실행 없음. | `tests/run.cjs` “local data requests zero and XSS zero”, “path ../x” 등 경로 넷, “reserved NFC”, “csv formula”, “zip traversal”, “ZIP symlink rejected”; `tests/keep.cjs` “values from a work file are shown as text only; no script runs and no object pollution”; `tests/safe.cjs` “angle-bracket text … real HTML still becomes text; tags nested 60,000 deep do not stall the page; nothing runs or loads”(AC-03에 적은 시험. 512겹보다 깊은 태그를 빼도 글자가 남고 아무것도 실행되지 않는 것도 여기서 본다), “safe names: cut first then strip trailing spaces and dots, long file names keep their extension, hidden direction and zero-width characters are removed (unit and real ZIP)”, “attachment ZIP names without the UTF-8 flag: CP949 and unflagged UTF-8 names link automatically, the EUC-KR reading is shown (also when reopening a work file with the ZIP and when merging several boards), links saved by the previous version with byte-per-letter names come back, different names are not called duplicates, real duplicates and unsafe paths are still refused”; `tests/unit/security.test.mjs`(`safeName`·`validPath`·`csv`의 기본 규칙을 브라우저 없이) |
| AC-12 | 실제 해제 용량이 예산을 초과하는 ZIP을 넣는다. | 선언된 크기만 믿지 않고 실제 바이트 기준으로 중단한다. | `tests/run.cjs` “actual unzip byte budget”, “malformed ZIP rejected”; `tests/safe.cjs` “size and ZIP limits explain the limit and the next step; raw errors are wrapped”, “a 20KB-or-smaller XLSX that claims the range A1:XFD3000 imports in … a cell address outside the Excel grid (row 1,048,577 · 120,000,000 · 300,000,000, column 16,385) is refused at once in plain words; content really spread over 403 rows × 16,384 columns is refused in plain words …”(시트에 적힌 범위가 아니라 실제 칸 수로 세고, 엑셀 범위 밖의 칸 주소는 줄 목록을 만들기 전에 거절한다) |
| AC-13 | 동일 파일명 첨부가 여러 개 존재하도록 한다. | 임의 매칭·덮어쓰기 없이 ambiguous로 남고 사용자가 확인한다. | `tests/run.cjs` “… 100 posts, missing fields, attachment 2/3, ambiguous, hyperlink”, “manual ambiguous match”; `tests/fixes.cjs` “linked attachment can be unlinked and relinked; sizes human-readable” |
| AC-14 | 원본 전체가 아닌 일부 게시물 내보내기 자료를 넣는다. | ‘내보내기 파일 기준’ 범위만 표시하고 전체 보드 완료라고 하지 않는다. | 일부. ‘내보내기 파일 기준’ 줄이 인쇄·워드 문서에 들어가는 것은 `tests/ux2.cjs` “print document holds selected posts only and is the sole print content”와 `tests/word.cjs`가 본다. ‘전체 보드 완료’라는 말이 어디에도 없는지를 보는 시험은 없음(수동) |
| AC-15 | 날짜/제목 누락, 취소선, 변경하면 안 되는 숫자를 넣는다. | 원문은 유지하고 사본에서만 문단 정리. 없는 날짜·성과를 생성하지 않는다. | `tests/run.cjs` “… 100 posts, missing fields …”(‘숫자 123 유지’, 없는 값은 ‘원본에 정보 없음’); `tests/more.cjs` “editing changes only the organised text, survives JSON reopen, and can be reverted”; 날짜를 지어내지 않는 것은 `tests/fixes.cjs` “XLSX date cells read as yyyy-mm-dd (time only when the cell has one), also when shown as dd/mm/yyyy or m/d/yyyy; text dates stay as written; a time-only cell is not given a date”, “date order reads ‘2026. 10. 20. 오후 3:21:00’ and ‘2026년 9월 18일’; unreadable dates are reported instead of pretending the order changed”; 빈 글을 말없이 빼지 않는 것은 `tests/keep.cjs` “a post whose mapped columns are all empty survives: the work file reopens with its checks on the right posts, and 원문데이터.json keeps every post and its number”; 취소선은 `tests/t03.cjs`가 재창작 준비 안에서만 본다(`[삭제 표시: …]`) |
| AC-16 | 핵심 문장 발췌를 실행한다. | 원문에 존재하는 문장만 나오며 원문 위치·ID와 순서를 확인할 수 있다. | `tests/t03.cjs` “AC-16 excerpts are verbatim source sentences in order with positions; short post untouched” |
| AC-17 | 개인정보 검토 후 재창작 묶음을 생성한다. | 검토한 텍스트만 포함하고 원본 이미지·실명 매핑표·API 키가 자동 포함되지 않는다. | `tests/t03.cjs` “AC-17 bundle holds only reviewed text: no attachments, authors, links, names or unreviewed posts”; `tests/extras.cjs` “MOCK folder save writes 4 bundle files into a new subfolder only; cancel keeps review state”(가짜 폴더) |
| AC-18 | 앱 자산을 로드한 뒤 로컬 가져오기·정리·출력을 실행한다. | 자료 처리용 원격 요청 0건이며 외부 이미지도 자동 로딩하지 않는다. | `tests/run.cjs` “local data requests zero and XSS zero”, “standalone read HTML offline and no remote resource requests”; `tests/design.cjs`·`extras.cjs`·`fixes.cjs`·`keep.cjs`·`layout.cjs`·`offline.cjs`·`t03.cjs`·`ux2.cjs`의 “zero page errors and zero external requests”, `tests/more.cjs` “no page errors and no requests outside the local origin”, `tests/structure.cjs` “zero page errors, zero failed file loads and zero external requests”; `tests/roster.cjs`·`book.cjs`·`folio.cjs`·`word.cjs`·`boards.cjs`·`browsers.cjs`는 같은 확인(다른 출처로 나간 요청 0건)을 다른 이름의 시험 안에서 하고, `tests/safe.cjs`는 꺾쇠 글 시험(“… nothing runs or loads”) 안에서만 이 확인을 한다(묶음 전체를 보는 확인은 없다); `tests/offline.cjs`(브라우저의 오프라인 흉내) |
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
| CSV 시간대 불명확 | `tests/boards.cjs` “dates: Korean ‘2026. 10. 20. 오후 3:21:00’ and ‘2026년 10월 20일’ are read like the ISO forms (same month, right order within a day); ‘2026-10-20, 15:21’ and UTC/GMT/KST zones keep their time; two-digit years and bare numbers are not guessed”(시간대가 적힌 시각은 그 시간대로, 적히지 않은 시각은 적힌 그대로 읽는다); `tests/unit/boards.test.mjs` “readDate: 아주 긴 날짜 칸 하나가 계산을 붙잡지 않는다(시간이 길이의 제곱으로 늘지 않는다)”(시각 표기 11가지가 같은 값으로 읽히는지도 함께 본다). `09:00-10:00` 같은 시간 범위가 시간대로 읽히는 한계를 지키는 시험은 없음. 작성일을 적힌 글자 그대로 보여 주는지는 `tests/more.cjs`·`tests/ux2.cjs`가 날짜 글자로 확인한다 |
| 새로고침 후 저장 위치 재선택 | 없음. 폴더 위치를 브라우저에 남기지 않는 것은 `tests/offline.cjs`(저장소·IndexedDB 비어 있음)가 지킨다. 실제 새로고침 뒤의 폴더 선택은 수동 |
| 로그인 HTML을 반환하는 다운로드 링크, 만료된 서명 URL, 미확정 Content-Length, 다운로드 도중 취소 | 해당 없음(2026-12-16 삭제). 앱이 원격 파일을 내려받지 않는다 |
| 비공개·관리자 권한 없는 보드, 예약·검토 대기 게시물 | 해당 없음(2026-12-16 삭제). 앱이 보드에 접속하지 않는다 |
| 열 설정 다시 적용·인코딩 바꾸기 | `tests/fixes.cjs` “re-applying columns or changing the encoding keeps name hiding, order, comments, shown fields and the save name; a dropped comments column is reported”, “a failed re-read with the wrong encoding keeps the table, restores the previous choice and leaves the mapping button usable” |
| 끌어다 놓기 | `tests/fixes.cjs` “drag and drop follows the file picker: no body column → stay on the column step (synthetic drop event); the missing-column note names 본문”(만들어 낸 drop 이벤트. 실제 마우스 끌기는 아님) |
| 복사가 막힌 브라우저 | `tests/more.cjs` “clipboard API refused (simulated) but the fallback copies: 'copied' only because the fallback reported success”, “both copy paths blocked (simulated): says it could not copy, never 'copied'; opens a box with the same text selected for manual copy; closing returns focus to the pressed button and Esc on a phone keeps the post open”(복사 실패는 흉내) |
| ‘작성자’ 표시 끔과 이름 가리기의 범위, 저장할 글에 작성자가 없을 때의 공유 전 안내 | `tests/extras.cjs` “author display off is scoped to the collections: summary, notice and 읽어주세요 say the list CSV and JSON keep names unless anonymised”(체크한 글에 작성자가 하나도 없으면 ‘작성자 이름이 그대로’라고 하지 않는 것도 이 시험 안에서 본다) |
| 명단의 번호·학년·반 표기 | `tests/roster.cjs` “student numbers of 4–6 digits (20301 김하늘, 2314 박초록) and ‘3반 4번 김하늘’ give the right names and match their posts; earlier formats still read the same”, “a family name 반 after the number (1 반기문, 12 반하늘, 1반기문) keeps its number and full name; ‘3반 반기문’ and spaced ‘3 반 4번’ still read as class labels”; ‘번’으로 시작하는 이름(`1 번개`)은 `tests/unit/roster.test.mjs` “parseRoster: 앞의 번호는 번호로 떼고 이름만 남긴다”가 본다. 입력 칸의 설명 글(‘앞에 번호나 학번, ‘3반 4번’을 붙여도 됩니다’)은 `tests/roster.cjs` “on screen: 9 students from a pasted sheet, who submitted, who did not, and two same-name students marked 'check' instead of guessed” 안에서 본다 |
| 휴대폰 사진이 든 문집·학생별 묶음 | `tests/book.cjs` “a phone photo (3000×2000) goes into the print book re-drawn at 1600px without camera data, with a progress line, and is opened once for print and Word together; the temporary address is released after printing”; `tests/folio.cjs` “phone photos: print and per-student files carry re-drawn pictures (long side 1600px, no camera data, originals only in 첨부 and said so); …”, “size limit: a bundle whose pages alone would fit (54 students sharing one rough picture) is refused before any Word file is built because the Word share is counted; …”(가상 사진, 헤드리스 Chromium) |
| 키보드·고대비·움직임 줄이기 | `tests/design.cjs` “number cards announce the chosen filter with aria-pressed, not colour alone”, “forced-colors mode: the active number card and the active view button get an inner frame, and keyboard focus on them still shows the usual focus outline”, “footer notes reach 4.5:1 on the real background …”; `tests/layout.cjs`(넓은 화면의 상세 포커스 이동과 돌아오기, 움직임 줄이기, 처리 중 잠금). 모두 브라우저의 흉내 기능이며 화면 낭독기·실제 고대비 모드는 아래 표에 있다 |
| 마우스를 올린 버튼의 글자, 학생 줄 끝 버튼의 포커스 테두리 | `tests/design.cjs` “mouse over: all … kinds of buttons on the result screen keep readable text (4.5:1 or more), including the underlined text buttons and the view buttons; the focus outline of the last button in a student row is not cut off”(헤드리스 Chromium에서 잰 값. 넘치는 부분을 잘라 내는 다른 상자의 포커스 테두리는 보지 않는다) |
| 휴대폰에서 ‘수업 도구’ 버튼과 ‘더 보기’ 버튼, 학번이 긴 명단 표 | `tests/layout.cjs` “phone 390/320px with 260 posts: the floating ‘수업 도구’ button steps aside while it would cover ‘다음 60개 더 보기 (남은 글 60개)’; tapping the right end of that button shows the remaining posts”, “phone 320/360/390px roster table: 4- and 5-letter names stay on one line (was ‘남궁하/늘빛’), longer names wrap instead of pushing ‘글 보기’ off the table, ‘글 보기’ stays on one line, no overflow — also with 5- and 6-digit student numbers”(브라우저의 화면 폭 흉내, 가상 글 260편) |
| 이전 버전이 저장한 이어하기 파일의 첨부 연결 | `tests/safe.cjs` “attachment ZIP names without the UTF-8 flag: … links saved by the previous version with byte-per-letter names come back, …”(AC-11에 적은 시험. 이어하기 파일은 시험이 옛 표기로 고쳐 만든 것이다); `tests/unit/export.test.mjs` “restoreLinks: 이전 버전이 깨진 글자로 적어 둔 ZIP 안 이름도 같은 파일이면 다시 잇는다(이름과 크기가 모두 맞을 때만)”, “zipEntryName·zipNameNote: UTF-8 표시가 없는 ZIP 이름은 UTF-8 → EUC-KR 순으로 읽고, 그렇게 읽은 수를 알린다” |
| 인쇄·워드 문서의 첨부 이름 | `tests/folio.cjs` “phone photos: … names come from the uploaded file; …”(포트폴리오와, 같은 자료의 보통 인쇄·글모음 뼈대가 같은 규칙으로 적는지. 주소의 `%`·`?token=` 꼬리가 문서에 나오지 않는 것 포함) |
| 문서의 깨진 링크, CI 목록에서 빠진 시험, CI의 버전 검사와 시험 반복문 | `tests/structure.cjs` “all … relative links in the … tracked Markdown files point at existing files”, “CI runs all … browser suites under tests/ and the … unit test files (before Playwright is installed); the version check is a separate job”; `tests/unit/tools.test.mjs` “CI의 버전 올림 단계: 풀 리퀘스트는 합친 커밋의 첫째 부모(합칠 때의 main 끝)와 견준다(임시 git 저장소)”, “CI의 브라우저 시험 단계: 한 묶음이 실패해도 나머지를 끝까지 돌리고, 실패한 묶음 이름을 알리며 실패로 끝난다”(워크플로 파일에서 명령을 꺼내 임시 git 저장소와 가짜 묶음으로 돌린 것이며 GitHub에서 돌린 것이 아니다) |
| 기존 manifest와 파일 불일치 | 해당 없음. manifest를 읽어 이어 가는 기능은 만들지 않았다. 대신하는 ‘작업 이어하기 파일’은 `tests/keep.cjs` “tampered or newer work files are refused with a plain Korean message”가 지킨다 |

## 출시 구분

- 지금 출시 상태는 ‘로컬 정리 기능 제공’ 하나다. 가상 자료로 한 자동 시험과 실제 환경에서의 확인을 구분하고, 확인하지 못한 것은 아래 표에 둔다.
- 개인정보 유출, 원문 손상, 실제 실패의 성공 처리, 사용자 파일 덮어쓰기 오류는 출시 차단 항목이다.
- 해당 없음(2026-12-16 삭제): ‘로컬 처리 검수와 실제 API 연동 검수를 구분한다’, ‘AC-19 미실행 상태에서는 링크 자동 수집 검증 완료라고 표시하지 않는다’, 출시 차단 항목 가운데 ‘키 유출’. 링크/API 수집과 API 키 입력이 앱에 없다. 다시 만들면 이 줄들을 되살린다.

## 확인하지 못한 것 (NOT_RUN · UNVERIFIED)

자동 시험은 가상 자료와 헤드리스 브라우저로 한다. 아래는 시험하지 못했거나 시험으로 대신할 수 없는 것이다. 확인하면 날짜·환경·결과를 `docs/ACCEPTANCE_LOG.md`에 적고 여기서 지운다.

| 구분 | 확인하지 못한 것 | 지금까지 대신 본 것 |
|---|---|---|
| 실제 자료 | 실제 패들렛 내보내기 파일의 열 이름(제목 줄)·날짜 형식(날짜 칸인지 글자인지)·본문이 HTML로 오는지·댓글 시트. 실제 엑셀이 저장한 XLSX | 가상 CSV/XLSX(시험 코드가 만든 파일) |
| 첨부 ZIP | 윈도우 탐색기·맥 등 실제 압축 프로그램이 만든 ZIP의 파일 이름(UTF-8 표시 유무, CP949) | 시험 코드가 만든 CP949 이름·표시 없는 UTF-8 이름의 ZIP |
| 실기기 | 아이폰·아이패드·안드로이드에서의 터치, 홈 화면에 설치한 앱, 아이폰 사파리의 앱 파일 보관 기간, 사진이 많은 자료의 속도·메모리(메모리가 적은 크롬북·태블릿 포함), 휴대폰에서 ‘수업 도구’ 버튼의 자리와 명단 표 | 브라우저의 터치·화면 폭 흉내(320~1080px), 가상 3,000건 속도(PC), 가상 사진으로 잰 PC의 시간과 파일 크기 |
| 좁은 명단 표 | 320px 휴대폰에서 여섯 자리 학번을 쓴 제출 현황 표가 실제 기기의 글꼴로도 옆으로 넘치지 않는지. 헤드리스 Chromium에서는 남는 폭이 0px이라 글꼴이 조금만 넓어도 옆으로 밀어야 볼 수 있다(표를 감싼 상자는 옆으로 밀 수 있어 막히지는 않는다). 이때 설명이 붙은 상태 칸은 여섯 줄로 눌린다 | `tests/layout.cjs`의 320·360·390px 명단 표(번호 한두 자리·다섯 자리·여섯 자리, 헤드리스 Chromium의 글꼴) |
| 포커스 테두리 | 넘치는 부분을 잘라 내는 다른 상자(예: 제출 현황 표를 감싼 상자)에서 줄 끝 버튼의 키보드 포커스 테두리가 잘리지 않는지 | 학생별 포트폴리오의 학생 목록만 고치고 시험했다(`tests/design.cjs`) |
| 사진 어림 | 학생별 묶음의 크기를 그림 열 장으로 미리 어림하는 방식이 실제 학급 사진에도 맞는지(될 묶음을 잘못 거절하지 않는지) | 가상 사진으로 만든 경우들(`tests/folio.cjs`) |
| 실제 브라우저 | 사파리·삼성 인터넷·파이어폭스 제품에서의 동작, 쪽 나눔·쪽 번호·그림 다시 그리기 | 2026-12-18부터 Playwright의 Firefox·WebKit(리눅스 빌드)으로 주요 경로만 확인. 실제 제품·기기는 아님 |
| 다른 엔진 | 버전 2026.12.24에서 더한 동작(ZIP 이름을 EUC-KR로 읽기, 날짜 읽기, 인쇄·글모음의 그림 다시 그리기, 학생 줄 버튼의 포커스, 상세 포커스 이동, 휴대폰·태블릿 배치, 고대비 표시, 마우스를 올린 버튼의 바탕, 깊게 겹친 태그를 읽는 시간)의 Firefox·WebKit 동작. 좁은 표 칸의 최대 폭과 바로 옮기기는 엔진에 따라 다를 수 있다 | Chromium에서만 시험. Firefox·WebKit은 `tests/browsers.cjs`의 주요 경로뿐이다(이 버전은 CI에서 Firefox 155.0·WebKit 26.6 각 9 PASS. Playwright의 리눅스 빌드이며 실제 제품이 아니다) |
| 인쇄 | 실제 인쇄 창과 프린터 출력, 휴대폰에서의 인쇄 | 헤드리스 Chromium이 만든 PDF의 쪽 수와 눈으로 본 쪽 모양 |
| 워드 문서 | MS 워드(윈도우·맥·모바일·웹)에서 열고 고치기, 한글(한컴오피스)·구글 문서에서의 모양, 맑은 고딕이 없는 기기의 글꼴 | OOXML 스키마 검사, LibreOffice로 바꾼 PDF를 눈으로 확인 |
| 저장 | 실제 OS 폴더 선택 창과 디스크 쓰기, 실제로 쓰기가 실패하는 경우(권한 없음·디스크 가득 참), 내려받은 파일의 실제 이름(한글 이름)과 저장 위치 | 가짜 폴더와 흉내 낸 쓰기 실패, ‘다운로드 시작’과 받은 바이트 |
| 복사 | 복사가 막히는 실제 기기·인앱 브라우저에서 ‘복사하지 못했습니다’ 창으로 직접 복사하기(아이폰 사파리의 전체 선택 포함), 누를 때 버튼에 포커스를 주지 않는 브라우저(맥 사파리)에서 창을 닫은 뒤의 포커스 | 복사 실패를 흉내 낸 Chromium 시험 |
| 조작 | 실제 끌어다 놓기, 화면 낭독기 실사용(접근성 인증 아님), 윈도우 고대비 모드, OS의 ‘움직임 줄이기’ 설정 | 만들어 낸 drop 이벤트, 이름표·제목 단계·키보드 점검, 브라우저의 forced-colors·reduced-motion 흉내 |
| 오프라인 | 실제 인터넷 끊김 | 브라우저의 오프라인 흉내 |
| 배포 | 다음 버전의 공개 Pages 동작(배포 전에는 NOT_RUN) | 병합·배포 뒤 `node tests/pages.cjs`로 확인한다(버전 2026.12.24는 2026-12-25 UTC에 4 PASS). 이 시험은 공개 주소의 버전이 저장소의 버전과 같아야 통과한다(버전별 결과는 README 시험 표) |
| CI | 고친 `.github/workflows/tests.yml` 가운데 같은 PR의 앞선 실행 취소(NOT_RUN: PR 20에서는 앞선 실행이 끝난 뒤에 새 커밋을 올렸다)와, GitHub가 PR 정보에 적어 주는 base 커밋(`pull_request.base.sha`)이 `main`이 앞으로 간 뒤에도 옛 값으로 남는지(UNVERIFIED. 그럴 수 있다고 보고 `HEAD^1`과 견주게 했다. PR 20에서는 그 사이 `main`이 움직이지 않아 둘이 같은 커밋이었다) | 나머지는 PR 20과 병합 뒤 `main`에서 실제로 돌았다: 따로 도는 `version` 작업, PR에서 합친 커밋의 첫째 부모(`HEAD^1`)와 견주기, `main` 푸시에서 직전 커밋과 견주기, 계산 시험, 실패한 묶음 뒤에도 끝까지 도는 시험 반복문. `tests/unit/tools.test.mjs`는 워크플로의 명령을 꺼내 임시 git 저장소에서 돌린다 |
| 속도 | 기준 PC를 정해 잰 가져오기·저장 시간(PRD 16장의 목표), 기기별로 다룰 수 있는 자료 크기 | `tests/run.cjs`가 가상 100건·약 50MiB 자료의 가져오기 시간을 출력만 한다(합격 기준 아님, 기록한 수치 없음) |
| 새로고침 | 자료를 올린 채 새로고침·탭 닫기를 할 때 브라우저의 이탈 안내가 실제로 뜨는지 | 없음(자동 시험 없음) |
| 공개 자료 | 저장소·배포 대상에 실제 사용자 자료가 없는지 | 시험 자료는 시험 파일이 만드는 가상 자료다. 저장소 전체를 훑는 자동 검사는 없다(수동) |
| 저장소 설정 | `main` 보호 규칙(시험을 통과해야 병합, 최신 base 필수)이 지금 어떻게 되어 있는지. `browser-tests`를 필수 검사로 걸어 두었다면 새 작업 `version`도 필수 검사에 넣어야 버전을 올리지 않은 PR이 병합되지 않는다. 두 PR이 같은 버전 번호를 고른 경우, 둘째 PR의 검사가 첫째 병합 뒤에 다시 돌면 `version`에서 걸리지만 다시 돌지 않은 채 병합되면 병합 뒤 `main` 푸시의 검사에서야 걸린다(‘최신 base 필수’ 없이는 병합 전에 막지 못한다) | 저장소 Settings → Branches에서 직접 해야 한다(저장소 주인) |

## 검수 기록

날짜별 검수 결과는 [`docs/ACCEPTANCE_LOG.md`](docs/ACCEPTANCE_LOG.md)에 최신순으로 적는다. 그 기록의 시험 개수·화면 설명은 작성 당시 기준이다.
