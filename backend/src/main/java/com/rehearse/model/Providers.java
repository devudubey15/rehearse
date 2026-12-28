package com.rehearse.model;

import java.util.List;
import java.util.Map;

/**
 * The providers table, in the order AI settings shows it (docs/product/07-ai.md). Each row starts as an
 * OpenAI-compatible provider that needs a key, and says only what is different.
 */
public final class Providers {

    private Providers() {
    }

    private static Map<String, String> models(String fast, String main, String best) {
        return Map.of("fast", fast, "main", main, "best", best);
    }

    /** No default models: the user loads the list and picks. */
    private static final Map<String, String> NONE = models("", "", "");

    public static final List<Provider> ALL = List.of(
            row("claude-code", "Claude (your subscription)")
                    .kind("claude-code")
                    .noKey()
                    .vision()
                    .models("haiku", "sonnet", "opus")
                    .help("Uses your Claude subscription through the Claude Code app on this computer: no API key "
                            + "and no separate bill. Each interview turn counts like a chat message. If it says you "
                            + "are "
                            + "signed out, open a terminal, run claude and sign in.")
                    .free("no", "Needs a Claude subscription.")
                    .build(),
            row("anthropic", "Claude API (pay per use)")
                    .kind("anthropic")
                    .base("https://api.anthropic.com")
                    .vision()
                    .models("claude-haiku-5-5", "claude-opus-5-5", "claude-opus-5-5")
                    .help("Billed per use by Anthropic, separately from your Claude subscription. Sign in once in a "
                            + "terminal with \"ant auth login\" (no key to paste), or paste an API key from "
                            + "platform.claude.com. Best lets the AI think longer.")
                    .free("no", "Pay for what you use.")
                    .keyUrl("https://platform.claude.com")
                    .build(),
            row("openai", "OpenAI")
                    .base("https://api.openai.com/v1")
                    .vision()
                    .help("Billed by OpenAI. Paste an API key from platform.openai.com, click Load model list, and "
                            + "pick at least a main model.")
                    .free("no", "Pay for what you use.")
                    .keyUrl("https://platform.openai.com/api-keys")
                    .build(),
            row("gemini", "Google Gemini")
                    .kind("gemini")
                    .base("https://generativelanguage.googleapis.com/v1beta")
                    .vision()
                    .help("Paste an API key from Google AI Studio (aistudio.google.com), click Load model list, and "
                            + "pick at least a main model.")
                    .free("yes", "Free with a daily limit.")
                    .keyUrl("https://aistudio.google.com/apikey")
                    .build(),
            row("groq", "Groq")
                    .base("https://api.groq.com/openai/v1")
                    .help("Very fast replies. Paste an API key from console.groq.com, click Load model list, and "
                            + "pick at least a main model.")
                    .free("yes", "Free with a daily limit.")
                    .keyUrl("https://console.groq.com/keys")
                    .build(),
            row("openrouter", "OpenRouter")
                    .base("https://openrouter.ai/api/v1")
                    .help("One key for models from many companies. Paste a key from openrouter.ai, click Load model "
                            + "list, and pick at least a main model.")
                    .free("some", "Some models are free, with a daily limit.")
                    .keyUrl("https://openrouter.ai/keys")
                    .build(),
            row("mistral", "Mistral")
                    .base("https://api.mistral.ai/v1")
                    .help("Free mode for trying out: sign in at console.mistral.ai (a phone number is needed), "
                            + "create an API key, paste it, click Load model list, and pick at least a main model.")
                    .free("yes", "Free mode with limits; a phone number is needed.")
                    .keyUrl("https://console.mistral.ai/api-keys")
                    .build(),
            row("sambanova", "SambaNova")
                    .base("https://api.sambanova.ai/v1")
                    .help("Fast open models such as gpt-oss-120b. Paste an API key from cloud.sambanova.ai, click "
                            + "Load model list, and pick at least a main model.")
                    .free("yes", "Free with limits.")
                    .keyUrl("https://cloud.sambanova.ai/apis")
                    .build(),
            row("nvidia", "NVIDIA NIM")
                    .base("https://integrate.api.nvidia.com/v1")
                    .help("Many open models, free for trying out. Paste an API key from build.nvidia.com, click "
                            + "Load model list, and pick at least a main model.")
                    .free("yes", "Free for trying out; limits are not published.")
                    .keyUrl("https://build.nvidia.com/settings/api-keys")
                    .build(),
            row("cloudflare", "Cloudflare Workers AI")
                    .editableBase()
                    .baseHint("https://api.cloudflare.com/client/v4/accounts/<account ID>/ai/v1")
                    .help("Open models on Cloudflare. Enter your Account ID (Cloudflare dashboard: AI › Workers AI "
                            + "› Use REST API), paste an API token with Workers AI rights, then type the model name, "
                            + "such as @cf/meta/llama-3.3-70b-instruct-fp8-fast.")
                    .free("yes", "Free: a daily amount (10,000 neurons).")
                    .keyUrl("https://dash.cloudflare.com/profile/api-tokens")
                    .build(),
            row("cohere", "Cohere")
                    .base("https://api.cohere.ai/compatibility/v1")
                    .help("Cohere's models through its OpenAI-like API. Paste a trial key from "
                            + "dashboard.cohere.com, then load or type the model names, such as command-a-03-2025. The "
                            + "trial key allows about 1,000 calls a month, too few for daily interviews.")
                    .free("yes", "Trial key: about 1,000 calls a month.")
                    .keyUrl("https://dashboard.cohere.com/api-keys")
                    .build(),
            row("cerebras", "Cerebras")
                    .base("https://api.cerebras.ai/v1")
                    .help("Very fast replies. Paste an API key from cloud.cerebras.ai, click Load model list, and "
                            + "pick at least a main model.")
                    .free("trial", "Trial credit only ($5 for 30 days, a card is needed), then pay per use.")
                    .keyUrl("https://cloud.cerebras.ai")
                    .build(),
            row("qwen", "Qwen (Alibaba Model Studio)")
                    .base("https://dashscope-intl.aliyuncs.com/compatible-mode/v1")
                    .help("Qwen models from Alibaba Cloud's international (Singapore) service. Create an API key in "
                            + "Model Studio, paste it, click Load model list, and pick at least a main model.")
                    .free("trial", "Free quota for new users, for 90 days, after identity checks.")
                    .keyUrl("https://www.alibabacloud.com/help/en/model-studio/get-api-key")
                    .build(),
            row("deepseek", "DeepSeek")
                    .base("https://api.deepseek.com/v1")
                    .help("Billed by DeepSeek (prepaid, low prices). Paste an API key from platform.deepseek.com, "
                            + "click Load model list, and pick at least a main model. Its servers are in China.")
                    .free("no", "Prepaid, low prices.")
                    .keyUrl("https://platform.deepseek.com/api_keys")
                    .build(),
            row("perplexity", "Perplexity")
                    .base("https://api.perplexity.ai")
                    .help("Billed by Perplexity. Its Sonar models search the web for every answer, so replies are "
                            + "slower and cost more per call. Paste an API key, then type the model names, such as "
                            + "sonar.")
                    .free("no", "Pay for what you use, plus a fee per request.")
                    .keyUrl("https://www.perplexity.ai/account/api/keys")
                    .build(),
            row("huggingface", "Hugging Face")
                    .base("https://router.huggingface.co/v1")
                    .help("Many open models through one router. Paste an access token from huggingface.co "
                            + "(settings, Access Tokens), click Load model list, and pick at least a main model.")
                    .free("depends", "Small or no free credits on a free account.")
                    .keyUrl("https://huggingface.co/settings/tokens")
                    .build(),
            row("ollama", "Ollama (free, on this computer)")
                    .kind("ollama")
                    .noKey()
                    .base("http://127.0.0.1:11434/v1")
                    .editableBase()
                    .help("Runs a model on this computer for free. Install Ollama from ollama.com, download a model "
                            + "with \"ollama pull\", then click Load model list and pick it. Small models ask weaker "
                            + "follow-up questions.")
                    .free("yes", "Free on this computer, no daily limit.")
                    .keyUrl("https://ollama.com/download")
                    .build(),
            row("custom", "Other (OpenAI-compatible)")
                    .keyOptional()
                    .editableBase()
                    .help("Any server that speaks the OpenAI chat API, such as LM Studio or vLLM. Enter its base "
                            + "URL (usually ending in /v1), a key if it needs one, then load and pick a model.")
                    .free("depends", "Depends on the server.")
                    .build());

