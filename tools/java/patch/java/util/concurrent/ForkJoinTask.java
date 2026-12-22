package java.util.concurrent;

import java.io.Serializable;
import java.util.Collection;

/** 나눈 작업은 join할 때 그 자리에서 실행합니다. (스레드는 어차피 한 번에 하나만 실행되므로) */
public abstract class ForkJoinTask<V> implements Future<V>, Serializable {
    private boolean started;
    private boolean done;
    private boolean cancelled;
    private Throwable exception;
    private Thread runner;

    public ForkJoinTask() {
    }

    public abstract V getRawResult();

    protected abstract void setRawResult(V value);

    protected abstract boolean exec();

    /** 아직 시작하지 않았으면 실행하고, 다른 스레드가 실행 중이면 기다립니다. */
    final void runTask() {
        if (!started) {
            started = true;
            runner = Thread.currentThread();
            try {
                exec();
            } catch (Throwable t) {
                exception = t;
            }
            runner = null;
            finish();
        } else if (!done && runner != Thread.currentThread()) {
            await(0);
        }
    }

    private synchronized void finish() {
        done = true;
        notifyAll();
    }

    private synchronized boolean await(long deadline) {
        while (!done) {
            try {
                if (deadline == 0) {
                    wait();
                } else {
                    long left = deadline - System.nanoTime();
                    if (left <= 0) {
                        return false;
                    }
                    wait(left / 1000000 + 1);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return true;
    }

    private void report() {
        if (cancelled) {
            throw new CancellationException();
        }
        if (exception instanceof RuntimeException) {
            throw (RuntimeException) exception;
        }
        if (exception instanceof Error) {
            throw (Error) exception;
        }
        if (exception != null) {
            throw new RuntimeException(exception);
        }
    }

    public final ForkJoinTask<V> fork() {
        ForkJoinPool.forked(this);
        return this;
    }

    public final V join() {
        runTask();
        report();
        return getRawResult();
    }

    public final V invoke() {
        return join();
    }

    @Override
    public final V get() throws InterruptedException, ExecutionException {
        runTask();
        if (cancelled) {
            throw new CancellationException();
        }
        if (exception != null) {
            throw new ExecutionException(exception);
        }
        return getRawResult();
    }

    @Override
    public final V get(long timeout, TimeUnit unit) throws InterruptedException, ExecutionException, TimeoutException {
        if (started && !done && !await(System.nanoTime() + unit.toNanos(timeout))) {
            throw new TimeoutException();
        }
        return get();
    }

    public static void invokeAll(ForkJoinTask<?> t1, ForkJoinTask<?> t2) {
        t1.join();
        t2.join();
    }

    public static void invokeAll(ForkJoinTask<?>... tasks) {
        for (ForkJoinTask<?> task : tasks) {
            task.join();
        }
    }

    public static <T extends ForkJoinTask<?>> Collection<T> invokeAll(Collection<T> tasks) {
        for (T task : tasks) {
            task.join();
        }
        return tasks;
    }

    @Override
    public boolean cancel(boolean mayInterruptIfRunning) {
        if (!done) {
            started = true;
            cancelled = true;
            finish();
        }
        return cancelled;
    }

    @Override
    public final boolean isDone() {
        return done;
    }

    @Override
    public final boolean isCancelled() {
        return cancelled;
    }

    public final boolean isCompletedAbnormally() {
        return cancelled || exception != null;
    }

    public final boolean isCompletedNormally() {
        return done && !isCompletedAbnormally();
    }

    public final Throwable getException() {
        return cancelled ? new CancellationException() : exception;
    }

    public void completeExceptionally(Throwable ex) {
        started = true;
        exception = ex;
        finish();
    }

    public void complete(V value) {
        started = true;
        setRawResult(value);
        finish();
    }

    public final void quietlyJoin() {
        runTask();
    }

    public final void quietlyInvoke() {
        runTask();
    }

    public boolean tryUnfork() {
        return !started;
    }

    public void reinitialize() {
        started = false;
        done = false;
        cancelled = false;
        exception = null;
    }

    public static ForkJoinPool getPool() {
        return ForkJoinPool.current;
    }

    public static boolean inForkJoinPool() {
        return ForkJoinPool.current != null;
    }

    public static void helpQuiesce() {
        ForkJoinPool.runForked();
    }

    public static int getQueuedTaskCount() {
        return 0;
    }

    public static int getSurplusQueuedTaskCount() {
        return 0;
    }

    private static class Adapted<T> extends ForkJoinTask<T> {
        private final Callable<? extends T> callable;
        private T result;

        Adapted(Callable<? extends T> callable) {
            this.callable = callable;
        }

        @Override
        public T getRawResult() {
            return result;
        }

        @Override
        protected void setRawResult(T value) {
            result = value;
        }

        @Override
        protected boolean exec() {
            try {
                result = callable.call();
                return true;
            } catch (RuntimeException e) {
                throw e;
            } catch (Exception e) {
                throw new RuntimeException(e);
            }
        }
    }

    public static ForkJoinTask<?> adapt(Runnable runnable) {
        return new Adapted<>(Executors.callable(runnable));
    }

    public static <T> ForkJoinTask<T> adapt(Runnable runnable, T result) {
        return new Adapted<>(Executors.callable(runnable, result));
    }

    public static <T> ForkJoinTask<T> adapt(Callable<? extends T> callable) {
        return new Adapted<>(callable);
    }
}
