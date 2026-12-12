// BOJ 제출 언어와 로컬 런타임의 대응 관계.
// BOJ 언어 ID를 하드코딩하지 않고 제출 폼의 언어 이름으로 판별합니다.

export type RuntimeKey = 'cpp' | 'python' | 'javascript' | 'java';

export type RuntimeInfo = {
    key: RuntimeKey;
    engine: string;
    /** 에디터 문법 강조용 */
    editor: 'cpp' | 'python' | 'javascript' | 'java';
    template: string;
};

export type BojLanguage = {
    /** BOJ 제출 폼의 language 값 */
    id: string;
    /** BOJ 제출 폼에 표시되는 이름 */
    label: string;
};

export type ResolvedLanguage = BojLanguage & {
    runtime: RuntimeKey;
    /** C++ 표준 (cpp 런타임일 때만) */
    cppStd?: string;
    /** BOJ의 javac -release 값 '8' | '11' | '15' (java 런타임일 때만, ''면 제한 없음) */
    javaRelease?: string;
};

// 템플릿에서 코드를 쓸 줄(main 안의 빈 줄)은 들여쓰기를 넣어 둡니다. 새 문제를 열면 커서가 그 줄 끝에 갑니다.
// (solver/template-cursor.ts의 templateCursor)
const CPP_TEMPLATE = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(0);

    

    return 0;
}
`;

const JS_TEMPLATE = `const input = require('fs').readFileSync(0, 'utf8').trimEnd().split(/\\r?\\n/);

`;

const JAVA_TEMPLATE = `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));

        
    }
}
`;

export const RUNTIMES: Record<RuntimeKey, RuntimeInfo> = {
    cpp: { key: 'cpp', engine: 'Clang 22 · WASM', editor: 'cpp', template: CPP_TEMPLATE },
    python: { key: 'python', engine: 'CPython 3.13', editor: 'python', template: '' },
    javascript: {
        key: 'javascript',
        engine: 'V8 · Node 호환',
        editor: 'javascript',
        template: JS_TEMPLATE,
    },
    java: { key: 'java', engine: 'javac · TeaVM', editor: 'java', template: JAVA_TEMPLATE },
};

/** BOJ 언어 이름의 숫자 → clang -std 값 (번호 없는 "C++"는 C++17로 실행) */
const CPP_STD: Record<string, string> = {
    '98': 'c++98',
    '03': 'c++03',
    '11': 'c++11',
    '14': 'c++14',
    '17': 'c++17',
    '20': 'c++20',
    '23': 'c++23',
    '26': 'c++2c',
};

/** 버전별로 거른 javac SDK가 있는 Java 버전 (tools/java/release-sdk.mjs) */
export const JAVA_RELEASES = ['8', '11', '15'];

/** BOJ 언어 이름을 로컬 런타임으로 매핑합니다. 지원하지 않으면 null. */
/** BOJ 언어 이름의 공백을 정리합니다. (폼과 문제 페이지의 표기를 같은 키로 맞춤) */
export const normalizeLabel = (label: string) => label.replace(/\s+/g, ' ').trim();

export const resolveLanguage = (lang: BojLanguage): ResolvedLanguage | null => {
    const label = normalizeLabel(lang.label);

    const cpp = /^C\+\+\s?(\d{2})?(?:\s*\((?:Clang|GCC)\))?$/i.exec(label);
    if (cpp) {
        const cppStd = CPP_STD[cpp[1] ?? ''] ?? 'c++17';
        return { ...lang, label, runtime: 'cpp', cppStd };
    }

    if (/^(Python 3|PyPy3)$/i.test(label)) {
        return { ...lang, label, runtime: 'python' };
    }

    // Java 8, Java 11, Java 8 (OpenJDK) 등. 로컬에서는 모두 같은 javac(TeaVM)로 실행합니다.
    const java = /^Java(?:\s+(\d+))?(?:\s*\(OpenJDK\))?$/i.exec(label);
    if (java) {
        // BOJ는 Java 8, 8 (OpenJDK), 11, 15를 javac -release N으로 컴파일합니다. (번호 없는 "Java"는 8)
        const version = java[1] ?? '8';
        return {
            ...lang,
            label,
            runtime: 'java',
            javaRelease: JAVA_RELEASES.includes(version) ? version : '',
        };
    }

    if (/^node\.?js$/i.test(label)) {
        return { ...lang, label, runtime: 'javascript' };
    }

    return null;
};

export const resolveLanguages = (langs: BojLanguage[]): ResolvedLanguage[] =>
    langs.map(resolveLanguage).filter((l): l is ResolvedLanguage => l !== null);

/**
 * BOJ가 언어별로 늘려 주는 시간 제한 (https://help.acmicpc.net/language/info).
 * C++는 그대로, Java는 ×2+1초, Python·PyPy·node.js는 ×3+2초.
 * 문제에 "추가 시간 없음"이 붙어 있으면 모든 언어가 같은 제한입니다.
 */
export const judgeTimeLimitMs = (runtime: RuntimeKey, limitSec: number, noExtraTime = false) => {
    const base = limitSec * 1000;
    if (noExtraTime) return base;
    if (runtime === 'java') return base * 2 + 1000;
    if (runtime === 'python' || runtime === 'javascript') return base * 3 + 2000;
    return base;
};

/**
 * BOJ가 언어별로 늘려 주는 메모리 제한 (https://help.acmicpc.net/language/info).
 * Python 3는 ×2+32MB, PyPy3는 ×2+128MB, node.js는 ×2. C++는 그대로입니다.
 * (Java는 로컬에서 메모리를 잴 수 없어 그대로 둡니다)
 */
export const judgeMemoryLimitMB = (
    lang: Pick<ResolvedLanguage, 'runtime' | 'label'>,
    mb: number
) => {
    if (lang.runtime === 'python') return /pypy/i.test(lang.label) ? mb * 2 + 128 : mb * 2 + 32;
    if (lang.runtime === 'javascript') return mb * 2;
    return mb;
};

/**
 * 로컬 실행을 강제로 끊는 시간. 브라우저 실행은 채점 서버보다 느리므로 BOJ 제한보다 넉넉하게 잡습니다.
 * (C++ wasm은 네이티브의 1.5~2배, CPython wasm은 3~4배쯤 걸림)
 */
const LOCAL_SLACK: Record<RuntimeKey, number> = { cpp: 3, java: 2, python: 2.5, javascript: 1.5 };
export const localTimeoutMs = (runtime: RuntimeKey, judgeMs: number) =>
    Math.min(30_000, Math.max(3_000, judgeMs * LOCAL_SLACK[runtime]));

/**
 * 이 문제에서 이 언어에 백준이 적용하는 시간 제한(ms).
 * 문제에 언어별 시간이 따로 있으면 그 값(보정 없음), 아니면 언어별 보정 규칙.
 */
export const problemTimeLimitMs = (
    lang: Pick<ResolvedLanguage, 'runtime' | 'label'>,
    problem: {
        timeLimitSec: number;
        noExtraTime?: boolean;
        languageTimeLimits?: Record<string, number>;
    }
) => {
    const own = problem.languageTimeLimits?.[normalizeLabel(lang.label)];
    if (own !== undefined) return own * 1000;
    return judgeTimeLimitMs(lang.runtime, problem.timeLimitSec, problem.noExtraTime);
};