    /** Starts one row of the table: an OpenAI-compatible provider that needs a key, until the row says otherwise. */
    private static Row row(String id, String name) {
        return new Row(id, name);
    }

    /** One provider being written down; each method changes one thing from the usual, build() makes it. */
    private static final class Row {
        private final String id;
        private final String name;
        private String kind = "openai";
        private boolean needsKey = true;
        private boolean keyRequired = true;
        private String base = "";
        private boolean editableBase;
        private String baseHint;
        private boolean vision;
        private Map<String, String> models = NONE;
        private String help;
        private String free;
        private String freeNote;
        private String keyUrl;

        private Row(String id, String name) {
            this.id = id;
            this.name = name;
        }

        /** How the server talks to it, when it is not the OpenAI API (claude-code, anthropic, gemini, ollama). */
        Row kind(String kind) {
            this.kind = kind;
            return this;
        }

        /** It works without any key. */
        Row noKey() {
            needsKey = false;
            keyRequired = false;
            return this;
        }

        /** It takes a key but works without one. */
        Row keyOptional() {
            keyRequired = false;
            return this;
        }

        Row base(String base) {
            this.base = base;
            return this;
        }

        /** The user may change the address. */
        Row editableBase() {
            editableBase = true;
            return this;
        }

        /** An example address, shown in the empty box. */
        Row baseHint(String hint) {
            baseHint = hint;
            return this;
        }

