package com.rehearse.sandbox;

import java.io.ByteArrayInputStream;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Stream;

/**
 * Runs inside the sandbox, never in the server. It runs the user's compiled code on each test, one
 * after another, in one JVM, so the JVM starts once and {@code ms} is the time inside the program
 * (docs/api/10-code-runs.md). Each test gets a fresh class loader, so static fields start fresh.
 *
 * It reports one line per test on the real standard output, starting with {@link #MARK}:
 * {@code {"i":0,"kind":"ok","ms":12.3,"out":"6\n"}}. Kinds: ok, exception (with error and line),
 * output_limit, oom, timeout, exit (the code called System.exit), nomain. After a timeout or running
 * out of memory it stops, and the server starts a new sandbox for the tests left.
 *
 * Only the JDK may be used here: the sandbox has no Jackson. {@link Sandbox} copies this class and
 * its nested classes into the sandbox.
 *
 * Usage:
 *   Harness tests CLASSES MAIN FILE INPUTS FROM COUNT TIME_MS LIMITS
 *   Harness scale CLASSES MAIN FILE GEN_CLASSES GEN_MAIN TIME_MS SIZES
 * MAIN may be "-" (find the class with main). LIMITS and SIZES are comma lists.
 */
public final class Harness {

    /** Starts every line meant for the server, so the program's own stray prints are ignored. */
    public static final String MARK = "\u0001RH ";

    /** Thrown into the program when it prints more than its output limit. */
    static final Error OUTPUT_LIMIT = new Error("Output limit exceeded");

    private static final long STACK = 64L << 20; // 64 MB, for deep recursion

    private static PrintStream channel;
    private static String userFile;

    // What runs now, for the exit hook.
    private static volatile String current;
    private static volatile long startNanos;
    private static volatile Capture capture;

    private Harness() {
    }

    public static void main(String[] args) {
        channel = new PrintStream(new FileOutputStream(FileDescriptor.out), false, StandardCharsets.UTF_8);
        System.setErr(new PrintStream(OutputStream.nullOutputStream()));
        Runtime.getRuntime().addShutdownHook(new Thread(Harness::onExit));
        try {
            if (args[0].equals("tests")) {
                tests(args);
            } else {
                scale(args);
            }
        } catch (Throwable t) {
            send("{\"kind\":\"harness\",\"error\":" + str(t.toString()) + "}");
        }
        current = null;
        channel.flush();
        // halt, not exit: threads the program left running must not keep the JVM alive, and the
        // exit hook is only for the program's own System.exit.
        Runtime.getRuntime().halt(0);
    }

    private static void tests(String[] a) throws IOException {
        Path classes = Path.of(a[1]);
        userFile = a[3];
        Path inputs = Path.of(a[4]);
        int from = Integer.parseInt(a[5]);
        int count = Integer.parseInt(a[6]);
        long timeMs = Long.parseLong(a[7]);
        int[] limits = Arrays.stream(a[8].split(",")).mapToInt(Integer::parseInt).toArray();
        String main = findMain(classes, a[2]);
        if (main == null) {
            send("{\"kind\":\"nomain\"}");
            return;
        }
        for (int i = from; i < count; i++) {
            byte[] input = Files.readAllBytes(inputs.resolve(Integer.toString(i)));
            String label = "\"i\":" + i;
            Result r = run(loader(classes), main, new String[0], input, limits[i], timeMs, label);
            send("{" + label + r.json(true) + "}");
            if (r.kind.equals("timeout") || r.kind.equals("oom")) {
                return;
            }
        }
    }

    /** Complexity (CODE-13): for each size, make the input with the generator, then time the program. */
    private static void scale(String[] a) throws IOException {
        Path classes = Path.of(a[1]);
        userFile = a[3];
        Path genClasses = Path.of(a[4]);
        long timeMs = Long.parseLong(a[6]);
        int[] sizes = Arrays.stream(a[7].split(",")).mapToInt(Integer::parseInt).toArray();
        String main = findMain(classes, a[2]);
        String gen = findMain(genClasses, a[5]);
        if (main == null || gen == null) {
            send("{\"kind\":\"nomain\"}");
            return;
        }
        int limit = 32 << 20;
        // The fixed part of a run: the time on a tiny input, taken away from every size by the server.
        int tiny = Math.max(1, sizes[0] / 100);
        Result g0 = run(loader(genClasses), gen, new String[] {Integer.toString(tiny)}, new byte[0], limit, timeMs,
                null);
        if (g0.kind.equals("ok")) {
            Result base = fastest(loader(classes), main, g0.out, limit, timeMs, null);
            if (base.kind.equals("ok")) {
                send("{\"base\":" + Math.round(base.ms * 1000) / 1000.0 + ",\"n\":" + tiny + "}");
            }
        }
        for (int n : sizes) {
            String label = "\"n\":" + n;
            Result g = run(loader(genClasses), gen, new String[] {Integer.toString(n)}, new byte[0], limit, timeMs,
                    null);
            if (!g.kind.equals("ok")) {
                send("{" + label + ",\"kind\":\"gen_" + g.kind + "\""
                        + (g.error == null ? "" : ",\"error\":" + str(g.error)) + "}");
                return;
            }
            Result best = fastest(loader(classes), main, g.out, limit, timeMs, label);
            send("{" + label + best.json(false) + "}");
            if (!best.kind.equals("ok")) {
                return;
            }
        }
    }

