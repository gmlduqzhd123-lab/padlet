// 결과 화면의 숫자 카드·안내 문구와 글 목록, 검색·필터·정렬·전체 선택.
import { summary } from "./export.js?v=2026.12.24";
import { S, LIST_PAGE } from "./ui-state.js?v=2026.12.24";
import { $, text, node } from "./ui-dom.js?v=2026.12.24";
import { orderedPosts, orderNote } from "./ui-view.js?v=2026.12.24";
import { renderDetail, discardEditOk, focusDetail, lockWhileBusy } from "./ui-detail.js?v=2026.12.24";
import { markDocsDirty } from "./ui-docs.js?v=2026.12.24";
import { refreshRoster } from "./ui-roster.js?v=2026.12.24";

// 검색·필터·정렬 결과 전체(화면에 그리지 않은 글 포함). ‘보이는 글 선택’이 이 목록을 쓴다.
let visiblePostIds = [];
let searchTimer = null;

// 멀리 건너뛸 때 쓴다. html에 scroll-behavior: smooth가 걸려 있어 그냥 옮기면 긴 목록을 1초 넘게 흘려 보여 준다.
// 옮기는 동안만 그 설정을 꺼서 바로 가게 한다(behavior: "instant"를 모르는 브라우저에서도 같게 동작한다).
export function scrollNow(move) {
  const root = document.documentElement;
  const before = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  // 바꾼 설정이 바로 적용되도록 계산된 값을 한 번 읽는다. 크롬은 맨 위(0, 0)로 옮길 때 스타일을 다시 계산하지 않아,
  // 이 줄이 없으면 예전 값(smooth)으로 움직인다.
  window.getComputedStyle(root).getPropertyValue("scroll-behavior");
  try {
    move();
  } finally {
    root.style.scrollBehavior = before;
  }
}

// Dashboard Summary Card Click Quick Filters
for (const card of document.querySelectorAll(".metric-card")) {
  card.addEventListener("click", () => {
    // 저장·가져오기 처리 중에는 목록을 다시 그리지 않는다(잠가 둔 체크 칸이 풀린 채 새로 그려지지 않게).
    if (!S.project || S.busy) return;
    const mode = card.dataset.quickFilter || "all";
    S.quickFilter = mode;
    if (mode === "unresolved") {
      $("typeFilter").value = "unresolved";
    } else if ($("typeFilter").value === "unresolved") {
      $("typeFilter").value = "";
    }
    S.listLimit = LIST_PAGE;
    renderViewOnly();
  });
}

// 좁은 화면에서는 섹션·유형·순서 선택을 접어 두고 버튼으로 펼친다.
function syncFilterToggle() {
  const applied = ["sectionFilter", "typeFilter", "sortOrder"].filter(
    (id) => $(id).value,
  ).length;
  const open = $("filterToggle").getAttribute("aria-expanded") === "true";
  text(
    "filterToggle",
    (applied ? `필터·정렬 (${applied}개 적용)` : "필터·정렬") +
      (open ? " ▴" : " ▾"),
  );
}
$("filterToggle").onclick = () => {
  const open = $("filterToggle").getAttribute("aria-expanded") !== "true";
  $("filterToggle").setAttribute("aria-expanded", String(open));
  $("filterMore").classList.toggle("open", open);
  syncFilterToggle();
};

// 제출 현황·포트폴리오에서 고른 ‘이 글만 보기’를 푼다.
$("onlyPostsClear").onclick = () => {
  if (S.busy) return;
  S.onlyPosts = null;
  S.listLimit = LIST_PAGE;
  renderViewOnly();
  $("search").focus();
};

