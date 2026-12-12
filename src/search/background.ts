import { searchQuery, searchUrl } from '../solver/web-search.ts';

type SearchAction =
    | 'open-google-search'
    | 'read-google-search'
    | 'visit-google-search'
    | 'followup-google-search';
type SearchRequest = { action: SearchAction; query: string; previous?: string; turn?: number };
type AnswerBlock = { type: 'text' | 'code'; text: string };
type SearchResult = {
    ok?: true;
    text?: string;
    blocks?: AnswerBlock[];
    complete?: boolean;
    unavailable?: true;
    error?: string;
};
type SearchSession = {
    tabId: number;
    query: string;
    rootQuery?: string;
    turn?: number;
    after?: number;
    sending?: boolean;
};
const resultKey = (sourceId: number) => `google-answer-tab:${sourceId}`;

async function sendFollowup(
    key: string,
    session: SearchSession,
    { query, previous, turn }: SearchRequest
): Promise<SearchResult> {
    if (turn !== (session.turn ?? 0) || previous !== searchQuery(session.query)) {
        return { error: '대화가 바뀌었습니다. 현재 답변에서 다시 질문해 주세요.' };
    }
    const uncertain = '질문의 전송 여부를 확인할 수 없습니다. Google 원본에서 확인해 주세요.';
    if (session.sending) return { error: uncertain };
    const rootQuery = session.rootQuery ?? session.query;
    // 페이지가 질문을 보낸 뒤 응답 연결이 끊겨도 같은 차례를 두 번 보내지 않는다.
    await chrome.storage.session.set({ [key]: { ...session, sending: true } });
    const reply = await chrome.tabs
        .sendMessage(
            session.tabId,
            {
                type: 'send-google-followup',
                query: rootQuery,
                previous: session.query,
                question: query,
                after: session.after,
            },
            { frameId: 0 }
        )
        .catch(() => undefined);
    if (typeof reply?.error === 'string') {
        await chrome.storage.session.set({ [key]: session });
        return { error: reply.error };
    }
    if (reply?.ok !== true || !Number.isSafeInteger(reply.after) || reply.after < 0) {
        return { error: uncertain };
    }
    await chrome.storage.session.set({
        [key]: { tabId: session.tabId, query, rootQuery, turn: turn + 1, after: reply.after },
    });
    return { ok: true };
}

async function handleSearch(sourceId: number, request: SearchRequest): Promise<SearchResult> {
    const { action, query, turn } = request;
    const key = resultKey(sourceId);
    const [source, stored] = await Promise.all([
        chrome.tabs.get(sourceId),
        chrome.storage.session.get(key),
    ]);
    const session = stored[key] as SearchSession | undefined;
    const tab = session && (await chrome.tabs.get(session.tabId).catch(() => undefined));
    const resultId =
        tab?.windowId === source.windowId &&
        tab.id !== sourceId &&
        (tab.splitViewId === undefined || tab.splitViewId === chrome.tabs.SPLIT_VIEW_ID_NONE)
            ? tab.id
            : undefined;

    if (action === 'open-google-search') {
        const url = searchUrl(query);
        // 탭 번호가 같아도 사용자가 다른 페이지나 다른 검색으로 이동했을 수 있습니다.
        const canReuse =
            resultId !== undefined &&
            session &&
            (
                await chrome.tabs
                    .sendMessage(
                        resultId,
                        {
                            type: 'check-google-search',
                            root: searchQuery(session.rootQuery ?? session.query),
                            current: searchQuery(session.query),
                        },
                        { frameId: 0 }
                    )
                    .catch(() => null)
            )?.matches === true;
        const result = !canReuse
            ? await chrome.tabs.create({
                  url,
                  windowId: source.windowId,
                  active: false,
                  openerTabId: sourceId,
              })
            : await chrome.tabs.update(resultId, { url });
        if (result?.id === undefined) return { error: 'Google 검색 탭을 열 수 없습니다.' };
        await chrome.storage.session.set({ [key]: { tabId: result.id, query } });
        return { ok: true };
    }
    if (action === 'visit-google-search') {
        if (resultId === undefined) return { error: '검색 탭이 없습니다. 다시 검색해 주세요.' };
        await chrome.tabs.update(resultId, { active: true });
        return { ok: true };
    }
    if (action === 'followup-google-search') {
        if (resultId === undefined || !session) return { error: '대화 중인 검색 탭이 없습니다.' };
        return sendFollowup(key, session, request);
    }
    if (resultId === undefined || !session) return { unavailable: true };
    if (
        (query && query !== searchQuery(session.query)) ||
        (turn !== undefined && turn !== (session.turn ?? 0))
    )
        return {};

    // 새 페이지의 콘텐츠 스크립트가 준비되기 전에는 다음 조회를 기다린다.
    const answer = await chrome.tabs
        .sendMessage(
            resultId,
            {
                type: 'read-google-answer',
                query: session.query,
                ...(session.rootQuery !== undefined && {
                    rootQuery: session.rootQuery,
                    after: session.after,
                }),
            },
            { frameId: 0 }
        )
        .catch(() => undefined);
    if (typeof answer?.text === 'string' && answer.text) {
        const response: SearchResult = { text: answer.text };
        if (Array.isArray(answer.blocks)) {
            response.blocks = answer.blocks
                .filter(
                    (block: AnswerBlock) =>
                        (block?.type === 'text' || block?.type === 'code') &&
                        typeof block.text === 'string'
                )
                .map(({ type, text }: AnswerBlock) => ({ type, text }));
        }
        if (typeof answer.complete === 'boolean') response.complete = answer.complete;
        return response;
    }
    return answer?.unavailable === true ? { unavailable: true } : {};
}

// 연달아 요청해도 결과 탭과 현재 검색어는 항상 함께 갱신한다.
let pending = Promise.resolve<SearchResult>({});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
    const action = message?.type;
    const sourceId = sender.tab?.id;
    if (
        sourceId === undefined ||
        sender.url !== chrome.runtime.getURL('solver.html') ||
        (action !== 'open-google-search' &&
            action !== 'read-google-search' &&
            action !== 'visit-google-search' &&
            action !== 'followup-google-search')
    )
        return;
    const input = typeof message.query === 'string' ? message.query.trim() : '';
    const query = action === 'followup-google-search' ? input : searchQuery(input);
    if ((action === 'open-google-search' || action === 'followup-google-search') && !query) {
        respond({ error: '웹 코더 검색 칸에 검색어를 입력해 주세요.' });
        return;
    }
    const previous =
        typeof message.previous === 'string' ? searchQuery(message.previous) : undefined;
    pending = pending
        .then(() => handleSearch(sourceId, { action, query, previous, turn: message.turn }))
        .catch(() => ({ error: 'Chrome에서 검색 탭에 연결할 수 없습니다.' }));
    void pending.then(respond);
    return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
    void chrome.storage.session.remove(resultKey(tabId));
});
