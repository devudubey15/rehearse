package com.rehearse.repository;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.io.SafeFiles;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Ids;
import com.rehearse.storage.DataDir;
import com.rehearse.storage.Migration;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/**
 * Data version 2 (2026-12-23, docs/database/02-write-rules.md, "Version 2: English patterns"): a mistake
 * becomes a pattern only with 5 samples, every sample is kept, and nothing is "learned" any more.
 *
 * Version 1 pattern files had only the last 3 {@code examples}, a {@code cleanRun} and the status
 * {@code learned}; {@code english-checks.json} kept only {@code keys}. The converter turns each file into
 * the new shape, and the folder step fills the samples from the old scorecards' corrections and the
 * times of the old checks. {@link #pattern} and {@link #checks} are also used on every read, so a file in
 * the old shape (copied in by hand, say) still reads the new way.
 */
public final class EnglishV2 {

    private EnglishV2() {
    }

    /** The migration the server runs at start: every converter and folder step up to Store.DATA_VERSION. */
    public static Migration migration(DataDir dirs) {
        return new Migration(dirs, Store.DATA_VERSION, Map.of(1, EnglishV2::convert), Map.of(1, EnglishV2::backfill));
    }

    // ---------- one file at a time ----------

    /** The converter from version 1 to 2: only the English files change. */
    public static ObjectNode convert(String relPath, ObjectNode doc) {
        String rel = relPath.replace('\\', '/');
        if (rel.equals(EnglishRepository.CHECKS)) {
            return checks(doc);
        }
        if (rel.startsWith("english/") && rel.endsWith(".json") && rel.indexOf('/', "english/".length()) < 0) {
            return pattern(doc);
        }
        return doc;
    }

    /**
     * A pattern in the version 2 shape, changed in place: {@code examples} become samples (with
     * {@code ref} and {@code key} from the {@code seen} entry written at the same moment), {@code learned}
     * becomes {@code active}, {@code cleanRun} goes. A pattern already in the new shape is not changed.
     */
    public static ObjectNode pattern(ObjectNode p) {
        JsonNode examples = p.remove("examples");
        p.remove("cleanRun");
        if ("learned".equals(p.path("status").asText())) {
            p.put("status", "active");
        }
        if (!(p.get("samples") instanceof ArrayNode)) {
            p.putArray("samples");
        }
        if (!(p.get("seen") instanceof ArrayNode)) {
            p.putArray("seen");
        }
        if (examples instanceof ArrayNode old) {
            ArrayNode samples = (ArrayNode) p.get("samples");
            for (JsonNode e : old) {
                if (!(e instanceof ObjectNode eo) || !eo.path("said").isTextual() || !eo.path("better").isTextual()) {
                    continue;
                }
                String where = eo.path("where").isTextual() ? eo.path("where").asText() : null;
                JsonNode at = eo.get("at");
                JsonNode from = null;
                for (JsonNode s : p.get("seen")) {
                    if (at != null && at.isNumber() && s.path("at").isNumber() && s.path("at").asLong() == at.asLong()
                            && where != null && where.equals(s.path("where").asText())) {
                        from = s;
                        break;
                    }
                }
                samples.add(sample(eo.path("said").asText(), eo.path("better").asText(), null, where,
                        from != null && from.path("ref").isTextual() ? from.path("ref").asText() : null,
                        from != null && from.path("key").isTextual() ? from.path("key").asText() : null,
                        null, null, null, at != null && at.isNumber() ? at.asLong() : null));
            }
        }
        return p;
    }

    /** english-checks.json in the version 2 shape: each old key "where/ref/key" becomes a check. */
    static ObjectNode checks(ObjectNode c) {
        JsonNode keys = c.remove("keys");
        ArrayNode checks = c.get("checks") instanceof ArrayNode a ? a : c.putArray("checks");
        if (keys instanceof ArrayNode old) {
            ArrayNode before = Json.MAPPER.createArrayNode();
            for (JsonNode k : old) {
                String[] parts = k.asText().split("/", 3);
                if (parts.length < 3) {
                    continue;
                }
                ObjectNode one = before.addObject();
                one.put("where", parts[0]);
                one.put("ref", parts[1]);
                one.put("key", parts[2]);
                one.putNull("at");
                one.putNull("answers");
            }
            before.addAll(checks);
            c.set("checks", before);
        }
        return c;
    }

