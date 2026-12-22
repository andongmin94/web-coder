// Enter 키: CodeMirror 기본(insertNewlineAndIndent)에 VS Code처럼 몇 가지를 더합니다.
// - `/**` 다음: ` * `와 닫는 ` */`를 넣고, 블록 주석 안의 `*` 줄에서는 ` * `를 이어 씁니다.
// - Python: 블록을 여는 줄은 한 단계 들여쓰고, return·break·continue·pass·raise 다음은 한 단계 내어쓰기
// - 주석만 있는 줄 다음은 그 줄의 들여쓰기를 따릅니다. (문법상 바깥이라 0칸이 되던 것)
// - 괄호 안에서 줄을 바꾸면 괄호 위치에 맞춰 정렬하지 않고 한 단계 들여씁니다. (`{1, 2,` → 15칸이 아니라 8칸)
import {
    EditorSelection,
    type EditorState,
    type StateCommand,
    type Transaction,
} from '@codemirror/state';
import { getIndentUnit, language, syntaxTree } from '@codemirror/language';
import { insertNewlineAndIndent } from '@codemirror/commands';
import { opensPythonBlock, startsInString } from './indentation.ts';
import { endsPythonBlock } from './python-lines.ts';

const leadingSpaces = (text: string) => /^[ \t]*/.exec(text)![0];

/** 들여쓰기 문자열의 칸 수 */
const columns = (ws: string, tabSize: number) =>
    [...ws].reduce((n, c) => (c === '\t' ? n + tabSize - (n % tabSize) : n + 1), 0);

/** 커서가 블록 주석(`/* … *\/`) 안에 있는지 */
const inBlockComment = (state: EditorState, pos: number) => {
    const node = syntaxTree(state).resolveInner(pos, -1);
    return /BlockComment/.test(node.name) && pos > node.from + 1 && pos < node.to;
};

/** 블록 주석 처리: 넣을 내용과 커서 위치. 해당 없으면 null */
const commentEnter = (state: EditorState, pos: number) => {
    const block = state.languageDataAt<{ block?: { open: string } }>('commentTokens', pos)[0]
        ?.block;
    if (block?.open !== '/*') return null;
    const line = state.doc.lineAt(pos);
    const before = line.text.slice(0, pos - line.from);
    const after = line.text.slice(pos - line.from);
    const indent = leadingSpaces(line.text);
    // `/**`를 막 친 줄: 아직 닫히지 않았으면 ` * `와 ` */`
    if (/\/\*\*\s*$/.test(before) && after.trim() === '') {
        const nextLine = line.number < state.doc.lines ? state.doc.line(line.number + 1).text : '';
        const closed = /^\s*\*/.test(nextLine);
        const mid = `\n${indent} * `;
        return closed
            ? { insert: mid, cursor: mid.length }
            : { insert: `${mid}\n${indent} */`, cursor: mid.length };
    }
    // 블록 주석 안의 ` * …` 줄: ` * ` 이어 쓰기
    if (/^\s*\*(?!\/)/.test(before) && inBlockComment(state, pos)) {
        const star = /^[ \t]*\*/.exec(line.text)![0];
        const mid = `\n${star} `;
        return { insert: mid, cursor: mid.length, trimAfter: true };
    }
    return null;
};

