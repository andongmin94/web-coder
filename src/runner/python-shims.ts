// CPython WASI 빌드에 없는 기능을 순수 Python으로 채웁니다. 실행할 때 표준 라이브러리 폴더에 얹습니다. (python.ts)
// - 스레드: 만들 수 없으므로 start()에서 그 자리에서 끝까지 실행합니다. (재귀 깊이를 늘리려고 main을 스레드로 돌리는 풀이용)
// - ThreadPoolExecutor: submit에서 바로 실행합니다.
// - asyncio: 소켓이 필요 없는 이벤트 루프. asyncio.run, sleep, gather, Queue 등이 됩니다.
// - zlib, ctypes: 풀이에서 쓰는 범위만

/** 표준 라이브러리보다 먼저, 인터프리터가 시작할 때 실행됩니다. 시작이 느려지지 않게 _thread만 건드립니다. */
const SITECUSTOMIZE = `import _thread, sys


class _Handle:
    def __init__(self):
        self.ident = None
        self._done = False

    def is_done(self):
        return self._done

    def _set_done(self):
        self._done = True

    def join(self, timeout=None):
        pass


def _run(function, args, kwargs, handle):
    # 스레드 안에서는 current_thread()가 그 스레드여야 하고, 끝나면 원래 스레드로 돌아와야 합니다.
    threading = sys.modules.get("threading")
    ident = _thread.get_ident()
    active = getattr(threading, "_active", {})
    outer = active.get(ident)
    handle.ident = ident
    try:
        function(*args, **kwargs)
    except SystemExit:
        pass
    finally:
        handle._set_done()
        if outer is not None:
            active[ident] = outer


def start_joinable_thread(function, handle=None, daemon=True):
    handle = _Handle() if handle is None else handle
    _run(function, (), {}, handle)
    return handle


def start_new_thread(function, args, kwargs={}, /):
    handle = _Handle()
    try:
        _run(function, args, kwargs, handle)
    except Exception:
        sys.excepthook(*sys.exc_info())
    return handle.ident


_thread._ThreadHandle = _Handle
_thread.start_joinable_thread = start_joinable_thread
_thread.start_new_thread = _thread.start_new = start_new_thread
`;

const THREAD_POOL = `

def _webcoder_submit(self, fn, /, *args, **kwargs):
    with self._shutdown_lock, _global_shutdown_lock:
        if self._broken:
            raise BrokenThreadPool(self._broken)
        if self._shutdown:
            raise RuntimeError('cannot schedule new futures after shutdown')
        initializer, self._initializer = self._initializer, None
    f = _base.Future()
    if initializer is not None:
        try:
            initializer(*self._initargs)
        except BaseException:
            _base.LOGGER.critical('Exception in initializer:', exc_info=True)
            self._initializer_failed()
            f.set_exception(BrokenThreadPool(self._broken))
            return f
    _WorkItem(f, fn, args, kwargs).run()
    return f


ThreadPoolExecutor.submit = _webcoder_submit
`;

const EVENT_LOOP = `

class _WebcoderSelector:
    def select(self, timeout=None):
        if timeout is None:
            raise RuntimeError('Event loop has nothing left to wait for (deadlock)')
        if timeout > 0:
            import time
            time.sleep(timeout)
        return []


class _WebcoderEventLoop(base_events.BaseEventLoop):
    def __init__(self, selector=None):
        super().__init__()
        self._selector = _WebcoderSelector()

    def _process_events(self, event_list):
        pass

    def _write_to_self(self):
        pass


SelectorEventLoop = EventLoop = _WebcoderEventLoop
_UnixDefaultEventLoopPolicy._loop_factory = _WebcoderEventLoop
`;

