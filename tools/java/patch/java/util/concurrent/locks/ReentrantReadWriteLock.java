package java.util.concurrent.locks;

import java.io.Serializable;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

public class ReentrantReadWriteLock implements ReadWriteLock, Serializable {
    private final boolean fair;
    private final ReadLock reader = new ReadLock(this);
    private final WriteLock writer = new WriteLock(this);
    /** 읽기 잠금을 가진 스레드와 횟수 */
    private final Map<Thread, Integer> readers = new HashMap<>();
    private Thread owner;
    private int holds;

    public ReentrantReadWriteLock() {
        this(false);
    }

    public ReentrantReadWriteLock(boolean fair) {
        this.fair = fair;
    }

    @Override
    public ReadLock readLock() {
        return reader;
    }

    @Override
    public WriteLock writeLock() {
        return writer;
    }

    public final boolean isFair() {
        return fair;
    }

    public int getReadLockCount() {
        int sum = 0;
        for (int n : readers.values()) {
            sum += n;
        }
        return sum;
    }

    public boolean isWriteLocked() {
        return owner != null;
    }

    public boolean isWriteLockedByCurrentThread() {
        return owner == Thread.currentThread();
    }

    public int getWriteHoldCount() {
        return isWriteLockedByCurrentThread() ? holds : 0;
    }

    public int getReadHoldCount() {
        return readers.getOrDefault(Thread.currentThread(), 0);
    }

    private boolean tryAcquire(boolean write) {
        Thread current = Thread.currentThread();
        if (owner != null && owner != current) {
            return false;
        }
        if (!write) {
            readers.merge(current, 1, Integer::sum);
            return true;
        }
        if (owner == null && !readers.isEmpty()) {
            return false;
        }
        owner = current;
        holds++;
        return true;
    }

    private synchronized boolean acquire(boolean write, long deadline) throws InterruptedException {
        while (!tryAcquire(write)) {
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
    }

    private void acquireUninterruptibly(boolean write) {
        boolean interrupted = false;
        while (true) {
            try {
                acquire(write, 0);
                break;
            } catch (InterruptedException e) {
                interrupted = true;
            }
        }
        if (interrupted) {
            Thread.currentThread().interrupt();
        }
    }

    private synchronized void release(boolean write) {
        Thread current = Thread.currentThread();
        if (write) {
            if (owner != current) {
                throw new IllegalMonitorStateException();
            }
            if (--holds == 0) {
                owner = null;
            }
        } else {
            Integer count = readers.get(current);
            if (count == null) {
                throw new IllegalMonitorStateException("attempt to unlock read lock, not locked by current thread");
            }
            if (count == 1) {
                readers.remove(current);
            } else {
                readers.put(current, count - 1);
            }
        }
        notifyAll();
    }

    public static class ReadLock implements Lock, Serializable {
        private final ReentrantReadWriteLock parent;

        protected ReadLock(ReentrantReadWriteLock lock) {
            parent = lock;
        }

        @Override
        public void lock() {
            if (!parent.tryAcquire(false)) {
                parent.acquireUninterruptibly(false);
            }
        }

        @Override
        public void lockInterruptibly() throws InterruptedException {
            parent.acquire(false, 0);
        }

        @Override
        public boolean tryLock() {
            return parent.tryAcquire(false);
        }

        @Override
        public boolean tryLock(long time, TimeUnit unit) throws InterruptedException {
            return parent.acquire(false, System.nanoTime() + unit.toNanos(time));
        }

        @Override
        public void unlock() {
            parent.release(false);
        }

        @Override
        public Condition newCondition() {
            throw new UnsupportedOperationException();
        }
    }

    public static class WriteLock implements Lock, Serializable {
        private final ReentrantReadWriteLock parent;

        protected WriteLock(ReentrantReadWriteLock lock) {
            parent = lock;
        }

        @Override
        public void lock() {
            if (!parent.tryAcquire(true)) {
                parent.acquireUninterruptibly(true);
            }
        }

        @Override
        public void lockInterruptibly() throws InterruptedException {
            parent.acquire(true, 0);
        }

        @Override
        public boolean tryLock() {
            return parent.tryAcquire(true);
        }

        @Override
        public boolean tryLock(long time, TimeUnit unit) throws InterruptedException {
            return parent.acquire(true, System.nanoTime() + unit.toNanos(time));
        }

        @Override
        public void unlock() {
            parent.release(true);
        }

        /** 로컬 실행기에서는 쓰기 잠금의 Condition을 지원하지 않습니다. */
        @Override
        public Condition newCondition() {
            throw new UnsupportedOperationException();
        }

        public boolean isHeldByCurrentThread() {
            return parent.isWriteLockedByCurrentThread();
        }

        public int getHoldCount() {
            return parent.getWriteHoldCount();
        }
    }
}
