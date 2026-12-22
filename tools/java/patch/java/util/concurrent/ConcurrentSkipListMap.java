package java.util.concurrent;

import java.io.Serializable;
import java.util.AbstractMap;
import java.util.Comparator;
import java.util.Map;
import java.util.NavigableMap;
import java.util.NavigableSet;
import java.util.Set;
import java.util.SortedMap;
import java.util.TreeMap;

/** 스레드가 기다릴 때만 바뀌므로 TreeMap이면 충분합니다. */
public class ConcurrentSkipListMap<K, V> extends AbstractMap<K, V>
        implements ConcurrentNavigableMap<K, V>, Cloneable, Serializable {
    private final NavigableMap<K, V> map;

    public ConcurrentSkipListMap() {
        map = new TreeMap<>();
    }

    public ConcurrentSkipListMap(Comparator<? super K> comparator) {
        map = new TreeMap<>(comparator);
    }

    public ConcurrentSkipListMap(Map<? extends K, ? extends V> m) {
        map = new TreeMap<>(m);
    }

    public ConcurrentSkipListMap(SortedMap<K, ? extends V> m) {
        map = new TreeMap<>(m);
    }

    private ConcurrentSkipListMap(NavigableMap<K, V> view, boolean wrap) {
        map = view;
    }

    private static <K, V> ConcurrentNavigableMap<K, V> wrap(NavigableMap<K, V> view) {
        return new ConcurrentSkipListMap<>(view, true);
    }

    @Override
    public ConcurrentSkipListMap<K, V> clone() {
        return new ConcurrentSkipListMap<>(new TreeMap<>((SortedMap<K, V>) map), true);
    }

    private static <T> T check(T value) {
        if (value == null) {
            throw new NullPointerException();
        }
        return value;
    }

    @Override
    public V put(K key, V value) {
        return map.put(check(key), check(value));
    }

    @Override
    public V putIfAbsent(K key, V value) {
        V old = map.get(key);
        return old != null ? old : put(key, value);
    }

    @Override
    public boolean remove(Object key, Object value) {
        V old = map.get(key);
        if (old == null || !old.equals(value)) {
            return false;
        }
        map.remove(key);
        return true;
    }

    @Override
    public boolean replace(K key, V oldValue, V newValue) {
        V old = map.get(key);
        if (old == null || !old.equals(oldValue)) {
            return false;
        }
        map.put(key, check(newValue));
        return true;
    }

    @Override
    public V replace(K key, V value) {
        return map.containsKey(key) ? map.put(key, check(value)) : null;
    }

    @Override
    public ConcurrentNavigableMap<K, V> subMap(K fromKey, K toKey) {
        return subMap(fromKey, true, toKey, false);
    }

    @Override
    public ConcurrentNavigableMap<K, V> headMap(K toKey) {
        return headMap(toKey, false);
    }

    @Override
    public ConcurrentNavigableMap<K, V> tailMap(K fromKey) {
        return tailMap(fromKey, true);
    }

    @Override
    public NavigableSet<K> keySet() {
        return map.navigableKeySet();
    }

    @Override
    public V get(Object key) {
        return map.get(key);
    }

    @Override
    public V remove(Object key) {
        return map.remove(key);
    }

    @Override
    public boolean containsKey(Object key) {
        return map.containsKey(key);
    }

    @Override
    public int size() {
        return map.size();
    }

    @Override
    public boolean isEmpty() {
        return map.isEmpty();
    }

    @Override
    public void clear() {
        map.clear();
    }

    @Override
    public Set<Map.Entry<K, V>> entrySet() {
        return map.entrySet();
    }

    @Override
    public Comparator<? super K> comparator() {
        return map.comparator();
    }

    @Override
    public K firstKey() {
        return map.firstKey();
    }

    @Override
    public K lastKey() {
        return map.lastKey();
    }

    @Override
    public Map.Entry<K, V> lowerEntry(K key) {
        return map.lowerEntry(key);
    }

    @Override
    public Map.Entry<K, V> floorEntry(K key) {
        return map.floorEntry(key);
    }

    @Override
    public Map.Entry<K, V> ceilingEntry(K key) {
        return map.ceilingEntry(key);
    }

    @Override
    public Map.Entry<K, V> higherEntry(K key) {
        return map.higherEntry(key);
    }

    @Override
    public K lowerKey(K key) {
        return map.lowerKey(key);
    }

    @Override
    public K floorKey(K key) {
        return map.floorKey(key);
    }

    @Override
    public K ceilingKey(K key) {
        return map.ceilingKey(key);
    }

    @Override
    public K higherKey(K key) {
        return map.higherKey(key);
    }

    @Override
    public Map.Entry<K, V> firstEntry() {
        return map.firstEntry();
    }

    @Override
    public Map.Entry<K, V> lastEntry() {
        return map.lastEntry();
    }

    @Override
    public Map.Entry<K, V> pollFirstEntry() {
        return map.pollFirstEntry();
    }

    @Override
    public Map.Entry<K, V> pollLastEntry() {
        return map.pollLastEntry();
    }

    @Override
    public ConcurrentNavigableMap<K, V> descendingMap() {
        return wrap(map.descendingMap());
    }

    @Override
    public ConcurrentNavigableMap<K, V> subMap(K fromKey, boolean fromInclusive, K toKey, boolean toInclusive) {
        return wrap(map.subMap(fromKey, fromInclusive, toKey, toInclusive));
    }

    @Override
    public ConcurrentNavigableMap<K, V> headMap(K toKey, boolean inclusive) {
        return wrap(map.headMap(toKey, inclusive));
    }

    @Override
    public ConcurrentNavigableMap<K, V> tailMap(K fromKey, boolean inclusive) {
        return wrap(map.tailMap(fromKey, inclusive));
    }

    @Override
    public NavigableSet<K> navigableKeySet() {
        return map.navigableKeySet();
    }

    @Override
    public NavigableSet<K> descendingKeySet() {
        return map.descendingKeySet();
    }
}
