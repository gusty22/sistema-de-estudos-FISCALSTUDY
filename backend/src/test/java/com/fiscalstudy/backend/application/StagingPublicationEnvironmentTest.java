package com.fiscalstudy.backend.application;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@DirtiesContext(classMode=DirtiesContext.ClassMode.AFTER_CLASS)
class StagingPublicationEnvironmentTest {
    static final Path DATA=Path.of("target","publication-env-"+UUID.randomUUID()).toAbsolutePath();
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url",()->"jdbc:sqlite:"+DATA.resolve("main.db"));
        registry.add("fiscalstudy.data-dir",DATA::toString);
        registry.add("fiscalstudy.staging-db",()->DATA.resolve("staging/staging.db").toString());
        registry.add("fiscalstudy.acervo-root",()->DATA.resolve("materials").toString());
        registry.add("fiscalstudy.backup-dir",()->DATA.resolve("separate-backups").toString());
        registry.add("fiscalstudy.project-root",()->DATA.resolve("project").toString());
        registry.add("fiscalstudy.python-executable",()->System.getenv().getOrDefault("FISCALSTUDY_PYTHON","python"));
    }
    @Autowired StagingDatabaseService service;
    @Test void evidenceRendererUsesConfiguredProjectAndPython() throws Exception {
        var file=service.createManualStagingFile(Map.of("filename","synthetic-render.pdf"));
        Path pdf=DATA.resolve("materials").resolve(file.getRelPath());
        Files.createDirectories(pdf.getParent());
        Files.writeString(pdf,"synthetic renderer input");
        Path script=DATA.resolve("project/ingestion/render_page.py");
        Files.createDirectories(script.getParent());
        Files.writeString(script,"""
                import argparse,pathlib
                p=argparse.ArgumentParser()
                for name in ['pdf','page','output','dpi']: p.add_argument('--'+name,required=True)
                a=p.parse_args()
                pathlib.Path(a.output).write_bytes(b'synthetic-rendered-image')
                """);
        assertArrayEquals("synthetic-rendered-image".getBytes(),service.renderPageImageForFile(file.getId(),1));
    }
    @Test void publicationUsesConfiguredExecutableAndExplicitPathsRatherThanWorkingDirectory() throws Exception {
        Path script=DATA.resolve("project/ingestion/publish_verified.py");
        Files.createDirectories(script.getParent());
        Files.writeString(script,"""
                import argparse,json
                p=argparse.ArgumentParser()
                for name in ['operational-db','staging-db','backup-dir']: p.add_argument('--'+name,required=True)
                a,other=p.parse_known_args()
                print('diagnostic {not a result}')
                print('FISCALSTUDY_RESULT_JSON='+json.dumps({'status':'SUCCESS','paths':vars(a)}))
                """);
        Map<String,Object> result=service.publishToOperationalDb("synthetic-file",false);
        assertEquals("SUCCESS",result.get("status"));
        var paths=(Map<?,?>)result.get("paths");
        assertEquals(DATA.resolve("main.db").toString(),paths.get("operational_db"));
        assertEquals(DATA.resolve("staging/staging.db").toString(),paths.get("staging_db"));
        assertEquals(DATA.resolve("separate-backups").toString(),paths.get("backup_dir"));
    }
}
