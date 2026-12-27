package com.rehearse.provider.ai;

import com.rehearse.service.AnthropicAuth;
import com.rehearse.service.ChatProviderRegistry;
import com.rehearse.service.Upstream;
import java.util.List;

/** The HTTP providers in the order app/Services lists them, for tests that call them without a server. */
public final class TestChatProviders {

    private TestChatProviders() {
    }

    public static ChatProviderRegistry http(Upstream upstream, AnthropicAuth anthropic) {
        return new ChatProviderRegistry(List.of(
                new AnthropicProvider(upstream, anthropic),
                new CloudflareProvider(upstream),
                new OpenRouterProvider(upstream),
                new OpenAiCompatibleProvider(upstream),
                new OllamaProvider(upstream),
                new GeminiProvider(upstream)));
    }
}
