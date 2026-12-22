// 솔버 iframe 진입점 (확장 페이지, BOJ 페이지 위에 전체 화면으로 뜸)
// 여기서는 모듈을 만들어 서로 잇고, 초기화·언어 바꾸기·화면 전역 단축키와 BOJ 페이지와의 메시지만 다룹니다.
// - state.ts: 상태            - code-store.ts: 코드·내 테스트 저장, 다른 탭과 맞추기
// - results-view.ts: 결과 패널  - run-controller.ts: 실행
// - submit-flow.ts: 제출       - templates.ts: 내 템플릿
// - problem-pane.ts: 문제 패널  - intel-registry.ts: 언어별 인텔리센스
import 'katex/dist/katex.min.css';
import './solver.css';
import {
    isBojOrigin,
    type ParentToSolver,
    type ProblemData,
    type SolverToParent,
    type SubmitFormData,
} from '../shared/protocol.ts';
import { RUNTIMES, resolveLanguages, type ResolvedLanguage } from '../shared/languages.ts';
import { RunnerPool } from '../runner/pool.ts';
import { createCodeStore } from './code-store.ts';
import { failureMessage, watchConnection } from './connection.ts';
import { chooseInitialLanguage, codeAfterSwitch } from './decisions.ts';
import { h } from './dom.ts';
import { CodeEditor } from './editor.ts';
import { setupEditorSettings } from './editor-settings.ts';
import { els } from './elements.ts';
import { createIntelRegistry } from './intel-registry.ts';
import { setupLanguagePicker } from './language-picker.ts';
import { createProblemPane } from './problem-pane.ts';
import { renderSampleExplanation } from './problem-view.ts';
import { createResultsView } from './results-view.ts';
import { createRunController } from './run-controller.ts';
import { setupSplit } from './split.ts';
import { createState } from './state.ts';
import { storage } from './storage.ts';
import { createSubmitFlow } from './submit-flow.ts';
import { templateCursor } from './template-cursor.ts';
import { setupTemplates, templateFor } from './templates.ts';
import { showToast } from './toast.ts';
import { setupWebSearch } from './web-search.ts';
import { createResultsCollapse } from './results-collapse.ts';

// ── 임베드 위치 확인 ─────────────────────────────────────────────
const parentOrigin = location.ancestorOrigins?.[0];
if (window.parent === window || !isBojOrigin(parentOrigin)) {
    document.body.textContent = '웹 코더는 백준 제출 페이지 안에서만 동작합니다.';
    throw new Error('not embedded in BOJ');
}

const bojOrigin: string = parentOrigin!;
const send = (message: SolverToParent) => window.parent.postMessage(message, bojOrigin);

/** Mac에서는 Ctrl+B가 에디터의 '커서 왼쪽'이라 문제 접기는 Cmd+B로 받습니다. */
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

// ── 모듈 잇기 ────────────────────────────────────────────────────
// 서로 부르는 것(편집 → 저장 → 상태 줄, 카드 → 실행)은 아래에서 만든 뒤에 불리므로 화살표 함수로 늦게 잇습니다.
const pool = new RunnerPool();
const state = createState();

const editor = new CodeEditor(els.editor, {
    onChange: () => store.scheduleSave(),
    onRun: () => runTests(),
    onSubmit: () => submitFlow.requestSubmit(),
    onNotice: (message) => showToast(message, 'error'),
});

const store = createCodeStore({
    state,
    editor,
    showToast,
    afterCodeSaved: () => {
        if (!state.stage) results.renderStatus();
    },
    onTestsChangedElsewhere: () => results.renderTests(),
    editingTests: () => els.testList.contains(document.activeElement),
});

const results = createResultsView({
    state,
    els,
    editor,
    store,
    runOne: (id) => runTests(new Set([id])),
    sampleExplanation: renderSampleExplanation,
});

