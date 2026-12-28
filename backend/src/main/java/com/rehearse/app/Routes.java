package com.rehearse.app;

import com.rehearse.common.http.Router;
import com.rehearse.controller.AiController;
import com.rehearse.controller.CalendarController;
import com.rehearse.controller.ChatController;
import com.rehearse.controller.EnglishController;
import com.rehearse.controller.ExplainController;
import com.rehearse.controller.InterviewController;
import com.rehearse.controller.MicController;
import com.rehearse.controller.MyAnswersController;
import com.rehearse.controller.NotesController;
import com.rehearse.controller.PdfController;
import com.rehearse.controller.ProblemsController;
import com.rehearse.controller.ProgressController;
import com.rehearse.controller.RecordingController;
import com.rehearse.controller.ResumeController;
import com.rehearse.controller.RevisionController;
import com.rehearse.controller.RunController;
import com.rehearse.controller.ScorecardController;
import com.rehearse.controller.StudyController;
import com.rehearse.controller.SystemController;
import com.rehearse.controller.VoiceController;

/**
 * Every endpoint, in one list: each controller (controller/) adds its own routes to the router
 * (common/http/Router) in its register method (docs/api/ has one file per area).
 */
final class Routes {

    private Routes() {
    }

    static void register(Router router, Services s) {
        AppContext app = s.app;
        new SystemController(s.system, s.systemCheck).register(router);
        new NotesController(s.noteService).register(router);
        new ResumeController(s.noteService).register(router);
        new InterviewController(s.interviewService).register(router);
        new ScorecardController(s.scorecards).register(router);
        new RecordingController(s.recordings).register(router);
        new RevisionController(s.revision).register(router);
        new MyAnswersController(s.myAnswers).register(router);
        new CalendarController(s.calendar).register(router);
        new EnglishController(s.english).register(router);
        new ExplainController(s.explain).register(router);
        new ProgressController(s.progress).register(router);
        new StudyController(s.study).register(router);
        new AiController(s.aiSettings, s.chatProviders, s.models, s.usage, s.chat).register(router);
        new VoiceController(s.voices).register(router);
        new MicController(s.mic).register(router);
        new ChatController(s.chat).register(router);
        new PdfController(s.pdf).register(router);
        new RunController(s.javaRuns, s.sqlRuns).register(router);
        new ProblemsController(s.problems).register(router);
    }
}
