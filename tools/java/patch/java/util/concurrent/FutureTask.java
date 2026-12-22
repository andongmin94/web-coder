package java.util.concurrent;

public class FutureTask<V> implements RunnableFuture<V> {
    private Callable<V> callable;
    private V result;
    private Throwable exception;
    private Thread runner;
    private boolean cancelled;
    private boolean done;

    public FutureTask(Callable<V> callable) {
        if (callable == null) {
            throw new NullPointerException();
        }
        this.callable = callable;
    }

    public FutureTask(Runnable runnable, V result) {
        this(Executors.callable(runnable, result));
    }

    @Override
    public boolean isCancelled() {
        return cancelled;
    }

    @Override
    public boolean isDone() {
        return done;
    }

    @Override
    public boolean cancel(boolean mayInterruptIfRunning) {
        if (done) {
            return false;
        }
        cancelled = true;
        if (mayInterruptIfRunning && runner != null) {
            runner.interrupt();
        }
        finish();
        return true;
    }

    @Override
    public synchronized V get() throws InterruptedException, ExecutionException {
        while (!done) {
            wait();
        }
        return report();
    }

    @Override
    public synchronized V get(long timeout, TimeUnit unit)
            throws InterruptedException, ExecutionException, TimeoutException {
        long deadline = System.nanoTime() + unit.toNanos(timeout);
        while (!done) {
            long left = deadline - System.nanoTime();
            if (left <= 0) {
                throw new TimeoutException();
            }
            wait(left / 1000000 + 1);
        }
        return report();
    }

    private V report() throws ExecutionException {
        if (cancelled) {
            throw new CancellationException();
        }
        if (exception != null) {
            throw new ExecutionException(exception);
        }
        return result;
    }

    protected void done() {
    }

    protected void set(V v) {
        if (!done) {
            result = v;
            finish();
        }
    }

    protected void setException(Throwable t) {
        if (!done) {
            exception = t;
            finish();
        }
    }

    private void finish() {
        synchronized (this) {
            done = true;
            notifyAll();
        }
        done();
        callable = null;
    }

    @Override
    public void run() {
        if (done || runner != null) {
            return;
        }
        runner = Thread.currentThread();
        try {
            set(callable.call());
        } catch (Throwable t) {
            setException(t);
        } finally {
            runner = null;
        }
    }

    /** 결과를 남기지 않고 실행합니다. (반복 작업) 예외가 나면 false */
    protected boolean runAndReset() {
        if (done || runner != null) {
            return false;
        }
        runner = Thread.currentThread();
        try {
            callable.call();
            return !done;
        } catch (Throwable t) {
            setException(t);
            return false;
        } finally {
            runner = null;
        }
    }

    @Override
    public String toString() {
        String state = !done ? "[Not completed]" : cancelled ? "[Cancelled]"
                : exception != null ? "[Completed exceptionally: " + exception + "]" : "[Completed normally]";
        return super.toString() + state;
    }
}