const runner = createRunController({ state, els, editor, pool, store, results, showToast });
const submitFlow = createSubmitFlow({ state, els, editor, store, results, showToast, send });
const { intelFor } = createIntelRegistry(pool);
const templates = setupTemplates({ state, els, editor, store, intelFor, showToast });
const problemPane = createProblemPane({ state, els, editor, results, bojOrigin });
/** 언어 상자 (BOJ 제출 페이지와 같은 모양, 값은 els.languageSelect에) */
const languagePicker = setupLanguagePicker(els.languageSelect);

// ── 언어 ─────────────────────────────────────────────────────────
/** 언어를 빠르게 연달아 바꿀 때 늦게 끝난 앞의 전환을 버리기 위한 번호 */
let switchSeq = 0;
let preserveNativeSource = false;

const switchLanguage = async (lang: ResolvedLanguage, initialCode?: string) => {
    const seq = ++switchSeq;
    state.switching = true;
    els.submitButton.disabled = true;
    submitFlow.closeConfirm();
    if (state.current) store.saveCodeNow();
    els.languageSelect.value = lang.id;
    languagePicker.refresh();

    let saved: string | undefined;
    let template: string;
    try {
        saved =
            initialCode ??
            (state.problemId ? await storage.getCode(state.problemId, lang.id) : undefined);
        template = await templateFor(lang.runtime);
    } catch {
        if (seq === switchSeq) {
            els.languageSelect.value = state.current?.id ?? '';
            languagePicker.refresh();
            showToast(
                failureMessage('코드를 불러오지 못했습니다. 언어를 다시 선택해 주세요.'),
                'error'
            );
        }
        return;
    } finally {
        if (seq === switchSeq) {
            state.switching = false;
            els.submitButton.disabled = state.submitting;
        }
    }
    // 연속으로 전환하면 마지막 요청만 에디터와 제출 언어를 바꿉니다.
    if (seq !== switchSeq) return;
    const { code, from } = codeAfterSwitch({
        saved,
        current: state.current?.runtime === lang.runtime ? editor.value : undefined,
        template,
    });
    const cursor =
        from === 'template' ? templateCursor(code) : from === 'current' ? editor.cursor : undefined;
    state.current = lang;
    editor.load(code, RUNTIMES[lang.runtime], intelFor(lang), cursor);
    store.codeLoaded(from !== 'current');
    const heap = lang.runtime === 'java' || lang.runtime === 'javascript' ? ' · 힙 측정 불가' : '';
    els.runtimeLabel.textContent = `제출 ${lang.label} · 로컬 ${RUNTIMES[lang.runtime].engine}${heap}`;
    els.runtimeLabel.title = els.runtimeLabel.textContent;
    if (state.problemId && initialCode === undefined)
        void storage
            .setProblemLanguage(state.problemId, lang.id)
            .catch(() => showToast('이 문제의 언어를 저장하지 못했습니다.', 'error'));
    void templates.updateTemplateMenu();
    pool.warmUp(lang, code);

    state.resultsKey = null;
    state.compileMessage = null;
    state.testStates.clear();
    state.lastTiming = null;
    results.renderTests();
};

