package com.fiscalstudy.backend.application;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.util.ReflectionTestUtils;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties = "fiscalstudy.python-executable=synthetic-python-not-executed")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class IngestionEnvironmentIntegrationTest {
    private static final Path DATA = Path.of("target", "ingestion-env-" + UUID.randomUUID()).toAbsolutePath();
    @DynamicPropertySource static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> "jdbc:sqlite:" + DATA.resolve("main.db"));
        registry.add("fiscalstudy.data-dir", DATA::toString);
        registry.add("fiscalstudy.staging-db", () -> DATA.resolve("staging.db").toString());
        registry.add("fiscalstudy.acervo-root", () -> DATA.resolve("materials").toString());
        registry.add("fiscalstudy.analytics-dir", () -> DATA.resolve("analytics").toString());
        registry.add("fiscalstudy.project-root", () -> DATA.resolve("synthetic-project").toString());
    }
    @Autowired IngestionPipelineService service;

    @Test void stagingSessionPersistsInsideConfiguredSyntheticDataDirectory() {
        var session = service.createSession(Map.of("concurso_id", "synthetic-contest"));
        assertTrue(Files.isRegularFile(DATA.resolve("staging_pipeline").resolve(session.getSessionId()).resolve("staging_state.json")),
                "Ingestion session must not share the working-directory staging area with another instance");
    }
    @Test void configuredPythonExecutableIsUsed() {
        assertEquals("synthetic-python-not-executed", ReflectionTestUtils.invokeMethod(service, "findPythonExecutable"));
    }
    @Test void configuredProjectRootDeterminesIngestionSources() throws Exception {
        Path source = Files.createDirectories(DATA.resolve("synthetic-project/ingestion"));
        java.io.File actual = ReflectionTestUtils.invokeMethod(service, "findIngestionDir");
        assertEquals(source, actual.toPath().toAbsolutePath().normalize());
    }
}
