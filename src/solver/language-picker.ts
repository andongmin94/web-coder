// 언어 고르기: BOJ 제출 페이지의 언어 상자(jQuery Chosen)와 같은 모양과 동작.
// 닫힌 상자를 누르면 아래로 목록이 열리고, 맨 위 검색 칸에 치면 단어 앞부분이 맞는 언어만 남습니다.
// ↑↓로 고르고 Enter로 정하며 Esc나 바깥을 누르면 닫힙니다.
// 실제 값은 원래 <select>(숨김)에 두고 change 이벤트를 보내므로, 나머지 코드는 select만 봅니다.
import { h } from './dom.ts';

/** 검색어가 단어 앞부분에 맞는 위치 (Chosen의 기본 검색: "py"는 Python, PyPy3에 맞음). 없으면 -1 */
export const matchStart = (label: string, query: string) => {
    const q = query.trim().toLowerCase();
    if (!q) return 0;
    const text = label.toLowerCase();
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1))
        if (i === 0 || /[\s(\-_/.]/.test(text[i - 1])) return i;
    return -1;
};

export const setupLanguagePicker = (select: HTMLSelectElement) => {
    const label = h('span');
    const single = h(
        'button',
        {
            type: 'button',
            class: 'lang-picker-single',
            'aria-haspopup': 'listbox',
            'aria-expanded': 'false',
            'aria-label': select.getAttribute('aria-label') ?? '언어',
        },
        [label, h('b', { 'aria-hidden': 'true' })]
    );
    const search = h('input', {
        type: 'text',
        class: 'lang-picker-input',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': '언어 찾기',
    });
    const results = h('ul', { class: 'lang-picker-results', role: 'listbox' });
    const drop = h('div', { class: 'lang-picker-drop', hidden: true }, [
        h('div', { class: 'lang-picker-search' }, [search]),
        results,
    ]);
    const container = h('div', { class: 'lang-picker' }, [single, drop]);
    select.hidden = true;
    select.after(container);

    /** 지금 목록에 보이는 항목과 강조한 위치 */
    let shown: HTMLOptionElement[] = [];
    let highlighted = -1;

    const refresh = () => {
        label.textContent = select.selectedOptions[0]?.textContent ?? '';
        single.disabled = select.disabled;
        container.classList.toggle('lang-picker-disabled', select.disabled);
        if (select.disabled) close();
    };

    const highlight = (index: number, scroll = true) => {
        highlighted = Math.max(-1, Math.min(index, shown.length - 1));
        results.querySelectorAll('li').forEach((li, i) => {
            li.classList.toggle('highlighted', i === highlighted);
            li.setAttribute('aria-selected', String(i === highlighted));
        });
        if (scroll && highlighted >= 0)
            results.children[highlighted]?.scrollIntoView({ block: 'nearest' });
    };

    const renderResults = () => {
        const query = search.value;
        shown = [...select.options].filter((o) => matchStart(o.textContent ?? '', query) >= 0);
        results.replaceChildren(
            ...(shown.length
                ? shown.map((option, i) => {
                      const text = option.textContent ?? '';
                      const at = matchStart(text, query);
                      const len = query.trim().length;
                      const li = h(
                          'li',
                          {
                              class: `active-result${option.selected ? ' result-selected' : ''}`,
                              role: 'option',
                          },
                          // 검색어에 맞는 부분에 밑줄 (Chosen처럼)
                          len
                              ? [
                                    text.slice(0, at),
                                    h('em', {}, text.slice(at, at + len)),
                                    text.slice(at + len),
                                ]
                              : text
                      );
                      li.addEventListener('mouseenter', () => highlight(i, false));
                      li.addEventListener('mousedown', (e) => e.preventDefault());
                      li.addEventListener('click', () => choose(option));
                      return li;
                  })
                : [h('li', { class: 'no-results' }, `일치하는 언어가 없습니다: "${query}"`)])
        );
        const selected = shown.findIndex((o) => o.selected);
        highlight(query.trim() ? 0 : Math.max(0, selected));
    };

    const isOpen = () => !drop.hidden;
    const open = (initial = '') => {
        if (select.disabled || isOpen()) return;
        drop.hidden = false;
        container.classList.add('lang-picker-open');
        single.setAttribute('aria-expanded', 'true');
        search.value = initial;
        renderResults();
        search.focus();
    };
    function close(focusButton = false) {
        if (!isOpen()) return;
        drop.hidden = true;
        container.classList.remove('lang-picker-open');
        single.setAttribute('aria-expanded', 'false');
        if (focusButton) single.focus();
    }
    const choose = (option: HTMLOptionElement) => {
        close(true);
        if (option.value === select.value) return;
        select.value = option.value;
        refresh();
        select.dispatchEvent(new Event('change', { bubbles: true }));
    };

    single.addEventListener('click', () => (isOpen() ? close(true) : open()));
    single.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open();
        } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            // 닫힌 상자에서 글자를 치면 열면서 검색 (Chosen처럼)
            e.preventDefault();
            open(e.key);
        }
    });
    search.addEventListener('input', renderResults);
    search.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') highlight(highlighted + 1);
        else if (e.key === 'ArrowUp') highlight(highlighted - 1);
        else if (e.key === 'Enter') {
            if (shown[highlighted]) choose(shown[highlighted]);
        } else if (e.key === 'Escape') close(true);
        else if (e.key === 'Tab') close();
        else return;
        e.preventDefault();
        e.stopPropagation();
    });
    // 바깥을 누르면 닫기
    document.addEventListener('mousedown', (e) => {
        if (isOpen() && !container.contains(e.target as Node)) close();
    });

    // select의 항목이 바뀌거나(언어 목록) 잠기면(실행 중) 따라갑니다.
    new MutationObserver(refresh).observe(select, {
        childList: true,
        attributes: true,
        attributeFilter: ['disabled'],
    });
    select.addEventListener('change', refresh);
    refresh();

    /** select.value를 코드에서 바꾼 뒤 부릅니다. (value는 이벤트가 없어 따라갈 수 없음) */
    return { refresh };
};
