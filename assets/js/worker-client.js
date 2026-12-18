// 파일 읽기 Worker는 엑셀 라이브러리(약 1MB)를 불러오므로 처음 필요할 때 시작한다.
let worker = null,
  ready = null,
  rejectReady = null,
  sequence = 0,
  pending = new Map();
function failAll(error) {
  for (const p of pending.values()) p.reject(error);
  pending.clear();
}
function stop(error) {
  worker?.terminate();
  worker = null;
  ready = null;
  rejectReady?.(error);
  rejectReady = null;
  failAll(error);
}
function start() {
  const w = new Worker(new URL("./import-worker.js?v=2026.12.18-3", import.meta.url));
  worker = w;
  ready = new Promise((resolve, reject) => {
    rejectReady = reject;
    w.onmessage = ({ data }) => {
      if (data.ready) {
        resolve();
        return;
      }
      if (data.fatal) {
        if (worker === w) stop(Error(data.fatal));
        return;
      }
      const p = pending.get(data.id);
      if (!p) return;
      pending.delete(data.id);
      data.error ? p.reject(Error(data.error)) : p.resolve(data.result);
    };
    w.onerror = () => {
      if (worker === w)
        stop(
          Error(
            "파일을 읽는 중 문제가 생겼습니다. 다시 한 번 올려 주세요. 계속되면 페이지를 새로고침해 주세요.",
          ),
        );
    };
  });
  ready.catch(() => {});
}
// 사용자가 파일을 고르려는 낌새가 보이면 미리 시작해 둔다.
export function warmWorker() {
  if (!worker) start();
}
export async function localTask(action, ...args) {
  if (!worker) start();
  await ready;
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, action, args });
  });
}
export function cancelLocal() {
  stop(Error("파일 읽기를 멈췄습니다. 기존 자료는 그대로입니다."));
}
