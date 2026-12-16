import { test } from 'node:test';
import './steady-parse.ts';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { nameAtCursor } from './usages.ts';

const at = (lang: 'cpp' | 'python', src: string) => {
    const state = EditorState.create({
        doc: src.replace('|', ''),
        selection: { anchor: src.indexOf('|') },
        extensions: [lang === 'cpp' ? cpp() : python()],
    });
    ensureSyntaxTree(state, state.doc.length, 1000);
    return nameAtCursor(state);
};

test('이름 위에서만 사용처를 칠할 이름을 준다', () => {
    assert.equal(at('cpp', 'int main() { int cnt = 0; c|nt++; }'), 'cnt');
    assert.equal(at('cpp', 'int main() { vector<int> v; v.push|_back(1); }'), 'push_back');
    assert.equal(at('python', 'def solve(n):\n    return n|'), 'n');
});

test('키워드·숫자·문자열·주석에서는 칠하지 않는다', () => {
    assert.equal(at('cpp', 'in|t main() {}'), null);
    assert.equal(at('cpp', 'int x = 12|3;'), null);
    assert.equal(at('cpp', 'auto s = "he|llo";'), null);
    assert.equal(at('cpp', '// co|mment'), null);
    assert.equal(at('python', 'fo|r i in a: pass'), null);
});