    /**
     * Several runs with the same class loader, and the fastest counts: the first runs also warm up
     * the JIT for the user's code (its best compiler needs a few runs), which would otherwise make
     * small sizes look slow. At least 3 runs, and more (up to 10) while this size has taken under
     * 1.5 seconds; a slow run (a third of the limit) is not repeated.
     */
    private static Result fastest(URLClassLoader loader, String main, byte[] input, int limit, long timeMs,
            String label) {
        Result best = run(loader, main, new String[0], input, limit, timeMs, label);
        double spent = best.ms;
        for (int runs = 1; runs < 10 && (runs < 3 || spent < 1500) && best.kind.equals("ok")
                && best.ms < timeMs / 3.0; runs++) {
            Result again = run(loader, main, new String[0], input, limit, timeMs, label);
            if (!again.kind.equals("ok")) {
                break;
            }
            spent += again.ms;
            if (again.ms < best.ms) {
                best = again;
            }
        }
        return best;
    }

    /** One result. {@code out} is only sent for tests, not for complexity runs. */
    private record Result(String kind, double ms, byte[] out, String error, int line) {
        String json(boolean withOut) {
            StringBuilder b = new StringBuilder();
            b.append(",\"kind\":\"").append(kind).append('"');
            b.append(",\"ms\":").append(Math.round(ms * 1000) / 1000.0);
            if (withOut) {
                b.append(",\"out\":").append(str(new String(out, StandardCharsets.UTF_8)));
            }
            if (error != null) {
                b.append(",\"error\":").append(str(error));
            }
            if (line > 0) {
                b.append(",\"line\":").append(line);
            }
            return b.toString();
        }
    }

    /** A fresh class loader: the user's classes load again, so their static fields start fresh. */
    private static URLClassLoader loader(Path classes) throws IOException {
        return new URLClassLoader(new URL[] {classes.toUri().toURL()}, ClassLoader.getPlatformClassLoader());
    }

