// ‘모아보기’ 문서와 저장될 파일 미리 보기. 열려 있을 때만 만들고, 복사·저장은 누르는 순간에 새로 만든다.
import { documents, finalize } from "./export.js?v=2026.12.18-9";
import { sizeLabel } from "./security.js?v=2026.12.18-9";
import { LIMITS } from "./config.js?v=2026.12.18-9";
import { refreshRewritePrep } from "./rewrite-ui.js?v=2026.12.18-9";
import { S } from "./ui-state.js?v=2026.12.18-9";
import { $, text, node, formatBytes, copyTextWithFeedback } from "./ui-dom.js?v=2026.12.18-9";
import { orderedPosts, options } from "./ui-view.js?v=2026.12.18-9";
import { clearSplit } from "./ui-save.js?v=2026.12.18-9";
import { refreshBook } from "./ui-book.js?v=2026.12.18-9";
import { refreshFolio } from "./ui-folio.js?v=2026.12.18-9";
import { refreshBoards } from "./ui-boards.js?v=2026.12.18-9";

// docsDirty: ‘모아보기’의 글이 지금 선택·옵션과 맞지 않는다. zipDirty: 파일 미리 보기가 맞지 않는다.
let docsDirty = true,
  zipDirty = true;
// 체크·옵션을 잇달아 바꿀 때 바뀔 때마다 전체 문서를 다시 만들지 않도록 잠깐 모았다가 한 번만 만든다.
const DOCS_DELAY = 250;
let docsTimer = 0;
// 처음으로 돌아갈 때: 다음 자료에서 문서를 새로 만들게 하고, 숨겨진 미리 보기에 남은 파일 이름(작성자 이름이 들어갈 수 있다)을 지운다.
export function forgetDocs() {
  docsDirty = true;
  zipDirty = true;
  clearTimeout(docsTimer);
  docsTimer = 0;
  text("zipPreviewSummary", "");
  $("zipPreviewFolders").replaceChildren();
  text("zipPreviewList", "");
}

// 전체 원문 / 전체 정리본 원클릭 복사 버튼
if ($("quickCopyAll")) {
  $("quickCopyAll").addEventListener("click", () => {
    ensureDocs();
    copyTextWithFeedback(
      $("organized")?.textContent || "",
      $("quickCopyAll"),
      "📋 전체 글 한 번에 복사",
    );
  });
}
if ($("copyAllOriginal")) {
  $("copyAllOriginal").addEventListener("click", () => {
    ensureDocs();
    copyTextWithFeedback(
      $("original")?.textContent || "",
      $("copyAllOriginal"),
      "📋 전체 원문 복사",
    );
  });
}
if ($("copyAllOrganized")) {
  $("copyAllOrganized").addEventListener("click", () => {
    ensureDocs();
    copyTextWithFeedback(
      $("organized")?.textContent || "",
      $("copyAllOrganized"),
      "📋 전체 정리본 복사",
    );
  });
}

// ‘모아보기’와 ZIP 미리보기는 열려 있을 때만 다시 만든다. 복사·저장은 누르는 순간에 새로 만든다.
// viewOnly: 검색·필터처럼 보기만 바꾼 경우. 저장 문서는 그대로이므로 문서·미리 보기를 다시 만들지 않고,
// 만들어 둔 나눠 받기 목록도 그대로 둔다.
export function markDocsDirty(viewOnly = false) {
  if (!viewOnly) {
    docsDirty = true;
    zipDirty = true;
    // 선택·옵션·연결이 바뀌면 만들어 둔 나눠 받기 목록은 맞지 않으므로 지운다.
    clearSplit(true);
    // 펼쳐 둔 문서는 그 자리에서 만들지 않는다(글이 많으면 체크 하나마다 화면이 멈춘다). 잠깐 뒤에 한 번만 만든다.
    clearTimeout(docsTimer);
    docsTimer = $("organizeDrawer").open || $("zipPreview").open ? setTimeout(flushDocs, DOCS_DELAY) : 0;
  }
  refreshRewritePrep();
  refreshBook();
  refreshFolio();
  refreshBoards();
}
// 미뤄 둔 다시 만들기를 지금 한다. 펼쳐져 있는 것만 만든다.
// 전체 복사 버튼은 누르는 순간 ensureDocs()로 직접 새로 만들고, 저장·인쇄는 화면의 글을 읽지 않고 따로 만든다.
function flushDocs() {
  clearTimeout(docsTimer);
  docsTimer = 0;
  if (!S.project) return;
  if ($("organizeDrawer").open) ensureDocs();
  if ($("zipPreview").open && zipDirty) renderZipPreview();
}
// 글을 직접 긁어 복사하려고 문서 위에 손이나 포커스를 올리면 기다리지 않고 바로 맞춘다.
for (const id of ["organizeDrawer", "zipPreview"])
  for (const type of ["pointerdown", "focusin"])
    $(id).addEventListener(type, () => {
      if (docsTimer) flushDocs();
    });
function refreshDocs() {
  if (!S.project) return;
  const selected = orderedPosts($("sortOrder").value).filter(
    (x) => x.selected,
  );
  text(
    "original",
    selected.map((p) => `[${p.id}]\n${p.bodyOriginal}`).join("\n\n"),
  );
  const docs = documents(S.project, S.assets, options());
  text(
    "organized",
    new TextDecoder().decode(docs.get("02_줄글정리/전체_글모음.txt")),
  );
  docsDirty = false;
}
function ensureDocs() {
  if (docsDirty) refreshDocs();
}
$("organizeDrawer").addEventListener("toggle", () => {
  if ($("organizeDrawer").open) ensureDocs();
});

// 저장 전에 ZIP·폴더에 들어갈 파일을 보여 준다. 실제 저장과 같은 함수로 목록을 만든다.
function renderZipPreview(docs) {
  if (!S.project) return;
  const files = docs || documents(S.project, S.assets, options());
  finalize(S.project, S.assets, files, [], "zip");
  zipDirty = false;
  const folders = new Map();
  let bytes = 0;
  for (const [path, b] of files) {
    const top = path.split("/")[0];
    folders.set(top, (folders.get(top) || 0) + 1);
    bytes += b.length;
  }
  text(
    "zipPreviewSummary",
    `체크한 게시물 기준 · 파일 ${files.size}개 · 약 ${formatBytes(bytes)} (압축 전). 저장 전 예상 목록이며 실제 저장 결과는 저장 후 안내와 manifest에서 확인하세요.` +
      (bytes > LIMITS.zip
        ? ` ZIP 하나(${sizeLabel(LIMITS.zip)}까지)를 넘으므로 ZIP으로 받을 때는 여러 개로 나눠 받게 됩니다.`
        : ""),
  );
  $("zipPreviewFolders").replaceChildren(
    ...[...folders]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => node("li", `${name} · 파일 ${count}개`)),
  );
  const paths = [...files.keys()].sort();
  text(
    "zipPreviewList",
    paths.slice(0, 300).join("\n") +
      (paths.length > 300 ? `\n… 외 ${paths.length - 300}개` : ""),
  );
}
$("zipPreview").addEventListener("toggle", () => {
  if ($("zipPreview").open) renderZipPreview();
});
