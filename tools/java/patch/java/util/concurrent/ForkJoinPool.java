package java.util.concurrent;

import java.util.ArrayDeque;
import java.util.Collections;
import java.util.List;

public class ForkJoinPool extends AbstractExecutorService {
    private static final ForkJoinPool COMMON = new ForkJoinPool(3);
    private static int poolNumber;
    /** fork만 하고 아직 실행하지 않은 작업 */
    private static final ArrayDeque<ForkJoinTask<?>> FORKED = new ArrayDeque<>();
    static ForkJoinPool current;

    private final int parallelism;
    private final int number;
    private int threadNumber;
    private int running;
    private boolean shutdown;

    public ForkJoinPool() {
        this(Runtime.getRuntime().availableProcessors());
    }

    public ForkJoinPool(int parallelism) {
        if (parallelism <= 0) {
            throw new IllegalArgumentException();
        }
        this.parallelism = parallelism;
        number = poolNumber++;
    }

    public static ForkJoinPool commonPool() {
        return COMMON;
    }

    public static int getCommonPoolParallelism() {
        return COMMON.parallelism;
    }

    static void forked(ForkJoinTask<?> task) {
        // join한 작업이 쌓이지 않게 앞뒤에서 끝난 것을 버립니다.
        while (!FORKED.isEmpty() && FORKED.peekLast().isDone()) {
            FORKED.pollLast();
        }
        FORKED.addLast(task);
        if (current == null) {
            COMMON.execute(ForkJoinPool::runForked);
        }
    }

    /** 아무도 join하지 않은 작업까지 실행합니다. */
    static void runForked() {
        ForkJoinTask<?> task;
        while ((task = FORKED.pollLast()) != null) {
            if (task.tryUnfork()) {
                task.quietlyInvoke();
            }
        }
    }

    private void run(ForkJoinTask<?> task) {
        ForkJoinPool outer = current;
        current = this;
        try {
            task.quietlyInvoke();
            runForked();
        } finally {
            current = outer;
        }
    }

    public <T> T invoke(ForkJoinTask<T> task) {
        run(task);
        return task.join();
    }

    private <T> ForkJoinTask<T> start(ForkJoinTask<T> task) {
        if (shutdown) {
            throw new RejectedExecutionException();
        }
        running++;
        String name = (this == COMMON ? "ForkJoinPool.commonPool" : "ForkJoinPool-" + number) + "-worker-"
                + (threadNumber++ % parallelism + 1);
        Thread thread = new Thread(() -> {
            try {
                run(task);
            } finally {
                synchronized (this) {
                    running--;
                    notifyAll();
                }
            }
        }, name);
        thread.setDaemon(true);
        thread.start();
        return task;
    }

    public void execute(ForkJoinTask<?> task) {
        start(task);
    }

    @Override
    public void execute(Runnable task) {
        start(ForkJoinTask.adapt(task));
    }

    public <T> ForkJoinTask<T> submit(ForkJoinTask<T> task) {
        return start(task);
    }

    @Override
    public <T> ForkJoinTask<T> submit(Callable<T> task) {
        return start(ForkJoinTask.adapt(task));
    }

    @Override
    public <T> ForkJoinTask<T> submit(Runnable task, T result) {
        return start(ForkJoinTask.adapt(task, result));
    }

    @Override
    public ForkJoinTask<?> submit(Runnable task) {
        return start(ForkJoinTask.adapt(task));
    }

    public int getParallelism() {
        return parallelism;
    }

    public int getPoolSize() {
        return Math.min(running, parallelism);
    }

    public int getActiveThreadCount() {
        return running;
    }

    @Override
    public void shutdown() {
        shutdown |= this != COMMON;
    }

    @Override
    public List<Runnable> shutdownNow() {
        shutdown();
        return Collections.emptyList();
    }

    @Override
    public boolean isShutdown() {
        return shutdown;
    }

    @Override
    public boolean isTerminated() {
        return shutdown && running == 0;
    }

    @Override
    public boolean awaitTermination(long timeout, TimeUnit unit) throws InterruptedException {
        boolean quiet = awaitQuiescence(timeout, unit);
        return quiet && shutdown;
    }

    public synchronized boolean awaitQuiescence(long timeout, TimeUnit unit) {
        long start = System.nanoTime();
        long nanos = unit.toNanos(timeout);
        while (running > 0) {
            long left = nanos - (System.nanoTime() - start);
            if (left <= 0) {
                return false;
            }
            try {
                wait(Math.min(left / 1000000 + 1, Integer.MAX_VALUE));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return true;
    }
}
