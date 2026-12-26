package com.rehearse.common.validation;

import com.rehearse.common.error.ApiException;
import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class IdsTest {

    @Test
    void acceptsTodaysIdsAndRefusesPathTricks() {
        assertTrue(Ids.valid("mj9x2k4qa7f3e"));
        assertTrue(Ids.valid("mj9x2k4qa7f3e-0007"));
        assertTrue(Ids.valid("settings"));
        assertTrue(Ids.valid("a.b_c-d"));
        assertFalse(Ids.valid(".hidden"));
        assertFalse(Ids.valid("../etc"));
        assertFalse(Ids.valid("a/b"));
        assertFalse(Ids.valid(""));
        assertFalse(Ids.valid(null));
        assertFalse(Ids.valid("x".repeat(129)));
        ApiException e = assertThrows(ApiException.class, () -> Ids.check("a/b"));
        assertEquals(400, e.status());
    }

    @Test
    void newIdsAreValidUniqueAndSortByTime() throws InterruptedException {
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < 1000; i++) {
            String id = Ids.newId();
            assertTrue(Ids.valid(id), id);
            assertTrue(seen.add(id), "unique");
        }
        String a = Ids.newId();
        Thread.sleep(5);
        String b = Ids.newId();
        assertTrue(a.compareTo(b) < 0, "sorted by time");
    }
}
