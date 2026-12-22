package java.util.concurrent;

import java.io.Serializable;
import java.util.AbstractQueue;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Iterator;
import java.util.NoSuchElementException;

public class LinkedBlockingDeque<E> extends AbstractQueue<E> implements BlockingDeque<E>, Serializable {
    private final ArrayDeque<E> queue = new ArrayDeque<>();
    private final int capacity;

    public LinkedBlockingDeque() {
        this(Integer.MAX_VALUE);
    }

    public LinkedBlockingDeque(int capacity) {
        if (capacity <= 0) {
            throw new IllegalArgumentException();
        }
        this.capacity = capacity;
    }

    public LinkedBlockingDeque(Collection<? extends E> c) {
        this(Integer.MAX_VALUE);
        addAll(c);
    }

    @Override
    public synchronized boolean offerFirst(E e) {
        if (size() >= capacity) {
            return false;
        }
        queue.addFirst(e);
        notifyAll();
        return true;
    }

    @Override
    public void addFirst(E e) {
        if (!offerFirst(e)) {
            throw new IllegalStateException("Deque full");
        }
    }

    @Override
    public synchronized E pollFirst() {
        E e = queue.pollFirst();
        if (e != null) {
            notifyAll();
        }
        return e;
    }

    @Override
    public synchronized void putFirst(E e) throws InterruptedException {
        while (!offerFirst(e)) {
            wait();
        }
    }

    @Override
    public synchronized boolean offerFirst(E e, long timeout, TimeUnit unit) throws InterruptedException {
        long deadline = System.nanoTime() + unit.toNanos(timeout);
        while (!offerFirst(e)) {
            long left = deadline - System.nanoTime();
            if (left <= 0) {
                return false;
            }
            wait(left / 1000000 + 1);
        }
        return true;
    }

    @Override
    public synchronized E takeFirst() throws InterruptedException {
        while (queue.isEmpty()) {
            wait();
        }
        return pollFirst();
    }

    @Override
    public synchronized E pollFirst(long timeout, TimeUnit unit) throws InterruptedException {
        long deadline = System.nanoTime() + unit.toNanos(timeout);
        while (queue.isEmpty()) {
            long left = deadline - System.nanoTime();
            if (left <= 0) {
                return null;
            }
            wait(left / 1000000 + 1);
        }
        return pollFirst();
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
    public synchronized boolean removeFirstOccurrence(Object o) {
        boolean removed = queue.removeFirstOccurrence(o);
        notifyAll();
        return removed;
    }

    @Override
    public synchronized boolean offerLast(E e) {
        if (size() >= capacity) {
            return false;
        }
        queue.addLast(e);
        notifyAll();
        return true;
    }

    @Override
    public void addLast(E e) {
        if (!offerLast(e)) {
            throw new IllegalStateException("Deque full");
        }
    }

    @Override
    public synchronized E pollLast() {
        E e = queue.pollLast();
        if (e != null) {
            notifyAll();
        }
        return e;
    }

    @Override
    public synchronized void putLast(E e) throws InterruptedException {
        while (!offerLast(e)) {
            wait();
        }
    }

    @Override
    public synchronized boolean offerLast(E e, long timeout, TimeUnit unit) throws InterruptedException {
        long deadline = System.nanoTime() + unit.toNanos(timeout);
        while (!offerLast(e)) {
            long left = deadline - System.nanoTime();
            if (left <= 0) {
                return false;
            }
            wait(left / 1000000 + 1);
        }
        return true;
    }

    @Override
    public synchronized E takeLast() throws InterruptedException {
        while (queue.isEmpty()) {
            wait();
        }
        return pollLast();
    }

    @Override
    public synchronized E pollLast(long timeout, TimeUnit unit) throws InterruptedException {
        long deadline = System.nanoTime() + unit.toNanos(timeout);
        while (queue.isEmpty()) {
            long left = deadline - System.nanoTime();
            if (left <= 0) {
                return null;
            }
            wait(left / 1000000 + 1);
        }
        return pollLast();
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
    public synchronized boolean removeLastOccurrence(Object o) {
        boolean removed = queue.removeLastOccurrence(o);
        notifyAll();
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
    public synchronized void clear() {
        queue.clear();
        notifyAll();
    }

    @Override
    public void put(E e) throws InterruptedException {
        putLast(e);
    }

    @Override
    public boolean offer(E e, long timeout, TimeUnit unit) throws InterruptedException {
        return offerLast(e, timeout, unit);
    }

    @Override
    public E take() throws InterruptedException {
        return takeFirst();
    }

    @Override
    public E poll(long timeout, TimeUnit unit) throws InterruptedException {
        return pollFirst(timeout, unit);
    }

    @Override
    public int remainingCapacity() {
        return capacity - size();
    }

    @Override
    public int drainTo(Collection<? super E> c) {
        return drainTo(c, Integer.MAX_VALUE);
    }

    @Override
    public int drainTo(Collection<? super E> c, int maxElements) {
        int n = 0;
        while (n < maxElements && !isEmpty()) {
            c.add(poll());
            n++;
        }
        return n;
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
                LinkedBlockingDeque.this.remove(last);
            }
        };
    }
}
