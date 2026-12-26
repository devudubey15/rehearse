package com.rehearse.architecture;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Keeps the backend loosely coupled by reading the imports of every main source file (no library
 * needed). The layers, from the bottom:
 *
 * <pre>
 *   common     http, error, json, log, env, validation: uses nothing else of ours
 *   storage    the data folder: uses only common
 *   features   one package each: use common, storage and other features' non-controller classes
 *   app        wires everything together: may use anything
 *   Main       starts the app
 * </pre>
 *
 * A feature never imports app (the wiring knows the features, not the other way round), never another
 * feature's controller (a class ending in "Api"), and feature packages never depend on each other in a
 * circle.
 */
class DependencyRulesTest {

    private static final Path MAIN = Path.of("src/main/java/com/rehearse");
    private static final Pattern REF = Pattern.compile("\\bcom\\.rehearse\\.((?:[a-z]+\\.)*)([A-Z]\\w*)");

    /** A use of one of our classes: where it is used, and the package and class used. */
    record Use(String fromFile, String fromPackage, String toPackage, String toClass) {
    }

    /** The features already split into layers (docs/build-plan.md, "Backend layers and patterns"; one more after each). */
    private static final Set<String> LAYERED = Set.of("notes", "interview", "reports", "daily", "english", "progress", "study", "system");

    /** In a layered feature the controller reads the request and calls the service; only the repository touches files. */
    @Test
    void controllersLeaveTheFilesToTheRepository() throws IOException {
        check(u -> u.fromPackage.startsWith("features") && LAYERED.contains(feature(u.fromPackage))
                        && u.fromFile.endsWith("Api.java") && u.toPackage.startsWith("storage"),
                "a controller (*Api) of a layered feature does not use storage; its repository does");
        check(u -> u.fromPackage.startsWith("features") && LAYERED.contains(feature(u.fromPackage))
                        && u.fromFile.endsWith("Service.java") && u.toPackage.startsWith("storage"),
                "a service of a layered feature does not use storage; its repository does");
    }

    /** The harness is copied alone into the sandbox (Sandbox.prepareHarness): any other class of ours would be missing there. */
    @Test
    void theHarnessUsesNothingElseOfOurs() throws IOException {
        check(u -> u.fromPackage.equals("features.run.harness") && !u.toPackage.equals("features.run.harness"),
                "the code-run harness may use only the JDK, H2 and itself");
    }

    /** The PDF worker is a program of its own (one process per part): it needs only common. */
    @Test
    void thePdfWorkerUsesOnlyCommon() throws IOException {
        check(u -> u.fromPackage.equals("features.pdf.worker") && !u.toPackage.startsWith("common"),
                "the PDF worker may use only common");
    }

    @Test
    void commonUsesNothingElseOfOurs() throws IOException {
        check(u -> u.fromPackage.startsWith("common") && !u.toPackage.startsWith("common"),
                "common may use only common");
    }

    @Test
    void storageUsesOnlyCommon() throws IOException {
        check(u -> u.fromPackage.startsWith("storage")
                        && !u.toPackage.startsWith("common") && !u.toPackage.startsWith("storage"),
                "storage may use only common and storage");
    }

    @Test
    void featuresDoNotUseTheWiring() throws IOException {
        check(u -> u.fromPackage.startsWith("features") && (u.toPackage.startsWith("app") || u.toPackage.isEmpty()),
                "a feature may not use app or Main");
    }

    @Test
    void featuresDoNotUseAnotherFeaturesController() throws IOException {
        check(u -> u.fromPackage.startsWith("features") && u.toPackage.startsWith("features")
                        && !feature(u.fromPackage).equals(feature(u.toPackage)) && u.toClass.endsWith("Api"),
                "a feature may not use another feature's controller");
    }

    @Test
    void onlyTheWiringUsesTheWholeAiObject() throws IOException {
        check(u -> u.fromPackage.startsWith("features") && u.toPackage.equals("features.ai") && u.toClass.equals("Ai"),
                "a feature gets the AI parts it uses (Config, Upstream...), never the whole Ai object");
        List<String> inside = new ArrayList<>();
        try (Stream<Path> files = Files.walk(MAIN.resolve("features/ai"))) {
            for (Path f : (Iterable<Path>) files.filter(Files::isRegularFile)::iterator) {
                if (!f.getFileName().toString().equals("Ai.java")
                        && Pattern.compile("\\bAi\\b").matcher(withoutComments(Files.readString(f))).find()) {
                    inside.add(f.getFileName().toString());
                }
            }
        }
        assertTrue(inside.isEmpty(), "These AI classes take the whole Ai object: " + inside);
    }

