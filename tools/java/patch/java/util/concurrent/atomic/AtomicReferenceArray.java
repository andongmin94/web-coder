package java.util.concurrent.atomic;

import java.io.Serializable;
import java.util.Arrays;
import java.util.function.BinaryOperator;
import java.util.function.UnaryOperator;

public class AtomicReferenceArray<E> implements Serializable {
    private final Object[] array;

    public AtomicReferenceArray(int length) {
        array = new Object[length];
    }

    public AtomicReferenceArray(E[] array) {
        this.array = Arrays.copyOf(array, array.length, Object[].class);
    }

    public final int length() {
        return array.length;
    }

    @SuppressWarnings("unchecked")
    public final E get(int i) {
        return (E) array[i];
    }

    public final void set(int i, E value) {
        array[i] = value;
    }

    public final void lazySet(int i, E value) {
        array[i] = value;
    }

    public final E getAndSet(int i, E value) {
        E old = get(i);
        array[i] = value;
        return old;
    }

    public final boolean compareAndSet(int i, E expected, E value) {
        if (array[i] != expected) {
            return false;
        }
        array[i] = value;
        return true;
    }

    public final boolean weakCompareAndSet(int i, E expected, E value) {
        return compareAndSet(i, expected, value);
    }

    public final E getAndUpdate(int i, UnaryOperator<E> f) {
        return getAndSet(i, f.apply(get(i)));
    }

    public final E updateAndGet(int i, UnaryOperator<E> f) {
        E value = f.apply(get(i));
        array[i] = value;
        return value;
    }

    public final E getAndAccumulate(int i, E x, BinaryOperator<E> f) {
        return getAndSet(i, f.apply(get(i), x));
    }

    public final E accumulateAndGet(int i, E x, BinaryOperator<E> f) {
        E value = f.apply(get(i), x);
        array[i] = value;
        return value;
    }

    @Override
    public String toString() {
        return Arrays.toString(array);
    }
}
