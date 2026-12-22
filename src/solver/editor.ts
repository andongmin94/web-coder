// CodeMirror 6 에디터 (+ 언어별 인텔리센스)
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state';
import {
    drawSelection,
    dropCursor,
    EditorView,
    highlightActiveLine,
    highlightActiveLineGutter,
    highlightSpecialChars,
    keymap,
    lineNumbers,
    scrollPastEnd,
} from '@codemirror/view';
import { bracketMatching, foldGutter, indentOnInput, indentUnit } from '@codemirror/language';
import { history } from '@codemirror/commands';
import { closeBrackets } from '@codemirror/autocomplete';
import { highlightSelectionMatches } from '@codemirror/search';
import type { RuntimeInfo } from '../shared/languages.ts';
import type { LanguageIntel } from '../intel/types.ts';
import { intelExtensions } from './intel-ext.ts';
import { BASE_KEYS, keymapExtension, vimWriteHandler, type KeymapName } from './keymaps.ts';
import { indentGuides } from './indent-guides.ts';
import { autoIndent } from './auto-indent.ts';
import { highlightUsages } from './usages.ts';
import { lineNumberMouseDown } from './line-select.ts';
import { languageExtension } from './syntax.ts';
import { formatContext } from './format.ts';
import { searchBox } from './search-box.ts';
import { DEFAULT_THEME, editorThemeExtension } from './themes.ts';

/**
 * 글자를 고르는 동안에는 현재 줄 배경을 끕니다. (VS Code처럼) 대부분의 테마는 현재 줄 색이 불투명해서,
 * 그 위에 그려지는 줄 배경이 그 아래 선택 영역을 가려 커서가 있는 줄의 선택이 보이지 않았습니다.
 */
const activeLineYieldsToSelection: Extension = [
    EditorView.editorAttributes.compute(['selection'], (state): Record<string, string> =>
        state.selection.ranges.some((r) => !r.empty) ? { class: 'cm-has-selection' } : {}
    ),
    // 테마의 .cm-activeLine보다 우선하도록 클래스를 하나 더 붙인 선택자
    EditorView.theme({
        '&.cm-has-selection .cm-activeLine': { backgroundColor: 'transparent', boxShadow: 'none' },
    }),
];

export type EditorHandlers = {
    onChange: (code: string) => void;
    onRun: () => void;
    onSubmit: () => void;
    /** 코드 정렬 실패 등 짧은 알림 */
    onNotice: (message: string) => void;
};

export class CodeEditor {
    private readonly view: EditorView;
    private readonly languageSlot = new Compartment();
    private readonly themeSlot = new Compartment();
    private readonly wrapSlot = new Compartment();
    private readonly keymapSlot = new Compartment();
    private keymapName: KeymapName = 'vscode';
    private theme = DEFAULT_THEME;
    private wrap = true;
    private readonly darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
    private languageExt: Extension = [];
    private formatLang: RuntimeInfo['editor'] | null = null;
    private readonly handlers: EditorHandlers;
    private intel: LanguageIntel | null = null;

    constructor(parent: HTMLElement, handlers: EditorHandlers) {
        this.handlers = handlers;
        this.view = new EditorView({ parent, state: this.createState('') });
        this.darkQuery.addEventListener('change', () => {
            this.view.dispatch({ effects: this.themeSlot.reconfigure(this.themeExt()) });
        });
    }

    /** "화면 밝기"를 직접 고른 경우 (null이면 시스템 설정) */
    private scheme: 'light' | 'dark' | null = null;

    private themeExt(): Extension {
        const dark = this.scheme ? this.scheme === 'dark' : this.darkQuery.matches;
        return editorThemeExtension(this.theme, dark);
    }

    /** 자동 테마가 따를 밝기. 화면 밝기를 고르면 시스템 설정 대신 그것을 따릅니다. */
    setScheme(scheme: 'light' | 'dark' | null) {
        this.scheme = scheme;
        this.view.dispatch({ effects: this.themeSlot.reconfigure(this.themeExt()) });
    }

    private wrapExt(): Extension {
        return this.wrap ? EditorView.lineWrapping : [];
    }

    /** 에디터 테마 (themes.ts의 id, 또는 시스템 설정을 따르는 AUTO_THEME) */
    setTheme(id: string) {
        this.theme = id;
        this.view.dispatch({ effects: this.themeSlot.reconfigure(this.themeExt()) });
    }

    /** 긴 줄을 화면 너비에 맞춰 접을지 */
    setWrap(wrap: boolean) {
        this.wrap = wrap;
        this.view.dispatch({ effects: this.wrapSlot.reconfigure(this.wrapExt()) });
    }

    /** 키 설정 (VS Code 또는 IntelliJ) */
    setKeymap(name: KeymapName) {
        this.keymapName = name;
        this.view.dispatch({ effects: this.keymapSlot.reconfigure(keymapExtension(name)) });
    }

    /** 글자 크기 같은 스타일이 바뀐 뒤 줄 높이를 다시 재게 합니다. */
    refresh() {
        this.view.requestMeasure();
    }

