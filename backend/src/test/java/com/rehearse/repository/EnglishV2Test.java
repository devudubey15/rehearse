package com.rehearse.repository;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.json.Json;
import com.rehearse.service.EnglishPatterns;
import com.rehearse.storage.DataDir;
import com.rehearse.storage.Migration;
import com.rehearse.storage.Store;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Data version 2 (docs/database/02-write-rules.md, "Version 2: English patterns"): old files are converted at start.
 */
class EnglishV2Test {

    @TempDir
    Path tmp;

    DataDir dirs;
    Store store;

    static final long T1 = 1766000000000L;
    static final long T2 = 1766100000000L;

    @BeforeEach
    void oldData() throws IOException {
        dirs = new DataDir(tmp.resolve("rehearse"), tmp.resolve("conf"));
        store = new Store(dirs);
        store.startUp();
        Path data = dirs.data();
        // A pattern as the version 1 server wrote it: learned, a clean run, 3 examples, 2 checks seen.
        write(data, "english/past_tense_projects.json",
                "{\"v\":1,\"id\":\"past_tense_projects\",\"label\":\"Past tense\","
                + "\"rule\":\"Finished work is told in the past.\",\"status\":\"learned\",\"cleanRun\":7,\"examples\":["
                + "{\"said\":\"I am using Redis\",\"better\":\"I used Redis\",\"where\":\"practice\",\"at\":"
                + (T2 + 5) + "},"
                + "{\"said\":\"I am building a chat app\",\"better\":\"I built a chat "
                + "app\",\"where\":\"interview\",\"at\":" + T2 + "},"
                + "{\"said\":\"I am making it\",\"better\":\"I made it\",\"where\":\"interview\",\"at\":" + T1 + "}],"
                + "\"seen\":[{\"at\":" + T1
                + ",\"where\":\"interview\",\"ref\":\"sc1\",\"key\":\"\",\"answers\":9,\"hits\":2},"
                + "{\"at\":" + T2 + ",\"where\":\"interview\",\"ref\":\"sc2\",\"key\":\"\",\"answers\":7,\"hits\":1},"
                + "{\"at\":" + (T2 + 5)
                + ",\"where\":\"practice\",\"ref\":\"2026-12-20\",\"key\":\"p0-t0\",\"answers\":1,\"hits\":1}],"
                + "\"lastHitAt\":" + (T2 + 5) + ",\"firstAt\":" + T1 + "}");
        write(data, "english/filler_basically.json",
                "{\"v\":1,\"id\":\"filler_basically\",\"label\":\"basically\",\"rule\":\"Pause.\","
                + "\"status\":\"hidden\",\"cleanRun\":0,\"examples\":[],\"seen\":[],\"lastHitAt\":" + T1
                + ",\"firstAt\":" + T1 + "}");
        write(data, "english-checks.json", "{\"v\":1,\"keys\":[\"interview/sc1/\",\"practice/2026-12-19/p1-t0\","
                + "\"interview/sc2/\",\"practice/2026-12-20/p0-t0\",\"explain_again/sc2/q0-t0\"]}");
        // Old scorecards: their corrections had a pattern but were never stored as samples.
        write(data, "scorecards/sc1/scorecard.json", "{\"v\":1,\"id\":\"sc1\",\"at\":" + T1 + ",\"evaluation\":{"
                + "\"questions\":[{\"n\":0,\"q\":\"Tell me about your project.\"},{\"n\":1,\"q\":\"What is "
                + "caching?\"}],"
                + "\"english\":{\"corrections\":["
                + "{\"said\":\"I am  MAKING it\",\"better\":\"I made "
                + "it\",\"pattern\":\"past_tense_projects\",\"count\":2},"
                + "{\"said\":\"I am deploying it\",\"better\":\"I deployed it\",\"why\":\"It is "
                + "done.\",\"pattern\":\"past_tense_projects\",\"questions\":[1,0]},"
                + "{\"said\":\"I used database\",\"better\":\"I used a database\",\"pattern\":\"article_missing\"},"
                + "{\"said\":\"Thing\",\"better\":\"The thing\",\"kind\":\"grammar\"}]}}}");
        write(data, "scorecards/sc1/summary.json", "{\"v\":1,\"id\":\"sc1\",\"at\":" + T1 + "}");
        write(data, "scorecards/sc2/scorecard.json",
                "{\"v\":1,\"id\":\"sc2\",\"at\":" + T2 + ",\"evaluation\":{\"questions\":[],"
                + "\"english\":{\"corrections\":[{\"said\":\"We are testing it\",\"better\":\"We tested "
                + "it\",\"pattern\":\"past_tense_projects\",\"questions\":[4]}]}}}");
        write(data, "explain/2026-12-19.json", "{\"v\":1,\"date\":\"2026-12-19\",\"prompts\":[],\"tries\":["
                + "{\"prompt\":1,\"n\":0,\"checkedAt\":1765990000000}]}");
        write(data, "topics/t1.json", "{\"v\":1,\"name\":\"HashMap\"}");
    }

