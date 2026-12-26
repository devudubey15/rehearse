package com.rehearse.features.ai;

import org.junit.jupiter.api.Test;

import java.io.IOException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The text filter between a provider and the page (server.py's ThinkStrip). */
class ChatOutTest {

    static String run(String... pieces) {
        StringBuilder page = new StringBuilder();
        ChatOut out = new ChatOut(page::append, new Call(null));
        for (String p : pieces) {
            out.write(p);
        }
        out.finish();
        return page.toString();
    }

    @Test
    void plainTextPassesThrough() {
        assertEquals("Hello world", run("Hello", " world"));
    }

    @Test
    void aLeadingThinkBlockIsDropped() {
        assertEquals("Answer", run("<think>reasoning</think>\n\nAnswer"));
        assertEquals("Answer", run("  <th", "ink>a", "b</thi", "nk>  Ans", "wer"));
    }

    @Test
    void aLaterThinkTagStays() {
        assertEquals("Use <think> tags", run("Use <think> tags"));
    }

    @Test
    void aShortTextThatLooksLikeTheStartIsKept() {
        assertEquals("<t", run("<t"));
    }

    @Test
    void nulCharactersAreDropped() {
        assertEquals("ab", run("a\u0000b"));
    }

    @Test
    void aClosedPageStopsTheCall() {
        Call call = new Call(null);
        ChatOut out = new ChatOut(t -> {
            throw new IOException("Broken pipe");
        }, call);
        AiError e = assertThrows(AiError.class, () -> out.write("x"));
        assertEquals("cancelled", e.code());
        assertTrue(call.cancelled());
    }
}
