package com.rehearse.features.run;

import java.util.ArrayList;
import java.util.List;
import java.util.function.DoubleUnaryOperator;

/**
 * Guesses the time complexity from how the time grew with n (CODE-13). First the fixed part of a
 * run is taken away: the time measured on a tiny input (reading it, starting the code), so that
 * fixed cost does not make the growth look slower than it is. Then each candidate, such as n log n,
 * gets the best constant c so that time ≈ c · f(n), and the candidate closest on a log scale wins.
 * No other free numbers are fitted: with three sizes they would fit the noise. It is an estimate:
 * JVM warm-up and the computer's speed make times vary.
 */
public final class Complexity {

    /** One measured size. */
    public record Point(long n, double ms) {
    }

    /** The guess and the slope of log(time − fixed part) over log(n): 1 for linear, 2 for quadratic. */
    public record Estimate(String name, double slope) {
    }

    /** Times under this are mostly noise. */
    static final double MIN_MS = 2.0;

    private record Candidate(String name, DoubleUnaryOperator logF, boolean smallOnly) {
    }

    private static final List<Candidate> CANDIDATES = List.of(
            new Candidate("O(1)", n -> 0, false),
            new Candidate("O(log n)", n -> Math.log(Math.log(n)), false),
            new Candidate("O(n)", Math::log, false),
            new Candidate("O(n log n)", n -> Math.log(n) + Math.log(Math.log(n)), false),
            new Candidate("O(n²)", n -> 2 * Math.log(n), false),
            new Candidate("O(n² log n)", n -> 2 * Math.log(n) + Math.log(Math.log(n)), false),
            new Candidate("O(n³)", n -> 3 * Math.log(n), false),
            new Candidate("O(2ⁿ)", n -> n * Math.log(2), true));

    private Complexity() {
    }

    /**
     * @param fixedMs the time on a tiny input (0 when unknown); at most 90% of the fastest size is taken away
     * @return null when fewer than two sizes took long enough to measure
     */
    public static Estimate estimate(List<Point> points, double fixedMs) {
        double minMs = points.stream().mapToDouble(Point::ms).min().orElse(0);
        double fixed = Math.max(0, Math.min(fixedMs, 0.9 * minMs));
        List<Point> use = new ArrayList<>();
        for (Point p : points) {
            if (p.ms - fixed >= MIN_MS && p.n >= 3) {
                use.add(new Point(p.n, p.ms - fixed));
            }
        }
        if (use.size() < 2) {
            return null;
        }
        long maxN = use.stream().mapToLong(Point::n).max().orElse(0);
        String best = null;
        double bestErr = Double.MAX_VALUE;
        for (Candidate c : CANDIDATES) {
            if (c.smallOnly && maxN > 64) {
                continue;
            }
            // log t = log c + log f(n): the best log c is the mean difference.
            double mean = 0;
            for (Point p : use) {
                mean += Math.log(p.ms) - c.logF.applyAsDouble(p.n);
            }
            mean /= use.size();
            double err = 0;
            for (Point p : use) {
                double d = Math.log(p.ms) - c.logF.applyAsDouble(p.n) - mean;
                err += d * d;
            }
            if (err < bestErr - 1e-12) {
                bestErr = err;
                best = c.name;
            }
        }
        return new Estimate(best, Math.round(slope(use) * 100) / 100.0);
    }

    /** Least-squares slope of log(ms) over log(n). */
    static double slope(List<Point> use) {
        double mx = 0;
        double my = 0;
        for (Point p : use) {
            mx += Math.log(p.n);
            my += Math.log(p.ms);
        }
        mx /= use.size();
        my /= use.size();
        double num = 0;
        double den = 0;
        for (Point p : use) {
            double dx = Math.log(p.n) - mx;
            num += dx * (Math.log(p.ms) - my);
            den += dx * dx;
        }
        return den == 0 ? 0 : num / den;
    }
}
