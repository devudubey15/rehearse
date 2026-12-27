package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.model.Provider;
import com.rehearse.model.Providers;
import com.rehearse.repository.ConfigFile;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The AI settings in ~/.config/rehearse/config.json (mode 600, folder mode 700, SEC-05): each
 * provider's base address, models and API key, plus the backup list ("chain"). The same file and
 * shape as server.py, so the two servers can replace each other.
 *
 * API keys stay inside this class and the provider calls. {@link #view} is what the page sees, and it
 * never holds a key: only "hasKey" (AI-03).
 *
 * The rules that differ per AI (which need no key, which take several accounts, which address is right, which goes
 * last) come from each AI's {@link ChatProvider}, so this class names none. The file itself is {@link ConfigFile}.
 */
public final class AiSettings {

    private static final Pattern BASE_URL = Pattern.compile("^https?://[^\\s/]+");
    /** An added account (AI-36): the provider's id, a dot and its number from 2. */
    private static final Pattern EXTRA = Pattern.compile("^(.+)\\.([2-9])$");
    static final int MAX_ACCOUNTS = 9;
    static final int MAX_OWN = 20;

    /**
     * One account (AI-36): a provider plus its own saved settings. A provider's first account has the provider's
     * id and number 1; an added one is "<provider>.<n>".
     */
    public record Account(String id, Provider provider, int number, ObjectNode saved) {
        public String name() {
            return number == 1 ? provider.name() : provider.name() + " " + number;
        }

        public boolean extra() {
            return number > 1;
        }

        /** The key, or null. Only for the provider calls; never put it in a reply or the log. */
        public String key() {
            String k = saved.path("key").asText("");
            return k.isEmpty() ? null : k;
        }

        @Override
        public String toString() {
            return "Account[" + id + "]";
        }
    }

    private final ConfigFile file;
    private final ChatProviderRegistry providers;

    public AiSettings(ConfigFile file, ChatProviderRegistry providers) {
        this.file = file;
        this.providers = providers;
    }

    /** The saved settings, or {} when there are none or the file is damaged. */
    public ObjectNode read() {
        return file.read();
    }

    private void write(ObjectNode conf) {
        file.write(conf);
    }

    /** One provider's saved settings (base, models, key), or {}. */
    public ObjectNode saved(String providerId) {
        return saved(read(), providerId);
    }

    static ObjectNode saved(ObjectNode conf, String providerId) {
        JsonNode pc = conf.path("providers").get(providerId);
        return pc instanceof ObjectNode o ? o : Json.MAPPER.createObjectNode();
    }

    /** The key for a provider, or null. Only for the provider calls; never put it in a reply or the log. */
    public String key(String providerId) {
        String k = saved(providerId).path("key").asText("");
        return k.isEmpty() ? null : k;
    }

    // ---------- accounts and the user's own AIs (AI-36, AI-37) ----------

    /** The user's own AIs (AI-37), from "added": OpenAI-compatible, editable address, key optional. */
    static List<Provider> own(ObjectNode conf) {
        List<Provider> out = new ArrayList<>();
        conf.path("added").properties().forEach(e -> {
            String id = e.getKey();
            String name = e.getValue().path("name").asText("").strip();
            if (id.startsWith("my-") && !name.isEmpty() && Providers.find(id) == null) {
                out.add(Providers.own(id, name));
            }
        });
        return out;
    }

    /** Every provider: the table, then the user's own. */
    static List<Provider> allProviders(ObjectNode conf) {
        List<Provider> out = new ArrayList<>(Providers.ALL);
        out.addAll(own(conf));
        return out;
    }

    static Provider findProvider(ObjectNode conf, String id) {
        if (id == null) {
            return null;
        }
        for (Provider p : allProviders(conf)) {
            if (p.id().equals(id)) {
                return p;
            }
        }
        return null;
    }

    /** Every account, in the order the page shows them: each provider, then its added accounts by number. */
    public List<Account> accounts() {
        return accounts(read());
    }

    List<Account> accounts(ObjectNode conf) {
        List<Account> out = new ArrayList<>();
        for (Provider p : allProviders(conf)) {
            out.add(new Account(p.id(), p, 1, saved(conf, p.id())));
            if (!manyAccounts(p)) {
                continue;
            }
            for (int n = 2; n <= MAX_ACCOUNTS; n++) {
                String id = p.id() + "." + n;
                if (conf.path("providers").get(id) instanceof ObjectNode pc && p.id().equals(pc.path("provider").asText())) {
                    out.add(new Account(id, p, n, pc));
                }
            }
        }
        return out;
    }

    /** The account with this id, or null. */
    public Account account(String id) {
        return account(read(), id);
    }

    Account account(ObjectNode conf, String id) {
        if (id == null) {
            return null;
        }
        Provider p = findProvider(conf, id);
        if (p != null) {
            return new Account(id, p, 1, saved(conf, id));
        }
        Matcher m = EXTRA.matcher(id);
        if (!m.matches()) {
            return null;
        }
        Provider base = findProvider(conf, m.group(1));
        if (base == null || !manyAccounts(base)) {
            return null;
        }
        if (conf.path("providers").get(id) instanceof ObjectNode pc && base.id().equals(pc.path("provider").asText())) {
            return new Account(id, base, Integer.parseInt(m.group(2)), pc);
        }
        return null;
    }

    private Account known(ObjectNode conf, String id) {
        Account a = account(conf, id);
        if (a == null) {
            throw ApiException.badRequest("Unknown AI provider.");
        }
        return a;
    }

    /**
     * POST /api/config/{account}/accounts (AI-36): the provider's next account, with the models (and address) of
     * the account it was added from and no key, placed in the chain just after the provider's last account.
     */
    public Map.Entry<String, List<String>> addAccount(String fromId) {
        synchronized (file) {
            ObjectNode conf = read();
            Account from = known(conf, fromId);
            Provider p = from.provider();
            if (!manyAccounts(p)) {
                throw ApiException.badRequest("This AI has only one account.");
            }
            int n = 2;
            while (n <= MAX_ACCOUNTS && conf.path("providers").has(p.id() + "." + n)) {
                n++;
            }
            if (n > MAX_ACCOUNTS) {
                throw ApiException.badRequest("At most " + MAX_ACCOUNTS + " accounts for one AI.");
            }
            String id = p.id() + "." + n;
            ObjectNode pc = Json.MAPPER.createObjectNode();
            pc.put("provider", p.id());
            ObjectNode models = pc.putObject("models");
            models(p, from.saved()).forEach(models::put);
            if (p.editableBase()) {
                pc.put("base", base(p, from.saved()));
            }
            providers(conf).set(id, pc);
            List<String> list = chain(conf);
            int at = -1;
            for (int i = 0; i < list.size(); i++) {
                Account a = account(conf, list.get(i));
                if (a != null && a.provider().id().equals(p.id())) {
                    at = i;
                }
            }
            if (at >= 0) {
                list.add(at + 1, id);
            } else {
                list.add(id);
            }
            saveChain(conf, lastResortsLast(conf, list));
            write(conf);
            return Map.entry(id, chain(conf));
        }
    }

    /** POST /api/config/providers (AI-37): {name, base}. Returns the new id and the chain. */
    public Map.Entry<String, List<String>> addOwn(JsonNode body) {
        synchronized (file) {
            String name = body == null ? "" : body.path("name").asText("").strip().replaceAll("\\s+", " ");
            String base = body == null ? "" : body.path("base").asText("").strip();
            if (name.isEmpty() || name.length() > 40) {
                throw ApiException.badRequest("Give the AI a name of 1 to 40 characters.");
            }
            if (base.length() > 500 || !BASE_URL.matcher(base).find()) {
                throw ApiException.badRequest("The address must start with http:// or https://.");
            }
            ObjectNode conf = read();
            for (Provider p : allProviders(conf)) {
                if (p.name().equalsIgnoreCase(name)) {
                    throw ApiException.badRequest("An AI with this name is already in the list.");
                }
            }
            if (own(conf).size() >= MAX_OWN) {
                throw ApiException.badRequest("At most " + MAX_OWN + " AIs of your own.");
            }
            String slug = name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("^-+|-+$", "");
            if (slug.isEmpty()) {
                slug = "ai";
            }
            slug = slug.length() > 40 ? slug.substring(0, 40) : slug;
            String id = "my-" + slug;
            for (int i = 2; findProvider(conf, id) != null || conf.path("added").has(id); i++) {
                id = "my-" + slug + "-" + i;
            }
            ObjectNode added = conf.get("added") instanceof ObjectNode o ? o : conf.putObject("added");
            added.putObject(id).put("name", name);
            ObjectNode pc = Json.MAPPER.createObjectNode();
            pc.put("base", base);
            pc.putObject("models").put("fast", "").put("main", "").put("best", "");
            providers(conf).set(id, pc);
            List<String> list = chain(conf);
            list.add(id);
            saveChain(conf, lastResortsLast(conf, list));
            write(conf);
            return Map.entry(id, chain(conf));
        }
    }

    private static ObjectNode providers(ObjectNode conf) {
        return conf.get("providers") instanceof ObjectNode o ? o : conf.putObject("providers");
    }

    private static void saveChain(ObjectNode conf, List<String> list) {
        ArrayNode chain = conf.putArray("chain");
        list.forEach(chain::add);
    }

    /** Whether "Add another key" makes sense for this AI (AI-36). */
    private boolean manyAccounts(Provider p) {
        return providers.find(p).manyAccounts();
    }

    /** The last resorts (Ollama on this computer, AI-20) go to the end of the backup list. */
    private List<String> lastResortsLast(ObjectNode conf, List<String> list) {
        List<String> out = new ArrayList<>();
        List<String> last = new ArrayList<>();
        for (String id : list) {
            Account a = account(conf, id);
            (a != null && providers.find(a.provider()).lastResort() ? last : out).add(id);
        }
        out.addAll(last);
        return out;
    }

    // ---------- what the page sees ----------

    /** The models in use: the saved one for each slot, or the provider's default. */
    public static Map<String, String> models(Provider p, ObjectNode pc) {
        Map<String, String> out = new LinkedHashMap<>();
        for (String slot : List.of("fast", "main", "best")) {
            String saved = pc.path("models").path(slot).asText("").strip();
            out.put(slot, saved.isEmpty() ? p.models().get(slot) : saved);
        }
        return out;
    }

    public static String base(Provider p, ObjectNode pc) {
        String saved = p.editableBase() ? pc.path("base").asText("").strip() : "";
        return saved.isEmpty() ? p.base() : saved;
    }

    /**
     * What the last check of this account found (AI-10, decided on 2026-12-24: "Ready" only after a check
     * passed): "ok" when a model worked, "bad_key" when the key was not accepted, "needs_plan" when the provider
     * answered 402 (the account needs a subscription, a payment method or credit), "failed" when no model
     * worked, "not_checked" when it was never checked (or the key changed since).
     */
    public static String checkState(ObjectNode pc) {
        JsonNode checked = pc.path("checked");
        if (!checked.isObject() || checked.isEmpty()) {
            return "not_checked";
        }
        boolean badKey = false;
        boolean needsPlan = false;
        for (JsonNode one : checked) {
            if (one.path("ok").asBoolean(false)) {
                return "ok";
            }
            badKey |= "bad_key".equals(one.path("code").asText(""));
            needsPlan |= "needs_plan".equals(one.path("code").asText(""));
        }
        return badKey ? "bad_key" : needsPlan ? "needs_plan" : "failed";
    }

    /** A chat found the key no longer accepted: every checked model of the account is marked so (AI-10). */
    public void markBadKey(String accountId) {
        synchronized (file) {
            ObjectNode conf = read();
            Account a = account(conf, accountId);
            if (a == null) {
                return;
            }
            ObjectNode pc = saved(conf, a.id()).deepCopy();
            if (!(pc.get("checked") instanceof ObjectNode checked) || checked.isEmpty()) {
                return;
            }
            long now = System.currentTimeMillis();
            checked.fields().forEachRemaining(e -> {
                if (e.getValue() instanceof ObjectNode one) {
                    one.put("ok", false);
                    one.put("code", "bad_key");
                    one.put("at", now);
                }
            });
            providers(conf).set(a.id(), pc);
            write(conf);
        }
    }

    /** Why a provider cannot be used yet (AI-10), or null when it is ready. */
    public String notReady(Provider p, ObjectNode pc) {
        ChatProvider c = providers.find(p);
        String tool = c.missingTool();
        if (tool != null) {
            return tool;
        }
        if (!c.needsSettings()) {
            return null;
        }
        boolean hasKey = !pc.path("key").asText("").isEmpty();
        if (p.keyRequired() && !hasKey && !c.signedIn()) {
            return "no_key";
        }
        String b = base(p, pc);
        if (b.isEmpty() || b.contains("<") || c.badBase(b) != null) {
            return "no_base"; // also an address the AI cannot use, such as Cloudflare's without an account ID (AI-40)
        }
        if (models(p, pc).values().stream().allMatch(String::isEmpty)) {
            return "no_model";
        }
        return null;
    }

    /** GET /api/config: today's shape plus the new fields (docs/api/06-settings-and-ai.md). Never a key. */
    public ObjectNode view() {
        ObjectNode conf = read();
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("providers");
        for (Account a : accounts(conf)) {
            list.add(view(a, conf));
        }
        ArrayNode chain = out.putArray("chain");
        chain(conf).forEach(chain::add);
        ObjectNode free = out.putObject("freeSetup");
        free.put("main", Providers.FREE_MAIN);
        ArrayNode backups = free.putArray("backups");
        Providers.FREE_BACKUPS.forEach(backups::add);
        return out;
    }

    ObjectNode view(Account a, ObjectNode conf) {
        Provider p = a.provider();
        ObjectNode pc = a.saved();
        String notReady = notReady(p, pc);
        ObjectNode v = Json.MAPPER.createObjectNode();
        v.put("id", p.id());
        v.put("account", a.id());
        v.put("name", a.name());
        v.put("extra", a.extra());
        v.put("userAdded", p.id().startsWith("my-"));
        long count = accounts(conf).stream().filter(x -> x.provider().id().equals(p.id())).count();
        v.put("canAddAccount", manyAccounts(p) && count < MAX_ACCOUNTS);
        v.put("baseHint", p.baseHint());
        v.put("limitsUrl", Providers.LIMITS_URL.get(p.id()));
        Providers.Published pub = Providers.PUBLISHED.get(p.id());
        if (pub != null) {
            v.put("limitNote", pub.note());
        } else {
            v.putNull("limitNote");
        }
        v.set("checked", pc.get("checked") instanceof ObjectNode c ? c.deepCopy() : Json.MAPPER.createObjectNode());
        v.put("needsKey", p.needsKey());
        v.put("hasKey", !pc.path("key").asText("").isEmpty());
        v.put("base", base(p, pc));
        v.put("editableBase", p.editableBase());
        ObjectNode m = v.putObject("models");
        models(p, pc).forEach(m::put);
        v.put("vision", p.vision());
        v.put("help", p.help());
        v.put("ready", notReady == null);
        v.put("notReady", notReady);
        v.put("check", checkState(pc));
        v.put("free", p.free());
        v.put("freeNote", p.freeNote());
        String every = Providers.LIMIT_EVERY.get(p.id());
        if (every == null) {
            v.putNull("limitEvery");
        } else {
            v.put("limitEvery", every);
        }
        v.put("keyUrl", p.keyUrl());
        v.putNull("training"); // PRIV-08: filled in once each provider's policy has been checked
        return v;
    }

    // ---------- saving ----------

    /** POST /api/config: one provider's base, models and (optional) key. */
    public void save(ObjectNode body) {
        synchronized (file) {
            ObjectNode conf = read();
            Account a = known(conf, body.path("provider").asText(null));
            Provider p = a.provider();
            ObjectNode providers = providers(conf);
            ObjectNode pc = a.saved().deepCopy();
            ObjectNode models = pc.putObject("models");
            for (String slot : List.of("fast", "main", "best")) {
                JsonNode m = body.path("models").get(slot);
                String s = m == null || m.isNull() ? "" : m.isTextual() ? m.asText() : m.toString();
                models.put(slot, clip(s.strip(), 200));
            }
            if (p.editableBase()) {
                String base = clip(body.path("base").asText("").strip(), 500);
                if (!base.isEmpty() && !BASE_URL.matcher(base).find()) {
                    throw ApiException.badRequest("The base URL must start with http:// or https://.");
                }
                String bad = base.isEmpty() ? null : this.providers.find(p).badBase(base);
                if (bad != null) {
                    throw ApiException.badRequest(bad);
                }
                pc.put("base", base);
            }
            JsonNode key = body.get("key");
            if (key != null && key.isTextual() && !key.asText().isBlank()) {
                String k = clip(key.asText().strip(), 1000);
                if (!k.equals(pc.path("key").asText(""))) {
                    pc.remove("checked"); // a new key is not checked yet
                }
                pc.put("key", k);
            }
            providers.set(a.id(), pc);
            write(conf);
        }
    }

    /** Keeps what a key test found per model (AI-38): {"model": {ok, code, at}}, at most 200 models, newest kept. */
    public void saveChecked(String accountId, List<ObjectNode> results) {
        synchronized (file) {
            if (results.isEmpty()) {
                return;
            }
            ObjectNode conf = read();
            Account a = account(conf, accountId);
            if (a == null) {
                return;
            }
            ObjectNode pc = saved(conf, a.id()).deepCopy();
            ObjectNode checked = pc.get("checked") instanceof ObjectNode c ? c : pc.putObject("checked");
            long now = System.currentTimeMillis();
            for (ObjectNode r : results) {
                String model = r.path("model").asText();
                checked.remove(model);
                ObjectNode one = checked.putObject(model);
                one.put("ok", r.path("ok").asBoolean());
                if (r.path("ok").asBoolean()) {
                    one.putNull("code");
                    if (r.has("ms")) {
                        one.put("ms", r.path("ms").asLong());
                    }
                } else {
                    one.put("code", r.path("code").asText("error"));
                    if ("needs_plan".equals(r.path("code").asText())) {
                        String m = r.path("message").asText("");
                        one.put("message", m.length() > 300 ? m.substring(0, 300) : m);
                    }
                }
                one.put("at", now);
            }
            // a 402 is about the whole account (a plan, a card or credit is missing): no model of it works until that is set up
            results.stream().filter(r -> "needs_plan".equals(r.path("code").asText())).findFirst().ifPresent(plan -> {
                String m = plan.path("message").asText("");
                checked.fields().forEachRemaining(e -> {
                    if (e.getValue() instanceof ObjectNode one && !"needs_plan".equals(one.path("code").asText())) {
                        one.put("ok", false);
                        one.put("code", "needs_plan");
                        one.put("message", m.length() > 300 ? m.substring(0, 300) : m);
                        one.remove("ms");
                        one.put("at", now);
                    }
                });
            });
            while (checked.size() > 200) {
                checked.remove(checked.fieldNames().next());
            }
            providers(conf).set(a.id(), pc);
            write(conf);
        }
    }

    /**
     * DELETE /api/config/{provider}/key: removes only the saved key (AI-03). Base and models stay.
     * Nothing to remove is not an error.
     */
    public void removeKey(String providerId) {
        synchronized (file) {
            ObjectNode conf = read();
            Account a = known(conf, providerId);
            if (saved(conf, a.id()).remove("key") != null) {
                write(conf);
            }
        }
    }

    /**
     * DELETE /api/config/{provider}: takes a provider out of the list (AI-12). Its key, base and models
     * go too, and it leaves the chain. It stays among the providers of GET /api/config, so it can be
     * added again. Returns the chain as saved.
     */
    public List<String> remove(String providerId) {
        synchronized (file) {
            ObjectNode conf = read();
            Account a = known(conf, providerId);
            List<String> gone = new ArrayList<>(List.of(a.id()));
            if (a.provider().id().startsWith("my-") && !a.extra()) {
                // the user's own AI goes with its name, address and every account (AI-37)
                accounts(conf).stream().filter(x -> x.provider().id().equals(a.id())).forEach(x -> gone.add(x.id()));
                if (conf.get("added") instanceof ObjectNode added) {
                    added.remove(a.id());
                }
            }
            List<String> list = chain(conf);
            for (String id : gone) {
                providers(conf).remove(id);
                list.remove(id);
            }
            saveChain(conf, list);
            write(conf);
            return chain(conf);
        }
    }

    /** The saved backup list, without unknown ids. */
    public List<String> chain() {
        return chain(read());
    }

    List<String> chain(ObjectNode conf) {
        List<String> out = new ArrayList<>();
        for (JsonNode id : conf.path("chain")) {
            if (account(conf, id.asText()) != null && !out.contains(id.asText())) {
                out.add(id.asText());
            }
        }
        return out;
    }

    /** PUT /api/ai/chain: unknown ids are 400; Ollama goes last, because it is the last resort (AI-20). */
    public List<String> setChain(JsonNode order) {
        synchronized (file) {
            ObjectNode conf = read();
            if (order == null || !order.isArray() || order.size() > accounts(conf).size() * 2) {
                throw ApiException.badRequest("Send the order as a list of provider ids.");
            }
            LinkedHashSet<String> ids = new LinkedHashSet<>();
            for (JsonNode id : order) {
                if (!id.isTextual() || account(conf, id.asText()) == null) {
                    throw ApiException.badRequest("Unknown AI provider.");
                }
                ids.add(id.asText());
            }
            List<String> list = lastResortsLast(conf, new ArrayList<>(ids));
            saveChain(conf, list);
            write(conf);
            return list;
        }
    }

    private static String clip(String s, int n) {
        return s.length() > n ? s.substring(0, n) : s;
    }
}
