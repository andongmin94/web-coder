import { test } from 'node:test';
import './steady-parse.ts';
import assert from 'node:assert/strict';
import { EditorState, type Transaction } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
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
