import { readPublic } from './public-assets.test-helper.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commonFlags, headerTree, linkFlags, type Tree } from './cpp-build.ts';
import { usesExceptions } from './cpp-header.ts';
import { runWasi } from './wasi.ts';

const { commands } = await import('@yowasp/clang');

/** compiler-worker.ts와 같은 옵션으로(PCH만 빼고) 컴파일해서 실행합니다. */
const run = async (std: string, source: string, input = '') => {
    const exceptions = usesExceptions(source);
    const files: Tree = { 'main.cpp': source, ...headerTree() };
    if (exceptions)
        files.eh = Object.fromEntries(
            ['libc++.a', 'libc++abi.a', 'libunwind.a'].map((n) => [n, readPublic(`clang-eh/${n}`)])
        );
    let log = '';
    const collect = (bytes: Uint8Array | null) => {
        if (bytes) log += new TextDecoder().decode(bytes);
    };
    const args = [
        ...commonFlags(std, exceptions),
        '-include',
        'webcoder/fastio.h',
        ...linkFlags(exceptions),
        'main.cpp',
        '-o',
        'program.wasm',
    ];
    let out: Tree;
    try {
        out = (await commands['clang++'](args, files, {
            stdout: collect,
            stderr: collect,
        })) as Tree;
    } catch (error) {
        assert.fail(`${String(error)}\n${log}`);
    }
    const program = out['program.wasm'] as Uint8Array<ArrayBuffer>;
    const result = await runWasi(await WebAssembly.compile(program), ['program'], {}, input);
    assert.equal(result.stderr, '');
    return result.stdout;
};

test('GCC에만 있는 것: bitset _Find_*, random_shuffle, rope, pb_ds priority_queue, long double, 스레드', async () => {
    const source = `#include <bits/stdc++.h>
#include <ext/rope>
#include <ext/pb_ds/priority_queue.hpp>
using namespace std;
int main() {
    long double x;
    cin >> x;
    printf("%.12Lf ", x / 3);
    cout << x * 2 << "\\n";
    bitset<100> b;
    b[3] = b[70] = 1;
    for (int i = b._Find_first(); i < 100; i = b._Find_next(i)) cout << i << " ";
    vector<int> v{1, 2, 3};
    random_shuffle(v.begin(), v.end());
    cout << accumulate(v.begin(), v.end(), 0) << "\\n";
    __gnu_cxx::crope r = "hello";
    r.insert(2, "XY");
    cout << r.substr(1, 4) << " ";
    __gnu_pbds::priority_queue<int, less<int>, __gnu_pbds::pairing_heap_tag> p, q;
    auto it = p.push(3);
    q.push(5);
    p.modify(it, 9);
    p.join(q);
    cout << p.top() << p.size() << q.size() << "\\n";
    int s = 0;
    mutex m;
    vector<thread> t;
    for (int i = 0; i < 4; i++) t.emplace_back([&, i] { lock_guard<mutex> g(m); s += i; });
    for (auto &e : t) e.join();
    cout << s << async([] { return 7; }).get() << "\\n";
}`;
    assert.equal(await run('c++17', source, '1.5'), '0.500000000000 3\n3 70 6\neXYl 920\n67\n');
});

test('AVX2 내장 함수와 mmap 입력, target pragma', async () => {
    const source = `#pragma GCC optimize("O3")
#pragma GCC target("avx2,bmi,popcnt")
#include <immintrin.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <cstdio>
int main() {
    struct stat st;
    fstat(0, &st);
    char *p = (char *)mmap(0, st.st_size, PROT_READ, MAP_SHARED, 0, 0);
    int n = 0;
    for (int i = 0; i < st.st_size && p[i] >= '0'; i++) n = n * 10 + p[i] - '0';
    alignas(32) int a[8];
    __m256i v = _mm256_add_epi32(_mm256_set1_epi32(n), _mm256_setr_epi32(0, 1, 2, 3, 4, 5, 6, 7));
    _mm256_store_si256((__m256i *)a, v);
    printf("%d %d %d %d\\n", (int)st.st_size, a[0], a[7], _mm256_movemask_epi8(_mm256_cmpgt_epi32(v, _mm256_set1_epi32(n + 5))));
}`;
    assert.equal(await run('c++20', source, '1234\n'), `5 1234 1241 ${0xff000000 | 0}\n`);
});
