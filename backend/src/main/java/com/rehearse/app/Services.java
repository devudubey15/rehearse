package com.rehearse.app;

import com.rehearse.provider.ai.AnthropicProvider;
import com.rehearse.provider.ai.ClaudeCodeProvider;
import com.rehearse.provider.ai.CloudflareProvider;
import com.rehearse.provider.ai.GeminiProvider;
import com.rehearse.provider.ai.OllamaProvider;
import com.rehearse.provider.ai.OpenAiCompatibleProvider;
import com.rehearse.provider.ai.OpenRouterProvider;
import com.rehearse.provider.mic.DeepgramStt;
import com.rehearse.provider.mic.LocalStt;
import com.rehearse.provider.voice.AzureTts;
import com.rehearse.provider.voice.CartesiaTts;
import com.rehearse.provider.voice.DeepgramTts;
import com.rehearse.provider.voice.ElevenLabsTts;
import com.rehearse.provider.voice.GeminiTts;
import com.rehearse.provider.voice.GnaniTts;
import com.rehearse.provider.voice.GoogleTts;
import com.rehearse.provider.voice.LocalTts;
import com.rehearse.provider.voice.SarvamTts;
import com.rehearse.provider.voice.SmallestTts;
import com.rehearse.provider.voice.SpeechmaticsTts;
import com.rehearse.provider.voice.VartaloopTts;
import com.rehearse.repository.DailyRepository;
import com.rehearse.repository.EnglishRepository;
import com.rehearse.repository.InterviewRepository;
import com.rehearse.repository.NoteRepository;
import com.rehearse.repository.ProblemRepository;
import com.rehearse.repository.ProgressRepository;
import com.rehearse.repository.RecordingRepository;
import com.rehearse.repository.ScorecardRepository;
import com.rehearse.repository.StudyRepository;
import com.rehearse.repository.SystemRepository;
import com.rehearse.repository.UsageRepository;
import com.rehearse.sandbox.Sandbox;
import com.rehearse.service.AiSettings;
import com.rehearse.service.CalendarService;
import com.rehearse.service.ChatProviderRegistry;
import com.rehearse.service.ChatService;
import com.rehearse.service.EnglishPatterns;
import com.rehearse.service.EnglishService;
import com.rehearse.service.ExplainService;
import com.rehearse.service.InterviewService;
import com.rehearse.service.JavaRunService;
import com.rehearse.service.MicService;
import com.rehearse.service.MicSettings;
import com.rehearse.service.Models;
import com.rehearse.service.MyAnswersService;
import com.rehearse.service.NoteService;
import com.rehearse.service.PdfJobService;
import com.rehearse.service.ProblemService;
import com.rehearse.service.ProgressService;
import com.rehearse.service.RevisionItems;
import com.rehearse.service.RevisionService;
import com.rehearse.service.RecordingService;
import com.rehearse.service.ScorecardService;
import com.rehearse.service.SqlRunService;
import com.rehearse.service.StudyService;
import com.rehearse.service.SpeechService;
import com.rehearse.service.SystemCheck;
import com.rehearse.worker.SpeechHelper;
import com.rehearse.service.SystemService;
import com.rehearse.service.TtsProviderRegistry;
import com.rehearse.service.Usage;
import com.rehearse.service.VoiceService;
import com.rehearse.service.VoiceSettings;

import java.nio.file.Path;
import java.time.Duration;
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
    public final ProblemService problems;
    public final NoteRepository notes;
    public final NoteService noteService;
    public final InterviewService interviewService;
    public final ProgressRepository progressFiles;
    public final ProgressService progress;
    public final ScorecardService scorecards;
    public final RecordingService recordings;
    public final StudyService study;
    public final RevisionItems revisionItems;
    public final RevisionService revision;
    public final MyAnswersService myAnswers;
    public final CalendarService calendar;
    public final EnglishPatterns englishPatterns;
    public final EnglishService english;
    public final ExplainService explain;
    public final SpeechService speech;
    public final SystemCheck systemCheck;
    public final SystemService system;
    public final VoiceService voices;
    public final MicService mic;

    /**
     * @param problemsDir the problem bank: the project's problems/ folder, or app/problems/ after install
     * @param runLimits   the sandbox's limits for code runs (tests use smaller ones)
     */
    public Services(AppContext app, Ai ai, PdfJobService.Settings pdfSettings, Path problemsDir,
            JavaRunService.Limits runLimits) {
        this.app = app;
        this.ai = ai;
        this.usage = new Usage(new UsageRepository(app.store), app.clock);
        this.sandbox = new Sandbox(ai.env, app.dirs.tmp().resolve("run"), null);
        this.pdf = new PdfJobService(app.dirs.tmp().resolve("pdf"), app.dirs.root().resolve("cache").resolve("pdfbox"),
                pdfSettings);
        this.chatProviders = chatProviders(app, ai);
        this.aiSettings = new AiSettings(ai.configFile, chatProviders);
        this.chat = new ChatService(aiSettings, chatProviders, usage);
        this.models = new Models(chatProviders);
        this.javaRuns = new JavaRunService(sandbox, runLimits);
        this.sqlRuns = new SqlRunService(sandbox, SqlRunService.Limits.defaults());
        this.problems = new ProblemService(new ProblemRepository(problemsDir));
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
        this.scorecards = new ScorecardService(new ScorecardRepository(app.store), notes, revisionItems,
                englishPatterns,
                progressFiles::topics, app.time);
        this.study = new StudyService(new StudyRepository(app.store), app.time);
        // The local voice and mic (VOICE-17): the helper's code sits in speech/ next to the problem bank (the project,
        // or app/ after install); its Python environment and models in the data folder's speech/.
        Path speechCode = problemsDir.toAbsolutePath().getParent().resolve("speech");
        SpeechHelper.Setup speechSetup = SpeechHelper.Setup.of(speechCode, app.dirs.root().resolve("speech"));
        this.speech = new SpeechService(new SpeechHelper(speechSetup, ai.env.vars(), Duration.ofMinutes(5)),
                ai.configFile);
        this.recordings = new RecordingService(new RecordingRepository(app.store), speech);
        // The first time it is set up, the voice and the mic on local system come first, once (VOICE-15, VOICE-16).
        Runnable placeLocal = this::placeLocal;
        this.voices = voices(ai, speech, placeLocal);
        this.mic = new MicService(new DeepgramStt(ai.upstream), new LocalStt(speech), placeLocal,
                new MicSettings(ai.configFile), ai.upstream, ai.env);
        this.systemCheck = new SystemCheck(ai.env, aiSettings, ai.upstream, sandbox, speech,
                app.dirs.tmp().resolve("check"));
        this.system = new SystemService(new SystemRepository(app.store, app.dirs, app.gate, app::migration),
                AppContext.VERSION, ai.env, notes);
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
    private static VoiceService voices(Ai ai, SpeechService speech, Runnable placeLocal) {
        VoiceSettings settings = new VoiceSettings(ai.configFile);
        TtsProviderRegistry registry = new TtsProviderRegistry(List.of(
                new LocalTts(speech),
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
        return new VoiceService(registry, settings, ai.env, placeLocal);
    }

    /** VOICE-15, VOICE-16: once, when the local engine is first found ready, its voice and mic come first. */
    private void placeLocal() {
        speech.placeOnce(() -> {
            voices.putFirst(LocalTts.ID);
            mic.choose(LocalStt.ID);
        });
    }

    /** Stops background work (PDF reading, the mic's streams) when the server stops. */
    public void close() {
        pdf.close();
        mic.close();
        speech.close();
    }
}
