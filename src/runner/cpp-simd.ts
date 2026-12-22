// x86 SIMD 내장 함수(<immintrin.h> 등)의 대체 구현.
// wasm에는 AVX가 없으므로 컴파일러의 벡터 확장과 반복문으로 같은 결과를 냅니다. (속도는 AVX보다 느림)
// 풀이에서 쓰는 SSE·AVX·AVX2·BMI 함수만 있습니다. 없는 함수는 "undeclared identifier"로 컴파일 에러가 납니다.

type Width = { p: string; bytes: 16 | 32; si: string };
const W: Width[] = [
    { p: '_mm', bytes: 16, si: 'si128' },
    { p: '_mm256', bytes: 32, si: 'si256' },
];
const ELEM = {
    i8: 'signed char',
    u8: 'unsigned char',
    i16: 'short',
    u16: 'unsigned short',
    i32: 'int',
    u32: 'unsigned int',
    i64: 'long long',
    u64: 'unsigned long long',
    f32: 'float',
    f64: 'double',
} as const;
type Elem = keyof typeof ELEM;
const SIZE = (e: Elem) => Number(e.slice(1)) / 8;
const times = (n: number) => Array.from({ length: n }, (_, i) => i);

const forWidth = ({ p, bytes, si }: Width) => {
    const I = `__m${bytes * 8}i`;
    const PS = `__m${bytes * 8}`;
    const PD = `__m${bytes * 8}d`;
    const v = (e: Elem) => `__wc_${e}x${bytes}`;
    const n = (e: Elem) => bytes / SIZE(e);
    const out: string[] = [];
    const fn = (ret: string, name: string, args: string, body: string) =>
        out.push(`__WC_FN ${ret} ${p}_${name}(${args}) { ${body} }`);
    /** 원소마다 계산 */
    const each = (e: Elem, expr: string, r: Elem = e) =>
        `${v(r)} r; for (int i = 0; i < ${n(e)}; i++) r[i] = (${ELEM[r]})(${expr});`;
    const bin = (name: string, e: Elem, expr: string) =>
        fn(
            I,
            name,
            `${I} a_, ${I} b_`,
            `${v(e)} a = (${v(e)})a_, b = (${v(e)})b_; ${each(e, expr)} return (${I})r;`
        );
    const un = (name: string, e: Elem, expr: string, extra = '') =>
        fn(I, name, `${I} a_${extra}`, `${v(e)} a = (${v(e)})a_; ${each(e, expr)} return (${I})r;`);

    fn(I, `setzero_${si}`, '', `return (${I}){0};`);
    fn(I, `undefined_${si}`, '', `return (${I}){0};`);
    for (const [suffix, e] of [
        ['epi8', 'i8'],
        ['epi16', 'i16'],
        ['epi32', 'i32'],
        ['epi64x', 'i64'],
    ] as [string, Elem][]) {
        const args = times(n(e));
        fn(I, `set1_${suffix}`, `${ELEM[e]} x`, `${each(e, 'x')} return (${I})r;`);
        const list = (order: number[]) => order.map((i) => `${ELEM[e]} e${i}`).join(', ');
        const init = `return (${I})(${v(e)}){${args.map((i) => `e${i}`).join(', ')}};`;
        fn(I, `set_${suffix}`, list(args.toReversed()), init);
        fn(I, `setr_${suffix}`, list(args), init);
    }
    for (const name of [`load_${si}`, `loadu_${si}`, `lddqu_${si}`, `stream_load_${si}`])
        fn(I, name, `const ${I} *p`, `${I} r; __builtin_memcpy(&r, p, ${bytes}); return r;`);
    for (const name of [`store_${si}`, `storeu_${si}`, `stream_${si}`])
        fn('void', name, `${I} *p, ${I} a`, `__builtin_memcpy(p, &a, ${bytes});`);
    fn(I, `and_${si}`, `${I} a, ${I} b`, 'return a & b;');
    fn(I, `or_${si}`, `${I} a, ${I} b`, 'return a | b;');
    fn(I, `xor_${si}`, `${I} a, ${I} b`, 'return a ^ b;');
    fn(I, `andnot_${si}`, `${I} a, ${I} b`, 'return ~a & b;');

    for (const bits of [8, 16, 32, 64]) {
        const u = `u${bits}` as Elem;
        const s = `i${bits}` as Elem;
        bin(`add_epi${bits}`, u, 'a[i] + b[i]');
        bin(`sub_epi${bits}`, u, 'a[i] - b[i]');
        bin(`cmpeq_epi${bits}`, s, 'a[i] == b[i] ? -1 : 0');
        bin(`cmpgt_epi${bits}`, s, 'a[i] > b[i] ? -1 : 0');
        if (bits === 64) continue;
        if (bytes === 16) bin(`cmplt_epi${bits}`, s, 'a[i] < b[i] ? -1 : 0');
        for (const [t, e] of [
            ['epi', s],
            ['epu', u],
        ] as [string, Elem][]) {
            bin(`max_${t}${bits}`, e, 'a[i] > b[i] ? a[i] : b[i]');
            bin(`min_${t}${bits}`, e, 'a[i] < b[i] ? a[i] : b[i]');
        }
        un(`abs_epi${bits}`, s, 'a[i] < 0 ? 0u - (unsigned)a[i] : (unsigned)a[i]');
        if (bits === 32) {
            bin('sign_epi32', s, 'b[i] < 0 ? 0u - (unsigned)a[i] : b[i] ? (unsigned)a[i] : 0u');
            continue;
        }
        const lo = -(2 ** (bits - 1));
        const hi = 2 ** (bits - 1) - 1;
        const um = 2 ** bits - 1;
        for (const [op, sign] of [
            ['adds', '+'],
            ['subs', '-'],
        ]) {
            const x = `(a[i] ${sign} b[i])`;
            bin(`${op}_epi${bits}`, s, `${x} > ${hi} ? ${hi} : ${x} < ${lo} ? ${lo} : ${x}`);
            const y = `((int)a[i] ${sign} (int)b[i])`;
            bin(`${op}_epu${bits}`, u, `${y} > ${um} ? ${um} : ${y} < 0 ? 0 : ${y}`);
        }
        bin(`avg_epu${bits}`, u, '(a[i] + b[i] + 1) >> 1');
    }
    bin('mullo_epi16', 'i16', 'a[i] * b[i]');
    bin('mulhi_epi16', 'i16', '(a[i] * b[i]) >> 16');
    bin('mulhi_epu16', 'u16', '((unsigned)a[i] * b[i]) >> 16');
    bin('mullo_epi32', 'u32', 'a[i] * b[i]');
    bin('mul_epu32', 'u64', '(a[i] & 0xffffffffull) * (b[i] & 0xffffffffull)');
    bin('mul_epi32', 'i64', '(long long)(int)a[i] * (int)b[i]');
    fn(
        I,
        'madd_epi16',
        `${I} a_, ${I} b_`,
        `${v('i16')} a = (${v('i16')})a_, b = (${v('i16')})b_; ${v('i32')} r; for (int i = 0; i < ${n('i32')}; i++) r[i] = (int)((unsigned)(a[2 * i] * b[2 * i]) + (unsigned)(a[2 * i + 1] * b[2 * i + 1])); return (${I})r;`
    );
    fn(
        I,
        'maddubs_epi16',
        `${I} a_, ${I} b_`,
        `${v('u8')} a = (${v('u8')})a_; ${v('i8')} b = (${v('i8')})b_; ${v('i16')} r; for (int i = 0; i < ${n('i16')}; i++) { int x = a[2 * i] * b[2 * i] + a[2 * i + 1] * b[2 * i + 1]; r[i] = (short)(x > 32767 ? 32767 : x < -32768 ? -32768 : x); } return (${I})r;`
    );
    fn(
        I,
        'sad_epu8',
        `${I} a_, ${I} b_`,
        `${v('u8')} a = (${v('u8')})a_, b = (${v('u8')})b_; ${v('i64')} r; for (int i = 0; i < ${n('i64')}; i++) { int s = 0; for (int j = 0; j < 8; j++) s += a[8 * i + j] > b[8 * i + j] ? a[8 * i + j] - b[8 * i + j] : b[8 * i + j] - a[8 * i + j]; r[i] = s; } return (${I})r;`
    );

    for (const bits of [16, 32, 64]) {
        const u = `u${bits}` as Elem;
        const s = `i${bits}` as Elem;
        const shift = `, int k`;
        un(`slli_epi${bits}`, u, `(unsigned)k >= ${bits} ? 0 : a[i] << k`, shift);
        un(`srli_epi${bits}`, u, `(unsigned)k >= ${bits} ? 0 : a[i] >> k`, shift);
        if (bits < 64)
            un(`srai_epi${bits}`, s, `a[i] >> ((unsigned)k >= ${bits} ? ${bits - 1} : k)`, shift);
        const by = ', __m128i k_';
        const k = '(unsigned long long)k_[0]';
        un(`sll_epi${bits}`, u, `${k} >= ${bits} ? 0 : a[i] << ${k}`, by);
        un(`srl_epi${bits}`, u, `${k} >= ${bits} ? 0 : a[i] >> ${k}`, by);
        if (bits < 64)
            un(`sra_epi${bits}`, s, `a[i] >> (${k} >= ${bits} ? ${bits - 1} : ${k})`, by);
        if (bits === 16) continue;
        bin(`sllv_epi${bits}`, u, `b[i] >= ${bits} ? 0 : a[i] << b[i]`);
        bin(`srlv_epi${bits}`, u, `b[i] >= ${bits} ? 0 : a[i] >> b[i]`);
    }
    fn(
        I,
        'srav_epi32',
        `${I} a_, ${I} b_`,
        `${v('i32')} a = (${v('i32')})a_; ${v('u32')} b = (${v('u32')})b_; ${each('i32', 'a[i] >> (b[i] > 31 ? 31 : b[i])')} return (${I})r;`
    );
    // 128비트 칸 안에서 바이트 단위로 밀기
    const byteShift = (name: string, left: boolean) =>
        fn(
            I,
            name,
            `${I} a_, int k`,
            `${v('i8')} a = (${v('i8')})a_, r; for (int i = 0; i < ${bytes}; i++) { int j = (i & 15) ${left ? '-' : '+'} k; r[i] = ${left ? 'j >= 0' : 'j < 16'} ? a[(i & 16) + j] : 0; } return (${I})r;`
        );
    byteShift(`slli_${si}`, true);
    byteShift(bytes === 16 ? 'bslli_si128' : 'bslli_epi128', true);
    byteShift(`srli_${si}`, false);
    byteShift(bytes === 16 ? 'bsrli_si128' : 'bsrli_epi128', false);
    fn(
        I,
        'alignr_epi8',
        `${I} a_, ${I} b_, int k`,
        `${v('i8')} a = (${v('i8')})a_, b = (${v('i8')})b_, r; for (int i = 0; i < ${bytes}; i++) { int j = (i & 15) + k; r[i] = j < 16 ? b[(i & 16) + j] : j < 32 ? a[(i & 16) + j - 16] : 0; } return (${I})r;`
    );

    fn(
        'int',
        'movemask_epi8',
        `${I} a_`,
        `${v('i8')} a = (${v('i8')})a_; unsigned r = 0; for (int i = 0; i < ${bytes}; i++) r |= (unsigned)(a[i] < 0) << i; return (int)r;`
    );
    fn(
        I,
        'blendv_epi8',
        `${I} a_, ${I} b_, ${I} m_`,
        `${v('i8')} a = (${v('i8')})a_, b = (${v('i8')})b_, m = (${v('i8')})m_; ${each('i8', 'm[i] < 0 ? b[i] : a[i]')} return (${I})r;`
    );
    const pick = (name: string, e: Elem, index: string) =>
        fn(
            I,
            name,
            `${I} a_, int k`,
            `${v(e)} a = (${v(e)})a_; ${each(e, `a[${index}]`)} return (${I})r;`
        );
    pick('shuffle_epi32', 'i32', '(i & 4) + ((k >> (2 * (i & 3))) & 3)');
    pick('shufflelo_epi16', 'i16', '(i & 4) ? i : (i & 8) + ((k >> (2 * (i & 3))) & 3)');
    pick('shufflehi_epi16', 'i16', '(i & 4) ? (i & 8) + 4 + ((k >> (2 * (i & 3))) & 3) : i');
    fn(
        I,
        'shuffle_epi8',
        `${I} a_, ${I} b_`,
        `${v('i8')} a = (${v('i8')})a_, b = (${v('i8')})b_; ${each('i8', 'b[i] < 0 ? 0 : a[(i & 16) + (b[i] & 15)]')} return (${I})r;`
    );
    for (const [e, bits] of [
        ['i8', 8],
        ['i16', 16],
        ['i32', 32],
        ['i64', 64],
    ] as [Elem, number][]) {
        const half = 64 / bits;
        const mask = 2 * half - 1;
        const base = `(i & ~${mask})`;
        bin(`unpacklo_epi${bits}`, e, `(i & 1 ? b : a)[${base} + ((i & ${mask}) >> 1)]`);
        bin(`unpackhi_epi${bits}`, e, `(i & 1 ? b : a)[${base} + ${half} + ((i & ${mask}) >> 1)]`);
    }
    for (const [name, from, to, lo, hi] of [
        ['packs_epi16', 'i16', 'i8', -128, 127],
        ['packs_epi32', 'i32', 'i16', -32768, 32767],
        ['packus_epi16', 'i16', 'u8', 0, 255],
        ['packus_epi32', 'i32', 'u16', 0, 65535],
    ] as [string, Elem, Elem, number, number][]) {
        const lane = 16 / SIZE(from);
        fn(
            I,
            name,
            `${I} a_, ${I} b_`,
            `${v(from)} a = (${v(from)})a_, b = (${v(from)})b_; ${v(to)} r; for (int i = 0; i < ${n(to)}; i++) { int j = i / ${2 * lane} * ${lane} + i % ${lane}; int x = i % ${2 * lane} < ${lane} ? a[j] : b[j]; r[i] = (${ELEM[to]})(x < ${lo} ? ${lo} : x > ${hi} ? ${hi} : x); } return (${I})r;`
        );
    }
    for (const bits of [16, 32]) {
        const e = `i${bits}` as Elem;
        const lane = 128 / bits;
        for (const [op, sign] of [
            ['hadd', '+'],
            ['hsub', '-'],
        ])
            fn(
                I,
                `${op}_epi${bits}`,
                `${I} a_, ${I} b_`,
                `${v(e)} a = (${v(e)})a_, b = (${v(e)})b_, r; for (int i = 0; i < ${n(e)}; i++) { int j = i / ${lane} * ${lane} + i % ${lane / 2} * 2; r[i] = (${ELEM[e]})(i % ${lane} < ${lane / 2} ? (unsigned)a[j] ${sign} (unsigned)a[j + 1] : (unsigned)b[j] ${sign} (unsigned)b[j + 1]); } return (${I})r;`
            );
    }
    const any = (expr: string) =>
        `for (int i = 0; i < ${n('i64')}; i++) if (${expr}) return 0; return 1;`;
    fn('int', `testz_${si}`, `${I} a, ${I} b`, any('a[i] & b[i]'));
    fn('int', `testc_${si}`, `${I} a, ${I} b`, any('~a[i] & b[i]'));
    for (const [e, suffix, max] of [
        ['i8', 'epi8', bytes],
        ['i16', 'epi16', bytes / 2],
        ['i32', 'epi32', bytes / 4],
        ['i64', 'epi64', bytes / 8],
    ] as [Elem, string, number][]) {
        const ret = e === 'i64' ? 'long long' : 'int';
        const cast = e === 'i8' ? '(unsigned char)' : e === 'i16' ? '(unsigned short)' : '';
        fn(
            ret,
            `extract_${suffix}`,
            `${I} a, int k`,
            `return ${cast}((${v(e)})a)[k & ${max - 1}];`
        );
        fn(
            I,
            `insert_${suffix}`,
            `${I} a_, ${ret} x, int k`,
            `${v(e)} a = (${v(e)})a_; a[k & ${max - 1}] = (${ELEM[e]})x; return (${I})a;`
        );
    }
    for (const [from, to, name] of [
        ['i8', 'i16', 'cvtepi8_epi16'],
        ['i8', 'i32', 'cvtepi8_epi32'],
        ['i8', 'i64', 'cvtepi8_epi64'],
        ['i16', 'i32', 'cvtepi16_epi32'],
        ['i16', 'i64', 'cvtepi16_epi64'],
        ['i32', 'i64', 'cvtepi32_epi64'],
        ['u8', 'i16', 'cvtepu8_epi16'],
        ['u8', 'i32', 'cvtepu8_epi32'],
        ['u8', 'i64', 'cvtepu8_epi64'],
        ['u16', 'i32', 'cvtepu16_epi32'],
        ['u16', 'i64', 'cvtepu16_epi64'],
        ['u32', 'i64', 'cvtepu32_epi64'],
    ] as [Elem, Elem, string][])
        fn(
            I,
            name,
            '__m128i a_',
            `__wc_${from}x16 a = (__wc_${from}x16)a_; ${v(to)} r; for (int i = 0; i < ${n(to)}; i++) r[i] = a[i]; return (${I})r;`
        );
    for (const [e, name, base] of [
        ['i32', 'i32gather_epi32', 'int'],
        ['i64', 'i32gather_epi64', 'long long'],
    ] as [Elem, string, string][])
        fn(
            I,
            name,
            `const ${base} *p, __m128i x_, int s`.replace('__m128i', e === 'i32' ? I : '__m128i'),
            `${v(e)} r; for (int i = 0; i < ${n(e)}; i++) __builtin_memcpy((char *)&r + i * sizeof(${base}), (const char *)p + (long long)((${e === 'i32' ? v('i32') : '__wc_i32x16'})x_)[i] * s, sizeof(${base})); return (${I})r;`
        );
    fn(
        I,
        'maskload_epi32',
        `const int *p, ${I} m_`,
        `${v('i32')} m = (${v('i32')})m_, r; for (int i = 0; i < ${n('i32')}; i++) r[i] = m[i] < 0 ? p[i] : 0; return (${I})r;`
    );
    fn(
        'void',
        'maskstore_epi32',
        `int *p, ${I} m_, ${I} a_`,
        `${v('i32')} m = (${v('i32')})m_, a = (${v('i32')})a_; for (int i = 0; i < ${n('i32')}; i++) if (m[i] < 0) p[i] = a[i];`
    );

    // ── 실수 ──
    for (const [s, T, e, ie] of [
        ['ps', PS, 'f32', 'i32'],
        ['pd', PD, 'f64', 'i64'],
    ] as [string, string, Elem, Elem][]) {
        const c = ELEM[e];
        const f = e === 'f32' ? 'f' : '';
        const idx = times(n(e));
        const fbin = (name: string, expr: string) =>
            fn(T, `${name}_${s}`, `${T} a, ${T} b`, `${each(e, expr)} return (${T})r;`);
        fn(T, `setzero_${s}`, '', `return (${T}){0};`);
        fn(T, `set1_${s}`, `${c} x`, `${each(e, 'x')} return (${T})r;`);
        const list = (order: number[]) => order.map((i) => `${c} e${i}`).join(', ');
        const init = `return (${T}){${idx.map((i) => `e${i}`).join(', ')}};`;
        fn(T, `set_${s}`, list(idx.toReversed()), init);
        fn(T, `setr_${s}`, list(idx), init);
        for (const name of ['load', 'loadu'])
            fn(
                T,
                `${name}_${s}`,
                `const ${c} *p`,
                `${T} r; __builtin_memcpy(&r, p, ${bytes}); return r;`
            );
        for (const name of ['store', 'storeu', 'stream'])
            fn('void', `${name}_${s}`, `${c} *p, ${T} a`, `__builtin_memcpy(p, &a, ${bytes});`);
        for (const [name, op] of [
            ['add', '+'],
            ['sub', '-'],
            ['mul', '*'],
            ['div', '/'],
        ])
            fn(T, `${name}_${s}`, `${T} a, ${T} b`, `return a ${op} b;`);
        fbin('min', 'a[i] < b[i] ? a[i] : b[i]');
        fbin('max', 'a[i] > b[i] ? a[i] : b[i]');
        fn(T, `sqrt_${s}`, `${T} a`, `${each(e, `__builtin_sqrt${f}(a[i])`)} return (${T})r;`);
        fn(T, `floor_${s}`, `${T} a`, `${each(e, `__builtin_floor${f}(a[i])`)} return (${T})r;`);
        fn(T, `ceil_${s}`, `${T} a`, `${each(e, `__builtin_ceil${f}(a[i])`)} return (${T})r;`);
        fn(
            T,
            `round_${s}`,
            `${T} a, int m`,
            `${each(e, `(m & 3) == 1 ? __builtin_floor${f}(a[i]) : (m & 3) == 2 ? __builtin_ceil${f}(a[i]) : (m & 3) == 3 ? __builtin_trunc${f}(a[i]) : __builtin_nearbyint${f}(a[i])`)} return (${T})r;`
        );
        for (const [name, x, y] of [
            ['fmadd', '', '+'],
            ['fmsub', '', '-'],
            ['fnmadd', '-', '+'],
            ['fnmsub', '-', '-'],
        ])
            fn(
                T,
                `${name}_${s}`,
                `${T} a, ${T} b, ${T} c`,
                `${each(e, `__builtin_fma${f}(${x}a[i], b[i], ${y === '-' ? '-' : ''}c[i])`)} return (${T})r;`
            );
        for (const [name, expr] of [
            ['and', 'a & b'],
            ['or', 'a | b'],
            ['xor', 'a ^ b'],
            ['andnot', '~a & b'],
        ])
            fn(
                T,
                `${name}_${s}`,
                `${T} a_, ${T} b_`,
                `${v('i64')} a = (${v('i64')})a_, b = (${v('i64')})b_; return (${T})(${expr});`
            );
        const cmp = (name: string, args: string, expr: string) =>
            fn(
                T,
                `${name}_${s}`,
                `${T} a, ${T} b${args}`,
                `${v(ie)} r; for (int i = 0; i < ${n(e)}; i++) r[i] = (${expr}) ? -1 : 0; return (${T})r;`
            );
        cmp('cmp', ', int op', '__wc_cmp(a[i], b[i], op)');
        if (bytes === 16)
            for (const [name, op] of [
                ['cmpeq', '=='],
                ['cmpneq', '!='],
                ['cmplt', '<'],
                ['cmple', '<='],
                ['cmpgt', '>'],
                ['cmpge', '>='],
            ])
                cmp(name, '', `a[i] ${op} b[i]`);
        fn(
            T,
            `blendv_${s}`,
            `${T} a, ${T} b, ${T} m_`,
            `${v(ie)} m = (${v(ie)})m_; ${each(e, 'm[i] < 0 ? b[i] : a[i]')} return (${T})r;`
        );
        fn(
            'int',
            `movemask_${s}`,
            `${T} a_`,
            `${v(ie)} a = (${v(ie)})a_; int r = 0; for (int i = 0; i < ${n(e)}; i++) r |= (a[i] < 0) << i; return r;`
        );
        const lane = 16 / SIZE(e);
        fbin(
            'hadd',
            `(i % ${lane} < ${lane / 2} ? a : b)[i / ${lane} * ${lane} + i % ${lane / 2} * 2] + (i % ${lane} < ${lane / 2} ? a : b)[i / ${lane} * ${lane} + i % ${lane / 2} * 2 + 1]`
        );
        fn(I, `cast${s}_${si}`, `${T} a`, `return (${I})a;`);
        fn(T, `cast${si}_${s}`, `${I} a`, `return (${T})a;`);
    }
    fn(PD, 'castps_pd', `${PS} a`, `return (${PD})a;`);
    fn(PS, 'castpd_ps', `${PD} a`, `return (${PS})a;`);
    fn(
        PS,
        'cvtepi32_ps',
        `${I} a_`,
        `${v('i32')} a = (${v('i32')})a_; ${each('i32', 'a[i]', 'f32')} return (${PS})r;`
    );
    fn(I, 'cvttps_epi32', `${PS} a`, `${each('f32', 'a[i]', 'i32')} return (${I})r;`);
    fn(
        I,
        'cvtps_epi32',
        `${PS} a`,
        `${each('f32', '__builtin_nearbyintf(a[i])', 'i32')} return (${I})r;`
    );
    fn(
        PD,
        'cvtepi32_pd',
        '__m128i a_',
        `__wc_i32x16 a = (__wc_i32x16)a_; ${each('f64', 'a[i]')} return (${PD})r;`
    );
    fn(PD, 'cvtps_pd', '__m128 a', `${each('f64', 'a[i]')} return (${PD})r;`);
    for (const [name, expr] of [
        ['cvttpd_epi32', 'a[i]'],
        ['cvtpd_epi32', '__builtin_nearbyint(a[i])'],
    ])
        fn(
            '__m128i',
            name,
            `${PD} a`,
            `__wc_i32x16 r = {0}; for (int i = 0; i < ${n('f64')}; i++) r[i] = (int)${expr}; return (__m128i)r;`
        );
    fn(
        '__m128',
        'cvtpd_ps',
        `${PD} a`,
        `__m128 r = {0}; for (int i = 0; i < ${n('f64')}; i++) r[i] = (float)a[i]; return r;`
    );
    return out.join('\n');
};

