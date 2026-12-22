// Python 코드를 글자만 보고 문장 단위로 나눕니다. (문자열·주석·괄호를 구분)
// 붙여넣는 중이거나 쓰다 만 코드는 문법 트리가 어긋나므로 들여쓰기 판단에는 이것을 씁니다.

const TOKEN =
    /("""|''')(?:\\[\s\S]|(?!\1)[\s\S])*(?:\1)?|"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?|#.*|\\\n|[([{]|[)\]}]|\n/g;

/** 문장별 코드(주석 제외, 앞의 들여쓰기 포함)와 끝난 뒤 닫히지 않은 괄호 수. 괄호·문자열 안의 줄바꿈은 나누지 않습니다. */
const scan = (text: string) => {
    const statements: string[] = [];
    let code = '';
    let depth = 0;
    let last = 0;
    for (const match of text.matchAll(TOKEN)) {
        const token = match[0];
        code += text.slice(last, match.index);
        last = match.index + token.length;
        if (token[0] === '#') continue;
        if (token === '\n' && depth === 0) {
            statements.push(code);
            code = '';
            continue;
        }
        if (/^[([{]$/.test(token)) depth++;
        else if (/^[)\]}]$/.test(token)) depth = Math.max(0, depth - 1);
        code += token;
    }
    statements.push(code + text.slice(last));
    return { statements: statements.filter((s) => s.trim()), depth };
};

export const pythonStatements = (text: string) => scan(text).statements;

/** 주석을 뺀 한 줄. 문자열 안의 #은 남깁니다. */
export const withoutComment = (line: string) => pythonStatements(line).join('').trimEnd();

/** 이 줄로 블록이 끝나는지: return·break 등이고, 괄호나 `\`로 다음 줄에 이어지지 않음 */
export const endsPythonBlock = (line: string) =>
    /^\s*(return|break|continue|pass|raise)\b/.test(line) &&
    scan(line).depth === 0 &&
    !/\\\s*$/.test(line);
