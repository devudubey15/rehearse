package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.repository.ProblemRepository;

import java.io.IOException;
import java.util.Set;

/** The problem bank (CODE-11, SQL-07): picking problems from it. The files are read by {@link ProblemRepository}. */
public final class ProblemService {

    private final ProblemRepository problems;

    public ProblemService(ProblemRepository problems) {
        this.problems = problems;
    }

    /** The problems that fit; any filter may be null. */
    public ObjectNode list(String kind, String topic, String exp, String difficulty,
            Set<String> exclude) throws IOException {
        return problems.list(kind, topic, exp, difficulty, exclude);
    }

    /** One problem, as the page sees it. */
    public JsonNode get(String id) throws IOException {
        return problems.get(id);
    }
}