    static void write(Path data, String rel, String text) throws IOException {
        Path f = data.resolve(rel);
        Files.createDirectories(f.getParent());
        Files.writeString(f, text);
    }

    JsonNode read(String rel) throws IOException {
        return Json.MAPPER.readTree(Files.readAllBytes(dirs.data().resolve(rel)));
    }

    @Test
    void oldPatternsChecksAndScorecardsAreConverted() throws IOException {
        Migration.Result r = EnglishV2.migration(dirs).run(store);
        assertEquals("done", r.state(), r.message());
        assertEquals(1, r.from());
        assertEquals(2, r.to());
        assertFalse(store.readOnly());

        JsonNode p = read("english/past_tense_projects.json");
        assertEquals(2, p.path("v").asInt());
        assertEquals("active", p.path("status").asText(), "nothing is learned any more");
        assertFalse(p.has("cleanRun"));
        assertFalse(p.has("examples"));
        assertEquals(3, p.path("seen").size(), "seen is kept as it was");
        JsonNode samples = p.path("samples");
        // 3 examples + "I am deploying it" (sc1) + "We are testing it" (sc2); "I am  MAKING it" was already an example.
        assertEquals(5, samples.size(), samples.toString());
        List<String> said = new java.util.ArrayList<>();
        samples.forEach(s -> said.add(s.path("said").asText()));
        assertEquals(
                List.of("I am using Redis", "I am building a chat app", "We are testing it", "I am making it",
                "I am deploying it"), said,
                "latest first");
        JsonNode redis = samples.get(0);
        assertEquals("practice", redis.path("where").asText());
        assertEquals("2026-12-20", redis.path("ref").asText(), "ref and key from the seen entry of the same moment");
        assertEquals("p0-t0", redis.path("key").asText());
        assertTrue(redis.path("why").isNull());
        assertTrue(redis.path("question").isNull());
        assertTrue(redis.path("q").isNull());
        assertEquals("sc2", samples.get(1).path("ref").asText());
        JsonNode deploying = samples.get(4);
        assertEquals("sc1", deploying.path("ref").asText());
        assertEquals("", deploying.path("key").asText());
        assertEquals("interview", deploying.path("where").asText());
        assertEquals(1, deploying.path("question").asInt(), "the first of the correction's questions");
        assertEquals("What is caching?", deploying.path("q").asText());
        assertEquals("It is done.", deploying.path("why").asText());
        assertEquals(T1, deploying.path("at").asLong(), "the scorecard's time");
        assertTrue(samples.get(2).path("question").isNull(), "4 is not a question of sc2");

        JsonNode hidden = read("english/filler_basically.json");
        assertEquals("hidden", hidden.path("status").asText());
        assertEquals(0, hidden.path("samples").size());
        assertFalse(Files.exists(dirs.data().resolve("english/article_missing.json")),
                "a pattern without a file is not made");

        JsonNode checks = read("english-checks.json");
        assertFalse(checks.has("keys"));
        JsonNode list = checks.path("checks");
        assertEquals(5, list.size());
        assertEquals("{\"where\":\"interview\",\"ref\":\"sc1\",\"key\":\"\",\"at\":" + T1 + ",\"answers\":9}",
                list.get(0).toString(),
                "the time and answers of the seen entry");
        assertEquals(1765990000000L, list.get(1).path("at").asLong(),
                "a practice check without a seen entry: the try's checkedAt");
        assertTrue(list.get(1).path("answers").isNull());
        assertEquals(T2, list.get(2).path("at").asLong());
        assertEquals(T2 + 5, list.get(3).path("at").asLong());
        assertEquals(T2, list.get(4).path("at").asLong(),
                "Explain it again without a seen entry: the scorecard's time");

        // Other files only change their "v"; old scorecards are not converted.
        assertEquals("{\"v\":2,\"name\":\"HashMap\"}", Files.readString(dirs.data().resolve("topics/t1.json")));
        JsonNode sc = read("scorecards/sc1/scorecard.json");
        assertEquals(2, sc.path("v").asInt());
        assertEquals(4, sc.path("evaluation").path("english").path("corrections").size());

        // The backup holds the old data exactly.
        Path backup = Path.of(r.backup());
        assertTrue(backup.getFileName().toString().endsWith("-v1"));
        assertTrue(Files.readString(backup.resolve("english/past_tense_projects.json")).contains("\"cleanRun\":7"));
        assertTrue(Files.readString(backup.resolve("english-checks.json")).contains("\"keys\""));

        // A second start has nothing to do.
        assertEquals("none", EnglishV2.migration(dirs).run(store).state());
    }