// 목록에 이 글들만 보이게 한다(제출 현황·포트폴리오의 ‘글 보기’). 다른 검색·필터는 풀어서 빠지는 글이 없게 한다.
export function showOnlyPosts(label, ids) {
  if (!ids.length || S.busy) return;
  S.onlyPosts = { label, ids: new Set(ids) };
  $("search").value = "";
  $("sectionFilter").value = "";
  $("typeFilter").value = "";
  S.quickFilter = "all";
  S.listLimit = LIST_PAGE;
  if (!ids.includes(S.active) && discardEditOk()) S.active = ids[0];
  renderViewOnly();
  scrollNow(() => $("materials").scrollIntoView({ block: "start" }));
  $("onlyPostsClear").focus({ preventScroll: true });
}

// 검색·필터처럼 저장 내용은 그대로이고 보이는 목록만 바뀔 때 쓴다.
export function renderViewOnly() {
  render(true);
}

// 전체 다시 그리기. 체크 하나처럼 작은 변화는 아래의 부분 갱신 함수를 따로 부른다.
export function render(viewOnly = false) {
  if (!S.project) return;
  // 자료가 바뀌었으면 제출 현황도 다시 센다(명단을 넣었을 때만).
  if (!viewOnly) refreshRoster();
  renderSummary();
  renderList();
  renderDetail();
  markDocsDirty(viewOnly);
}

