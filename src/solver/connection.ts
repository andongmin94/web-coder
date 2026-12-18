// 확장이 업데이트되거나 다시 로드되면, 이미 열려 있던 화면은 Chrome과 연결이 끊깁니다.
// 화면은 그대로 보이지만 저장·구글 AI 창 같은 chrome.* 기능이 모두 실패하고, 새로고침해야만 돌아옵니다.
import type { Elements } from './elements.ts';

const CHECK_MS = 1000;

/** 연결이 끊기면 chrome.runtime.id가 사라집니다. */
export const isDisconnected = () => !globalThis.chrome?.runtime?.id;

/** 실패를 알리는 문구. 연결이 끊긴 탓이면 다시 시도해도 소용없으므로 새로고침하라고 알립니다. */
export const failureMessage = (message: string) =>
    isDisconnected()
        ? '웹 코더가 업데이트되어 연결이 끊겼습니다. 코드를 복사한 뒤 새로고침해 주세요.'
        : message;

/** 연결이 끊기면 화면 위에 안내를 띄웁니다. (새로고침할 때까지 남음) */
export const watchConnection = (els: Elements, code: () => string) => {
    els.copyCode.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(code());
            els.copyCode.textContent = '복사했습니다';
            // 복사한 뒤 더 고쳤을 수 있으므로 다시 누를 수 있게 되돌립니다.
            setTimeout(() => (els.copyCode.textContent = '코드 복사'), 2000);
        } catch {
            els.copyCode.textContent = '복사 실패: 에디터에서 직접 복사해 주세요';
        }
    });
    const timer = setInterval(() => {
        if (!isDisconnected()) return;
        clearInterval(timer);
        els.disconnected.hidden = false;
    }, CHECK_MS);
};
