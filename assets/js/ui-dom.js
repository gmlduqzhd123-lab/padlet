// 화면 모듈 공통의 작은 도구. 상태를 갖지 않는다.
export const $ = (id) => document.getElementById(id);
export const text = (id, s) => {
  const el = $(id);
  if (el) el.textContent = s;
};
export const node = (tag, s) => {
  const n = document.createElement(tag);
  if (s !== undefined) n.textContent = s;
  return n;
};

// 휴대폰 너비에서는 글을 누르면 상세가 전체 화면으로 열린다. 태블릿부터는 목록과 상세를 나란히 둔다.
export const narrowLayout = () => matchMedia("(max-width: 760px)").matches;

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// 복사가 막힌 브라우저에서 쓰는 창: 같은 글을 고를 수 있는 칸에 담아 직접 복사하게 한다.
// 필요할 때 한 번만 만들고, 닫으면 칸을 비워 글을 남기지 않는다.
let copyFailDialog = null;
function showCopyFallback(value) {
  if (!copyFailDialog) {
    const dialog = node("dialog");
    dialog.id = "copyFailDialog";
    dialog.className = "install-dialog";
    dialog.setAttribute("aria-labelledby", "copyFailTitle");
    const title = node("h2", "복사하지 못했습니다");
    title.id = "copyFailTitle";
    const lead = node(
      "p",
      "이 브라우저가 자동 복사를 허용하지 않았습니다. 아래 칸에 같은 내용을 담아 두었으니 직접 복사해 주세요. 칸을 누르면 전체가 선택됩니다. 컴퓨터는 Ctrl+C(맥은 ⌘C), 휴대폰은 길게 눌러 ‘복사’를 고르면 됩니다.",
    );
    lead.className = "install-sub";
    const area = node("textarea");
    area.id = "copyFailText";
    area.className = "copy-fail-text";
    area.readOnly = true;
    area.rows = 8;
    area.setAttribute("aria-label", "직접 복사할 내용");
    area.onfocus = area.onclick = () => area.select();
    const form = node("form");
    form.setAttribute("method", "dialog");
    const close = node("button", "닫기");
    close.className = "install-close";
    form.append(close);
    dialog.append(title, lead, area, form);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    // Esc는 이 창만 닫는다. 그대로 두면 좁은 화면에서 뒤에 열려 있던 글 상세까지 함께 닫힌다
    // (문서 전체의 Esc 처리가 이 누름도 받기 때문). 창을 닫는 브라우저 기본 동작은 막지 않는다.
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") event.stopPropagation();
    });
    dialog.addEventListener("close", () => {
      area.value = "";
    });
    document.body.append(dialog);
    copyFailDialog = dialog;
  }
  if (typeof copyFailDialog.showModal !== "function") return;
  const area = copyFailDialog.querySelector("textarea");
  area.value = value;
  if (!copyFailDialog.open) copyFailDialog.showModal();
  area.focus();
  area.select();
  area.scrollTop = 0;
}

// 버튼 글자를 잠깐 바꿨다가 되돌린다. 연달아 눌러도 앞선 예약이 뒤의 글자를 지우지 않게 한다.
const labelTimers = new WeakMap();
function flashLabel(el, label, restore, ms) {
  clearTimeout(labelTimers.get(el));
  el.textContent = label;
  labelTimers.set(
    el,
    setTimeout(() => {
      el.textContent = restore;
    }, ms),
  );
}

// 글을 클립보드에 넣고 결과를 버튼에 알린다. 복사된 것을 확인했을 때만 ‘복사 완료’라고 한다.
// 클립보드 API가 막히면 예전 방식(execCommand)을 한 번 더 써 보고, 그것도 안 되면
// ‘복사하지 못했습니다’라고 알리면서 직접 복사할 수 있는 창을 연다. 돌려주는 값: 복사했으면 true.
export async function copyTextWithFeedback(value, targetEl, defaultLabel) {
  if (!value) return false;
  let copied = false;
  try {
    await navigator.clipboard.writeText(value);
    copied = true;
  } catch {
    // 임시 칸을 고르면 포커스가 그리로 옮겨 가고, 칸을 지우면 문서 맨 위로 떨어진다.
    // 누른 버튼으로 되돌려 놓아야 키보드·화면 낭독기 사용자가 하던 자리에서 이어 갈 수 있고,
    // 아래 창을 닫을 때도 브라우저가 그 버튼으로 돌아온다.
    const focused = document.activeElement;
    const ta = document.createElement("textarea");
    ta.value = value;
    document.body.append(ta);
    ta.select();
    try {
      copied = document.execCommand("copy") === true;
    } catch {
      copied = false;
    }
    ta.remove();
    if (focused?.isConnected) focused.focus?.({ preventScroll: true });
  }
  if (targetEl)
    flashLabel(
      targetEl,
      copied ? "✅ 복사 완료!" : "⚠️ 복사하지 못했습니다",
      defaultLabel,
      copied ? 1600 : 4000,
    );
  if (!copied) showCopyFallback(value);
  return copied;
}

export function download(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = node("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
