// VS Code(editor.autoIndent: full)처럼 붙여넣거나 줄을 옮기면 들여쓰기를 그 자리에 맞춥니다.
// 줄들 사이의 상대적인 들여쓰기는 그대로 두고, 첫 줄(붙여넣기는 둘째 줄)을 문법상 맞는 들여쓰기로 옮긴 만큼
// 나머지 줄도 같이 옮깁니다.
import {
    EditorState,
    type ChangeSpec,
    type Extension,
    type Text,
    type Transaction,
    type TransactionSpec,
} from '@codemirror/state';
import { getIndentUnit, language, syntaxTree } from '@codemirror/language';
import { indentationAt } from './indentation.ts';
import { endsPythonBlock, pythonStatements, withoutComment } from './python-lines.ts';

const leading = (text: string) => /^[ \t]*/.exec(text)![0];
const columns = (ws: string, tabSize: number) =>
    [...ws].reduce((n, c) => (c === '\t' ? n + tabSize - (n % tabSize) : n + 1), 0);

/** 줄 from..to(번호)를 delta 칸 옮기는 변경. 빈 줄은 공백을 지웁니다. */
const shiftLines = (doc: Text, from: number, to: number, delta: number, tabSize: number) => {
    const changes: ChangeSpec[] = [];
    for (let n = from; n <= to; n++) {
        const line = doc.line(n);
        const ws = leading(line.text);
        if (ws.length === line.length) {
            if (ws.length) changes.push({ from: line.from, to: line.to });
            continue;
        }
        const want = Math.max(0, columns(ws, tabSize) + delta);
        if (want !== columns(ws, tabSize) || ws.includes('\t'))
            changes.push({ from: line.from, to: line.from + ws.length, insert: ' '.repeat(want) });
    }
    return changes;
};

/** 문자열·주석 안이면 들여쓰기를 건드리지 않습니다. (여러 줄 문자열을 붙여넣는 경우 등) */
const inStringOrComment = (state: EditorState, pos: number) =>
    /String|Comment/.test(syntaxTree(state).resolveInner(pos, 1).name);

/** 줄 n을 문법상 맞는 들여쓰기로 옮기려면 몇 칸인지 (모르면 null) */
const deltaFor = (state: EditorState, n: number) => {
    const line = state.doc.line(n);
    const want = indentationAt(state, line.from);
    if (want === null) return null;
    return want - columns(leading(line.text), state.tabSize);
};

/** 첫 번째 내용 있는 줄 번호 (from..to), 없으면 null */
const firstContentLine = (doc: Text, from: number, to: number) => {
    for (let n = from; n <= to; n++) if (doc.line(n).text.trim()) return n;
    return null;
};

/**
 * Python에 여러 줄을 붙여넣을 때 둘째 줄부터 옮길 칸 수. target은 첫 줄이 놓이는 칸입니다.
 * Python은 들여쓰기가 곧 문법이라, 줄마다 맞는 자리를 새로 구하지 않고 복사한 곳에서 첫 줄이 있던 칸을 찾아
 * 전체를 똑같이 옮깁니다. 줄 중간부터 복사하면 첫 줄의 들여쓰기가 빠지므로 나머지 줄로 짐작합니다.
 */
const pythonPasteDelta = (text: string, target: number, unit: number, tabSize: number) => {
    const indentOf = (line: string) => columns(leading(line), tabSize);
    const [first = '', ...rest] = pythonStatements(text);
    const own = indentOf(first);
    if (own > 0) return target - own;
    if (!rest.length) {
        // 문장 하나가 괄호로 이어진 경우: 닫는 괄호가 첫 줄과 같은 칸이거나, 한 단계 들여쓴 것으로 봅니다.
        const lines = text
            .split('\n')
            .slice(1)
            .filter((l) => l.trim());
        if (target === 0 || !lines.length) return 0;
        const least = lines.map(indentOf).reduce((a, b) => Math.min(a, b));
        const closes = /^\s*[)\]}]/.test(lines.at(-1)!);
        return target - (closes ? least : Math.max(0, least - unit));
    }
    const indents = rest.map(indentOf);
    const second = indents[0];
    if (second === 0) return target;
    if (first.trimEnd().endsWith(':')) {
        const least = indents.reduce((a, b) => Math.min(a, b));
        if (least === 0) return target;
        return target - Math.max(second - unit, least < second ? least : 0);
    }
    // 첫 줄만 들여쓰기가 빠졌습니다. 둘째 줄이 더 얕으면 바깥 블록으로 나온 것일 수 있어 그대로 둡니다.
    return Math.min(0, target - second);
};

