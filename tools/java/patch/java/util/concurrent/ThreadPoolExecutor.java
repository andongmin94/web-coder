package java.util.concurrent;

import java.util.ArrayList;
import java.util.List;

public class ThreadPoolExecutor extends AbstractExecutorService {
    private final BlockingQueue<Runnable> queue;
    private final List<Worker> workers = new ArrayList<>();
    private int corePoolSize;
    private int maximumPoolSize;
    private long keepAliveNanos;
    private boolean coreTimeOut;
    private ThreadFactory threadFactory;
    private RejectedExecutionHandler handler;
    private boolean shutdown;
    private boolean stop;
    private boolean terminated;
    private int active;
    private int largest;
    private long completed;

    public ThreadPoolExecutor(int corePoolSize, int maximumPoolSize, long keepAliveTime, TimeUnit unit,
            BlockingQueue<Runnable> workQueue) {
        this(corePoolSize, maximumPoolSize, keepAliveTime, unit, workQueue, Executors.defaultThreadFactory(),
                new AbortPolicy());
    }

    public ThreadPoolExecutor(int corePoolSize, int maximumPoolSize, long keepAliveTime, TimeUnit unit,
            BlockingQueue<Runnable> workQueue, ThreadFactory threadFactory) {
        this(corePoolSize, maximumPoolSize, keepAliveTime, unit, workQueue, threadFactory, new AbortPolicy());
    }

    public ThreadPoolExecutor(int corePoolSize, int maximumPoolSize, long keepAliveTime, TimeUnit unit,
            BlockingQueue<Runnable> workQueue, RejectedExecutionHandler handler) {
        this(corePoolSize, maximumPoolSize, keepAliveTime, unit, workQueue, Executors.defaultThreadFactory(), handler);
    }

    public ThreadPoolExecutor(int corePoolSize, int maximumPoolSize, long keepAliveTime, TimeUnit unit,
            BlockingQueue<Runnable> workQueue, ThreadFactory threadFactory, RejectedExecutionHandler handler) {
        if (corePoolSize < 0 || maximumPoolSize <= 0 || maximumPoolSize < corePoolSize || keepAliveTime < 0) {
            throw new IllegalArgumentException();
        }
        if (workQueue == null || threadFactory == null || handler == null) {
            throw new NullPointerException();
        }
        this.corePoolSize = corePoolSize;
        this.maximumPoolSize = maximumPoolSize;
        keepAliveNanos = unit.toNanos(keepAliveTime);
        queue = workQueue;
        this.threadFactory = threadFactory;
        this.handler = handler;
    }

    private class Worker implements Runnable {
        Runnable first;
        Thread thread;

        @Override
        public void run() {
            Throwable failure = null;
            try {
                Runnable task = first;
                first = null;
                while (task != null || (task = next()) != null) {
                    active++;
                    Throwable thrown = null;
                    try {
                        beforeExecute(thread, task);
                        task.run();
                    } catch (Throwable t) {
                        thrown = t;
                        throw t;
                    } finally {
                        active--;
                        completed++;
                        afterExecute(task, thrown);
                    }
                    task = null;
                }
            } catch (RuntimeException | Error t) {
                failure = t;
                throw t;
            } finally {
                workers.remove(this);
                if (failure != null && !stop && (!queue.isEmpty() || !shutdown && workers.size() < corePoolSize)) {
                    addWorker(null);
                }
                tryTerminate();
            }
        }

        private Runnable next() {
            while (true) {
                if (stop || shutdown && queue.isEmpty()) {
                    return null;
                }
                try {
                    if (coreTimeOut || workers.size() > corePoolSize) {
                        Runnable task = queue.poll(keepAliveNanos, TimeUnit.NANOSECONDS);
                        if (task != null || workers.size() > 1 || queue.isEmpty()) {
                            return task;
                        }
                    } else {
                        return queue.take();
                    }
                } catch (InterruptedException e) {
                    // 종료됐는지 다시 봅니다.
                }
            }
        }
    }

    private void addWorker(Runnable first) {
        Worker worker = new Worker();
        worker.first = first;
        worker.thread = threadFactory.newThread(worker);
        workers.add(worker);
        largest = Math.max(largest, workers.size());
        worker.thread.start();
    }

    @Override
    public void execute(Runnable command) {
        if (command == null) {
            throw new NullPointerException();
        }
        if (shutdown) {
            handler.rejectedExecution(command, this);
        } else if (workers.size() < corePoolSize) {
            addWorker(command);
        } else if (queue.offer(command)) {
            if (workers.isEmpty()) {
                addWorker(null);
            }
        } else if (workers.size() < maximumPoolSize) {
            addWorker(command);
        } else {
            handler.rejectedExecution(command, this);
        }
    }

    /** 할 일이 없어 기다리는 스레드를 깨워 끝냅니다. */
    private void wakeIdle(boolean all) {
        for (Worker worker : new ArrayList<>(workers)) {
            if (all || active < workers.size()) {
                worker.thread.interrupt();
            }
        }
    }

