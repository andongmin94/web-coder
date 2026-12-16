// 결과 패널: 예제·내 테스트 카드 목록과 상태 줄 (카드 하나의 모양은 tests-view.ts)
import { judgeMemoryLimitMB, problemTimeLimitMs, type RuntimeKey } from '../shared/languages.ts';
import type { ProblemData } from '../shared/protocol.ts';
import type { Preview } from '../runner/output.ts';
import type { CodeStore } from './code-store.ts';
import { verdictSummary } from './decisions.ts';
import { h } from './dom.ts';
import type { CodeEditor } from './editor.ts';
import type { Elements } from './elements.ts';
import { linkifyLocations } from './locations.ts';
import { resultKeyOf, type SolverState } from './state.ts';
import {
    isBadVerdict,
    renderTest,
    showPreview,
    verdictOf,
    type JudgeContext,
    type TestCase,
    type Verdict,
} from './tests-view.ts';

const RUNTIME_NAME: Record<RuntimeKey, string> = {
    cpp: 'C++ 컴파일러',
    python: 'Python 실행기',
    javascript: 'node.js 실행기',
    java: 'Java 컴파일러',
};

const formatDuration = (ms: number) =>
    ms >= 1000 ? `${(ms / 1000).toFixed(1)}초` : `${Math.max(0, Math.round(ms))}ms`;

/** 내 테스트 id (같은 밀리초에 두 번 만들어도 겹치지 않게) */
let testIdSeq = 0;
export const newTestId = () => `custom-${Date.now()}-${++testIdSeq}`;