// ── 초기화 ───────────────────────────────────────────────────────
const init = async (data: {
    problemId: string;
    problem: ProblemData | null;
    problemError?: string;
    form: SubmitFormData;
    notice?: string;
}) => {
    state.problemId = data.problemId;
    problemPane.renderHeader();
    if (data.problem) problemPane.applyProblem(data.problem);
    else problemPane.showMissing();

    // 공개 설정
    els.codeOpenSelect.replaceChildren(
        ...data.form.codeOpenOptions.map((o) => h('option', { value: o.value }, o.label))
    );
    // 백준에서 이미 고른 공개 범위를 우선하고, 선택이 없을 때만 공개로 시작합니다.
    state.codeOpenValue =
        data.form.codeOpenValue ??
        data.form.codeOpenOptions.find((o) => /^(공개|public)$/i.test(o.label))?.value ??
        null;
    if (state.codeOpenValue) els.codeOpenSelect.value = state.codeOpenValue;
    else els.codeOpenSelect.selectedIndex = -1;
    (els.codeOpenSelect.closest('.menu-row') as HTMLElement).hidden =
        data.form.codeOpenOptions.length === 0;

    // 언어
    state.languages = resolveLanguages(data.form.languages);
    if (!state.languages.length) {
        els.panes.replaceChildren(
            h('div', { class: 'notice-card' }, [
                h('strong', {}, '로컬 실행을 지원하지 않는 문제입니다'),
                h(
                    'span',
                    {},
                    '이 문제는 웹 코더가 지원하는 언어(C++, Python 3, node.js, Java)로 제출할 수 없습니다.'
                ),
                h('br'),
                h(
                    'button',
                    {
                        class: 'btn btn-primary',
                        type: 'button',
                        onclick: () => send({ type: 'restore' }),
                    },
                    'BOJ 기본 화면으로'
                ),
            ])
        );
        return;
    }
    els.languageSelect.replaceChildren(
        ...state.languages.map((l) => h('option', { value: l.id }, l.label))
    );

    state.customTests = state.problemId ? await storage.getCustomTests(state.problemId) : [];

    const [prefs, previous] = await Promise.all([
        storage.getPrefs(),
        state.problemId ? storage.getProblemLanguage(state.problemId) : undefined,
    ]);
    const choice = chooseInitialLanguage(
        state.languages,
        data.form,
        prefs.lastLanguageLabel,
        previous
    );
    preserveNativeSource = choice.unsupportedSource;
    await switchLanguage(choice.language, choice.initialCode);
    if (choice.unsupportedSource) {
        const label = data.form.languages.find((l) => l.id === data.form.selectedLanguageId)?.label;
        showToast(
            `이 제출의 언어${label ? `(${label})` : ''}는 지원하지 않습니다. 닫으면 백준의 원래 코드를 유지합니다.`
        );
    }
    if (data.notice) showToast(data.notice, 'error');
    editor.focus();
};

// ── 이벤트 연결 ─────────────────────────────────────────────────
const restore = () => {
    store.saveCodeNow();
    // 편집한 코드를 원래 폼에 옮겨 둡니다. 그러지 않으면 원래 폼에 남은 옛 코드가 제출되거나,
    // 웹 코더를 다시 열 때 그 옛 코드가 저장해 둔 코드를 덮어씁니다.
    send(
        state.current && !preserveNativeSource
            ? {
                  type: 'restore',
                  languageId: state.current.id,
                  source: editor.value,
                  codeOpen: state.codeOpenValue,
              }
            : { type: 'restore' }
    );
};

els.languageSelect.addEventListener('change', () => {
    const lang = state.languages.find((l) => l.id === els.languageSelect.value);
    if (!lang || state.submitting) return;
    // 사용자가 직접 고른 언어만 기억합니다. (그 언어가 없는 문제에서 자동으로 고른 언어가
    // 다른 문제의 기본 언어를 바꾸지 않게)
    void storage.updatePrefs({ lastLanguageLabel: lang.label });
    void switchLanguage(lang);
});
els.codeOpenSelect.addEventListener(
    'change',
    () => (state.codeOpenValue = els.codeOpenSelect.value)
);
els.runButton.addEventListener('click', () => (state.stage ? runner.stopTests() : runTests()));
els.retryFailed.addEventListener('click', () => {
    if (!state.stage) runTests(results.failedIds());
});
els.closeButton.addEventListener('click', restore);
els.addTestButton.addEventListener('click', results.addTest);