    private createState(doc: string, cursor?: number) {
        const { onRun, onSubmit, onChange, onNotice } = this.handlers;
        return EditorState.create({
            doc,
            selection: cursor === undefined ? undefined : { anchor: Math.min(cursor, doc.length) },
            extensions: [
                // 줄 번호를 누르거나 끌면 줄 단위로 고름 (VS Code·IntelliJ)
                lineNumbers({ domEventHandlers: { mousedown: lineNumberMouseDown } }),
                highlightActiveLineGutter(),
                highlightSpecialChars(),
                history(),
                foldGutter(),
                drawSelection(),
                dropCursor(),
                EditorState.allowMultipleSelections.of(true),
                indentOnInput(),
                autoIndent,
                bracketMatching(),
                closeBrackets(),
                highlightActiveLine(),
                activeLineYieldsToSelection,
                indentGuides,
                // 들여쓰기를 드래그할 때 다른 줄의 공백까지 선택된 것처럼 보이지 않게 합니다.
                highlightSelectionMatches({ wholeWords: true }),
                // IntelliJ처럼: 커서가 놓인 이름의 사용처를 칠하고, 마지막 줄 아래로도 스크롤
                highlightUsages,
                scrollPastEnd(),
                searchBox,
                Prec.highest(
                    keymap.of([
                        { key: 'Mod-Enter', run: () => (onRun(), true) },
                        { key: 'Mod-Shift-Enter', run: () => (onSubmit(), true) },
                    ])
                ),
                keymap.of(BASE_KEYS),
                vimWriteHandler.of(onRun),
                indentUnit.of('    '),
                EditorState.tabSize.of(4),
                intelExtensions(() => this.intel),
                this.formatLang
                    ? formatContext.of({ lang: this.formatLang, notify: onNotice })
                    : [],
                this.languageSlot.of(this.languageExt),
                this.themeSlot.of(this.themeExt()),
                this.wrapSlot.of(this.wrapExt()),
                // 키 설정별 단축키와 마우스 동작 (기본 키맵보다 먼저)
                this.keymapSlot.of(keymapExtension(this.keymapName)),
                EditorView.updateListener.of((update) => {
                    if (update.docChanged) onChange(update.state.doc.toString());
                }),
            ],
        });
    }

    get value() {
        return this.view.state.doc.toString();
    }

    get cursor() {
        return this.view.state.selection.main.head;
    }

    /** 문서를 교체합니다 (변경 이벤트 없이, 되돌리기 기록도 초기화). */
    /** cursor를 주면 그 위치에 커서를 둡니다. (템플릿을 올릴 때 코드를 쓸 줄) */
    load(code: string, runtime: RuntimeInfo, intel: LanguageIntel | null, cursor?: number) {
        this.languageExt = languageExtension(runtime.editor);
        this.formatLang = runtime.editor;
        this.intel = intel;
        this.view.setState(this.createState(code, cursor));
    }

    focus() {
        this.view.focus();
    }

    /** 결과 패널이 열릴 때 보이던 편집 줄만 따라갑니다. 다른 줄을 읽는 중이면 그대로 둡니다. */
    get cursorVisible() {
        const caret = this.view.coordsAtPos(this.view.state.selection.main.head);
        const rect = this.view.scrollDOM.getBoundingClientRect();
        return caret && caret.top < rect.bottom && caret.bottom > rect.top;
    }

    revealCursor() {
        this.view.dispatch({
            effects: EditorView.scrollIntoView(this.view.state.selection.main.head),
        });
    }

    /** 고른 글자(한 줄, 짧은 것만), 없으면 커서가 놓인 단어. 검색어를 미리 채울 때 씁니다. */
    selectedWord() {
        const { state } = this.view;
        const range = state.selection.main;
        if (!range.empty) {
            const text = state.sliceDoc(range.from, range.to);
            return text.includes('\n') || text.length > 100 ? '' : text;
        }
        const word = state.wordAt(range.head);
        return word ? state.sliceDoc(word.from, word.to) : '';
    }

    /** 내용을 통째로 바꿉니다. 일반 편집처럼 되돌리기(Ctrl+Z)로 돌아갈 수 있고 커서는 같은 줄 근처에 둡니다. */
    replaceAll(code: string) {
        const { state } = this.view;
        if (state.doc.toString() === code) return;
        const line = state.doc.lineAt(state.selection.main.head).number;
        this.view.dispatch({ changes: { from: 0, to: state.doc.length, insert: code } });
        const doc = this.view.state.doc;
        const target = doc.line(Math.min(line, doc.lines));
        this.view.dispatch({ selection: { anchor: target.from } });
    }

    /** 줄(1부터)과 열(1부터, 없으면 줄 처음 글자)로 커서를 옮기고 화면 가운데로 보여 줍니다. */
    goTo(line: number, column: number | null) {
        const doc = this.view.state.doc;
        const target = doc.line(Math.min(Math.max(1, line), doc.lines));
        const offset =
            column === null
                ? target.text.length - target.text.trimStart().length
                : Math.min(column - 1, target.length);
        const pos = target.from + Math.max(0, offset);
        this.view.dispatch({
            selection: { anchor: pos },
            effects: EditorView.scrollIntoView(pos, { y: 'center' }),
        });
        this.view.focus();
    }
}
