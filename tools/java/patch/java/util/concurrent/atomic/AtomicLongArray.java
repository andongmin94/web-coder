package java.util.concurrent.atomic;

import java.io.Serializable;
import java.util.Arrays;
import java.util.function.LongBinaryOperator;
import java.util.function.LongUnaryOperator;

public class AtomicLongArray implements Serializable {
    private final long[] array;

    public AtomicLongArray(int length) {
        array = new long[length];
    }

    public AtomicLongArray(long[] array) {
        this.array = array.clone();
    }

    public final int length() {
        return array.length;
    }

    public final long get(int i) {
        return array[i];
    }

    public final void set(int i, long value) {
        array[i] = value;
    }

    public final void lazySet(int i, long value) {
        array[i] = value;
    }

    public final long getAndSet(int i, long value) {
        long old = array[i];
        array[i] = value;
        return old;
    }

    public final boolean compareAndSet(int i, long expected, long value) {
        if (array[i] != expected) {
            return false;
        }
        array[i] = value;
        return true;
    }

    public final boolean weakCompareAndSet(int i, long expected, long value) {
        if (array[i] != expected) {
            return false;
        }
        array[i] = value;
        return true;
    }

    public final long getAndIncrement(int i) {
        return array[i]++;
    }

    public final long getAndDecrement(int i) {
        return array[i]--;
    }

    public final long incrementAndGet(int i) {
        return ++array[i];
    }

    public final long decrementAndGet(int i) {
        return --array[i];
    }

    public final long addAndGet(int i, long delta) {
        return array[i] += delta;
    }

    public final long getAndAdd(int i, long delta) {
        long old = array[i];
        array[i] += delta;
        return old;
    }

    public final long getAndUpdate(int i, LongUnaryOperator f) {
        long old = array[i];
        array[i] = f.applyAsLong(old);
        return old;
    }

    public final long updateAndGet(int i, LongUnaryOperator f) {
        return array[i] = f.applyAsLong(array[i]);
    }

    public final long getAndAccumulate(int i, long x, LongBinaryOperator f) {
        long old = array[i];
        array[i] = f.applyAsLong(old, x);
        return old;
    }

    public final long accumulateAndGet(int i, long x, LongBinaryOperator f) {
        return array[i] = f.applyAsLong(array[i], x);
    }

    @Override
    public String toString() {
        return Arrays.toString(array);
    }
}
