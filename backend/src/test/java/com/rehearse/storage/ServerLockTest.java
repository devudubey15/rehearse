package com.rehearse.storage;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

class ServerLockTest {

    @TempDir
    Path dir;

    @Test
    void aSecondServerCannotTakeTheLock() throws IOException {
        Path f = dir.resolve("server.lock");
        ServerLock first = ServerLock.tryLock(f);
        assertNotNull(first);
        assertNull(ServerLock.tryLock(f));
        first.close();
        ServerLock again = ServerLock.tryLock(f);
        assertNotNull(again);
        again.close();
    }
}
