"""Capability sandbox for mesh sites and local apps.

Default deny: no outside network, no cross-origin fetch, no storage
outside the origin, no local files. A grant is a hash-chained receipt
bound to a verified authorizer. AZ Browser checks an HMAC against a
configured key and refuses a grant that does not verify. The handle key
stays on the local node. This process does not accept that key, and it
does not read an authorizer key from the grant request.

This is not a tracker detector. The normal web is not covered here.

Author: Aziel Eliab only.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
from typing import Any
from urllib.parse import urlparse

from .names import REFUSE
from .receipts import Ledger

AUTHORIZER_KEY_ENV = "AZBROWSER_GRANT_AUTHORIZER_KEY"
AUTHORIZER_ID_ENV = "AZBROWSER_GRANT_AUTHORIZER_ID"
_MIN_KEY_BYTES = 16
_AUTHORIZER_ID = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,78}[A-Za-z0-9])?$")
_GRANT_NOTE = (
    "AZ Browser verified the authorizer for this grant. The hash chain records it. "
    "The handle key stays on the local node."
)

_KINDS = {
    "network": "network",
    "net": "network",
    "fetch": "fetch",
    "cross_origin": "fetch",
    "storage": "storage",
    "file": "file",
}

# Grant requests must not carry key material. The configured authorizer key
# is loaded beside this process, never from the caller.
GRANT_SECRET_FIELDS = frozenset(
    {
        "private_key",
        "privatekey",
        "secret_key",
        "secretkey",
        "signing_key",
        "signingkey",
        "seed",
        "priv",
        "privkey",
        "ed25519_secret",
        "sk",
        "secret",
        "authorizer_key",
        "authorizer_secret",
        "hmac_key",
    }
)


def _origin_of(target: str) -> str:
    text = str(target or "").strip()
    if "://" not in text:
        return text.rstrip("/")
    parsed = urlparse(text)
    if parsed.scheme in {"aziel", "azbrowser"}:
        return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
    host = parsed.hostname or ""
    port = f":{parsed.port}" if parsed.port else ""
    return f"{parsed.scheme}://{host}{port}".rstrip("/")


def _same_origin(origin: str, target: str) -> bool:
    return _origin_of(origin) == _origin_of(target)


def payload_has_secret(payload: dict[str, Any] | None) -> bool:
    """True when a grant request tries to include key material."""
    if not isinstance(payload, dict):
        return False
    for key in payload:
        norm = str(key).lower().replace("-", "_")
        if norm in GRANT_SECRET_FIELDS:
            return True
    return False


def parse_authorizer_key(raw: bytes | str | None) -> bytes | None:
    """Configured HMAC key. Empty, short, or odd hex is unconfigured."""
    if raw is None:
        return None
    if isinstance(raw, bytes):
        return raw if len(raw) >= _MIN_KEY_BYTES else None
    text = str(raw).strip()
    if not text:
        return None
    if re.fullmatch(r"[0-9a-fA-F]{32,}", text) and len(text) % 2 == 0:
        try:
            key = bytes.fromhex(text)
        except ValueError:
            return None
    else:
        key = text.encode("utf-8")
    return key if len(key) >= _MIN_KEY_BYTES else None


def parse_authorizer_id(raw: str | None) -> str:
    text = str(raw or "").strip()
    if not text or not _AUTHORIZER_ID.fullmatch(text):
        return ""
    return text


def grant_binding(authorizer: str, origin: str, capability: str, resource: str) -> str:
    """Canonical bytes the authorizer HMAC covers. Already-normalized fields."""
    return json.dumps(
        {
            "authorizer": authorizer,
            "capability": capability,
            "origin": origin,
            "product": "AZ Browser",
            "resource": resource,
            "v": 1,
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )


def _mac_hex(key: bytes, authorizer: str, origin: str, capability: str, resource: str) -> str:
    msg = grant_binding(authorizer, origin, capability, resource).encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def authorizer_mac(key: bytes | str, authorizer: str, origin: str, capability: str, resource: str) -> str:
    """HMAC-SHA256 for one grant. Callers hold the key. AZ Browser only checks it."""
    raw = parse_authorizer_key(key)
    if raw is None:
        raise ValueError("authorizer key must be at least 16 bytes")
    kind = _KINDS.get(str(capability or "").strip().lower(), "")
    if not kind:
        raise ValueError("unknown capability")
    origin_n = _origin_of(origin)
    resource_n = str(resource or "").strip()
    ident = parse_authorizer_id(authorizer)
    if not origin_n or not resource_n or not ident:
        raise ValueError("authorizer, origin, and resource are required")
    return _mac_hex(raw, ident, origin_n, kind, resource_n)


def mac_matches(key: bytes, authorizer: str, origin: str, capability: str, resource: str, presented: str) -> bool:
    expected = _mac_hex(key, authorizer, origin, capability, resource)
    got = str(presented or "").strip().lower()
    if len(got) != len(expected):
        return False
    return hmac.compare_digest(got, expected)


class CapabilitySandbox:
    """Grants live with the engine. The receipt chain records a verified authorizer."""

    def __init__(
        self,
        ledger: Ledger,
        *,
        authorizer_key: bytes | str | None = None,
        authorizer_id: str | None = None,
        configure_from_env: bool = False,
    ) -> None:
        self.ledger = ledger
        self.grants: list[dict[str, Any]] = []
        key_raw = authorizer_key
        id_raw = authorizer_id
        if configure_from_env:
            if key_raw is None:
                key_raw = os.environ.get(AUTHORIZER_KEY_ENV, "")
            if id_raw is None:
                id_raw = os.environ.get(AUTHORIZER_ID_ENV, "")
        self.authorizer_key = parse_authorizer_key(key_raw)
        if id_raw is None or str(id_raw).strip() == "":
            self.authorizer_id = "operator" if self.authorizer_key else ""
        else:
            self.authorizer_id = parse_authorizer_id(id_raw)

    def policy(self) -> dict[str, Any]:
        return {
            "network": False,
            "cross_origin": False,
            "storage": "origin",
            "file": False,
            "tracker_detection": False,
            "note": "Default deny for mesh and local apps. Not a blocklist and not a tracker detector.",
        }

    def _configured(self) -> bool:
        return bool(self.authorizer_key) and bool(self.authorizer_id)

    def _refuse_grant(
        self,
        reason: str,
        origin: str,
        *,
        capability: str = "",
        resource: str = "",
        authorizer: str = "",
        tab_id: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "ok": False,
            "reason": reason,
            "origin": origin,
            "keys_leave_node": False,
            "node_signature": None,
        }
        if capability:
            body["capability"] = capability
        if resource:
            body["resource"] = resource
        if authorizer:
            body["authorizer"] = authorizer
        rec = self.ledger.append("capability_grant", body, tab_id=tab_id)
        return {"ok": False, "code": REFUSE, "reason": reason, "receipt": rec, "keys_leave_node": False}

    def grant(
        self,
        origin: str,
        capability: str,
        resource: str,
        *,
        tab_id: str | None = None,
        authorizer: str | None = None,
        authorizer_mac: str | None = None,
    ) -> dict[str, Any]:
        kind = _KINDS.get(str(capability or "").strip().lower())
        origin_n = _origin_of(origin)
        resource_n = str(resource or "").strip()
        if not kind or not origin_n or not resource_n:
            return self._refuse_grant("bad_grant", origin_n, tab_id=tab_id)
        if not self._configured():
            return self._refuse_grant(
                "authorizer_unconfigured",
                origin_n,
                capability=kind,
                resource=resource_n,
                tab_id=tab_id,
            )
        supplied = str(authorizer or "").strip()
        claimed = self.authorizer_id if not supplied else parse_authorizer_id(supplied)
        key = self.authorizer_key
        if not isinstance(key, bytes) or claimed != self.authorizer_id or not mac_matches(
            key,
            self.authorizer_id,
            origin_n,
            kind,
            resource_n,
            str(authorizer_mac or ""),
        ):
            return self._refuse_grant(
                "unverified_authorizer",
                origin_n,
                capability=kind,
                resource=resource_n,
                authorizer=claimed,
                tab_id=tab_id,
            )
        mac_norm = str(authorizer_mac or "").strip().lower()
        rec = self.ledger.append(
            "capability_grant",
            {
                "origin": origin_n,
                "capability": kind,
                "resource": resource_n,
                "authorizer": self.authorizer_id,
                "authorizer_verified": True,
                "authorizer_mac": mac_norm,
                "keys_leave_node": False,
                "node_signature": None,
                "note": _GRANT_NOTE,
            },
            tab_id=tab_id,
        )
        row = {
            "origin": origin_n,
            "capability": kind,
            "resource": resource_n,
            "authorizer": self.authorizer_id,
            "authorizer_mac": mac_norm,
            "receipt": rec,
        }
        self.grants.append(row)
        return {
            "ok": True,
            "grant": {
                "origin": origin_n,
                "capability": kind,
                "resource": resource_n,
                "authorizer": self.authorizer_id,
            },
            "authorizer_verified": True,
            "receipt": rec,
            "keys_leave_node": False,
        }

    def _row_verified(self, row: dict[str, Any]) -> bool:
        if not self.authorizer_key or not self.authorizer_id:
            return False
        if row.get("authorizer") != self.authorizer_id:
            return False
        return mac_matches(
            self.authorizer_key,
            self.authorizer_id,
            str(row.get("origin") or ""),
            str(row.get("capability") or ""),
            str(row.get("resource") or ""),
            str(row.get("authorizer_mac") or ""),
        )

    def _match(self, origin: str, kind: str, target: str) -> dict[str, Any] | None:
        origin_n = _origin_of(origin)
        target_origin = _origin_of(target)
        for row in self.grants:
            if row["origin"] != origin_n or row["capability"] != kind:
                continue
            if not self._row_verified(row):
                continue
            resource = row["resource"]
            if resource in {target, target_origin, "*"}:
                return row
            if target.startswith(resource.rstrip("/") + "/") or target == resource.rstrip("/"):
                return row
        return None

    def check(self, origin: str, kind: str, target: str, *, tab_id: str | None = None) -> dict[str, Any]:
        norm = _KINDS.get(str(kind or "").strip().lower(), "")
        origin_n = _origin_of(origin)
        target_s = str(target or "").strip()
        if not norm or not origin_n or not target_s:
            rec = self.ledger.append("capability_check", {"ok": False, "reason": "bad_grant"}, tab_id=tab_id)
            return {"ok": False, "code": REFUSE, "reason": "bad_grant", "receipt": rec}

        if norm == "storage" and _same_origin(origin_n, target_s):
            rec = self.ledger.append(
                "capability_check",
                {"ok": True, "origin": origin_n, "kind": "storage", "target": target_s, "default": "own-origin"},
                tab_id=tab_id,
            )
            return {"ok": True, "allowed": True, "origin": origin_n, "kind": "storage", "receipt": rec, "keys_leave_node": False}

        if norm == "storage":
            return self._deny("storage_outside_origin", origin_n, norm, target_s, tab_id)
        if norm == "file":
            grant = self._match(origin_n, "file", target_s)
            if not grant:
                return self._deny("file_not_granted", origin_n, norm, target_s, tab_id)
            return self._allow(grant, origin_n, norm, target_s, tab_id)
        if norm == "fetch" and not _same_origin(origin_n, target_s):
            grant = self._match(origin_n, "fetch", target_s)
            if not grant:
                return self._deny("cross_origin_not_granted", origin_n, norm, target_s, tab_id)
            return self._allow(grant, origin_n, norm, target_s, tab_id)
        if norm == "fetch":
            rec = self.ledger.append(
                "capability_check",
                {"ok": True, "origin": origin_n, "kind": "fetch", "target": target_s, "default": "same-origin"},
                tab_id=tab_id,
            )
            return {"ok": True, "allowed": True, "receipt": rec}
        if norm == "network":
            # Own-origin mesh/local documents are not an outside network.
            if _same_origin(origin_n, target_s):
                rec = self.ledger.append(
                    "capability_check",
                    {"ok": True, "origin": origin_n, "kind": "network", "target": target_s, "default": "same-origin"},
                    tab_id=tab_id,
                )
                return {"ok": True, "allowed": True, "receipt": rec}
            grant = self._match(origin_n, "network", target_s)
            if not grant:
                return self._deny("network_not_granted", origin_n, norm, target_s, tab_id)
            return self._allow(grant, origin_n, norm, target_s, tab_id)
        return self._deny("network_not_granted", origin_n, norm, target_s, tab_id)

    def _deny(self, reason: str, origin: str, kind: str, target: str, tab_id: str | None) -> dict[str, Any]:
        rec = self.ledger.append(
            "capability_check",
            {"ok": False, "code": REFUSE, "reason": reason, "origin": origin, "kind": kind, "target": target},
            tab_id=tab_id,
        )
        return {
            "ok": False,
            "allowed": False,
            "code": REFUSE,
            "reason": reason,
            "origin": origin,
            "kind": kind,
            "target": target,
            "receipt": rec,
            "keys_leave_node": False,
        }

    def _allow(self, grant: dict[str, Any], origin: str, kind: str, target: str, tab_id: str | None) -> dict[str, Any]:
        rec = self.ledger.append(
            "capability_check",
            {"ok": True, "origin": origin, "kind": kind, "target": target, "grant": grant["receipt"]["hash"]},
            tab_id=tab_id,
        )
        return {
            "ok": True,
            "allowed": True,
            "origin": origin,
            "kind": kind,
            "target": target,
            "receipt": grant["receipt"],
            "check_receipt": rec,
            "keys_leave_node": False,
        }
