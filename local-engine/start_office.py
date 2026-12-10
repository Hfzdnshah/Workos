"""Launch the user's local Office and prepare Ollama when it is installed."""
import errno
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from threading import Thread

from engine import config

HERE = Path(__file__).resolve().parent
ENGINE_URL = f"http://{config.HOST}:{config.PORT}"
DEFAULT_MODEL = "llama3.2:3b"
ENGINE_SERVICE = "ai-command-office-engine"
LOCAL_HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _get_json(url, timeout=1):
    try:
        with LOCAL_HTTP.open(url, timeout=timeout) as response:
            return json.load(response)
    except (OSError, ValueError):
        return None


def _engine_health():
    return _get_json(ENGINE_URL + "/health")


def _build():
    result = subprocess.run(["git", "-C", str(HERE.parent), "rev-parse", "--short", "HEAD"],
                            capture_output=True, text=True, check=True)
    return result.stdout.strip()


def _ollama_executable():
    exe = shutil.which("ollama")
    if exe:
        return exe
    for parent in (
        Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "Programs" / "Ollama",
        Path(os.environ.get("ProgramFiles") or Path.home()) / "Ollama",
    ):
        path = parent / "ollama.exe"
        if path.is_file():
            return str(path)
    return None


def _ollama_models(url):
    response = _get_json(url + "/api/tags", timeout=2)
    if not isinstance(response, dict) or not isinstance(response.get("models"), list):
        return None
    return response["models"]


def _prepare_ollama():
    url = config.OLLAMA_URL.rstrip("/")
    host = urllib.parse.urlsplit(url)
    exe = _ollama_executable()
    env = os.environ.copy()
    local = host.scheme == "http" and host.hostname in (config.HOST, "localhost") and not host.path and not host.username
    if local:
        env["OLLAMA_HOST"] = f"{config.HOST}:{host.port or 80}"
    models = _ollama_models(url)
    if models is None:
        if not (local and exe):
            print(f"Ollama is unavailable at {url}. Install or open Ollama to use Content Factory.")
            return
        log_dir = config.HOME / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        log = log_dir / "ollama-serve.log"
        with log.open("ab") as output:
            subprocess.Popen([exe, "serve"], env=env, stdin=subprocess.DEVNULL, stdout=output,
                             stderr=subprocess.STDOUT, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            models = _ollama_models(url)
            if models is not None:
                break
            time.sleep(0.5)
        if models is None:
            print(f"Ollama could not start. See {log}. Video editing is still available.")
            return
    if models:
        print(f"Ollama is ready at {url} ({len(models)} model(s)).")
    elif local and exe:
        print(f"Ollama is running. Downloading {DEFAULT_MODEL} for first use ...")
        result = subprocess.run([exe, "pull", DEFAULT_MODEL], env=env)
        if result.returncode == 0 and _ollama_models(url):
            print("Ollama model is ready for Content Factory.")
        else:
            print("Ollama model download did not finish. Check internet access and rerun this launcher.")
    else:
        print(f"Ollama is running at {url}, but has no models. Add a model in Ollama to use Content Factory.")


def _prepare_ollama_safely():
    try:
        _prepare_ollama()
    except (OSError, ValueError) as error:
        print(f"Ollama setup failed: {error}. Video editing is still available.")


def _open_office():
    url = ENGINE_URL + "/office"
    print(f"Opening Office: {url}")
    if not webbrowser.open(url):
        print(f"Open {url} in your browser.")


def _port_occupied():
    # Test whether the engine can bind. On Windows a connection to a free port
    # can time out instead of returning ConnectionRefusedError.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        if sys.platform == "win32":
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            listener.bind((config.HOST, config.PORT))
        except OSError as error:
            if error.errno == errno.EADDRINUSE or getattr(error, "winerror", None) in (10013, 10048):
                return True
            raise
        return False


def main():
    build = _build()
    existing = _engine_health()
    if isinstance(existing, dict) and existing.get("service") == ENGINE_SERVICE:
        if existing.get("build") != build:
            print(f"An older or different Office engine ({existing.get('version', 'unknown')}) is using {ENGINE_URL}.")
            print("Close its old AI Command Office Local Engine window and double-click Start-Office.cmd again.")
            return 1
        print(f"Office engine {existing['version']} (build {build}) is already running.")
        _open_office()
        _prepare_ollama_safely()
        return 0
    if _port_occupied():
        print(f"Office cannot bind to {ENGINE_URL}. The port is in use or reserved.")
        print("Close any old Office engine window and run Start-Office.cmd again.")
        return 1

    print(f"Starting Local Engine at {ENGINE_URL} ...")
    engine = subprocess.Popen([sys.executable, "-u", str(HERE / "run_engine.py")], cwd=HERE)
    try:
        deadline = time.monotonic() + 30
        while engine.poll() is None and time.monotonic() < deadline:
            health = _engine_health()
            if (isinstance(health, dict) and health.get("service") == ENGINE_SERVICE and
                    health.get("build") == build):
                print(f"Office engine {health['version']} (build {build}) is ready.")
                _open_office()
                Thread(target=_prepare_ollama_safely, daemon=True).start()
                return engine.wait()
            time.sleep(0.35)
        if engine.returncode is None:
            print(f"Local Engine did not respond at {ENGINE_URL}/health within 30 seconds.")
        else:
            print(f"Local Engine exited with code {engine.returncode}. Check the engine message above.")
        return 1
    except KeyboardInterrupt:
        return 0
    finally:
        if engine.poll() is None:
            engine.terminate()
            try:
                engine.wait(timeout=5)
            except subprocess.TimeoutExpired:
                engine.kill()
                engine.wait()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, subprocess.CalledProcessError) as error:
        print(f"Office could not start: {error}")
        raise SystemExit(1)
