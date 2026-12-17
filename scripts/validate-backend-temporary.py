"""Run the cached Maven launcher with disposable build/test output, without moving sources.

For Windows checkouts whose filesystem refuses subprocess writes (e.g. OneDrive).
The generated POM retains the original dependencies/plugins and points to the original
source/resources. Source references preserve existing relative R/architecture contracts.
Artifacts are retained for inspection; no database discovery or recursive cleanup occurs.
"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET


def source_reference(destination, source):
    if os.name == "nt":
        subprocess.run(["cmd", "/c", "mklink", "/J", str(destination), str(source)],
                       check=True, capture_output=True)
    else:
        destination.symlink_to(source, target_is_directory=True)


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    root = Path(__file__).resolve().parents[1]
    workspace = Path(tempfile.mkdtemp(prefix="fiscalstudy-validation-"))
    project = workspace / "backend"
    (project / "src/main").mkdir(parents=True)
    source_reference(workspace / "analytics-engine", root / "analytics-engine")
    source_reference(project / "src/main/java", root / "backend/src/main/java")
    namespace = "http://maven.apache.org/POM/4.0.0"
    ET.register_namespace("", namespace)
    pom = ET.parse(root / "backend/pom.xml")
    build = pom.getroot().find(f"{{{namespace}}}build")
    if build is None:
        raise RuntimeError("Expected backend build configuration")

    def element(parent, name, value=None):
        child = ET.SubElement(parent, f"{{{namespace}}}{name}")
        if value is not None:
            child.text = str(value).replace("\\", "/")
        return child

    element(build, "sourceDirectory", root / "backend/src/main/java")
    element(build, "testSourceDirectory", root / "backend/src/test/java")
    for collection, resource, directory in [
        ("resources", "resource", "main"), ("testResources", "testResource", "test")
    ]:
        element(element(element(build, collection), resource), "directory",
                root / f"backend/src/{directory}/resources")
    pom.write(project / "pom.xml", encoding="utf-8", xml_declaration=True)
    env = dict(os.environ)
    if os.name == "nt":
        env.update(LC_ALL="C", LANG="C")
    tool_options = {"FISCALSTUDY_MAVEN_HOME", "FISCALSTUDY_RSCRIPT", "FISCALSTUDY_R_LIBS", "FISCALSTUDY_PYTHON"}
    for key in list(env):
        if (key.startswith("SPRING_") or
                (key.startswith("FISCALSTUDY_") and key not in tool_options) or
                key in {"JAVA_TOOL_OPTIONS", "JDK_JAVA_OPTIONS", "_JAVA_OPTIONS", "MAVEN_OPTS", "MAVEN_ARGS"}):
            del env[key]
    rscript = env.get("FISCALSTUDY_RSCRIPT") or shutil.which("Rscript")
    if rscript:
        env["PATH"] = str(Path(rscript).parent) + os.pathsep + env.get("PATH", "")
    if env.get("FISCALSTUDY_R_LIBS"):
        env["R_LIBS_USER"] = env["FISCALSTUDY_R_LIBS"]
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node unavailable; no installation is performed")
    goals = sys.argv[1:] or ["test-compile", "test"]
    command = [node, str(root / "scripts/validate-backend.cjs"), "-f", str(project / "pom.xml"), *goals]
    print("ARTIFACT_ROOT=" + str(project), flush=True)
    with (project / "run.log").open("wb") as log:
        result = subprocess.run(command, cwd=root, env=env, stdout=log, stderr=subprocess.STDOUT)
    print((project / "run.log").read_text(encoding="utf-8", errors="replace")[-3000:])
    return result.returncode


if __name__ == "__main__":
    sys.exit(main())
