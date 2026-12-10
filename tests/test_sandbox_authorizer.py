"""SEC-045: a hash chain does not prove who authorized a capability grant.

AZ Browser accepts a grant only when its HMAC matches the configured
authorizer key. An untrusted page cannot grant itself file or
cross-origin access.
"""

from __future__ import annotations

import inspect
import json

import azbrowser.sandbox as sandbox_mod
from azbrowser.engine import Engine
from azbrowser.receipts import Ledger
from azbrowser.sandbox import (
    AUTHORIZER_ID_ENV,
    AUTHORIZER_KEY_ENV,
    authorizer_mac,
    grant_binding,
)

KEY = b"test-authorizer-key!"
OTHER = b"other-authorizer-key"
ORIGIN = "aziel://library"
BINDING = (
    '{"authorizer":"operator","capability":"network","origin":"aziel://library",'
    '"product":"AZ Browser","resource":"https://tracker.example","v":1}'
)
NETWORK_MAC = "830cf01a24b50786e85d964054fe37f1230c2772a74c5244c509bb9c1fb0790e"


def _engine(key: bytes | str | None = KEY, authorizer_id: str | None = "operator") -> Engine:
    return Engine(Ledger(), authorizer_key=key, authorizer_id=authorizer_id)


def _grant(eng: Engine, capability: str, resource: str, *, origin: str = ORIGIN, key: bytes = KEY, authorizer: str = "operator", mac: str | None = None):
    return eng.capability_grant(
        {
            "origin": origin,
            "capability": capability,
            "resource": resource,
            "authorizer": authorizer,
            "authorizer_mac": authorizer_mac(key, authorizer, origin, capability, resource) if mac is None else mac,
        }
    )


