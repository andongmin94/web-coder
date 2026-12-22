package java.util.concurrent;

import java.util.AbstractQueue;
import java.util.Collection;
import java.util.Iterator;
import java.util.PriorityQueue;

public class DelayQueue<E extends Delayed> extends AbstractQueue<E> implements BlockingQueue<E> {
    private final PriorityQueue<E> queue = new PriorityQueue<>();

    public DelayQueue() {
    }

    public DelayQueue(Collection<? extends E> c) {
        addAll(c);
    }

    @Override
    public synchronized boolean offer(E e) {
        queue.offer(e);
        notifyAll();
        return true;
    }

    @Override
    public void put(E e) {
        offer(e);
    }

    @Override
    public boolean offer(E e, long timeout, TimeUnit unit) {
        return offer(e);
    }

    @Override
    public synchronized E poll() {
        E first = queue.peek();
        return first == null || first.getDelay(TimeUnit.NANOSECONDS) > 0 ? null : queue.poll();
    }

    @Override
    public E take() throws InterruptedException {
        return await(Long.MAX_VALUE);
    }

    @Override
    public E poll(long timeout, TimeUnit unit) throws InterruptedException {
        return await(unit.toNanos(timeout));
    }

    private synchronized E await(long nanos) throws InterruptedException {
        long start = System.nanoTime();
        while (true) {
            E first = queue.peek();
            long delay = first == null ? Long.MAX_VALUE : first.getDelay(TimeUnit.NANOSECONDS);
            if (delay <= 0) {
                return queue.poll();
            }
            long left = nanos == Long.MAX_VALUE ? nanos : nanos - (System.nanoTime() - start);
            if (left <= 0) {
                return null;
            }
            left = Math.min(left, delay);
            if (left == Long.MAX_VALUE) {
                wait();
            } else {
                wait(Math.min(left / 1000000 + 1, Integer.MAX_VALUE));
            }
        }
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
    public int drainTo(Collection<? super E> c) {
        return drainTo(c, Integer.MAX_VALUE);
    }

    @Override
    public int drainTo(Collection<? super E> c, int maxElements) {
        int n = 0;
        E e;
        while (n < maxElements && (e = poll()) != null) {
            c.add(e);
            n++;
        }
        return n;
    }

    @Override
    public synchronized void clear() {
        queue.clear();
    }

    @Override
    public int remainingCapacity() {
        return Integer.MAX_VALUE;
    }

    @Override
    public synchronized boolean remove(Object o) {
        return queue.remove(o);
    }

    @Override
    public Iterator<E> iterator() {
        return queue.iterator();
    }
}