const adjustPaste = (tr: Transaction): TransactionSpec | null => {
    const { startState } = tr;
    if (startState.selection.ranges.length !== 1) return null;
    let inserted: { from: number; text: string } | null = null;
    let count = 0;
    tr.changes.iterChanges((_fa, _ta, fromB, _tb, text) => {
        count++;
        inserted = { from: fromB, text: text.toString() };
    });
    const ins = inserted as { from: number; text: string } | null;
    if (count !== 1 || !ins || !ins.text.includes('\n')) return null;
    const state = tr.state;
    const doc = state.doc;
    const tabSize = state.tabSize;
    if (inStringOrComment(startState, startState.selection.main.from)) return null;

    const firstLine = doc.lineAt(ins.from);
    const lastLine = doc.lineAt(ins.from + ins.text.length);
    const changes: ChangeSpec[] = [];
    // 첫 줄: 커서 앞이 공백뿐이면(빈 줄이나 줄 맨 앞) 그 줄도 맞춥니다.
    const before = doc.sliceString(firstLine.from, ins.from);
    let firstShift = 0;
    if (before.trim() === '' && firstLine.text.trim()) {
        const d = deltaFor(state, firstLine.number);
        if (d !== null) {
            firstShift = d;
            changes.push(...shiftLines(doc, firstLine.number, firstLine.number, d, tabSize));
        }
    }
    // 나머지 줄: 둘째 내용 줄을 기준으로 (첫 줄이 맞춰졌다고 보고 계산)
    if (lastLine.number > firstLine.number && startState.facet(language)?.name === 'python') {
        const target = columns(leading(firstLine.text), tabSize) + firstShift;
        const delta = pythonPasteDelta(ins.text, target, getIndentUnit(state), tabSize);
        changes.push(...shiftLines(doc, firstLine.number + 1, lastLine.number, delta, tabSize));
    } else if (lastLine.number > firstLine.number) {
        const ref = firstContentLine(doc, firstLine.number + 1, lastLine.number);
        if (ref !== null) {
            // 첫 줄을 옮긴 뒤의 문서에서 기준 줄의 들여쓰기를 계산해야 정확합니다.
            const afterFirst = changes.length ? state.update({ changes }).state : state;
            const d = deltaFor(afterFirst, ref);
            const delta = d ?? firstShift;
            changes.push(...shiftLines(doc, firstLine.number + 1, lastLine.number, delta, tabSize));
        }
    }
    return changes.length ? { changes, sequential: true } : null;
};

const adjustMove = (tr: Transaction): TransactionSpec | null => {
    const state = tr.state;
    const doc = state.doc;
    const changes: ChangeSpec[] = [];
    const done = new Set<number>();
    for (const range of state.selection.ranges) {
        const from = doc.lineAt(range.from).number;
        const to = doc.lineAt(range.to).number;
        if (done.has(from)) continue;
        done.add(from);
        if (inStringOrComment(state, doc.line(from).from)) continue;
        const ref = firstContentLine(doc, from, to);
        if (ref === null) continue;
        const d = deltaFor(state, ref);
        if (!d) continue;
        changes.push(...shiftLines(doc, from, to, d, state.tabSize));
    }
    return changes.length ? { changes, sequential: true } : null;
};

const autoIndentFilter = EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged) return tr;
    const extra = tr.isUserEvent('input.paste')
        ? adjustPaste(tr)
        : tr.isUserEvent('move.line')
          ? adjustMove(tr)
          : null;
    return extra ? [tr, extra] : tr;
});

/**
 * Python: `except:`·`finally:`·`else:`·`elif …:`의 콜론을 치면 블록 머리(try·if·for 등)와 같은 들여쓰기로.
 * CodeMirror 기본은 `except `처럼 띄어 쓴 경우만 알아보고, `except:`는 문법 분석이 엇나가 그대로 둡니다.
 */