def test_sec_045_untrusted_page_cannot_grant_itself():
    source = inspect.getsource(sandbox_mod)
    assert "node_sign(" not in source
    assert "from .ed25519" not in source
    assert grant_binding("operator", ORIGIN, "network", "https://tracker.example") == BINDING
    assert authorizer_mac(KEY, "operator", ORIGIN, "network", "https://tracker.example") == NETWORK_MAC

    bare = _engine(key="", authorizer_id="")
    forged = bare.capability_grant(
        {"origin": ORIGIN, "capability": "file", "resource": "/tmp/secret.txt"}
    )
    assert forged["ok"] is False
    assert forged["code"] == "FG-GATE-REFUSE"
    assert forged["reason"] == "authorizer_unconfigured"
    assert forged["keys_leave_node"] is False
    assert forged["receipt"]["payload"]["node_signature"] is None
    assert "AZ Browser" in forged["display"]["summary"]
    assert bare.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/secret.txt"})["reason"] == "file_not_granted"
    assert bare.capability_check(
        {"origin": ORIGIN, "kind": "fetch", "target": "https://evil.example/x"}
    )["reason"] == "cross_origin_not_granted"
    assert bare.capability_check(
        {"origin": ORIGIN, "kind": "storage", "target": "aziel://other/key"}
    )["reason"] == "storage_outside_origin"
    assert bare.capability_check({"origin": ORIGIN, "kind": "storage", "target": "aziel://library/key"})["ok"] is True
    assert bare.sandbox.grants == []

    eng = _engine()
    missing = eng.capability_grant({"origin": ORIGIN, "capability": "file", "resource": "/tmp/secret.txt"})
    assert missing["ok"] is False
    assert missing["reason"] == "unverified_authorizer"
    assert "AZ Browser" in missing["display"]["summary"]
    assert eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/secret.txt"})["reason"] == "file_not_granted"

    wrong_key = _grant(eng, "file", "/tmp/secret.txt", key=OTHER)
    assert wrong_key["ok"] is False
    assert wrong_key["reason"] == "unverified_authorizer"
    rebound = eng.capability_grant(
        {
            "origin": ORIGIN,
            "capability": "file",
            "resource": "/tmp/other.txt",
            "authorizer_mac": authorizer_mac(KEY, "operator", ORIGIN, "file", "/tmp/secret.txt"),
        }
    )
    assert rebound["reason"] == "unverified_authorizer"
    other_id = _grant(eng, "file", "/tmp/secret.txt", authorizer="page")
    assert other_id["reason"] == "unverified_authorizer"
    assert eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/secret.txt"})["reason"] == "file_not_granted"
    assert eng.capability_check(
        {"origin": ORIGIN, "kind": "fetch", "target": "https://other.example/a"}
    )["reason"] == "cross_origin_not_granted"

    planted = {
        "origin": ORIGIN,
        "capability": "file",
        "resource": "/tmp/secret.txt",
        "authorizer": "operator",
        "authorizer_mac": "0" * 64,
        "receipt": {"hash": "dead", "action": "capability_grant"},
    }
    eng.sandbox.grants.append(planted)
    assert eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/secret.txt"})["reason"] == "file_not_granted"

    file_grant = _grant(eng, "file", "/tmp/secret.txt")
    assert file_grant["ok"] is True
    assert file_grant["authorizer_verified"] is True
    assert file_grant["grant"]["authorizer"] == "operator"
    assert file_grant["keys_leave_node"] is False
    assert file_grant["receipt"]["payload"]["node_signature"] is None
    assert file_grant["receipt"]["payload"]["authorizer_verified"] is True
    assert KEY.decode() not in json.dumps(file_grant)
    allowed_file = eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/secret.txt"})
    assert allowed_file["ok"] is True
    assert allowed_file["receipt"]["hash"] == file_grant["receipt"]["hash"]
    assert eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/other.txt"})["reason"] == "file_not_granted"
    assert eng.capability_check(
        {"origin": ORIGIN, "kind": "fetch", "target": "https://other.example/a"}
    )["reason"] == "cross_origin_not_granted"
    assert eng.capability_check(
        {"origin": ORIGIN, "kind": "network", "target": "https://tracker.example/pixel"}
    )["reason"] == "network_not_granted"

    fetch_grant = _grant(eng, "fetch", "https://other.example")
    assert fetch_grant["ok"] is True
    assert eng.capability_check({"origin": ORIGIN, "kind": "fetch", "target": "https://other.example/a"})["ok"] is True
    assert eng.capability_check({"origin": ORIGIN, "kind": "fetch", "target": "https://elsewhere.example/a"})["reason"] == "cross_origin_not_granted"

    eng.sandbox.grants[-2]["resource"] = "/tmp/other.txt"
    assert eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/other.txt"})["reason"] == "file_not_granted"
    assert eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/secret.txt"})["reason"] == "file_not_granted"

    leaked = eng.capability_grant(
        {
            "origin": ORIGIN,
            "capability": "network",
            "resource": "https://tracker.example",
            "authorizer_key": KEY.decode(),
            "authorizer_mac": NETWORK_MAC,
        }
    )
    assert leaked["reason"] == "keys_must_stay_on_node"
    assert KEY.decode() not in json.dumps(leaked)
    assert eng.receipt_verify({})["ok"] is True


def test_sec_045_authorizer_key_comes_from_configuration(monkeypatch):
    monkeypatch.setenv(AUTHORIZER_KEY_ENV, KEY.hex())
    monkeypatch.setenv(AUTHORIZER_ID_ENV, "operator")
    eng = Engine(Ledger())
    grant = eng.capability_grant(
        {
            "origin": ORIGIN,
            "capability": "network",
            "resource": "https://tracker.example",
            "authorizer_mac": NETWORK_MAC,
        }
    )
    assert grant["ok"] is True
    assert grant["grant"]["authorizer"] == "operator"
    allowed = eng.capability_check(
        {"origin": ORIGIN, "kind": "network", "target": "https://tracker.example/pixel"}
    )
    assert allowed["ok"] is True
    monkeypatch.setenv(AUTHORIZER_KEY_ENV, "too-short")
    short = Engine(Ledger())
    refused = short.capability_grant(
        {"origin": ORIGIN, "capability": "network", "resource": "https://tracker.example", "authorizer_mac": NETWORK_MAC}
    )
    assert refused["reason"] == "authorizer_unconfigured"
