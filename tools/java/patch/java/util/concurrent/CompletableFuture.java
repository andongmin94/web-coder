package java.util.concurrent;

import java.util.ArrayList;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.function.BiFunction;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;

public class CompletableFuture<T> implements Future<T>, CompletionStage<T> {
    private static final Executor ASYNC = ForkJoinPool.commonPool();

    private interface Step<A, B, R> {
        void run(A a, B b, CompletableFuture<R> dependent) throws Throwable;
    }

    private T value;
    private Throwable failure;
    private boolean done;
    private List<Runnable> dependents = new ArrayList<>();

    public CompletableFuture() {
    }

    public interface AsynchronousCompletionTask {
    }

    public static <U> CompletableFuture<U> supplyAsync(Supplier<U> supplier) {
        return supplyAsync(supplier, ASYNC);
    }

    public static <U> CompletableFuture<U> supplyAsync(Supplier<U> supplier, Executor executor) {
        CompletableFuture<U> future = new CompletableFuture<>();
        executor.execute(() -> {
            try {
                future.complete(supplier.get());
            } catch (Throwable t) {
                future.finish(null, wrap(t));
            }
        });
        return future;
    }

    public static CompletableFuture<Void> runAsync(Runnable runnable) {
        return runAsync(runnable, ASYNC);
    }

    public static CompletableFuture<Void> runAsync(Runnable runnable, Executor executor) {
        return supplyAsync(() -> {
            runnable.run();
            return null;
        }, executor);
    }

    public static <U> CompletableFuture<U> completedFuture(U value) {
        CompletableFuture<U> future = new CompletableFuture<>();
        future.complete(value);
        return future;
    }

    public static <U> CompletableFuture<U> failedFuture(Throwable ex) {
        CompletableFuture<U> future = new CompletableFuture<>();
        future.completeExceptionally(ex);
        return future;
    }

    public static <U> CompletionStage<U> completedStage(U value) {
        return completedFuture(value);
    }

    public static <U> CompletionStage<U> failedStage(Throwable ex) {
        return failedFuture(ex);
    }

    private static Throwable wrap(Throwable t) {
        return t == null || t instanceof CompletionException ? t : new CompletionException(t);
    }

    private boolean finish(T value, Throwable failure) {
        List<Runnable> list;
        synchronized (this) {
            if (done) {
                return false;
            }
            this.value = value;
            this.failure = failure;
            done = true;
            list = dependents;
            dependents = null;
            notifyAll();
        }
        // 나중에 붙인 것부터 실행합니다. (OpenJDK와 같은 순서)
        for (int i = list.size() - 1; i >= 0; i--) {
            list.get(i).run();
        }
        return true;
    }

    private void onDone(Runnable action) {
        if (done) {
            action.run();
        } else {
            dependents.add(action);
        }
    }

    /** 끝나면 step을 실행해 새 future를 채웁니다. always가 아니면 실패는 그대로 넘깁니다. */
    private <R> CompletableFuture<R> then(Executor executor, Step<T, Throwable, R> step, boolean always) {
        CompletableFuture<R> dependent = new CompletableFuture<>();
        onDone(() -> {
            if (failure != null && !always) {
                dependent.finish(null, wrap(failure));
                return;
            }
            Runnable run = () -> {
                try {
                    step.run(value, failure, dependent);
                } catch (Throwable t) {
                    dependent.finish(null, wrap(t));
                }
            };
            if (executor == null) {
                run.run();
            } else {
                executor.execute(run);
            }
        });
        return dependent;
    }

    private <U, R> CompletableFuture<R> both(Executor executor, CompletionStage<U> stage, Step<T, U, R> step) {
        CompletableFuture<U> other = stage.toCompletableFuture();
        CompletableFuture<R> dependent = new CompletableFuture<>();
        Runnable ready = () -> {
            if (!done || !other.done || dependent.done) {
                return;
            }
            Throwable t = failure != null ? failure : other.failure;
            if (t != null) {
                dependent.finish(null, wrap(t));
                return;
            }
            Runnable run = () -> {
                try {
                    step.run(value, other.value, dependent);
                } catch (Throwable e) {
                    dependent.finish(null, wrap(e));
                }
            };
            if (executor == null) {
                run.run();
            } else {
                executor.execute(run);
            }
        };
        if (done || other.done) {
            // 둘 다 끝나 있어도 한 번만 실행되게 늦게 끝나는 쪽에만 붙입니다.
            (done ? other : this).onDone(ready);
        } else {
            boolean[] first = { true };
            Runnable second = () -> {
                if (first[0]) {
                    first[0] = false;
                } else {
                    ready.run();
                }
            };
            onDone(second);
            other.onDone(second);
        }
        return dependent;
    }

