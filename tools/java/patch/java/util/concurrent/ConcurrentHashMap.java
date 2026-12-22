package java.util.concurrent;

import java.io.Serializable;
import java.util.AbstractCollection;
import java.util.AbstractMap;
import java.util.AbstractSet;
import java.util.Collection;
import java.util.Enumeration;
import java.util.Iterator;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Set;
import java.util.function.BiConsumer;
import java.util.function.BiFunction;
import java.util.function.Consumer;
import java.util.function.DoubleBinaryOperator;
import java.util.function.Function;
import java.util.function.IntBinaryOperator;
import java.util.function.LongBinaryOperator;
import java.util.function.ToDoubleBiFunction;
import java.util.function.ToDoubleFunction;
import java.util.function.ToIntBiFunction;
import java.util.function.ToIntFunction;
import java.util.function.ToLongBiFunction;
import java.util.function.ToLongFunction;

/**
 * 스레드가 기다릴 때만 바뀌므로 잠금이 없습니다. 해시, 표 크기, 칸 안의 순서를 OpenJDK 11과 같게 해서 순회 순서가 같고,
 * 도는 동안 넣고 빼도 예외가 나지 않습니다. (한 칸이 트리로 바뀐 경우의 순서는 흉내 내지 않음)
 */
public class ConcurrentHashMap<K, V> extends AbstractMap<K, V> implements ConcurrentMap<K, V>, Serializable {
    private static final int MAXIMUM_CAPACITY = 1 << 30;

    private static class Node<K, V> implements Map.Entry<K, V> {
        final int hash;
        final K key;
        V value;
        Node<K, V> next;
        boolean removed;

        Node(int hash, K key, V value, Node<K, V> next) {
            this.hash = hash;
            this.key = key;
            this.value = value;
            this.next = next;
        }

        @Override
        public K getKey() {
            return key;
        }

        @Override
        public V getValue() {
            return value;
        }

        @Override
        public V setValue(V value) {
            if (value == null) {
                throw new NullPointerException();
            }
            V old = this.value;
            this.value = value;
            return old;
        }

        @Override
        public boolean equals(Object o) {
            if (!(o instanceof Map.Entry)) {
                return false;
            }
            Map.Entry<?, ?> other = (Map.Entry<?, ?>) o;
            return key.equals(other.getKey()) && value.equals(other.getValue());
        }

        @Override
        public int hashCode() {
            return key.hashCode() ^ value.hashCode();
        }

        @Override
        public String toString() {
            return key + "=" + value;
        }
    }

    private Node<K, V>[] table;
    /** 표가 없으면 처음 크기(0이면 16), 있으면 다음에 키울 개수 */
    private int threshold;
    private int count;

    public ConcurrentHashMap() {
    }

    public ConcurrentHashMap(int initialCapacity) {
        if (initialCapacity < 0) {
            throw new IllegalArgumentException();
        }
        threshold = presize(initialCapacity);
    }

    public ConcurrentHashMap(Map<? extends K, ? extends V> m) {
        threshold = 16;
        putAll(m);
    }

    public ConcurrentHashMap(int initialCapacity, float loadFactor) {
        this(initialCapacity, loadFactor, 1);
    }

    public ConcurrentHashMap(int initialCapacity, float loadFactor, int concurrencyLevel) {
        if (!(loadFactor > 0) || initialCapacity < 0 || concurrencyLevel <= 0) {
            throw new IllegalArgumentException();
        }
        long size = (long) (1.0 + Math.max(initialCapacity, concurrencyLevel) / loadFactor);
        threshold = tableSizeFor((int) Math.min(size, MAXIMUM_CAPACITY));
    }

    private static int tableSizeFor(int c) {
        int n = -1 >>> Integer.numberOfLeadingZeros(c - 1);
        return n < 0 ? 1 : n >= MAXIMUM_CAPACITY ? MAXIMUM_CAPACITY : n + 1;
    }

    private static int presize(int size) {
        return size >= MAXIMUM_CAPACITY >>> 1 ? MAXIMUM_CAPACITY : tableSizeFor(size + (size >>> 1) + 1);
    }

    @SuppressWarnings("unchecked")
    private void create(int n) {
        table = (Node<K, V>[]) new Node<?, ?>[n];
        threshold = n - (n >>> 2);
    }

