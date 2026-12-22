package java.util.concurrent.locks;

import java.util.HashSet;
import java.util.Set;

public class LockSupport {
    private static final Object LOCK = new Object();
    private static final Set<Thread> PERMITS = new HashSet<>();

    private LockSupport() {
    }

    public static void unpark(Thread thread) {
        if (thread == null) {
            return;
        }
        synchronized (LOCK) {
            PERMITS.add(thread);
            LOCK.notifyAll();
        }
    }

    public static void park() {
        doPark(0);
    }

    public static void park(Object blocker) {
        doPark(0);
    }

    public static void parkNanos(long nanos) {
        if (nanos > 0) {
            doPark(System.nanoTime() + nanos);
        }
    }

    public static void parkNanos(Object blocker, long nanos) {
        parkNanos(nanos);
    }

    public static void parkUntil(long deadline) {
        parkNanos((deadline - System.currentTimeMillis()) * 1000000);
    }

    public static void parkUntil(Object blocker, long deadline) {
        parkUntil(deadline);
    }

    private static void doPark(long deadline) {
        Thread current = Thread.currentThread();
        synchronized (LOCK) {
            try {
                while (!PERMITS.remove(current) && !current.isInterrupted()) {
                    if (deadline == 0) {
                        LOCK.wait();
                    } else {
                        long left = deadline - System.nanoTime();
                        if (left <= 0) {
                            return;
                        }
                        LOCK.wait(left / 1000000 + 1);
                    }
                }
            } catch (InterruptedException e) {
                current.interrupt();
            }
        }
    }
}