const PY_CLAUSE = /^\s*(except\b[^:]*|finally|else|elif\b[^:]*):$/;
const pythonClauseFilter = EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || !tr.isUserEvent('input.type')) return tr;
    const state = tr.startState;
    if (state.selection.ranges.length !== 1) return tr;
    if (state.facet(language)?.name !== 'python') return tr;
    const doc = tr.newDoc;
    const head = tr.newSelection.main.head;
    const line = doc.lineAt(head);
    if (!PY_CLAUSE.test(doc.sliceString(line.from, head))) return tr;
    const ws = leading(line.text);
    const cur = columns(ws, state.tabSize);
    // 아직 위 줄과 같은 들여쓰기(본문 안)일 때만. 이미 손으로 맞춰 둔 줄은 그대로 둡니다.
    let prev = line.number - 1;
    while (prev >= 1 && !doc.line(prev).text.trim()) prev--;
    if (prev < 1 || columns(leading(doc.line(prev).text), state.tabSize) !== cur) return tr;
    // 그 위에서 이 줄보다 덜 들여쓴 가장 가까운 줄 = 블록 머리
    for (let n = prev - 1; n >= 1; n--) {
        const text = doc.line(n).text;
        if (!text.trim()) continue;
        const indent = columns(leading(text), state.tabSize);
        if (indent >= cur) continue;
        return [
            tr,
            {
                changes: { from: line.from, to: line.from + ws.length, insert: ' '.repeat(indent) },
                sequential: true,
            },
        ];
    }
    return tr;
});

/** 완전히 빈 줄이면 그 자리에 맞는 들여쓰기 칸 수 (빈 줄이 아니거나 0칸이면 null) */
export const emptyLineIndent = (state: EditorState, pos: number) => {
    const line = state.doc.lineAt(pos);
    if (line.length !== 0) return null;
    if (inStringOrComment(state, pos)) return null;
    const indent =
        state.facet(language)?.name === 'python'
            ? pythonBlankIndent(state, line.number)
            : indentationAt(state, line.from);
    return indent ? indent : null;
};

/**
 * Python의 빈 줄은 문법만으로는 본문이 이어지는지 끝났는지 알 수 없어(파일 끝이면 0칸이 됨) 위 줄을 봅니다.
 * Enter를 눌렀을 때와 같은 규칙: `:`로 끝나면 한 단계 더, return 등 다음이면 한 단계 덜, 아니면 같게.
 */
const pythonBlankIndent = (state: EditorState, lineNumber: number) => {
    for (let n = lineNumber - 1; n >= 1; n--) {
        const text = state.doc.line(n).text;
        if (!text.trim()) continue;
        const indent = columns(leading(text), state.tabSize);
        const code = withoutComment(text);
        if (/[:([{]$/.test(code)) return indent + getIndentUnit(state);
        if (endsPythonBlock(code)) return Math.max(0, indent - getIndentUnit(state));
        return indent;
    }
    return 0;
};

/**
 * 비어 있는 줄에서 글자를 치면 들여쓰기를 먼저 넣습니다. (커서가 맨 앞에 있어도 제자리에서 시작)
 * 닫는 괄호 등은 그 뒤 indentOnInput이 다시 맞춥니다.
 * Python은 빼둡니다. 들여쓰기가 곧 블록이라, 블록을 끝내려고 맨 앞에서 치면 그 자리에 써야 합니다.
 * (Python 빈 줄에서도 Tab은 들여쓰기 자리로 한 번에 갑니다)
 */
const emptyLineTypingFilter = EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || !tr.isUserEvent('input.type')) return tr;
    const state = tr.startState;
    if (state.selection.ranges.length !== 1 || !state.selection.main.empty) return tr;
    if (state.facet(language)?.name === 'python') return tr;
    let typed = '';
    let count = 0;
    tr.changes.iterChanges((fromA, toA, _fb, _tb, text) => {
        count++;
        if (fromA === toA) typed = text.toString();
    });
    if (count !== 1 || !typed.trim() || typed.includes('\n')) return tr;
    const pos = state.selection.main.head;
    const indent = emptyLineIndent(state, pos);
    if (indent === null) return tr;
    const from = state.doc.lineAt(pos).from;
    return [tr, { changes: { from, insert: ' '.repeat(indent) }, sequential: true }];
});

export const autoIndent: Extension = [autoIndentFilter, pythonClauseFilter, emptyLineTypingFilter];
