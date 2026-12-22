// Python 3: CPython 3.13 WASI 빌드 (tools/python/README.md)
import { fetchAsset } from '../shared/assets.ts';
import { WASI_DEEP_STACK, instrumentDeepStack } from './deep-stack.ts';
import { jspi } from './jspi.ts';
import { notifyRestart } from './output.ts';
import { PYTHON_APPENDS, PYTHON_FILES } from './python-shims.ts';
import { loadBaseFS, loadModule, runWasi, textFile } from './wasi.ts';
import type { ProcessOutput } from './types.ts';

const PYTHON = 'wasm/python-3.13.17.wasm';
const PYTHON_FS = 'wasm/python-3.13.17.tar.gz';
const SOURCE = '/main.py';
// -B: 메모리 파일 시스템에 .pyc를 쓰지 않음, -u: 출력을 바로 내보냄
const ARGS = ['python', '-B', '-u', SOURCE];

/** 표준 라이브러리에 빠진 기능을 채운 것 (python-shims.ts) */
const loadPythonFS = async () => {
    const fs = await loadBaseFS(PYTHON_FS);
    const add = (path: string, text: string) => {
        fs[path] = {
            ...textFile(path, ''),
            mode: 'binary',
            content: new TextEncoder().encode(text),
        };
    };
    for (const [path, text] of Object.entries(PYTHON_FILES)) add(path, text);
    for (const [path, extra] of Object.entries(PYTHON_APPENDS)) {
        const original = fs[path]?.content;
        if (original instanceof Uint8Array) add(path, new TextDecoder().decode(original) + extra);
    }
    return fs;
};
let pythonFS: ReturnType<typeof loadPythonFS> | null = null;

export const warmUpPython = () => {
    pythonFS ??= loadPythonFS();
    pythonFS.catch(() => (pythonFS = null));
    return Promise.all([loadModule(PYTHON), pythonFS]);
};

const DEEP_OVERFLOW_NOTE =
    '\n(깊은 재귀 모드에서도 호출 스택이 넘쳤습니다. 백준 채점 환경과는 다를 수 있습니다.)';

/**
 * 순수 Python 함수의 재귀는 C 스택을 쓰지 않지만, lru_cache를 붙인 함수나 sorted의 key 안에서의
 * 재귀처럼 C 코드를 거치는 재귀는 브라우저의 호출 스택 한계(약 1MB)에 걸립니다.
 * 그때 쓰는 깊은 재귀용 인터프리터 (deep-stack.ts). 처음 필요할 때 한 번만 만듭니다.
 */
let deepModule: Promise<WebAssembly.Module | null> | null = null;
const loadDeepModule = () => {
    deepModule ??= (async () => {
        const response = await fetchAsset(new URL(`/${PYTHON}`, self.location.origin));
        if (!response.ok) throw new Error(`Python을 불러오지 못했습니다 (${response.status})`);
        const patched = instrumentDeepStack(
            new Uint8Array(await response.arrayBuffer()),
            WASI_DEEP_STACK
        );
        return patched ? WebAssembly.compile(patched as Uint8Array<ArrayBuffer>) : null;
    })();
    deepModule.catch(() => (deepModule = null));
    return deepModule;
};

/** 깊은 재귀 모드가 필요했던 소스. 같은 소스의 다음 테스트는 넘칠 첫 시도를 건너뜁니다. */
let deepSource: string | null = null;

export const runPython = async (
    source: string,
    stdin: string
): Promise<ProcessOutput & { elapsedMs?: number }> => {
    const [module, baseFS] = await warmUpPython();
    const files = () => ({ ...baseFS, [SOURCE]: textFile(SOURCE, source) });
    let output: ProcessOutput | null = null;
    if (deepSource !== source || !jspi()) {
        const { fs: _fs, stackOverflow, ...first } = await runWasi(module, ARGS, files(), stdin);
        if (!stackOverflow || !jspi()) return first;
        output = first;
    }

    const deep = await loadDeepModule().catch(() => null);
    if (!deep) {
        if (output) return output;
        const {
            fs: _fs,
            stackOverflow: _overflow,
            ...plain
        } = await runWasi(module, ARGS, files(), stdin);
        return plain;
    }
    deepSource = source;
    // 실패한 첫 시도와 인터프리터를 고치는 시간은 실행 시간과 시간 제한에서 뺍니다.
    if (output) notifyRestart();
    const started = performance.now();
    const {
        fs: _deepFs,
        stackOverflow: again,
        ...deepOutput
    } = await runWasi(deep, ARGS, files(), stdin, WASI_DEEP_STACK);
    const elapsedMs = performance.now() - started;
    if (again) deepOutput.stderr += DEEP_OVERFLOW_NOTE;
    return { ...deepOutput, elapsedMs };
};
