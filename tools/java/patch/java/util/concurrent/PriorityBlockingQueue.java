package java.util.concurrent;

import java.io.Serializable;
import java.util.AbstractQueue;
import java.util.Collection;
import java.util.Comparator;
import java.util.Iterator;
import java.util.NoSuchElementException;
import java.util.PriorityQueue;

public class PriorityBlockingQueue<E> extends AbstractQueue<E> implements BlockingQueue<E>, Serializable {
    private final PriorityQueue<E> queue;

    public PriorityBlockingQueue() {
        this(11, null);
    }

    public PriorityBlockingQueue(int initialCapacity) {
        this(initialCapacity, null);
    }

    public PriorityBlockingQueue(int initialCapacity, Comparator<? super E> comparator) {
        queue = new PriorityQueue<>(initialCapacity, comparator);
    }

    public PriorityBlockingQueue(Collection<? extends E> c) {
        queue = new PriorityQueue<>(c);
    }

    public Comparator<? super E> comparator() {
        return queue.comparator();
    }

    private void check(Object e) {
        if (e == null) {
            throw new NullPointerException();
        }
    }

    @Override
    public synchronized boolean offer(E e) {
        check(e);
        queue.add(e);
        notifyAll();
        return true;
    }

    @Override
    public synchronized void put(E e) {
        check(e);
        offer(e);
    }

    @Override
    public synchronized boolean offer(E e, long timeout, TimeUnit unit) {
        check(e);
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
        return Integer.MAX_VALUE;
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
                PriorityBlockingQueue.this.remove(items[next - 1]);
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
