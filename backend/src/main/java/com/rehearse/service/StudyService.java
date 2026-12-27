package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;
import com.rehearse.repository.StudyRepository;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * The study timer (docs/api/15-study.md, STUDY-01 to STUDY-17). The timer runs in the page, like the
 * interview engine; the server keeps its files and counts the study minutes into the calendar.
 */
public final class StudyService {

    private final StudyRepository repo;
    private final TimeSource time;

    public StudyService(StudyRepository repo, TimeSource time) {
        this.repo = repo;
        this.time = time;
    }

    /** The setup, the running timer, the saved plans by name, and today's study minutes. */
    public ObjectNode all() {
        ObjectNode out = Json.MAPPER.createObjectNode();
        ObjectNode setup = repo.setup();
        ObjectNode run = repo.run();
        out.set("setup", setup == null ? null : Fields.view(setup));
        out.set("run", run == null ? null : Fields.view(run));
        List<ObjectNode> plans = new ArrayList<>(repo.plans());
        plans.sort(Comparator.comparing(p -> p.path("name").asText().toLowerCase()));
        ArrayNode list = out.putArray("plans");
        for (ObjectNode p : plans) {
            ObjectNode o = list.addObject();
            o.put("id", p.path("id").asText());
            o.put("name", p.path("name").asText());
            o.put("kind", p.path("plan").path("mode").asText());
            o.put("savedAt", p.path("savedAt").asLong());
        }
        String today = time.today();
        out.put("today", today);
        out.put("studyToday", repo.studyMinutes(today));
        return out;
    }

    public void saveSetup(ObjectNode plan, ObjectNode sounds) {
        ObjectNode doc = Json.MAPPER.createObjectNode();
        doc.set("plan", plan);
        doc.set("sounds", sounds);
        repo.writeVoid(() -> repo.putSetup(doc));
    }

    public void saveRun(ObjectNode run) {
        repo.writeVoid(() -> repo.putRun(run));
    }

    public void endRun() {
        repo.writeVoid(repo::removeRun);
    }

    /** Saves a plan by name: a plan with the same name (any case) is replaced. Returns its id. */
    public String savePlan(String name, ObjectNode plan) {
        return repo.write(() -> {
            String found = null;
            for (ObjectNode p : repo.plans()) {
                if (p.path("name").asText().equalsIgnoreCase(name)) {
                    found = p.path("id").asText();
                }
            }
            ObjectNode doc = Json.MAPPER.createObjectNode();
            doc.put("id", found != null ? found : Ids.newId());
            doc.put("name", name);
            doc.set("plan", plan);
            doc.put("savedAt", time.now());
            repo.putPlan(doc);
            return doc.path("id").asText();
        });
    }

    public ObjectNode plan(String id) {
        ObjectNode p = repo.plan(id);
        if (p == null) {
            throw new ApiException(404, "not_found", "There is no saved plan with this id.");
        }
        return p;
    }

    /** Moves the plan to the trash; returns the id for Undo. */
    public String deletePlan(String id) {
        return repo.write(() -> {
            plan(id);
            return repo.trashPlan(id);
        });
    }

    /** One timer run's minutes on a day (STUDY-15); returns the day's total. */
    public int addMinutes(String day, String run, long minutes) {
        return repo.write(() -> repo.putStudyMinutes(day, run, minutes));
    }
}
