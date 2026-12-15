import importlib.util
import json
import os
from pathlib import Path
import socket
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('local_runtime',Path(__file__).resolve().parents[1]/'scripts/local_runtime.py')
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


class LocalRuntimeSafetyTest(unittest.TestCase):
    def test_configuration_rejects_aliases_and_unknown_options(self):
        with tempfile.TemporaryDirectory() as folder:
            config=Path(folder)/'config.json'
            for value in [{'dataDir':folder,'stagingDir':folder}, {'environment':'REAL_STUDY'}, {'typoDataDir':folder}]:
                config.write_text(json.dumps(value))
                with self.assertRaises(ValueError): runtime.configuration(config)

    def test_preflight_detects_existing_listener_without_stopping_it(self):
        with socket.socket() as listener:
            listener.bind(('127.0.0.1',0))
            listener.listen()
            with self.assertRaises(OSError): runtime.port_free(listener.getsockname()[1])
            self.assertGreater(listener.fileno(),-1)

    def test_environment_ignores_inherited_data_and_java_overrides(self):
        config=runtime.configuration()
        config.update(javaHome='jdk17',mavenHome='maven',rscript='Rscript')
        with patch.dict(os.environ,{'SPRING_APPLICATION_JSON':'personal','FISCALSTUDY_OPERATIONAL_DB':'personal.db',
                                    'VITE_API_TARGET':'http://foreign:8080','JAVA_TOOL_OPTIONS':'-Dsecret=1'}):
            env=runtime.isolated_env(config)
        self.assertNotIn('SPRING_APPLICATION_JSON',env)
        self.assertNotIn('FISCALSTUDY_OPERATIONAL_DB',env)
        self.assertNotIn('VITE_API_TARGET',env)
        self.assertNotIn('JAVA_TOOL_OPTIONS',env)

    def test_stop_refuses_a_foreign_identity(self):
        config=runtime.configuration()
        state={'runId':'owned','backendPid':123}
        with self.assertRaises(RuntimeError):
            runtime.verify_identity(config,state,{'runId':'foreign','pid':123})

    def test_personal_start_requires_explicit_authorization_before_reading_data(self):
        config=runtime.configuration()
        config['environment']='personal'
        with self.assertRaisesRegex(RuntimeError,'authorize-personal'):
            runtime.start(config)


if __name__=='__main__': unittest.main()
