import assert from 'node:assert/strict';
import { test } from 'node:test';

type Reply = { ok?: true; text?: string; unavailable?: true; error?: string };
type Listener = (
    message: { type: string; query?: unknown; previous?: string; turn?: number },
    sender: { tab: { id: number }; url: string },
    respond: (answer: Reply) => void
) => true | void;

test('백그라운드 검색은 각 편집기의 결과 탭에서 현재 검색어의 답만 읽는다', async (t) => {
    const solver = 'chrome-extension://web-coder/solver.html';
    const first = { id: 1, windowId: 3, splitViewId: -1 };
    const second = { ...first, id: 2 };
    const tabs = new Map([
        [first.id, first],
        [second.id, second],
    ]);
    const storage: Record<string, unknown> = {};
    let listener: Listener;
    let nextId = 10;
    let answer: unknown;
    let sameSearch = true;
    const create = t.mock.fn(async (options: chrome.tabs.CreateProperties) => {
        assert.equal(options.active, false);
        const tab = { id: nextId++, windowId: options.windowId!, splitViewId: -1 };
        tabs.set(tab.id, tab);
        return tab;
    });
    const update = t.mock.fn(async (id: number, _options: chrome.tabs.UpdateProperties) =>
        tabs.get(id)
    );
    const sendMessage = t.mock.fn(
        async (
            _id: number,
            _message: { type: string; query: string },
            _options: { frameId: number }
        ) => {
            if (_message.type === 'check-google-search') return { matches: sameSearch };
            if (answer === undefined) throw Error('Receiving end does not exist.');
            return answer;
        }
    );
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
    Object.defineProperty(globalThis, 'chrome', {
        configurable: true,
        value: {
            runtime: {
                getURL: () => solver,
                onMessage: { addListener: (fn: Listener) => (listener = fn) },
            },
            tabs: {
                create,
                update,
                sendMessage,
                SPLIT_VIEW_ID_NONE: -1,
                get: async (id: number) => {
                    const tab = tabs.get(id);
                    if (!tab) throw Error('No tab with id');
                    return tab;
                },
                onRemoved: { addListener() {} },
            },
            storage: {
                session: {
                    get: async () => storage,
                    set: async (values: Record<string, unknown>) => Object.assign(storage, values),
                },
            },
        },
    });
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'chrome', previous);
        else Reflect.deleteProperty(globalThis, 'chrome');
    });
    await import('./background.ts');
    const send = (
        type: string,
        query?: unknown,
        tab = first,
        context?: { previous?: string; turn?: number }
    ) =>
        new Promise<Reply>((respond) =>
            listener({ type, query, ...context }, { tab, url: solver }, respond)
        );
    const open = (query: unknown, tab = first) => send('open-google-search', query, tab);
    const read = (query?: string, tab = first) => send('read-google-search', query, tab);
    const visit = () => send('visit-google-search');

    assert.equal(
        listener!(
            { type: 'read-google-search' },
            { tab: first, url: 'https://www.google.com/search' },
            () => assert.fail()
        ),
        undefined
    );
    assert.deepEqual(await read(), { unavailable: true });
    assert.ok((await open({ url: 'https://example.com' })).error);
    assert.equal(create.mock.callCount(), 0);

    assert.deepEqual(await Promise.all([open('  Java   IO  '), open('C++')]), [
        { ok: true },
        { ok: true },
    ]);
    assert.equal(create.mock.callCount(), 1);
    assert.deepEqual(create.mock.calls[0].arguments[0], {
        url: 'https://www.google.com/search?udm=50&q=Java%20IO',
        windowId: 3,
        active: false,
        openerTabId: 1,
    });
    assert.deepEqual(update.mock.calls[0].arguments, [
        10,
        { url: 'https://www.google.com/search?udm=50&q=C%2B%2B' },
    ]);

    assert.deepEqual(sendMessage.mock.calls[0].arguments[1], {
        type: 'check-google-search',
        root: 'Java IO',
        current: 'Java IO',
    });
    sendMessage.mock.resetCalls();
    assert.deepEqual(await read('Java IO'), {});
    assert.equal(sendMessage.mock.callCount(), 0);
    assert.deepEqual(await read('C++'), {});
    assert.deepEqual(sendMessage.mock.calls[0].arguments, [
        10,
        { type: 'read-google-answer', query: 'C++' },
        { frameId: 0 },
    ]);
    const block = { type: 'code', text: 'std::cout' };
    answer = {
        text: 'std::cout',
        complete: true,
        blocks: [
            { ...block, html: 'discard' },
            { type: 'image', text: 'discard' },
        ],
        html: 'discard',
    };
    assert.deepEqual(await read('C++'), { text: 'std::cout', complete: true, blocks: [block] });
    answer = { unavailable: true };
    assert.deepEqual(await read(), { unavailable: true });
    assert.deepEqual(await visit(), { ok: true });
    assert.deepEqual(update.mock.calls.at(-1)?.arguments, [10, { active: true }]);

    assert.deepEqual(await read(undefined, second), { unavailable: true });
    await open('Python', second);
    await read('Python', second);
    assert.deepEqual(sendMessage.mock.calls.at(-1)?.arguments, [
        11,
        { type: 'read-google-answer', query: 'Python' },
        { frameId: 0 },
    ]);

    const follow = (query: string, previous: string, turn: number, tab = first) =>
        send('followup-google-search', query, tab, { previous, turn });
    const priorCalls = sendMessage.mock.callCount();
    const navigationCalls = update.mock.callCount();
    answer = { ok: true, after: 1 };
    const [accepted, duplicate] = await Promise.all([
        follow('C++', 'C++', 0),
        follow('C++', 'C++', 0),
    ]);
    assert.deepEqual(accepted, { ok: true });
    assert.ok(duplicate.error);
    assert.equal(sendMessage.mock.callCount(), priorCalls + 1);
    assert.deepEqual(sendMessage.mock.calls.at(-1)?.arguments, [
        10,
        {
            type: 'send-google-followup',
            query: 'C++',
            previous: 'C++',
            question: 'C++',
            after: undefined,
        },
        { frameId: 0 },
    ]);
    assert.deepEqual(await send('read-google-search', 'C++', first, { turn: 0 }), {});
    assert.equal(sendMessage.mock.callCount(), priorCalls + 1);
    answer = { text: 'second answer', complete: true };
    assert.deepEqual(await send('read-google-search', 'C++', first, { turn: 1 }), answer);
    assert.deepEqual(sendMessage.mock.calls.at(-1)?.arguments, [
        10,
        { type: 'read-google-answer', rootQuery: 'C++', query: 'C++', after: 1 },
        { frameId: 0 },
    ]);

    const question = '코드 설명\n    print(1)';
    answer = { error: 'Google 입력 칸을 찾을 수 없습니다.' };
    assert.deepEqual(await follow(question, 'C++', 1), answer);
    answer = { ok: true, after: 2 };
    assert.deepEqual(await follow(question, 'C++', 1), { ok: true });
    assert.deepEqual(sendMessage.mock.calls.at(-1)?.arguments, [
        10,
        { type: 'send-google-followup', query: 'C++', previous: 'C++', question, after: 1 },
        { frameId: 0 },
    ]);
    assert.ok((await follow('wrong', 'C++', 1)).error);
    assert.ok((await follow('wrong', 'C++', 2)).error);
    assert.ok((await follow('wrong', question, 2, second)).error);
    assert.equal(update.mock.callCount(), navigationCalls);
    const beforeUncertain = sendMessage.mock.callCount();
    answer = undefined;
    assert.match((await follow('한 번', question, 2)).error ?? '', /전송 여부/);
    assert.match((await follow('한 번', question, 2)).error ?? '', /전송 여부/);
    assert.equal(sendMessage.mock.callCount(), beforeUncertain + 1);
    answer = { text: 'existing answer' };
    assert.deepEqual(await send('read-google-search', question, first, { turn: 2 }), answer);

    // 사용자가 다른 창으로 옮기거나 닫은 탭을 다시 탐색하지 않는다.
    tabs.get(10)!.windowId = 4;
    assert.deepEqual(await read(), { unavailable: true });
    assert.ok((await visit()).error);
    await open('new');
    assert.equal(create.mock.callCount(), 3);
    tabs.delete(12);
    assert.deepEqual(await read(), { unavailable: true });
    await open('fresh');
    assert.equal(create.mock.callCount(), 4);
    sameSearch = false;
    const before = update.mock.callCount();
    await open('after navigation');
    assert.equal(create.mock.callCount(), 5);
    assert.equal(update.mock.callCount(), before);
});
