import { failureMessage } from './connection.ts';
import type { Elements } from './elements.ts';
import type { ShowToast } from './toast.ts';

/** 검색어 앞뒤 공백을 지우고 여러 칸 띄운 것을 한 칸으로 */
export const searchQuery = (text: string) => text.trim().replace(/\s+/g, ' ');

export const searchUrl = (query: string) =>
    `https://www.google.com/search?udm=50&q=${encodeURIComponent(query)}`;

type SearchWindow = { windowId: number; tabId: number; query: string };

// 새 검색만 이동시킵니다. 기존 대화를 다시 열 때는 후속 질문과 작성 중인 입력을 유지합니다.
export async function openSearchWindow(query: string) {
    const source = await chrome.windows.getCurrent();
    const key = source.incognito ? 'googlePopupPrivate' : 'googlePopup';
    const stored = (await chrome.storage.session.get(key))[key] as SearchWindow | undefined;
    if (stored) {
        const popup = await chrome.windows
            .get(stored.windowId, { populate: true })
            .catch(() => undefined);
        if (
            popup?.type === 'popup' &&
            popup.incognito === source.incognito &&
            popup.tabs?.length === 1 &&
            popup.tabs[0].id === stored.tabId
        ) {
            if (query && query !== stored.query) {
                await chrome.tabs.update(stored.tabId, { url: searchUrl(query) });
                stored.query = query;
                await chrome.storage.session.set({ [key]: stored });
            }
            await chrome.windows.update(stored.windowId, {
                focused: true,
                ...(popup.state === 'minimized' && { state: 'normal' }),
            });
            return stored;
        }
        await chrome.storage.session.remove(key);
    }
    if (!query) return;

    // 창이 화면 밖에 걸쳐 있어도 열리도록 위치는 Chrome이 정합니다.
    const popup = await chrome.windows.create({
        type: 'popup',
        url: searchUrl(query),
        focused: true,
        incognito: source.incognito,
        width: Math.min(520, source.width ?? 520),
        height: Math.min(760, source.height ?? 760),
    });
    const tabId = popup?.tabs?.[0]?.id;
    if (popup?.id === undefined || tabId === undefined)
        throw new Error('검색 창을 열지 못했습니다.');
    const session = { windowId: popup.id, tabId, query };
    await chrome.storage.session.set({ [key]: session });
    return session;
}

export function setupWebSearch(els: Elements, showToast: ShowToast) {
    const { webSearchInput: field, showGoogleSearch: button } = els;
    let current: SearchWindow | undefined;
    function render() {
        const query = searchQuery(field.value);
        const resume = current && (!query || query === current.query);
        button.textContent = resume ? '대화 ↗' : '검색 ↗';
        button.title = resume ? '구글 AI 대화 창으로 돌아가기' : '작은 창에서 구글 AI 모드 열기';
    }
    chrome.windows.onRemoved.addListener((id) => {
        if (id === current?.windowId) {
            current = undefined;
            render();
        }
    });
    chrome.storage.session.onChanged.addListener((changes) => {
        // 다른 문제에서 같은 창으로 새 검색을 시작한 경우에도 버튼을 맞춥니다.
        const popup = (changes.googlePopup?.newValue ?? changes.googlePopupPrivate?.newValue) as
            | SearchWindow
            | undefined;
        if (current && popup?.windowId === current.windowId) {
            current = popup;
            render();
        }
    });
    field.addEventListener('input', render);
    els.webSearchForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const query = searchQuery(field.value);
        try {
            // 여러 문제에서 동시에 열어도 검색 창은 하나만 만듭니다.
            current = await navigator.locks.request('googlePopup', () => openSearchWindow(query));
            if (!current) field.focus();
            render();
        } catch {
            showToast(
                failureMessage('구글 AI 창을 열지 못했습니다. 다시 시도해 주세요.'),
                'error'
            );
        }
    });
    render();
    return {
        setQuery(value: string) {
            field.value = value;
            render();
        },
    };
}
