package java.util.concurrent;

import java.io.Serializable;
import java.util.AbstractQueue;
import java.util.Collection;
import java.util.Collections;
import java.util.Iterator;

/** 받는 쪽이 기다리고 있을 때만 넣을 수 있는 큐 */
public class SynchronousQueue<E> extends AbstractQueue<E> implements BlockingQueue<E>, Serializable {
    private E item;
    private int takers;

    public SynchronousQueue() {
    }

    public SynchronousQueue(boolean fair) {
    }

    @Override
    public synchronized boolean offer(E e) {
        if (e == null) {
            throw new NullPointerException();
        }
        if (takers == 0 || item != null) {
            return false;
        }
        item = e;
        takers--;
        notifyAll();
        return true;
    }

    @Override
    public synchronized void put(E e) throws InterruptedException {
        while (!offer(e)) {
            wait();
        }
    }

    @Override
    public synchronized boolean offer(E e, long timeout, TimeUnit unit) throws InterruptedException {
        long deadline = System.nanoTime() + unit.toNanos(timeout);
        while (!offer(e)) {
            long left = deadline - System.nanoTime();
            if (left <= 0) {
                return false;
            }
            wait(left / 1000000 + 1);
        }
        return true;
    }

    private synchronized E receive(long deadline) throws InterruptedException {
        takers++;
        notifyAll();
        boolean received = false;
        try {
            while (item == null) {
                if (deadline == 0) {
                    wait();
                } else {
                    long left = deadline - System.nanoTime();
                    if (left <= 0) {
                        return null;
                    }
                    wait(left / 1000000 + 1);
                }
            }
            E e = item;
            item = null;
            received = true;
            notifyAll();
            return e;
        } finally {
            // 넣은 쪽이 이미 하나 뺐으므로, 못 받았을 때만 줄입니다.
            if (!received) {
                takers--;
            }
        }
    }

    @Override
    public E take() throws InterruptedException {
        return receive(0);
    }

    @Override
    public E poll(long timeout, TimeUnit unit) throws InterruptedException {
        return receive(System.nanoTime() + unit.toNanos(timeout));
    }

    @Override
    public E poll() {
        return null;
    }

    @Override
    public E peek() {
        return null;
    }

    @Override
    public int size() {
        return 0;
    }

    @Override
    public int remainingCapacity() {
        return 0;
    }

    @Override
    public Iterator<E> iterator() {
        return Collections.emptyIterator();
    }

    @Override
    public int drainTo(Collection<? super E> c) {
        return 0;
    }

    @Override
    public int drainTo(Collection<? super E> c, int maxElements) {
        return 0;
    }
}
