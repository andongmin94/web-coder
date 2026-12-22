import './public-assets.test-helper.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runPython } from './python.ts';

const run = async (source: string, input = '') => {
    const { stdout, stderr } = await runPython(source, input);
    assert.equal(stderr, '');
    return stdout;
};

test('os.read·fstat, /dev/stdin, mmap식 빠른 입력', async () => {
    const input = '3 4\n가 나\n';
    for (const read of [
        'os.read(0, os.fstat(0).st_size)',
        'open("/dev/stdin", "rb").read()',
        'open(0, "rb").read()',
        'sys.stdin.buffer.read()',
    ])
        assert.equal(
            await run(`import os, sys\nprint(${read}.decode().split())`, input),
            "['3', '4', '가', '나']\n"
        );
});

test('threading.Thread와 깊은 재귀 관용구, ThreadPoolExecutor', async () => {
    const out = await run(
        `import sys, threading
from concurrent.futures import ThreadPoolExecutor
sys.setrecursionlimit(10**6)
threading.stack_size(1 << 27)
def main():
    print(threading.current_thread().name, input())
t = threading.Thread(target=main, name='W')
t.start()
t.join()
with ThreadPoolExecutor(2) as ex:
    print(list(ex.map(abs, [-1, 2])), ex.submit(pow, 2, 5).result())
`,
        'hi\n'
    );
    assert.equal(out, 'W hi\n[1, 2] 32\n');
});

test('asyncio.run, zlib, ctypes', async () => {
    const out = await run(`import asyncio, ctypes, gzip, zlib
async def f(i):
    await asyncio.sleep(0.01 * (3 - i))
    print(i, end=' ')
    return i * i
async def main():
    print(await asyncio.gather(*map(f, range(3))))
asyncio.run(main())
data = b'web coder ' * 100
print(zlib.crc32(data), zlib.decompress(zlib.compress(data)) == data, gzip.decompress(gzip.compress(data)) == data)
print(ctypes.c_int(2**31).value, ctypes.c_uint32(-1).value)
`);
    const crc = (await import('node:zlib')).crc32('web coder '.repeat(100));
    assert.equal(out, `2 1 0 [0, 1, 4]\n${crc} True True\n-2147483648 4294967295\n`);
});

test('numpy는 이유를 알리는 ImportError', async () => {
    const { stdout, stderr } = await runPython('import numpy', '');
    assert.equal(stdout, '');
    assert.match(stderr, /numpy/);
    assert.match(stderr, /[가-힣]/);
});
