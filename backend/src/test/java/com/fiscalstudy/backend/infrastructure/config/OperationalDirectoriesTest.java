package com.fiscalstudy.backend.infrastructure.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.env.MockEnvironment;
import java.nio.file.Path;
import static org.junit.jupiter.api.Assertions.*;

class OperationalDirectoriesTest {
    @TempDir Path temp;
    @Test void backupsCanUseASeparateConfiguredDirectory() {
        var paths = new DatabasePaths(new MockEnvironment()
                .withProperty("spring.datasource.url", "jdbc:sqlite:" + temp.resolve("data/main.db"))
                .withProperty("fiscalstudy.staging-db", temp.resolve("staging/staging.db").toString())
                .withProperty("fiscalstudy.backup-dir", temp.resolve("backups-separate").toString()));
        assertEquals(temp.resolve("backups-separate"), paths.backupDirectory());
        assertNotEquals(paths.mainDatabase(), paths.stagingDatabase());
    }
}