// 숫자 카드·제목·안내 문구. 목록과 문서는 건드리지 않는다.
export function renderSummary() {
  const basis = "내보내기 파일 기준";
  text(
    "coverage",
    S.project.coverage.warnings.join("\n") +
      (S.project.coverage.missingPostIds?.length
        ? "\n누락 게시물 ID: " + S.project.coverage.missingPostIds.join(", ")
        : ""),
  );
  const stats = summary(S.project, S.assets);
  text(
    "stats",
    `${basis} · 가져옴 ${stats.postsObserved} · 선택 ${stats.postsSelected} · 본문 ${stats.textProcessed} · 첨부 참조 ${stats.attachmentReferences} · 서로 다른 확보 파일 ${stats.uniqueAssets} · 링크만 ${stats.externalLinks} · 미확보 ${stats.unresolved}`,
  );

  // 상단 완료 배너 제목 업데이트
  text(
    "resultHeadline",
    S.isSampleMode
      ? `🎉 예시 게시물 ${stats.postsObserved}개와 첨부파일 ${stats.uniqueAssets}개가 준비되었습니다!`
      : stats.unresolved
        ? `총 ${stats.postsObserved}개의 게시물을 정리했습니다 · 첨부 ${stats.unresolved}개는 확인이 필요합니다`
        : `🎉 총 ${stats.postsObserved}개의 게시물이 깔끔하게 정리되었습니다!`,
  );
  text(
    "resultSubline",
    S.isSampleMode
      ? "[📦 ZIP 파일로 받기]를 눌러 보거나 아래에서 글을 눌러 확인해 보세요. 끝내려면 리셋 버튼을 누르세요."
      : `저장할 게시물 ${stats.postsSelected}개 · 연결된 첨부파일 ${stats.uniqueAssets}개 · [📦 ZIP 파일로 받기]로 받거나 글을 복사하세요.`,
  );
  // 예시 체험에서는 열 연결을 고칠 파일이 없다.
  $("openMapping").hidden = !S.table || S.isSampleMode || !!S.table.work;
  // 좁은 화면에서는 숫자 카드와 겹치는 부제를 숨기되, 예시 체험의 안내는 남긴다.
  $("resultSubline").classList.toggle("sample-guide", S.isSampleMode);
  // 댓글 옵션은 댓글 열을 가져온 자료에서만 보인다. 기본은 제외다.
  $("showCommentsPill").hidden = !S.project.posts.some((p) => p.commentsPlain);

  // Update 4 Summary Dashboard Metric Cards
  text("metricTotal", String(stats.postsObserved));
  text("metricSelected", String(stats.postsSelected));
  text("metricAssets", String(stats.uniqueAssets));
  text("metricUnresolved", String(stats.unresolved));
  for (const card of document.querySelectorAll(".metric-card")) {
    const isUnresolvedFilter = $("typeFilter").value === "unresolved";
    const cardMode = card.dataset.quickFilter;
    const isActive = isUnresolvedFilter
      ? cardMode === "unresolved"
      : S.quickFilter === cardMode;
    card.classList.toggle("active", isActive);
    // 고른 카드는 색으로만 표시하지 않고 ‘눌림’ 상태로도 알린다(화면 낭독기·고대비 모드).
    card.setAttribute("aria-pressed", String(isActive));
  }

  const hasAuthors = S.project.posts.some((p) => p.selected && p.authorOriginal);
  text(
    "savePrivacyNote",
    $("anonymizeAuthors").checked
      ? "작성자 칸은 ‘작성자N’으로 바뀌어 저장됩니다. 제목·본문·댓글·첨부 파일 안에 적힌 이름은 그대로이니 공유 전에 직접 확인하세요."
      : $("showAuthor").checked
        ? // 저장할 글에 작성자가 있을 때만 ‘이름이 그대로 들어간다’고 말한다(읽어주세요.txt와 같은 기준).
          hasAuthors
          ? "저장·복사·인쇄 문서에는 원문과 작성자 이름이 그대로 들어갑니다. 다른 사람과 공유하기 전에 내용을 확인하세요. 이름을 가리려면 아래 ‘표시·저장 옵션’을 여세요."
          : "저장·복사·인쇄 문서에는 원문이 그대로 들어갑니다. 저장할 글에는 작성자 정보가 없지만 제목·본문에 적힌 이름은 그대로이니, 다른 사람과 공유하기 전에 내용을 확인하세요. 표시 방법은 아래 ‘표시·저장 옵션’에서 바꿉니다."
        : hasAuthors
          ? "‘작성자’ 표시를 꺼서 글모음 문서(저장·복사·인쇄)에서는 작성자 줄이 빠집니다. ZIP·폴더에 함께 들어가는 게시물목록.csv와 원문데이터.json에는 작성자 이름이 그대로 들어가니, 파일에서 이름을 빼려면 아래 ‘표시·저장 옵션’에서 ‘작성자 이름 가리기’를 켜세요."
          : "‘작성자’ 표시를 꺼서 글모음 문서(저장·복사·인쇄)에서는 작성자 줄이 빠집니다. 저장할 글에는 작성자 정보가 없어 게시물목록.csv와 원문데이터.json의 작성자 칸도 비어 있습니다. 제목·본문에 적힌 이름은 그대로이니 공유 전에 직접 확인하세요.",
  );
  // 접힌 옵션 메뉴에도 지금 설정이 한눈에 보이게 요약을 적는다.
  text(
    "saveOptionsSummary",
    [
      $("showAuthor").checked
        ? $("anonymizeAuthors").checked
          ? "작성자 이름 가림"
          : "작성자 표시"
        : $("anonymizeAuthors").checked
          ? "글모음 작성자 줄 숨김 · 이름 가림"
          : "글모음 작성자 줄 숨김",
      $("showDate").checked ? "작성일 표시" : "작성일 숨김",
      $("showComments").checked ? "댓글 포함" : "",
    ]
      .filter(Boolean)
      .join(" · "),
  );

  const linkedIds = new Set(S.project.attachments.map((a) => a.assetId));
  const unlinkedList = S.assets
    .filter((f) => !linkedIds.has(f.id))
    .map((f) => f.path);
  text(
    "unlinked",
    unlinkedList.length
      ? `💡 아직 글에 연결되지 않은 추가 파일 ${unlinkedList.length}개(ZIP 저장 시 함께 보관됨): ` +
          unlinkedList.slice(0, 10).join(", ") +
          (unlinkedList.length > 10
            ? ` 외 ${unlinkedList.length - 10}개`
            : "")
      : "",
  );
}

