package com.rehearse.architecture;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Keeps the backend in its layers by reading the imports of every main source file (no library needed).
 * Each layer is one package, and each may use only the layers below it:
 *
 * <pre>
 *   controller   reads the request, calls a service, writes the reply      uses service, model, common
 *   provider     one class per outside service (an AI, a voice, the mic)   uses service, model, common
 * service the rules (business logic) uses repository, model, sandbox, worker, common
 *   repository   reads and writes the data folder and config.json          uses storage, model, common
 *   model        the shapes and rules of the data (records, forms)         uses common
 *   storage      safe writes, the data folder's lock and migration         uses common
 *   common       http, error, json, log, env, time, validation, io         uses nothing else of ours
 *   sandbox      runs code inside bwrap                                    uses common
 *   worker       reads a PDF in a process of its own                       uses common
 *   app, Main    wire everything together and start it                     may use anything
 * </pre>
 *
 * A service knows an outside service only through its interface (ChatProvider, TtsProvider, SttProvider), which
 * lives in service; the classes in provider implement them, and app puts them together. Nothing but app and Main
 * uses app, so the whole Ai object (app.Ai) never reaches a service or a controller.
 */
class DependencyRulesTest {

    private static final Path MAIN = Path.of("src/main/java/com/rehearse");
    private static final Pattern REF = Pattern.compile("\\bcom\\.rehearse\\.((?:[a-z]+\\.)*)([A-Z]\\w*)");

    /** What each layer may use, besides itself. */
    private static final Map<String, Set<String>> ALLOWED = Map.of(
            "controller", Set.of("service", "model", "common"),
            "provider", Set.of("service", "model", "common"),
            "service", Set.of("repository", "model", "sandbox", "worker", "common"),
            "repository", Set.of("storage", "model", "common"),
            "model", Set.of("common"),
            "storage", Set.of("common"),
            "common", Set.of(),
            "sandbox", Set.of("common"),
            "worker", Set.of("common"));

    /** A use of one of our classes: where it is used, and the package and class used. */
    record Use(String fromFile, String fromPackage, String toPackage, String toClass) {
    }

    @Test
    void everyLayerUsesOnlyTheLayersBelowIt() throws IOException {
        Set<String> broken = new TreeSet<>();
        for (Use u : uses()) {
            String from = layer(u.fromPackage);
            String to = layer(u.toPackage);
            Set<String> allowed = ALLOWED.get(from);
            if (allowed != null && !from.equals(to) && !allowed.contains(to)) {
                broken.add(u.fromFile + " (" + from + ") uses " + (to.isEmpty() ? "Main" : to + "." + u.toClass));
            }
        }
        assertTrue(broken.isEmpty(), "A layer uses a layer it may not (see the table in DependencyRulesTest):\n"
                + String.join("\n", broken));
    }

    @Test
    void everyPackageIsALayer() throws IOException {
        Set<String> unknown = new TreeSet<>();
        try (Stream<Path> dirs = Files.list(MAIN)) {
            for (Path d : (Iterable<Path>) dirs.filter(Files::isDirectory)::iterator) {
                String name = d.getFileName().toString();
                if (!ALLOWED.containsKey(name) && !name.equals("app")) {
                    unknown.add(name);
                }
            }
        }
        assertTrue(unknown.isEmpty(), "Put these in a layer, or add the layer to ALLOWED: " + unknown);
    }

    /** A controller hands the work to a service; it never calls another controller. */
    @Test
    void controllersDoNotUseEachOther() throws IOException {
        List<String> found = new ArrayList<>();
        List<Path> files = javaFiles(MAIN.resolve("controller"));
        for (Path f : files) {
            String self = f.getFileName().toString().replace(".java", "");
            String code = withoutComments(Files.readString(f));
            for (Path other : files) {
                String name = other.getFileName().toString().replace(".java", "");
                if (!name.equals(self) && Pattern.compile("\\b" + name + "\\b").matcher(code).find()) {
                    found.add(self + " uses " + name);
                }
            }
        }
        assertTrue(found.isEmpty(), "Controllers use each other:\n" + String.join("\n", found));
    }

    /**
     * The harness is copied alone into the sandbox (Sandbox.prepareHarness): any other class of ours would be missing
     * there.
     */
    @Test
    void theHarnessUsesNothingElseOfOurs() throws IOException {
        List<String> found = new ArrayList<>();
        for (String file : List.of("Harness.java", "SqlHarness.java")) {
            String code = withoutComments(Files.readString(MAIN.resolve("sandbox").resolve(file)));
            if (REF.matcher(code).find() || Pattern.compile("\\bSandbox\\b").matcher(code).find()) {
                found.add(file);
            }
        }
        assertTrue(found.isEmpty(), "The code-run harness may use only the JDK, H2 and itself: " + found);
    }

    /**
     * The voice rules never ask which service they talk to: each service's own ways live in its class in
     * provider/voice.
     */
    @Test
    void theVoiceRulesNameNoService() throws IOException {
        List<String> ids = List.of("google", "azure", "sarvam", "deepgram", "cartesia", "elevenlabs", "smallest",
                "speechmatics", "local",
                "gemini", "gnani", "vartaloop");
        List<String> found = new ArrayList<>();
        for (String file : List.of("service/VoiceService.java", "service/TtsProvider.java", "service/UsagePolicy.java",
                "service/VoiceSettings.java", "service/TtsProviderRegistry.java", "controller/VoiceController.java")) {
            String code = withoutCommentsKeepStrings(Files.readString(MAIN.resolve(file)));
            for (String id : ids) {
                if (code.contains("\"" + id + "\"")) {
                    found.add(file + ": \"" + id + "\"");
                }
            }
        }
        assertTrue(found.isEmpty(),
                "Put a service's own rule in its provider class, not here:\n" + String.join("\n", found));
    }