    /** 칸의 끝에서 같은 쪽으로 가는 부분은 그대로 두고, 앞부분은 하나씩 맨 앞에 넣습니다. (OpenJDK의 transfer) */
    @SuppressWarnings("unchecked")
    private void resize() {
        Node<K, V>[] old = table;
        int n = old.length;
        Node<K, V>[] next = (Node<K, V>[]) new Node<?, ?>[n << 1];
        for (int i = 0; i < n; i++) {
            Node<K, V> first = old[i];
            if (first == null) {
                continue;
            }
            Node<K, V> lastRun = first;
            for (Node<K, V> p = first.next; p != null; p = p.next) {
                if ((p.hash & n) != (lastRun.hash & n)) {
                    lastRun = p;
                }
            }
            Node<K, V> low = (lastRun.hash & n) == 0 ? lastRun : null;
            Node<K, V> high = low == null ? lastRun : null;
            for (Node<K, V> p = first; p != lastRun; p = p.next) {
                // 돌고 있는 반복자가 이전 표를 계속 볼 수 있게 노드를 새로 만듭니다.
                if ((p.hash & n) == 0) {
                    low = new Node<>(p.hash, p.key, p.value, low);
                } else {
                    high = new Node<>(p.hash, p.key, p.value, high);
                }
            }
            next[i] = low;
            next[i + n] = high;
        }
        table = next;
        threshold = (n << 1) - (n >>> 1);
    }

    private void tryPresize(int size) {
        int c = presize(size);
        if (table == null) {
            create(Math.max(threshold, c));
        }
        while (c > threshold && table.length < MAXIMUM_CAPACITY) {
            resize();
        }
    }

    private static int spread(Object key) {
        int h = key.hashCode();
        return (h ^ h >>> 16) & 0x7fffffff;
    }

    private Node<K, V> find(Object key) {
        int hash = spread(key);
        if (table == null) {
            return null;
        }
        Node<K, V> e = table[hash & table.length - 1];
        while (e != null && (e.hash != hash || e.key != key && !key.equals(e.key))) {
            e = e.next;
        }
        return e;
    }

    /** 없는 키를 칸의 맨 뒤에 넣습니다. */
    private void insert(K key, V value) {
        int hash = spread(key);
        if (table == null) {
            create(threshold == 0 ? 16 : threshold);
        }
        int i = hash & table.length - 1;
        Node<K, V> node = new Node<>(hash, key, value, null);
        Node<K, V> e = table[i];
        if (e == null) {
            table[i] = node;
        } else {
            int length = 1;
            while (e.next != null) {
                e = e.next;
                length++;
            }
            e.next = node;
            if (length >= 8 && table.length < 64) {
                tryPresize(table.length << 1);
            }
        }
        count++;
        while (count >= threshold && table.length < MAXIMUM_CAPACITY) {
            resize();
        }
    }

    private V delete(Object key) {
        int hash = spread(key);
        if (table == null) {
            return null;
        }
        int i = hash & table.length - 1;
        Node<K, V> previous = null;
        for (Node<K, V> e = table[i]; e != null; previous = e, e = e.next) {
            if (e.hash == hash && (e.key == key || key.equals(e.key))) {
                if (previous == null) {
                    table[i] = e.next;
                } else {
                    previous.next = e.next;
                }
                e.removed = true;
                count--;
                return e.value;
            }
        }
        return null;
    }

    /** 만들 때의 표를 돕니다. 도중에 표가 커지면 키를 새 표에서 다시 찾아 지금 있는 것만 냅니다. */
    private class Walker {
        private final Node<K, V>[] tab = table;
        private int bucket;
        private Node<K, V> position;
        private Node<K, V> next;
        private Node<K, V> last;

        Walker() {
            advance();
        }

        private void advance() {
            next = null;
            while (next == null) {
                position = position == null ? null : position.next;
                while (position == null) {
                    if (tab == null || bucket >= tab.length) {
                        return;
                    }
                    position = tab[bucket++];
                }
                next = tab != table ? find(position.key) : position.removed ? null : position;
            }
        }

        public boolean hasNext() {
            return next != null;
        }

        Node<K, V> nextNode() {
            if (next == null) {
                throw new NoSuchElementException();
            }
            last = next;
            advance();
            return last;
        }

