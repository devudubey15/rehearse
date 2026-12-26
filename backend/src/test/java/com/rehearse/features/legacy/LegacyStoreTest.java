package com.rehearse.features.legacy;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.json.Json;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

/** Today's /api/store, which must behave exactly like server.py (docs/api/14-migration.md). */
class LegacyStoreTest extends ApiTestBase {

    @Test
    void putGetListDeleteLikeServerPy() throws Exception {
        // Today's page sends no window id.
        assertEquals(204, call("PUT", "/api/store/chunks/n1-0001", "{\"id\":\"dropped\",\"note\":\"n1\",\"n\":1,\"title\":\"B\"}", null).status());
        assertEquals(204, call("PUT", "/api/store/chunks/n1-0000", "{\"note\":\"n1\",\"n\":0,\"title\":\"A\",\"on\":true}", null).status());
        assertEquals(204, call("PUT", "/api/store/chunks/n2-0000", "{\"note\":\"n2\",\"n\":0,\"title\":\"C\"}", null).status());
        assertEquals("{\"note\":\"n1\",\"n\":1,\"title\":\"B\"}", file("chunks/n1-0001.json"), "no v, no id, at server.py's path");

        JsonNode one = call("GET", "/api/store/chunks/n1-0001", null, null).json();
        assertEquals("n1-0001", one.path("id").asText());
        assertEquals(204, call("GET", "/api/store/chunks/missing", null, null).status());

        JsonNode all = call("GET", "/api/store/chunks", null, null).json();
        assertEquals(3, all.size());
        assertEquals("n1-0000", all.get(0).path("id").asText(), "sorted by file name");
        assertEquals(2, call("GET", "/api/store/chunks?note=n1", null, null).json().size());
        // Non-text values are compared as Python's json.dumps writes them.
        assertEquals(1, call("GET", "/api/store/chunks?n=1", null, null).json().size());
        assertEquals(1, call("GET", "/api/store/chunks?on=true", null, null).json().size());
        assertEquals(2, call("GET", "/api/store/chunks?on=null", null, null).json().size());
        assertEquals(0, call("GET", "/api/store/chunks?note=n1&n=5", null, null).json().size());

        assertEquals(204, call("DELETE", "/api/store/chunks/n1-0001", null, null).status());
        assertEquals(204, call("DELETE", "/api/store/chunks/n1-0001", null, null).status(), "missing is fine");
        assertFalse(exists("chunks/n1-0001.json"));
    }

    @Test
    void errorsLikeServerPy() throws Exception {
        assertEquals(404, call("GET", "/api/store/other", null, null).status());
        assertEquals(404, call("GET", "/api/store/other/x", null, null).status());
        assertEquals(400, call("GET", "/api/store/notes/.hidden", null, null).status());
        assertEquals(400, call("PUT", "/api/store/notes/a", "[1]", null).status());
        assertEquals(400, call("PUT", "/api/store/notes/a", "nope", null).status());
        assertEquals(400, call("PUT", "/api/store/notes/a", null, null).status());
        assertEquals(404, call("POST", "/api/store/notes/a", "{}", null).status());
        assertEquals(404, call("PUT", "/api/store/notes", "{}", null).status());
        assertEquals(404, call("GET", "/api/store/notes/a/b", null, null).status());
        assertEquals(404, call("GET", "/api/store", null, null).status());
        char[] big = new char[8 * 1024 * 1024 + 10];
        Arrays.fill(big, 'a');
        assertEquals(413, call("PUT", "/api/store/notes/a", "{\"t\":\"" + new String(big) + "\"}", null).status());
        Files.createDirectories(app.dirs.data().resolve("notes"));
        Files.writeString(app.dirs.data().resolve("notes/bad.json"), "{broken");
        assertEquals(500, call("GET", "/api/store/notes/bad", null, null).status());
        assertEquals(0, call("GET", "/api/store/notes", null, null).json().size(), "damaged files are skipped in lists");
    }

    @Test
    void percentEscapesAreDecodedLikePython() throws Exception {
        assertEquals(204, call("PUT", "/api/store/meta/a%2Db", "{\"x\":1}", null).status());
        assertEquals("a-b", call("GET", "/api/store/meta/a-b", null, null).json().path("id").asText());
    }

    @Test
    void pythonJsonDumps() throws Exception {
        assertEquals("[1, 2.5, \"\\u00e9\", null, {\"a\": true}]",
                LegacyStore.asQuery(Json.MAPPER.readTree("[1, 2.5, \"é\", null, {\"a\": true}]")));
        assertEquals("3.0", LegacyStore.pyFloat(3.0));
        assertEquals("0.1", LegacyStore.pyFloat(0.1));
        assertEquals("1e+16", LegacyStore.pyFloat(1e16));
        assertEquals("1.5e-05", LegacyStore.pyFloat(1.5e-5));
        assertEquals("0.0001", LegacyStore.pyFloat(1e-4));
        assertEquals("-2.75", LegacyStore.pyFloat(-2.75));
        assertEquals("123456789012345.0", LegacyStore.pyFloat(123456789012345.0));
        assertEquals("null", LegacyStore.asQuery(null));
    }
}
