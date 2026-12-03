import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorSelection, EditorState, Text } from '@codemirror/state';
import { cursorsAtLineEnds, lineRangeSelection } from './line-select.ts';

const doc = Text.of(['aaa', 'bb', 'c', 'dddd']);

test('줄 번호로 고르면 줄바꿈까지 통째로, 위로 끌면 거꾸로', () => {
    const down = lineRangeSelection(doc, 2, 3);
    assert.deepEqual([down.anchor, down.head], [4, 9]);
    const up = lineRangeSelection(doc, 3, 2);
    assert.deepEqual([up.anchor, up.head], [9, 4]);
    // 마지막 줄은 문서 끝까지
    const last = lineRangeSelection(doc, 4, 4);
    assert.deepEqual([last.anchor, last.head], [9, 13]);
});

const run = (sel: EditorSelection) => {
    let state = EditorState.create({
        doc: doc.toString(),
        selection: sel,
        extensions: EditorState.allowMultipleSelections.of(true),
    });
    const ok = cursorsAtLineEnds({ state, dispatch: (tr) => (state = tr.state) });
    return { ok, heads: state.selection.ranges.map((r) => r.head) };
};

test('여러 줄 선택 → 각 줄 끝에 커서, 마지막 줄은 선택 끝', () => {
    assert.deepEqual(run(EditorSelection.single(1, 8)), { ok: true, heads: [3, 6, 8] });
});

test('다음 줄 맨 앞에서 끝난 선택은 그 줄을 빼고 줄 끝마다', () => {
    assert.deepEqual(run(EditorSelection.single(0, 9)), { ok: true, heads: [3, 6, 8] });
});

test('한 줄 안의 선택이나 커서뿐이면 하지 않음', () => {
    assert.equal(run(EditorSelection.single(0, 2)).ok, false);
});
