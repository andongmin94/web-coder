// VS Code·IntelliJ처럼 줄 단위로 고르는 마우스·키 동작
// - 줄 번호를 누르면 그 줄 전체, 끌면 여러 줄, Shift+누르면 지금 선택에서 그 줄까지
// - 여러 줄을 고른 뒤 Shift+Alt+I(VS Code) / Alt+Shift+G(IntelliJ): 각 줄 끝에 커서
import { EditorSelection, type StateCommand, type Text } from '@codemirror/state';
import type { BlockInfo, EditorView } from '@codemirror/view';

/** anchorLine 줄부터 headLine 줄까지 통째로 고른 선택 (다음 줄 맨 앞까지 = 줄바꿈 포함) */
export const lineRangeSelection = (doc: Text, anchorLine: number, headLine: number) => {
    const start = (n: number) => doc.line(n).from;
    const after = (n: number) => (n < doc.lines ? doc.line(n + 1).from : doc.length);
    return headLine >= anchorLine
        ? EditorSelection.range(start(anchorLine), after(headLine))
        : EditorSelection.range(after(anchorLine), start(headLine));
};

/** 줄 번호 칸의 mousedown: 줄을 고르고, 버튼을 놓을 때까지 끄는 대로 늘립니다. */
export const lineNumberMouseDown = (view: EditorView, block: BlockInfo, event: Event) => {
    const e = event as MouseEvent;
    if (e.button !== 0) return false;
    const doc = view.state.doc;
    const main = view.state.selection.main;
    // Shift: 지금 선택의 시작 줄에서 이어서
    const anchorLine = e.shiftKey ? doc.lineAt(main.anchor).number : doc.lineAt(block.from).number;
    const select = (headLine: number) =>
        view.dispatch({
            selection: lineRangeSelection(view.state.doc, anchorLine, headLine),
            userEvent: 'select.pointer',
        });
    select(doc.lineAt(block.from).number);
    view.focus();

    const owner = view.dom.ownerDocument;
    const move = (m: MouseEvent) => {
        if (!m.buttons) return up();
        const y = Math.max(0, Math.min(m.clientY - view.documentTop, view.contentHeight - 1));
        const line = view.state.doc.lineAt(view.lineBlockAtHeight(y).from).number;
        select(line);
    };
    const up = () => {
        owner.removeEventListener('mousemove', move);
        owner.removeEventListener('mouseup', up);
    };
    owner.addEventListener('mousemove', move);
    owner.addEventListener('mouseup', up);
    e.preventDefault();
    return true;
};

/** 고른 줄마다 그 줄 끝에 커서 (마지막 줄은 선택이 끝난 자리) */
export const cursorsAtLineEnds: StateCommand = ({ state, dispatch }) => {
    const ranges = [];
    let changed = false;
    for (const r of state.selection.ranges) {
        const first = state.doc.lineAt(r.from).number;
        let last = state.doc.lineAt(r.to).number;
        if (r.empty || first === last) {
            ranges.push(r);
            continue;
        }
        // 선택이 다음 줄 맨 앞에서 끝나면 그 줄은 고른 것이 아닙니다.
        const endsAtLineStart = r.to === state.doc.line(last).from;
        if (endsAtLineStart) last--;
        for (let n = first; n <= last; n++) {
            const line = state.doc.line(n);
            ranges.push(EditorSelection.cursor(n === last && !endsAtLineStart ? r.to : line.to));
        }
        changed = true;
    }
    if (!changed) return false;
    dispatch(
        state.update({
            selection: EditorSelection.create(ranges, ranges.length - 1),
            scrollIntoView: true,
            userEvent: 'select',
        })
    );
    return true;
};
