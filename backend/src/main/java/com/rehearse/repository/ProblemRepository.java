package com.rehearse.repository;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.log.Log;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * The problem bank (CODE-11, SQL-06): JSON files that come with the app, in
 * {@code problems/coding/<id>.json} and {@code problems/sql/<id>.json}. Not user data, read-only.
 * Read again on every request: there are only a few dozen small files.
 */
public final class ProblemRepository {

    public static final List<String> KINDS = List.of("coding", "sql");
    private static final Pattern ID = Pattern.compile("[a-z0-9][a-z0-9-]{0,79}");

    private final Path dir;

    public ProblemRepository(Path dir) {
        this.dir = dir;
    }

    public Path dir() {
        return dir;
    }

    /** {@code GET /api/problems}: the short list, filtered. Every filter is optional. */
    public ObjectNode list(String kind, String topic, String exp, String difficulty,
            Set<String> exclude) throws IOException {
        if (kind != null && !KINDS.contains(kind)) {
            throw ApiException.badRequest("kind must be coding or sql.");
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("problems");
        for (JsonNode p : all()) {
            if ((kind != null && !kind.equals(p.path("kind").asText()))
                    || (topic != null && !has(p.path("topics"), topic))
                    || (exp != null && !has(p.path("exp"), exp))
                    || (difficulty != null && !difficulty.equals(p.path("difficulty").asText()))
                    || exclude.contains(p.path("id").asText())) {
                continue;
            }
            ObjectNode s = list.addObject();
            for (String f : new String[] {"id", "kind", "title", "difficulty", "topics", "exp", "solveMinutes"}) {
                if (p.has(f)) {
                    s.set(f, p.get(f));
                }
            }
        }
        return out;
    }

    /** {@code GET /api/problems/{id}}: the whole problem, hidden tests and reference solutions too. */
    public JsonNode get(String id) throws IOException {
        if (id == null || !ID.matcher(id).matches()) {
            throw ApiException.notFound();
        }
        for (String kind : KINDS) {
            Path f = dir.resolve(kind).resolve(id + ".json");
            if (Files.isRegularFile(f)) {
                return Json.MAPPER.readTree(f.toFile());
            }
        }
        throw ApiException.notFound("No problem with this id.");
    }

    /** Every problem, sorted by kind and id. A broken file is left out (and its name logged). */
    public List<JsonNode> all() throws IOException {
        List<JsonNode> out = new ArrayList<>();
        for (String kind : KINDS) {
            Path d = dir.resolve(kind);
            if (!Files.isDirectory(d)) {
                continue;
            }
            List<Path> files;
            try (Stream<Path> s = Files.list(d)) {
                files = s.filter(p -> p.getFileName().toString().endsWith(".json")).sorted().toList();
            }
            for (Path f : files) {
                String id = f.getFileName().toString().replaceFirst("\\.json$", "");
                try {
                    JsonNode p = Json.MAPPER.readTree(f.toFile());
                    if (p.isObject() && id.equals(p.path("id").asText()) && kind.equals(p.path("kind").asText())) {
                        out.add(p);
                    } else {
                        Log.info("problem bank: " + Log.safe(kind + "/" + id) + ".json has a wrong id or kind");
                    }
                } catch (IOException e) {
                    Log.info("problem bank: " + Log.safe(kind + "/" + id) + ".json is not valid JSON");
                }
            }
        }
        return out;
    }

    private static boolean has(JsonNode list, String value) {
        for (JsonNode v : list) {
            if (value.equals(v.asText())) {
                return true;
            }
        }
        return false;
    }
}
