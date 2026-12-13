// 예제(결과) 패널 접기: 툴바의 ◨ 버튼. 접으면 에디터가 넓어지고, 넓은 화면에서는 버튼만 남은 좁은 띠가,
// 좁은 화면(결과가 에디터 아래)에서는 툴바 한 줄만 남습니다. 예제를 실행하거나 검색 칸 단축키를 누르면 다시 펼칩니다.
// (문제 패널 접기는 Ctrl+B)
import type { CodeEditor } from './editor.ts';
import type { Elements } from './elements.ts';
import { storage } from './storage.ts';

export const createResultsCollapse = (els: Elements, editor: CodeEditor) => {
    const button = els.toggleResultsButton;
    const isCollapsed = () => document.documentElement.classList.contains('results-collapsed');

    const set = (collapsed: boolean) => {
        const reveal = !collapsed && isCollapsed() && editor.cursorVisible;
        document.documentElement.classList.toggle('results-collapsed', collapsed);
        button.setAttribute('aria-pressed', String(collapsed));
        button.title = collapsed ? '예제 펼치기' : '예제 접기';
        editor.refresh();
        if (reveal) {
            const transitions = els.panes.getAnimations().map((a) => a.finished);
            void Promise.allSettled(transitions).then(() => editor.revealCursor());
        }
    };
    const save = (collapsed: boolean) => {
        set(collapsed);
        void storage.updatePrefs({ resultsCollapsed: collapsed });
    };
    button.addEventListener('click', () => save(!isCollapsed()));

    return {
        set,
        /** 접혀 있으면 펼칩니다. (실행 결과나 검색 칸을 보여 줄 때) */
        expand: () => {
            if (isCollapsed()) save(false);
        },
    };
};
