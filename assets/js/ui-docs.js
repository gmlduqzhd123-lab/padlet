// ‘모아보기’ 문서와 저장될 파일 미리 보기. 열려 있을 때만 만들고, 복사·저장은 누르는 순간에 새로 만든다.
import { documents, finalize } from "./export.js?v=2026.12.18-7";
import { sizeLabel } from "./security.js?v=2026.12.18-7";
import { LIMITS } from "./config.js?v=2026.12.18-7";
import { refreshRewritePrep } from "./rewrite-ui.js?v=2026.12.18-7";
import { S } from "./ui-state.js?v=2026.12.18-7";
import { $, text, node, formatBytes, copyTextWithFeedback } from "./ui-dom.js?v=2026.12.18-7";
import { orderedPosts, options } from "./ui-view.js?v=2026.12.18-7";
import { clearSplit } from "./ui-save.js?v=2026.12.18-7";
import { refreshBook } from "./ui-book.js?v=2026.12.18-7";
import { refreshFolio } from "./ui-folio.js?v=2026.12.18-7";
import { refreshBoards } from "./ui-boards.js?v=2026.12.18-7";

let docsDirty = true;
// 처음으로 돌아갈 때: 다음 자료에서 문서를 새로 만들게 한다.
export function forgetDocs() {
  docsDirty = true;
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
// keepSplit: 검색·필터처럼 보기만 바꾼 경우에는 만들어 둔 나눠 받기 목록을 그대로 둔다.
export function markDocsDirty(keepSplit = false) {
  docsDirty = true;
  // 선택·옵션·연결이 바뀌면 만들어 둔 나눠 받기 목록은 맞지 않으므로 지운다(검색·필터처럼 보기만 바꿀 때는 둔다).
  if (!keepSplit) clearSplit(true);
  if ($("organizeDrawer").open) refreshDocs();
  if ($("zipPreview").open) renderZipPreview();
  refreshRewritePrep();
  refreshBook();
  refreshFolio();
  refreshBoards();
}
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
