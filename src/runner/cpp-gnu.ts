// GCC에만 있는 헤더의 대체 구현: <ext/rope>, <ext/pb_ds/priority_queue.hpp>, bitset의 _Find_first/_Find_next.

/**
 * libstdc++의 bitset에만 있는 _Find_first, _Find_next를 더합니다.
 * 비공개 배열을 읽어야 해서 클래스 안에 들어가야 하므로, libc++의 <bitset>에 한 번만 나오는
 * `none() const noexcept { ... }` 앞에 매크로로 끼워 넣습니다.
 */
export const BITSET_HEADER = `#pragma once
#pragma GCC system_header
#include <algorithm>
#include <climits>
#include <cstddef>
#include <iosfwd>
#include <string>
#pragma push_macro("none")
#undef none
#define none() \\
    none() const _NOEXCEPT { return !any(); } \\
    size_t _Find_first() const _NOEXCEPT { return __webcoder_find(0); } \\
    size_t _Find_next(size_t __pos) const _NOEXCEPT { return __pos + 1 >= _Size ? _Size : __webcoder_find(__pos + 1); } \\
    size_t __webcoder_find(size_t __pos) const _NOEXCEPT { \\
        if (__pos >= _Size) return _Size; \\
        const size_t __w = sizeof(size_t) * CHAR_BIT; \\
        const size_t *__p = reinterpret_cast<const size_t *>(this); \\
        const size_t __n = (_Size + __w - 1) / __w; \\
        size_t __i = __pos / __w; \\
        size_t __x = __p[__i] & (~size_t(0) << (__pos % __w)); \\
        while (!__x) { \\
            if (++__i == __n) return _Size; \\
            __x = __p[__i]; \\
        } \\
        return __i * __w + size_t(__builtin_ctzll(__x)); \\
    } \\
    bool __webcoder_none()
#include_next <bitset>
#pragma pop_macro("none")
`;

/**
 * __gnu_cxx::rope. 크기를 아는 트립을 여러 rope가 나눠 갖고(참조 수), 고칠 때 공유된 노드만 복사합니다.
 * 그래서 GCC처럼 복사는 O(1), 넣기·지우기·부분 문자열·이어 붙이기는 O(log n)입니다.
 */
