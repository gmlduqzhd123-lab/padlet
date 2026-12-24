// 글 한 건의 상세: 정리본·원문 보기, 정리본 고치기, 첨부 미리보기와 수동 연결.
import { safeUrl, utf8, organize } from "./security.js?v=2026.12.18-9";
import { LIMITS } from "./config.js?v=2026.12.18-9";
import { S } from "./ui-state.js?v=2026.12.18-9";
import {
  $,
  text,
  node,
  narrowLayout,
  formatBytes,
  copyTextWithFeedback,
} from "./ui-dom.js?v=2026.12.18-9";
import { formatPostOrganized } from "./ui-view.js?v=2026.12.18-9";
import { render } from "./ui-list.js?v=2026.12.18-9";
import { markDocsDirty } from "./ui-docs.js?v=2026.12.18-9";

let detailViewMode = "organized";
// 상세에 띄운 첨부 이미지의 임시 주소. 다시 그릴 때마다 풀어 준다.
let detailBlobUrls = [];

export function clearDetailBlobs() {
  for (const u of detailBlobUrls) {
    try {
      URL.revokeObjectURL(u);
    } catch {}
  }
  detailBlobUrls = [];
}

// 정리본을 고치는 중에 다른 곳으로 넘어가면 입력이 사라지므로 한 번 묻는다.
export function discardEditOk() {
  if (!S.editingPostId) return true;
  const ta = $("detail").querySelector(".organized-editor textarea");
  const p = S.project?.posts.find((x) => x.id === S.editingPostId);
  if (
    ta &&
    p &&
    ta.value !== (p.bodyOrganized || "") &&
    !window.confirm("고치던 내용을 적용하지 않고 넘어갈까요?")
  )
    return false;
  S.editingPostId = null;
  return true;
}

// 지금 열려 있는 글의 목록 쪽 제목 버튼.
function activePostButton() {
  return [...$("posts").children]
    .find((item) => item.dataset.postId === S.active)
    ?.querySelector("button");
}

export function closeDetail(restoreFocus) {
  if (restoreFocus && !discardEditOk()) return;
  const wasOpen = S.detailOpen;
  S.detailOpen = false;
  $("detail").classList.remove("open");
  document.body.classList.remove("detail-open");
  if (restoreFocus && wasOpen) activePostButton()?.focus();
}

// 글을 열었을 때 포커스를 상세로 옮긴다.
// 좁은 화면에서는 상세가 전체 화면으로 열리므로 닫기 버튼(‘← 목록으로’)으로 옮긴다.
// 넓은 화면(목록과 상세가 나란함)에서는 상세 상자 자체가 포커스를 받고(tabindex -1, 이름은 글 제목), 다음 Tab이 상세 안의 첫 버튼으로 이어진다.
// 뒤에 남은 글 수십 편을 Tab으로 지나지 않고도 바로 상세의 버튼에 닿는다.
// byPointer: 마우스·손가락으로 눌렀을 때는 화면을 움직이지 않는다. 키보드로 열었을 때는 상세가 화면 밖이면 보이게 옮기고,
// 열었던 글로 돌아가는 ‘← 목록으로’ 버튼도 보여 준다(list-detail.css의 #detail.by-keys).
export function focusDetail(byPointer) {
  const wide = !narrowLayout();
  $("detail").classList.toggle("by-keys", wide && !byPointer);
  if (wide) $("detail").focus({ preventScroll: byPointer });
  else $("detail").querySelector(".detail-back")?.focus();
}

// 넓은 화면에서 상세를 두고 목록으로 돌아간다: 열었던 글의 제목 버튼으로 포커스만 옮긴다.
// 상세는 옆에 그대로 있고 고치던 글도 지우지 않는다. 그 글이 지금 목록에 없으면(필터로 빠짐) 목록 제목으로 간다.
function backToList() {
  (activePostButton() || $("materialsTitle")).focus();
}

// 처리 중(S.busy)에 목록·상세가 다시 그려지면 새로 만든 조작부가 풀린 채로 나온다. 같은 방식으로 다시 잠근다.
// setBusy(false)가 wasDisabled 기록을 보고 원래대로 풀어 준다.
export function lockWhileBusy(container) {
  if (!S.busy) return;
  for (const control of container.querySelectorAll("input, button, select, textarea")) {
    if (control.dataset.wasDisabled === undefined) control.dataset.wasDisabled = String(control.disabled);
    control.disabled = true;
  }
}

