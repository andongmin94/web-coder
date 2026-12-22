package java.util.concurrent;

public class CyclicBarrier {
    private static class Generation {
        boolean done;
        boolean broken;
    }

    private final int parties;
    private final Runnable action;
    private int count;
    private Generation generation = new Generation();

    public CyclicBarrier(int parties) {
        this(parties, null);
    }

    public CyclicBarrier(int parties, Runnable barrierAction) {
        if (parties <= 0) {
            throw new IllegalArgumentException();
        }
        this.parties = parties;
        count = parties;
        action = barrierAction;
    }

    public int getParties() {
        return parties;
    }

    public int await() throws InterruptedException, BrokenBarrierException {
        try {
            return doWait(0);
        } catch (TimeoutException e) {
            throw new Error(e);
        }
    }

    public int await(long timeout, TimeUnit unit)
            throws InterruptedException, BrokenBarrierException, TimeoutException {
        return doWait(System.nanoTime() + unit.toNanos(timeout));
    }

    private synchronized int doWait(long deadline)
            throws InterruptedException, BrokenBarrierException, TimeoutException {
        Generation g = generation;
        if (g.broken) {
            throw new BrokenBarrierException();
        }
        int index = --count;
        if (index == 0) {
            boolean ran = false;
            try {
                if (action != null) {
                    action.run();
                }
                ran = true;
            } finally {
                if (!ran) {
                    breakBarrier();
                }
            }
            nextGeneration();
            return 0;
        }
        while (!g.done && !g.broken) {
            try {
                if (deadline == 0) {
                    wait();
                } else {
                    long left = deadline - System.nanoTime();
                    if (left <= 0) {
                        breakBarrier();
                        throw new TimeoutException();
                    }
                    wait(left / 1000000 + 1);
                }
            } catch (InterruptedException e) {
                breakBarrier();
                throw e;
            }
        }
        if (g.broken) {
            throw new BrokenBarrierException();
        }
        return index;
    }

    private void nextGeneration() {
        generation.done = true;
        generation = new Generation();
        count = parties;
        notifyAll();
    }

    private void breakBarrier() {
        generation.broken = true;
        count = parties;
        notifyAll();
    }

    public boolean isBroken() {
        return generation.broken;
    }

    public synchronized void reset() {
        breakBarrier();
        nextGeneration();
    }

    public int getNumberWaiting() {
        return parties - count;
    }
}
