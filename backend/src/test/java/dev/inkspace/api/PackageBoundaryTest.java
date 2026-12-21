package dev.inkspace.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/**
 * Package boundaries: foundation packages never import feature packages, and vendor
 * storage SDKs ({@code io.minio}, {@code okhttp3}) are imported only under {@code storage.minio}.
 */
class PackageBoundaryTest {
    private static final Path ROOT = Path.of("src/main/java/dev/inkspace/api");
    private static final Pattern FEATURE_IMPORT = Pattern.compile("(?m)^import\\s+dev\\.inkspace\\.api\\.(auth|project)\\.");
    private static final Pattern VENDOR_IMPORT = Pattern.compile("(?m)^import\\s+(static\\s+)?(io\\.minio|okhttp3)\\.");

    private static List<Path> sources(Path dir) throws IOException {
        if (!Files.isDirectory(dir)) return List.of();
        try (Stream<Path> files = Files.walk(dir)) {
            return files.filter(path -> path.toString().endsWith(".java")).toList();
        }
    }

    private static boolean matches(Path file, Pattern pattern) {
        try {
            return pattern.matcher(Files.readString(file)).find();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void foundationPackagesDoNotImportFeaturePackages() throws IOException {
        assertThat(Files.isDirectory(ROOT)).as("run from the backend module").isTrue();
        for (String foundation : List.of("config", "common", "health", "storage")) {
            assertThat(sources(ROOT.resolve(foundation))).filteredOn(file -> matches(file, FEATURE_IMPORT))
                .as("%s must not import auth or project", foundation).isEmpty();
        }
    }

    @Test
    void vendorStorageSdkStaysInsideStorageMinio() throws IOException {
        Path minio = ROOT.resolve("storage/minio");
        assertThat(sources(ROOT)).filteredOn(file -> !file.startsWith(minio) && matches(file, VENDOR_IMPORT))
            .as("io.minio and okhttp3 are allowed only under storage.minio").isEmpty();
        assertThat(sources(minio)).filteredOn(file -> matches(file, VENDOR_IMPORT)).isNotEmpty();
    }
}
