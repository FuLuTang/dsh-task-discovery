# Python guard for channel scripts (loaded through PYTHONPATH): commands
# started with subprocess, os.system/popen, os.exec*/spawn*/posix_spawn* are
# judged against the plugin's command allowlist (by the same Node checker the
# plugin uses), and http.client requests other than GET/HEAD are refused
# (urllib, urllib3 and requests send through http.client). A refusal ends
# the run with exit code 97 and a TD-BLOCKED line on stderr.
import os
import sys

_BLOCKED_EXIT = 97
_MARK = "TD-BLOCKED:"
_NODE = os.environ.get("TD_GUARD_NODE")
_DIR = os.environ.get("TD_GUARD_DIR")


def _block(what, why):
    try:
        sys.stdout.flush()
    except Exception:
        pass
    try:
        sys.stderr.write("\n%s %s — %s. Channel scripts may start only commands on the plugin's command allowlist and may not send write requests; the main agent can allow a command that changes no outside state.\n" % (_MARK, what, why))
        sys.stderr.flush()
    finally:
        os._exit(_BLOCKED_EXIT)


def _install():
    import json
    import subprocess

    check_script = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "check.cjs")
    orig_popen_init = subprocess.Popen.__init__
    checking = {"busy": False}

    def judge(cmd):
        if checking["busy"]:
            return
        if isinstance(cmd, (bytes, bytearray)):
            cmd = cmd.decode("utf-8", "replace")
        if isinstance(cmd, os.PathLike):
            cmd = [os.fspath(cmd)]
        if not isinstance(cmd, str):
            cmd = [os.fsdecode(c) if isinstance(c, (bytes, os.PathLike)) else str(c) for c in cmd]
        checking["busy"] = True
        try:
            p = subprocess.Popen([_NODE, check_script, json.dumps(cmd)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            out, _ = p.communicate(timeout=30)
            code = p.returncode
        except Exception as e:  # the checker itself failed: refuse
            out, code = str(e).encode(), _BLOCKED_EXIT
        finally:
            checking["busy"] = False
        if code != 0:
            _block("command", out.decode("utf-8", "replace") or "not on the command allowlist")

    def keep_env(env):
        # The allowed command's own helpers are not judged again.
        env = dict(os.environ if env is None else env)
        env["TD_GUARD_TRUSTED"] = "1"
        for k in ("NODE_OPTIONS", "TD_GUARD_RULES", "TD_GUARD_NODE", "TD_GUARD_DIR", "PYTHONPATH"):
            if k in os.environ:
                env[k] = os.environ[k]
        shim = os.path.join(_DIR, "bin") if _DIR else None
        if shim:
            cur = env.get("PATH", os.environ.get("PATH", ""))
            if shim not in cur.split(os.pathsep):
                env["PATH"] = shim + os.pathsep + cur
        return env

    def popen_init(self, args, *a, **kw):
        if kw.get("shell"):
            judge(args if isinstance(args, str) else " ".join(map(str, args)))
        else:
            judge([args] if isinstance(args, (str, bytes, os.PathLike)) else list(args))
        if not checking["busy"]:
            kw["env"] = keep_env(kw.get("env"))
        return orig_popen_init(self, args, *a, **kw)

    subprocess.Popen.__init__ = popen_init

    orig_system = os.system

    def trusted(call):
        prev = os.environ.get("TD_GUARD_TRUSTED")
        os.environ["TD_GUARD_TRUSTED"] = "1"
        try:
            return call()
        finally:
            if prev is None:
                os.environ.pop("TD_GUARD_TRUSTED", None)
            else:
                os.environ["TD_GUARD_TRUSTED"] = prev

    def system(command):
        judge(command)
        return trusted(lambda: orig_system(command))

    os.system = system

    orig_popen = os.popen

    def popen(cmd, *a, **kw):
        judge(cmd)
        return trusted(lambda: orig_popen(cmd, *a, **kw))

    os.popen = popen

    for name in ("execv", "execve", "execl", "execle", "execlp", "execlpe", "execvp", "execvpe"):
        orig = getattr(os, name, None)
        if orig is None:
            continue

        def make(orig, name):
            def guarded(file, *args):
                if name.startswith("execl"):
                    argv = list(args[:-1]) if name.endswith("e") else list(args)
                else:
                    argv = list(args[0]) if args else [file]
                judge([file] + argv[1:] if argv else [file])
                os.environ["TD_GUARD_TRUSTED"] = "1"
                return orig(file, *args)
            return guarded

        setattr(os, name, make(orig, name))

    for name in ("spawnv", "spawnve", "spawnl", "spawnle", "spawnlp", "spawnlpe", "spawnvp", "spawnvpe"):
        orig = getattr(os, name, None)
        if orig is None:
            continue

        def make_spawn(orig, name):
            def guarded(mode, file, *args):
                if name.startswith("spawnl"):
                    argv = list(args[:-1]) if name.endswith("e") else list(args)
                else:
                    argv = list(args[0]) if args else [file]
                judge([file] + argv[1:] if argv else [file])
                return trusted(lambda: orig(mode, file, *args))
            return guarded

        setattr(os, name, make_spawn(orig, name))

    for name in ("posix_spawn", "posix_spawnp"):
        orig = getattr(os, name, None)
        if orig is None:
            continue

        def make_ps(orig):
            def guarded(path, argv, *a, **kw):
                judge([path] + list(argv)[1:])
                return trusted(lambda: orig(path, argv, *a, **kw))
            return guarded

        setattr(os, name, make_ps(orig))

    import http.client as hc

    orig_putrequest = hc.HTTPConnection.putrequest

    def putrequest(self, method, url, *a, **kw):
        m = str(method or "GET").upper()
        if m not in ("GET", "HEAD"):
            _block("request %s %s%s" % (m, getattr(self, "host", ""), url), "write requests (anything but GET or HEAD) are not allowed")
        return orig_putrequest(self, method, url, *a, **kw)

    hc.HTTPConnection.putrequest = putrequest


def _chain_original():
    # Run the sitecustomize this one shadows (the system's), if any.
    import importlib.machinery
    import importlib.util

    here = os.path.dirname(os.path.abspath(__file__))
    for entry in sys.path:
        if not entry or os.path.abspath(entry) == here:
            continue
        spec = importlib.machinery.PathFinder.find_spec("sitecustomize", [entry])
        if spec and spec.origin and os.path.abspath(spec.origin) != os.path.abspath(__file__):
            try:
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
            except Exception:
                pass
            break


if _NODE and _DIR and os.environ.get("TD_GUARD_TRUSTED") != "1":
    _install()
_chain_original()