export const createResultsView = (deps: {
    state: SolverState;
    els: Elements;
    editor: CodeEditor;
    store: CodeStore;
    /** 카드의 "이 테스트만 실행" */
    runOne: (id: string) => void;
    /** 예제 n(1부터)의 해설 (problem-view.ts. 브라우저에서만 불러올 수 있어 밖에서 받습니다) */
    sampleExplanation: (problem: ProblemData, n: number) => HTMLElement | null;
}) => {
    const { state, els, editor, store } = deps;

    const allTests = (): TestCase[] => [
        ...(state.problem?.samples ?? []).map((s, i) => ({
            id: `sample-${i}`,
            kind: 'sample' as const,
            label: `예제 ${i + 1}`,
            input: s.input,
            expected: s.output,
        })),
        ...state.customTests.map((t, i) => ({
            id: t.id,
            kind: 'custom' as const,
            label: `내 테스트 ${i + 1}`,
            input: t.input,
            expected: t.expected,
        })),
    ];

    const judgeContext = (): JudgeContext => {
        const { problem, current } = state;
        return {
            specialJudge: problem?.isSpecialJudge ?? false,
            tolerance: problem?.tolerance ?? null,
            toleranceMode: problem?.toleranceMode ?? 'either',
            interactive: problem?.kind === 'interactive',
            memoryLimitMB:
                current && problem?.memoryLimitMB
                    ? judgeMemoryLimitMB(current, problem.memoryLimitMB)
                    : null,
        };
    };

    /** 지금 언어에 BOJ가 적용하는 시간 제한. 문제 정보가 없으면 null (경고를 띄우지 않음) */
    const judgeLimitMs = () => {
        const { problem, current } = state;
        return current && problem?.timeLimitSec
            ? problemTimeLimitMs(current, { ...problem, timeLimitSec: problem.timeLimitSec })
            : null;
    };

    /** 예제는 펼친 채로 시작하고(접은 것만 기억), 내 테스트는 펼친 것만 기억합니다. */
    const isOpen = (id: string) =>
        id.startsWith('sample-') ? !state.closedSamples.has(id) : state.openTests.has(id);
    const setOpen = (id: string, open: boolean) => {
        if (id.startsWith('sample-')) {
            if (open) state.closedSamples.delete(id);
            else state.closedSamples.add(id);
        } else if (open) state.openTests.add(id);
        else state.openTests.delete(id);
    };

    /** 에러의 소스 위치를 누르면 에디터의 그 줄로 갑니다. */
    const jumpToSource = (line: number, column: number | null) => editor.goTo(line, column);

    const cardFor = (id: string) =>
        els.testList.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);

    const callbacks = {
        onJumpToSource: jumpToSource,
        onRunOne: (test: TestCase) => deps.runOne(test.id),
        explanationOf: (test: TestCase) => {
            const n = /^sample-(\d+)$/.exec(test.id)?.[1];
            return n && state.problem
                ? deps.sampleExplanation(state.problem, Number(n) + 1)
                : null;
        },
        onToggle: (id: string) => {
            setOpen(id, !isOpen(id));
            const test = allTests().find((t) => t.id === id);
            if (test) renderOne(test);
        },
        onReplaceCustom: (id: string, patch: { input?: string; expected?: string }) => {
            cardFor(id)?.querySelector('.test-body')?.remove();
            callbacks.onChangeCustom(id, patch);
        },
        onChangeCustom: (id: string, patch: { input?: string; expected?: string }) => {
            state.customTests = state.customTests.map((t) =>
                t.id === id ? { ...t, ...patch } : t
            );
            // 입력이 바뀌면 그 결과는 더 이상 이 테스트의 결과가 아닙니다. (기대 출력만 바뀌면 다시 판정)
            if (patch.input !== undefined) state.testStates.delete(id);
            store.scheduleTestsSave();
            const test = allTests().find((t) => t.id === id);
            if (test) renderOne(test);
        },
        onDuplicate: (test: TestCase) => {
            const id = newTestId();
            state.customTests = [
                ...state.customTests,
                { id, input: test.input, expected: test.expected },
            ];
            state.openTests.add(id);
            store.saveTestsImmediately();
            renderTests();
            const card = els.testList.querySelector(`[data-id="${id}"]`);
            card?.scrollIntoView({ block: 'nearest' });
            card?.querySelector('textarea')?.focus();
        },
        onDeleteCustom: (id: string) => {
            state.customTests = state.customTests.filter((t) => t.id !== id);
            state.testStates.delete(id);
            state.openTests.delete(id);
            store.saveTestsImmediately();
            renderTests();
        },
    };

    /** "+ 테스트": 빈 내 테스트를 추가하고 입력 칸으로 */
    const addTest = () => {
        const id = newTestId();
        state.customTests = [...state.customTests, { id, input: '', expected: '' }];
        state.openTests.add(id);
        store.saveTestsImmediately();
        renderTests();
        els.testList.querySelector<HTMLTextAreaElement>(`[data-id="${id}"] textarea`)?.focus();
    };

    const renderCard = (t: TestCase, existing?: HTMLElement) =>
        renderTest(
            t,
            state.testStates.get(t.id) ?? { phase: 'idle' },
            isOpen(t.id),
            judgeContext(),
            judgeLimitMs(),
            callbacks,
            existing
        );

    const renderTests = (keepInputs = false) => {
        const tests = allTests();
        if (keepInputs) {
            for (const test of tests) {
                const card = cardFor(test.id);
                if (card) renderCard(test, card);
            }
            renderStatus();
            return;
        }
        els.testList.replaceChildren(
            ...(tests.length
                ? tests.map((test) => renderCard(test))
                : [
                      h(
                          'p',
                          { class: 'empty' },
                          state.problem
                              ? '예제가 없습니다. 테스트를 추가해 보세요.'
                              : '문제 페이지를 열면 예제가 여기에 나타납니다.'
                      ),
                  ])
        );
        renderStatus();
    };

    /** 한 카드만 다시 그립니다 (입력 중인 다른 카드의 포커스를 지키기 위해). */
    const renderOne = (test: TestCase) => {
        const card = cardFor(test.id);
        if (card) renderCard(test, card);
        renderStatus();
    };

    const failedIds = () =>
        new Set(
            allTests()
                .filter((test) => {
                    const s = state.testStates.get(test.id);
                    if (s?.phase !== 'done') return false;
                    const verdict = verdictOf(test, s.result, judgeContext());
                    return isBadVerdict(verdict) || verdict === 'engine-error';
                })
                .map((test) => test.id)
        );

    const finishRun = (only?: ReadonlySet<string>) => {
        const failed = [...failedIds()].filter((id) => !only || only.has(id));
        for (const id of failed) setOpen(id, true);
        renderTests(true);
        if (
            !state.cancelRequested &&
            failed.length &&
            !els.testList.contains(document.activeElement)
        )
            cardFor(failed[0])?.scrollIntoView({ block: 'nearest' });
        const summary = els.statusBox.querySelector('.status-pass, .status-fail');
        if (summary && !matchMedia('(prefers-reduced-motion: reduce)').matches)
            summary.animate(
                [
                    { opacity: 0, transform: 'translateY(3px)' },
                    { opacity: 1, transform: 'none' },
                ],
                { duration: 180, easing: 'ease-out' }
            );
    };

    const updatePreview = (id: string, output: Preview) => {
        const s = state.testStates.get(id);
        if (s?.phase !== 'running') return;
        s.preview = output;
        if (!isOpen(id)) return;
        const card = cardFor(id);
        if (card) showPreview(card, output);
    };

    const doneVerdicts = (): Verdict[] =>
        allTests().flatMap((t) => {
            const s = state.testStates.get(t.id);
            return s?.phase === 'done' ? [verdictOf(t, s.result, judgeContext())] : [];
        });

    const timingText = () => {
        const timing = state.lastTiming;
        if (!timing) return null;
        const parts: string[] = [];
        if (timing.compileMs !== null) {
            parts.push(
                timing.compileMs < 30
                    ? '컴파일 결과 재사용'
                    : `컴파일 ${formatDuration(timing.compileMs)}${timing.firstLoad ? ' (컴파일러 불러오기 포함)' : ''}`
            );
        }
        if (timing.runMs !== null) parts.push(`실행 ${formatDuration(timing.runMs)}`);
        return parts.length ? parts.join(' · ') : null;
    };

    /** 실행(불러오기·컴파일 포함)을 시작한 시각 */
    let stageStarted = 0;
    const elapsedText = () => {
        const elapsed = performance.now() - stageStarted;
        return elapsed >= 1000 ? `${(elapsed / 1000).toFixed(1)}초` : '';
    };
    const stageBegan = () => (stageStarted = performance.now());
    /** 경과 시간 칸의 글자만 바꿉니다. (화면 낭독기가 상태 줄 전체를 다시 읽지 않게) */
    const updateElapsed = () => {
        const span = els.statusBox.querySelector('.status-elapsed');
        if (span) span.textContent = elapsedText();
    };

    const renderStatus = () => {
        const { stage, current, compileMessage } = state;
        const parts: (Node | string)[] = [];
        els.runButton.classList.toggle('btn-danger-soft', !!stage);
        els.runButton.classList.toggle('btn-primary', !stage);
        els.runButton.textContent = stage ? '중단' : '실행';
        els.runButton.title = stage ? '실행 중단' : '예제 실행 (Ctrl+Enter)';
        let showRetry = !!stage && !els.retryFailed.hidden;
        if (stage) {
            parts.push(h('span', { class: 'spinner', 'aria-hidden': 'true' }));
            if (stage.kind === 'loading' && current) {
                parts.push(
                    h('span', {}, `${RUNTIME_NAME[current.runtime]} 불러오는 중`),
                    h('span', { class: 'status-sub' }, '처음 한 번만 몇 초 걸립니다')
                );
            } else if (stage.kind === 'compiling') {
                parts.push(h('span', {}, '컴파일 중'));
            } else {
                parts.push(h('span', {}, `실행 중 ${stage.done ?? 0}/${stage.total ?? 0}`));
            }
            // 1초가 넘으면 경과 시간을 보여 줍니다. (시간 초과가 날 코드도 멈춘 게 아님을 알 수 있게)
            // 화면 낭독기가 0.2초마다 상태 줄 전체를 다시 읽지 않도록 경과 시간은 읽지 않는 칸에 두고
            // 그 칸의 글자만 바꿉니다. (updateElapsed)
            parts.push(
                h(
                    'span',
                    { class: 'status-sub status-elapsed', 'aria-hidden': 'true' },
                    elapsedText()
                )
            );
        } else if (compileMessage?.kind === 'error') {
            parts.push(h('span', { class: 'status-fail' }, '✕ 컴파일 에러'));
            const timing = timingText();
            if (timing) parts.push(h('span', { class: 'status-sub' }, timing));
        } else {
            const verdicts = doneVerdicts();
            if (verdicts.length === 0) {
                // 실행 단축키는 에디터 아래 막대에 있으므로 여기서는 무엇을 돌릴지만 알려 줍니다.
                const samples = state.problem?.samples.length ?? 0;
                const custom = state.customTests.length;
                parts.push(
                    h(
                        'span',
                        { class: 'status-hint' },
                        custom ? `예제 ${samples}개 · 내 테스트 ${custom}개` : `예제 ${samples}개`
                    )
                );
            } else {
                const total = (state.problem?.samples.length ?? 0) + state.customTests.length;
                const summary = verdictSummary(verdicts, total);
                showRetry = summary.className === 'status-fail';
                parts.push(h('span', { class: summary.className }, summary.text));
                const timing = timingText();
                if (timing) parts.push(h('span', { class: 'status-sub' }, timing));
                // 결과를 낸 뒤 코드를 고쳤으면, 이 결과가 지금 코드의 것이 아님을 알립니다.
                if (
                    current &&
                    state.resultsKey !== null &&
                    state.resultsKey !== resultKeyOf(current.id, editor.value)
                )
                    parts.push(
                        h(
                            'span',
                            { class: 'status-sub status-stale' },
                            '코드를 고친 뒤 아직 실행하지 않음'
                        )
                    );
            }
        }
        if (!showRetry && document.activeElement === els.retryFailed)
            els.runButton.focus({ preventScroll: true });
        els.retryFailed.hidden = !showRetry;
        els.retryFailed.setAttribute('aria-disabled', String(!!stage));
        els.statusBox.replaceChildren(...parts);

        els.compileBox.hidden = !compileMessage;
        if (compileMessage) {
            els.compileBox.className = `compile-box compile-${compileMessage.kind}`;
            els.compileBox.replaceChildren(
                h('h3', {}, compileMessage.kind === 'error' ? '컴파일 에러' : '컴파일 경고'),
                h('pre', {}, linkifyLocations(compileMessage.text, jumpToSource))
            );
        }
    };

    return {
        allTests,
        failedIds,
        finishRun,
        addTest,
        renderTests,
        renderOne,
        updatePreview,
        renderStatus,
        doneVerdicts,
        stageBegan,
        updateElapsed,
    };
};

export type ResultsView = ReturnType<typeof createResultsView>;