const ZLIB = `"""순수 Python zlib. 압축은 하지 않고 형식만 맞춥니다."""
from binascii import crc32

DEFLATED = 8
MAX_WBITS = 15
DEF_BUF_SIZE = 16384
DEF_MEM_LEVEL = 8
Z_NO_COMPRESSION, Z_BEST_SPEED, Z_BEST_COMPRESSION, Z_DEFAULT_COMPRESSION = 0, 1, 9, -1
Z_DEFAULT_STRATEGY, Z_FILTERED, Z_HUFFMAN_ONLY, Z_RLE, Z_FIXED = 0, 1, 2, 3, 4
Z_NO_FLUSH, Z_PARTIAL_FLUSH, Z_SYNC_FLUSH, Z_FULL_FLUSH, Z_FINISH = 0, 1, 2, 3, 4
ZLIB_VERSION = ZLIB_RUNTIME_VERSION = '1.3.1'


class error(Exception):
    pass


def adler32(data, value=1, /):
    a, b = value & 0xffff, value >> 16 & 0xffff
    data = memoryview(data).cast('B')
    for i in range(0, len(data), 5552):
        for x in data[i:i + 5552]:
            a += x
            b += a
        a %= 65521
        b %= 65521
    return b << 16 | a


def compress(data, /, level=-1, wbits=15):
    c = compressobj(level, wbits=wbits)
    return c.compress(data) + c.flush()


class compressobj:
    def __init__(self, level=-1, method=DEFLATED, wbits=15, memLevel=8, strategy=0, zdict=None):
        self._wbits = wbits
        self._data = bytearray()

    def compress(self, data, /):
        self._data += data
        return b''

    def flush(self, mode=Z_FINISH, /):
        if mode != Z_FINISH:
            return b''
        data = bytes(self._data)
        out = bytearray()
        if self._wbits > 15:
            out += b'\\x1f\\x8b\\x08\\0\\0\\0\\0\\0\\0\\xff'
        elif self._wbits > 0:
            out += b'\\x78\\x9c'
        for i in range(0, len(data) or 1, 65535):
            part = data[i:i + 65535]
            n = len(part)
            out += bytes([i + 65535 >= len(data)]) + n.to_bytes(2, 'little') + (n ^ 65535).to_bytes(2, 'little') + part
        if self._wbits > 15:
            out += crc32(data).to_bytes(4, 'little') + (len(data) & 0xffffffff).to_bytes(4, 'little')
        elif self._wbits > 0:
            out += adler32(data).to_bytes(4, 'big')
        return bytes(out)


def _table(lengths):
    code, table = 0, {}
    for n in range(1, 16):
        for symbol, length in enumerate(lengths):
            if length == n:
                table[n, code] = symbol
                code += 1
        code <<= 1
    return table


_LENGTH = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
_LENGTH_BITS = [0] * 8 + [1] * 4 + [2] * 4 + [3] * 4 + [4] * 4 + [5] * 4 + [0]
_DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]


def _inflate(data, pos):
    """data[pos:]의 deflate 스트림을 풀어 (결과, 끝난 위치)"""
    out = bytearray()
    hold = count = 0

    def bits(n):
        nonlocal hold, count, pos
        while count < n:
            hold |= data[pos] << count
            pos += 1
            count += 8
        value = hold & (1 << n) - 1
        hold >>= n
        count -= n
        return value

    def symbol(table):
        code = 0
        for n in range(1, 16):
            code = code << 1 | bits(1)
            found = table.get((n, code))
            if found is not None:
                return found
        raise error('Error -3 while decompressing data: invalid code')

    last = 0
    while not last:
        last = bits(1)
        kind = bits(2)
        if kind == 0:
            hold = count = 0
            n = data[pos] | data[pos + 1] << 8
            if len(data) < pos + 4 + n:
                raise IndexError
            out += data[pos + 4:pos + 4 + n]
            pos += 4 + n
            continue
        if kind == 1:
            literals = _table([8] * 144 + [9] * 112 + [7] * 24 + [8] * 8)
            distances = _table([5] * 30)
        elif kind == 2:
            nlit, ndist, ncode = bits(5) + 257, bits(5) + 1, bits(4) + 4
            lengths = [0] * 19
            for i in range(ncode):
                lengths[_ORDER[i]] = bits(3)
            codes = _table(lengths)
            lengths = []
            while len(lengths) < nlit + ndist:
                s = symbol(codes)
                if s < 16:
                    lengths.append(s)
                elif s == 16:
                    lengths += lengths[-1:] * (bits(2) + 3)
                elif s == 17:
                    lengths += [0] * (bits(3) + 3)
                else:
                    lengths += [0] * (bits(7) + 11)
            literals, distances = _table(lengths[:nlit]), _table(lengths[nlit:])
        else:
            raise error('Error -3 while decompressing data: invalid block type')
        while True:
            s = symbol(literals)
            if s < 256:
                out.append(s)
            elif s == 256:
                break
            else:
                n = _LENGTH[s - 257] + bits(_LENGTH_BITS[s - 257])
                s = symbol(distances)
                d = _DIST[s] + bits(max(0, s // 2 - 1))
                if d > len(out):
                    raise error('Error -3 while decompressing data: invalid distance too far back')
                start = len(out) - d
                if d >= n:
                    out += out[start:start + n]
                else:
                    out += (out[start:] * (n // d + 1))[:n]
    return bytes(out), pos - count // 8


def _decompress(data, wbits):
    data = bytes(data)
    try:
        gzip = wbits > 15 and data[:2] == b'\\x1f\\x8b'
        if wbits < 0:
            return _inflate(data, 0)
        if gzip:
            flags, pos = data[3], 10
            if flags & 4:
                pos += 2 + (data[pos] | data[pos + 1] << 8)
            for flag in (8, 16):
                if flags & flag:
                    pos = data.index(0, pos) + 1
            if flags & 2:
                pos += 2
            out, pos = _inflate(data, pos)
            if len(data) < pos + 8:
                raise IndexError
            if crc32(out) != int.from_bytes(data[pos:pos + 4], 'little'):
                raise error('Error -3 while decompressing data: incorrect data check')
            return out, pos + 8
        if data[0] & 15 != 8 or (data[0] << 8 | data[1]) % 31:
            raise error('Error -3 while decompressing data: incorrect header check')
        out, pos = _inflate(data, 2)
        if len(data) < pos + 4:
            raise IndexError
        if adler32(out) != int.from_bytes(data[pos:pos + 4], 'big'):
            raise error('Error -3 while decompressing data: incorrect data check')
        return out, pos + 4
    except IndexError:
        raise error('Error -5 while decompressing data: incomplete or truncated stream') from None


def decompress(data, /, wbits=15, bufsize=DEF_BUF_SIZE):
    return _decompress(data, wbits)[0]


class decompressobj:
    def __init__(self, wbits=15, zdict=b''):
        self._wbits = wbits
        self._data = b''
        self.unused_data = self.unconsumed_tail = b''
        self.eof = False

    def decompress(self, data, max_length=0, /):
        # 다 모일 때까지 기다렸다가 한꺼번에 풉니다.
        if self.eof:
            self.unused_data += data
            return b''
        self._data += data
        try:
            out, end = _decompress(self._data, self._wbits)
        except error as e:
            if 'Error -5' in str(e):
                return b''
            raise
        self.eof = True
        self.unused_data = self._data[end:]
        return out

    def flush(self, length=DEF_BUF_SIZE, /):
        return b''
`;