const LANES_256 = [
    ['__m256i', '__m128i', 'si256', 'si128', 'i64'],
    ['__m256d', '__m128d', 'pd256', 'pd128', 'f64'],
    ['__m256', '__m128', 'ps256', 'ps128', 'f32'],
]
    .map(([big, small, b, s, e]) => {
        const kind = e === 'i64' ? 'si256' : e === 'f64' ? 'pd' : 'ps';
        const lines = [
            `__WC_FN ${small} _mm256_cast${b}_${s}(${big} a) { ${small} r; __builtin_memcpy(&r, &a, 16); return r; }`,
            `__WC_FN ${big} _mm256_cast${s}_${b}(${small} a) { ${big} r = {0}; __builtin_memcpy(&r, &a, 16); return r; }`,
            `__WC_FN ${big} _mm256_zext${s}_${b}(${small} a) { return _mm256_cast${s}_${b}(a); }`,
        ];
        const suffix = e === 'i64' ? 'si256' : kind;
        const names = e === 'i64' ? ['i128_si256', 'f128_si256'] : [`f128_${suffix}`];
        for (const name of names)
            lines.push(
                `__WC_FN ${small} _mm256_extract${name}(${big} a, int k) { ${small} r; __builtin_memcpy(&r, (char *)&a + (k & 1) * 16, 16); return r; }`,
                `__WC_FN ${big} _mm256_insert${name}(${big} a, ${small} b, int k) { __builtin_memcpy((char *)&a + (k & 1) * 16, &b, 16); return a; }`
            );
        const perm =
            e === 'i64' ? ['permute2x128_si256', 'permute2f128_si256'] : [`permute2f128_${suffix}`];
        for (const name of perm)
            lines.push(
                `__WC_FN ${big} _mm256_${name}(${big} a, ${big} b, int k) { ${big} r = {0}; for (int i = 0; i < 2; i++) { int c = k >> (4 * i); if (!(c & 8)) __builtin_memcpy((char *)&r + 16 * i, (char *)(c & 2 ? &b : &a) + 16 * (c & 1), 16); } return r; }`
            );
        lines.push(
            `__WC_FN ${big} _mm256_set_m128${e === 'i64' ? 'i' : e === 'f64' ? 'd' : ''}(${small} h, ${small} l) { return _mm256_insert${names[0]}(_mm256_cast${s}_${b}(l), h, 1); }`
        );
        return lines.join('\n');
    })
    .join('\n');

