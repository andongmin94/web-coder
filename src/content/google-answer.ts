import { searchQuery } from '../solver/web-search.ts';

type AnswerBlock = { type: 'text' | 'code'; text: string };

// Google의 답변 본문 안에서만 읽습니다. 인용 버튼, 도구 모음과 면책 문구는 제외합니다.
function answerBlocks(body: HTMLElement) {
    const blocks: AnswerBlock[] = [];
    let prose = '';
    const newline = () => {
        if (prose && !prose.endsWith('\n')) prose += '\n';
    };
    const flush = () => {
        const text = prose.replace(/[ \t]+\n/g, '\n').trim();
        if (text) blocks.push({ type: 'text', text });
        prose = '';
    };

    function visit(node: Node) {
        if (node instanceof Text) {
            prose += node.data.replace(/\s+/g, ' ');
            return;
        }
        if (!(node instanceof HTMLElement)) return;
        if (node.matches('button, [role="button"], [aria-hidden="true"], [data-xid="Gd7Hsc"]'))
            return;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') return;
        const pre = node.matches('.aiModeUiCodeBlock__Container')
            ? node.querySelector('pre')
            : node;
        if (pre instanceof HTMLPreElement) {
            flush();
            const code = pre.innerText.replace(/\n$/, '');
            if (code) blocks.push({ type: 'code', text: code });
            return;
        }
        if (node instanceof HTMLBRElement) {
            prose += '\n';
            return;
        }
        const cell = node instanceof HTMLTableCellElement;
        const line = !cell && !style.display.startsWith('inline') && style.display !== 'contents';
        if (line) newline();
        if (node instanceof HTMLLIElement) {
            const list = node.parentElement;
            prose +=
                list instanceof HTMLOListElement
                    ? `${list.start + Array.from(list.children).indexOf(node)}. `
                    : '• ';
        }
        node.childNodes.forEach(visit);
        if (cell) prose += '\t';
        if (line) newline();
    }

    visit(body);
    flush();
    return blocks;
}

const answerBody = '[data-container-id="main-col"] > [data-container-id]';

function findTurn(rootQuery: string, question: string, index: number) {
    const current = new URL(location.href);
    const urlQuery = searchQuery(current.searchParams.get('q') ?? '');
    if (
        !rootQuery ||
        !question ||
        current.pathname !== '/search' ||
        (urlQuery !== rootQuery && urlQuery !== question)
    )
        return;
    // 같은 질문을 반복해도 전송 시점에 이미 있던 답을 새 답으로 읽지 않습니다.
    const turns = Array.from(document.querySelectorAll('[data-complete] > h3')).flatMap(
        (heading) => {
            const body = heading.nextElementSibling?.querySelector<HTMLElement>(answerBody);
            return body ? [{ heading, body }] : [];
        }
    );
    const turn = turns[index];
    if (
        !turn ||
        !searchQuery(turns[0].heading.textContent ?? '').includes(rootQuery) ||
        turn.heading.parentElement?.getAttribute('data-complete') !== 'true' ||
        !searchQuery(turn.heading.textContent ?? '').includes(question)
    )
        return;
    return { count: turns.length, body: turn.body };
}

async function submitFollowup(question: string, count: number) {
    const plate = document.querySelector('[data-xid="aim-mars-input-plate"]');
    const input = Array.from(plate?.querySelectorAll('textarea') ?? []).find(
        (field) => field.offsetWidth > 0 && field.offsetHeight > 0
    );
    if (!plate || !input || input.disabled || input.readOnly || !question) {
        return { error: 'Google의 후속 질문 입력창을 사용할 수 없습니다.' };
    }
    if (input.value) {
        return { error: 'Google 원본에 작성 중인 질문이 있습니다. 먼저 원본에서 확인해 주세요.' };
    }
    input.value = question;
    input.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'insertText', data: question })
    );
    // Google이 입력 이벤트를 반영한 뒤 원본의 보내기 버튼을 사용합니다.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const send = plate.querySelector<HTMLButtonElement>(
        'button[data-xid="input-plate-send-button"]'
    );
    if (
        input.isConnected &&
        input.value === question &&
        send &&
        !send.disabled &&
        send.offsetWidth > 0
    ) {
        send.click();
        return { ok: true, after: count };
    }
    if (input.isConnected && input.value === question) {
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return { error: 'Google에서 질문을 보낼 수 없습니다. 원본 탭을 확인해 주세요.' };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return;
    const action = message?.type;
    if (action === 'check-google-search') {
        const url = new URL(location.href);
        const q = searchQuery(url.searchParams.get('q') ?? '');
        respond({
            matches:
                url.pathname === '/search' &&
                url.searchParams.get('udm') === '50' &&
                !!q &&
                (q === message.root || q === message.current),
        });
        return;
    }
    if (action !== 'read-google-answer' && action !== 'send-google-followup') return;
    const fromUser = action === 'send-google-followup';
    const root = fromUser ? message.query : (message.rootQuery ?? message.query);
    const previous = fromUser ? message.previous : message.query;
    const index = message.after ?? 0;
    const turn =
        typeof root === 'string' && typeof previous === 'string' && Number.isSafeInteger(index)
            ? findTurn(searchQuery(root), searchQuery(previous), index)
            : undefined;
    if (fromUser) {
        if (!turn || index !== turn.count - 1 || typeof message.question !== 'string') {
            respond({ error: 'Google 원본 대화가 바뀌었거나 아직 답변 중입니다.' });
            return;
        }
        void submitFollowup(message.question.trim(), turn.count).then(respond, () =>
            respond({ error: 'Google 원본에서 후속 질문을 보내지 못했습니다.' })
        );
        return true;
    }
    const blocks = turn ? answerBlocks(turn.body) : [];
    respond(
        blocks.length
            ? { text: blocks.map((block) => block.text).join('\n\n'), blocks, complete: true }
            : { text: '' }
    );
});