const CTYPES = `"""풀이에서 쓰는 범위의 ctypes: 정해진 크기의 수, 배열, 구조체. 크기는 백준(64비트 Linux)과 같습니다."""
import struct as _struct


class ArgumentError(Exception):
    pass


class _Meta(type):
    def __mul__(cls, n):
        return _Meta(f'{cls.__name__}_Array_{n}', (Array,), {'_type_': cls, '_length_': n})

    __rmul__ = __mul__


class _CData(metaclass=_Meta):
    _size = 0
    _align = 1


class _SimpleCData(_CData):
    def __init__(self, value=None):
        self.value = self._default if value is None else value

    @property
    def value(self):
        return self._value

    @value.setter
    def value(self, value):
        self._value = self._wrap(value.value if isinstance(value, _SimpleCData) else value)

    def __repr__(self):
        return f'{type(self).__name__}({self.value!r})'

    def __bool__(self):
        return bool(self.value)


def _integer(name, size, signed):
    mask, half = (1 << 8 * size) - 1, 1 << 8 * size - 1

    def wrap(self, value):
        if not hasattr(value, '__index__'):
            raise TypeError(f"an integer is required (got type {type(value).__name__})")
        value = value.__index__() & mask
        return value - mask - 1 if signed and value & half else value

    code = {1: 'b', 2: 'h', 4: 'i', 8: 'q'}[size]
    return _Meta(name, (_SimpleCData,), {
        '_size': size, '_align': size, '_default': 0, '_wrap': wrap, '_type_': code if signed else code.upper()})


c_byte = c_int8 = _integer('c_byte', 1, True)
c_ubyte = c_uint8 = _integer('c_ubyte', 1, False)
c_short = c_int16 = _integer('c_short', 2, True)
c_ushort = c_uint16 = _integer('c_ushort', 2, False)
c_int = c_int32 = _integer('c_int', 4, True)
c_uint = c_uint32 = _integer('c_uint', 4, False)
c_long = c_longlong = c_int64 = c_ssize_t = _integer('c_long', 8, True)
c_ulong = c_ulonglong = c_uint64 = c_size_t = _integer('c_ulong', 8, False)


class c_float(_SimpleCData):
    _size = _align = 4
    _default = 0.0
    _type_ = 'f'

    def _wrap(self, value):
        try:
            return _struct.unpack('f', _struct.pack('f', value))[0]
        except OverflowError:
            return float('inf') if value > 0 else float('-inf')


class c_double(_SimpleCData):
    _size = _align = 8
    _default = 0.0
    _type_ = 'd'

    def _wrap(self, value):
        return float(value)


class c_bool(_SimpleCData):
    _size = _align = 1
    _default = False
    _type_ = '?'

    def _wrap(self, value):
        return bool(value)


class c_char(_SimpleCData):
    _size = _align = 1
    _default = b'\\0'
    _type_ = 'c'

    def _wrap(self, value):
        value = bytes([value]) if isinstance(value, int) else bytes(value)
        if len(value) != 1:
            raise TypeError('one character bytes, bytearray or integer expected')
        return value


def _get(item):
    return item.value if isinstance(item, _SimpleCData) else item


class Array(_CData):
    _length_ = 0

    def __init__(self, *args):
        if len(args) > self._length_:
            raise IndexError('invalid index')
        self._items = [self._type_() for _ in range(self._length_)]
        for i, value in enumerate(args):
            self[i] = value

    def __len__(self):
        return self._length_

    def __getitem__(self, i):
        if isinstance(i, slice):
            return [_get(x) for x in self._items[i]]
        return _get(self._items[i])

    def __setitem__(self, i, value):
        if isinstance(i, slice):
            for j, x in zip(range(self._length_)[i], value, strict=True):
                self[j] = x
        elif isinstance(self._items[i], _SimpleCData):
            self._items[i].value = value
        else:
            self._items[i] = value

    def __iter__(self):
        return map(_get, self._items)


class Structure(_CData):
    _fields_ = ()

    def __init__(self, *args, **kwargs):
        for field in self._fields_:
            object.__setattr__(self, '_c_' + field[0], field[1]())
        for field, value in zip(self._fields_, args):
            setattr(self, field[0], value)
        for name, value in kwargs.items():
            setattr(self, name, value)

    def __getattr__(self, name):
        if name.startswith('_c_'):
            raise AttributeError(name)
        return _get(object.__getattribute__(self, '_c_' + name))

    def __setattr__(self, name, value):
        item = self.__dict__.get('_c_' + name)
        if isinstance(item, _SimpleCData):
            item.value = value
        elif item is not None:
            self.__dict__['_c_' + name] = value
        else:
            object.__setattr__(self, name, value)


def alignment(x):
    cls = x if isinstance(x, type) else type(x)
    if issubclass(cls, Array):
        return alignment(cls._type_)
    if issubclass(cls, Structure):
        return max([alignment(f[1]) for f in cls._fields_], default=1)
    return cls._align


def sizeof(x):
    cls = x if isinstance(x, type) else type(x)
    if issubclass(cls, Array):
        return cls._length_ * sizeof(cls._type_)
    if issubclass(cls, Structure):
        size = 0
        for field in cls._fields_:
            size = -(-size // alignment(field[1])) * alignment(field[1]) + sizeof(field[1])
        return -(-size // alignment(cls)) * alignment(cls)
    if not issubclass(cls, _CData):
        raise TypeError('this type has no size')
    return cls._size


def __getattr__(name):
    if name.startswith('__'):
        raise AttributeError(name)
    raise NotImplementedError(f'로컬 실행기의 ctypes에는 {name}이(가) 없습니다. (수, 배열, 구조체만 지원)')
`;

const NUMPY = `raise ModuleNotFoundError(
    "No module named 'numpy'\\n(로컬 실행기의 Python은 브라우저용이라 numpy를 쓸 수 없습니다.)", name='numpy')
`;

const LIB = '/usr/local/lib/python3.13';
/** 통째로 넣는 파일 */
export const PYTHON_FILES: Record<string, string> = {
    [`${LIB}/sitecustomize.py`]: SITECUSTOMIZE,
    [`${LIB}/zlib.py`]: ZLIB,
    [`${LIB}/ctypes/__init__.py`]: CTYPES,
    [`${LIB}/numpy.py`]: NUMPY,
};
/** 원래 파일 끝에 덧붙이는 코드 */
export const PYTHON_APPENDS: Record<string, string> = {
    [`${LIB}/concurrent/futures/thread.py`]: THREAD_POOL,
    [`${LIB}/asyncio/unix_events.py`]: EVENT_LOOP,
};
