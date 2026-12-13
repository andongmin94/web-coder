import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createRunController } from './run-controller.ts';
import { createResultsView } from './results-view.ts';
import { createState } from './state.ts';

function setup(t: TestContext, duringRun?: (input: string) => void) {
    const state = createState();
    state.current = { id: '28', runtime: 'python', label: 'Python 3' };
    state.customTests = ['a', 'b', 'c'].map((id) => ({ id, input: id, expected: id }));
    Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
    t.after(() => {
        Reflect.deleteProperty(globalThis, 'window');
    });
    const editor = { value: 'print(input())' };
    const results = createResultsView({ state, editor } as unknown as Parameters<
        typeof createResultsView
    >[0]);
    const ran: string[] = [];
    const runner = createRunController({
        state,
        editor,
        els: { languageSelect: {} },
        store: { saveCodeNow() {} },
        showToast: (message: string) => assert.fail(message),
        results: {
            allTests: results.allTests,
            renderTests() {},
            renderOne() {},
            stageBegan() {},
            renderStatus() {},
            updateElapsed() {},
            finishRun() {},
        },
        pool: {
            compile: async () => ({ ok: true }),
            run: async (_lang: unknown, _program: unknown, input: string) => {
                ran.push(input);
                duringRun?.(input);
                return {
                    status: 'ok',
                    timeMs: 1,
                    output: { stdout: input, stderr: '', exitCode: 0, truncated: false },
                };
            },
        },
    } as unknown as Parameters<typeof createRunController>[0]);
    return { runner, state, results, editor, ran };
}

test('실행 중 입력이 바뀌면 결과를 버리고 기대 출력만 바뀌면 새 기준으로 판정한다', async (t) => {
    const { state, runner, results } = setup(t, (input) => {
        if (input === 'a') state.customTests[0].input = '7';
        if (input === 'b') state.customTests[1].expected = '2';
    });
    await runner.runTests();
    assert.equal(state.testStates.has('a'), false);
    assert.equal(state.testStates.get('b')?.phase, 'done');
    assert.deepEqual([...results.failedIds()], ['b']);
});

test('실패만 재실행하면 같은 코드의 통과 결과만 유지한다', async (t) => {
    const { state, runner, results, editor, ran } = setup(t);
    state.customTests[0].expected = '1';
    state.customTests[2].expected = '2';
    await runner.runTests();
    ran.length = 0;
    await runner.runTests(results.failedIds());
    assert.deepEqual(ran, ['a', 'c']);
    assert.deepEqual(results.doneVerdicts(), ['fail', 'pass', 'fail']);
    editor.value += '\n';
    await runner.runTests(results.failedIds());
    assert.deepEqual(results.doneVerdicts(), ['fail', 'fail']);
    assert.equal(state.testStates.has('b'), false);
});
