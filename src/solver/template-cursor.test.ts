import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RUNTIMES } from '../shared/languages.ts';
import { templateCursor } from './template-cursor.ts';

/** 커서 앞까지의 마지막 줄(커서가 있는 줄의 커서 앞부분)과 그 줄 번호 */
const at = (code: string) => {
    const before = code.slice(0, templateCursor(code)).split('\n');
    return { line: before.length, text: before.at(-1) };
};

test('C++ 템플릿: main 안 빈 줄의 들여쓰기 끝', () => {
    const code = RUNTIMES.cpp.template;
    assert.deepEqual(at(code), { line: 7, text: '    ' });
    assert.equal(code.split('\n')[6], '    ');
});

test('Java 템플릿: main 안 빈 줄의 들여쓰기 끝', () => {
    const r = at(RUNTIMES.java.template);
    assert.equal(r.text, '        ');
    assert.match(RUNTIMES.java.template.split('\n')[r.line - 2], /BufferedReader br/);
});

test('Python·node.js 템플릿: 마지막 코드 줄 다음 빈 줄의 처음', () => {
    for (const key of ['python', 'javascript'] as const) {
        const code = RUNTIMES[key].template;
        const r = at(code);
        assert.equal(r.text, '', key);
        assert.notEqual(code.split('\n')[r.line - 2].trim(), '', key);
    }
});

test('빈 줄이 없으면 맨 끝, 빈 문서는 0', () => {
    assert.equal(templateCursor('a\nb'), 3);
    assert.equal(templateCursor(''), 0);
    assert.equal(templateCursor('x\n'), 2);
});
