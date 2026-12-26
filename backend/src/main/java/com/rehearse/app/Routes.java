package com.rehearse.app;

import com.rehearse.common.http.Router;
import com.rehearse.features.ai.AiApi;
import com.rehearse.features.ai.ChatApi;
import com.rehearse.features.daily.CalendarApi;
import com.rehearse.features.daily.MyAnswersApi;
import com.rehearse.features.daily.RevisionApi;
import com.rehearse.features.english.EnglishApi;
import com.rehearse.features.english.ExplainApi;
import com.rehearse.features.interview.InterviewApi;
import com.rehearse.features.mic.SttApi;
import com.rehearse.features.notes.NotesApi;
import com.rehearse.features.notes.ResumeApi;
import com.rehearse.features.pdf.PdfApi;
import com.rehearse.features.progress.ProgressApi;
import com.rehearse.features.reports.ScorecardsApi;
import com.rehearse.features.run.ProblemsApi;
import com.rehearse.features.run.RunApi;
import com.rehearse.features.study.StudyApi;
import com.rehearse.features.system.SystemApi;
import com.rehearse.features.voice.TtsApi;

/**
 * Every feature's endpoints, in one list. Each feature's *Api class is its controller: it adds its own
 * routes to the router (docs/api/ has one file per area).
 */
final class Routes {

    private Routes() {
    }

    static void register(Router router, Services s) {
        AppContext app = s.app;
        new SystemApi(s.system, s.systemCheck).register(router);
        new NotesApi(s.noteService).register(router);
        new ResumeApi(s.noteService).register(router);
        new InterviewApi(s.interviewService).register(router);
        new ScorecardsApi(s.scorecards).register(router);
        new RevisionApi(s.revision).register(router);
        new MyAnswersApi(s.myAnswers).register(router);
        new CalendarApi(s.calendar).register(router);
        new EnglishApi(s.english).register(router);
        new ExplainApi(s.explain).register(router);
        new ProgressApi(s.progress).register(router);
        new StudyApi(s.study).register(router);
        new AiApi(s.aiSettings, s.chatProviders, s.models, s.usage, s.chat).register(router);
        new TtsApi(s.voices).register(router);
        new SttApi(s.mic).register(router);
        new ChatApi(s.chat).register(router);
        new PdfApi(s.pdf).register(router);
        new RunApi(s.javaRuns, s.sqlRuns, s.sandbox).register(router);
        new ProblemsApi(s.problems).register(router);
        router.post("/api/legacy/import", s.legacyImport::run);
    }
}