const ROPE = `#pragma once
#pragma GCC system_header
#include <cstddef>
#include <iterator>
#include <ostream>
#include <string>
namespace __gnu_cxx {
template <class T, class Alloc = std::allocator<T> > class rope {
    struct Node {
        T v;
        Node *l, *r;
        std::size_t n;
        unsigned refs;
        explicit Node(const T &x) : v(x), l(0), r(0), n(1), refs(1) {}
    };
    Node *root;

    static std::size_t sz(const Node *x) { return x ? x->n : 0; }
    static Node *share(Node *x) {
        if (x) ++x->refs;
        return x;
    }
    static void drop(Node *x) {
        while (x && --x->refs == 0) {
            drop(x->l);
            Node *r = x->r;
            delete x;
            x = r;
        }
    }
    /** 혼자 쓰는 노드로 만듭니다. (x의 소유권을 받아 새 소유권을 돌려줌) */
    static Node *own(Node *x) {
        if (x->refs == 1) return x;
        Node *c = new Node(x->v);
        c->l = share(x->l);
        c->r = share(x->r);
        c->n = x->n;
        --x->refs;
        return c;
    }
    static void pull(Node *x) { x->n = 1 + sz(x->l) + sz(x->r); }
    static unsigned long long rnd() {
        static unsigned long long s = 88172645463325252ull;
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        return s;
    }
    static Node *merge(Node *a, Node *b) {
        if (!a) return b;
        if (!b) return a;
        if (rnd() % (a->n + b->n) < a->n) {
            a = own(a);
            a->r = merge(a->r, b);
            pull(a);
            return a;
        }
        b = own(b);
        b->l = merge(a, b->l);
        pull(b);
        return b;
    }
    /** 앞 k개를 a로, 나머지를 b로 */
    static void split(Node *x, std::size_t k, Node *&a, Node *&b) {
        if (!x) {
            a = b = 0;
            return;
        }
        x = own(x);
        if (sz(x->l) < k) {
            Node *rest = x->r;
            split(rest, k - sz(x->l) - 1, x->r, b);
            a = x;
        } else {
            Node *rest = x->l;
            split(rest, k, a, x->l);
            b = x;
        }
        pull(x);
    }
    template <class It> static Node *build(It first, std::size_t n) {
        if (!n) return 0;
        std::size_t left = n / 2;
        It mid = first;
        std::advance(mid, left);
        Node *x = new Node(*mid);
        x->l = build(first, left);
        ++mid;
        x->r = build(mid, n - left - 1);
        x->n = n;
        return x;
    }
    static std::size_t len(const T *s) {
        std::size_t n = 0;
        while (!(s[n] == T())) ++n;
        return n;
    }
    static Node *repeat(std::size_t n, const T &c) {
        std::basic_string<T> s(n, c);
        return build(s.data(), n);
    }
    std::size_t clip(std::size_t pos, std::size_t n) const { return pos >= size() ? 0 : n < size() - pos ? n : size() - pos; }
    void put(std::size_t pos, Node *x) {
        Node *a, *b;
        split(root, pos, a, b);
        root = merge(merge(a, x), b);
    }
    template <class F> static void walk(const Node *x, F &f) {
        while (x) {
            walk(x->l, f);
            f(x->v);
            x = x->r;
        }
    }
    struct Copy {
        T *to;
        void operator()(const T &v) { *to++ = v; }
    };
    struct Print {
        std::basic_ostream<T> *os;
        void operator()(const T &v) { os->put(v); }
    };
    explicit rope(Node *x, int, int) : root(x), text(0) {}
    mutable T *text;

  public:
    typedef T value_type;
    typedef std::size_t size_type;
    typedef std::ptrdiff_t difference_type;
    typedef T const_reference;
    static const size_type npos = size_type(-1);

    class reference {
        rope *o;
        size_type i;

      public:
        reference(rope *owner, size_type at) : o(owner), i(at) {}
        operator T() const { return o->at(i); }
        reference &operator=(const T &v) {
            o->set(i, v);
            return *this;
        }
        reference &operator=(const reference &x) { return *this = T(x); }
    };
    template <class Owner, class Ref> class iter {
        Owner *o;
        size_type i;

      public:
        typedef std::random_access_iterator_tag iterator_category;
        typedef T value_type;
        typedef std::ptrdiff_t difference_type;
        typedef void pointer;
        typedef Ref reference;
        iter() : o(0), i(0) {}
        iter(Owner *owner, size_type at) : o(owner), i(at) {}
        size_type index() const { return i; }
        Ref operator*() const { return o->ref(i, (Ref *)0); }
        Ref operator[](difference_type d) const { return o->ref(i + d, (Ref *)0); }
        iter &operator++() { ++i; return *this; }
        iter &operator--() { --i; return *this; }
        iter operator++(int) { iter t = *this; ++i; return t; }
        iter operator--(int) { iter t = *this; --i; return t; }
        iter &operator+=(difference_type d) { i += d; return *this; }
        iter &operator-=(difference_type d) { i -= d; return *this; }
        iter operator+(difference_type d) const { return iter(o, i + d); }
        iter operator-(difference_type d) const { return iter(o, i - d); }
        difference_type operator-(const iter &x) const { return difference_type(i) - difference_type(x.i); }
        bool operator==(const iter &x) const { return i == x.i; }
        bool operator!=(const iter &x) const { return i != x.i; }
        bool operator<(const iter &x) const { return i < x.i; }
        bool operator>(const iter &x) const { return i > x.i; }
        bool operator<=(const iter &x) const { return i <= x.i; }
        bool operator>=(const iter &x) const { return i >= x.i; }
    };
    typedef iter<const rope, T> const_iterator;
    typedef iter<rope, reference> iterator;
    typedef std::reverse_iterator<const_iterator> const_reverse_iterator;
    typedef std::reverse_iterator<iterator> reverse_iterator;

    T ref(size_type i, T *) const { return at(i); }
    reference ref(size_type i, reference *) { return reference(this, i); }

    rope() : root(0), text(0) {}
    rope(const rope &x) : root(share(x.root)), text(0) {}
    rope(const T *s) : root(build(s, len(s))), text(0) {}
    rope(const T *s, size_type n) : root(build(s, n)), text(0) {}
    rope(const T *a, const T *b) : root(build(a, size_type(b - a))), text(0) {}
    rope(size_type n, const T &c) : root(repeat(n, c)), text(0) {}
    explicit rope(const T &c) : root(new Node(c)), text(0) {}
    rope(const const_iterator &a, const const_iterator &b) : root(build(a, size_type(b - a))), text(0) {}
    rope(const iterator &a, const iterator &b) : root(build(a, size_type(b - a))), text(0) {}
    ~rope() {
        drop(root);
        delete[] text;
    }
    rope &operator=(const rope &x) {
        Node *old = root;
        root = share(x.root);
        drop(old);
        return *this;
    }

    size_type size() const { return sz(root); }
    size_type length() const { return size(); }
    size_type max_size() const { return size_type(-1) / 2; }
    bool empty() const { return !root; }
    void clear() {
        drop(root);
        root = 0;
    }
    void swap(rope &x) {
        Node *t = root;
        root = x.root;
        x.root = t;
    }
    T at(size_type i) const {
        const Node *x = root;
        for (;;) {
            size_type left = sz(x->l);
            if (i < left) x = x->l;
            else if (i == left) return x->v;
            else i -= left + 1, x = x->r;
        }
    }
    T operator[](size_type i) const { return at(i); }
    T front() const { return at(0); }
    T back() const { return at(size() - 1); }
    void set(size_type i, const T &v) {
        Node **p = &root;
        for (;;) {
            Node *x = *p = own(*p);
            size_type left = sz(x->l);
            if (i < left) p = &x->l;
            else if (i == left) {
                x->v = v;
                return;
            } else i -= left + 1, p = &x->r;
        }
    }
    reference mutable_reference_at(size_type i) { return reference(this, i); }

    const_iterator begin() const { return const_iterator(this, 0); }
    const_iterator end() const { return const_iterator(this, size()); }
    const_iterator const_begin() const { return begin(); }
    const_iterator const_end() const { return end(); }
    iterator mutable_begin() { return iterator(this, 0); }
    iterator mutable_end() { return iterator(this, size()); }
    const_reverse_iterator rbegin() const { return const_reverse_iterator(end()); }
    const_reverse_iterator rend() const { return const_reverse_iterator(begin()); }
    reverse_iterator mutable_rbegin() { return reverse_iterator(mutable_end()); }
    reverse_iterator mutable_rend() { return reverse_iterator(mutable_begin()); }

    void push_back(const T &c) { root = merge(root, new Node(c)); }
    void push_front(const T &c) { root = merge(new Node(c), root); }
    void pop_back() { erase(size() - 1, 1); }
    void pop_front() { erase(0, 1); }

    rope &append(const rope &x) {
        root = merge(root, share(x.root));
        return *this;
    }
    rope &append(const T *s) { return append(s, len(s)); }
    rope &append(const T *s, size_type n) {
        root = merge(root, build(s, n));
        return *this;
    }
    rope &append(const T *a, const T *b) { return append(a, size_type(b - a)); }
    rope &append(const T &c) {
        push_back(c);
        return *this;
    }
    rope &append(size_type n, const T &c) {
        root = merge(root, repeat(n, c));
        return *this;
    }
    rope &append(const const_iterator &a, const const_iterator &b) { return append(rope(a, b)); }
    rope &operator+=(const rope &x) { return append(x); }
    rope &operator+=(const T *s) { return append(s); }
    rope &operator+=(const T &c) { return append(c); }

    void insert(size_type pos, const rope &x) { put(pos, share(x.root)); }
    void insert(size_type pos, const T *s) { put(pos, build(s, len(s))); }
    void insert(size_type pos, const T *s, size_type n) { put(pos, build(s, n)); }
    void insert(size_type pos, const T *a, const T *b) { put(pos, build(a, size_type(b - a))); }
    void insert(size_type pos, const T &c) { put(pos, new Node(c)); }
    void insert(size_type pos, size_type n, const T &c) { put(pos, repeat(n, c)); }
    void insert(size_type pos, const const_iterator &a, const const_iterator &b) { insert(pos, rope(a, b)); }
    template <class O, class R, class X> iterator insert(const iter<O, R> &p, const X &x) {
        insert(p.index(), x);
        return iterator(this, p.index());
    }

    void erase(size_type pos, size_type n) {
        n = clip(pos, n);
        if (!n) return;
        Node *a, *b, *c;
        split(root, pos, a, b);
        split(b, n, b, c);
        drop(b);
        root = merge(a, c);
    }
    void erase(size_type pos) { erase(pos, 1); }
    template <class O, class R> iterator erase(const iter<O, R> &p) {
        erase(p.index(), 1);
        return iterator(this, p.index());
    }
    template <class O, class R> iterator erase(const iter<O, R> &p, const iter<O, R> &q) {
        erase(p.index(), q.index() - p.index());
        return iterator(this, p.index());
    }

    template <class X> void replace(size_type pos, size_type n, const X &x) {
        rope t(x);
        erase(pos, n);
        insert(pos, t);
    }
    void replace(size_type pos, size_type n, const T *s, size_type m) {
        erase(pos, n);
        insert(pos, s, m);
    }
    void replace(size_type pos, const T &c) { set(pos, c); }
    void replace(size_type pos, const rope &x) { replace(pos, 1, x); }

    rope substr(size_type pos, size_type n = 1) const {
        n = clip(pos, n);
        if (!n) return rope();
        Node *a, *b, *c;
        split(share(root), pos, a, b);
        split(b, n, b, c);
        drop(a);
        drop(c);
        return rope(b, 0, 0);
    }
    template <class O, class R> rope substr(const iter<O, R> &a, const iter<O, R> &b) const {
        return substr(a.index(), b.index() - a.index());
    }

    size_type copy(size_type pos, size_type n, T *to) const {
        rope part = substr(pos, n);
        part.copy(to);
        return part.size();
    }
    void copy(T *to) const {
        Copy f = {to};
        walk(root, f);
    }
    const T *c_str() const {
        delete[] text;
        text = new T[size() + 1];
        copy(text);
        text[size()] = T();
        return text;
    }
    void print(std::basic_ostream<T> &os) const {
        Print f = {&os};
        walk(root, f);
    }

    size_type find(const T &c, size_type pos = 0) const {
        size_type i = c_view().find(c, pos);
        return i == std::basic_string<T>::npos ? npos : i;
    }
    size_type find(const T *s, size_type pos = 0) const {
        size_type i = c_view().find(s, pos);
        return i == std::basic_string<T>::npos ? npos : i;
    }
    int compare(const rope &x) const {
        const_iterator a = begin(), b = x.begin();
        for (; a != end() && b != x.end(); ++a, ++b) {
            T p = *a, q = *b;
            if (p < q) return -1;
            if (q < p) return 1;
        }
        return a != end() ? 1 : b != x.end() ? -1 : 0;
    }

  private:
    std::basic_string<T> c_view() const {
        std::basic_string<T> s(size(), T());
        if (size()) copy(&s[0]);
        return s;
    }
};
template <class T, class A> const typename rope<T, A>::size_type rope<T, A>::npos;

template <class T, class A> rope<T, A> operator+(rope<T, A> a, const rope<T, A> &b) { return a.append(b); }
template <class T, class A> rope<T, A> operator+(rope<T, A> a, const T *b) { return a.append(b); }
template <class T, class A> rope<T, A> operator+(rope<T, A> a, const T &b) { return a.append(b); }
template <class T, class A> bool operator==(const rope<T, A> &a, const rope<T, A> &b) { return a.size() == b.size() && a.compare(b) == 0; }
template <class T, class A> bool operator!=(const rope<T, A> &a, const rope<T, A> &b) { return !(a == b); }
template <class T, class A> bool operator<(const rope<T, A> &a, const rope<T, A> &b) { return a.compare(b) < 0; }
template <class T, class A> bool operator>(const rope<T, A> &a, const rope<T, A> &b) { return b < a; }
template <class T, class A> bool operator<=(const rope<T, A> &a, const rope<T, A> &b) { return !(b < a); }
template <class T, class A> bool operator>=(const rope<T, A> &a, const rope<T, A> &b) { return !(a < b); }
template <class T, class A> std::basic_ostream<T> &operator<<(std::basic_ostream<T> &os, const rope<T, A> &r) {
    r.print(os);
    return os;
}
template <class T, class A> void swap(rope<T, A> &a, rope<T, A> &b) { a.swap(b); }
typedef rope<char> crope;
typedef rope<wchar_t> wrope;
}
`;

