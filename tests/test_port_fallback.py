"""ARCH-001 / AUD-071 / AUD-135: AZBrowser default port 8878 collides with AZHub and AZChat.

Default startup keeps 8878 as its first try and falls back to the next free port
when it is taken; an explicit --port fails closed with an accurate message.
"""

from __future__ import annotations

import socket
import threading

import pytest

from azbrowser import cli, ui


def _free_base() -> int:
    """Find a base port whose next few ports are free on 127.0.0.1."""
    for _ in range(50):
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        base = s.getsockname()[1]
        s.close()
        if base > 65000:
            continue
        held = []
        ok = True
        try:
            for p in range(base, base + 3):
                t = socket.socket()
                t.bind(("127.0.0.1", p))
                held.append(t)
        except OSError:
            ok = False
        finally:
            for t in held:
                t.close()
        if ok:
            return base
    pytest.skip("no free port block")


def _occupy(port: int) -> socket.socket:
    s = socket.socket()
    s.bind(("127.0.0.1", port))
    s.listen(1)
    return s


class _Stop(Exception):
    pass


def _run_serve(monkeypatch, **kwargs):
    """Run ui.serve until it starts serving; return (bound_port, rc)."""
    seen = {}

    def fake_forever(self, *a, **k):
        seen["port"] = self.server_address[1]
        raise KeyboardInterrupt

    monkeypatch.setattr(ui.ThreadingHTTPServer, "serve_forever", fake_forever)
    rc = ui.serve("127.0.0.1", **kwargs)
    return seen.get("port"), rc


def test_default_port_used_when_free(monkeypatch):
    base = _free_base()
    port, rc = _run_serve(monkeypatch, port=base, fallback=True)
    assert rc == 0
    assert port == base


def test_default_falls_back_when_busy(monkeypatch, capsys):
    base = _free_base()
    blocker = _occupy(base)
    try:
        port, rc = _run_serve(monkeypatch, port=base, fallback=True)
    finally:
        blocker.close()
    assert rc == 0
    assert port == base + 1
    out = capsys.readouterr().out
    assert f"Open http://127.0.0.1:{base + 1}/" in out
    assert f"Port {base} is already in use" in out


def test_explicit_busy_port_fails_closed(monkeypatch, capsys):
    base = _free_base()
    blocker = _occupy(base)
    try:
        port, rc = _run_serve(monkeypatch, port=base, fallback=False)
    finally:
        blocker.close()
    assert rc == 1
    assert port is None
    err = capsys.readouterr().err
    assert f"Port {base} is already in use" in err
    assert "already open" not in err


def test_cli_has_port_flag_and_detects_explicit(monkeypatch):
    calls = []
    monkeypatch.setattr(ui, "serve", lambda **kw: calls.append(kw) or 0)
    monkeypatch.delenv("AZBROWSER_PORT", raising=False)
    assert cli.main(["ui"]) == 0
    assert cli.main(["ui", "--port", str(ui.PORT)]) == 0
    assert calls == [
        {"port": ui.PORT, "fallback": True},
        {"port": ui.PORT, "fallback": False},
    ]
    assert cli.main(["ui", "--port", "70000"]) == 2


def test_cli_explicit_busy_port_subprocess_message(monkeypatch):
    base = _free_base()
    blocker = _occupy(base)
    try:
        monkeypatch.setattr(
            ui.ThreadingHTTPServer, "serve_forever", lambda self, *a, **k: None
        )
        rc = cli.main(["ui", "--port", str(base)])
    finally:
        blocker.close()
    assert rc == 1