    /** Runs main once with this input, in its own thread with a big stack. */
    private static Result run(URLClassLoader loader, String main, String[] args, byte[] input, int limit, long timeMs,
            String label) {
        Capture cap = new Capture(limit);
        PrintStream out = new PrintStream(cap, false, StandardCharsets.UTF_8);
        InputStream in = new ByteArrayInputStream(input);
        System.setOut(out);
        System.setIn(in);
        Throwable[] thrown = new Throwable[1];
        long[] end = new long[1];
        Thread t = new Thread(null, () -> {
            try {
                Class<?> c = Class.forName(main, true, loader);
                Method m = c.getMethod("main", String[].class);
                m.setAccessible(true);
                m.invoke(null, (Object) args);
            } catch (InvocationTargetException e) {
                thrown[0] = e.getCause();
            } catch (ExceptionInInitializerError e) {
                thrown[0] = e.getCause() != null ? e.getCause() : e;
            } catch (Throwable e) {
                thrown[0] = e;
            } finally {
                end[0] = System.nanoTime();
            }
        }, "main", STACK);
        t.setDaemon(true);
        t.setContextClassLoader(loader);
        capture = cap;
        if (label == null || label.startsWith("\"n\"")) {
            System.gc(); // measuring: leftover garbage from the last run should not be collected inside this one
        }
        current = label;
        long start = System.nanoTime();
        startNanos = start;
        t.start();
        try {
            t.join(timeMs);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        current = null;
        if (t.isAlive()) {
            flush(out);
            return new Result(cap.over ? "output_limit" : "timeout", (System.nanoTime() - start) / 1e6, cap.bytes(),
                    null, 0);
        }
        flush(out);
        double ms = (end[0] - start) / 1e6;
        Throwable e = thrown[0];
        if (cap.over) {
            return new Result("output_limit", ms, cap.bytes(), null, 0);
        }
        if (e == null) {
            return new Result("ok", ms, cap.bytes(), null, 0);
        }
        String text = firstLine(e.toString());
        if (e instanceof OutOfMemoryError && !text.contains("native thread")) {
            return new Result("oom", ms, cap.bytes(), text, 0);
        }
        return new Result("exception", ms, cap.bytes(), text, line(e));
    }

    private static void flush(PrintStream out) {
        try {
            out.flush();
        } catch (Throwable ignored) {
            // the output limit may throw here too
        }
    }

    /** The program called System.exit: report the test that was running, then the JVM ends. */
    private static void onExit() {
        String label = current;
        Capture cap = capture;
        if (label == null || cap == null) {
            return;
        }
        flush(System.out);
        double ms = (System.nanoTime() - startNanos) / 1e6;
        send("{" + label + new Result(cap.over ? "output_limit" : "exit", ms, cap.bytes(), null, 0).json(true) + "}");
        channel.flush();
    }

    /** The class to run: the given one if it has main, else the first class (by name) that has one. */
    static String findMain(Path classes, String preferred) throws IOException {
        try (URLClassLoader l = new URLClassLoader(new URL[] {classes.toUri().toURL()},
                ClassLoader.getPlatformClassLoader())) {
            List<String> names = new ArrayList<>();
            if (!preferred.equals("-")) {
                names.add(preferred);
            }
            try (Stream<Path> files = Files.walk(classes)) {
                files.map(p -> classes.relativize(p).toString())
                        .filter(n -> n.endsWith(".class") && !n.contains("$"))
                        .map(n -> n.substring(0, n.length() - 6).replace('/', '.'))
                        .sorted().forEach(names::add);
            }
            for (String n : names) {
                try {
                    Method m = Class.forName(n, false, l).getDeclaredMethod("main", String[].class);
                    if (Modifier.isStatic(m.getModifiers())) {
                        return n;
                    }
                } catch (ReflectiveOperationException | LinkageError e) {
                    // not this one
                }
            }
            return null;
        }
    }

    /** The line in the user's file where the error happened (the first frame in that file). */
    private static int line(Throwable e) {
        for (StackTraceElement s : e.getStackTrace()) {
            if (userFile.equals(s.getFileName()) && s.getLineNumber() > 0) {
                return s.getLineNumber();
            }
        }
        return 0;
    }

    private static String firstLine(String s) {
        int nl = s.indexOf('\n');
        String line = nl < 0 ? s : s.substring(0, nl);
        return line.length() > 500 ? line.substring(0, 500) : line;
    }

    private static synchronized void send(String json) {
        channel.print(MARK);
        channel.print(json);
        channel.print('\n');
        channel.flush();
    }

    /** A JSON string, with quotes. */
    static String str(String s) {
        StringBuilder b = new StringBuilder(s.length() + 16).append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> b.append("\\\"");
                case '\\' -> b.append("\\\\");
                case '\n' -> b.append("\\n");
                case '\r' -> b.append("\\r");
                case '\t' -> b.append("\\t");
                default -> {
                    if (c < 0x20 || c == 0x2028 || c == 0x2029) {
                        b.append(String.format("\\u%04x", (int) c));
                    } else {
                        b.append(c);
                    }
                }
            }
        }
        return b.append('"').toString();
    }

    /** Keeps what the program prints, up to a limit; past it, throws {@link #OUTPUT_LIMIT} into the program. */
    static final class Capture extends OutputStream {
        private byte[] buf = new byte[8192];
        private int count;
        private final int limit;
        volatile boolean over;

        Capture(int limit) {
            this.limit = limit;
        }

        @Override
        public synchronized void write(int b) {
            write(new byte[] {(byte) b}, 0, 1);
        }

        @Override
        public synchronized void write(byte[] b, int off, int len) {
            int room = limit - count;
            int take = Math.min(room, len);
            if (count + take > buf.length) {
                buf = Arrays.copyOf(buf, Math.max(count + take, Math.min(limit, buf.length * 2)));
            }
            System.arraycopy(b, off, buf, count, take);
            count += take;
            if (take < len) {
                over = true;
                throw OUTPUT_LIMIT;
            }
        }

        synchronized byte[] bytes() {
            return Arrays.copyOf(buf, count);
        }
    }
}
