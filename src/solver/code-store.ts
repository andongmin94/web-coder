// 코드와 내 테스트 저장 (chrome.storage.local), 다른 탭과 맞추기
//
// 코드는 고칠 때마다 0.4초 모아서, 내 테스트도 칸에 입력할 때마다가 아니라 모아서 저장합니다.
// 에디터에 불러온 코드와 마지막 저장에 성공한 코드를 기준으로 변경을 감지합니다.
// 과거 제출을 확인하거나 실행하기만 했을 때는 작성 중인 다른 초안을 덮어쓰지 않습니다.
import { failureMessage } from './connection.ts';
import type { CodeEditor } from './editor.ts';
import type { SolverState } from './state.ts';
import { storage, type CustomTest } from './storage.ts';
import type { ShowToast } from './toast.ts';

const SAVE_DELAY_MS = 400;

export const createCodeStore = (deps: {
    state: SolverState;
    editor: CodeEditor;
    showToast: ShowToast;
    /** 코드를 저장한 뒤 (상태 줄의 "고친 뒤 실행 안 함" 표시 갱신) */
    afterCodeSaved: () => void;
    /** 다른 탭이 내 테스트를 바꿨을 때 */
    onTestsChangedElsewhere: () => void;
    /** 지금 내 테스트 칸을 고치는 중인지 (그때는 다른 탭의 변경으로 다시 그리지 않음) */
    editingTests: () => boolean;
}) => {
    const { state, editor, showToast } = deps;

    /**
     * 저장 실패(저장 공간 부족 등)를 그냥 넘기면 새로고침 때 고친 내용이 사라지므로 알립니다.
     * (같은 알림이 연달아 뜨지 않게 한 번만)
     */
    let saveErrorShown = false;
    const persist = async (write: Promise<unknown>) => {
        try {
            await write;
            saveErrorShown = false;
            return true;
        } catch (error) {
            if (!saveErrorShown) {
                saveErrorShown = true;
                showToast(
                    failureMessage(
                        `저장하지 못했습니다. ${error instanceof Error ? error.message : String(error)}. ` +
                            '저장하지 못한 내용은 따로 복사해 두세요.'
                    ),
                    'error'
                );
            }
            return false;
        }
    };

    // ── 내 테스트 ──
    let testsSaveTimer = 0;
    let testsDirty = false;
    const saveTestsNow = () => {
        if (!testsDirty || !state.problemId) return;
        clearTimeout(testsSaveTimer);
        testsSaveTimer = 0;
        testsDirty = false;
        const tests = state.customTests;
        void persist(storage.setCustomTests(state.problemId, tests)).then((ok) => {
            if (!ok && tests === state.customTests) testsDirty = true;
        });
    };
    const scheduleTestsSave = () => {
        testsDirty = true;
        clearTimeout(testsSaveTimer);
        testsSaveTimer = window.setTimeout(saveTestsNow, SAVE_DELAY_MS);
    };
    const saveTestsImmediately = () => {
        testsDirty = true;
        saveTestsNow();
    };

    // ── 코드 ──
    let cleanCode: string | undefined;
    let pending: { code: string } | null = null;
    let saveTimer = 0;

    const saveCodeNow = () => {
        clearTimeout(saveTimer);
        saveTestsNow();
        const { problemId, current } = state;
        if (!problemId || !current) return;
        const code = editor.value;
        if (code === (pending?.code ?? cleanCode)) return;
        const write = { code };
        pending = write;
        void persist(storage.setCode(problemId, current.id, code)).then((ok) => {
            // 저장하는 동안 언어를 전환했거나 더 최근 쓰기가 있으면 그 기준을 유지합니다.
            if (pending !== write) return;
            pending = null;
            if (ok) cleanCode = code;
        });
    };
    const scheduleSave = () => {
        clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
            saveCodeNow();
            deps.afterCodeSaved();
        }, SAVE_DELAY_MS);
    };
    /** saved: 이 언어에 저장된 코드(또는 템플릿)인지. 다른 언어에서 가져온 코드면 false이고, 바로 저장합니다. */
    const codeLoaded = (saved = true) => {
        cleanCode = saved ? editor.value : undefined;
        pending = null;
        conflictShown = false;
        if (!saved) saveCodeNow();
    };

    // ── 다른 탭에서 같은 문제를 고쳤을 때 ──
    // 이 탭에서 고치지 않았으면 그 코드로 맞추고(되돌리기 가능), 양쪽에서 고쳤으면 알립니다.
    let conflictShown = false;
    chrome.storage.onChanged.addListener((changes, area) => {
        const { problemId, current } = state;
        if (area !== 'local' || !problemId) return;
        const codeChange = current ? changes[`code:${problemId}:${current.id}`] : undefined;
        if (codeChange && typeof codeChange.newValue === 'string') {
            const incoming = codeChange.newValue;
            if (incoming !== cleanCode && incoming !== pending?.code) {
                const editedHere = editor.value !== cleanCode || pending !== null;
                cleanCode = incoming;
                if (incoming === editor.value) {
                    // 같은 내용 (이 탭이 쓴 것이 늦게 알려졌거나 우연히 같음)
                } else if (!editedHere) {
                    clearTimeout(saveTimer);
                    editor.replaceAll(incoming);
                    clearTimeout(saveTimer); // 바꾼 내용은 이미 저장소에 있음
                    showToast('다른 탭에서 고친 코드로 바꿨습니다. (Ctrl+Z로 되돌릴 수 있음)');
                } else if (!conflictShown) {
                    conflictShown = true;
                    showToast(
                        '이 문제의 코드를 다른 탭에서도 고쳤습니다. 이 탭에서 계속 고치면 그 탭의 변경을 덮어씁니다.',
                        'error'
                    );
                }
            }
        }
        const testsChange = changes[`tests:${problemId}`];
        if (testsChange && Array.isArray(testsChange.newValue) && !testsDirty) {
            const incoming = testsChange.newValue as CustomTest[];
            if (JSON.stringify(incoming) === JSON.stringify(state.customTests)) return;
            // 입력 칸을 고치는 중이면 다시 그리지 않습니다. (다음 저장 때 이 탭 것이 저장됨)
            if (deps.editingTests()) return;
            for (const test of state.customTests) {
                const next = incoming.find((t) => t.id === test.id);
                if (!next || next.input !== test.input) state.testStates.delete(test.id);
            }
            state.customTests = incoming;
            deps.onTestsChangedElsewhere();
        }
    });

    return {
        saveCodeNow,
        scheduleSave,
        codeLoaded,
        scheduleTestsSave,
        saveTestsImmediately,
    };
};

export type CodeStore = ReturnType<typeof createCodeStore>;
