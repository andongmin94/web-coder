package java.util.concurrent;

import java.util.AbstractQueue;
import java.util.Collection;
import java.util.Iterator;

public class ScheduledThreadPoolExecutor extends ThreadPoolExecutor implements ScheduledExecutorService {
    private static long sequencer;

    public ScheduledThreadPoolExecutor(int corePoolSize) {
        this(corePoolSize, Executors.defaultThreadFactory());
    }

    public ScheduledThreadPoolExecutor(int corePoolSize, ThreadFactory threadFactory) {
        super(Math.max(1, corePoolSize), Integer.MAX_VALUE, 0, TimeUnit.NANOSECONDS, new WorkQueue(), threadFactory);
    }

    /** 시간이 된 작업부터 내주는 큐 */
    private static class WorkQueue extends AbstractQueue<Runnable> implements BlockingQueue<Runnable> {
        private final DelayQueue<Task<?>> queue = new DelayQueue<>();

        @Override
        public boolean offer(Runnable task) {
            return queue.offer((Task<?>) task);
        }

        @Override
        public void put(Runnable task) {
            offer(task);
        }

        @Override
        public boolean offer(Runnable task, long timeout, TimeUnit unit) {
            return offer(task);
        }

        @Override
        public Runnable poll() {
            return queue.poll();
        }

        @Override
        public Runnable take() throws InterruptedException {
            return queue.take();
        }

        @Override
        public Runnable poll(long timeout, TimeUnit unit) throws InterruptedException {
            return queue.poll(timeout, unit);
        }

        @Override
        public Runnable peek() {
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
        public boolean remove(Object o) {
            return queue.remove(o);
        }

        @Override
        public int drainTo(Collection<? super Runnable> c) {
            int n = queue.size();
            for (Task<?> task : queue) {
                c.add(task);
            }
            queue.clear();
            return n;
        }

        @Override
        public int drainTo(Collection<? super Runnable> c, int maxElements) {
            return queue.drainTo(c, maxElements);
        }

        @Override
        @SuppressWarnings({ "unchecked", "rawtypes" })
        public Iterator<Runnable> iterator() {
            return (Iterator) queue.iterator();
        }
    }

    private class Task<V> extends FutureTask<V> implements RunnableScheduledFuture<V> {
        private final long sequence = sequencer++;
        /** 0: 한 번만, 양수: 고정 간격, 음수: 끝난 뒤부터의 간격 */
        private final long period;
        private long time;

        Task(Callable<V> callable, long delay, long period) {
            super(callable);
            this.period = period;
            time = System.nanoTime() + delay;
        }

        @Override
        public long getDelay(TimeUnit unit) {
            return unit.convert(time - System.nanoTime(), TimeUnit.NANOSECONDS);
        }

        @Override
        public int compareTo(Delayed other) {
            Task<?> task = (Task<?>) other;
            return time != task.time ? Long.compare(time, task.time) : Long.compare(sequence, task.sequence);
        }

        @Override
        public boolean isPeriodic() {
            return period != 0;
        }

        @Override
        public boolean cancel(boolean mayInterruptIfRunning) {
            boolean cancelled = super.cancel(mayInterruptIfRunning);
            ScheduledThreadPoolExecutor.super.getQueue().remove(this);
            return cancelled;
        }

        @Override
        public void run() {
            if (period == 0) {
                super.run();
            } else if (!isShutdown() && runAndReset() && !isShutdown()) {
                time = period > 0 ? time + period : System.nanoTime() - period;
                getQueue().add(this);
            }
        }
    }

    private <V> Task<V> start(Task<V> task) {
        if (isShutdown()) {
            getRejectedExecutionHandler().rejectedExecution(task, this);
        } else {
            getQueue().add(task);
            prestartCoreThread();
        }
        return task;
    }

    @Override
    public ScheduledFuture<?> schedule(Runnable command, long delay, TimeUnit unit) {
        return start(new Task<>(Executors.callable(command), unit.toNanos(delay), 0));
    }

    @Override
    public <V> ScheduledFuture<V> schedule(Callable<V> callable, long delay, TimeUnit unit) {
        return start(new Task<>(callable, unit.toNanos(delay), 0));
    }

    @Override
    public ScheduledFuture<?> scheduleAtFixedRate(Runnable command, long initialDelay, long period, TimeUnit unit) {
        if (period <= 0) {
            throw new IllegalArgumentException();
        }
        return start(new Task<>(Executors.callable(command), unit.toNanos(initialDelay), unit.toNanos(period)));
    }

    @Override
    public ScheduledFuture<?> scheduleWithFixedDelay(Runnable command, long initialDelay, long delay, TimeUnit unit) {
        if (delay <= 0) {
            throw new IllegalArgumentException();
        }
        return start(new Task<>(Executors.callable(command), unit.toNanos(initialDelay), -unit.toNanos(delay)));
    }

    @Override
    public void execute(Runnable command) {
        schedule(command, 0, TimeUnit.NANOSECONDS);
    }

    @Override
    public Future<?> submit(Runnable task) {
        return schedule(task, 0, TimeUnit.NANOSECONDS);
    }

    @Override
    public <T> Future<T> submit(Runnable task, T result) {
        return schedule(Executors.callable(task, result), 0, TimeUnit.NANOSECONDS);
    }

    @Override
    public <T> Future<T> submit(Callable<T> task) {
        return schedule(task, 0, TimeUnit.NANOSECONDS);
    }

    /** 반복 작업은 멈추고, 한 번짜리 예약 작업은 끝까지 실행합니다. */
    @Override
    public void shutdown() {
        for (Runnable task : getQueue().toArray(new Runnable[0])) {
            if (((Task<?>) task).isPeriodic()) {
                ((Task<?>) task).cancel(false);
            }
        }
        super.shutdown();
    }
}