const REST = `
__WC_FN __m256i _mm256_permute4x64_epi64(__m256i a, int k) { __m256i r; for (int i = 0; i < 4; i++) r[i] = a[(k >> (2 * i)) & 3]; return r; }
__WC_FN __m256d _mm256_permute4x64_pd(__m256d a, int k) { __m256d r; for (int i = 0; i < 4; i++) r[i] = a[(k >> (2 * i)) & 3]; return r; }
__WC_FN __m256i _mm256_permutevar8x32_epi32(__m256i a_, __m256i b_) { __wc_i32x32 a = (__wc_i32x32)a_, b = (__wc_i32x32)b_, r; for (int i = 0; i < 8; i++) r[i] = a[b[i] & 7]; return (__m256i)r; }
__WC_FN __m256 _mm256_permutevar8x32_ps(__m256 a, __m256i b_) { __wc_i32x32 b = (__wc_i32x32)b_; __m256 r; for (int i = 0; i < 8; i++) r[i] = a[b[i] & 7]; return r; }
__WC_FN __m256i _mm256_blend_epi32(__m256i a_, __m256i b_, int k) { __wc_i32x32 a = (__wc_i32x32)a_, b = (__wc_i32x32)b_, r; for (int i = 0; i < 8; i++) r[i] = (k >> i) & 1 ? b[i] : a[i]; return (__m256i)r; }
__WC_FN __m128i _mm_blend_epi16(__m128i a_, __m128i b_, int k) { __wc_i16x16 a = (__wc_i16x16)a_, b = (__wc_i16x16)b_, r; for (int i = 0; i < 8; i++) r[i] = (k >> i) & 1 ? b[i] : a[i]; return (__m128i)r; }
__WC_FN __m256i _mm256_broadcastsi128_si256(__m128i a) { return _mm256_insertf128_si256(_mm256_castsi128_si256(a), a, 1); }
__WC_FN __m256i _mm256_broadcastd_epi32(__m128i a) { return _mm256_set1_epi32(((__wc_i32x16)a)[0]); }
__WC_FN __m256i _mm256_broadcastq_epi64(__m128i a) { return _mm256_set1_epi64x(a[0]); }
__WC_FN __m256d _mm256_broadcast_sd(const double *p) { return _mm256_set1_pd(*p); }
__WC_FN __m256 _mm256_broadcast_ss(const float *p) { return _mm256_set1_ps(*p); }
__WC_FN __m128i _mm_cvtsi32_si128(int x) { return _mm_setr_epi32(x, 0, 0, 0); }
__WC_FN int _mm_cvtsi128_si32(__m128i a) { return ((__wc_i32x16)a)[0]; }
__WC_FN __m128i _mm_cvtsi64_si128(long long x) { return (__m128i){x, 0}; }
__WC_FN long long _mm_cvtsi128_si64(__m128i a) { return a[0]; }
__WC_FN __m128i _mm_set1_epi64(long long x) { return (__m128i){x, x}; }
__WC_FN __m128i _mm_loadl_epi64(const __m128i *p) { __m128i r = {0, 0}; __builtin_memcpy(&r, p, 8); return r; }
__WC_FN void _mm_storel_epi64(__m128i *p, __m128i a) { __builtin_memcpy(p, &a, 8); }
__WC_FN int _mm256_cvtsi256_si32(__m256i a) { return ((__wc_i32x32)a)[0]; }
__WC_FN double _mm_cvtsd_f64(__m128d a) { return a[0]; }
__WC_FN double _mm256_cvtsd_f64(__m256d a) { return a[0]; }
__WC_FN float _mm_cvtss_f32(__m128 a) { return a[0]; }
__WC_FN float _mm256_cvtss_f32(__m256 a) { return a[0]; }
__WC_FN __m128 _mm_set_ss(float x) { return (__m128){x, 0, 0, 0}; }
__WC_FN __m128d _mm_set_sd(double x) { return (__m128d){x, 0}; }
__WC_FN __m128 _mm_set_ps1(float x) { return _mm_set1_ps(x); }
__WC_FN __m128 _mm_sqrt_ss(__m128 a) { a[0] = __builtin_sqrtf(a[0]); return a; }
__WC_FN __m128 _mm_rsqrt_ss(__m128 a) { a[0] = 1 / __builtin_sqrtf(a[0]); return a; }
__WC_FN __m128d _mm_unpackhi_pd(__m128d a, __m128d b) { return (__m128d){a[1], b[1]}; }
__WC_FN __m128d _mm_unpacklo_pd(__m128d a, __m128d b) { return (__m128d){a[0], b[0]}; }
__WC_FN __m128 _mm_movehl_ps(__m128 a, __m128 b) { return (__m128){b[2], b[3], a[2], a[3]}; }
__WC_FN __m128 _mm_movelh_ps(__m128 a, __m128 b) { return (__m128){a[0], a[1], b[0], b[1]}; }
__WC_FN __m128 _mm_movehdup_ps(__m128 a) { return (__m128){a[1], a[1], a[3], a[3]}; }
__WC_FN __m128 _mm_shuffle_ps(__m128 a, __m128 b, int k) { return (__m128){a[k & 3], a[(k >> 2) & 3], b[(k >> 4) & 3], b[(k >> 6) & 3]}; }
__WC_FN __m128i _mm_minpos_epu16(__m128i a_) { __wc_u16x16 a = (__wc_u16x16)a_, r = {0}; int b = 0; for (int i = 1; i < 8; i++) if (a[i] < a[b]) b = i; r[0] = a[b]; r[1] = (unsigned short)b; return (__m128i)r; }

__WC_FN void _mm256_zeroupper(void) {}
__WC_FN void _mm256_zeroall(void) {}
__WC_FN void _mm_pause(void) {}
__WC_FN void _mm_sfence(void) {}
__WC_FN void _mm_lfence(void) {}
__WC_FN void _mm_mfence(void) {}
#define _MM_HINT_T0 3
#define _MM_HINT_T1 2
#define _MM_HINT_T2 1
#define _MM_HINT_NTA 0
#define _mm_prefetch(p, h) ((void)(p))
#define _MM_SHUFFLE(z, y, x, w) (((z) << 6) | ((y) << 4) | ((x) << 2) | (w))
__WC_FN void *_mm_malloc(size_t size, size_t align) { return aligned_alloc(align < 16 ? 16 : align, (size + (align < 16 ? 16 : align) - 1) / (align < 16 ? 16 : align) * (align < 16 ? 16 : align)); }
__WC_FN void _mm_free(void *p) { free(p); }

__WC_FN int _mm_popcnt_u32(unsigned x) { return __builtin_popcount(x); }
__WC_FN long long _mm_popcnt_u64(unsigned long long x) { return __builtin_popcountll(x); }
__WC_FN int _popcnt32(int x) { return __builtin_popcount((unsigned)x); }
__WC_FN int _popcnt64(long long x) { return __builtin_popcountll((unsigned long long)x); }
__WC_FN unsigned _lzcnt_u32(unsigned x) { return x ? (unsigned)__builtin_clz(x) : 32; }
__WC_FN unsigned long long _lzcnt_u64(unsigned long long x) { return x ? (unsigned long long)__builtin_clzll(x) : 64; }
__WC_FN unsigned _tzcnt_u32(unsigned x) { return x ? (unsigned)__builtin_ctz(x) : 32; }
__WC_FN unsigned long long _tzcnt_u64(unsigned long long x) { return x ? (unsigned long long)__builtin_ctzll(x) : 64; }
__WC_FN int _bit_scan_forward(int x) { return __builtin_ctz((unsigned)x); }
__WC_FN int _bit_scan_reverse(int x) { return 31 - __builtin_clz((unsigned)x); }
__WC_FN unsigned _blsi_u32(unsigned x) { return x & (0u - x); }
__WC_FN unsigned _blsr_u32(unsigned x) { return x & (x - 1); }
__WC_FN unsigned _blsmsk_u32(unsigned x) { return x ^ (x - 1); }
__WC_FN unsigned _andn_u32(unsigned a, unsigned b) { return ~a & b; }
__WC_FN unsigned long long _blsi_u64(unsigned long long x) { return x & (0ull - x); }
__WC_FN unsigned long long _blsr_u64(unsigned long long x) { return x & (x - 1); }
__WC_FN unsigned long long _blsmsk_u64(unsigned long long x) { return x ^ (x - 1); }
__WC_FN unsigned long long _andn_u64(unsigned long long a, unsigned long long b) { return ~a & b; }
__WC_FN unsigned _bzhi_u32(unsigned x, unsigned n) { n &= 255; return n > 31 ? x : x & ((1u << n) - 1); }
__WC_FN unsigned long long _bzhi_u64(unsigned long long x, unsigned n) { n &= 255; return n > 63 ? x : x & ((1ull << n) - 1); }
__WC_FN unsigned long long _pdep_u64(unsigned long long x, unsigned long long m) { unsigned long long r = 0; for (; m; m &= m - 1, x >>= 1) if (x & 1) r |= m & (0ull - m); return r; }
__WC_FN unsigned long long _pext_u64(unsigned long long x, unsigned long long m) { unsigned long long r = 0; for (int i = 0; m; m &= m - 1, i++) if (x & m & (0ull - m)) r |= 1ull << i; return r; }
__WC_FN unsigned _pdep_u32(unsigned x, unsigned m) { return (unsigned)_pdep_u64(x, m); }
__WC_FN unsigned _pext_u32(unsigned x, unsigned m) { return (unsigned)_pext_u64(x, m); }
__WC_FN unsigned long long _mulx_u64(unsigned long long a, unsigned long long b, unsigned long long *hi) { unsigned __int128 r = (unsigned __int128)a * b; *hi = (unsigned long long)(r >> 64); return (unsigned long long)r; }
__WC_FN unsigned char _addcarry_u64(unsigned char c, unsigned long long a, unsigned long long b, unsigned long long *out) { unsigned __int128 r = (unsigned __int128)a + b + (c != 0); *out = (unsigned long long)r; return (unsigned char)(r >> 64); }
__WC_FN unsigned char _subborrow_u64(unsigned char c, unsigned long long a, unsigned long long b, unsigned long long *out) { unsigned __int128 r = (unsigned __int128)a - b - (c != 0); *out = (unsigned long long)r; return (unsigned char)((r >> 64) & 1); }
__WC_FN unsigned char _addcarry_u32(unsigned char c, unsigned a, unsigned b, unsigned *out) { unsigned long long r = (unsigned long long)a + b + (c != 0); *out = (unsigned)r; return (unsigned char)(r >> 32); }
__WC_FN unsigned char _subborrow_u32(unsigned char c, unsigned a, unsigned b, unsigned *out) { unsigned long long r = (unsigned long long)a - b - (c != 0); *out = (unsigned)r; return (unsigned char)((r >> 32) & 1); }
/** 사이클 수 대신 나노초 (난수 씨앗, 시간 비교용) */
__WC_FN unsigned long long __rdtsc(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (unsigned long long)t.tv_sec * 1000000000ull + (unsigned long long)t.tv_nsec; }
#define _rdtsc __rdtsc
`;