        public void remove() {
            if (last == null) {
                throw new IllegalStateException();
            }
            delete(last.key);
            last = null;
        }
    }

    private class KeyIterator extends Walker implements Iterator<K>, Enumeration<K> {
        @Override
        public K next() {
            return nextNode().key;
        }

        @Override
        public boolean hasMoreElements() {
            return hasNext();
        }

        @Override
        public K nextElement() {
            return next();
        }
    }

    private class ValueIterator extends Walker implements Iterator<V>, Enumeration<V> {
        @Override
        public V next() {
            return nextNode().value;
        }

        @Override
        public boolean hasMoreElements() {
            return hasNext();
        }

        @Override
        public V nextElement() {
            return next();
        }
    }

    private class EntryIterator extends Walker implements Iterator<Map.Entry<K, V>> {
        @Override
        public Map.Entry<K, V> next() {
            return nextNode();
        }
    }

    @Override
    public int size() {
        return count;
    }

    public long mappingCount() {
        return count;
    }

    @Override
    public boolean isEmpty() {
        return count == 0;
    }

    @Override
    public V get(Object key) {
        Node<K, V> e = find(key);
        return e == null ? null : e.value;
    }

    @Override
    public V getOrDefault(Object key, V defaultValue) {
        Node<K, V> e = find(key);
        return e == null ? defaultValue : e.value;
    }

    @Override
    public boolean containsKey(Object key) {
        return find(key) != null;
    }

    @Override
    public boolean containsValue(Object value) {
        if (value == null) {
            throw new NullPointerException();
        }
        return super.containsValue(value);
    }

    public boolean contains(Object value) {
        return containsValue(value);
    }

    @Override
    public V put(K key, V value) {
        if (value == null) {
            throw new NullPointerException();
        }
        Node<K, V> e = find(key);
        if (e == null) {
            insert(key, value);
            return null;
        }
        return e.setValue(value);
    }

    @Override
    public V putIfAbsent(K key, V value) {
        if (value == null) {
            throw new NullPointerException();
        }
        Node<K, V> e = find(key);
        if (e == null) {
            insert(key, value);
            return null;
        }
        return e.value;
    }

    @Override
    public void putAll(Map<? extends K, ? extends V> m) {
        tryPresize(m.size());
        for (Map.Entry<? extends K, ? extends V> e : m.entrySet()) {
            put(e.getKey(), e.getValue());
        }
    }

    @Override
    public V remove(Object key) {
        return delete(key);
    }

    @Override
    public boolean remove(Object key, Object value) {
        Node<K, V> e = find(key);
        if (e == null || !e.value.equals(value)) {
            return false;
        }
        delete(key);
        return true;
    }

    @Override
    public boolean replace(K key, V oldValue, V newValue) {
        Node<K, V> e = find(key);
        if (e == null || !e.value.equals(oldValue)) {
            return false;
        }
        e.setValue(newValue);
        return true;
    }

    @Override
    public V replace(K key, V value) {
        Node<K, V> e = find(key);
        return e == null ? null : e.setValue(value);
    }

    @Override
    public void clear() {
        for (Walker w = new Walker(); w.hasNext();) {
            w.nextNode();
            w.remove();
        }
    }

    @Override
    public void forEach(BiConsumer<? super K, ? super V> action) {
        forEach(1, action);
    }

