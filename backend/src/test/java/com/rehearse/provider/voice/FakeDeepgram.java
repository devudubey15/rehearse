package com.rehearse.provider.voice;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * A local stand-in for Deepgram in tests: GET /v1/projects, GET /v1/projects/{id}/balances, and the live
 * WebSocket /v1/listen. Each audio part gets a guess back; CloseStream gets one final line, then a normal close.
 * The JDK has no WebSocket server, so this speaks the few frames it needs (RFC 6455) by hand.
 */
public final class FakeDeepgram implements AutoCloseable {

    public record Seen(String path, Map<String, String> headers) {
    }

    final List<Seen> seen = new CopyOnWriteArrayList<>();
    public final List<byte[]> audio = new CopyOnWriteArrayList<>();
    public final List<String> texts = new CopyOnWriteArrayList<>();
    public final AtomicInteger listens = new AtomicInteger();
    /** The HTTP status of the /v1/listen handshake: 101 accepts it. */
    public volatile int listenStatus = 101;
    public volatile int projectsStatus = 200;
    public volatile int balancesStatus = 200;
    /** After the first audio part: send an Error message and close with 1011. */
    public volatile boolean failAfterAudio;
    /** The HTTP status of POST /v1/speak (VOICE-13), and the bodies it got. */
    public volatile int speakStatus = 200;
    public final List<String> spoken = new CopyOnWriteArrayList<>();

    private final ServerSocket server;
    private final Thread accepter;

    public FakeDeepgram() throws IOException {
        server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
        accepter = new Thread(this::acceptLoop, "fake-deepgram");
        accepter.setDaemon(true);
        accepter.start();
    }

    public String base() {
        return "http://127.0.0.1:" + server.getLocalPort();
    }

    private void acceptLoop() {
        while (!server.isClosed()) {
            try {
                Socket s = server.accept();
                Thread t = new Thread(() -> serve(s), "fake-deepgram-conn");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                return;
            }
        }
    }

    private void serve(Socket s) {
        try (s; InputStream in = s.getInputStream(); OutputStream out = s.getOutputStream()) {
            String first = line(in);
            if (first == null) {
                return;
            }
            Map<String, String> headers = new LinkedHashMap<>();
            for (String l = line(in); l != null && !l.isEmpty(); l = line(in)) {
                int c = l.indexOf(':');
                if (c > 0) {
                    headers.put(l.substring(0, c).strip().toLowerCase(Locale.ROOT), l.substring(c + 1).strip());
                }
            }
            String path = first.split(" ")[1];
            seen.add(new Seen(path, headers));
            if (path.startsWith("/v1/speak")) {
                int n = Integer.parseInt(headers.getOrDefault("content-length", "0"));
                spoken.add(new String(in.readNBytes(n), StandardCharsets.UTF_8));
                if (speakStatus == 200) {
                    byte[] mp3 = "ID3-fake-mp3".getBytes(StandardCharsets.US_ASCII);
                    out.write(("HTTP/1.1 200 OK\r\nContent-Type: audio/mpeg\r\nContent-Length: " + mp3.length
                            + "\r\nConnection: close\r\n\r\n")
                            .getBytes(StandardCharsets.US_ASCII));
                    out.write(mp3);
                    out.flush();
                } else {
                    json(out, speakStatus, "{\"err_code\":\"X\",\"err_msg\":\"no\"}");
                }
            } else if (path.startsWith("/v1/listen")) {
                listen(in, out, headers);
            } else if (path.equals("/v1/projects")) {
                json(out, projectsStatus,
                        projectsStatus == 200 ? "{\"projects\":[{\"project_id\":\"p-1\",\"name\":\"Mine\"}]}"
                        : "{\"err_code\":\"INVALID_AUTH\",\"err_msg\":\"Invalid credentials.\"}");
            } else if (path.equals("/v1/projects/p-1/balances")) {
                json(out, balancesStatus,
                        balancesStatus == 200
                        ? "{\"balances\":[{\"balance_id\":\"b\",\"amount\":187.456,\"units\":\"usd\"}]}"
                        : "{\"err_code\":\"FORBIDDEN\",\"err_msg\":\"No.\"}");
            } else {
                json(out, 404, "{}");
            }
        } catch (Exception e) {
            // the client went away
        }
    }

