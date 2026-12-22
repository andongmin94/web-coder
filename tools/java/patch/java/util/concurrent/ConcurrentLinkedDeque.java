package java.util.concurrent;

import java.io.Serializable;
import java.util.AbstractCollection;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Deque;
import java.util.Iterator;
import java.util.NoSuchElementException;

public class ConcurrentLinkedDeque<E> extends AbstractCollection<E> implements Deque<E>, Serializable {
    private final ArrayDeque<E> queue = new ArrayDeque<>();

    public ConcurrentLinkedDeque() {
    }

    public ConcurrentLinkedDeque(Collection<? extends E> c) {
        addAll(c);
    }

    @Override
    public boolean offerFirst(E e) {
        queue.addFirst(e);
        return true;
    }

    @Override
    public void addFirst(E e) {
        queue.addFirst(e);
    }

    @Override
    public E pollFirst() {
        return queue.pollFirst();
    }

    @Override
    public E removeFirst() {
        E e = pollFirst();
        if (e == null) {
            throw new NoSuchElementException();
        }
        return e;
    }

    @Override
    public E getFirst() {
        return queue.getFirst();
    }

    @Override
    public E peekFirst() {
        return queue.peekFirst();
    }

    @Override
    public boolean removeFirstOccurrence(Object o) {
        boolean removed = queue.removeFirstOccurrence(o);
        return removed;
    }

    @Override
    public boolean offerLast(E e) {
        queue.addLast(e);
        return true;
    }

    @Override
    public void addLast(E e) {
        queue.addLast(e);
    }

    @Override
    public E pollLast() {
        return queue.pollLast();
    }

    @Override
    public E removeLast() {
        E e = pollLast();
        if (e == null) {
            throw new NoSuchElementException();
        }
        return e;
    }

    @Override
    public E getLast() {
        return queue.getLast();
    }

    @Override
    public E peekLast() {
        return queue.peekLast();
    }

    @Override
    public boolean removeLastOccurrence(Object o) {
        boolean removed = queue.removeLastOccurrence(o);
        return removed;
    }

    @Override
    public boolean add(E e) {
        addLast(e);
        return true;
    }

    @Override
    public boolean offer(E e) {
        return offerLast(e);
    }

    @Override
    public E poll() {
        return pollFirst();
    }

    @Override
    public E remove() {
        return removeFirst();
    }

    @Override
    public E peek() {
        return peekFirst();
    }

    @Override
    public E element() {
        return getFirst();
    }

    @Override
    public void push(E e) {
        addFirst(e);
    }

    @Override
    public E pop() {
        return removeFirst();
    }

    @Override
    public boolean remove(Object o) {
        return removeFirstOccurrence(o);
    }

    @Override
    public boolean contains(Object o) {
        return queue.contains(o);
    }

    @Override
    public int size() {
        return queue.size();
    }

    @Override
    public boolean isEmpty() {
        return queue.isEmpty();
    }

    @Override
    public void clear() {
        queue.clear();
    }

    @Override
    public Object[] toArray() {
        return queue.toArray();
    }

    @Override
    public <T> T[] toArray(T[] a) {
        return queue.toArray(a);
    }

    @Override
    public Iterator<E> iterator() {
        return iterate(false);
    }

    @Override
    public Iterator<E> descendingIterator() {
        return iterate(true);
    }

    /** 도는 동안 바뀌어도 예외가 나지 않게 복사본을 돕니다. */
    @SuppressWarnings("unchecked")
    private Iterator<E> iterate(boolean descending) {
        Object[] items = queue.toArray();
        return new Iterator<E>() {
            private int next;
            private E last;

            @Override
            public boolean hasNext() {
                return next < items.length;
            }

            @Override
            public E next() {
                if (next >= items.length) {
                    throw new NoSuchElementException();
                }
                last = (E) items[descending ? items.length - 1 - next : next];
                next++;
                return last;
            }

            @Override
            public void remove() {
                ConcurrentLinkedDeque.this.remove(last);
            }
        };
    }
}
