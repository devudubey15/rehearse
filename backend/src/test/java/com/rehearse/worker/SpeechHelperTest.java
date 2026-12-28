package com.rehearse.worker;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The helper process (VOICE-17) with a small fake helper.py in place of the real one, so no model is loaded: it
 * answers the same way, one JSON line and then the bytes.
 */
class SpeechHelperTest {

    static final String FAKE = """
            import json, os, sys, time
            inp, out = sys.stdin.buffer, sys.stdout.buffer
            while True:
                line = inp.readline()
                if not line:
                    break
                req = json.loads(line)
                data = inp.read(req.get("bytes", 0)) if req.get("bytes") else b""
                op = req["op"]
                if op == "sleep":
                    time.sleep(10)
                if op == "crash":
                    sys.exit(1)
                if op == "echo":
                    out.write((json.dumps({"ok": True, "bytes": len(data)}) + "\\n").encode()); out.write(data)
                elif op == "env":
                    out.write((json.dumps({"ok": True, "env": dict(os.environ), "pid": os.getpid()}) + "\\n").encode())
                elif op == "bad":
                    out.write(b'{"ok": false, "code": "bad_request", "message": "no"}\\n')
                else:
                    out.write((json.dumps({"ok": True, "pid": os.getpid()}) + "\\n").encode())
                out.flush()
                if op == "quit":
                    break
            """;

    @TempDir
    Path tmp;
    Path code;
    Path data;
    SpeechHelper helper;
    final AtomicLong now = new AtomicLong(0);

    @BeforeEach
    void setUp() throws Exception {
        code = Files.createDirectories(tmp.resolve("speech"));
        data = Files.createDirectories(tmp.resolve("data").resolve("speech"));
        Files.writeString(code.resolve("helper.py"), FAKE);
        Files.writeString(code.resolve("models.txt"), "# a comment\nm/a.bin 3 0000 https://example.com/a.bin\n");
    }

    @AfterEach
    void tearDown() {
        if (helper != null) {
            helper.close();
        }
    }

    void install() throws Exception {
        Path bin = Files.createDirectories(data.resolve("venv").resolve("bin"));
        Files.createSymbolicLink(bin.resolve("python"), Path.of("/usr/bin/python3"));
        Files.createDirectories(data.resolve("models").resolve("m"));
        Files.writeString(data.resolve("models").resolve("m").resolve("a.bin"), "abc");
    }

    SpeechHelper make(Duration idle) {
        Map<String, String> env = Map.of("PATH", "/usr/bin:/bin", "HOME", tmp.toString(),
                "ANTHROPIC_API_KEY", "secret", "REHEARSE_TOKEN", "secret");
        helper = new SpeechHelper(SpeechHelper.Setup.of(code, data), env, idle, now::get);
        return helper;
    }

    static ObjectNode op(String name) {
        return Json.MAPPER.createObjectNode().put("op", name);
    }

    @Test
    void stateFollowsTheFiles() throws Exception {
        SpeechHelper.Setup s = SpeechHelper.Setup.of(code, data);
        assertEquals("not_set_up", s.state());
        install();
        assertEquals("ready", s.state());
        Files.writeString(data.resolve("models").resolve("m").resolve("a.bin"), "ab");
        assertEquals("models_missing", s.state());
        assertEquals(java.util.List.of("m/a.bin"), s.missingModels());
    }

    @Test
    void notSetUpStartsNothing() {
        SpeechHelper h = make(Duration.ofMinutes(5));
        SpeechHelper.Failed e = assertThrows(SpeechHelper.Failed.class,
                () -> h.call(op("ping"), Duration.ofSeconds(5)));
        assertEquals("not_set_up", e.code());
        assertFalse(h.running());
    }

    @Test
    void oneHelperAnswersEveryRequest() throws Exception {
        install();
        SpeechHelper h = make(Duration.ofMinutes(5));
        long pid = h.call(op("ping"), Duration.ofSeconds(10)).json().path("pid").asLong();
        assertTrue(h.running());
        byte[] audio = "some audio bytes\n with a newline".getBytes(StandardCharsets.UTF_8);
        SpeechHelper.Reply r = h.call(op("echo"), audio, Duration.ofSeconds(10));
        assertArrayEquals(audio, r.data());
        assertEquals(pid, h.call(op("ping"), Duration.ofSeconds(10)).json().path("pid").asLong(), "the same process");
        JsonNode bad = h.call(op("bad"), Duration.ofSeconds(10)).json();
        assertEquals("bad_request", bad.path("code").asText(), "an error reply comes back as it is");
    }

    @Test
    void theHelperGetsNoSecrets() throws Exception {
        install();
        JsonNode env = make(Duration.ofMinutes(5)).call(op("env"), Duration.ofSeconds(10)).json().path("env");
        assertFalse(env.has("ANTHROPIC_API_KEY"));
        assertFalse(env.has("REHEARSE_TOKEN"));
        assertEquals("4", env.path("REHEARSE_SPEECH_THREADS").asText());
        assertEquals("4", env.path("OMP_NUM_THREADS").asText());
        assertEquals(data.resolve("models").toString(), env.path("REHEARSE_SPEECH_MODELS").asText());
    }

    @Test
    void aSlowRequestIsStoppedAndTheNextOneStartsAgain() throws Exception {
        install();
        SpeechHelper h = make(Duration.ofMinutes(5));
        long first = h.call(op("ping"), Duration.ofSeconds(10)).json().path("pid").asLong();
        SpeechHelper.Failed e = assertThrows(SpeechHelper.Failed.class,
                () -> h.call(op("sleep"), Duration.ofMillis(500)));
        assertEquals("timeout", e.code());
        assertFalse(h.running());
        long second = h.call(op("ping"), Duration.ofSeconds(10)).json().path("pid").asLong();
        assertTrue(second != first, "a new helper");
    }

    @Test
    void aCrashIsAFailureAndTheNextRequestStartsAgain() throws Exception {
        install();
        SpeechHelper h = make(Duration.ofMinutes(5));
        SpeechHelper.Failed e = assertThrows(SpeechHelper.Failed.class,
                () -> h.call(op("crash"), Duration.ofSeconds(10)));
        assertEquals("failed", e.code());
        assertTrue(h.call(op("ping"), Duration.ofSeconds(10)).json().path("ok").asBoolean());
    }

    @Test
    void anUnusedHelperIsStopped() throws Exception {
        install();
        SpeechHelper h = make(Duration.ofSeconds(2));
        h.call(op("ping"), Duration.ofSeconds(10));
        assertTrue(h.running());
        Thread.sleep(1500);
        assertTrue(h.running(), "not yet: the clock has not moved");
        now.addAndGet(Duration.ofSeconds(3).toNanos());
        long until = System.currentTimeMillis() + 5000;
        while (h.running() && System.currentTimeMillis() < until) {
            Thread.sleep(100);
        }
        assertFalse(h.running());
    }
}
