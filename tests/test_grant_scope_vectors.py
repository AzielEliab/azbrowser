"""Shared grant-scope vectors. The Worker suite loads the same file."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from azbrowser.engine import Engine
from azbrowser.receipts import Ledger
from azbrowser.sandbox import (
    _decode_percent,
    _url_path,
    authorizer_mac,
    collapse_url_path,
    grant_binding,
    normalize_file_path,
    parse_expires,
    parse_expires_token,
    url_rejected,
    url_scope,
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


def test_parsed_urls_and_guards_are_pinned():
    for row in VECTORS["parsed_urls"]:
        assert url_rejected(row["value"]) is False, row["id"]
        assert _url_path(row["value"]) == row["raw_path"], row["id"]
        assert collapse_url_path(row["raw_path"]) == row["path"], row["id"]
        assert url_scope(row["value"]) == (row["origin"], row["path"]), row["id"]
    for row in VECTORS["collapsed_paths"]:
        assert collapse_url_path(row["path"]) == row["expect"], row["id"]
    for row in VECTORS["url_guards"]:
        assert url_rejected(row["value"]) is row["rejected"], row["id"]


def test_every_control_and_shared_edge_is_refused():
    assert VECTORS["control_codes"] == list(range(32)) + [127]
    assert VECTORS["edge_codes"] == [
        0x20, 0x85, 0xA0, 0x1680, *range(0x2000, 0x200B), 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF,
    ]
    eng = _engine()
    mac = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, "fetch", "https://h/public")
    assert eng.capability_grant(
        {"origin": ORIGIN, "capability": "fetch", "resource": "https://h/public", "authorizer_mac": mac}
    )["ok"] is True
    for code in VECTORS["control_codes"]:
        ch = chr(code)
        trailing = "https://h/public/.." + ch
        inside = "https://h/a" + ch + "b"
        assert url_rejected(trailing) is True, hex(code)
        assert url_rejected(inside) is True, hex(code)
        out = eng.capability_check({"origin": ORIGIN, "kind": "fetch", "target": trailing})
        assert out["ok"] is False, hex(code)
        assert out.get("allowed") is not True, hex(code)
        dirty = eng.capability_grant(
            {
                "origin": ORIGIN,
                "capability": "fetch",
                "resource": "https://h/public" + ch,
                "authorizer_mac": "ab" * 32,
            }
        )
        assert dirty["reason"] == "bad_grant", hex(code)
    for code in VECTORS["edge_codes"]:
        ch = chr(code)
        assert url_rejected(ch + "https://h/public") is True, hex(code)
        assert url_rejected("https://h/public" + ch) is True, hex(code)
    bom = eng.capability_grant(
        {
            "origin": ORIGIN,
            "capability": "fetch",
            "resource": "https://h/public\ufeff",
            "authorizer_mac": "ab" * 32,
        }
    )
    assert bom["reason"] == "bad_grant"
    assert normalize_file_path("/tmp/docs\ufeff", "/tmp") is None
    assert normalize_file_path("/tmp/docs\u001c", "/tmp") is None
    for code in VECTORS["control_codes"]:
        for token in (f"%{code:02x}", f"%{code:02X}"):
            target = f"https://h/public/a{token}b"
            assert url_rejected(target) is True, token
            out = eng.capability_check({"origin": ORIGIN, "kind": "fetch", "target": target})
            assert out["ok"] is False, token
            assert out.get("allowed") is not True, token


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


def test_parser_guards_are_each_visible():
    assert url_rejected("https://files.example/a\\b") is True
    assert url_rejected(" https://files.example/v1") is True
    assert url_rejected("https://files.example/v1 ") is True
    assert url_rejected("https://files.example/%zz") is True
    assert url_rejected("https://files.example/%c0%ae") is True
    assert collapse_url_path("/v1/..\\admin") is None
    assert collapse_url_path("/a+b") is None
    assert collapse_url_path("/a\x00b") is None
    assert collapse_url_path("/v1/%zz") is None
    assert _decode_percent("a\\b") is None
    assert _decode_percent("a+b") is None
    assert _decode_percent("a\x00b") is None
    assert _decode_percent("%zz") is None
    assert normalize_file_path(" /tmp/docs", "/tmp") is None


def test_bad_targets_refuse_with_a_receipt(tmp_path):
    eng = _engine(file_base=str(tmp_path))
    mac = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, "file", "docs")
    assert eng.capability_grant(
        {"origin": ORIGIN, "capability": "file", "resource": "docs", "authorizer_mac": mac}
    )["ok"] is True
    for kind, target in (
        ("fetch", "https://files.example:99999/v1"),
        ("fetch", "https://files.example:abc/v1"),
        ("network", "https://files.example\uff0fv1"),
        ("file", "docs/%00.txt"),
    ):
        out = eng.capability_check({"origin": ORIGIN, "kind": kind, "target": target})
        assert out["ok"] is False, target
        assert out["receipt"]["action"] == "capability_check"
        assert out["receipt"]["hash"]


def test_symlink_dotdot_and_absolute_realpath(tmp_path):
    base = tmp_path / "base"
    docs = base / "docs"
    secret = tmp_path / "secret"
    docs.mkdir(parents=True)
    secret.mkdir()
    (secret / "zz.txt").write_text("no", encoding="utf-8")
    (docs / "link").symlink_to(Path("../../secret"), target_is_directory=True)
    (docs / "out").symlink_to(secret / "zz.txt")
    eng = _engine(file_base=str(base))
    mac = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, "file", "docs")
    assert eng.capability_grant(
        {"origin": ORIGIN, "capability": "file", "resource": "docs", "authorizer_mac": mac}
    )["ok"] is True
    for target in ("docs/link/../zz.txt", "docs/link/%2e%2e/zz.txt", "docs/out"):
        denied = eng.capability_check({"origin": ORIGIN, "kind": "file", "target": target})
        assert denied["reason"] == "file_not_granted", target
        assert "decision" in denied["path_check_note"]
        assert "hardlink" in denied["path_check_note"]
    absolute = str(docs)
    abs_mac = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, "file", absolute)
    assert eng.capability_grant(
        {"origin": ORIGIN, "capability": "file", "resource": absolute, "authorizer_mac": abs_mac}
    )["ok"] is True
    for target in (
        str(docs / "link" / ".." / "zz.txt"),
        absolute + "/link/%2e%2e/zz.txt",
        str(docs / "out"),
    ):
        denied = eng.capability_check({"origin": ORIGIN, "kind": "file", "target": target})
        assert denied["reason"] == "file_not_granted", target


def test_interior_bom_segments_fail_closed():
    """U+FEFF inside a segment is the same refusal on both engines.

    Dropping every U+FEFF must not leave ``.``, ``..``, or a dot segment
    with a ``;`` parameter. That includes a literal BOM, ``%EF%BB%BF``,
    and a second decode. ``%25`` and ``50%25`` stay allowed. ``..;`` stays
    refused. The ``..;/../secret`` form must not collapse to ``/public/secret``.
    """
    scope = "https://h/public"
    assert _decode_percent("\ufeff..;") == "\ufeff..;"
    assert _decode_percent("%EF%BB%BF..;") == "\ufeff..;"
    assert _decode_percent("%25EF%25BB%25BF..;") == "%EF%BB%BF..;"
    assert _decode_percent("%25") == "%"
    assert _decode_percent("50%25") == "50%"
    eng = _engine()
    mac = authorizer_mac(KEY, VECTORS["authorizer"], ORIGIN, "fetch", scope)
    assert eng.capability_grant(
        {"origin": ORIGIN, "capability": "fetch", "resource": scope, "authorizer_mac": mac}
    )["ok"] is True
    for row in VECTORS["bom_probes"]:
        target = row["target"]
        assert url_rejected(target) is row["rejected"], row["id"]
        assert url_within(scope, target) is row["within"], row["id"]
        got = url_scope(target)
        expect = tuple(row["scope"]) if row["scope"] else None
        assert got == expect, (row["id"], got)
        assert got != ("https://h", "/public/secret"), row["id"]
        out = eng.capability_check({"origin": ORIGIN, "kind": "fetch", "target": target})
        assert out["ok"] is row["within"], row["id"]
        if row["within"]:
            assert out.get("allowed") is True, row["id"]
        else:
            assert out.get("allowed") is not True, row["id"]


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