    @Override
    public void replaceAll(BiFunction<? super K, ? super V, ? extends V> function) {
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            e.setValue(function.apply(e.key, e.value));
        }
    }

    private V store(K key, V value) {
        Node<K, V> e = find(key);
        if (value == null) {
            delete(key);
        } else if (e == null) {
            insert(key, value);
        } else {
            e.value = value;
        }
        return value;
    }

    @Override
    public V computeIfAbsent(K key, Function<? super K, ? extends V> mappingFunction) {
        Node<K, V> e = find(key);
        return e != null ? e.value : store(key, mappingFunction.apply(key));
    }

    @Override
    public V computeIfPresent(K key, BiFunction<? super K, ? super V, ? extends V> remappingFunction) {
        Node<K, V> e = find(key);
        return e == null ? null : store(key, remappingFunction.apply(key, e.value));
    }

    @Override
    public V compute(K key, BiFunction<? super K, ? super V, ? extends V> remappingFunction) {
        Node<K, V> e = find(key);
        return store(key, remappingFunction.apply(key, e == null ? null : e.value));
    }

    @Override
    public V merge(K key, V value, BiFunction<? super V, ? super V, ? extends V> remappingFunction) {
        if (value == null) {
            throw new NullPointerException();
        }
        Node<K, V> e = find(key);
        return store(key, e == null ? value : remappingFunction.apply(e.value, value));
    }

    public Enumeration<K> keys() {
        return new KeyIterator();
    }

    public Enumeration<V> elements() {
        return new ValueIterator();
    }

    @Override
    public KeySetView<K, V> keySet() {
        return new KeySetView<>(this, null);
    }

    public KeySetView<K, V> keySet(V mappedValue) {
        if (mappedValue == null) {
            throw new NullPointerException();
        }
        return new KeySetView<>(this, mappedValue);
    }

    public static <T> KeySetView<T, Boolean> newKeySet() {
        return new KeySetView<>(new ConcurrentHashMap<>(), Boolean.TRUE);
    }

    public static <T> KeySetView<T, Boolean> newKeySet(int initialCapacity) {
        return new KeySetView<>(new ConcurrentHashMap<>(initialCapacity), Boolean.TRUE);
    }

    @Override
    public Collection<V> values() {
        return new AbstractCollection<V>() {
            @Override
            public Iterator<V> iterator() {
                return new ValueIterator();
            }

            @Override
            public int size() {
                return count;
            }

            @Override
            public void clear() {
                ConcurrentHashMap.this.clear();
            }
        };
    }

    @Override
    public Set<Map.Entry<K, V>> entrySet() {
        return new AbstractSet<Map.Entry<K, V>>() {
            @Override
            public Iterator<Map.Entry<K, V>> iterator() {
                return new EntryIterator();
            }

            @Override
            public int size() {
                return count;
            }

            @Override
            public void clear() {
                ConcurrentHashMap.this.clear();
            }

            @Override
            public boolean contains(Object o) {
                if (!(o instanceof Map.Entry)) {
                    return false;
                }
                Map.Entry<?, ?> entry = (Map.Entry<?, ?>) o;
                Node<K, V> e = find(entry.getKey());
                return e != null && e.equals(entry);
            }
        };
    }

    public static class KeySetView<K, V> extends AbstractSet<K> implements Set<K>, Serializable {
        private final ConcurrentHashMap<K, V> map;
        private final V value;

        KeySetView(ConcurrentHashMap<K, V> map, V value) {
            this.map = map;
            this.value = value;
        }

        public ConcurrentHashMap<K, V> getMap() {
            return map;
        }

        public V getMappedValue() {
            return value;
        }

        @Override
        public boolean add(K key) {
            if (value == null) {
                throw new UnsupportedOperationException();
            }
            return map.putIfAbsent(key, value) == null;
        }

        @Override
        public boolean remove(Object key) {
            return map.delete(key) != null;
        }

        @Override
        public boolean contains(Object key) {
            return map.containsKey(key);
        }

        @Override
        public Iterator<K> iterator() {
            return map.new KeyIterator();
        }

        @Override
        public int size() {
            return map.count;
        }

        @Override
        public void clear() {
            map.clear();
        }
    }

    public void forEach(long parallelismThreshold, BiConsumer<? super K, ? super V> action) {
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            action.accept(e.key, e.value);
        }
    }

    public <U> U search(long parallelismThreshold, BiFunction<? super K, ? super V, ? extends U> searchFunction) {
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            U found = searchFunction.apply(e.key, e.value);
            if (found != null) {
                return found;
            }
        }
        return null;
    }

    public <U> U reduce(long parallelismThreshold, BiFunction<? super K, ? super V, ? extends U> transformer,
            BiFunction<? super U, ? super U, ? extends U> reducer) {
        U result = null;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            U value = transformer.apply(e.key, e.value);
            if (value != null) {
                result = result == null ? value : reducer.apply(result, value);
            }
        }
        return result;
    }

    public int reduceToInt(long parallelismThreshold, ToIntBiFunction<? super K, ? super V> transformer, int basis,
            IntBinaryOperator reducer) {
        int result = basis;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            result = reducer.applyAsInt(result, transformer.applyAsInt(e.key, e.value));
        }
        return result;
    }

    public long reduceToLong(long parallelismThreshold, ToLongBiFunction<? super K, ? super V> transformer, long basis,
            LongBinaryOperator reducer) {
        long result = basis;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            result = reducer.applyAsLong(result, transformer.applyAsLong(e.key, e.value));
        }
        return result;
    }

    public double reduceToDouble(long parallelismThreshold, ToDoubleBiFunction<? super K, ? super V> transformer, double basis,
            DoubleBinaryOperator reducer) {
        double result = basis;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            result = reducer.applyAsDouble(result, transformer.applyAsDouble(e.key, e.value));
        }
        return result;
    }

    public void forEachKey(long parallelismThreshold, Consumer<? super K> action) {
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            action.accept(e.key);
        }
    }

    public <U> U searchKeys(long parallelismThreshold, Function<? super K, ? extends U> searchFunction) {
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            U found = searchFunction.apply(e.key);
            if (found != null) {
                return found;
            }
        }
        return null;
    }

    public <U> U reduceKeys(long parallelismThreshold, Function<? super K, ? extends U> transformer,
            BiFunction<? super U, ? super U, ? extends U> reducer) {
        U result = null;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            U value = transformer.apply(e.key);
            if (value != null) {
                result = result == null ? value : reducer.apply(result, value);
            }
        }
        return result;
    }

    public K reduceKeys(long parallelismThreshold, BiFunction<? super K, ? super K, ? extends K> reducer) {
        return this.<K>reduceKeys(parallelismThreshold, x -> x, reducer);
    }

    public int reduceKeysToInt(long parallelismThreshold, ToIntFunction<? super K> transformer, int basis,
            IntBinaryOperator reducer) {
        int result = basis;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            result = reducer.applyAsInt(result, transformer.applyAsInt(e.key));
        }
        return result;
    }

    public long reduceKeysToLong(long parallelismThreshold, ToLongFunction<? super K> transformer, long basis,
            LongBinaryOperator reducer) {
        long result = basis;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            result = reducer.applyAsLong(result, transformer.applyAsLong(e.key));
        }
        return result;
    }

    public double reduceKeysToDouble(long parallelismThreshold, ToDoubleFunction<? super K> transformer, double basis,
            DoubleBinaryOperator reducer) {
        double result = basis;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            result = reducer.applyAsDouble(result, transformer.applyAsDouble(e.key));
        }
        return result;
    }

    public void forEachValue(long parallelismThreshold, Consumer<? super V> action) {
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            action.accept(e.value);
        }
    }

    public <U> U searchValues(long parallelismThreshold, Function<? super V, ? extends U> searchFunction) {
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            U found = searchFunction.apply(e.value);
            if (found != null) {
                return found;
            }
        }
        return null;
    }

    public <U> U reduceValues(long parallelismThreshold, Function<? super V, ? extends U> transformer,
            BiFunction<? super U, ? super U, ? extends U> reducer) {
        U result = null;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            U value = transformer.apply(e.value);
            if (value != null) {
                result = result == null ? value : reducer.apply(result, value);
            }
        }
        return result;
    }

    public V reduceValues(long parallelismThreshold, BiFunction<? super V, ? super V, ? extends V> reducer) {
        return this.<V>reduceValues(parallelismThreshold, x -> x, reducer);
    }

    public int reduceValuesToInt(long parallelismThreshold, ToIntFunction<? super V> transformer, int basis,
            IntBinaryOperator reducer) {
        int result = basis;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            result = reducer.applyAsInt(result, transformer.applyAsInt(e.value));
        }
        return result;
    }

    public long reduceValuesToLong(long parallelismThreshold, ToLongFunction<? super V> transformer, long basis,
            LongBinaryOperator reducer) {
        long result = basis;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            result = reducer.applyAsLong(result, transformer.applyAsLong(e.value));
        }
        return result;
    }

    public double reduceValuesToDouble(long parallelismThreshold, ToDoubleFunction<? super V> transformer, double basis,
            DoubleBinaryOperator reducer) {
        double result = basis;
        for (Walker w = new Walker(); w.hasNext();) {
            Node<K, V> e = w.nextNode();
            result = reducer.applyAsDouble(result, transformer.applyAsDouble(e.value));
        }
        return result;
    }
}
