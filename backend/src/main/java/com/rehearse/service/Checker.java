package com.rehearse.service;

import com.rehearse.model.JavaRunRequest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** How a program's output is compared with the expected output (the {@code checker} field). */
public final class Checker {

    public static final List<String> NAMES = JavaRunRequest.CHECKERS;

    private Checker() {
    }

    public static boolean same(String checker, String expected, String actual) {
        return switch (checker) {
            case "tokens" -> Arrays.equals(tokens(expected), tokens(actual));
            case "float" -> floats(tokens(expected), tokens(actual));
            case "lines-unordered" -> sortedLines(expected).equals(sortedLines(actual));
            default -> lines(expected).equals(lines(actual));
        };
    }

    /** Each line without trailing spaces, and no trailing empty lines ("exact"). Windows line ends count as \n. */
    static List<String> lines(String s) {
        String[] parts = s.replace("\r\n", "\n").split("\n", -1);
        List<String> out = new ArrayList<>();
        for (String p : parts) {
            out.add(p.stripTrailing());
        }
        while (!out.isEmpty() && out.get(out.size() - 1).isEmpty()) {
            out.remove(out.size() - 1);
        }
        return out;
    }

    private static List<String> sortedLines(String s) {
        List<String> l = new ArrayList<>(lines(s));
        l.replaceAll(String::strip);
        l.removeIf(String::isEmpty);
        l.sort(null);
        return l;
    }

    private static String[] tokens(String s) {
        String t = s.strip();
        return t.isEmpty() ? new String[0] : t.split("\\s+");
    }

    /** Like tokens, but numbers may differ by 1e-6 (absolute, or relative for big numbers). */
    private static boolean floats(String[] want, String[] got) {
        if (want.length != got.length) {
            return false;
        }
        for (int i = 0; i < want.length; i++) {
            if (want[i].equals(got[i])) {
                continue;
            }
            try {
                double a = Double.parseDouble(want[i]);
                double b = Double.parseDouble(got[i]);
                if (Double.isNaN(a) || Double.isNaN(b)) {
                    return false;
                }
                if (Math.abs(a - b) > 1e-6 * Math.max(1, Math.abs(a))) {
                    return false;
                }
            } catch (NumberFormatException e) {
                return false;
            }
        }
        return true;
    }
}
