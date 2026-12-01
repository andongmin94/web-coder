import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, type Transaction } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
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