    /** The voice rules never ask which service they talk to: each service's own ways live in its TtsProvider class. */
    @Test
    void theVoiceRulesNameNoService() throws IOException {
        List<String> ids = List.of("google", "azure", "sarvam", "deepgram", "cartesia", "elevenlabs", "smallest", "speechmatics",
                "gemini", "gnani", "vartaloop");
        List<String> found = new ArrayList<>();
        for (String file : List.of("VoiceService.java", "TtsProvider.java", "UsagePolicy.java", "VoiceSettings.java", "TtsProviderRegistry.java")) {
            String code = Files.readString(MAIN.resolve("features/voice").resolve(file));
            code = code.replaceAll("(?s)/\\*.*?\\*/", " ").replaceAll("//[^\\n]*", " ");
            for (String id : ids) {
                if (code.contains("\"" + id + "\"")) {
                    found.add(file + ": \"" + id + "\"");
                }
            }
        }
        assertTrue(found.isEmpty(), "Put a service's own rule in its provider class, not here:\n" + String.join("\n", found));
    }

    /** The chat rules know an AI only through ChatProvider: a new way of talking to an AI is one new provider class. */
    @Test
    void theChatRulesNameNoAi() throws IOException {
        Set<String> names = new TreeSet<>();
        for (com.rehearse.features.ai.Provider p : com.rehearse.features.ai.Providers.ALL) {
            names.add(p.id());
            names.add(p.kind());
        }
        List<String> found = new ArrayList<>();
        for (String file : List.of("ChatService.java", "ChatProvider.java", "ChatProviderRegistry.java", "Models.java", "AiSettings.java",
                "AiApi.java", "KeyTest.java", "Usage.java")) {
            String code = Files.readString(MAIN.resolve("features/ai").resolve(file));
            code = code.replaceAll("(?s)/\\*.*?\\*/", " ").replaceAll("//[^\\n]*", " ");
            for (String id : names) {
                if (code.contains("\"" + id + "\"")) {
                    found.add(file + ": \"" + id + "\"");
                }
            }
        }
        assertTrue(found.isEmpty(), "Put an AI's own rule in features/ai/provider, not here:\n" + String.join("\n", found));
    }

    /** The mic's rules know the service only through SttProvider: a new mic service is one new provider class. */
    @Test
    void theMicRulesNameNoService() throws IOException {
        List<String> found = new ArrayList<>();
        for (String file : List.of("MicService.java", "LiveStream.java", "MicSettings.java", "SttProvider.java", "Lines.java", "SttApi.java")) {
            String code = Files.readString(MAIN.resolve("features/mic").resolve(file));
            code = code.replaceAll("(?s)/\\*.*?\\*/", " ").replaceAll("//[^\\n]*", " ");
            if (code.toLowerCase(java.util.Locale.ROOT).contains("deepgram")) {
                found.add(file);
            }
        }
        assertTrue(found.isEmpty(), "Put the service's own rule in features/mic/provider, not here:\n" + String.join("\n", found));
    }

    @Test
    void featuresHaveNoCycles() throws IOException {
        Map<String, Set<String>> graph = new TreeMap<>();
        for (Use u : uses()) {
            if (u.fromPackage.startsWith("features") && u.toPackage.startsWith("features")) {
                String from = feature(u.fromPackage);
                String to = feature(u.toPackage);
                if (!from.equals(to)) {
                    graph.computeIfAbsent(from, k -> new TreeSet<>()).add(to);
                }
            }
        }
        List<String> cycles = new ArrayList<>();
        for (String start : graph.keySet()) {
            for (String next : graph.get(start)) {
                if (reaches(graph, next, start, new TreeSet<>())) {
                    cycles.add(start + " -> " + next + " -> ... -> " + start);
                }
            }
        }
        assertTrue(cycles.isEmpty(), "Feature packages depend on each other in a circle:\n" + String.join("\n", cycles));
    }

    private static boolean reaches(Map<String, Set<String>> graph, String from, String target, Set<String> seen) {
        if (from.equals(target)) {
            return true;
        }
        if (!seen.add(from)) {
            return false;
        }
        for (String next : graph.getOrDefault(from, Set.of())) {
            if (reaches(graph, next, target, seen)) {
                return true;
            }
        }
        return false;
    }

    /** "features.ai.tts" gives "ai". */
    private static String feature(String pkg) {
        String[] parts = pkg.split("\\.");
        return parts.length > 1 ? parts[1] : "";
    }

    private interface Rule {
        boolean broken(Use u);
    }

    private static void check(Rule rule, String what) throws IOException {
        Set<String> broken = new TreeSet<>();
        for (Use u : uses()) {
            if (rule.broken(u)) {
                broken.add(u.fromFile + " uses " + (u.toPackage.isEmpty() ? "" : u.toPackage + ".") + u.toClass);
            }
        }
        assertTrue(broken.isEmpty(), what + ":\n" + String.join("\n", broken));
    }

    /** Every use of one of our classes in an import or in code, comments left out. */
    static List<Use> uses() throws IOException {
        List<Use> uses = new ArrayList<>();
        try (Stream<Path> files = Files.walk(MAIN)) {
            for (Path f : (Iterable<Path>) files.filter(p -> p.toString().endsWith(".java"))::iterator) {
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
        }
        return uses;
    }

    /** Drops block comments, line comments and string literals, so only code is read. */
    private static String withoutComments(String src) {
        return src.replaceAll("(?s)/\\*.*?\\*/", " ")
                .replaceAll("\"(?:\\\\.|[^\"\\\\])*\"", "\"\"")
                .replaceAll("//[^\\n]*", " ");
    }
}
