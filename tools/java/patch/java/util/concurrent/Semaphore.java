package java.util.concurrent;

import java.io.Serializable;
import java.util.ArrayDeque;

public class Semaphore implements Serializable {
    private final boolean fair;
    private int permits;
    private final ArrayDeque<Object> queue = new ArrayDeque<>();

    public Semaphore(int permits) {
        this(permits, false);
    }

    public Semaphore(int permits, boolean fair) {
        this.permits = permits;
        this.fair = fair;
    }

    public void acquire() throws InterruptedException {
        acquire(1);
    }

    public void acquire(int permits) throws InterruptedException {
        doAcquire(permits, 0);
    }

    public void acquireUninterruptibly() {
        acquireUninterruptibly(1);
    }

    public void acquireUninterruptibly(int permits) {
        boolean interrupted = false;
        while (true) {
            try {
                doAcquire(permits, 0);
                break;
            } catch (InterruptedException e) {
                interrupted = true;
            }
        }
        if (interrupted) {
            Thread.currentThread().interrupt();
        }
    }

    public boolean tryAcquire() {
        return tryAcquire(1);
    }

    public boolean tryAcquire(int permits) {
        check(permits);
        if (this.permits < permits) {
            return false;
        }
        this.permits -= permits;
        return true;
    }

    public boolean tryAcquire(long timeout, TimeUnit unit) throws InterruptedException {
        return tryAcquire(1, timeout, unit);
    }

    public boolean tryAcquire(int permits, long timeout, TimeUnit unit) throws InterruptedException {
        return doAcquire(permits, System.nanoTime() + unit.toNanos(timeout));
    }

    private synchronized boolean doAcquire(int permits, long deadline) throws InterruptedException {
        check(permits);
        if (queue.isEmpty() && tryAcquire(permits)) {
            return true;
        }
        Object ticket = new Object();
        queue.add(ticket);
        try {
            while (queue.peek() != ticket || !tryAcquire(permits)) {
                if (deadline == 0) {
                    wait();
                } else {
                    long left = deadline - System.nanoTime();
                    if (left <= 0) {
                        return false;
                    }
                    wait(left / 1000000 + 1);
                }
            }
            return true;
        } finally {
            queue.remove(ticket);
            notifyAll();
        }
    }

    private static void check(int permits) {
        if (permits < 0) {
            throw new IllegalArgumentException();
        }
    }

    public void release() {
        release(1);
    }

    public synchronized void release(int permits) {
        check(permits);
        this.permits += permits;
        notifyAll();
    }

    public int availablePermits() {
        return permits;
    }

    public int drainPermits() {
        int all = permits;
        permits = 0;
        return all;
    }

    protected void reducePermits(int reduction) {
        check(reduction);
        permits -= reduction;
    }

    public boolean isFair() {
        return fair;
    }

    public final boolean hasQueuedThreads() {
        return !queue.isEmpty();
    }

    public final int getQueueLength() {
        return queue.size();
    }

    @Override
    public String toString() {
        return super.toString() + "[Permits = " + permits + "]";
    }
}