/** 기본 Enter가 정한 들여쓰기를 고칠 칸 수. 그대로 두면 null */
const adjustedIndent = (state: EditorState, pos: number, computed: number) => {
    const line = state.doc.lineAt(pos);
    const before = line.text.slice(0, pos - line.from);
    const after = line.text.slice(pos - line.from);
    const unit = getIndentUnit(state);
    const lineIndent = columns(leadingSpaces(line.text), state.tabSize);

    if (state.facet(language)?.name === 'python') {
        if (opensPythonBlock(state, line.from, before)) return lineIndent + unit;
        // docstring 안에서 return 등으로 시작하는 글은 문장이 아닙니다.
        if (endsPythonBlock(before))
            return startsInString(state, line.from) ? lineIndent : Math.max(0, lineIndent - unit);
        // 줄 잇기(`\`): 첫 잇는 줄만 한 단계 들여쓰고, 그 뒤로는 같은 들여쓰기
        if (/\\\s*$/.test(before)) {
            const prev = line.number > 1 ? state.doc.line(line.number - 1).text : '';
            return /\\\s*$/.test(prev) ? lineIndent : lineIndent + unit;
        }
    }

    // 주석만 있는 줄 다음 (줄 끝에서 Enter)
    const lineComment = state.languageDataAt<{ line?: string }>('commentTokens', pos)[0]?.line;
    if (lineComment && before.trimStart().startsWith(lineComment) && after.trim() === '')
        return lineIndent;

    // 괄호 위치에 맞춘 정렬(들여쓰기 단위의 배수가 아님) → 한 단계 들여쓰기
    if (computed % unit !== 0) return lineIndent + unit;
    return null;
};

export const smartEnter: StateCommand = ({ state, dispatch }) => {
    const range = state.selection.main;
    // 여러 커서나 고른 글자가 있으면 기본 동작
    if (state.selection.ranges.length !== 1 || !range.empty)
        return insertNewlineAndIndent({ state, dispatch });
    const pos = range.head;

    // 빈 줄에도 들여쓰기 공백을 남겨 둡니다. 나중에 화살표로 그 줄에 가면 커서가 맨 앞이 아니라
    // 들여쓰기 끝에 서도록. (CodeMirror 기본은 공백만 남은 줄을 비움)
    const line = state.doc.lineAt(pos);
    const before = line.text.slice(0, pos - line.from);
    const after = line.text.slice(before.length);
    // - 들여쓴 줄의 맨 앞(공백 뒤): 위에 같은 들여쓰기의 빈 줄을 넣고 이 줄은 그대로
    // - 공백만 있는 줄의 끝: 아래에 같은 들여쓰기의 줄을 하나 더
    const lineStart = before.length > 0 && before.trim() === '';
    if (lineStart && (after.trim() !== '' || after.length === 0)) {
        const insert = after ? before + state.lineBreak : state.lineBreak + before;
        dispatch(
            state.update({
                changes: { from: after ? line.from : pos, insert },
                selection: EditorSelection.cursor(pos + insert.length),
                scrollIntoView: true,
                userEvent: 'input',
            })
        );
        return true;
    }

    const comment = commentEnter(state, pos);
    if (comment) {
        // 커서 뒤 공백은 지웁니다. (` * |  글` → 새 줄 ` * 글`)
        const to = comment.trimAfter
            ? pos + leadingSpaces(line.text.slice(pos - line.from)).length
            : pos;
        dispatch(
            state.update({
                changes: { from: pos, to, insert: comment.insert },
                selection: EditorSelection.cursor(pos + comment.cursor),
                scrollIntoView: true,
                userEvent: 'input',
            })
        );
        return true;
    }

    let captured: Transaction | undefined;
    insertNewlineAndIndent({ state, dispatch: (t) => (captured = t) });
    if (!captured) return false;
    const tr: Transaction = captured;
    const next = tr.state;
    const head = next.selection.main.head;
    const newLine = next.doc.lineAt(head);
    const ws = leadingSpaces(newLine.text);
    const want = adjustedIndent(state, pos, columns(ws, state.tabSize));
    if (want === null || want === columns(ws, state.tabSize) || head - newLine.from < ws.length) {
        dispatch(tr);
        return true;
    }
    const fix = next.changes({
        from: newLine.from,
        to: newLine.from + ws.length,
        insert: ' '.repeat(want),
    });
    dispatch(
        state.update({
            changes: tr.changes.compose(fix),
            selection: EditorSelection.cursor(head - ws.length + want),
            scrollIntoView: true,
            userEvent: 'input',
        })
    );
    return true;
};
