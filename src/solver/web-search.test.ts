import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchQuery, searchUrl } from './web-search.ts';

test('검색어는 친 그대로 (공백만 정리)', () => {
    assert.equal(searchQuery('  길이   재는 거 '), '길이 재는 거');
    assert.equal(searchQuery('   '), '');
});

test('구글 AI 모드로 열고, 주소에 넣을 때 특수 문자를 바꿈', () => {
    assert.equal(searchUrl('C++ a&b'), 'https://www.google.com/search?udm=50&q=C%2B%2B%20a%26b');
});
