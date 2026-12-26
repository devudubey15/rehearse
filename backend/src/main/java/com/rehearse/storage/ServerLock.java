package com.rehearse.storage;

import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;

/**
 * One server per data folder (docs/database/02-write-rules.md, "One server per data folder").
 *
 * The server holds an operating-system lock on server.lock while it runs. A second server on the same
 * folder cannot get it and stops, so two processes never write the same files. The operating system
 * drops the lock by itself when the process ends, even after a crash.
 */
public final class ServerLock implements AutoCloseable {

    private final FileChannel channel;
    private final FileLock lock;

    private ServerLock(FileChannel channel, FileLock lock) {
        this.channel = channel;
        this.lock = lock;
    }

    /** Takes the lock, or returns null when another server holds it. */
    public static ServerLock tryLock(Path file) throws IOException {
        Files.createDirectories(file.toAbsolutePath().getParent());
        FileChannel ch = FileChannel.open(file, StandardOpenOption.CREATE, StandardOpenOption.WRITE);
        try {
            FileLock l = ch.tryLock();
            if (l == null) {
                ch.close();
                return null;
            }
            return new ServerLock(ch, l);
        } catch (OverlappingFileLockException e) {
            ch.close(); // held by this same program (only happens in tests)
            return null;
        }
    }

    @Override
    public void close() throws IOException {
        lock.release();
        channel.close();
    }
}
