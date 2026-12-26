package com.rehearse.common.validation;

import com.rehearse.common.error.ApiException;

import java.security.SecureRandom;
import java.util.regex.Pattern;

/** Making and checking ids (docs/database/01-items.md, "Ids"). */
public final class Ids {

    /** Today's rule, kept from server.py: letters, digits, '_', '-' and '.', not starting with '.', at most 128. */
    public static final Pattern ID = Pattern.compile("[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}");

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String BASE36 = "0123456789abcdefghijklmnopqrstuvwxyz";

    private Ids() {
    }

    public static boolean valid(String id) {
        return id != null && ID.matcher(id).matches();
    }

    /** Returns the id when it is valid; otherwise throws 400, before any file path is built from it (SEC-06). */
    public static String check(String id) {
        if (!valid(id)) {
            throw ApiException.badRequest("Bad id.");
        }
        return id;
    }

    /**
     * A new id: the time in milliseconds in base 36, then 5 random base-36 characters, such as
     * "mj9x2k4qa7f3e". New ids sort by the time they were made.
     */
    public static String newId() {
        return Long.toString(System.currentTimeMillis(), 36) + random(5);
    }

    /** {@code n} random base-36 characters. */
    public static String random(int n) {
        StringBuilder sb = new StringBuilder(n);
        for (int i = 0; i < n; i++) {
            sb.append(BASE36.charAt(RANDOM.nextInt(36)));
        }
        return sb.toString();
    }
}