/** __gnu_pbds::priority_queue. 태그와 상관없이 페어링 힙 하나로 구현합니다. */
const PBDS_PRIORITY_QUEUE = `#pragma once
#pragma GCC system_header
#include <cstddef>
#include <functional>
#include <iterator>
#include <memory>
#include <utility>
#include <vector>
namespace __gnu_pbds {
struct binary_heap_tag {};
struct binomial_heap_tag {};
struct rc_binomial_heap_tag {};
struct pairing_heap_tag {};
struct thin_heap_tag {};

template <class V, class Cmp = std::less<V>, class Tag = pairing_heap_tag, class Alloc = std::allocator<char> >
class priority_queue {
    struct Node {
        V v;
        Node *child, *next, *prev; // prev: 왼쪽 형제, 첫째면 부모
        explicit Node(const V &x) : v(x), child(0), next(0), prev(0) {}
    };
    Node *root;
    std::size_t count;
    Cmp cmp;

    Node *meld(Node *a, Node *b) {
        if (!a) return b;
        if (!b) return a;
        if (cmp(a->v, b->v)) std::swap(a, b);
        b->prev = a;
        b->next = a->child;
        if (b->next) b->next->prev = b;
        a->child = b;
        a->next = a->prev = 0;
        return a;
    }
    /** 형제들을 둘씩 합친 뒤 뒤에서부터 하나로 */
    Node *combine(Node *x) {
        std::vector<Node *> list;
        while (x) {
            Node *a = x, *b = x->next;
            x = b ? b->next : 0;
            a->next = a->prev = 0;
            if (b) b->next = b->prev = 0;
            list.push_back(meld(a, b));
        }
        Node *res = 0;
        while (!list.empty()) {
            res = meld(res, list.back());
            list.pop_back();
        }
        return res;
    }
    void detach(Node *x) {
        if (x->prev->child == x) x->prev->child = x->next;
        else x->prev->next = x->next;
        if (x->next) x->next->prev = x->prev;
        x->next = x->prev = 0;
    }
    /** x를 힙에서 떼어 냅니다. (자식들은 힙에 남음) */
    void take(Node *x) {
        Node *kids = combine(x->child);
        x->child = 0;
        if (x == root) {
            root = kids;
        } else {
            detach(x);
            root = meld(root, kids);
        }
    }
    static Node *after(Node *x) {
        if (x->child) return x->child;
        for (;;) {
            if (x->next) return x->next;
            while (x->prev && x->prev->child != x) x = x->prev;
            if (!x->prev) return 0;
            x = x->prev;
        }
    }

  public:
    typedef V value_type;
    typedef std::size_t size_type;
    typedef std::ptrdiff_t difference_type;
    typedef Cmp cmp_fn;
    typedef const V &const_reference;
    typedef V &reference;
    typedef Tag container_category;

    class iterator {
        Node *x;
        friend class priority_queue;

      public:
        typedef std::forward_iterator_tag iterator_category;
        typedef V value_type;
        typedef std::ptrdiff_t difference_type;
        typedef const V *pointer;
        typedef const V &reference;
        iterator(Node *node = 0) : x(node) {}
        const V &operator*() const { return x->v; }
        const V *operator->() const { return &x->v; }
        iterator &operator++() {
            x = after(x);
            return *this;
        }
        iterator operator++(int) {
            iterator t = *this;
            x = after(x);
            return t;
        }
        bool operator==(const iterator &o) const { return x == o.x; }
        bool operator!=(const iterator &o) const { return x != o.x; }
    };
    typedef iterator const_iterator;
    typedef iterator point_iterator;
    typedef iterator point_const_iterator;

    priority_queue() : root(0), count(0) {}
    explicit priority_queue(const Cmp &c) : root(0), count(0), cmp(c) {}
    template <class It> priority_queue(It a, It b) : root(0), count(0) {
        for (; a != b; ++a) push(*a);
    }
    priority_queue(const priority_queue &o) : root(0), count(0), cmp(o.cmp) {
        for (iterator it = o.begin(); it != o.end(); ++it) push(*it);
    }
    priority_queue &operator=(const priority_queue &o) {
        if (this != &o) {
            priority_queue t(o);
            swap(t);
        }
        return *this;
    }
    ~priority_queue() { clear(); }

    bool empty() const { return !root; }
    size_type size() const { return count; }
    size_type max_size() const { return size_type(-1); }
    const V &top() const { return root->v; }
    point_iterator push(const V &v) {
        Node *x = new Node(v);
        root = meld(root, x);
        ++count;
        return point_iterator(x);
    }
    void pop() { erase(point_iterator(root)); }
    void erase(point_iterator it) {
        take(it.x);
        delete it.x;
        --count;
    }
    void modify(point_iterator it, const V &v) {
        take(it.x);
        it.x->v = v;
        root = meld(root, it.x);
    }
    void join(priority_queue &o) {
        if (this == &o) return;
        root = meld(root, o.root);
        count += o.count;
        o.root = 0;
        o.count = 0;
    }
    template <class Pred> size_type erase_if(Pred pred) {
        std::vector<Node *> hit;
        for (iterator it = begin(); it != end(); ++it)
            if (pred(*it)) hit.push_back(it.x);
        for (std::size_t i = 0; i < hit.size(); i++) erase(point_iterator(hit[i]));
        return hit.size();
    }
    /** 조건에 맞는 원소를 o로 옮깁니다. */
    template <class Pred> void split(Pred pred, priority_queue &o) {
        o.clear();
        std::vector<Node *> hit;
        for (iterator it = begin(); it != end(); ++it)
            if (pred(*it)) hit.push_back(it.x);
        for (std::size_t i = 0; i < hit.size(); i++) {
            take(hit[i]);
            --count;
            o.root = o.meld(o.root, hit[i]);
            ++o.count;
        }
    }
    void clear() {
        std::vector<Node *> stack;
        if (root) stack.push_back(root);
        while (!stack.empty()) {
            Node *x = stack.back();
            stack.pop_back();
            if (x->child) stack.push_back(x->child);
            if (x->next) stack.push_back(x->next);
            delete x;
        }
        root = 0;
        count = 0;
    }
    void swap(priority_queue &o) {
        std::swap(root, o.root);
        std::swap(count, o.count);
        std::swap(cmp, o.cmp);
    }
    iterator begin() const { return iterator(root); }
    iterator end() const { return iterator(); }
    Cmp &get_cmp_fn() { return cmp; }
    const Cmp &get_cmp_fn() const { return cmp; }
};
}
`;

export const GNU_EXT_HEADERS = { rope: ROPE };
export const PBDS_EXTRA = { 'priority_queue.hpp': PBDS_PRIORITY_QUEUE };
