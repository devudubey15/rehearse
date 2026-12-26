package com.rehearse.app;

import com.rehearse.features.ai.Ai;
import com.rehearse.features.daily.CalendarService;
import com.rehearse.features.daily.DailyRepository;
import com.rehearse.features.daily.MyAnswersService;
import com.rehearse.features.daily.RevisionItems;
import com.rehearse.features.daily.RevisionService;
import com.rehearse.features.english.EnglishPatterns;
import com.rehearse.features.english.EnglishRepository;
import com.rehearse.features.english.EnglishService;
import com.rehearse.features.english.ExplainService;
import com.rehearse.features.mic.MicService;
import com.rehearse.features.mic.MicSettings;
import com.rehearse.features.mic.provider.DeepgramStt;
import com.rehearse.features.interview.InterviewRepository;
import com.rehearse.features.legacy.LegacyImport;
import com.rehearse.features.interview.InterviewService;
import com.rehearse.features.notes.NoteRepository;
import com.rehearse.features.notes.NoteService;
import com.rehearse.features.progress.ProgressRepository;
import com.rehearse.features.progress.ProgressService;
import com.rehearse.features.reports.ScorecardRepository;
import com.rehearse.features.reports.ScorecardService;
import com.rehearse.features.study.StudyRepository;
import com.rehearse.features.study.StudyService;
import com.rehearse.features.system.SystemCheck;
import com.rehearse.features.system.SystemRepository;
import com.rehearse.features.system.SystemService;
import com.rehearse.features.voice.TtsProviderRegistry;
import com.rehearse.features.voice.VoiceService;
import com.rehearse.features.voice.VoiceSettings;
import com.rehearse.features.voice.provider.AzureTts;
import com.rehearse.features.voice.provider.CartesiaTts;
import com.rehearse.features.voice.provider.DeepgramTts;
import com.rehearse.features.voice.provider.ElevenLabsTts;
import com.rehearse.features.voice.provider.GeminiTts;
import com.rehearse.features.voice.provider.GnaniTts;
import com.rehearse.features.voice.provider.GoogleTts;
import com.rehearse.features.voice.provider.SarvamTts;
import com.rehearse.features.voice.provider.SmallestTts;
import com.rehearse.features.voice.provider.SpeechmaticsTts;
import com.rehearse.features.voice.provider.VartaloopTts;
import com.rehearse.features.ai.AiSettings;
import com.rehearse.features.ai.ChatProviderRegistry;
import com.rehearse.features.ai.ChatService;
import com.rehearse.features.ai.Models;
import com.rehearse.features.ai.provider.AnthropicProvider;
import com.rehearse.features.ai.provider.ClaudeCodeProvider;
import com.rehearse.features.ai.provider.CloudflareProvider;
import com.rehearse.features.ai.provider.GeminiProvider;
import com.rehearse.features.ai.provider.OllamaProvider;
import com.rehearse.features.ai.provider.OpenAiCompatibleProvider;
import com.rehearse.features.ai.provider.OpenRouterProvider;
import com.rehearse.features.ai.Usage;
import com.rehearse.features.pdf.PdfJobService;
import com.rehearse.features.run.JavaRunService;
import com.rehearse.features.run.ProblemRepository;
import com.rehearse.features.run.sandbox.Sandbox;
import com.rehearse.features.run.SqlRunService;

import java.nio.file.Path;
import java.util.List;

/**
 * The composition root: every long-lived object of the server is made here, once, and handed to the
 * endpoints that need it (dependency injection by hand, without a framework). Nothing else calls
 * {@code new} on these, so this file shows how the parts depend on each other.
 */
public final class Services {

    public final AppContext app;
    public final Ai ai;
    public final Usage usage;
    public final Sandbox sandbox;
    public final PdfJobService pdf;
    public final ChatProviderRegistry chatProviders;
    public final AiSettings aiSettings;
    public final ChatService chat;
    public final Models models;
    public final JavaRunService javaRuns;
    public final SqlRunService sqlRuns;
    public final ProblemRepository problems;
    public final NoteRepository notes;
    public final NoteService noteService;
    public final InterviewService interviewService;
    public final ProgressRepository progressFiles;
    public final ProgressService progress;
    public final ScorecardService scorecards;
    public final StudyService study;
    public final RevisionItems revisionItems;
    public final RevisionService revision;
    public final MyAnswersService myAnswers;
    public final CalendarService calendar;
    public final EnglishPatterns englishPatterns;
    public final EnglishService english;
    public final ExplainService explain;
    public final SystemCheck systemCheck;
    public final SystemService system;
    public final LegacyImport legacyImport;
    public final VoiceService voices;
    public final MicService mic;

