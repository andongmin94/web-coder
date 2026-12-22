package java.util.concurrent;

import java.io.Serializable;
import java.util.AbstractQueue;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Iterator;
import java.util.NoSuchElementException;

public class LinkedBlockingQueue<E> extends AbstractQueue<E> implements BlockingQueue<E>, Serializable {
    private final ArrayDeque<E> queue = new ArrayDeque<>();
    private final int capacity;

    public LinkedBlockingQueue() {
        this(Integer.MAX_VALUE);
    }

    public LinkedBlockingQueue(int capacity) {
        if (capacity <= 0) {
            throw new IllegalArgumentException();
        }
        this.capacity = capacity;
    }

    public LinkedBlockingQueue(Collection<? extends E> c) {
        this(Integer.MAX_VALUE);
        addAll(c);
    }

    private void check(Object e) {
        if (e == null) {
            throw new NullPointerException();
        }
    }

    @Override
    public synchronized boolean offer(E e) {
        check(e);
        if (size() >= capacity) {
            return false;
        }
        queue.add(e);
        notifyAll();
        return true;
    }

    @Override
    public synchronized void put(E e) throws InterruptedException {
        check(e);
        while (size() >= capacity) {
            wait();
        }
        offer(e);
    }

    @Override
    public synchronized boolean offer(E e, long timeout, TimeUnit unit) throws InterruptedException {
        check(e);
        long deadline = System.nanoTime() + unit.toNanos(timeout);
        while (size() >= capacity) {
            long left = deadline - System.nanoTime();
            if (left <= 0) {
                return false;
            }
            wait(left / 1000000 + 1);
        }
        return offer(e);
    }

    @Override
    public synchronized E poll() {
        E e = queue.poll();
        if (e != null) {
            notifyAll();
        }
        return e;
    }

    @Override
    public synchronized E take() throws InterruptedException {
        while (queue.isEmpty()) {
            wait();
        }
        return poll();
    }

    @Override
    public synchronized E poll(long timeout, TimeUnit unit) throws InterruptedException {
        long deadline = System.nanoTime() + unit.toNanos(timeout);
        while (queue.isEmpty()) {
            long left = deadline - System.nanoTime();
            if (left <= 0) {
                return null;
            }
            wait(left / 1000000 + 1);
        }
        return poll();
    }

    @Override
    public E peek() {
        return queue.peek();
    }

    @Override
    public int size() {
        return queue.size();
    }

    @Override
    public int remainingCapacity() {
        return capacity - size();
    }

    @Override
    public boolean contains(Object o) {
        return queue.contains(o);
    }

    @Override
    public synchronized boolean remove(Object o) {
        boolean removed = queue.remove(o);
        notifyAll();
        return removed;
    }

    @Override
    public synchronized void clear() {
        queue.clear();
        notifyAll();
    }

    @Override
    public int drainTo(Collection<? super E> c) {
        return drainTo(c, Integer.MAX_VALUE);
    }

    @Override
    public int drainTo(Collection<? super E> c, int maxElements) {
        int n = 0;
        while (n < maxElements && !queue.isEmpty()) {
            c.add(poll());
            n++;
        }
        return n;
    }

    /** 도는 동안 바뀌어도 예외가 나지 않게 복사본을 돕니다. */
    @Override
    @SuppressWarnings("unchecked")
    public Iterator<E> iterator() {
        Object[] items = queue.toArray();
        return new Iterator<E>() {
            private int next;

            @Override
            public boolean hasNext() {
                return next < items.length;
            }

            @Override
            public E next() {
                if (next >= items.length) {
                    throw new NoSuchElementException();
                }
                return (E) items[next++];
            }

            @Override
            public void remove() {
                LinkedBlockingQueue.this.remove(items[next - 1]);
            }
        };
    }

    @Override
    public Object[] toArray() {
        return queue.toArray();
    }

    @Override
    public <T> T[] toArray(T[] a) {
        return queue.toArray(a);
    }
}
