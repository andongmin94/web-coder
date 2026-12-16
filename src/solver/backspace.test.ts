import { test } from 'node:test';
import { clock } from './steady-parse.ts';
import assert from 'node:assert/strict';
import { EditorState, type Transaction } from '@codemirror/state';
import { indentUnit, syntaxTreeAvailable } from '@codemirror/language';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { smartBackspace } from './backspace.ts';

const press = (lang: 'cpp' | 'python', src: string) => {
    const pos = src.indexOf('|');
    let state = EditorState.create({
        doc: src.replace('|', ''),
        selection: { anchor: pos },
        extensions: [lang === 'cpp' ? cpp() : python(), indentUnit.of('    ')],
    });
    const handled = smartBackspace({ state, dispatch: (tr: Transaction) => (state = tr.state) });
    const head = state.selection.main.head;
    const doc = state.doc.toString();
    return { handled, text: doc.slice(0, head) + '|' + doc.slice(head) };
};

test('빈 줄 끝의 Backspace: 맞는 들여쓰기면 윗줄 끝으로', () => {
    assert.deepEqual(press('cpp', 'int main() {\n    a();\n    |\n}'), {
        handled: true,
        text: 'int main() {\n    a();|\n}',
    });
});

test('빈 줄 끝의 Backspace: 너무 깊으면 맞는 칸으로', () => {
    assert.deepEqual(press('cpp', 'int main() {\n    a();\n            |\n}'), {
        handled: true,
        text: 'int main() {\n    a();\n    |\n}',
    });
});

test('그 밖에는 기본 Backspace에 맡김 (내용 있는 줄, Python, 완전히 빈 줄)', () => {
    assert.equal(press('cpp', 'int main() {\n    a();|\n}').handled, false);
    assert.equal(press('cpp', 'int main() {\n    |a();\n}').handled, false);
    assert.equal(press('cpp', 'int main() {\n|\n}').handled, false);
    assert.equal(press('python', 'def f():\n    x = 1\n    |').handled, false);
});

test('문법 분석이 덜 끝난 긴 코드에서도 맞는 들여쓰기를 찾음', () => {
    const body = '    a(1, 2);\n'.repeat(2000);
    const doc = `int main() {\n${body}    \n}`;
    const pos = doc.length - 2;
    // 시계가 부를 때마다 1초씩 가서, 처음 분석이 곧바로 시간 제한에 걸리게 합니다.
    let now = 0;
    clock.mock.mockImplementation(() => (now += 1000));
    let state = EditorState.create({
        doc,
        selection: { anchor: pos },
        extensions: [cpp(), indentUnit.of('    ')],
    });
    clock.mock.mockImplementation(() => now);
    assert.equal(syntaxTreeAvailable(state, pos), false);
    assert.equal(smartBackspace({ state, dispatch: (tr) => (state = tr.state) }), true);
    assert.equal(state.doc.toString(), `int main() {\n${body.trimEnd()}\n}`);
});