const FLOAT_CMP = `
template <class T> static inline __attribute__((always_inline)) bool __wc_cmp(T a, T b, int op) {
    switch (op & 7) {
    case 0: return a == b;
    case 1: return a < b;
    case 2: return a <= b;
    case 3: return a != a || b != b;
    case 4: return a != b;
    case 5: return !(a < b);
    case 6: return !(a <= b);
    default: return a == a && b == b;
    }
}
enum {
    _CMP_EQ_OQ = 0, _CMP_LT_OS = 1, _CMP_LE_OS = 2, _CMP_UNORD_Q = 3, _CMP_NEQ_UQ = 4, _CMP_NLT_US = 5, _CMP_NLE_US = 6, _CMP_ORD_Q = 7,
    _CMP_GE_OS = 0x0d, _CMP_GT_OS = 0x0e, _CMP_LT_OQ = 0x11, _CMP_LE_OQ = 0x12, _CMP_GE_OQ = 0x1d, _CMP_GT_OQ = 0x1e,
    _MM_FROUND_TO_NEAREST_INT = 0, _MM_FROUND_TO_NEG_INF = 1, _MM_FROUND_TO_POS_INF = 2, _MM_FROUND_TO_ZERO = 3, _MM_FROUND_NO_EXC = 8
};
`
    // GE/GT는 5·6번(!(a<b))과 NaN에서만 다르므로 앞에서 따로 처리합니다.
    .replace(
        'switch (op & 7) {',
        'if ((op & 0x0f) == 0x0d) return a >= b;\n    if ((op & 0x0f) == 0x0e) return a > b;\n    switch (op & 7) {'
    );

