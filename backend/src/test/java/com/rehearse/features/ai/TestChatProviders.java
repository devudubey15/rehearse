package com.rehearse.features.ai;

import com.rehearse.features.ai.provider.AnthropicProvider;
import com.rehearse.features.ai.provider.CloudflareProvider;
import com.rehearse.features.ai.provider.GeminiProvider;
import com.rehearse.features.ai.provider.OllamaProvider;
import com.rehearse.features.ai.provider.OpenAiCompatibleProvider;
import com.rehearse.features.ai.provider.OpenRouterProvider;

import java.util.List;

/** The HTTP providers in the order app/Services lists them, for tests that call them without a server. */
final class TestChatProviders {

    private TestChatProviders() {
    }

    static ChatProviderRegistry http(Upstream upstream, AnthropicAuth anthropic) {
        return new ChatProviderRegistry(List.of(
                new AnthropicProvider(upstream, anthropic),
                new CloudflareProvider(upstream),
                new OpenRouterProvider(upstream),
                new OpenAiCompatibleProvider(upstream),
                new OllamaProvider(upstream),
                new GeminiProvider(upstream)));
    }
}
