// 파일 읽기 Worker는 엑셀 라이브러리(약 1MB)를 불러오므로 처음 필요할 때 시작한다.
let worker = null,
  ready = null,
  rejectReady = null,
  sequence = 0,
  pending = new Map(),
  lastStop = null;
function failAll(error) {
  for (const p of pending.values()) p.reject(error);
  pending.clear();
}
function stop(error) {
  lastStop = error;
  worker?.terminate();
  worker = null;
  ready = null;
  rejectReady?.(error);
  rejectReady = null;
  failAll(error);
}
function start() {
  const w = new Worker(new URL("./import-worker.js?v=2026.12.18-9", import.meta.url));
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
  const mine = worker;
  await ready;
  // 준비를 기다리는 사이에 멈췄다면(처리 중지·Worker 오류) 그 이유를 그대로 알린다.
  if (worker !== mine) throw lastStop;
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    mine.postMessage({ id, action, args });
  });
}
export function cancelLocal() {
  const error = Error("파일 읽기를 멈췄습니다. 기존 자료는 그대로입니다.");
  // 여러 파일을 잇달아 읽는 쪽이 ‘읽지 못한 파일’과 ‘사용자가 멈춤’을 구분할 수 있게 표시한다.
  error.stopped = true;
  stop(error);
}