// 처음으로 돌아갈 때: 숨겨진 상세에도 이전 자료의 글과 이름이 남지 않게 처음 모습으로 되돌린다.
export function clearDetail() {
  clearDetailBlobs();
  const empty = node("p", "👈 왼쪽에서 게시물을 클릭하면 내용을 볼 수 있습니다.");
  empty.className = "empty-detail";
  $("detail").replaceChildren(empty);
  $("detail").setAttribute("aria-label", "글 상세");
  $("detail").classList.remove("by-keys");
  if ($("imageDialog").open) $("imageDialog").close();
  $("imageDialogImg").alt = "";
  text("imageDialogName", "");
}

// 앱이 그려도 되는 그림 형식. SVG·HTML은 실행될 수 있어 그리지 않는다.
export function getSafeImageMime(pathStr) {
  const lower = String(pathStr || "").toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  return null;
}

export function renderDetail() {
  clearDetailBlobs();
  const p = S.project?.posts.find((x) => x.id === S.active);
  // 고치는 중에 화면이 다시 그려져도(필터·옵션 변경 등) 입력하던 글을 잃지 않게 한다.
  const draft =
    p && S.editingPostId === p.id
      ? $("detail").querySelector(".organized-editor textarea")?.value
      : undefined;
  $("detail").replaceChildren();
  $("detail").classList.toggle("open", S.detailOpen && !!p);
  document.body.classList.toggle("detail-open", S.detailOpen && !!p);
  $("detail").setAttribute("aria-label", p ? `글 상세: ${p.titleOriginal || "[제목 없음]"}` : "글 상세");
  if (!p) return;

  const back = node("button", "← 목록으로");
  back.type = "button";
  back.className = "secondary sm-btn detail-back";
  back.onclick = () => (narrowLayout() ? closeDetail(true) : backToList());
  $("detail").append(back);

  const sectionName =
    S.project.sections.find((s) => s.id === p.sectionId)?.name || "섹션 없음";

  const headBar = node("div");
  headBar.className = "detail-head-bar";
  const badge = node(
    "span",
    `📂 ${sectionName}${p.authorOriginal ? " · ✍️ " + p.authorOriginal : ""}`,
  );
  badge.className = "detail-section-badge";

  // 화면에서는 댓글을 아래에 따로 보여 주므로 본문 칸에는 넣지 않는다. 복사에는 옵션대로 넣는다.
  const bodyText =
    detailViewMode === "organized"
      ? formatPostOrganized(p, false)
      : p.bodyPlain || "[본문 없음]";
  const editing = S.editingPostId === p.id && detailViewMode === "organized";

  const viewSwitch = node("div");
  viewSwitch.className = "detail-view-switch";
  const tabOrg = node("button", "✨ 깔끔한 정리본");
  tabOrg.type = "button";
  tabOrg.className =
    "view-pill" + (detailViewMode === "organized" ? " active" : "");
  tabOrg.dataset.view = "organized";
  tabOrg.setAttribute("aria-pressed", String(detailViewMode === "organized"));
  const tabOrig = node("button", "📄 원문 그대로");
  tabOrig.type = "button";
  tabOrig.className =
    "view-pill" + (detailViewMode === "original" ? " active" : "");
  tabOrig.dataset.view = "original";
  tabOrig.setAttribute("aria-pressed", String(detailViewMode === "original"));
  const copyBtn = node("button", "📋 이 글 복사");
  copyBtn.type = "button";
  copyBtn.className = "view-pill copy-pill";

  const switchView = (mode) => {
    if (mode !== detailViewMode && !discardEditOk()) return;
    detailViewMode = mode;
    renderDetail();
    // 다시 그린 뒤에도 방금 누른 보기 버튼에 포커스를 유지한다.
    $("detail").querySelector(`.view-pill[data-view="${mode}"]`)?.focus();
  };
  tabOrg.onclick = () => switchView("organized");
  tabOrig.onclick = () => switchView("original");
  copyBtn.onclick = () => {
    copyTextWithFeedback(
      detailViewMode === "organized" ? formatPostOrganized(p) : bodyText,
      copyBtn,
      "📋 이 글 복사",
    );
  };
  viewSwitch.append(tabOrg, tabOrig, copyBtn);
  if (detailViewMode === "organized" && !editing) {
    const editBtn = node("button", "✏️ 정리본 고치기");
    editBtn.type = "button";
    editBtn.className = "view-pill edit-pill";
    editBtn.onclick = () => {
      S.editingPostId = p.id;
      renderDetail();
      $("detail").querySelector(".organized-editor textarea")?.focus();
    };
    viewSwitch.append(editBtn);
  }
  headBar.append(badge, viewSwitch);

  const warnP = node("p", p.warnings.join("\n"));
  warnP.className = "detail-warnings";

  $("detail").append(headBar, node("h3", p.titleOriginal || "[제목 없음]"));
  if (p.organizedEdited && detailViewMode === "organized") {
    const edited = node(
      "p",
      "✏️ 직접 고친 정리본입니다. 원문은 ‘원문 그대로’에서 볼 수 있고 바뀌지 않았습니다.",
    );
    edited.className = "edited-note";
    $("detail").append(edited);
  }
  if (editing) {
    // 정리본 본문만 고친다. 제목·작성자·원문은 그대로 둔다.
    const box = node("div");
    box.className = "organized-editor";
    const ta = node("textarea");
    ta.value = draft ?? (p.bodyOrganized || "");
    ta.rows = 12;
    ta.setAttribute("aria-label", "정리본 본문 고치기");
    const help = node(
      "p",
      "여기서 고친 내용은 정리본·글모음·복사·인쇄에만 반영됩니다. 원문은 바뀌지 않으며 01_원문에 그대로 저장됩니다.",
    );
    help.className = "muted";
    const status = node("p");
    status.className = "attach-failure";
    status.setAttribute("aria-live", "polite");
    const actions = node("div");
    actions.className = "action-row";
    const apply = node("button", "고친 내용 적용");
    apply.type = "button";
    apply.className = "primary-btn sm-btn";
    apply.onclick = () => {
      const value = organize(ta.value);
      if (utf8(value).length > LIMITS.post) {
        status.textContent = "본문이 너무 깁니다(1MiB 초과). 줄여 주세요.";
        return;
      }
      p.bodyOrganized = value;
      p.organizedEdited = value !== organize(p.bodyPlain || "");
      S.editingPostId = null;
      renderDetail();
      markDocsDirty();
      $("detail").querySelector(".edit-pill")?.focus();
    };
    const cancel = node("button", "취소");
    cancel.type = "button";
    cancel.className = "secondary sm-btn";
    cancel.onclick = () => {
      S.editingPostId = null;
      renderDetail();
      $("detail").querySelector(".edit-pill")?.focus();
    };
    actions.append(apply, cancel);
    if (p.organizedEdited) {
      const revert = node("button", "처음 정리본으로 되돌리기");
      revert.type = "button";
      revert.className = "secondary sm-btn";
      revert.onclick = () => {
        p.bodyOrganized = organize(p.bodyPlain || "");
        p.organizedEdited = false;
        S.editingPostId = null;
        renderDetail();
        markDocsDirty();
        $("detail").querySelector(".edit-pill")?.focus();
      };
      actions.append(revert);
    }
    box.append(help, ta, status, actions);
    $("detail").append(box);
  } else $("detail").append(node("pre", bodyText));
  $("detail").append(warnP);

  if (p.commentsPlain) {
    const heading = node("h4", "💬 댓글");
    heading.className = "detail-attach-heading";
    const note = node(
      "p",
      "저장·복사·인쇄 문서에는 위의 ‘댓글’을 켰을 때만 들어갑니다.",
    );
    note.className = "muted";
    $("detail").append(heading, node("pre", p.commentsPlain), note);
  }

  if (safeUrl(p.sourceUrl)) {
    const a = node("a", "🔗 패들렛 원문 링크 열기");
    a.className = "detail-source-link";
    a.href = safeUrl(p.sourceUrl);
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    $("detail").append(a);
  }

  const postAttachments = S.project.attachments.filter((x) =>
    x.postIds.includes(p.id),
  );
  if (postAttachments.length) {
    const attachHeading = node(
      "h4",
      `📎 첨부파일 (${postAttachments.length}개)`,
    );
    attachHeading.className = "detail-attach-heading";
    $("detail").append(attachHeading);
  }

  for (const a of postAttachments) {
    const d = node("div");
    d.className = "attachment";
    d.dataset.status = a.assetId
      ? "resolved"
      : a.status === "linked_only"
        ? "linked"
        : "unresolved";

    if (a.assetId) {
      const matchedAsset = S.assets.find((f) => f.id === a.assetId);
      const imgMime =
        matchedAsset && getSafeImageMime(matchedAsset.path || matchedAsset.name);
      if (matchedAsset && imgMime && matchedAsset.bytes?.length) {
        const blobUrl = URL.createObjectURL(
          new Blob([matchedAsset.bytes], { type: imgMime }),
        );
        detailBlobUrls.push(blobUrl);
        const img = node("img");
        img.className = "attach-thumb";
        img.src = blobUrl;
        img.alt = `${matchedAsset.name || a.reference} 미리보기`;
        // 썸네일을 누르면 같은 로컬 이미지를 크게 본다. 원격 이미지는 불러오지 않는다.
        const zoom = node("button");
        zoom.type = "button";
        zoom.className = "attach-thumb-btn";
        zoom.setAttribute(
          "aria-label",
          `${matchedAsset.name || a.reference} 크게 보기`,
        );
        zoom.onclick = () => {
          $("imageDialogImg").src = blobUrl;
          $("imageDialogImg").alt = img.alt;
          text("imageDialogName", matchedAsset.name || a.reference);
          $("imageDialog").showModal();
        };
        zoom.append(img);
        d.append(zoom);
      }
    }

    const statusLabel = a.assetId
      ? `✅ 연결 완료: ${a.reference}`
      : a.status === "linked_only"
        ? `🔗 외부 링크: ${a.reference}`
        : `⚠️ 파일 확인 필요: ${a.reference}`;
    d.append(node("p", statusLabel));
    // 내보내기 파일에 첨부가 주소로 적혀 있으면 사용자가 눌러서 새 탭으로 열 수 있게 한다.
    // 앱이 그 주소로 요청을 보내지는 않는다.
    const openUrl = !a.assetId ? safeUrl(a.sourceUrl || a.reference) : null;
    if (!a.assetId && a.status !== "linked_only") {
      const help = node(
        "p",
        (openUrl
          ? "원본 주소를 새 탭에서 열어 파일을 내려받은 뒤, 목록 위의 ‘📎 첨부파일 추가’로 올리면 파일 이름이 같을 때 자동으로 연결됩니다."
          : "목록 위의 ‘📎 첨부파일 추가’로 파일을 올리면 이름이 같을 때 자동으로 연결됩니다.") +
          (S.assets.length ? " 이미 올린 파일 중에서 아래 상자로 직접 고를 수도 있습니다." : ""),
      );
      help.className = "attach-help";
      d.append(help);
    }
    if (openUrl) {
      const link = node("a", "🔗 원본 주소 열기 (새 탭)");
      link.className = "detail-source-link";
      link.href = openUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      d.append(link);
    }

    if (a.assetId) {
      const unlink = node("button", "연결 해제 · 다른 파일로 바꾸기");
      unlink.type = "button";
      unlink.className = "secondary sm-btn unlink-btn";
      unlink.setAttribute("aria-label", `${a.reference} 연결 해제`);
      unlink.onclick = () => {
        // 파일 자체는 지우지 않는다. 미연결 파일 목록에 남아 다시 고를 수 있다.
        S.workHints.delete(a.id);
        a.assetId = null;
        a.match = { status: "user_unlinked", evidence: "사용자 연결 해제" };
        a.bytesReceived = 0;
        a.status = "manual_required";
        render();
        $("detail")
          .querySelector(`select[data-attachment-id="${a.id}"]`)
          ?.focus();
      };
      d.append(unlink);
    }

    if (!a.assetId && S.assets.length > 0 && a.status !== "linked_only") {
      const select = node("select");
      select.setAttribute("aria-label", a.id + " 파일 수동 연결");
      select.dataset.attachmentId = a.id;
      const none = node("option", "연결할 첨부파일 직접 선택...");
      none.value = "";
      select.append(none);
      for (const f of S.assets) {
        const o = node("option", `${f.path} (${formatBytes(f.bytes.length)})`);
        o.value = f.id;
        select.append(o);
      }
      select.value = a.assetId || "";
      select.onchange = () => {
        S.workHints.delete(a.id);
        a.assetId = select.value || null;
        a.match = {
          status: a.assetId ? "user_confirmed" : "unmatched",
          evidence: "사용자 수동 연결",
        };
        a.bytesReceived =
          S.assets.find((f) => f.id === a.assetId)?.bytes.length || 0;
        a.status = a.assetId ? "discovered" : "manual_required";
        render();
      };
      d.append(select);
    }
    $("detail").append(d);
  }
  lockWhileBusy($("detail"));
}

document.addEventListener("keydown", (e) => {
  // 한글 입력을 조합하는 중의 Escape는 조합 취소다.
  if (e.key !== "Escape" || e.isComposing) return;
  // 그림 크게 보기 같은 대화상자가 열려 있으면 Escape는 그 대화상자만 닫는다. 뒤의 글 상세는 그대로 둔다.
  if (document.querySelector("dialog[open]")) return;
  if (narrowLayout()) {
    if (S.detailOpen) closeDetail(true);
    return;
  }
  // 넓은 화면: 상세 안에서 Escape를 누르면 열었던 글의 제목 버튼으로 돌아간다.
  // 선택 상자에서의 Escape는 펼친 목록을 닫는 데 쓰이므로 건드리지 않는다.
  if ($("detail").contains(document.activeElement) && e.target.tagName !== "SELECT") backToList();
});

$("imageDialog").addEventListener("close", () => {
  $("imageDialogImg").removeAttribute("src");
});
