package java.util.concurrent.locks;

import java.io.Serializable;
import java.util.ArrayDeque;
import java.util.Date;
import java.util.concurrent.TimeUnit;

/** 스레드는 기다릴 때만 바뀌므로(TeaVM), 잠금이 비어 있으면 동기화 없이 바로 가집니다. */
public class ReentrantLock implements Lock, Serializable {
    private final boolean fair;
    private Thread owner;
    private int holds;
    private int waiting;

    public ReentrantLock() {
        this(false);
    }

    public ReentrantLock(boolean fair) {
        this.fair = fair;
    }

    @Override
    public boolean tryLock() {
        Thread current = Thread.currentThread();
        if (owner == null) {
            owner = current;
        } else if (owner != current) {
            return false;
        }
        holds++;
        return true;
    }

    @Override
    public void lock() {
        if (tryLock()) {
            return;
        }
        boolean interrupted = false;
        while (true) {
            try {
                acquire(0);
                break;
            } catch (InterruptedException e) {
                interrupted = true;
            }
        }
        if (interrupted) {
            Thread.currentThread().interrupt();
        }
    }

    @Override
    public void lockInterruptibly() throws InterruptedException {
        if (Thread.interrupted()) {
            throw new InterruptedException();
        }
        if (!tryLock()) {
            acquire(0);
        }
    }

    @Override
    public boolean tryLock(long time, TimeUnit unit) throws InterruptedException {
        if (Thread.interrupted()) {
            throw new InterruptedException();
        }
        return tryLock() || time > 0 && acquire(System.nanoTime() + unit.toNanos(time));
    }

    /** deadline(nanoTime)이 0이면 끝없이 기다립니다. */
    private synchronized boolean acquire(long deadline) throws InterruptedException {
        waiting++;
        try {
            while (!tryLock()) {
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
            waiting--;
        }
    }

    @Override
    public void unlock() {
        if (owner != Thread.currentThread()) {
            throw new IllegalMonitorStateException();
        }
        if (--holds == 0) {
            release();
        }
    }

    private void release() {
        owner = null;
        if (waiting > 0) {
            wake();
        }
    }

    private synchronized void wake() {
        notifyAll();
    }

    @Override
    public Condition newCondition() {
        return new Waiters();
    }

    public int getHoldCount() {
        return isHeldByCurrentThread() ? holds : 0;
    }

    public boolean isHeldByCurrentThread() {
        return owner == Thread.currentThread();
    }

    public boolean isLocked() {
        return owner != null;
    }

    public final boolean isFair() {
        return fair;
    }

    protected Thread getOwner() {
        return owner;
    }

    public final boolean hasQueuedThreads() {
        return waiting > 0;
    }

    public final int getQueueLength() {
        return waiting;
    }

    public boolean hasWaiters(Condition condition) {
        return getWaitQueueLength(condition) > 0;
    }

    public int getWaitQueueLength(Condition condition) {
        return ((Waiters) condition).queue.size();
    }

    @Override
    public String toString() {
        return super.toString() + (owner == null ? "[Unlocked]" : "[Locked by thread " + owner.getName() + "]");
    }

    private static class Node {
        boolean signalled;

        synchronized void signal() {
            signalled = true;
            notifyAll();
        }

        synchronized void await(long deadline) throws InterruptedException {
            while (!signalled) {
                if (deadline == 0) {
                    wait();
                } else {
                    long left = deadline - System.nanoTime();
                    if (left <= 0) {
                        return;
                    }
                    wait(left / 1000000 + 1);
                }
            }
        }
    }

    private class Waiters implements Condition {
        final ArrayDeque<Node> queue = new ArrayDeque<>();

        private void check() {
            if (!isHeldByCurrentThread()) {
                throw new IllegalMonitorStateException();
            }
        }

        private boolean doWait(long deadline) throws InterruptedException {
            check();
            if (Thread.interrupted()) {
                throw new InterruptedException();
            }
            Node node = new Node();
            queue.add(node);
            int saved = holds;
            holds = 0;
            release();
            try {
                node.await(deadline);
            } finally {
                queue.remove(node);
                lock();
                holds = saved;
            }
            return node.signalled;
        }

        @Override
        public void await() throws InterruptedException {
            doWait(0);
        }

        @Override
        public void awaitUninterruptibly() {
            try {
                doWait(0);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }

        @Override
        public long awaitNanos(long nanosTimeout) throws InterruptedException {
            long deadline = System.nanoTime() + nanosTimeout;
            doWait(deadline);
            return deadline - System.nanoTime();
        }

        @Override
        public boolean await(long time, TimeUnit unit) throws InterruptedException {
            return doWait(System.nanoTime() + unit.toNanos(time));
        }

        @Override
        public boolean awaitUntil(Date deadline) throws InterruptedException {
            return await(deadline.getTime() - System.currentTimeMillis(), TimeUnit.MILLISECONDS);
        }

        @Override
        public void signal() {
            check();
            Node node = queue.poll();
            if (node != null) {
                node.signal();
            }
        }

        @Override
        public void signalAll() {
            check();
            while (!queue.isEmpty()) {
                queue.poll().signal();
            }
        }
    }
}
