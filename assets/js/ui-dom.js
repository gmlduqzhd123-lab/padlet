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

export async function copyTextWithFeedback(value, targetEl, defaultLabel) {
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = value;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  if (targetEl) {
    targetEl.textContent = "✅ 복사 완료!";
    setTimeout(() => {
      targetEl.textContent = defaultLabel;
    }, 1600);
  }
}

export function download(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = node("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
