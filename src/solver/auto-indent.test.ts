import { test } from 'node:test';
import './steady-parse.ts';
import assert from 'node:assert/strict';
import { EditorState, type Transaction } from '@codemirror/state';
import { indentOnInput, indentUnit } from '@codemirror/language';
import { moveLineDown, moveLineUp } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { autoIndent } from './auto-indent.ts';
import { smartEnter } from './enter.ts';
import { insertTab } from './tab.ts';

const LANGS = { cpp, python };

const make = (lang: keyof typeof LANGS, src: string) => {
    const pos = src.indexOf('|');
    return EditorState.create({
        doc: src.replace('|', ''),
        selection: { anchor: pos },
        extensions: [
            LANGS[lang](),
            indentUnit.of('    '),
            EditorState.tabSize.of(4),
            indentOnInput(),
            autoIndent,
        ],
    });
};
const show = (state: EditorState) => {
    const head = state.selection.main.head;
    const doc = state.doc.toString();
    return doc.slice(0, head) + '|' + doc.slice(head);
};
const run = (state: EditorState, cmd: typeof moveLineUp) => {
    let out = state;
    cmd({ state, dispatch: (tr: Transaction) => (out = tr.state) });
    return out;
};
const paste = (state: EditorState, text: string) =>
    state.update({ ...state.replaceSelection(text), userEvent: 'input.paste' }).state;
const type = (state: EditorState, text: string) => {
    for (const ch of text) {
        const head = state.selection.main.head;
        state = state.update({
            changes: { from: head, insert: ch },
            selection: { anchor: head + 1 },
            userEvent: 'input.type',
        }).state;
    }
    return state;
};

test('여러 줄 붙여넣기: 붙인 자리에 맞춰 들여쓰고 줄 사이 관계는 유지', () => {
    const block = 'int main() {\n    |\n}';
    // 들여쓰기 없이 복사한 블록
    assert.equal(
        show(paste(make('cpp', block), 'for (;;) {\n    a();\n}')),
        'int main() {\n    for (;;) {\n        a();\n    }|\n}'
    );
    // 더 깊은 곳에서 통째로 복사한 블록
    assert.equal(
        show(paste(make('cpp', block), '        if (x) {\n            y();\n        }')),
        'int main() {\n    if (x) {\n        y();\n    }|\n}'
    );
    // 줄 중간부터 복사해 첫 줄에만 들여쓰기가 없는 블록
    assert.equal(
        show(paste(make('cpp', block), 'for (;;) {\n        a();\n    }')),
        'int main() {\n    for (;;) {\n        a();\n    }|\n}'
    );
    assert.equal(
        show(
            paste(make('python', 'def f():\n    |'), '        if x:\n            y()\n        z()')
        ),
        'def f():\n    if x:\n        y()\n    z()|'
    );
});

test('붙여넣기: 한 줄이거나 문자열 안이면 그대로', () => {
    assert.equal(
        show(paste(make('cpp', 'int main() {\n    |\n}'), 'x();')),
        'int main() {\n    x();|\n}'
    );
    assert.equal(show(paste(make('python', 's = """|"""'), 'a\n    b')), 's = """a\n    b|"""');
});

test('줄 옮기기: 옮긴 자리의 들여쓰기로', () => {
    assert.equal(
        show(
            run(
                make('cpp', 'int main() {\n    if (x) {\n        a();\n    }\n    b();|\n}'),
                moveLineUp
            )
        ),
        'int main() {\n    if (x) {\n        a();\n        b();|\n    }\n}'
    );
    assert.equal(
        show(
            run(
                make('cpp', 'int main() {\n    if (x) {\n        a();|\n    }\n    b();\n}'),
                moveLineDown
            )
        ),
        'int main() {\n    if (x) {\n    }\n    a();|\n    b();\n}'
    );
});

test('Python: except:·finally:·else:를 치면 블록 머리 들여쓰기로', () => {
    for (const clause of ['except:', 'except ValueError:', 'finally:'])
        assert.equal(
            show(type(make('python', 'try:\n    x = 1\n    |'), clause)),
            `try:\n    x = 1\n${clause}|`
        );
    assert.equal(
        show(type(make('python', 'for i in a:\n    x = 1\n    |'), 'else:')),
        'for i in a:\n    x = 1\nelse:|'
    );
    // 이미 맞춰 둔 안쪽 else는 그대로
    const nested = 'if a:\n    if b:\n        x\n    |';
    assert.equal(
        show(type(make('python', nested), 'else:')),
        'if a:\n    if b:\n        x\n    else:|'
    );
});