// 글 목록. 검색·필터·정렬 결과 전체를 visiblePostIds에 담고, 화면에는 listLimit개까지만 그린다.
function renderList() {
  const list = $("posts");
  list.replaceChildren();
  visiblePostIds = [];
  const q = $("search").value.toLowerCase(),
    section = $("sectionFilter").value,
    type = $("typeFilter").value;
  const refsByPost = new Map();
  for (const a of S.project.attachments)
    for (const id of a.postIds) {
      if (!refsByPost.has(id)) refsByPost.set(id, []);
      refsByPost.get(id).push(a);
    }
  const sectionNames = new Map(S.project.sections.map((x) => [x.id, x.name]));

  const sortMode = $("sortOrder").value;
  const frag = document.createDocumentFragment();
  let lastGroup = null,
    shown = 0;
  for (const p of orderedPosts(sortMode)) {
    const refs = refsByPost.get(p.id) || [];
    const sectionName = sectionNames.get(p.sectionId) || "섹션 없음";
    const hasUnresolved = refs.some(
      (a) => !a.assetId && a.status !== "linked_only",
    );
    const hasResolvedAsset = refs.some((a) => !!a.assetId);

    if (
      (section && p.sectionId !== section) ||
      (q &&
        ![p.titleOriginal, p.bodyPlain, p.authorOriginal, sectionName]
          .map((x) => String(x || ""))
          .join("\n")
          .toLowerCase()
          .includes(q)) ||
      (type === "body" && !p.bodyOriginal) ||
      (type === "unresolved" && !hasUnresolved) ||
      (type &&
        !["body", "unresolved"].includes(type) &&
        !refs.some((a) => a.mediaKind === type)) ||
      (S.quickFilter === "selected" && !p.selected) ||
      (S.quickFilter === "assets" && !hasResolvedAsset) ||
      (S.onlyPosts && !S.onlyPosts.ids.has(p.id))
    )
      continue;

    visiblePostIds.push(p.id);
    if (shown >= S.listLimit) continue;
    shown++;
    if (sortMode === "section" && lastGroup !== p.sectionId) {
      lastGroup = p.sectionId;
      const heading = node("h4", sectionName);
      heading.className = "post-group";
      frag.append(heading);
    }
    const card = node("div");
    card.className = "post" + (p.id === S.active ? " active" : "");
    card.dataset.postId = p.id;
    card.dataset.status = hasUnresolved
      ? "unresolved"
      : refs.length
        ? "resolved"
        : "text";

    const label = node("label"),
      c = node("input");
    c.type = "checkbox";
    c.checked = p.selected;
    c.onchange = () => {
      p.selected = c.checked;
      // 체크 하나에 목록 전체와 저장 문서를 다시 만들지 않는다. 숫자만 고치고 문서는 필요할 때 만든다.
      renderSummary();
      if (S.quickFilter === "selected") {
        renderList();
        [...$("posts").children]
          .find((item) => item.dataset.postId === p.id)
          ?.querySelector("input")
          ?.focus();
      }
      markDocsDirty();
    };
    const authorTag = p.authorOriginal ? ` · ✍️ ${p.authorOriginal}` : "";
    label.append(c, document.createTextNode(` 저장에 포함${authorTag}`));

    const b = node("button", p.titleOriginal || "[제목 없음]");
    b.type = "button";
    b.onclick = (e) => {
      if (S.active !== p.id && !discardEditOk()) return;
      const another = S.active !== p.id;
      S.active = p.id;
      for (const item of $("posts").children) item.classList.remove("active");
      card.classList.add("active");
      S.detailOpen = true;
      renderDetail();
      // 다른 글을 열면 상세는 처음부터 보여 준다.
      if (another) $("detail").scrollTop = 0;
      // 포커스를 상세로 옮긴다. 키보드로 열었는지(e.detail === 0) 마우스·손가락으로 눌렀는지에 따라 다르게 다룬다.
      focusDetail(e.detail > 0);
    };

    const attachStatus = hasUnresolved
      ? `⚠️ 첨부 확인 필요 (${refs.length}개)`
      : refs.length
        ? `📎 첨부 ${refs.length}개`
        : "📄 글만 있음";

    card.append(
      label,
      b,
      node("p", p.bodyPlain ? p.bodyPlain.slice(0, 90) : "[본문 없음]"),
      node("small", `${attachStatus} · ${sectionName}`),
    );
    frag.append(card);
  }
  list.append(frag);
  const total = S.project.posts.length,
    visible = visiblePostIds.length;
  if (visible > shown) {
    const more = node(
      "button",
      `다음 ${Math.min(LIST_PAGE, visible - shown)}개 더 보기 (남은 글 ${visible - shown}개)`,
    );
    more.type = "button";
    more.className = "secondary sm-btn list-more";
    more.onclick = () => {
      const firstNew = shown;
      S.listLimit += LIST_PAGE;
      renderList();
      $("posts").querySelectorAll(".post button")[firstNew]?.focus();
    };
    list.append(more);
  }
  text(
    "resultCount",
    (visible === total
      ? `게시물 ${total}개 모두 표시`
      : `게시물 ${total}개 중 ${visible}개 표시`) +
      (visible > shown ? ` · 화면에는 먼저 ${shown}개` : "") +
      orderNote(sortMode),
  );
  if (!visible)
    list.append(
      node(
        "p",
        "조건에 맞는 게시물이 없습니다. 검색이나 필터를 변경하세요.",
      ),
    );
  syncFilterToggle();
  $("onlyPostsBar").hidden = !S.onlyPosts;
  text("onlyPostsLabel", S.onlyPosts ? S.onlyPosts.label : "");
  const filtered = visible !== total;
  text("selectAll", filtered ? `보이는 ${visible}개 선택` : "전체 선택");
  text("selectNone", filtered ? `보이는 ${visible}개 해제` : "전체 해제");
  // 처리 중에 다시 그려졌다면 새로 만든 체크 칸·버튼도 잠근다(처리가 끝나면 함께 풀린다).
  lockWhileBusy(list);
}