els.settingsButton.addEventListener('click', () => {
    const { settingsPanel, settingsButton } = els;
    settingsPanel.hidden = !settingsPanel.hidden;
    settingsButton.setAttribute('aria-expanded', String(!settingsPanel.hidden));
    submitFlow.closeConfirm();
    if (settingsPanel.hidden) return;
    // 좁은 화면에서는 결과 패널이 아래쪽이라, 아래 공간이 모자라면 위로 엽니다.
    const button = settingsButton.getBoundingClientRect();
    const below = window.innerHeight - button.bottom - 12;
    const above = button.top - 12;
    const up = settingsPanel.scrollHeight > below && above > below;
    settingsPanel.classList.toggle('menu-up', up);
    settingsPanel.style.maxHeight = `${Math.max(160, up ? above : below)}px`;
});
document.addEventListener('click', (e) => {
    const target = e.target as Node;
    const { settingsPanel, settingsButton, confirmBox, submitButton } = els;
    if (
        !settingsPanel.hidden &&
        !settingsPanel.contains(target) &&
        !settingsButton.contains(target)
    ) {
        settingsPanel.hidden = true;
        settingsButton.setAttribute('aria-expanded', 'false');
    }
    if (!confirmBox.hidden && !confirmBox.contains(target) && !submitButton.contains(target))
        submitFlow.closeConfirm();
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        els.settingsPanel.hidden = true;
        els.settingsButton.setAttribute('aria-expanded', 'false');
        submitFlow.closeConfirm();
    }
    // Ctrl+B: 문제 패널 접기/펼치기 (에디터 안에서도)
    if (
        (IS_MAC ? e.metaKey : e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'b'
    ) {
        e.preventDefault();
        problemPane.toggleProblem();
        return;
    }
    // 에디터 밖에 포커스가 있어도 단축키가 동작하게 합니다. (에디터 안에서는 에디터가 처리)
    if (
        e.key === 'Enter' &&
        (e.ctrlKey || e.metaKey) &&
        !(e.target as HTMLElement).closest('.cm-editor')
    ) {
        e.preventDefault();
        if (e.shiftKey) submitFlow.requestSubmit();
        else runTests();
    }
});
const resultsCollapse = createResultsCollapse(els, editor);
const search = setupWebSearch(els, showToast);
watchConnection(els, () => editor.value);
// CodeMirror의 Ctrl+G(줄 이동)도 열리지 않게 편집기보다 먼저 Ctrl+Alt+G를 받습니다.
document.addEventListener(
    'keydown',
    (e) => {
        if (!(IS_MAC ? e.metaKey : e.ctrlKey) || !e.altKey || e.shiftKey || e.code !== 'KeyG')
            return;
        e.preventDefault();
        e.stopPropagation();
        const word = editor.selectedWord();
        if (word) search.setQuery(word);
        resultsCollapse.expand();
        els.webSearchInput.focus();
        els.webSearchInput.select();
    },
    true
);
function runTests(only?: ReadonlySet<string>) {
    if (state.stage) return;
    resultsCollapse.expand();
    void runner.runTests(only);
}
els.webSearchInput.addEventListener('keydown', (e) => {
    // Esc: 검색 칸을 비우고 에디터로 돌아갑니다.
    if (e.key === 'Escape') {
        search.setQuery('');
        editor.focus();
    }
});

window.addEventListener('beforeunload', store.saveCodeNow);

void storage.getPrefs().then((prefs) => {
    setupSplit(prefs);
    problemPane.setProblemCollapsed(prefs.problemCollapsed === true);
    resultsCollapse.set(prefs.resultsCollapsed === true);
});
results.renderStatus();

// ── BOJ 페이지와의 메시지 ────────────────────────────────────────
let initialized = false;
window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window.parent || event.origin !== bojOrigin) return;
    const message = event.data as ParentToSolver;
    // init은 한 번만 받습니다. (BOJ 페이지의 다른 스크립트가 보낸 두 번째 init으로 문제가 바뀌지 않게)
    if (message.type === 'init') {
        if (initialized) return;
        initialized = true;
        void init(message);
    } else if (message.type === 'submit-result')
        submitFlow.onSubmitResult(message.ok, message.message);
    else if (message.type === 'problem' && message.problem.id === state.problemId)
        problemPane.applyProblem(message.problem);
});

send({ type: 'ready' });

setupEditorSettings(editor, showToast);
