package com.fiscalstudy.backend.infrastructure.in.web;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class ConcursoCreationIntegrityIntegrationTest {
    private static final Path DATA = Path.of("target", "concurso-create-" + UUID.randomUUID()).toAbsolutePath();
    @DynamicPropertySource static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> "jdbc:sqlite:" + DATA.resolve("main.db"));
        registry.add("fiscalstudy.data-dir", DATA::toString);
        registry.add("fiscalstudy.staging-db", () -> DATA.resolve("staging.db").toString());
        registry.add("fiscalstudy.acervo-root", () -> DATA.resolve("materials").toString());
        registry.add("fiscalstudy.analytics-dir", () -> DATA.resolve("analytics").toString());
    }
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;

    @Test void duplicateExplicitIdThroughEitherEndpointPreservesContestAndCurriculum() throws Exception {
        String id = "test-create-" + UUID.randomUUID();
        var original = Map.of("id", id, "nome", "Original synthetic", "orgao", "Synthetic tribunal");
        mvc.perform(post("/api/v1/concursos").contentType("application/json").content(json.writeValueAsString(original)))
                .andExpect(status().isOk());
        jdbc.update("INSERT INTO editais(id,concurso_id,titulo,versao,tipo) VALUES(?,?,?,'1.0','ORIGINAL')", "ed-" + id, id, "Synthetic curriculum");
        for (String endpoint : new String[]{"/api/v1/concursos", "/api/v1/concursos/with-edital"}) {
            var replacement = Map.of("id", id, "nome", "Overwrite", "orgao", "Other tribunal");
            Object body = endpoint.endsWith("with-edital") ? Map.of("concurso", replacement) : replacement;
            mvc.perform(post(endpoint).contentType("application/json").content(json.writeValueAsString(body)))
                    .andExpect(status().isConflict());
            assertEquals("Original synthetic", jdbc.queryForObject("SELECT nome FROM concursos WHERE id=?", String.class, id));
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM editais WHERE concurso_id=?", Integer.class, id));
        }
        mvc.perform(put("/api/v1/concursos/" + id).contentType("application/json").content("{\"nome\":\"Intentional edit\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.nome").value("Intentional edit"));
    }

    @Test void duplicateGeneratedSlugCannotSilentlyOverwriteExistingContest() throws Exception {
        var body = Map.of("nome", "Synthetic first", "orgao", "Synthetic " + UUID.randomUUID(), "cargo", "Oficial");
        String first = mvc.perform(post("/api/v1/concursos").contentType("application/json").content(json.writeValueAsString(body)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        mvc.perform(post("/api/v1/concursos").contentType("application/json").content(json.writeValueAsString(body)))
                .andExpect(status().isConflict());
        String id = json.readTree(first).path("id").asText();
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM concursos WHERE id=?", Integer.class, id));
    }

    @Test void concurrentCreatesHaveOneWinnerAndNeverUpdateIt() throws Exception {
        String id = "test-race-" + UUID.randomUUID();
        var pool = java.util.concurrent.Executors.newFixedThreadPool(2);
        var ready = new java.util.concurrent.CountDownLatch(2);
        try {
            var futures = new java.util.ArrayList<java.util.concurrent.Future<Integer>>();
            for (String name : new String[]{"First synthetic", "Second synthetic"}) {
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    if (!ready.await(10, java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("Creation barrier timed out");
                    return mvc.perform(post("/api/v1/concursos").contentType("application/json")
                            .content(json.writeValueAsString(Map.of("id", id, "nome", name, "orgao", "Synthetic tribunal"))))
                            .andReturn().getResponse().getStatus();
                }));
            }
            var statuses = new java.util.ArrayList<Integer>();
            for (var future : futures) statuses.add(future.get(15, java.util.concurrent.TimeUnit.SECONDS));
            statuses.sort(Integer::compareTo);
            assertEquals(java.util.List.of(200, 409), statuses);
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM concursos WHERE id=?", Integer.class, id));
        } finally {
            pool.shutdownNow();
        }
    }
}
