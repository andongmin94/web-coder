// C++ 컴파일에 쓰는 옵션과 헤더. 컴파일 워커(compiler-worker.ts)와 테스트(cpp-build.test.ts)가 같이 씁니다.
import { BITSET_HEADER, GNU_EXT_HEADERS } from './cpp-gnu.ts';
import { BITS_STDCXX, FAST_IO_HEADER } from './cpp-header.ts';
import { BITS_EXTCXX, PBDS_TREE } from './cpp-pbds.ts';
import { SIMD_HEADERS } from './cpp-simd.ts';
import { CPP_STACK_SIZE } from './types.ts';

export type Tree = { [name: string]: Tree | string | Uint8Array };

/**
 * 예외(try/catch/throw) 지원. YoWASP sysroot의 libc++는 예외 없이 빌드된 것이라
 * wasi-sdk의 예외 지원 libc++/libc++abi/libunwind(public/clang-eh/)를 대신 링크합니다.
 * 이 라이브러리가 새 방식의 wasm 예외 명령(exnref)을 쓰므로 사용자 코드도 같은 방식으로 만듭니다.
 */
const EH_COMPILE_FLAGS = ['-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false'];
const EH_LINK_FLAGS = [
    // LTO로 링크 때 만드는 코드에도 같은 옵션이 들어가야 합니다.
    '-Wl,-mllvm,-wasm-enable-eh',
    '-Wl,-mllvm,-exception-model=wasm',
    '-Wl,-mllvm,-wasm-use-legacy-eh=false',
    '-L./eh',
    '-lunwind',
    // 잡히지 않은 예외를 알려 주는 래퍼 (cpp-header.ts의 __wrap___main_void)
    '-Wl,--wrap=__main_void',
];

/** 표준에서는 빠졌지만 GCC(libstdc++)는 계속 두고 있는 것. (C++17의 random_shuffle, bind2nd 등) */
const REMOVED_BUT_IN_GCC = [
    'CXX17_REMOVED_AUTO_PTR',
    'CXX17_REMOVED_BINDERS',
    'CXX17_REMOVED_RANDOM_SHUFFLE',
    'CXX17_REMOVED_UNARY_BINARY_FUNCTION',
    'CXX20_REMOVED_BINDER_TYPEDEFS',
    'CXX20_REMOVED_NEGATORS',
].map((name) => `-D_LIBCPP_ENABLE_${name}`);

export const commonFlags = (std: string, exceptions: boolean) => [
    `-std=${std}`,
    '-O2',
    // 오브젝트 파일 대신 비트코드로 넘겨 링크 때 코드를 만듭니다. wasm 오브젝트 파일은 0으로 채운
    // 전역 배열을 그대로 담아서, int a[4000000] 같은 선언만으로 컴파일이 5초 넘게 걸립니다.
    // (배열 크기의 제곱으로 느려짐. LTO에서는 200MB 배열도 1초 안팎)
    '-flto',
    ...(exceptions ? EH_COMPILE_FLAGS : ['-fno-exceptions']),
    // clock()은 WASI에 없어서 벽시계 기반 에뮬레이션을 씁니다.
    '-D_WASI_EMULATED_PROCESS_CLOCKS',
    // mmap(fd 0)으로 입력을 읽는 풀이용. 메모리를 잡아 pread로 채우는 에뮬레이션입니다.
    '-D_WASI_EMULATED_MMAN',
    ...REMOVED_BUT_IN_GCC,
    // GCC에서는 경고뿐인 것 (clang은 C++17부터 register를 에러로 봄)
    '-Wno-register',
    '-Wno-deprecated-declarations',
    '-fno-color-diagnostics',
    '-ferror-limit=10',
    '-I.',
    // libc++·clang의 같은 이름 헤더보다 먼저 찾습니다.
    '-I./compat',
];

export const linkFlags = (exceptions: boolean) => [
    ...(exceptions ? EH_LINK_FLAGS : []),
    `-Wl,-z,stack-size=${CPP_STACK_SIZE}`,
    '-lwasi-emulated-process-clocks',
    '-lwasi-emulated-mman',
    // 기본 libc는 long double의 printf/scanf(cin, cout도 이것을 씀)를 빼 두어서, 쓰면 abort로 끝납니다.
    '-lc-printscan-long-double',
];

export const headerTree = (): Tree => ({
    bits: { 'stdc++.h': BITS_STDCXX, 'extc++.h': BITS_EXTCXX },
    ext: { ...PBDS_TREE, ...GNU_EXT_HEADERS },
    compat: { bitset: BITSET_HEADER, ...SIMD_HEADERS },
    webcoder: { 'fastio.h': FAST_IO_HEADER },
});

/** PCH는 헤더 내용과 컴파일 옵션이 같을 때만 다시 쓸 수 있습니다. */
export const PCH_SEED = [
    BITS_STDCXX,
    BITSET_HEADER,
    commonFlags('', false).join(' '),
    commonFlags('', true).join(' '),
].join('\n');
