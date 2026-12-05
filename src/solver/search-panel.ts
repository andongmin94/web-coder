import type { Elements } from './elements.ts';
import { showToast } from './toast.ts';
import { searchQuery } from './web-search.ts';

type Answer = {
    text?: string;
    blocks?: { type: 'text' | 'code'; text: string }[];
    unavailable?: boolean;
    error?: string;
};

export function setupSearchPanel(els: Elements) {
    let lastQuery = '';
    let currentQuestion = '';
    let turn = 0;
    let generation = 0;
    let canReply = false;

    function updateSendButton() {
        els.sendFollowup.disabled = !canReply || !els.followupQuestion.value.trim();
    }

    function allowReply(allowed: boolean) {
        canReply = allowed;
        updateSendButton();
    }

    function showAnswer(visible: boolean) {
        els.examplesView.hidden = visible;
        els.searchView.hidden = !visible;
        els.showGoogleSearch.textContent = visible ? '예제' : '검색';
        els.showGoogleSearch.title = visible ? '예제로 돌아가기' : '검색 결과 보기';
        els.showGoogleSearch.setAttribute('aria-expanded', String(visible));
    }

    async function readAnswer(current: number) {
        els.searchStatus.textContent = '구글 AI 답변을 불러오는 중…';
        els.checkSearchAnswer.hidden = true;
        try {
            const deadline = Date.now() + 60_000;
            do {
                const answer: Answer = await chrome.runtime.sendMessage({
                    type: 'read-google-search',
                    query: currentQuestion,
                    turn,
                });
                if (current !== generation) return;
                if (answer.text) {
                    const blocks = answer.blocks?.length
                        ? answer.blocks
                        : [{ type: 'text', text: answer.text }];
                    els.searchAnswer.append(
                        ...blocks.map((block) => {
                            const element = document.createElement(
                                block.type === 'code' ? 'pre' : 'p'
                            );
                            element.textContent = block.text;
                            return element;
                        })
                    );
                    els.searchStatus.textContent = '';
                    allowReply(true);
                    return;
                }
                if (answer.error || answer.unavailable) break;
                await new Promise((resolve) => window.setTimeout(resolve, 1000));
            } while (current === generation && Date.now() < deadline);
        } catch {
            // 아래 버튼으로 같은 답변을 다시 읽을 수 있습니다.
        }
        if (current === generation) {
            els.searchStatus.textContent = '답변을 아직 불러오지 못했어요.';
            els.checkSearchAnswer.hidden = false;
        }
    }

    async function search(query: string) {
        const current = ++generation;
        lastQuery = currentQuestion = query;
        turn = 0;
        allowReply(false);
        els.followupQuestion.value = '';
        els.searchQuestion.textContent = query;
        els.searchQuestion.title = query;
        els.searchAnswer.replaceChildren();
        els.searchStatus.textContent = '구글 AI 답변을 불러오는 중…';
        els.checkSearchAnswer.hidden = true;
        els.visitGoogleSearch.disabled = true;
        showAnswer(true);
        els.searchAnswer.parentElement!.scrollTop = 0;
        try {
            const opened = await chrome.runtime.sendMessage({ type: 'open-google-search', query });
            if (current !== generation) return;
            if (!opened?.ok) {
                els.searchStatus.textContent = opened?.error ?? '구글 검색을 열지 못했어요.';
                return;
            }
            els.visitGoogleSearch.disabled = false;
            await readAnswer(current);
        } catch {
            if (current === generation) els.searchStatus.textContent = '구글 검색을 열지 못했어요.';
        }
    }

    els.followupQuestion.addEventListener('input', updateSendButton);
    els.followupQuestion.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.stopPropagation();
        if (event.isComposing || event.keyCode === 229 || event.shiftKey) return;
        event.preventDefault();
        els.followupForm.requestSubmit();
    });
    els.followupForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const query = els.followupQuestion.value.trim();
        if (!canReply || !query) return;
        const current = ++generation;
        allowReply(false);
        els.searchStatus.textContent = '후속 질문을 보내는 중…';
        try {
            const sent = await chrome.runtime.sendMessage({
                type: 'followup-google-search',
                query,
                previous: currentQuestion,
                turn,
            });
            if (current !== generation) return;
            if (!sent?.ok) {
                els.searchStatus.textContent = sent?.error ?? '후속 질문을 보내지 못했어요.';
                allowReply(true);
                return;
            }
            currentQuestion = query;
            turn++;
            if (els.followupQuestion.value.trim() === query) els.followupQuestion.value = '';
            const heading = document.createElement('h3');
            heading.className = 'followup-heading';
            heading.textContent = query;
            els.searchAnswer.append(heading);
            heading.scrollIntoView({ block: 'nearest' });
            await readAnswer(current);
        } catch {
            if (current === generation) {
                els.searchStatus.textContent = '질문 전송을 확인하지 못했어요.';
                allowReply(true);
            }
        }
    });
    els.checkSearchAnswer.addEventListener('click', () => void readAnswer(++generation));
    els.webSearchForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const query = searchQuery(els.webSearchInput.value);
        if (query) void search(query);
    });
    els.showGoogleSearch.addEventListener('click', () => {
        if (!els.searchView.hidden) {
            showAnswer(false);
            return;
        }
        const query = searchQuery(els.webSearchInput.value);
        if (query && query !== lastQuery) void search(query);
        else if (lastQuery) showAnswer(true);
        else els.webSearchInput.focus();
    });
    els.visitGoogleSearch.addEventListener('click', async () => {
        try {
            const reply = await chrome.runtime.sendMessage({ type: 'visit-google-search' });
            if (reply.error) showToast(reply.error, 'error');
        } catch {
            showToast('구글 탭을 열지 못했어요. 다시 검색해 주세요.', 'error');
        }
    });

    return { showExamples: () => showAnswer(false) };
}
