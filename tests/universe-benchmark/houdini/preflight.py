"""Find Houdini and its licence category without installing or buying anything."""

import argparse
import ctypes
import glob
import json
import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MARKER = "@@HOUDINI_PROBE@@"
# Only these two may be used commercially; everything else fails closed.
COMMERCIAL = {"Commercial": ".hip", "Indie": ".hiplc"}


class OutputRefused(RuntimeError):
    pass


def classify_licence(category):
    name = str(category or "").rsplit(".", 1)[-1]
    eligible = name in COMMERCIAL
    return {
        "category": name or "unknown",
        "commercial_eligible": eligible,
        "use": "commercial" if eligible else "noncommercial",
        "hip_extension": COMMERCIAL.get(name, ".hipnc"),
    }


def ensure_output_allowed(path, licence):
    """Noncommercial files may only be written where git ignores them."""
    if licence["commercial_eligible"]:
        return
    path = Path(path).resolve()
    parent = next(p for p in path.parents if p.is_dir())
    try:
        result = subprocess.run(
            ["git", "-C", str(parent), "check-ignore", "-q", str(path)],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=30,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise OutputRefused(f"cannot confirm {path} is gitignored: {error}") from None
    if result.returncode != 0:
        raise OutputRefused(
            f"{licence['category']} output is noncommercial and {path} is not gitignored"
        )


def _registry_installs():
    try:
        import winreg
    except ImportError:
        return []
    found = []

    def walk(key, depth):
        subkeys, values, _ = winreg.QueryInfoKey(key)
        for index in range(values):
            value = winreg.EnumValue(key, index)[1]
            if isinstance(value, str):
                found.append(Path(value) / "bin" / "hython.exe")
        if depth:
            for index in range(subkeys):
                with winreg.OpenKey(key, winreg.EnumKey(key, index)) as child:
                    walk(child, depth - 1)

    try:
        with winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Side Effects Software",
            access=winreg.KEY_READ | winreg.KEY_WOW64_64KEY,
        ) as root:
            walk(root, 3)
    except OSError:
        pass
    return found


def _path_installs():
    # Not shutil.which: on Windows it searches the current directory first,
    # where a planted hython would also hide the real one.
    name = "hython.exe" if os.name == "nt" else "hython"
    cwd = Path.cwd().resolve()
    entries = [Path(e) for e in os.environ.get("PATH", "").split(os.pathsep) if e]
    return [e / name for e in entries if e.is_absolute() and not (e / name).resolve().is_relative_to(cwd)]


def find_installs():
    """Existing hython executables, in order of preference."""
    candidates = []
    if os.environ.get("HFS"):
        candidates.append(("HFS", Path(os.environ["HFS"]) / "bin" / ("hython.exe" if os.name == "nt" else "hython")))
    candidates += [("PATH", p) for p in _path_installs()]
    program_files = os.environ.get("ProgramFiles", r"C:\Program Files")
    pattern = os.path.join(glob.escape(program_files), "Side Effects Software", "Houdini*", "bin", "hython.exe")
    candidates += [("ProgramFiles", Path(p)) for p in sorted(glob.glob(pattern), reverse=True)]
    candidates += [("registry", p) for p in _registry_installs()]
    seen, installs = set(), []
    for source, path in candidates:
        if path.is_file() and path.resolve() not in seen:
            seen.add(path.resolve())
            installs.append({"source": source, "hython": str(path.resolve())})
    return installs


def background_flags():
    if os.name != "nt":
        return {}
    return {"creationflags": subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS}


def query_hython(hython, timeout=180):
    """Importing hou checks out an already installed licence; nothing is activated."""
    result = subprocess.run(
        [hython, str(Path(__file__).resolve()), "--probe"],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=timeout,
        **background_flags(),
    )
    for line in result.stdout.splitlines():
        if line.startswith(MARKER):
            return json.loads(line[len(MARKER):])
    raise RuntimeError(f"hython exit {result.returncode}: {(result.stderr or result.stdout).strip()[-2000:]}")


def probe():
    import hou

    print(MARKER + json.dumps({
        "version": hou.applicationVersionString(),
        "licence_category": str(hou.licenseCategory()),
    }))


def hardware():
    info = {"gpu": None, "ram_bytes": None}
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"],
            stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=30, check=True,
        ).stdout
        name, vram, driver = (part.strip() for part in out.splitlines()[0].split(","))
        info["gpu"] = {"name": name, "vram_mib": int(vram), "driver": driver}
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        pass
    if os.name == "nt":
        class Memory(ctypes.Structure):
            _fields_ = [("length", ctypes.c_uint32), ("load", ctypes.c_uint32)] + [
                (name, ctypes.c_uint64) for name in
                ("total", "avail", "page_total", "page_avail", "virtual_total", "virtual_avail", "extended")
            ]

        memory = Memory(length=ctypes.sizeof(Memory))
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(memory)):
            info["ram_bytes"] = memory.total
    return info


def preflight():
    report = {"status": "houdini_not_found", "installs": find_installs(), "hardware": hardware()}
    if not report["installs"]:
        report["message"] = "No hython found via HFS, PATH, Program Files or the registry."
        return report
    failures = []
    for install in report["installs"]:
        try:
            found = query_hython(install["hython"])
            version, category = found["version"], found["licence_category"]
        except (OSError, RuntimeError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired) as error:
            failures.append(f"{install['hython']}: {error}")
            continue
        report.update(status="ok", hython=install["hython"], version=version,
                      licence=classify_licence(category))
        return report
    report.update(status="hython_failed",
                  message="no hython could report a licence: " + "; ".join(failures))
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", default=str(HERE.parents[2] / ".tmp" / "universe-benchmark" / "houdini" / "preflight.json"))
    parser.add_argument("--probe", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if args.probe:
        probe()
        return 0
    report = preflight()
    path = Path(args.report)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0 if report["status"] == "ok" else 2


if __name__ == "__main__":
    sys.exit(main())
