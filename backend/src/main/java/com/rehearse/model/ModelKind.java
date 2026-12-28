package com.rehearse.model;

import java.util.regex.Pattern;

/**
 * What kind a model is by its name (AI-38, AI-39), like the page's modelKind: "light" (lite, mini, small,
 * 8b…), "big" (pro, large, 70b…) or "full". Whole name parts only: "gemini" holds "mini".
 */
public final class ModelKind {

    private static final Pattern LIGHT = Pattern.compile(
            "(?i)(^|[-_/.:])(lite|mini|small|nano|instant|[1-9]b)(?=[-_.:]|$)");
    private static final Pattern BIG = Pattern.compile(
            "(?i)(^|[-_/.:])(pro|large|opus|ultra|max|70b|120b|235b|405b)(?=[-_.:]|$)");

    private ModelKind() {
    }

    public static String of(String model) {
        String m = model == null ? "" : model;
        return LIGHT.matcher(m).find() ? "light" : BIG.matcher(m).find() ? "big" : "full";
    }
}