    /** The chat rules know an AI only through ChatProvider: a new way of talking to an AI is one new provider class. */
    @Test
    void theChatRulesNameNoAi() throws IOException {
        Set<String> names = new TreeSet<>();
        for (com.rehearse.model.Provider p : com.rehearse.model.Providers.ALL) {
            names.add(p.id());
            names.add(p.kind());
        }
        List<String> found = new ArrayList<>();
        for (String file : List.of("service/ChatService.java", "service/ChatProvider.java",
                "service/ChatProviderRegistry.java",
                "service/Models.java", "service/AiSettings.java", "service/KeyTest.java", "service/Usage.java",
                "controller/AiController.java", "controller/ChatController.java")) {
            String code = withoutCommentsKeepStrings(Files.readString(MAIN.resolve(file)));
            for (String id : names) {
                if (code.contains("\"" + id + "\"")) {
                    found.add(file + ": \"" + id + "\"");
                }
            }
        }
        assertTrue(found.isEmpty(), "Put an AI's own rule in provider/ai, not here:\n" + String.join("\n", found));
    }

    /** The mic's rules know the service only through SttProvider: a new mic service is one new provider class. */
    @Test
    void theMicRulesNameNoService() throws IOException {
        List<String> found = new ArrayList<>();
        for (String file : List.of("service/MicService.java", "service/LiveStream.java", "service/MicSettings.java",
                "service/SttProvider.java", "service/Lines.java", "controller/MicController.java")) {
            String code = withoutCommentsKeepStrings(Files.readString(MAIN.resolve(file)));
            if (code.toLowerCase(java.util.Locale.ROOT).contains("deepgram")) {
                found.add(file);
            }
        }
        assertTrue(found.isEmpty(),
                "Put the service's own rule in provider/mic, not here:\n" + String.join("\n", found));
    }

    /** "service" for "service", "provider" for "provider.ai", "" for Main's own package. */
    private static String layer(String pkg) {
        return pkg.isEmpty() ? "" : pkg.split("\\.")[0];
    }

    private static List<Path> javaFiles(Path dir) throws IOException {
        try (Stream<Path> files = Files.walk(dir)) {
            return files.filter(p -> p.toString().endsWith(".java")).sorted().toList();
        }
    }

    /** Every use of one of our classes in an import or in code, comments left out. */
    static List<Use> uses() throws IOException {
        List<Use> uses = new ArrayList<>();
        for (Path f : javaFiles(MAIN)) {
            String rel = MAIN.relativize(f).toString();
            String dir = MAIN.relativize(f.getParent() == null ? MAIN : f.getParent()).toString();
            String fromPackage = dir.replace('/', '.');
            String code = withoutComments(Files.readString(f));
            Matcher m = REF.matcher(code);
            while (m.find()) {
                String pkg = m.group(1).isEmpty() ? "" : m.group(1).substring(0, m.group(1).length() - 1);
                if (!pkg.equals(fromPackage)) {
                    uses.add(new Use(rel, fromPackage, pkg, m.group(2)));
                }
            }
        }
        return uses;
    }

    /** Drops block comments, line comments and string literals, so only code is read. */
    private static String withoutComments(String src) {
        return scan(src, false);
    }

    private static String withoutCommentsKeepStrings(String src) {
        return scan(src, true);
    }

    /**
     * One pass over the source that knows where strings, text blocks, characters and comments start and end, so a
     * "//" inside a string (such as an address) is not taken for a comment. Comments become a space; strings stay, or
     * become "" when {@code keepStrings} is false.
     */
    private static String scan(String src, boolean keepStrings) {
        StringBuilder out = new StringBuilder(src.length());
        int i = 0;
        int n = src.length();
        while (i < n) {
            char c = src.charAt(i);
            if (src.startsWith("/*", i)) {
                int end = src.indexOf("*/", i + 2);
                i = end < 0 ? n : end + 2;
                out.append(' ');
            } else if (src.startsWith("//", i)) {
                int end = src.indexOf('\n', i);
                i = end < 0 ? n : end;
                out.append(' ');
            } else if (src.startsWith("\"\"\"", i)) {
                int end = i + 3;
                while (end < n && !src.startsWith("\"\"\"", end)) {
                    end += src.charAt(end) == '\\' ? 2 : 1;
                }
                end = Math.min(n, end + 3);
                out.append(keepStrings ? src.substring(i, end) : "\"\"");
                i = end;
            } else if (c == '"' || c == '\'') {
                int end = i + 1;
                while (end < n && src.charAt(end) != c && src.charAt(end) != '\n') {
                    end += src.charAt(end) == '\\' ? 2 : 1;
                }
                end = Math.min(n, end + 1);
                out.append(keepStrings || c == '\'' ? src.substring(i, end) : "\"\"");
                i = end;
            } else {
                out.append(c);
                i++;
            }
        }
        return out.toString();
    }
}
