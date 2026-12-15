package com.fiscalstudy.backend.infrastructure.in.web;

import org.junit.jupiter.api.BeforeEach;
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
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class EditalContestScopeIntegrationTest {
    private static final Path DATA = Path.of("target", "edital-scope-" + UUID.randomUUID()).toAbsolutePath();
    @DynamicPropertySource static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> "jdbc:sqlite:" + DATA.resolve("main.db"));
        registry.add("fiscalstudy.data-dir", DATA::toString);
        registry.add("fiscalstudy.staging-db", () -> DATA.resolve("staging.db").toString());
        registry.add("fiscalstudy.acervo-root", () -> DATA.resolve("materials").toString());
        registry.add("fiscalstudy.analytics-dir", () -> DATA.resolve("analytics").toString());
    }
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired com.fiscalstudy.backend.domain.EditalRepository repository;
    String a, b, edital, topic, base;
    @BeforeEach void fixtures() {
        a = "a-" + UUID.randomUUID(); b = "b-" + UUID.randomUUID();
        edital = "ed-" + UUID.randomUUID(); topic = "topic-" + UUID.randomUUID();
        base = "/api/v1/concursos/" + a + "/edital";
        for (String id : new String[]{a, b}) jdbc.update("INSERT INTO concursos(id,nome,orgao) VALUES(?, 'Synthetic', 'Synthetic')", id);
        jdbc.update("INSERT INTO editais(id,concurso_id,titulo,versao,tipo) VALUES(?,?,'Preserved','1.0','ORIGINAL')", edital, b);
        jdbc.update("INSERT INTO edital_topicos(id,edital_id,concurso_id,disciplina,assunto,confirmado_humano) VALUES(?,?,?,'Math','Preserved',0)", topic, edital, b);
    }
    @Test void foreignEditalCannotBeReadOrUpdated() throws Exception {
        mvc.perform(get(base).param("editalId", edital)).andExpect(status().isNotFound());
        mvc.perform(put(base + "/" + edital).contentType("application/json").content("{\"titulo\":\"Overwrite\"}"))
                .andExpect(status().isNotFound());
        assertEquals("Preserved", jdbc.queryForObject("SELECT titulo FROM editais WHERE id=?", String.class, edital));
    }
    @Test void emptyContestDoesNotFallBackToAnotherCurriculum() throws Exception {
        mvc.perform(get(base)).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalTopicos").value(0))
                .andExpect(jsonPath("$.editais").isEmpty());
    }

    @Test void failedEditalDeletionRollsBackItsTopicDeletion() throws Exception {
        String own = "/api/v1/concursos/" + b + "/edital/" + edital;
        jdbc.execute("CREATE TRIGGER fail_edital_delete BEFORE DELETE ON editais BEGIN SELECT RAISE(ABORT,'injected'); END");
        try {
            mvc.perform(delete(own)).andExpect(status().is5xxServerError());
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM editais WHERE id=?", Integer.class, edital));
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM edital_topicos WHERE id=?", Integer.class, topic));
        } finally {
            jdbc.execute("DROP TRIGGER fail_edital_delete");
        }
    }
    @Test void foreignEditalCannotBeDeleted() throws Exception {
        mvc.perform(delete(base + "/" + edital)).andExpect(status().isNotFound());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM editais WHERE id=?", Integer.class, edital));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM edital_topicos WHERE id=?", Integer.class, topic));
    }
    @Test void foreignTopicCannotBeUpdatedConfirmedOrDeleted() throws Exception {
        mvc.perform(put(base + "/topics/" + topic).contentType("application/json").content("{\"assunto\":\"Overwrite\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(post(base + "/topics/" + topic + "/confirm")).andExpect(status().isNotFound());
        mvc.perform(delete(base + "/topics/" + topic)).andExpect(status().isNotFound());
        assertEquals("Preserved", jdbc.queryForObject("SELECT assunto FROM edital_topicos WHERE id=?", String.class, topic));
        assertEquals(0, jdbc.queryForObject("SELECT confirmado_humano FROM edital_topicos WHERE id=?", Integer.class, topic));
    }
    @Test void addingTopicCannotAttachToForeignEditalOrOverwriteForeignTopic() throws Exception {
        String foreignEdital = "{\"editalId\":\"" + edital + "\",\"disciplina\":\"Math\",\"assunto\":\"Injected\"}";
        mvc.perform(post(base + "/topics").contentType("application/json").content(foreignEdital)).andExpect(status().isNotFound());
        String foreignTopic = "{\"id\":\"" + topic + "\",\"disciplina\":\"Math\",\"assunto\":\"Overwrite\"}";
        mvc.perform(post(base + "/topics").contentType("application/json").content(foreignTopic)).andExpect(status().isNotFound());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM edital_topicos WHERE concurso_id=?", Integer.class, a));
        assertEquals("Preserved", jdbc.queryForObject("SELECT assunto FROM edital_topicos WHERE id=?", String.class, topic));
    }

    @Test void competingTopicWritesCannotOverwriteAnotherCurriculum() throws Exception {
        String ownEdital = "own-" + UUID.randomUUID();
        String shared = "shared-" + UUID.randomUUID();
        jdbc.update("INSERT INTO editais(id,concurso_id,titulo,versao,tipo) VALUES(?,?,'Synthetic','1.0','ORIGINAL')", ownEdital, a);
        var pool = java.util.concurrent.Executors.newFixedThreadPool(2);
        var ready = new java.util.concurrent.CountDownLatch(2);
        try {
            var futures = new java.util.ArrayList<java.util.concurrent.Future<Integer>>();
            for (String owner : new String[]{a, b}) {
                futures.add(pool.submit(() -> {
                    var candidate = new com.fiscalstudy.backend.domain.EditalTopico(shared, owner.equals(a) ? ownEdital : edital,
                            owner, "Math", owner, null, 1.0, null, "Synthetic", 1, "Fixture", "EXPLICITA", false);
                    ready.countDown();
                    if (!ready.await(10, java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("Topic barrier timed out");
                    try { repository.saveTopico(candidate); return 200; }
                    catch (RuntimeException conflict) { assertEquals("TopicScopeConflictException", conflict.getClass().getSimpleName()); return 409; }
                }));
            }
            var statuses = new java.util.ArrayList<Integer>();
            for (var future : futures) statuses.add(future.get(15, java.util.concurrent.TimeUnit.SECONDS));
            statuses.sort(Integer::compareTo);
            assertEquals(java.util.List.of(200, 409), statuses);
            assertEquals(jdbc.queryForObject("SELECT concurso_id FROM edital_topicos WHERE id=?", String.class, shared),
                    jdbc.queryForObject("SELECT assunto FROM edital_topicos WHERE id=?", String.class, shared));
        } finally { pool.shutdownNow(); }
    }
}