    /**
     * @param problemsDir the problem bank: the project's problems/ folder, or app/problems/ after install
     * @param runLimits   the sandbox's limits for code runs (tests use smaller ones)
     */
    public Services(AppContext app, Ai ai, PdfJobService.Settings pdfSettings, Path problemsDir, JavaRunService.Limits runLimits) {
        this.app = app;
        this.ai = ai;
        this.usage = new Usage(app.store, app.clock);
        this.sandbox = new Sandbox(ai.env, app.dirs.tmp().resolve("run"), null);
        this.pdf = new PdfJobService(app.dirs.tmp().resolve("pdf"), app.dirs.root().resolve("cache").resolve("pdfbox"), pdfSettings);
        this.chatProviders = chatProviders(app, ai);
        this.aiSettings = new AiSettings(ai.configFile, chatProviders);
        this.chat = new ChatService(aiSettings, chatProviders, usage);
        this.models = new Models(chatProviders);
        this.javaRuns = new JavaRunService(sandbox, runLimits);
        this.sqlRuns = new SqlRunService(sandbox, SqlRunService.Limits.defaults());
        this.problems = new ProblemRepository(problemsDir);
        this.notes = new NoteRepository(app.store);
        this.noteService = new NoteService(notes, app.time);
        this.interviewService = new InterviewService(new InterviewRepository(app.store), app.time);
        this.revisionItems = new RevisionItems(app.time);
        DailyRepository daily = new DailyRepository(app.store);
        this.revision = new RevisionService(daily, revisionItems, app.time);
        this.myAnswers = new MyAnswersService(daily, app.time);
        this.calendar = new CalendarService(daily, app.time);
        EnglishRepository englishFiles = new EnglishRepository(app.store);
        this.englishPatterns = new EnglishPatterns(englishFiles, app.time);
        this.english = new EnglishService(englishFiles, englishPatterns);
        this.explain = new ExplainService(englishFiles, englishPatterns, app.time);
        this.progressFiles = new ProgressRepository(app.store, app.time);
        this.progress = new ProgressService(progressFiles);
        this.scorecards = new ScorecardService(new ScorecardRepository(app.store), notes, revisionItems, englishPatterns,
                progressFiles::topics, app.time);
        this.study = new StudyService(new StudyRepository(app.store), app.time);
        this.voices = voices(ai);
        this.mic = new MicService(new DeepgramStt(ai.upstream), new MicSettings(ai.configFile), ai.upstream, ai.env);
        this.systemCheck = new SystemCheck(ai.env, aiSettings, ai.upstream, sandbox, app.dirs.tmp().resolve("check"));
        this.system = new SystemService(new SystemRepository(app.store, app.dirs, app.gate, app::migration),
                AppContext.VERSION, ai.env, notes);
        this.legacyImport = new LegacyImport(app.store, app.time, app.dirs, notes);
    }

    /**
     * The ways of talking to an AI (docs/api/07-chat.md). The first that serves a provider is used, so a class for one
     * provider (Cloudflare, OpenRouter) comes before the class for its kind.
     */
    private static ChatProviderRegistry chatProviders(AppContext app, Ai ai) {
        return new ChatProviderRegistry(List.of(
                new ClaudeCodeProvider(ai.env, app.dirs.claudeCode(), app.clock, ai.chatTimeoutMillis),
                new AnthropicProvider(ai.upstream, ai.anthropic),
                new CloudflareProvider(ai.upstream),
                new OpenRouterProvider(ai.upstream),
                new OpenAiCompatibleProvider(ai.upstream),
                new OllamaProvider(ai.upstream),
                new GeminiProvider(ai.upstream)));
    }

    /** The interviewer's voice services, in the order Settings › Voice lists them (VOICE-14). */
    private static VoiceService voices(Ai ai) {
        VoiceSettings settings = new VoiceSettings(ai.configFile);
        TtsProviderRegistry registry = new TtsProviderRegistry(List.of(
                new GoogleTts(ai.upstream),
                new AzureTts(ai.upstream),
                new SarvamTts(ai.upstream, settings),
                new DeepgramTts(ai.upstream, settings),
                new CartesiaTts(ai.upstream),
                new ElevenLabsTts(ai.upstream, settings),
                new SmallestTts(ai.upstream),
                new SpeechmaticsTts(ai.upstream),
                new GeminiTts(ai.upstream),
                new GnaniTts(ai.upstream),
                new VartaloopTts(ai.upstream, settings)));
        return new VoiceService(registry, settings, ai.env);
    }

    /** Stops background work (PDF reading, the mic's streams) when the server stops. */
    public void close() {
        pdf.close();
        mic.close();
    }
}
