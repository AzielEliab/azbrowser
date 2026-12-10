"""Shared grant-scope vectors. The Worker suite loads the same file."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from azbrowser.engine import Engine
from azbrowser.receipts import Ledger
from azbrowser.sandbox import (
    authorizer_mac,
    collapse_url_path,
    grant_binding,
    normalize_file_path,
    parse_expires,
    parse_expires_token,
    url_within,
)

VECTORS = json.loads(Path(__file__).parent.joinpath("fixtures/grant-scope-vectors.json").read_text(encoding="utf-8"))
KEY = VECTORS["key_utf8"].encode("utf-8")
ORIGIN = VECTORS["origin"]


def _engine(file_base: str | None = None) -> Engine:
    return Engine(Ledger(), authorizer_key=KEY, authorizer_id=VECTORS["authorizer"], file_base=file_base)


def test_shared_url_vectors_agree():
    for case in VECTORS["urls"]:
        covered = url_within(case["resource"], case["target"])
        assert covered is (case["expect"] == "allow"), case["id"]
        eng = _engine()
        mac = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, case["kind"], case["resource"])
        grant = eng.capability_grant(
            {
                "origin": ORIGIN,
                "capability": case["kind"],
                "resource": case["resource"],
                "authorizer_mac": mac,
            }
        )
        assert grant["ok"] is True, case["id"]
        assert grant["revocation"] == "none"
        assert "no revocation list" in grant["limit"]
        assert "no expires does not expire" in grant["limit"]
        out = eng.capability_check({"origin": ORIGIN, "kind": case["kind"], "target": case["target"]})
        assert out["ok"] is (case["expect"] == "allow"), case["id"]


def test_backslash_host_is_not_same_origin():
    for case in VECTORS["unguarded"]:
        eng = _engine()
        out = eng.capability_check({"origin": case["origin"], "kind": case["kind"], "target": case["target"]})
        assert out["ok"] is False, case["id"]
        assert out.get("allowed") is not True


def test_expires_is_inside_the_hmac():
    row = VECTORS["hmac"]
    binding = grant_binding(
        VECTORS["authorizer"], ORIGIN, row["capability"], row["resource"], expires=row["expires"]
    )
    assert binding == row["binding"]
    mac = authorizer_mac(
        KEY, VECTORS["authorizer"], ORIGIN, row["capability"], row["resource"], expires=row["expires"]
    )
    assert mac == row["mac"]
    eng = _engine()
    ok = eng.capability_grant(
        {
            "origin": ORIGIN,
            "capability": row["capability"],
            "resource": row["resource"],
            "expires": row["expires"],
            "authorizer_mac": row["mac"],
        }
    )
    assert ok["ok"] is True
    moved = eng.capability_grant(
        {
            "origin": ORIGIN,
            "capability": row["capability"],
            "resource": row["resource"],
            "expires": row["expires"] + 1,
            "authorizer_mac": row["mac"],
        }
    )
    assert moved["reason"] == "unverified_authorizer"
    bare = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, row["capability"], row["resource"])
    smuggled = eng.capability_grant(
        {
            "origin": ORIGIN,
            "capability": row["capability"],
            "resource": row["resource"],
            "expires": row["expires"],
            "authorizer_mac": bare,
        }
    )
    assert smuggled["reason"] == "unverified_authorizer"


def test_expires_tokens_and_float():
    for case in VECTORS["expires_tokens"]:
        if case["expect"] == "accept":
            assert parse_expires_token(case["token"]) == int(case["token"])
        else:
            with pytest.raises(ValueError):
                parse_expires_token(case["token"])
    with pytest.raises(ValueError):
        parse_expires(2000000000.0)
    eng = _engine()
    mac = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, "network", "https://files.example/v1")
    out = eng.capability_grant(
        {
            "origin": ORIGIN,
            "capability": "network",
            "resource": "https://files.example/v1",
            "expires": 2000000000.0,
            "authorizer_mac": mac,
        }
    )
    assert out["reason"] == "bad_grant"


def test_dotdot_above_root_and_leftover_dotdot(tmp_path):
    assert collapse_url_path("/../admin") is None
    assert normalize_file_path("../../etc/passwd", str(tmp_path)) is None


def test_stored_grant_expiry_and_origin_are_checked(tmp_path):
    eng = _engine(file_base=str(tmp_path))
    expired_mac = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, "file", "/tmp/docs", expires=1)
    eng.sandbox.grants.append(
        {
            "origin": ORIGIN,
            "capability": "file",
            "resource": "/tmp/docs",
            "authorizer": VECTORS["authorizer"],
            "authorizer_mac": expired_mac,
            "allow_all": False,
            "expires": 1,
            "receipt": {"hash": "expired", "action": "capability_grant"},
        }
    )
    assert eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/docs/note.txt"})["reason"] == "file_not_granted"
    other_mac = authorizer_mac(KEY, VECTORS["authorizer"], "aziel://other", "file", "/tmp/docs")
    eng.sandbox.grants.append(
        {
            "origin": "aziel://other",
            "capability": "file",
            "resource": "/tmp/docs",
            "authorizer": VECTORS["authorizer"],
            "authorizer_mac": other_mac,
            "allow_all": False,
            "expires": None,
            "receipt": {"hash": "other", "action": "capability_grant"},
        }
    )
    assert eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "/tmp/docs/note.txt"})["reason"] == "file_not_granted"


def test_relative_symlink_cannot_leave_the_grant(tmp_path):
    root = tmp_path / "base"
    docs = root / "fs" / "docs"
    secret = root / "fs" / "secret"
    docs.mkdir(parents=True)
    secret.mkdir()
    (docs / "note.txt").write_text("yes", encoding="utf-8")
    (secret / "s.txt").write_text("no", encoding="utf-8")
    (docs / "link").symlink_to(Path("../secret"), target_is_directory=True)
    (docs / "flink").symlink_to(Path("../secret/s.txt"))
    (docs / "etclink").symlink_to(Path("/etc"))
    eng = _engine(file_base=str(root))
    mac = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, "file", "fs/docs")
    grant = eng.capability_grant(
        {"origin": ORIGIN, "capability": "file", "resource": "fs/docs", "authorizer_mac": mac}
    )
    assert grant["ok"] is True
    note = eng.capability_check({"origin": ORIGIN, "kind": "file", "target": "fs/docs/note.txt"})
    assert note["ok"] is True
    assert note["path_check"] == "realpath"
    assert "realpath" in note["path_check_note"]
    for target in ("fs/docs/link/s.txt", "fs/docs/flink", "fs/docs/etclink/passwd"):
        denied = eng.capability_check({"origin": ORIGIN, "kind": "file", "target": target})
        assert denied["reason"] == "file_not_granted", target
        assert denied["path_check"] == "realpath"
