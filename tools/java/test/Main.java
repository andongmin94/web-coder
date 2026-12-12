import java.io.*;
import java.util.*;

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
    }
}
