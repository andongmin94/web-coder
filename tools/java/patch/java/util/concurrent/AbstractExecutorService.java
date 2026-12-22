package java.util.concurrent;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

public abstract class AbstractExecutorService implements ExecutorService {
    public AbstractExecutorService() {
    }

    protected <T> RunnableFuture<T> newTaskFor(Runnable runnable, T value) {
        return new FutureTask<>(runnable, value);
    }

    protected <T> RunnableFuture<T> newTaskFor(Callable<T> callable) {
        return new FutureTask<>(callable);
    }

    private <T> Future<T> start(RunnableFuture<T> task) {
        execute(task);
        return task;
    }

    @Override
    public Future<?> submit(Runnable task) {
        return start(newTaskFor(task, null));
    }

    @Override
    public <T> Future<T> submit(Runnable task, T result) {
        return start(newTaskFor(task, result));
    }

    @Override
    public <T> Future<T> submit(Callable<T> task) {
        return start(newTaskFor(task));
    }

    @Override
    public <T> List<Future<T>> invokeAll(Collection<? extends Callable<T>> tasks) throws InterruptedException {
        return invokeAll(tasks, Long.MAX_VALUE, TimeUnit.NANOSECONDS);
    }

    @Override
    public <T> List<Future<T>> invokeAll(Collection<? extends Callable<T>> tasks, long timeout, TimeUnit unit)
            throws InterruptedException {
        long start = System.nanoTime();
        long nanos = unit.toNanos(timeout);
        List<Future<T>> futures = new ArrayList<>();
        for (Callable<T> task : tasks) {
            futures.add(submit(task));
        }
        for (Future<T> future : futures) {
            try {
                if (nanos == Long.MAX_VALUE) {
                    future.get();
                } else {
                    future.get(nanos - (System.nanoTime() - start), TimeUnit.NANOSECONDS);
                }
            } catch (TimeoutException e) {
                future.cancel(true);
            } catch (ExecutionException | CancellationException e) {
                // 결과를 꺼낼 때 다시 알립니다.
            }
        }
        return futures;
    }

    @Override
    public <T> T invokeAny(Collection<? extends Callable<T>> tasks) throws InterruptedException, ExecutionException {
        try {
            return invokeAny(tasks, Long.MAX_VALUE, TimeUnit.NANOSECONDS);
        } catch (TimeoutException e) {
            throw new Error(e);
        }
    }

    @Override
    public <T> T invokeAny(Collection<? extends Callable<T>> tasks, long timeout, TimeUnit unit)
            throws InterruptedException, ExecutionException, TimeoutException {
        if (tasks.isEmpty()) {
            throw new IllegalArgumentException();
        }
        ExecutorCompletionService<T> service = new ExecutorCompletionService<>(this);
        List<Future<T>> futures = new ArrayList<>();
        for (Callable<T> task : tasks) {
            futures.add(service.submit(task));
        }
        ExecutionException failure = null;
        try {
            for (int i = 0; i < futures.size(); i++) {
                Future<T> future = timeout == Long.MAX_VALUE ? service.take() : service.poll(timeout, unit);
                if (future == null) {
                    throw new TimeoutException();
                }
                try {
                    return future.get();
                } catch (ExecutionException e) {
                    failure = e;
                }
            }
            throw failure;
        } finally {
            for (Future<T> future : futures) {
                future.cancel(true);
            }
        }
    }
}
