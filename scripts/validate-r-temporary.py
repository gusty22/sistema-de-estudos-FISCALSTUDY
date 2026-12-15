"""Run the existing R suite with disposable outputs and versioned source references.

No model or operational database is changed. Retain the artifact directory for
inspection; do not recursively delete source junctions without checking targets.
"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    repo = Path(__file__).resolve().parents[1]
    root = repo / "analytics-engine"
    workspace = Path(tempfile.mkdtemp(prefix="fiscalstudy-r-gate-"))
    for name in ("R", "tests", "tools"):
        if not (root / name).is_dir():
            continue
        if os.name == "nt":
            subprocess.run(["cmd", "/c", "mklink", "/J", str(workspace / name), str(root / name)],
                           check=True, capture_output=True)
        else:
            (workspace / name).symlink_to(root / name, target_is_directory=True)
    tracked = subprocess.run(["git", "ls-files", "-z", "analytics-engine"], cwd=repo,
                             check=True, capture_output=True).stdout.decode("utf-8").split("\0")
    reference_artifacts = {"output/metrics/intervention_evaluation_v1.json", "lab/PERSONAL_PILOT_PROTOCOL.json"}
    for name in filter(None, tracked):
        source = repo / name
        relative = source.relative_to(root)
        is_source = (len(relative.parts) == 1 and source.suffix.lower() == ".r") or (
            relative.parts[0] == "lab" and source.suffix.lower() in {".r", ".py"})
        if is_source or relative.as_posix() in reference_artifacts:
            destination = workspace / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, destination)
    env = dict(os.environ, LC_ALL="C", LANG="C")
    if env.get("FISCALSTUDY_R_LIBS"):
        env["R_LIBS_USER"] = env["FISCALSTUDY_R_LIBS"]
    executable = env.get("FISCALSTUDY_RSCRIPT") or shutil.which("Rscript")
    if not executable:
        raise RuntimeError("Rscript unavailable; configure FISCALSTUDY_RSCRIPT; no installation performed")
    print("R_ARTIFACT_ROOT=" + str(workspace), flush=True)
    with (workspace / "run.log").open("wb") as log:
        result = subprocess.run([executable, "tests/test_runner.R"], cwd=workspace, env=env,
                                stdout=log, stderr=subprocess.STDOUT)
    print((workspace / "run.log").read_text(encoding="utf-8", errors="replace")[-3000:])
    return result.returncode


if __name__ == "__main__":
    sys.exit(main())
