package com.rehearse.features.ai;

import java.util.List;
import java.util.Map;

/**
 * The providers table, in the order AI settings shows it. The same as
 * server.py's PROVIDERS, plus the Free? column.
 */
public final class Providers {

        private Providers() {
        }

        private static Map<String, String> models(String fast, String main, String best) {
                return Map.of("fast", fast, "main", main, "best", best);
        }

        private static final Map<String, String> NONE = models("", "", "");

        public static final List<Provider> ALL = List.of(
                        new Provider("claude-code",
                                        "Claude (your subscription)",
                                        "claude-code",
                                        false,
                                        false,
                                        "",
                                        false,
                                        true,
                                        models("haiku", "sonnet", "opus"),
                                        "Uses your Claude subscription through the Claude Code app on this computer: no API key and no separate bill. "
                                                        + "Each interview turn counts like a chat message. If it says you are signed out, open a terminal, run claude and sign in.",
                                        "no",
                                        "Needs a Claude subscription.",
                                        null),
                        new Provider("anthropic",
                                        "Claude API (pay per use)",
                                        "anthropic",
                                        true,
                                        true,
                                        "https://api.anthropic.com",
                                        false,
                                        true,
                                        models("claude-haiku-5-5", "claude-opus-5-5", "claude-opus-5-5"),
                                        "Billed per use by Anthropic, separately from your Claude subscription. Sign in once in a terminal with "
                                                        + "\"ant auth login\" (no key to paste), or paste an API key from platform.claude.com. Best lets the AI think longer.",
                                        "no",
                                        "Pay for what you use.",
                                        "https://platform.claude.com"),
                        new Provider("openai",
                                        "OpenAI",
                                        "openai",
                                        true,
                                        true,
                                        "https://api.openai.com/v1",
                                        false,
                                        true,
                                        NONE,
                                        "Billed by OpenAI. Paste an API key from platform.openai.com, click Load model list, and pick at least a main model.",
                                        "no",
                                        "Pay for what you use.",
                                        "https://platform.openai.com/api-keys"),
                        new Provider("gemini",
                                        "Google Gemini",
                                        "gemini",
                                        true,
                                        true,
                                        "https://generativelanguage.googleapis.com/v1beta",
                                        false,
                                        true,
                                        NONE,
                                        "Paste an API key from Google AI Studio (aistudio.google.com), click Load model list, and pick at least a main model.",
                                        "yes",
                                        "Free with a daily limit.",
                                        "https://aistudio.google.com/apikey"),
                        new Provider("groq",
                                        "Groq",
                                        "openai",
                                        true,
                                        true,
                                        "https://api.groq.com/openai/v1",
                                        false,
                                        false,
                                        NONE,
                                        "Very fast replies. Paste an API key from console.groq.com, click Load model list, and pick at least a main model.",
                                        "yes",
                                        "Free with a daily limit.",
                                        "https://console.groq.com/keys"),
                        new Provider("openrouter",
                                        "OpenRouter",
                                        "openai",
                                        true,
                                        true,
                                        "https://openrouter.ai/api/v1",
                                        false,
                                        false,
                                        NONE,
                                        "One key for models from many companies. Paste a key from openrouter.ai, click Load model list, and pick at least a main model.",
                                        "some",
                                        "Some models are free, with a daily limit.",
                                        "https://openrouter.ai/keys"),
                        new Provider("mistral",
                                        "Mistral",
                                        "openai",
                                        true,
                                        true,
                                        "https://api.mistral.ai/v1",
                                        false,
                                        false,
                                        NONE,
                                        "Free mode for trying out: sign in at console.mistral.ai (a phone number is needed), create an API key, paste it, click Load model list, and pick at least a main model.",
                                        "yes",
                                        "Free mode with limits; a phone number is needed.",
                                        "https://console.mistral.ai/api-keys"),
                        new Provider("sambanova",
                                        "SambaNova",
                                        "openai",
                                        true,
                                        true,
                                        "https://api.sambanova.ai/v1",
                                        false,
                                        false,
                                        NONE,
                                        "Fast open models such as gpt-oss-120b. Paste an API key from cloud.sambanova.ai, click Load model list, and pick at least a main model.",
                                        "yes",
                                        "Free with limits.",
                                        "https://cloud.sambanova.ai/apis"),
                        new Provider("nvidia",
                                        "NVIDIA NIM",
                                        "openai",
                                        true,
                                        true,
                                        "https://integrate.api.nvidia.com/v1",
                                        false,
                                        false,
                                        NONE,
                                        "Many open models, free for trying out. Paste an API key from build.nvidia.com, click Load model list, and pick at least a main model.",
                                        "yes",
                                        "Free for trying out; limits are not published.",
                                        "https://build.nvidia.com/settings/api-keys"),
                        new Provider("cloudflare",
                                        "Cloudflare Workers AI",
                                        "openai",
                                        true,
                                        true,
                                        "",
                                        true,
                                        false,
                                        NONE,
                                        "Open models on Cloudflare. Enter your Account ID (Cloudflare dashboard: AI › Workers AI › Use REST API), paste an API token with Workers AI rights, then type the model name, such as @cf/meta/llama-3.3-70b-instruct-fp8-fast.",
                                        "yes",
                                        "Free: a daily amount (10,000 neurons).",
                                        "https://dash.cloudflare.com/profile/api-tokens",
                                        "https://api.cloudflare.com/client/v4/accounts/<account ID>/ai/v1"),
                        new Provider("cohere",
                                        "Cohere",
                                        "openai",
                                        true,
                                        true,
                                        "https://api.cohere.ai/compatibility/v1",
                                        false,
                                        false,
                                        NONE,
                                        "Cohere's models through its OpenAI-like API. Paste a trial key from dashboard.cohere.com, then load or type the model names, such as command-a-03-2025. The trial key allows about 1,000 calls a month, too few for daily interviews.",
                                        "yes",
                                        "Trial key: about 1,000 calls a month.",
                                        "https://dashboard.cohere.com/api-keys"),
                        new Provider("cerebras",
                                        "Cerebras",
                                        "openai",
                                        true,
                                        true,
                                        "https://api.cerebras.ai/v1",
                                        false,
                                        false,
                                        NONE,
                                        "Very fast replies. Paste an API key from cloud.cerebras.ai, click Load model list, and pick at least a main model.",
                                        "trial",
                                        "Trial credit only ($5 for 30 days, a card is needed), then pay per use.",
                                        "https://cloud.cerebras.ai"),
                        new Provider("qwen",
                                        "Qwen (Alibaba Model Studio)",
                                        "openai",
                                        true,
                                        true,
                                        "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
                                        false,
                                        false,
                                        NONE,
                                        "Qwen models from Alibaba Cloud's international (Singapore) service. Create an API key in Model Studio, paste it, click Load model list, and pick at least a main model.",
                                        "trial",
                                        "Free quota for new users, for 90 days, after identity checks.",
                                        "https://www.alibabacloud.com/help/en/model-studio/get-api-key"),
                        new Provider("deepseek",
                                        "DeepSeek",
                                        "openai",
                                        true,
                                        true,
                                        "https://api.deepseek.com/v1",
                                        false,
                                        false,
                                        NONE,
                                        "Billed by DeepSeek (prepaid, low prices). Paste an API key from platform.deepseek.com, click Load model list, and pick at least a main model. Its servers are in China.",
                                        "no",
                                        "Prepaid, low prices.",
                                        "https://platform.deepseek.com/api_keys"),
                        new Provider("perplexity",
                                        "Perplexity",
                                        "openai",
                                        true,
                                        true,
                                        "https://api.perplexity.ai",
                                        false,
                                        false,
                                        NONE,
                                        "Billed by Perplexity. Its Sonar models search the web for every answer, so replies are slower and cost more per call. Paste an API key, then type the model names, such as sonar.",
                                        "no",
                                        "Pay for what you use, plus a fee per request.",
                                        "https://www.perplexity.ai/account/api/keys"),
                        new Provider("huggingface",
                                        "Hugging Face",
                                        "openai",
                                        true,
                                        true,
                                        "https://router.huggingface.co/v1",
                                        false,
                                        false,
                                        NONE,
                                        "Many open models through one router. Paste an access token from huggingface.co (settings, Access Tokens), click Load model list, and pick at least a main model.",
                                        "depends",
                                        "Small or no free credits on a free account.",
                                        "https://huggingface.co/settings/tokens"),
                        new Provider("ollama",
                                        "Ollama (free, on this computer)",
                                        "ollama",
                                        false,
                                        false,
                                        "http://127.0.0.1:11434/v1",
                                        true,
                                        false,
                                        NONE,
                                        "Runs a model on this computer for free. Install Ollama from ollama.com, download a model with \"ollama pull\", "
                                                        + "then click Load model list and pick it. Small models ask weaker follow-up questions.",
                                        "yes",
                                        "Free on this computer, no daily limit.",
                                        "https://ollama.com/download"),
                        new Provider("custom",
                                        "Other (OpenAI-compatible)",
                                        "openai",
                                        true,
                                        false,
                                        "",
                                        true,
                                        false,
                                        NONE,
                                        "Any server that speaks the OpenAI chat API, such as LM Studio or vLLM. Enter its base URL (usually ending in /v1), "
                                                        + "a key if it needs one, then load and pick a model.",
                                        "depends",
                                        "Depends on the server.",
                                        null));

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
                        Map.entry("claude-code", "subscription"), Map.entry("anthropic", "paid"), Map.entry("openai", "paid"),
                        Map.entry("gemini", "day"), Map.entry("groq", "day"), Map.entry("openrouter", "day"), Map.entry("sambanova", "day"),
                        Map.entry("cloudflare", "day"), Map.entry("mistral", "month"), Map.entry("cohere", "month"),
                        Map.entry("huggingface", "month"), Map.entry("cerebras", "once"), Map.entry("qwen", "once"),
                        Map.entry("nvidia", "minute"), Map.entry("deepseek", "paid"), Map.entry("perplexity", "paid"),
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
                        "openrouter", new Published(50, 0, "OpenRouter's free models: 50 requests a day (1,000 after buying 10 credits), refills at midnight UTC. OpenRouter also tells the app its own number."),
                        "sambanova", new Published(20, 200_000, "SambaNova's free tier: 20 requests and 200,000 tokens a day per model. SambaNova also tells its limit in every reply."),
                        "cerebras", new Published(0, 1_000_000, "Cerebras' free trial: 1 million tokens a day, with $5 of credits for 30 days."),
                        "cohere", new Published(0, 0, "Cohere's trial key: 1,000 calls a month, 20 a minute. Cohere does not say how many are left."),
                        "gemini", new Published(0, 0, "Google does not publish Gemini's free limits. Gemini tells its daily limit when it is reached; the app keeps it. It refills at midnight Pacific time (13:30 in India)."),
                        "groq", new Published(0, 0, "Groq tells its limit in every reply."),
                        "mistral", new Published(0, 0, "Mistral tells what is left in its replies."));

        /** The user's own AI (AI-37): OpenAI-compatible, editable address, key optional. */
        public static Provider own(String id, String name) {
                return new Provider(id, name, "openai", true, false, "", true, false, NONE,
                                "Added by you: any service that speaks the OpenAI chat API. Paste a key if it needs one, then load or type the model names.",
                                "depends", "Added by you.", null, "https://example.com/v1");
        }

        public static Provider find(String id) {
                for (Provider p : ALL) {
                        if (p.id().equals(id)) {
                                return p;
                        }
                }
                return null;
        }
}