    /** One sample in the stored order of its fields. */
    public static ObjectNode sample(String said, String better, String why, String where, String ref, String key,
                             Integer question, Integer prompt, String q, Long at) {
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("said", said);
        s.put("better", better);
        putText(s, "why", why);
        putText(s, "where", where);
        putText(s, "ref", ref);
        putText(s, "key", key);
        if (question == null) {
            s.putNull("question");
        } else {
            s.put("question", question);
        }
        if (prompt == null) {
            s.putNull("prompt");
        } else {
            s.put("prompt", prompt);
        }
        putText(s, "q", q);
        if (at == null) {
            s.putNull("at");
        } else {
            s.put("at", at);
        }
        return s;
    }

    private static void putText(ObjectNode o, String field, String value) {
        if (value == null) {
            o.putNull(field);
        } else {
            o.put(field, value);
        }
    }

    /** Samples latest first; samples without a time go last, each group in its old order. */
    public static void sortSamples(ArrayNode samples, int max) {
        List<JsonNode> list = new ArrayList<>();
        samples.forEach(list::add);
        list.sort(Comparator.comparingLong((JsonNode s) -> s.path("at").isNumber() ? -s.path("at").asLong()
                : Long.MAX_VALUE));
        samples.removeAll();
        for (int i = 0; i < list.size() && i < max; i++) {
            samples.add(list.get(i));
        }
    }

    // ---------- the whole converted folder ----------

    /**
     * The folder step of version 2: samples from old scorecards, and the times of old checks. It runs on
     * the converted copy (every file is already at {@code current}).
     */
    public static void backfill(Path data, int current) throws IOException {
        Map<String, ObjectNode> patterns = readPatterns(data);
        Map<String, ObjectNode> scorecards = readScorecards(data);
        addOldSamples(data, current, patterns, scorecards);
        timeOldChecks(data, current, patterns, scorecards);
    }

