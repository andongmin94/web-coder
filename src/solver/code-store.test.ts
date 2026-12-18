import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { createCodeStore } from './code-store.ts';
import { createState } from './state.ts';
import type { CodeEditor } from './editor.ts';

test('수정 제출을 보기만 하면 초안을 유지하고 실패한 저장은 같은 내용도 다시 쓴다', async (t) => {
    const db: Record<string, unknown> = { 'code:1000:28': 'draft' };
    let fail = false;
    const set = t.mock.fn(async (items: Record<string, unknown>) => {
        if (fail) throw new Error('storage busy');
        Object.assign(db, items);
    });
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
    Object.defineProperty(globalThis, 'chrome', {
        configurable: true,
        value: {
            runtime: { id: 'webcoder' },
            storage: { local: { set }, onChanged: { addListener() {} } },
        },
    });
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'chrome', previous);
        else Reflect.deleteProperty(globalThis, 'chrome');
    });

    const state = createState();
    state.problemId = '1000';
    state.current = { id: '28', runtime: 'python', label: 'Python 3' };
    const editor = { value: 'old submission' };
    const showToast = t.mock.fn();
    const store = createCodeStore({
        state,
        editor: editor as CodeEditor,
        showToast,
        afterCodeSaved() {},
        onTestsChangedElsewhere() {},
        editingTests: () => false,
    });
    store.codeLoaded();
    store.saveCodeNow();
    assert.equal(set.mock.callCount(), 0);
    assert.equal(db['code:1000:28'], 'draft');

    editor.value = 'edited';
    state.customTests = [{ id: 'a', input: '1', expected: '2' }];
    fail = true;
    store.saveTestsImmediately();
    store.saveCodeNow();
    await setImmediate();
    assert.equal(showToast.mock.callCount(), 1);
    assert.equal(db['code:1000:28'], 'draft');
    fail = false;
    store.saveCodeNow();
    store.saveCodeNow();
    await setImmediate();
    assert.equal(db['code:1000:28'], 'edited');
    assert.deepEqual(db['tests:1000'], state.customTests);
    store.saveCodeNow();
    assert.equal(set.mock.callCount(), 4);

    // 확장이 다시 로드되면 chrome.storage는 부르는 순간 예외를 던집니다. 실행·제출이 멈추지 않고 알려야 합니다.
    Object.defineProperty(globalThis, 'chrome', {
        configurable: true,
        value: {
            runtime: {},
            get storage() {
                throw new Error('Extension context invalidated.');
            },
        },
    });
    editor.value = 'edited again';
    store.saveCodeNow();
    await setImmediate();
    assert.equal(showToast.mock.callCount(), 2);
    assert.match(String(showToast.mock.calls[1].arguments[0]), /새로고침/);
});