// 처음으로 돌아갈 때: 숨겨진 목록에도 이전 자료의 글과 이름이 남지 않게 처음 모습으로 되돌린다.
export function clearList() {
  visiblePostIds = [];
  clearTimeout(searchTimer);
  const empty = node("p", "게시물이 없습니다.");
  empty.className = "empty-state";
  $("posts").replaceChildren(empty);
  $("onlyPostsBar").hidden = true;
  text("onlyPostsLabel", "");
  text("selectAll", "전체 선택");
  text("selectNone", "전체 해제");
  for (const card of document.querySelectorAll(".metric-card")) {
    const first = card.dataset.quickFilter === "all";
    card.classList.toggle("active", first);
    card.setAttribute("aria-pressed", String(first));
  }
}

for (const id of [
  "sectionFilter",
  "typeFilter",
  "sortOrder",
])
  $(id).oninput = () => {
    S.listLimit = LIST_PAGE;
    // 순서는 저장 문서에도 쓰이지만 섹션·유형 필터는 보기만 바꾼다.
    if (id === "sortOrder") render();
    else renderViewOnly();
  };
// 문서 표시 옵션은 목록 모양을 바꾸지 않으므로 안내 문구·상세·문서만 갱신한다.
for (const id of ["showAuthor", "showDate", "showComments", "anonymizeAuthors"])
  $(id).oninput = () => {
    renderSummary();
    renderDetail();
    markDocsDirty();
  };
// 검색은 글자마다 목록을 다시 만들지 않도록 잠깐 모았다가 한 번만 그린다.
$("search").oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    S.listLimit = LIST_PAGE;
    renderViewOnly();
  }, 150);
};

for (const [id, selected] of [
  ["selectAll", true],
  ["selectNone", false],
])
  $(id).onclick = () => {
    // 검색·필터 중에는 화면에 보이는 글만 바꾼다. 숨겨진 글의 선택은 유지한다.
    const visible = new Set(visiblePostIds);
    S.project?.posts.forEach((p) => {
      if (visible.has(p.id)) p.selected = selected;
    });
    render();
  };
