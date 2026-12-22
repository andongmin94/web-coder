import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;
import java.util.stream.*;

public class Main {
    public static int doubleIt(int x) { return 2 * x; }

    public static class Point {
        public int x;
        public Point(int x) { this.x = x; }
        public int add(int y) { return x + y; }
    }

    static void check(Runnable operation) {
        try {
            operation.run();
            System.out.println("no exception");
        } catch (RuntimeException e) {
            System.out.println(e.getClass().getName() + " " + e.getMessage());
        }
    }

    static class Sum extends RecursiveTask<Long> {
        final int l, r;
        Sum(int l, int r) { this.l = l; this.r = r; }
        @Override
        protected Long compute() {
            if (r - l < 10) return LongStream.range(l, r).sum();
            Sum left = new Sum(l, (l + r) / 2), right = new Sum((l + r) / 2, r);
            left.fork();
            return right.compute() + left.join();
        }
    }

    boolean started, done;
    int runs;

    synchronized void pause() throws InterruptedException { wait(1); }

    // else 안에만 기다리는 호출이 있을 때, then을 마친 뒤 else까지 실행하던 TeaVM 버그
    void branch() throws InterruptedException {
        if (started) {
            if (!done) pause();
        } else {
            started = true;
            runs++;
            done = true;
        }
    }

    static int calls;

    static void failUntil(int n) {
        if (calls++ < n) throw new IllegalStateException();
    }

    // 반복문 안의 try/catch에서 빠져나온 뒤의 코드가 사라지지 않아야 합니다.
    static String retry(boolean enabled) {
        StringBuilder log = new StringBuilder();
        if (enabled) {
            while (true) {
                try {
                    failUntil(2);
                    break;
                } catch (IllegalStateException e) {
                    log.append('r');
                }
            }
        }
        return log.append("end").toString();
    }

    // try로 감싼 반복문에서 예외가 나도 finally를 실행해야 합니다.
    static String loopFinally() {
        StringBuilder log = new StringBuilder();
        try {
            for (int i = 0; i < 3; i++) {
                try {
                    do {
                        failUntil(calls % 4 == 3 ? 100 : 0);
                    } while (calls % 2 == 1);
                } finally {
                    log.append('f').append(i);
                }
            }
        } catch (IllegalStateException e) {
            log.append('c');
        }
        return log.toString();
    }

    static void concurrency() throws Exception {
        Main m = new Main();
        m.branch();
        m.branch();
        System.out.println(m.runs);

        ExecutorService pool = Executors.newFixedThreadPool(4);
        List<Future<Integer>> futures = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            int k = i;
            futures.add(pool.submit(() -> k * k));
        }
        int sum = 0;
        for (Future<Integer> f : futures) sum += f.get();
        System.out.println(sum);
        try {
            pool.submit(() -> { throw new IllegalStateException("x"); }).get();
        } catch (ExecutionException e) {
            System.out.println(e.getMessage() + " | " + e.getCause());
        }
        AtomicInteger count = new AtomicInteger();
        CountDownLatch latch = new CountDownLatch(5);
        for (int i = 0; i < 5; i++) pool.execute(() -> { count.incrementAndGet(); latch.countDown(); });
        latch.await();
        pool.shutdown();
        System.out.println(count + " " + pool.awaitTermination(1, TimeUnit.SECONDS));

        System.out.println(new ForkJoinPool().invoke(new Sum(0, 1000)));
        CompletableFuture<Integer> three = CompletableFuture.supplyAsync(() -> 3);
        System.out.println(three.thenCombine(CompletableFuture.supplyAsync(() -> 4), Integer::sum).thenApply(x -> x * 2).get());

        ReentrantReadWriteLock rw = new ReentrantReadWriteLock();
        rw.readLock().lock();
        rw.readLock().unlock();
        BlockingQueue<Integer> queue = new LinkedBlockingQueue<>(2);
        Thread producer = new Thread(() -> {
            try {
                for (int i = 0; i < 6; i++) queue.put(i);
            } catch (InterruptedException e) {
                System.out.println(e);
            }
        });
        producer.start();
        int hash = 0;
        for (int i = 0; i < 6; i++) hash = hash * 7 + queue.take();
        producer.join();
        System.out.println(hash);

        ConcurrentHashMap<Integer, Integer> map = new ConcurrentHashMap<>();
        for (int i = 0; i < 40; i++) map.merge(i * 37 % 23 * 5, 1, Integer::sum);
        System.out.println(map);
        System.out.println(new ConcurrentSkipListMap<>(map).headMap(20));
    }

    public static void main(String[] args) throws Exception {
        BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
        int index = Integer.parseInt(reader.readLine());
        int[] a = new int[3];
        check(() -> System.out.println(a[index]));
        check(() -> a[-index] = 42);
        check(() -> System.out.println((new int[3])[3]));
        check(() -> System.out.println((new int[2])[-1]));
        check(() -> System.out.println(10 / (index - 3)));
        check(() -> System.out.println(10L % (index - 3)));
        check(() -> { throw new ArithmeticException(); });
        ArrayList<Integer> list = new ArrayList<>();
        list.add(1);
        check(() -> list.get(index));
        check(() -> list.add(index, 1));

        HashMap<Integer, Integer> map = new HashMap<>();
        for (int k : new int[]{17, 33, 1, 2, -1, 0, 32, 16, 99, 50}) map.put(k, k * k);
        System.out.println(map.keySet());
        System.out.println(new Random(42).nextLong());
        System.out.println(Arrays.toString("abc".split("")));
        System.out.println(String.format(Locale.US, "%.2f %.3e", 1.005, 0.125));

        Class<?> main = Class.forName("Main");
        System.out.println(main.getDeclaredMethod("doubleIt", int.class).invoke(null, 21));
        Class<?> point = Point.class;
        Object p = point.getDeclaredConstructor(int.class).newInstance(7);
        System.out.println(point.getDeclaredField("x").get(p));
        point.getDeclaredField("x").set(p, 20);
        System.out.println(point.getMethod("add", int.class).invoke(p, 22));

        // javac가 컴파일할 때 계산하는 나눗셈
        check(() -> System.out.println(1 / 0));
        check(() -> System.out.println(1L % 0));
        System.out.println(Integer.MIN_VALUE / -1 + " " + Long.MIN_VALUE / -1 + " " + Integer.MIN_VALUE % -1);

        System.out.println(new char[]{'a', 'b'});
        System.out.println(0.1f);
        System.out.println(int[].class.getSimpleName() + " " + Long.hashCode(1L << 33));
        int[] sorted = new Random(1).ints(50, 0, 100).toArray();
        Arrays.parallelSort(sorted);
        System.out.println(Arrays.toString(sorted));
        System.out.println(new StringJoiner(", ", "{", "}").add("a").add("b"));
        concurrency();

        System.out.println(retry(true) + " " + retry(false));
        calls = 0;
        System.out.println(loopFinally());
    }
}
