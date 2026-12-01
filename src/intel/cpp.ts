// C++ 인텔리센스: 이미 들어 있는 clang 22를 그대로 씁니다.
// - 자동완성/시그니처: clang -code-completion-at (멤버 접근이면 전역 목록 생략)
// - 실시간 진단: clang -fsyntax-only
// bits/stdc++.h PCH가 있으면 대부분 100~400ms 안에 응답합니다.
import type { CppAnalyze } from './types.ts';
import {
    parseClangCompletions,
    parseClangDiagnostics,
    parseClangSignatures,
} from './clang-parse.ts';
import { lineColOf, wordStart, type IntelCompletion, type LanguageIntel } from './types.ts';

/** VS Code C++ 확장의 코드 조각처럼 자주 쓰는 틀 */
export const CPP_SNIPPETS: IntelCompletion[] = [
    {
        label: 'fori',
        kind: 'snippet',
        detail: 'for (int i = 0; i < n; i++)',
        apply: 'for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}',
    },
    {
        label: 'forr',
        kind: 'snippet',
        detail: 'for (auto& x : v)',
        apply: 'for (auto& ${x} : ${v}) {\n\t${}\n}',
    },
    { label: 'for', kind: 'snippet', detail: 'for 반복', apply: 'for (${}; ${}; ${}) {\n\t${}\n}' },
    { label: 'while', kind: 'snippet', detail: 'while 반복', apply: 'while (${}) {\n\t${}\n}' },
    { label: 'if', kind: 'snippet', detail: 'if 조건', apply: 'if (${}) {\n\t${}\n}' },
    {
        label: 'cout',
        kind: 'snippet',
        detail: "cout << … << '\\n'",
        apply: "cout << ${} << '\\n';",
    },
    { label: 'cin', kind: 'snippet', detail: 'cin >> …', apply: 'cin >> ${};' },
];

/** clang이 이 안에 답하지 않으면 직전 결과로 먼저 보여 줍니다. */
const QUICK_WAIT_MS = 60;

const CPP_KEYWORDS = new Set(
    (
        'alignas alignof auto bool break case catch char class const constexpr continue default delete do ' +
        'double else enum explicit extern false float for friend goto if inline int long mutable namespace new ' +
        'noexcept nullptr operator private protected public return short signed sizeof static struct switch ' +
        'template this throw true try typedef typename union unsigned using virtual void volatile while'
    ).split(' ')
);

/** 직전 clang 결과에 없는, 지금 코드에 쓰인 이름(새로 만든 변수 등)을 더합니다. 입력 중인 단어는 뺍니다. */
export const mergeDocumentNames = (cached: IntelCompletion[], code: string, from: number) => {
    const known = new Set(cached.map((i) => i.label));
    const typing = /^[A-Za-z_]\w*/.exec(code.slice(from))?.[0];
    const extra: IntelCompletion[] = [];
    for (const name of new Set(code.match(/[A-Za-z_]\w*/g) ?? [])) {
        if (known.has(name) || name === typing || CPP_KEYWORDS.has(name) || name.length < 2)
            continue;
        extra.push({ label: name, kind: 'variable', boost: 2 });
    }
    return [...cached, ...extra];
};

/** clang의 줄/열(열은 UTF-8 바이트, 1부터) */
const clangPosition = (code: string, pos: number) => {
    const { line, lineStart } = lineColOf(code, pos);
    const col = new TextEncoder().encode(code.slice(lineStart, pos)).length + 1;
    return { line, col };
};

/** analyze: clang으로 자동완성·진단을 돌려 출력 원문을 받는 함수 (RunnerPool.cppAnalyze) */
export const createCppIntel = (analyze: CppAnalyze, std: string): LanguageIntel => {
    /** 직전의 일반 이름 자동완성 결과 (멤버·이름공간 뒤가 아닌 곳) */
    let globalCache: IntelCompletion[] | null = null;
    return {
        triggerCharacters: ['.', '->', '::'],

        async complete(code, pos, explicit) {
            const from = wordStart(code, pos);
            const before = code.slice(Math.max(0, from - 2), from);
            const member = /(\.|->)$/.test(before);
            // `std::` 처럼 이름공간 뒤에서는 이름공간 수준의 선언이 필요하므로 멤버 전용 모드를 쓰지 않습니다.
            const scoped = /::$/.test(before);
            if (!explicit && !member && !scoped && pos - from < 1) return null;
            const fresh = analyze({
                type: 'complete',
                source: code,
                std,
                ...clangPosition(code, from),
                memberOnly: member,
            }).then((output) => {
                if (output == null) return null;
                const items = parseClangCompletions(output, {
                    member,
                    source: scoped ? undefined : code,
                    keywords: !member && !scoped,
                });
                if (!member && !scoped) globalCache = items;
                return items;
            });
            const withSnippets = (items: IntelCompletion[]) =>
                member || scoped
                    ? items
                    : [...items, ...CPP_SNIPPETS.map((s) => ({ ...s, boost: 1 }))];

            // 일반 이름(멤버·이름공간 뒤가 아닌 곳)은 IntelliJ처럼 바로 보여 줍니다. clang이 금방 답하면 그 결과를,
            // 늦으면 직전 결과에 지금 코드의 이름을 더해 먼저 보여 주고, 새 결과는 다음 단어부터 씁니다.
            if (!member && !scoped && globalCache) {
                const quick = await Promise.race([
                    fresh,
                    new Promise<'slow'>((r) => setTimeout(() => r('slow'), QUICK_WAIT_MS)),
                ]);
                if (quick !== 'slow') return quick ? { from, items: withSnippets(quick) } : null;
                return { from, items: withSnippets(mergeDocumentNames(globalCache, code, from)) };
            }
            const items = await fresh;
            return items ? { from, items: withSnippets(items) } : null;
        },

        async signature(code, pos) {
            const output = await analyze({
                type: 'complete',
                source: code,
                std,
                ...clangPosition(code, pos),
                memberOnly: true,
            });
            return output == null ? null : parseClangSignatures(output);
        },

        async diagnose(code) {
            const output = await analyze({ type: 'diagnose', source: code, std });
            return output == null ? [] : parseClangDiagnostics(output, code);
        },
    };
};
