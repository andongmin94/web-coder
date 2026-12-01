// IntelliJ의 "커서가 놓인 이름의 사용처 강조": 변수·함수·타입 이름 위에 커서가 있으면
// 화면에 보이는 같은 이름을 모두 옅게 칠합니다. 키워드·숫자·문자열·주석에서는 칠하지 않습니다.
// (글자를 고른 경우는 CodeMirror의 highlightSelectionMatches가 맡습니다)
import { RangeSetBuilder, type EditorState } from '@codemirror/state';
import {
    Decoration,
    EditorView,
    ViewPlugin,
    type DecorationSet,
    type ViewUpdate,
} from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';

/** 이름을 나타내는 문법 노드 (언어마다 다름: Identifier, VariableName, PropertyName, TypeIdentifier, Definition 등) */
const NAME_NODE = /Identifier|Name|Definition/;

const usage = Decoration.mark({ class: 'cm-usage' });

/** 커서가 놓인 이름 (없거나 이름이 아니면 null) */
export const nameAtCursor = (state: EditorState) => {
    const sel = state.selection;
    if (sel.ranges.length !== 1 || !sel.main.empty) return null;
    const word = state.wordAt(sel.main.head);
    if (!word) return null;
    const text = state.sliceDoc(word.from, word.to);
    if (!/^[A-Za-z_$][\w$]*$/.test(text)) return null;
    const node = syntaxTree(state).resolveInner(word.from, 1);
    if (!NAME_NODE.test(node.name)) return null;
    return text;
};

const build = (view: EditorView): DecorationSet => {
    const name = nameAtCursor(view.state);
    if (!name) return Decoration.none;
    const builder = new RangeSetBuilder<Decoration>();
    const pattern = new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g');
    const tree = syntaxTree(view.state);
    for (const { from, to } of view.visibleRanges) {
        const text = view.state.sliceDoc(from, to);
        for (const m of text.matchAll(pattern)) {
            const start = from + m.index;
            // 같은 글자라도 주석·문자열 안의 것은 빼고 이름인 곳만
            if (!NAME_NODE.test(tree.resolveInner(start, 1).name)) continue;
            builder.add(start, start + name.length, usage);
        }
    }
    return builder.finish();
};

export const highlightUsages = [
    ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;
            constructor(view: EditorView) {
                this.decorations = build(view);
            }
            update(update: ViewUpdate) {
                if (update.selectionSet || update.docChanged || update.viewportChanged)
                    this.decorations = build(update.view);
            }
        },
        { decorations: (v) => v.decorations }
    ),
    // 어느 테마에서나 글자를 가리지 않는 옅은 회청색 (IntelliJ의 사용처 강조와 비슷하게)
    EditorView.baseTheme({
        '.cm-usage': { borderRadius: '2px' },
        '&light .cm-usage': { backgroundColor: 'rgba(90, 120, 170, 0.2)' },
        '&dark .cm-usage': { backgroundColor: 'rgba(150, 175, 215, 0.22)' },
    }),
];
