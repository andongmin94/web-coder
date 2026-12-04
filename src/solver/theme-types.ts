// 에디터 테마의 모양 (themes.ts, 자동으로 만든 theme-data.ts가 같이 씀)

export type Palette = {
    bg: string;
    fg: string;
    /** 줄 번호 */
    gutter: string;
    /** 커서가 있는 줄의 줄 번호 (없으면 fg) */
    gutterActive?: string;
    /** 줄 번호 영역 배경 (없으면 bg) */
    gutterBg?: string;
    /** 현재 줄 색을 줄 번호 칸까지 칠하는지 (JetBrains: 칠함, VS Code: 안 칠함. 없으면 칠함) */
    gutterHighlight?: boolean;
    /** 현재 줄 배경 (투명할 수 있음) */
    activeLine: string;
    /** 현재 줄 2px 테두리 (VS Code의 editor.lineHighlightBorder) */
    activeLineBorder?: string;
    /** 짝 괄호 배경과 테두리 (없으면 선택 색과 줄 번호 색 테두리) */
    bracket?: string;
    bracketBorder?: string;
    selection: string;
    cursor: string;
    keyword: string;
    /** if, for, return 등 흐름 제어 (없으면 keyword) */
    control?: string;
    string: string;
    number: string;
    comment: string;
    function: string;
    type: string;
    variable: string;
    constant: string;
    /** 전처리기, 어노테이션 */
    meta: string;
};

export type EditorTheme = {
    id: string;
    name: string;
    /** 선택 목록에서 묶어 보여 줄 이름 (출처) */
    group: string;
    dark: boolean;
};

export type ThemeDefinition = EditorTheme & { palette: Palette };