    @Test
    void theConvertedDataReadsThroughTheApiRules() throws IOException {
        EnglishV2.migration(dirs).run(store);
        List<EnglishPatterns.Session> sessions = EnglishPatterns.sessions(EnglishRepository.readChecks(store));
        assertEquals(
                List.of("practice/2026-12-19", "interview/sc1", "interview/sc2", "explain_again/sc2",
                "practice/2026-12-20"),
                sessions.stream().map(EnglishPatterns.Session::key).toList(), "in time order");
        JsonNode p = EnglishPatterns.view(store.read("english/past_tense_projects.json"), sessions, false);
        assertEquals("pattern", p.path("level").asText(), "5 samples after the backfill");
        assertEquals(5, p.path("sampleCount").asInt());
        assertEquals(3, p.path("samples").size());
        assertEquals("[0,2,1,0,1]", p.path("chart").toString());
        assertEquals(4, p.path("lately").asInt());
    }

    @Test
    void aFailedFolderStepLeavesTheDataAsItWas() throws IOException {
        String before = Files.readString(dirs.data().resolve("english/past_tense_projects.json"));
        Migration broken = new Migration(dirs, Store.DATA_VERSION, Map.of(1, EnglishV2::convert),
                Map.of(1, (staging, current) -> {
                    EnglishV2.backfill(staging, current);
                    throw new IllegalStateException("boom");
                }));
        Migration.Result r = broken.run(store);
        assertEquals("failed", r.state());
        assertTrue(store.readOnly());
        assertEquals(before, Files.readString(dirs.data().resolve("english/past_tense_projects.json")));
        assertTrue(Files.readString(dirs.data().resolve("english-checks.json")).contains("\"keys\""));
        assertFalse(Files.exists(dirs.root().resolve("data.migrating")));
        assertTrue(Files.isDirectory(Path.of(r.backup())), "the backup copy stays");
    }

    @Test
    void aFolderWithoutEnglishFilesStillConverts() throws IOException {
        Files.delete(dirs.data().resolve("english-checks.json"));
        Files.delete(dirs.data().resolve("english/past_tense_projects.json"));
        Files.delete(dirs.data().resolve("english/filler_basically.json"));
        assertEquals("done", EnglishV2.migration(dirs).run(store).state());
        assertFalse(Files.exists(dirs.data().resolve("english-checks.json")));
        assertEquals(2, read("scorecards/sc2/scorecard.json").path("v").asInt());
    }
}