    /** english/&lt;patternId&gt;.json, by pattern id. */
    private static Map<String, ObjectNode> readPatterns(Path data) throws IOException {
        Map<String, ObjectNode> patterns = new TreeMap<>();
        Path english = data.resolve("english");
        if (!Files.isDirectory(english)) {
            return patterns;
        }
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(english, "*.json")) {
            for (Path f : ds) {
                String name = f.getFileName().toString();
                String id = name.substring(0, name.length() - ".json".length());
                if (!name.startsWith(".") && EnglishRepository.PATTERN_ID.matcher(id).matches()) {
                    patterns.put(id, (ObjectNode) Json.MAPPER.readTree(Files.readAllBytes(f)));
                }
            }
        }
        return patterns;
    }

    /** scorecards/&lt;id&gt;/scorecard.json, by scorecard id. */
    private static Map<String, ObjectNode> readScorecards(Path data) throws IOException {
        Map<String, ObjectNode> scorecards = new TreeMap<>();
        Path cards = data.resolve("scorecards");
        if (!Files.isDirectory(cards)) {
            return scorecards;
        }
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(cards)) {
            for (Path d : ds) {
                String id = d.getFileName().toString();
                Path f = d.resolve("scorecard.json");
                if (Ids.valid(id) && !id.startsWith(".") && Files.isRegularFile(f)) {
                    scorecards.put(id, (ObjectNode) Json.MAPPER.readTree(Files.readAllBytes(f)));
                }
            }
        }
        return scorecards;
    }

    /** Step 1: samples from the corrections of old scorecards, written to the patterns they belong to. */
    private static void addOldSamples(Path data, int current, Map<String, ObjectNode> patterns,
            Map<String, ObjectNode> scorecards) throws IOException {
        Map<String, Boolean> changed = new LinkedHashMap<>();
        for (Map.Entry<String, ObjectNode> e : scorecards.entrySet()) {
            String id = e.getKey();
            JsonNode sc = e.getValue();
            Long at = sc.path("at").isNumber() ? sc.path("at").asLong() : null;
            JsonNode questions = sc.path("evaluation").path("questions");
            for (JsonNode c : sc.path("evaluation").path("english").path("corrections")) {
                String pid = c.path("pattern").asText("");
                ObjectNode p = patterns.get(pid);
                if (p == null || !c.path("said").isTextual() || !c.path("better").isTextual()
                        || c.path("said").asText().isBlank()) {
                    continue;
                }
                String said = c.path("said").asText();
                ArrayNode samples = (ArrayNode) p.get("samples");
                if (hasSample(samples, id, said)) {
                    continue;
                }
                Integer question = questionIndex(c.path("questions"), questions.size());
                String q = question == null ? null : textOrNull(questions.get(question).get("q"));
                samples.add(sample(said, c.path("better").asText(), textOrNull(c.get("why")), "interview", id, "",
                        question, null, q, at));
                changed.put(pid, true);
            }
        }
        for (String pid : changed.keySet()) {
            ObjectNode p = patterns.get(pid);
            sortSamples((ArrayNode) p.get("samples"), EnglishRepository.MAX_SAMPLES);
            write(data.resolve("english").resolve(pid + ".json"), p, current);
        }
    }

    /** Whether this scorecard's sentence is already a sample. */
    private static boolean hasSample(ArrayNode samples, String scorecardId, String said) {
        for (JsonNode s : samples) {
            if (scorecardId.equals(s.path("ref").asText(null)) && same(said, s.path("said").asText(""))) {
                return true;
            }
        }
        return false;
    }

    /** The first question a correction names, when it is one of the scorecard's questions; else null. */
    private static Integer questionIndex(JsonNode named, int questionCount) {
        if (named.isArray() && !named.isEmpty() && named.get(0).canConvertToInt() && named.get(0).isIntegralNumber()) {
            int n = named.get(0).asInt();
            if (n >= 0 && n < questionCount) {
                return n;
            }
        }
        return null;
    }

    /** Step 2: the times of old checks, so the charts can place them. */
    private static void timeOldChecks(Path data, int current, Map<String, ObjectNode> patterns,
            Map<String, ObjectNode> scorecards) throws IOException {
        Path checksFile = data.resolve(EnglishRepository.CHECKS);
        ObjectNode checks;
        try {
            checks = (ObjectNode) Json.MAPPER.readTree(Files.readAllBytes(checksFile));
        } catch (NoSuchFileException ex) {
            return;
        }
        boolean timed = false;
        for (JsonNode node : checks.path("checks")) {
            if (!(node instanceof ObjectNode c) || c.path("at").isNumber()) {
                continue;
            }
            String where = c.path("where").asText();
            String ref = c.path("ref").asText();
            String key = c.path("key").asText();
            JsonNode from = seenEntry(patterns, where, ref, key);
            Long at = null;
            if (from != null) {
                at = from.path("at").asLong();
                if (!c.path("answers").isNumber() && from.path("answers").isNumber()) {
                    c.put("answers", from.path("answers").asInt());
                }
            } else if ((where.equals("interview") || where.equals("explain_again")) && scorecards.containsKey(ref)
                    && scorecards.get(ref).path("at").isNumber()) {
                at = scorecards.get(ref).path("at").asLong();
            } else if (where.equals("practice")) {
                at = practiceTime(data, ref, key);
            }
            if (at != null) {
                c.put("at", at);
                timed = true;
            }
        }
        if (timed) {
            write(checksFile, checks, current);
        }
    }

    /** The first pattern's "seen" entry for this check that has a time, or null. */
    private static JsonNode seenEntry(Map<String, ObjectNode> patterns, String where, String ref, String key) {
        for (ObjectNode p : patterns.values()) {
            for (JsonNode s : p.path("seen")) {
                if (where.equals(s.path("where").asText()) && ref.equals(s.path("ref").asText())
                        && key.equals(s.path("key").asText()) && s.path("at").isNumber()) {
                    return s;
                }
            }
        }
        return null;
    }

    /** When an explain practice try was checked: its checkedAt in explain/&lt;date&gt;.json, or null. */
    private static Long practiceTime(Path data, String date, String key) throws IOException {
        if (!date.matches("\\d{4}-\\d{2}-\\d{2}") || !key.matches("p\\d{1,3}-t\\d")) {
            return null;
        }
        Path f = data.resolve("explain").resolve(date + ".json");
        if (!Files.isRegularFile(f)) {
            return null;
        }
        JsonNode day = Json.MAPPER.readTree(Files.readAllBytes(f));
        for (JsonNode t : day.path("tries")) {
            String k = "p" + t.path("prompt").asInt() + "-t" + t.path("n").asInt();
            if (k.equals(key) && t.path("checkedAt").isNumber()) {
                return t.path("checkedAt").asLong();
            }
        }
        return null;
    }

    /** The same sentence, ignoring case and spaces. */
    static boolean same(String a, String b) {
        return squash(a).equals(squash(b));
    }

    private static String squash(String s) {
        return s.replaceAll("\\s+", "").toLowerCase(Locale.ROOT);
    }

    private static String textOrNull(JsonNode v) {
        return v != null && v.isTextual() ? v.asText() : null;
    }

    private static void write(Path f, ObjectNode doc, int current) throws IOException {
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("v", current);
        doc.fields().forEachRemaining(e -> {
            if (!e.getKey().equals("v")) {
                out.set(e.getKey(), e.getValue());
            }
        });
        SafeFiles.write(f, Json.MAPPER.writeValueAsBytes(out));
    }
}
