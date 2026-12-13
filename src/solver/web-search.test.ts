import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openSearchWindow, searchQuery, searchUrl } from './web-search.ts';

test('검색어는 친 그대로 (공백만 정리)', () => {
    assert.equal(searchQuery('  길이   재는 거 '), '길이 재는 거');
    assert.equal(searchQuery('   '), '');
});

test('구글 AI 모드로 열고, 주소에 넣을 때 특수 문자를 바꿈', () => {
    assert.equal(searchUrl('C++ a&b'), 'https://www.google.com/search?udm=50&q=C%2B%2B%20a%26b');
});

test('팝업을 재사용하고, 같은 질문과 빈 검색은 대화를 새로고침하지 않는다', async (t) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'chrome', previous);
        else Reflect.deleteProperty(globalThis, 'chrome');
    });
    const data: Record<string, unknown> = {};
    const source = { left: 0, top: 0, width: 1250, height: 880, incognito: false };
    let popup = { id: 1, type: 'popup', state: 'normal', incognito: false, tabs: [{ id: 2 }] };
    const create = t.mock.fn(async (options: chrome.windows.CreateData) => {
        assert.equal(options.type, 'popup');
        assert.ok(options.width! < source.width && options.height! < source.height);
        return popup;
    });
    const focus = t.mock.fn(async (_id: number, _options: chrome.windows.UpdateInfo) => popup);
    const navigate = t.mock.fn(async (_id: number, _options: chrome.tabs.UpdateProperties) => {});
    Object.defineProperty(globalThis, 'chrome', {
        configurable: true,
        value: {
            windows: {
                getCurrent: async () => source,
                get: async (id: number) => {
                    if (popup.id !== id) throw new Error('닫힌 창');
                    return popup;
                },
                create,
                update: focus,
            },
            tabs: { update: navigate },
            storage: {
                session: {
                    get: async () => structuredClone(data),
                    set: async (obj: object) => Object.assign(data, obj),
                    remove: async (key: string) => Reflect.deleteProperty(data, key),
                },
            },
        },
    });
    await openSearchWindow('');
    assert.equal(create.mock.callCount(), 0);
    await openSearchWindow('12');
    assert.equal(create.mock.calls[0].arguments[0].url, searchUrl('12'));
    popup.state = 'minimized';
    await openSearchWindow('12');
    assert.deepEqual(focus.mock.calls[0].arguments, [1, { focused: true, state: 'normal' }]);
    await openSearchWindow('');
    assert.equal(navigate.mock.callCount(), 0);
    await openSearchWindow('C++');
    assert.equal(create.mock.callCount(), 1);
    assert.deepEqual(navigate.mock.calls[0].arguments, [2, { url: searchUrl('C++') }]);
    popup.tabs = [{ id: 3 }];
    await openSearchWindow('새 질문');
    assert.equal(navigate.mock.callCount(), 1);
    assert.equal(create.mock.callCount(), 2);
    popup = { ...popup, id: 4 };
    await openSearchWindow('새 질문');
    assert.equal(create.mock.callCount(), 3);
});
