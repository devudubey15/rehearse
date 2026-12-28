package com.rehearse.controller;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.json.Json;
import com.rehearse.common.log.Log;
import com.rehearse.model.ChatRequest;
import com.rehearse.service.Call;
import com.rehearse.service.ChatOut;
import com.rehearse.service.ChatService;
import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;

import static com.rehearse.common.http.Router.Access.OPEN;

/**
 * POST /api/chat and DELETE /api/chat/{id} (docs/api/07-chat.md). The reply is plain text sent in
 * pieces as the AI writes it (AI-07). An error before the first byte is a normal JSON error reply; an
 * error after it is "\u0000" followed by the same JSON, which today's page already reads.
 *
 * Neither stores data in the data folder for the page, so there is no writer check (usage counts are
 * the server's own bookkeeping).
 */
public final class ChatController {

    private final ChatService chat;

    public ChatController(ChatService chat) {
        this.chat = chat;
    }

    public void register(Router r) {
        r.post("/api/chat", OPEN, this::chat);
        r.delete("/api/chat/{id}", OPEN, this::cancel);
    }

    /** Stops a running AI call (AI-11). */
    private Response cancel(Request req) throws IOException {
        chat.cancel(req.id("id"));
        return Response.empty();
    }

    private Response chat(Request req) throws IOException {
        ObjectNode body = req.json(ChatService.MAX_BODY);
        ChatRequest cr = chat.prepare(body); // errors here are plain JSON replies (AppServer sends them)
        String id = body.path("id").isTextual() ? body.path("id").asText() : null;
        Call call = chat.start(id);
        PageStream page = new PageStream(req.exchange(), cr, call);
        ChatOut out = new ChatOut(page, call);
        try {
            chat.runChosen(cr, call, out);
        } catch (ApiException e) {
            // PRIV-07: only the path, the provider and the code; never the message (it may quote the AI).
            if (!e.code().equals("cancelled")) {
                Log.code("/api/chat", cr.account(), e.code());
            }
            page.fail(e.status(), e.body());
        } catch (RuntimeException e) {
            Log.error("/api/chat", e);
            page.fail(500, Map.of("code", "server_error", "message", "The local server hit an error."));
        }
        return Response.SENT;
    }

    /** The reply to the page: headers on the first piece of text, then each piece as it comes. */
    private static final class PageStream implements ChatOut.Sink {
        private final HttpExchange ex;
        private final ChatRequest cr;
        private final Call call;
        private OutputStream body;

        PageStream(HttpExchange ex, ChatRequest cr, Call call) {
            this.ex = ex;
            this.cr = cr;
            this.call = call;
        }

        @Override
        public void write(String text) throws IOException {
            if (body == null) {
                var h = ex.getResponseHeaders();
                h.set("Content-Type", "text/plain; charset=utf-8");
                h.set("Cache-Control", "no-store");
                h.set("X-Content-Type-Options", "nosniff");
                h.set("X-Rehearse-Provider", cr.account());
                // the model that answered (AI-39)
                h.set("X-Rehearse-Model", call.model() != null ? call.model() : cr.model());
                ex.sendResponseHeaders(200, 0); // 0 = length not known: the text is sent in chunks
                body = ex.getResponseBody();
            }
            body.write(text.getBytes(StandardCharsets.UTF_8));
            body.flush(); // send this piece now, not when a buffer fills
        }

        /** Before the first byte: a JSON error reply. After it: NUL + JSON, then the reply ends. */
        void fail(int status, Object error) {
            try {
                if (body == null) {
                    Json.send(ex, status, error);
                } else {
                    body.write(("\u0000" + Json.MAPPER.writeValueAsString(error)).getBytes(StandardCharsets.UTF_8));
                    body.flush();
                }
            } catch (IOException ignored) {
                // the page has gone away
            }
        }
    }
}
