import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRunController } from './run-controller.ts';
import { createState } from './state.ts';
import type { TestCase } from './tests-view.ts';

test('실행 중 입력이 바뀌면 결과를 버리고 기대 출력만 바뀌면 새 기준으로 판정한다', async (t) => {
    const state = createState();
    state.current = { id: '28', runtime: 'python', label: 'Python 3' };
    const inputs: TestCase[] = ['a', 'b'].map((id) => ({
        id,
        kind: 'custom',
        label: id,
        input: '1',
        expected: '1',
    }));
    const opened: string[] = [];
    const cases = [...inputs];
    Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
    t.after(() => {
        Reflect.deleteProperty(globalThis, 'window');
    });
    const runner = createRunController({
        state,
        editor: { value: 'print(input())' },
        els: {
            runButton: {},
            stopButton: {},
            languageSelect: {},
            testList: { querySelector: () => null },
        },
        store: { saveCodeNow() {} },
        showToast: (message: string) => assert.fail(message),
        results: {
            allTests: () => cases.slice(),
            renderTests() {},
            renderOne() {},
            stageBegan() {},
            renderStatus() {},
            updateElapsed() {},
            setOpen: (id: string) => opened.push(id),
            judgeContext: () => ({ specialJudge: false, interactive: false }),
        },
        pool: {
            compile: async () => ({ ok: true }),
            run: async () => {
                cases[0] = { ...inputs[0], input: '7' };
                cases[1] = { ...inputs[1], expected: '2' };
                return {
                    status: 'ok',
                    timeMs: 1,
                    output: { stdout: '1', stderr: '', exitCode: 0, truncated: false },
                };
            },
        },
    } as unknown as Parameters<typeof createRunController>[0]);
    await runner.runTests();
    assert.equal(state.testStates.has('a'), false);
    assert.equal(state.testStates.get('b')?.phase, 'done');
    assert.deepEqual(opened, ['b']);
});