    private static void json(OutputStream out, int status, String body) throws IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        out.write(("HTTP/1.1 " + status + " X\r\nContent-Type: application/json\r\nContent-Length: " + b.length
                + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(b);
        out.flush();
    }

    private void listen(InputStream in, OutputStream out, Map<String, String> headers) throws Exception {
        listens.incrementAndGet();
        if (listenStatus != 101) {
            json(out, listenStatus, "{\"err_code\":\"X\",\"err_msg\":\"no\"}");
            return;
        }
        String accept = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1")
                .digest((headers.get("sec-websocket-key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
                .getBytes(StandardCharsets.US_ASCII)));
        out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: "
                + "Upgrade\r\nSec-WebSocket-Accept: "
                + accept + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.flush();
        double at = 0;
        while (true) {
            int b0 = in.read();
            if (b0 < 0) {
                return;
            }
            int op = b0 & 0x0f;
            byte[] p = payload(in);
            if (op == 0x2) {
                audio.add(p);
                if (failAfterAudio) {
                    frame(out, 0x1,
                            "{\"type\":\"Error\",\"variant\":\"x\",\"description\":\"Something broke\"}".getBytes(
                            StandardCharsets.UTF_8));
                    close(out, 1011);
                    return;
                }
                at += 1;
                frame(out, 0x1, results("hello hash", false, 0, at).getBytes(StandardCharsets.UTF_8));
            } else if (op == 0x1) {
                String t = new String(p, StandardCharsets.UTF_8);
                texts.add(t);
                if (t.contains("CloseStream")) {
                    frame(out, 0x1, results("Hello, HashMap.", true, 0, 2.5).getBytes(StandardCharsets.UTF_8));
                    frame(out, 0x1, "{\"type\":\"Metadata\",\"duration\":2.5}".getBytes(StandardCharsets.UTF_8));
                    close(out, 1000);
                    return;
                }
            } else if (op == 0x8) {
                close(out, 1000);
                return;
            } else if (op == 0x9) {
                frame(out, 0xA, p);
            }
        }
    }

    private static String results(String text, boolean fin, double start, double duration) {
        String[] w = text.split(" ");
        StringBuilder words = new StringBuilder();
        for (int i = 0; i < w.length; i++) {
            if (i > 0) {
                words.append(',');
            }
            String bare = w[i].replaceAll("[^A-Za-z]", "").toLowerCase(Locale.ROOT);
            words.append("{\"word\":\"").append(bare).append("\",\"punctuated_word\":\"").append(w[i])
                    .append("\",\"start\":0,\"end\":1,\"confidence\":").append(i == 0 ? "0.991" : "0.62").append('}');
        }
        return "{\"type\":\"Results\",\"start\":" + start + ",\"duration\":" + duration + ",\"is_final\":" + fin
                + ",\"speech_final\":" + fin + ",\"channel\":{\"alternatives\":[{\"transcript\":\"" + text
                + "\",\"confidence\":0.9,\"words\":[" + words + "]}]}}";
    }

    private static byte[] payload(InputStream in) throws IOException {
        int b1 = in.read();
        long len = b1 & 0x7f;
        if (len == 126) {
            len = (in.read() << 8) | in.read();
        } else if (len == 127) {
            len = 0;
            for (int i = 0; i < 8; i++) {
                len = (len << 8) | in.read();
            }
        }
        byte[] mask = (b1 & 0x80) != 0 ? in.readNBytes(4) : null;
        byte[] p = in.readNBytes((int) len);
        if (mask != null) {
            for (int i = 0; i < p.length; i++) {
                p[i] ^= mask[i % 4];
            }
        }
        return p;
    }

    private static synchronized void frame(OutputStream out, int op, byte[] p) throws IOException {
        out.write(0x80 | op);
        if (p.length < 126) {
            out.write(p.length);
        } else {
            out.write(126);
            out.write(p.length >> 8);
            out.write(p.length & 0xff);
        }
        out.write(p);
        out.flush();
    }

    private static void close(OutputStream out, int code) throws IOException {
        frame(out, 0x8, new byte[]{(byte) (code >> 8), (byte) code});
    }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) >= 0) {
            if (c == '\n') {
                String s = b.toString(StandardCharsets.US_ASCII);
                return s.endsWith("\r") ? s.substring(0, s.length() - 1) : s;
            }
            b.write(c);
        }
        return b.size() == 0 ? null : b.toString(StandardCharsets.US_ASCII);
    }

    public Seen last(String prefix) {
        for (int i = seen.size() - 1; i >= 0; i--) {
            if (seen.get(i).path().startsWith(prefix)) {
                return seen.get(i);
            }
        }
        return null;
    }

    @Override
    public void close() {
        try {
            server.close();
        } catch (IOException ignored) {
            // already closed
        }
    }
}