const TYPES = [16, 32]
    .flatMap((bytes) =>
        (Object.keys(ELEM) as Elem[]).map(
            (e) =>
                `typedef ${ELEM[e]} __wc_${e}x${bytes} __attribute__((vector_size(${bytes}), aligned(${bytes}), may_alias));`
        )
    )
    .join('\n');

const SIMD = `#pragma once
#pragma GCC system_header
#include <stddef.h>
#include <stdlib.h>
#include <time.h>
#define __WC_FN static inline __attribute__((always_inline, unused))
${TYPES}
typedef long long __m128i __attribute__((vector_size(16), aligned(16), may_alias));
typedef float __m128 __attribute__((vector_size(16), aligned(16), may_alias));
typedef double __m128d __attribute__((vector_size(16), aligned(16), may_alias));
typedef long long __m256i __attribute__((vector_size(32), aligned(32), may_alias));
typedef float __m256 __attribute__((vector_size(32), aligned(32), may_alias));
typedef double __m256d __attribute__((vector_size(32), aligned(32), may_alias));
typedef long long __m128i_u __attribute__((vector_size(16), aligned(1), may_alias));
typedef long long __m256i_u __attribute__((vector_size(32), aligned(1), may_alias));
${FLOAT_CMP}
${W.map(forWidth).join('\n')}
${LANES_256}
${REST}`;

const FORWARD = '#pragma once\n#include <immintrin.h>\n';
/** x86 전용 헤더 이름 → 내용 */
export const SIMD_HEADERS: Record<string, string> = {
    'immintrin.h': SIMD,
    ...Object.fromEntries(
        [
            'x86intrin.h',
            'xmmintrin.h',
            'emmintrin.h',
            'pmmintrin.h',
            'tmmintrin.h',
            'smmintrin.h',
            'nmmintrin.h',
            'avxintrin.h',
            'avx2intrin.h',
            'bmiintrin.h',
            'bmi2intrin.h',
            'popcntintrin.h',
        ].map((name) => [name, FORWARD])
    ),
};
