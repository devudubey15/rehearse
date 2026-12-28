package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.repository.EnglishRepository;
import com.rehearse.repository.EnglishV2;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Set;

import static com.rehearse.service.EnglishPatterns.ID;
import static com.rehearse.service.EnglishPatterns.sessions;
import static com.rehearse.service.EnglishPatterns.sessionsJson;
import static com.rehearse.service.EnglishPatterns.view;

/**
 * The English patterns list (DAILY-17, docs/api/04-daily-practice.md): reading, hiding, and counting a
 * check of Explain it again. The counting rules are in {@link EnglishPatterns}.
 */
public final class EnglishService {

    private final EnglishRepository repo;
    private final EnglishPatterns patterns;

    public EnglishService(EnglishRepository repo, EnglishPatterns patterns) {
        this.repo = repo;
        this.patterns = patterns;
    }

    /**
     * The patterns with these statuses (and this level, or any when null): hidden last, then patterns
     * before new ones, then the most seen lately.
     */
    public ObjectNode list(Set<String> statuses, String level) {
        List<EnglishPatterns.Session> sessions = sessions(repo.checks());
        List<ObjectNode> list = new ArrayList<>();
        for (ObjectNode stored : repo.patterns()) {
            if (!ID.matcher(stored.path("id").asText()).matches()) {
                continue;
            }
            ObjectNode p = view(stored, sessions, false);
            if (statuses.contains(p.path("status").asText())
                    && (level == null || level.equals(p.path("level").asText()))) {
                list.add(p);
            }
        }
        list.sort(Comparator.comparing((ObjectNode p) -> "hidden".equals(p.path("status").asText()))
                .thenComparing(p -> !"pattern".equals(p.path("level").asText()))
                .thenComparing(p -> -p.path("lately").asInt())
                .thenComparing(p -> -p.path("sampleCount").asInt())
                .thenComparing(p -> p.path("id").asText()));
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.set("sessions", sessionsJson(sessions));
        ArrayNode arr = out.putArray("patterns");
        list.forEach(arr::add);
        return out;
    }

    /** One pattern with all its samples. */
    public ObjectNode one(String id) {
        ObjectNode stored = repo.pattern(id);
        if (stored == null) {
            throw ApiException.notFound();
        }
        List<EnglishPatterns.Session> sessions = sessions(repo.checks());
        ObjectNode p = view(stored, sessions, true);
        p.set("sessions", sessionsJson(sessions));
        return p;
    }

    /** Hides a pattern from the lists, or shows it again. */
    public ObjectNode hide(String id, boolean hidden) {
        ObjectNode p = repo.write(() -> {
            ObjectNode it = repo.pattern(id);
            if (it == null) {
                throw ApiException.notFound();
            }
            EnglishV2.pattern(it);
            it.put("status", hidden ? "hidden" : "active");
            repo.putPattern(id, it);
            return it;
        });
        return view(p, sessions(repo.checks()), false);
    }

    /** Counts one check; false when it was counted before. */
    public boolean check(EnglishPatterns.Check c, List<EnglishPatterns.Hit> hits) {
        return repo.write(() -> patterns.apply(c, hits));
    }
}
