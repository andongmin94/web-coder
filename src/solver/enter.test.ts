import { test } from 'node:test';
import { clock } from './steady-parse.ts';
import assert from 'node:assert/strict';
import { EditorState, type Transaction } from '@codemirror/state';
import { indentUnit, syntaxTreeAvailable } from '@codemirror/language';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import { smartEnter } from './enter.ts';

const LANGS = { cpp, java, python, javascript };

/** `|` 자리에서 Enter를 누른 결과 (커서를 `|`로) */
const enter = (lang: keyof typeof LANGS, src: string) => {
    const pos = src.indexOf('|');
    let state = EditorState.create({
        doc: src.replace('|', ''),
        selection: { anchor: pos },
        extensions: [LANGS[lang](), indentUnit.of('    '), EditorState.tabSize.of(4)],
    });
    smartEnter({ state, dispatch: (tr: Transaction) => (state = tr.state) });
    const head = state.selection.main.head;
    const doc = state.doc.toString();
    return doc.slice(0, head) + '|' + doc.slice(head);
};

test('기본 동작은 그대로: 중괄호 사이, if 다음', () => {
    assert.equal(enter('cpp', 'int main() {|}'), 'int main() {\n    |\n}');
    assert.equal(
        enter('cpp', 'int main() {\n    if (x)\n        foo();|\n}'),
        'int main() {\n    if (x)\n        foo();\n    |\n}'
    );
    assert.equal(enter('python', 'def f():|'), 'def f():\n    |');
});

test('Python: 블록을 여는 콜론 뒤에는 현재 줄보다 한 단계 더 들여쓴다', () => {
    for (const header of [
        'if n:',
        'for i in range(n):',
        'def f(x):',
        'if :',
        'for i in :',
        'def f:',
    ]) {
        assert.equal(enter('python', header + '|'), header + '\n    |');
        const nested = 'def solve():\n    ' + header + '  # TODO';
        assert.equal(enter('python', nested + '|'), nested + '\n        |');
    }
    const src = 'def solve():\n    for i in a:\n        if a[i] == "#":';
    assert.equal(enter('python', src + '|'), src + '\n            |');
    assert.equal(enter('python', 'if ok:|  print(1)'), 'if ok:\n    |print(1)');
});

test('Python: 문자열과 주석의 콜론은 블록을 열지 않고 여러 줄 조건은 머리에 맞춘다', () => {
    for (const src of ['# if x:', 'if ok: print(x)  # note:', '"""\nif x:']) {
        assert.equal(enter('python', src + '|'), src + '\n|');
    }
    assert.equal(enter('python', 'if (a and\n    b):|'), 'if (a and\n    b):\n    |');
});

test('Python: 긴 코드 끝까지 문법 분석이 도달하지 않아도 블록과 주석을 구분한다', () => {
    for (const [tail, spaces] of [
        ['def f():\n    for i in a:\n        if i:  # test', 12],
        ['if ok: print(x)  # note:', 0],
        ['"""\nif x:', 0],
    ] as const) {
        const doc = 'x = 1\n'.repeat(2000) + tail;
        let now = 0;
        clock.mock.mockImplementation(() => (now += 1000));
        let state = EditorState.create({
            doc,
            selection: { anchor: doc.length },
            extensions: [python(), indentUnit.of('    ')],
        });
        clock.mock.mockImplementation(() => now);
        assert.equal(syntaxTreeAvailable(state, doc.length), false);
        smartEnter({ state, dispatch: (tr) => (state = tr.state) });
        assert.equal(state.doc.line(state.doc.lines).text, ' '.repeat(spaces));
        assert.equal(state.selection.main.head, state.doc.length);
    }
});

test('Python: return·break·continue·pass·raise 다음은 한 단계 내어쓰기', () => {
    assert.equal(enter('python', 'def f():\n    return x|'), 'def f():\n    return x\n|');
    assert.equal(
        enter('python', 'for i in a:\n    if x:\n        break|'),
        'for i in a:\n    if x:\n        break\n    |'
    );
    for (const kw of ['continue', 'pass', 'raise ValueError()'])
        assert.equal(enter('python', `if a:\n    ${kw}|`), `if a:\n    ${kw}\n|`);
    // 이름이 그 낱말로 시작할 뿐이면 그대로
    assert.equal(enter('python', 'if a:\n    passed = 1|'), 'if a:\n    passed = 1\n    |');
});

test('괄호 안 줄바꿈은 괄호 위치가 아니라 한 단계 들여쓰기', () => {
    assert.equal(
        enter('cpp', 'int main() {\n    int a[] = {1, 2,|\n}'),
        'int main() {\n    int a[] = {1, 2,\n        |\n}'
    );
    assert.equal(enter('python', 'a = [1,|'), 'a = [1,\n    |');
    assert.equal(enter('python', 'x = foo(|)'), 'x = foo(\n    |\n)');
});

test('주석만 있는 줄 다음은 그 줄의 들여쓰기', () => {
    assert.equal(enter('cpp', '    // 메모|'), '    // 메모\n    |');
    assert.equal(enter('python', '    # 메모|'), '    # 메모\n    |');
});

test('/** 다음에는 * 줄과 닫는 */를 넣고, * 줄에서는 이어 씁니다', () => {
    assert.equal(enter('cpp', '/**|'), '/**\n * |\n */');
    assert.equal(
        enter('java', 'class A {\n    /**|\n}'),
        'class A {\n    /**\n     * |\n     */\n}'
    );
    assert.equal(enter('javascript', '/**\n * 설명|\n */'), '/**\n * 설명\n * |\n */');
    // 이미 닫혀 있으면 */를 또 넣지 않음
    assert.equal(enter('cpp', '/**|\n */'), '/**\n * |\n */');
    // Python에는 해당 없음
    assert.equal(enter('python', 'x = 1 /**|'), 'x = 1 /**\n|');
});

test('Python: 괄호나 \\로 이어지는 return·raise 다음은 내어쓰지 않는다', () => {
    const f = 'def f():\n    ';
    for (const line of ['return max(', 'return [', 'raise ValueError(a,', 'return x + \\'])
        assert.equal(enter('python', f + line + '|'), f + line + '\n        |');
    // 문자열·주석 안의 괄호는 세지 않습니다.
    for (const line of ['return "("', 'return x  # (', 'return (x)'])
        assert.equal(enter('python', f + line + '|'), f + line + '\n|');
    // docstring 안의 글
    const doc = f + '"""\n    return value';
    assert.equal(enter('python', doc + '|\n    """'), doc + '\n    |\n    """');
});