        /** It can read pictures (scanned PDF pages). */
        Row vision() {
            vision = true;
            return this;
        }

        Row models(String fast, String main, String best) {
            models = Providers.models(fast, main, best);
            return this;
        }

        /** The line AI settings shows under the provider. */
        Row help(String help) {
            this.help = help;
            return this;
        }

        /** Whether it is free (yes, no, some, trial or depends) and one line about it (AI-33). */
        Row free(String free, String note) {
            this.free = free;
            this.freeNote = note;
            return this;
        }

        /** Where the user gets a key. */
        Row keyUrl(String url) {
            keyUrl = url;
            return this;
        }

        Provider build() {
            return new Provider(id, name, kind, needsKey, keyRequired, base, editableBase, vision, models, help, free,
                    freeNote, keyUrl, baseHint);
        }
    }


    /**
     * The suggested free setup (AI-33). Draft until the AI tests decide the order
     * (AI-24, AI-26).
     */
    public static final String FREE_MAIN = "gemini";
    public static final List<String> FREE_BACKUPS = List.of("groq", "openrouter", "ollama");

    /**
     * When each provider's free amount comes back (AI-42): day, month, once, minute, paid, subscription or none.
     * From the providers table and their pricing pages (2026-12-26); an AI the user added has none.
     */
    public static final Map<String, String> LIMIT_EVERY = Map.ofEntries(
            Map.entry("claude-code", "subscription"),
            Map.entry("anthropic", "paid"),
            Map.entry("openai", "paid"),
            Map.entry("deepseek", "paid"),
            Map.entry("perplexity", "paid"),
            Map.entry("gemini", "day"),
            Map.entry("groq", "day"),
            Map.entry("openrouter", "day"),
            Map.entry("sambanova", "day"),
            Map.entry("cloudflare", "day"),
            Map.entry("mistral", "month"),
            Map.entry("cohere", "month"),
            Map.entry("huggingface", "month"),
            Map.entry("cerebras", "once"),
            Map.entry("qwen", "once"),
            Map.entry("nvidia", "minute"),
            Map.entry("ollama", "none"));

    /** Where a provider shows its limits, for the ones that do not report them in replies (AI-38). */
    public static final Map<String, String> LIMITS_URL = Map.of(
            "gemini", "https://ai.google.dev/gemini-api/docs/rate-limits",
            "groq", "https://console.groq.com/settings/limits",
            "openrouter", "https://openrouter.ai/docs/api-reference/limits",
            "mistral", "https://admin.mistral.ai/plateforme/limits",
            "cerebras", "https://inference-docs.cerebras.ai/support/rate-limits",
            "cloudflare", "https://developers.cloudflare.com/workers-ai/platform/pricing/");

    /**
     * The free limits providers publish, read on 2026-12-24 (AI-32, decided on 2026-12-24: the limit comes from
     * the AI, never typed). Used only while the AI itself has not told a limit: {requestsPerDay, tokensPerDay}
     * (0 when not a daily number), and one line for the page.
     */
    public record Published(long requestsPerDay, long tokensPerDay, String note) {
    }

    public static final Map<String, Published> PUBLISHED = Map.of(
            "openrouter", new Published(50, 0,
                    "OpenRouter's free models: 50 requests a day (1,000 after buying 10 credits), refills at "
                    + "midnight UTC. OpenRouter also tells the app its own number."),
            "sambanova", new Published(20, 200_000,
                    "SambaNova's free tier: 20 requests and 200,000 tokens a day per model. SambaNova also tells "
                    + "its limit in every reply."),
            "cerebras", new Published(0, 1_000_000,
                    "Cerebras' free trial: 1 million tokens a day, with $5 of credits for 30 days."),
            "cohere", new Published(0, 0,
                    "Cohere's trial key: 1,000 calls a month, 20 a minute. Cohere does not say how many are left."),
            "gemini", new Published(0, 0,
                    "Google does not publish Gemini's free limits. Gemini tells its daily limit when it is "
                    + "reached; the app keeps it. It refills at midnight Pacific time (13:30 in India)."),
            "groq", new Published(0, 0, "Groq tells its limit in every reply."),
            "mistral", new Published(0, 0, "Mistral tells what is left in its replies."));

    /** The user's own AI (AI-37): OpenAI-compatible, editable address, key optional. */
    public static Provider own(String id, String name) {
        return row(id, name)
                .keyOptional()
                .editableBase()
                .baseHint("https://example.com/v1")
                .help("Added by you: any service that speaks the OpenAI chat API. Paste a key if it needs one, then "
                        + "load or type the model names.")
                .free("depends", "Added by you.")
                .build();
    }

    /** The table's provider with this id, or null. */
    public static Provider find(String id) {
        for (Provider p : ALL) {
            if (p.id().equals(id)) {
                return p;
            }
        }
        return null;
    }
}