    private CompletableFuture<T> either(CompletionStage<? extends T> stage) {
        CompletableFuture<T> first = new CompletableFuture<>();
        onDone(() -> first.finish(value, wrap(failure)));
        stage.whenComplete((v, t) -> first.finish(v, wrap(t)));
        return first;
    }

    private <U> CompletableFuture<U> copyAs() {
        CompletableFuture<U> copy = new CompletableFuture<>();
        onDone(() -> copy.finish(null, wrap(failure)));
        return copy;
    }

    @Override
    public <U> CompletableFuture<U> thenApply(Function<? super T, ? extends U> fn) {
        return then(null, (v, t, d) -> d.complete(fn.apply(v)), false);
    }

    @Override
    public <U> CompletableFuture<U> thenApplyAsync(Function<? super T, ? extends U> fn) {
        return then(ASYNC, (v, t, d) -> d.complete(fn.apply(v)), false);
    }

    @Override
    public <U> CompletableFuture<U> thenApplyAsync(Function<? super T, ? extends U> fn, Executor executor) {
        return then(executor, (v, t, d) -> d.complete(fn.apply(v)), false);
    }

    @Override
    public CompletableFuture<Void> thenAccept(Consumer<? super T> action) {
        return then(null, (v, t, d) -> {
            action.accept(v);
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> thenAcceptAsync(Consumer<? super T> action) {
        return then(ASYNC, (v, t, d) -> {
            action.accept(v);
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> thenAcceptAsync(Consumer<? super T> action, Executor executor) {
        return then(executor, (v, t, d) -> {
            action.accept(v);
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> thenRun(Runnable action) {
        return then(null, (v, t, d) -> {
            action.run();
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> thenRunAsync(Runnable action) {
        return then(ASYNC, (v, t, d) -> {
            action.run();
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> thenRunAsync(Runnable action, Executor executor) {
        return then(executor, (v, t, d) -> {
            action.run();
            d.complete(null);
        }, false);
    }

    @Override
    public <U, V> CompletableFuture<V> thenCombine(
            CompletionStage<? extends U> other, BiFunction<? super T, ? super U, ? extends V> fn) {
        return both(null, other, (a, b, d) -> d.complete(fn.apply(a, b)));
    }

    @Override
    public <U, V> CompletableFuture<V> thenCombineAsync(
            CompletionStage<? extends U> other, BiFunction<? super T, ? super U, ? extends V> fn) {
        return both(ASYNC, other, (a, b, d) -> d.complete(fn.apply(a, b)));
    }

    @Override
    public <U, V> CompletableFuture<V> thenCombineAsync(
            CompletionStage<? extends U> other, BiFunction<? super T, ? super U, ? extends V> fn, Executor executor) {
        return both(executor, other, (a, b, d) -> d.complete(fn.apply(a, b)));
    }

    @Override
    public <U> CompletableFuture<Void> thenAcceptBoth(
            CompletionStage<? extends U> other, BiConsumer<? super T, ? super U> action) {
        return both(null, other, (a, b, d) -> {
            action.accept(a, b);
            d.complete(null);
        });
    }

    @Override
    public <U> CompletableFuture<Void> thenAcceptBothAsync(
            CompletionStage<? extends U> other, BiConsumer<? super T, ? super U> action) {
        return both(ASYNC, other, (a, b, d) -> {
            action.accept(a, b);
            d.complete(null);
        });
    }

    @Override
    public <U> CompletableFuture<Void> thenAcceptBothAsync(
            CompletionStage<? extends U> other, BiConsumer<? super T, ? super U> action, Executor executor) {
        return both(executor, other, (a, b, d) -> {
            action.accept(a, b);
            d.complete(null);
        });
    }

    @Override
    public CompletableFuture<Void> runAfterBoth(CompletionStage<?> other, Runnable action) {
        return both(null, other, (a, b, d) -> {
            action.run();
            d.complete(null);
        });
    }

    @Override
    public CompletableFuture<Void> runAfterBothAsync(CompletionStage<?> other, Runnable action) {
        return both(ASYNC, other, (a, b, d) -> {
            action.run();
            d.complete(null);
        });
    }

    @Override
    public CompletableFuture<Void> runAfterBothAsync(CompletionStage<?> other, Runnable action, Executor executor) {
        return both(executor, other, (a, b, d) -> {
            action.run();
            d.complete(null);
        });
    }

    @Override
    public <U> CompletableFuture<U> applyToEither(CompletionStage<? extends T> other, Function<? super T, U> fn) {
        return either(other).then(null, (v, t, d) -> d.complete(fn.apply(v)), false);
    }

    @Override
    public <U> CompletableFuture<U> applyToEitherAsync(CompletionStage<? extends T> other, Function<? super T, U> fn) {
        return either(other).then(ASYNC, (v, t, d) -> d.complete(fn.apply(v)), false);
    }

    @Override
    public <U> CompletableFuture<U> applyToEitherAsync(
            CompletionStage<? extends T> other, Function<? super T, U> fn, Executor executor) {
        return either(other).then(executor, (v, t, d) -> d.complete(fn.apply(v)), false);
    }

    @Override
    public CompletableFuture<Void> acceptEither(CompletionStage<? extends T> other, Consumer<? super T> action) {
        return either(other).then(null, (v, t, d) -> {
            action.accept(v);
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> acceptEitherAsync(CompletionStage<? extends T> other, Consumer<? super T> action) {
        return either(other).then(ASYNC, (v, t, d) -> {
            action.accept(v);
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> acceptEitherAsync(
            CompletionStage<? extends T> other, Consumer<? super T> action, Executor executor) {
        return either(other).then(executor, (v, t, d) -> {
            action.accept(v);
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> runAfterEither(CompletionStage<?> other, Runnable action) {
        return this.<Object>copyAs().either(other).then(null, (v, t, d) -> {
            action.run();
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> runAfterEitherAsync(CompletionStage<?> other, Runnable action) {
        return this.<Object>copyAs().either(other).then(ASYNC, (v, t, d) -> {
            action.run();
            d.complete(null);
        }, false);
    }

    @Override
    public CompletableFuture<Void> runAfterEitherAsync(CompletionStage<?> other, Runnable action, Executor executor) {
        return this.<Object>copyAs().either(other).then(executor, (v, t, d) -> {
            action.run();
            d.complete(null);
        }, false);
    }

    @Override
    public <U> CompletableFuture<U> thenCompose(Function<? super T, ? extends CompletionStage<U>> fn) {
        return then(null, (v, t, d) -> fn.apply(v).whenComplete((v2, t2) -> d.finish(v2, wrap(t2))), false);
    }

    @Override
    public <U> CompletableFuture<U> thenComposeAsync(Function<? super T, ? extends CompletionStage<U>> fn) {
        return then(ASYNC, (v, t, d) -> fn.apply(v).whenComplete((v2, t2) -> d.finish(v2, wrap(t2))), false);
    }

    @Override
    public <U> CompletableFuture<U> thenComposeAsync(
            Function<? super T, ? extends CompletionStage<U>> fn, Executor executor) {
        return then(executor, (v, t, d) -> fn.apply(v).whenComplete((v2, t2) -> d.finish(v2, wrap(t2))), false);
    }

    @Override
    public <U> CompletableFuture<U> handle(BiFunction<? super T, Throwable, ? extends U> fn) {
        return then(null, (v, t, d) -> d.complete(fn.apply(v, t)), true);
    }

    @Override
    public <U> CompletableFuture<U> handleAsync(BiFunction<? super T, Throwable, ? extends U> fn) {
        return then(ASYNC, (v, t, d) -> d.complete(fn.apply(v, t)), true);
    }

    @Override
    public <U> CompletableFuture<U> handleAsync(BiFunction<? super T, Throwable, ? extends U> fn, Executor executor) {
        return then(executor, (v, t, d) -> d.complete(fn.apply(v, t)), true);
    }

    @Override
    public CompletableFuture<T> whenComplete(BiConsumer<? super T, ? super Throwable> action) {
        return then(null, (v, t, d) -> {
            try {
                action.accept(v, t);
            } catch (Throwable e) {
                if (t == null) {
                    throw e;
                }
            }
            d.finish(v, wrap(t));
        }, true);
    }

    @Override
    public CompletableFuture<T> whenCompleteAsync(BiConsumer<? super T, ? super Throwable> action) {
        return then(ASYNC, (v, t, d) -> {
            try {
                action.accept(v, t);
            } catch (Throwable e) {
                if (t == null) {
                    throw e;
                }
            }
            d.finish(v, wrap(t));
        }, true);
    }

    @Override
    public CompletableFuture<T> whenCompleteAsync(BiConsumer<? super T, ? super Throwable> action, Executor executor) {
        return then(executor, (v, t, d) -> {
            try {
                action.accept(v, t);
            } catch (Throwable e) {
                if (t == null) {
                    throw e;
                }
            }
            d.finish(v, wrap(t));
        }, true);
    }

    @Override
    public CompletableFuture<T> exceptionally(Function<Throwable, ? extends T> fn) {
        return then(null, (v, t, d) -> d.complete(t != null ? fn.apply(t) : v), true);
    }

    @Override
    public CompletableFuture<T> toCompletableFuture() {
        return this;
    }

    public CompletableFuture<T> copy() {
        return thenApply(x -> x);
    }

    public static CompletableFuture<Void> allOf(CompletableFuture<?>... futures) {
        CompletableFuture<Void> all = new CompletableFuture<>();
        if (futures.length == 0) {
            all.complete(null);
            return all;
        }
        int[] left = { futures.length };
        Throwable[] failed = { null };
        for (CompletableFuture<?> future : futures) {
            future.onDone(() -> {
                if (future.failure != null) {
                    failed[0] = future.failure;
                }
                if (--left[0] == 0) {
                    all.finish(null, wrap(failed[0]));
                }
            });
        }
        return all;
    }

    public static CompletableFuture<Object> anyOf(CompletableFuture<?>... futures) {
        CompletableFuture<Object> any = new CompletableFuture<>();
        for (CompletableFuture<?> future : futures) {
            future.onDone(() -> any.finish(future.value, wrap(future.failure)));
        }
        return any;
    }

    public boolean complete(T value) {
        return finish(value, null);
    }

    public boolean completeExceptionally(Throwable ex) {
        if (ex == null) {
            throw new NullPointerException();
        }
        return finish(null, ex);
    }

    public CompletableFuture<T> completeAsync(Supplier<? extends T> supplier) {
        return completeAsync(supplier, ASYNC);
    }

    public CompletableFuture<T> completeAsync(Supplier<? extends T> supplier, Executor executor) {
        executor.execute(() -> {
            try {
                complete(supplier.get());
            } catch (Throwable t) {
                finish(null, wrap(t));
            }
        });
        return this;
    }

    public CompletableFuture<T> orTimeout(long timeout, TimeUnit unit) {
        delayedExecutor(timeout, unit).execute(() -> completeExceptionally(new TimeoutException()));
        return this;
    }

    public CompletableFuture<T> completeOnTimeout(T value, long timeout, TimeUnit unit) {
        delayedExecutor(timeout, unit).execute(() -> complete(value));
        return this;
    }

    public static Executor delayedExecutor(long delay, TimeUnit unit) {
        return delayedExecutor(delay, unit, ASYNC);
    }

    public static Executor delayedExecutor(long delay, TimeUnit unit, Executor executor) {
        return task -> {
            Thread timer = new Thread(() -> {
                try {
                    Thread.sleep(unit.toMillis(delay));
                } catch (InterruptedException e) {
                    return;
                }
                executor.execute(task);
            });
            timer.setDaemon(true);
            timer.start();
        };
    }

    private synchronized void await() throws InterruptedException {
        while (!done) {
            wait();
        }
    }

    @Override
    public T get() throws InterruptedException, ExecutionException {
        await();
        return report();
    }

    @Override
    public T get(long timeout, TimeUnit unit) throws InterruptedException, ExecutionException, TimeoutException {
        long deadline = System.nanoTime() + unit.toNanos(timeout);
        synchronized (this) {
            while (!done) {
                long left = deadline - System.nanoTime();
                if (left <= 0) {
                    throw new TimeoutException();
                }
                wait(left / 1000000 + 1);
            }
        }
        return report();
    }

    private T report() throws ExecutionException {
        if (failure instanceof CancellationException) {
            throw (CancellationException) failure;
        }
        if (failure != null) {
            boolean wrapped = failure instanceof CompletionException && failure.getCause() != null;
            throw new ExecutionException(wrapped ? failure.getCause() : failure);
        }
        return value;
    }

    public T join() {
        boolean interrupted = false;
        while (!done) {
            try {
                await();
            } catch (InterruptedException e) {
                interrupted = true;
            }
        }
        if (interrupted) {
            Thread.currentThread().interrupt();
        }
        return getNow(null);
    }

    public T getNow(T valueIfAbsent) {
        if (!done) {
            return valueIfAbsent;
        }
        if (failure instanceof CancellationException) {
            throw (CancellationException) failure;
        }
        if (failure != null) {
            throw (CompletionException) wrap(failure);
        }
        return value;
    }

    @Override
    public boolean cancel(boolean mayInterruptIfRunning) {
        return finish(null, new CancellationException()) || isCancelled();
    }

    @Override
    public boolean isCancelled() {
        return failure instanceof CancellationException;
    }

    @Override
    public boolean isDone() {
        return done;
    }

    public boolean isCompletedExceptionally() {
        return failure != null;
    }

    public int getNumberOfDependents() {
        return done ? 0 : dependents.size();
    }

    @Override
    public String toString() {
        String state = !done ? "[Not completed]" : failure != null ? "[Completed exceptionally: " + failure + "]"
                : "[Completed normally]";
        return super.toString() + state;
    }
}
