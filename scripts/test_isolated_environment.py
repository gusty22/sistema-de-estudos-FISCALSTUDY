"""Synthetic canaries for inherited Spring overrides; no personal database is used."""
import hashlib
from contextlib import closing
import importlib.util
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


class IsolatedEnvironmentTest(unittest.TestCase):
    def setUp(self):
        self.fixture = tempfile.TemporaryDirectory(prefix="fiscalstudy-env-canary-")
        self.addCleanup(self.fixture.cleanup)
        self.fixture_root = Path(self.fixture.name)
        self.canary = self.fixture_root / "canary.db"
        with closing(sqlite3.connect(self.canary)) as connection, connection:
            connection.execute("CREATE TABLE canary(value TEXT)")
            connection.execute("INSERT INTO canary VALUES('untouched synthetic sentinel')")
        self.before = hashlib.sha256(self.canary.read_bytes()).hexdigest()
        self.env = dict(os.environ)
        self.env.update(SPRING_DATASOURCE_URL="jdbc:sqlite:" + str(self.canary),
                        FISCALSTUDY_EVENT_ORIGIN="REAL_STUDY",
                        SPRING_APPLICATION_JSON=json.dumps({
                            "spring": {"datasource": {"url": "jdbc:sqlite:" + str(self.canary)}},
                            "fiscalstudy": {"event-origin": "REAL_STUDY"}}))

    def assert_canary_untouched(self):
        self.assertEqual(self.before, hashlib.sha256(self.canary.read_bytes()).hexdigest())

    def test_launcher_pins_synthetic_configuration(self):
        scripts = self.fixture_root / "project/scripts"
        scripts.mkdir(parents=True)
        launcher = scripts / "start-isolated.ps1"
        shutil.copyfile(ROOT / "scripts/start-isolated.ps1", launcher)
        self.env["FISCALSTUDY_TEST_LAUNCHER"] = str(launcher)
        command = """
function global:node { Write-Output ('CONFIG=' + $env:SPRING_APPLICATION_JSON); $global:LASTEXITCODE=0 }
& $env:FISCALSTUDY_TEST_LAUNCHER -Port 18080 -FrontendPort 15173
"""
        shell = shutil.which("pwsh") or shutil.which("powershell")
        self.assertIsNotNone(shell, "PowerShell required for the launcher regression")
        result = subprocess.run([shell, "-NoProfile", "-Command", command], env=self.env,
                                capture_output=True, text=True, timeout=30)
        self.assertEqual(0, result.returncode, result.stderr)
        config = json.loads(next(line[7:] for line in result.stdout.splitlines() if line.startswith("CONFIG=")))
        self.assertNotEqual("jdbc:sqlite:" + str(self.canary), config["spring"]["datasource"]["url"])
        self.assertEqual("AUTOMATED_TEST", config["fiscalstudy"]["event-origin"])
        self.assertEqual("127.0.0.1", config["server"]["address"])
        for name in ("data-dir", "staging-db", "analytics-dir", "acervo-root"):
            self.assertTrue(Path(config["fiscalstudy"][name]).is_relative_to(self.fixture_root))
        self.assert_canary_untouched()

    def test_real_http_run_ignores_inherited_database_and_origin(self):
        artifacts = os.environ["FISCALSTUDY_TEST_ARTIFACTS"]
        result = subprocess.run([sys.executable, str(ROOT / "scripts/homologate-isolated-http.py"), artifacts],
                                env=self.env, capture_output=True, text=True, encoding="utf-8", timeout=120)
        self.assert_canary_untouched()
        self.assertEqual(0, result.returncode, result.stdout + result.stderr)

    def test_backend_runner_strips_operational_overrides_before_launch(self):
        spec = importlib.util.spec_from_file_location("temporary_backend", ROOT / "scripts/validate-backend-temporary.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        generated = self.fixture_root / "generated"
        generated.mkdir()
        launches = []

        def run(command, **options):
            if "env" in options:
                launches.append(options["env"])
            return subprocess.CompletedProcess(command, 0)

        with patch.dict(os.environ, self.env), patch.object(module.tempfile, "mkdtemp", return_value=str(generated)), \
                patch.object(module.subprocess, "run", side_effect=run), patch.object(sys, "argv", ["validate-backend-temporary.py", "test"]):
            self.assertEqual(0, module.main())
        self.assertEqual(1, len(launches))
        for override in ("SPRING_DATASOURCE_URL", "SPRING_APPLICATION_JSON", "FISCALSTUDY_EVENT_ORIGIN"):
            self.assertNotIn(override, launches[0])
        self.assert_canary_untouched()


if __name__ == "__main__":
    unittest.main()