test('Enter: 빈 줄에도 들여쓰기를 남기고, Python 줄 잇기는 한 단계', () => {
    let state = make('cpp', 'int main() {\n    |int x;\n}');
    state = run(state, smartEnter);
    assert.equal(show(state), 'int main() {\n    \n    |int x;\n}');
    // Enter를 두 번: 위 빈 줄에도 공백이 남아 화살표로 올라가면 들여쓰기 끝에 섭니다.
    state = run(run(make('cpp', 'int main() {\n    a();|\n}'), smartEnter), smartEnter);
    assert.equal(show(state), 'int main() {\n    a();\n    \n    |\n}');
    state = run(make('python', 'x = a + \\|'), smartEnter);
    assert.equal(show(state), 'x = a + \\\n    |');
    state = run(make('python', 'x = a + \\\n    b + \\|'), smartEnter);
    assert.equal(show(state), 'x = a + \\\n    b + \\\n    |');
});

test('완전히 빈 줄에서 글자를 치면 들여쓰기부터, Tab은 한 번에 그 들여쓰기로', () => {
    const typed = type(make('cpp', 'int main() {\n    if (x) {\n|\n    }\n}'), 'a');
    assert.equal(show(typed), 'int main() {\n    if (x) {\n        a|\n    }\n}');
    // 닫는 괄호는 그 뒤 다시 맞춰집니다.
    const closing = type(make('cpp', 'int main() {\n    if (x) {\n        a();\n|\n}'), '}');
    assert.equal(show(closing), 'int main() {\n    if (x) {\n        a();\n    }|\n}');
    // Python은 맨 앞에서 치면 그 자리에 (블록을 끝내고 바깥에 쓰는 경우)
    assert.equal(
        show(type(make('python', 'for i in a:\n    if x:\n        s = 0\n|'), 'p')),
        'for i in a:\n    if x:\n        s = 0\np|'
    );
    // Python 빈 줄에서도 Tab은 들여쓰기 자리로
    assert.equal(
        show(run(make('python', 'def f():\n    x = 1\n|'), insertTab)),
        'def f():\n    x = 1\n    |'
    );
    // 맨 바깥(0칸)이면 그대로
    assert.equal(show(type(make('cpp', 'int x;\n|'), 'i')), 'int x;\ni|');

    const tabbed = run(make('cpp', 'int main() {\n    if (x) {\n|\n    }\n}'), insertTab);
    assert.equal(show(tabbed), 'int main() {\n    if (x) {\n        |\n    }\n}');
    // 공백이 있는 줄에서는 원래처럼 다음 탭 위치까지
    const spaced = run(make('cpp', 'int main() {\n  |\n}'), insertTab);
    assert.equal(show(spaced), 'int main() {\n    |\n}');
});

test('Python 붙여넣기: 온전한 코드는 줄 사이 들여쓰기를 바꾸지 않는다', () => {
    for (const code of [
        'def f():\n  return 1\nprint(f())',
        'arr = [\n1, 2,\n3]\nfor x in arr:\n    print(x)',
        'dx = [0, 0, 1, -1,\n0, 0]\nprint(dx)',
        's = """\na\n  b\n"""\nprint(s)',
        'if a:\n# 메모 (\n  b()',
    ]) {
        assert.equal(show(paste(make('python', '|'), code)), code + '|');
        // 블록 안에 붙이면 모든 줄이 똑같이 옮겨집니다.
        assert.equal(
            show(paste(make('python', 'def g():\n    |'), code)),
            'def g():\n    ' + code.replaceAll('\n', '\n    ') + '|'
        );
    }
});

test('Python 붙여넣기: 줄 중간부터 복사해 첫 줄의 들여쓰기만 빠진 코드', () => {
    const at = 'def f():\n    if a:\n        |';
    assert.equal(
        show(paste(make('python', at), 'for i in a:\n        b()')),
        'def f():\n    if a:\n        for i in a:\n            b()|'
    );
    assert.equal(
        show(paste(make('python', at), 'b()\n    return 1')),
        'def f():\n    if a:\n        b()\n    return 1|'
    );
    assert.equal(
        show(paste(make('python', '|'), 'for i in a:\n        b()\n    c()')),
        'for i in a:\n    b()\nc()|'
    );
    assert.equal(show(paste(make('python', '|'), 'a()\n    b()\n    c()')), 'a()\nb()\nc()|');
});

test('Python 빈 줄의 Tab: 문자열 안의 #은 주석이 아니고, 열린 괄호 다음은 한 단계 더', () => {
    for (const [src, spaces] of [
        ['if c == "#":', 4],
        ["for c in 'a#b':  # x", 4],
        ['def f():\n    return max(', 8],
        ['def f():\n    x = 1  # 메모:', 4],
    ] as const)
        assert.equal(
            show(run(make('python', src + '\n|'), insertTab)),
            src + '\n' + ' '.repeat(spaces) + '|'
        );
});
