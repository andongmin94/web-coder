// Backspace: IntelliJ의 "Smart Backspace (to proper indent position)".
// 공백만 있는 빈 줄의 끝에서 누르면
// - 들여쓰기가 그 자리에 맞는 것보다 깊으면 맞는 칸으로
// - 이미 맞는 칸(이하)이면 빈 줄을 지우고 윗줄 끝으로
// Python은 들여쓰기가 곧 블록이라 기본 동작(한 단계씩 내어쓰기)을 그대로 둡니다.
// 그 밖의 경우는 기본 Backspace(들여쓰기 안에서는 한 단계씩, 괄호 쌍 지우기 등)에 맡깁니다.
import { EditorSelection, type StateCommand } from '@codemirror/state';
import { language } from '@codemirror/language';
import { indentationAt } from './indentation.ts';

export const smartBackspace: StateCommand = ({ state, dispatch }) => {
    const sel = state.selection;
    if (sel.ranges.length !== 1 || !sel.main.empty) return false;
    if (state.facet(language)?.name === 'python') return false;
    const pos = sel.main.head;
    const line = state.doc.lineAt(pos);
    // 공백만 있는 줄의 맨 끝
    if (pos !== line.to || line.length === 0 || line.text.trim() !== '') return false;
    if (line.text.includes('\t')) return false;

    const proper = indentationAt(state, line.from);
    if (proper === null) return false;
    if (line.length > proper) {
        dispatch(
            state.update({
                changes: { from: line.from + proper, to: line.to },
                selection: EditorSelection.cursor(line.from + proper),
                scrollIntoView: true,
                userEvent: 'delete.backward',
            })
        );
        return true;
    }
    if (line.number === 1) return false;
    const prev = state.doc.line(line.number - 1);
    dispatch(
        state.update({
            changes: { from: prev.to, to: line.to },
            selection: EditorSelection.cursor(prev.to),
            scrollIntoView: true,
            userEvent: 'delete.backward',
        })
    );
    return true;
};