    @Override
    public void shutdown() {
        shutdown = true;
        if (active == 0 && queue.isEmpty()) {
            boolean starting = false;
            for (Worker worker : workers) {
                starting |= worker.first != null;
            }
            if (!starting) {
                wakeIdle(true);
            }
        }
        tryTerminate();
    }

    @Override
    public List<Runnable> shutdownNow() {
        shutdown = true;
        stop = true;
        List<Runnable> rest = new ArrayList<>();
        queue.drainTo(rest);
        wakeIdle(true);
        tryTerminate();
        return rest;
    }

    private void tryTerminate() {
        if (!shutdown || terminated) {
            return;
        }
        if (workers.isEmpty() && (stop || queue.isEmpty())) {
            terminated();
            synchronized (this) {
                terminated = true;
                notifyAll();
            }
        } else if (active == 0 && queue.isEmpty()) {
            wakeIdle(true);
        }
    }

    @Override
    public boolean isShutdown() {
        return shutdown;
    }

    public boolean isTerminating() {
        return shutdown && !terminated;
    }

    @Override
    public boolean isTerminated() {
        return terminated;
    }

    @Override
    public synchronized boolean awaitTermination(long timeout, TimeUnit unit) throws InterruptedException {
        long start = System.nanoTime();
        long nanos = unit.toNanos(timeout);
        while (!terminated) {
            long left = nanos - (System.nanoTime() - start);
            if (left <= 0) {
                return false;
            }
            wait(Math.min(left / 1000000 + 1, Integer.MAX_VALUE));
        }
        return true;
    }

    protected void beforeExecute(Thread t, Runnable r) {
    }

    protected void afterExecute(Runnable r, Throwable t) {
    }

    protected void terminated() {
    }

    public BlockingQueue<Runnable> getQueue() {
        return queue;
    }

    public boolean remove(Runnable task) {
        return queue.remove(task);
    }

    public void setThreadFactory(ThreadFactory threadFactory) {
        this.threadFactory = threadFactory;
    }

    public ThreadFactory getThreadFactory() {
        return threadFactory;
    }

    public void setRejectedExecutionHandler(RejectedExecutionHandler handler) {
        this.handler = handler;
    }

    public RejectedExecutionHandler getRejectedExecutionHandler() {
        return handler;
    }

    public void setCorePoolSize(int corePoolSize) {
        this.corePoolSize = corePoolSize;
    }

    public int getCorePoolSize() {
        return corePoolSize;
    }

    public boolean prestartCoreThread() {
        if (workers.size() >= corePoolSize) {
            return false;
        }
        addWorker(null);
        return true;
    }

    public int prestartAllCoreThreads() {
        int n = 0;
        while (prestartCoreThread()) {
            n++;
        }
        return n;
    }

    public boolean allowsCoreThreadTimeOut() {
        return coreTimeOut;
    }

    public void allowCoreThreadTimeOut(boolean value) {
        coreTimeOut = value;
    }

    public void setMaximumPoolSize(int maximumPoolSize) {
        this.maximumPoolSize = maximumPoolSize;
    }

    public int getMaximumPoolSize() {
        return maximumPoolSize;
    }

    public void setKeepAliveTime(long time, TimeUnit unit) {
        keepAliveNanos = unit.toNanos(time);
    }

    public long getKeepAliveTime(TimeUnit unit) {
        return unit.convert(keepAliveNanos, TimeUnit.NANOSECONDS);
    }

    public int getPoolSize() {
        return workers.size();
    }

    public int getActiveCount() {
        return active;
    }

    public int getLargestPoolSize() {
        return largest;
    }

    public long getTaskCount() {
        return completed + active + queue.size();
    }

    public long getCompletedTaskCount() {
        return completed;
    }

    @Override
    public String toString() {
        String state = !shutdown ? "Running" : terminated ? "Terminated" : "Shutting down";
        return super.toString() + "[" + state + ", pool size = " + workers.size() + ", active threads = " + active
                + ", queued tasks = " + queue.size() + ", completed tasks = " + completed + "]";
    }

    public static class CallerRunsPolicy implements RejectedExecutionHandler {
        public CallerRunsPolicy() {
        }

        @Override
        public void rejectedExecution(Runnable r, ThreadPoolExecutor e) {
            if (!e.isShutdown()) {
                r.run();
            }
        }
    }

    public static class AbortPolicy implements RejectedExecutionHandler {
        public AbortPolicy() {
        }

        @Override
        public void rejectedExecution(Runnable r, ThreadPoolExecutor e) {
            throw new RejectedExecutionException("Task " + r.toString() + " rejected from " + e.toString());
        }
    }

    public static class DiscardPolicy implements RejectedExecutionHandler {
        public DiscardPolicy() {
        }

        @Override
        public void rejectedExecution(Runnable r, ThreadPoolExecutor e) {
        }
    }

    public static class DiscardOldestPolicy implements RejectedExecutionHandler {
        public DiscardOldestPolicy() {
        }

        @Override
        public void rejectedExecution(Runnable r, ThreadPoolExecutor e) {
            if (!e.isShutdown()) {
                e.getQueue().poll();
                e.execute(r);
            }
        }
    }
}
