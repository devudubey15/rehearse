package com.rehearse.controller;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;
import com.rehearse.model.StudyForms;
import com.rehearse.service.StudyService;

import java.io.IOException;
import java.util.Map;

/**
 * The study timer endpoints (docs/api/15-study.md): checks each request's form ({@link StudyForms}),
 * then calls {@link StudyService}.
 */
public final class StudyController {

    private final StudyService study;

    public StudyController(StudyService study) {
        this.study = study;
    }

    public void register(Router r) {
        r.get("/api/study", req -> Response.ok(study.all()));
        r.put("/api/study/setup", this::putSetup);
        r.put("/api/study/run", this::putRun);
        r.delete("/api/study/run", req -> {
            study.endRun();
            return Response.empty();
        });
        r.post("/api/study/plans", this::savePlan);
        r.get("/api/study/plans/{id}", req -> Response.ok(Fields.view(study.plan(req.id("id")))));
        r.delete("/api/study/plans/{id}", req -> Response.ok(Map.of("undo", study.deletePlan(req.id("id")))));
        r.put("/api/study/days/{date}", this::putDay);
    }

    private Response putSetup(Request req) throws IOException {
        ObjectNode body = req.json(64 * 1024);
        StudyForms.checkPlan(Fields.object(body, "plan", true));
        StudyForms.checkSounds(Fields.object(body, "sounds", true));
        study.saveSetup((ObjectNode) body.get("plan"), (ObjectNode) body.get("sounds"));
        return Response.empty();
    }

    private Response putRun(Request req) throws IOException {
        ObjectNode body = req.json(256 * 1024);
        StudyForms.checkRun(body);
        study.saveRun(body);
        return Response.empty();
    }

    private Response savePlan(Request req) throws IOException {
        ObjectNode body = req.json(64 * 1024);
        String name = Fields.str(body, "name", 60, true).strip();
        if (name.isEmpty()) {
            throw Fields.bad("name");
        }
        ObjectNode plan = Fields.object(body, "plan", true);
        StudyForms.checkPlan(plan);
        return Response.created(Map.of("id", study.savePlan(name, plan)));
    }

    private Response putDay(Request req) throws IOException {
        String day = req.param("date");
        if (day == null || !StudyForms.DAY.matcher(day).matches()) {
            throw ApiException.badRequest("Days are written YYYY-MM-DD.");
        }
        ObjectNode body = req.json(Request.ONE_MB);
        String run = Ids.check(Fields.str(body, "run", 128, true));
        long minutes = Fields.integer(body, "minutes", 0, 1440, true);
        return Response.ok(Map.of("day", day, "minutes", study.addMinutes(day, run, minutes)));
    }
}
