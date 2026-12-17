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
import time
from typing import Any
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
REPLAY_LIMIT = (
    "A grant HMAC can be presented again. AZ Browser has no revocation list. "
    "A grant with no expires does not expire."
)
FILE_PATH_CHECK = "realpath"
FILE_PATH_NOTE = (
    "The local shell resolves each file path with realpath, one segment at a time, "
    "against a fixed base. Resolution happens only when the decision is made. "
    "A symlink that leaves the scope is refused. A hardlink to a file outside the scope is not detected."
)
_HOST_DOTS = ("\u3002", "\uff0e", "\uff61")
_HEX = set("0123456789abcdefABCDEF")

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
        "authorizerkey",
        "hmac_key",
        "hmackey",
        "api_key",
        "apikey",
        "key",
    }
)


def _field_names(key: str) -> set[str]:
    text = str(key).strip()
    folded = text.lower().replace("-", "_")
    snake = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", text).lower().replace("-", "_")
    compact = folded.replace("_", "")
    return {folded, snake, compact}


def _bad_percent(value: str) -> bool:
    """True for a broken % sequence or bytes that are not UTF-8.

    Overlong forms such as %c0%ae fail the UTF-8 decode and are refused.
    """
    out = bytearray()
    i = 0
    while i < len(value):
        ch = value[i]
        if ch != "%":
            out.extend(ch.encode("utf-8"))
            i += 1
            continue
        if i + 2 >= len(value) or value[i + 1] not in _HEX or value[i + 2] not in _HEX:
            return True
        out.append(int(value[i + 1 : i + 3], 16))
        i += 3
    try:
        out.decode("utf-8")
    except UnicodeDecodeError:
        return True
    return False


# Characters either Python str.strip or JavaScript String.trim would drop at
# the ends, except the C0 controls, which are refused anywhere. U+FEFF is
# the one JavaScript drops and Python does not.
_EDGE = frozenset(
    "\u0020\u0085\u00a0\u1680"
    "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000\ufeff"
)


def _has_controls(value: str) -> bool:
    """True for any C0 control or DEL. Tab, CR, and LF are not the whole set."""
    return any(ord(ch) <= 0x1F or ord(ch) == 0x7F for ch in value)


def _forbidden_grant_text(value: str) -> bool:
    """True when Python and the Worker must both refuse this grant text.

    C0 and DEL are refused anywhere, not only where strip or trim would
    notice them. Leading or trailing edge characters are refused rather
    than stripped, so the two runtimes cannot drop different characters
    before the HMAC or the path check.
    """
    if not isinstance(value, str) or not value:
        return True
    if _has_controls(value):
        return True
    return value[0] in _EDGE or value[-1] in _EDGE


def _split_rest(rest: str) -> tuple[str, str]:
    """Authority ends at ``/``, ``?``, ``#``, or ``\\``. An empty path is ``/``."""
    cut = len(rest)
    for sep in "/?#\\":
        idx = rest.find(sep)
        if idx != -1 and idx < cut:
            cut = idx
    authority = rest[:cut]
    tail = rest[cut:]
    if tail.startswith("/"):
        path = tail.split("?", 1)[0].split("#", 1)[0]
        return authority, path or "/"
    return authority, "/"


def _authority_rejected(authority: str) -> bool:
    if not authority or "@" in authority or _has_controls(authority):
        return True
    if any(dot in authority for dot in _HOST_DOTS) or "\uff0f" in authority:
        return True
    if not re.fullmatch(r"[A-Za-z0-9._-]+(?::[0-9]+)?", authority):
        return True
    if ":" not in authority:
        return False
    _host, port = authority.rsplit(":", 1)
    if port == "" or not _host:
        return True
    if len(port) > 1 and port.startswith("0"):
        return True
    if int(port) > 65535:
        return True
    return False


def _split_url(value: str) -> tuple[str, str, str] | None:
    if not isinstance(value, str) or "://" not in value:
        return None
    scheme, rest = value.split("://", 1)
    if not scheme:
        return None
    authority, path = _split_rest(rest)
    return scheme, authority, path


def _url_path(value: str) -> str:
    if "://" not in value:
        return value.split("?", 1)[0].split("#", 1)[0]
    parts = _split_url(value)
    if parts is None:
        return ""
    return parts[2]


def _dangerous_segment(text: str) -> bool:
    """True for a dot segment, a separator, or a dot segment with a ``;`` parameter."""
    if "/" in text or "\\" in text:
        return True
    return text.split(";", 1)[0] in {".", ".."}


def _feff_hides_dot(text: str) -> bool:
    """True when dropping every U+FEFF leaves ``.``, ``..``, or ``..;``.

    ``_decode_percent`` keeps U+FEFF. A decoder that strips it, including
    one leading BOM, can read that segment as a dot. The same check runs
    after a second decode, so ``%EF%BB%BF`` and ``%25EF%25BB%25BF`` cannot
    hide the dot either.
    """
    if "\ufeff" not in text:
        return False
    return _dangerous_segment(text.replace("\ufeff", ""))


def _ambiguous_url_path(path: str) -> bool:
    """True when a server can read the path differently from WHATWG.

    A single ``%2e`` still resolves as a dot. A literal ``%25`` stays a
    percent sign: a second decode that fails is not a double encoding
    unless the once-decoded segment is already dangerous. ``%252e`` and
    ``%252f`` still decode to a dot or a slash and are refused. An
    encoded slash or backslash and ``..;`` are refused. A segment that
    becomes ``.``, ``..``, or a dot segment with a ``;`` parameter after
    every U+FEFF is removed is refused, including a percent-encoded BOM
    and the same form after a second decode.
    """
    for seg in path.split("/"):
        if not seg:
            continue
        lower = seg.lower()
        if "%2f" in lower or "%5c" in lower:
            return True
        once = _decode_percent(seg)
        if once is None:
            return True
        if "\\" in once or _feff_hides_dot(once):
            return True
        name = once.split(";", 1)[0]
        if name in {".", ".."} and once != name:
            return True
        if "%" not in once:
            continue
        twice = _decode_percent(once)
        if twice is None:
            if _dangerous_segment(once):
                return True
            continue
        if _dangerous_segment(twice) or _feff_hides_dot(twice):
            return True
    return False


def url_rejected(value: str) -> bool:
    """Refuse URL text Python and the Worker do not parse the same way.

    Every C0 control and DEL, a leading or trailing edge character, a
    backslash, userinfo, '+' in the path, a broken percent-escape, an
    ideographic dot in the host, an empty port, or a leading-zero port
    is refused. The path is the text after the first ``://``, so a later
    ``://`` cannot hide a ``+``. An encoded slash, an encoded backslash,
    a double-encoded dot or slash (``%252e``, ``%252f``), a
    percent-encoded C0 control or DEL, and ``..;`` are refused. A
    segment that becomes ``.``, ``..``, or a dot segment with a ``;``
    parameter after every U+FEFF is removed is refused, including
    ``%EF%BB%BF`` and a second decode. A literal percent (``%25``) is
    not a double encoding. AZ Browser does not guess a second reading
    of the string.
    """
    if _forbidden_grant_text(value):
        return True
    if "\\" in value or _bad_percent(value):
        return True
    path = _url_path(value) if "://" in value else value.split("?", 1)[0].split("#", 1)[0]
    if "+" in path or _ambiguous_url_path(path):
        return True
    if "://" not in value:
        return False
    parts = _split_url(value)
    if parts is None or _authority_rejected(parts[1]):
        return True
    return False


def _origin_of(target: str) -> str:
    raw = str(target or "")
    try:
        if url_rejected(raw):
            return ""
        if "://" not in raw:
            return raw.strip().rstrip("/")
        parts = _split_url(raw)
        if parts is None or _authority_rejected(parts[1]):
            return ""
        scheme, authority, _path = parts
        return f"{scheme.lower()}://{authority.lower()}"
    except (ValueError, OSError, UnicodeError):
        return ""


def _same_origin(origin: str, target: str) -> bool:
    return _origin_of(origin) == _origin_of(target)


def payload_has_secret(payload: dict[str, Any] | None) -> bool:
    """True when a grant request tries to include key material."""
    if not isinstance(payload, dict):
        return False
    for key in payload:
        if _field_names(key) & GRANT_SECRET_FIELDS:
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


def grant_binding(
    authorizer: str,
    origin: str,
    capability: str,
    resource: str,
    *,
    expires: int | None = None,
    allow_all: bool = False,
) -> str:
    """Canonical bytes the authorizer HMAC covers. Already-normalized fields.

    ``allow_all`` and ``expires`` are omitted unless the authorizer set them,
    so a grant without those fields keeps the same binding.
    """
    body: dict[str, Any] = {
        "authorizer": authorizer,
        "capability": capability,
        "origin": origin,
        "product": "AZ Browser",
        "resource": resource,
        "v": 1,
    }
    if allow_all:
        body["allow_all"] = True
    if expires is not None:
        body["expires"] = int(expires)
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _mac_hex(
    key: bytes,
    authorizer: str,
    origin: str,
    capability: str,
    resource: str,
    *,
    expires: int | None = None,
    allow_all: bool = False,
) -> str:
    msg = grant_binding(
        authorizer, origin, capability, resource, expires=expires, allow_all=allow_all
    ).encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def authorizer_mac(
    key: bytes | str,
    authorizer: str,
    origin: str,
    capability: str,
    resource: str,
    *,
    expires: int | None = None,
    allow_all: bool = False,
) -> str:
    """HMAC-SHA256 for one grant. Callers hold the key. AZ Browser only checks it."""
    raw = parse_authorizer_key(key)
    if raw is None:
        raise ValueError("authorizer key must be at least 16 bytes")
    kind = _KINDS.get(str(capability or "").strip().lower(), "")
    if not kind:
        raise ValueError("unknown capability")
    origin_n = _origin_of(origin)
    resource_n = str(resource or "")
    if _forbidden_grant_text(resource_n):
        raise ValueError("authorizer, origin, and resource are required")
    ident = parse_authorizer_id(authorizer)
    if not origin_n or not resource_n or not ident:
        raise ValueError("authorizer, origin, and resource are required")
    return _mac_hex(raw, ident, origin_n, kind, resource_n, expires=expires, allow_all=allow_all)


def mac_matches(
    key: bytes,
    authorizer: str,
    origin: str,
    capability: str,
    resource: str,
    presented: str,
    *,
    expires: int | None = None,
    allow_all: bool = False,
) -> bool:
    expected = _mac_hex(
        key, authorizer, origin, capability, resource, expires=expires, allow_all=allow_all
    )
    got = str(presented or "").strip().lower()
    if len(got) != len(expected):
        return False
    return hmac.compare_digest(got, expected)


def _dotdot_left(path: str) -> bool:
    return any(part == ".." for part in str(path).split("/"))


def _decode_percent(value: str) -> str | None:
    """Percent-decode UTF-8 and keep U+FEFF. Dot checks strip it themselves."""
    if (
        "\x00" in value
        or "\\" in value
        or "+" in value
        or _has_controls(value)
        or _bad_percent(value)
    ):
        return None
    out = bytearray()
    i = 0
    while i < len(value):
        if value[i] != "%":
            out.extend(value[i].encode("utf-8"))
            i += 1
            continue
        pair = value[i + 1 : i + 3]
        if len(pair) != 2 or pair[0] not in _HEX or pair[1] not in _HEX:
            return None
        out.append(int(pair, 16))
        i += 3
    try:
        text = out.decode("utf-8")
    except UnicodeDecodeError:
        return None
    if _has_controls(text):
        return None
    return text


def _resolve_file_segments(text: str, base: str) -> str | None:
    """Walk ``text`` one segment at a time. ``..`` is the parent of the real path.

    ``normpath`` must not run first: it would hide a symlink before realpath.
    """
    if "\x00" in text:
        return None
    root = os.path.realpath(base)
    absolute = text.startswith("/")
    current = "/" if absolute else root
    for seg in text.split("/"):
        if seg in {"", "."}:
            continue
        if seg == "..":
            if os.path.lexists(current):
                current = os.path.realpath(current)
            current = "/" if current == "/" else (os.path.dirname(current.rstrip("/")) or "/")
            continue
        nxt = "/" + seg if current == "/" else current.rstrip("/") + "/" + seg
        if os.path.lexists(nxt):
            current = os.path.realpath(nxt)
        else:
            parent = os.path.realpath(current) if os.path.lexists(current) else current
            current = "/" + seg if parent == "/" else parent.rstrip("/") + "/" + seg
    if "\x00" in current or _dotdot_left(current):
        return None
    if not absolute:
        prefix = root.rstrip("/")
        if current != root and not current.startswith(prefix + "/"):
            return None
    return current


def normalize_file_path(value: str, base: str) -> str | None:
    """Resolve a file scope against ``base`` without a lexical ``..`` collapse."""
    if _forbidden_grant_text(value):
        return None
    text = _decode_percent(value)
    if text is None:
        return None
    try:
        return _resolve_file_segments(text, base)
    except (ValueError, OSError, UnicodeError):
        return None


def file_within(scope: str, target: str, base: str) -> bool:
    """True when ``target`` is ``scope`` or a child path, after realpath."""
    left = normalize_file_path(scope, base)
    right = normalize_file_path(target, base)
    if left is None or right is None:
        return False
    if left == right:
        return True
    prefix = left.rstrip("/")
    if not prefix:
        return False
    return right.startswith(prefix + "/")


def collapse_url_path(path: str) -> str | None:
    """Resolve ``.`` and ``..`` without deleting empty segments.

    The first slash of an absolute path is not a segment. Later empty
    segments stay, so ``//public`` is not ``/public``. ``..`` pops one
    segment, including an empty one. A backslash is refused before the
    split, so ``..\\admin`` cannot survive as a literal segment. ``..``
    above the root is refused rather than clamped.
    """
    if not isinstance(path, str):
        return None
    decoded = _decode_percent(path)
    if decoded is None:
        return None
    absolute = decoded.startswith("/")
    parts: list[str] = []
    for index, seg in enumerate(decoded.split("/")):
        if seg == ".":
            continue
        if seg == "" and index == 0 and absolute:
            continue
        if seg == "..":
            if not parts:
                return None
            parts.pop()
            continue
        parts.append(seg)
    collapsed = "/" + "/".join(parts)
    if _dotdot_left(collapsed):
        return None
    return collapsed


def _url_path_within(scope: str, target: str) -> bool:
    """True when ``target`` is ``scope`` or a child. Empty segments stay."""
    if scope == "/":
        return True
    if scope == target:
        return True
    directory = scope if scope.endswith("/") else scope + "/"
    return target.startswith(directory)


def url_scope(value: str) -> tuple[str, str] | None:
    """Return ``(origin, path)``. An empty URL path is the origin root ``/``."""
    if url_rejected(value):
        return None
    text = value.strip()
    if "://" not in text:
        path = collapse_url_path(text if text.startswith("/") else "/" + text)
        if path is None:
            return None
        return ("", path)
    path = collapse_url_path(_url_path(text) or "/")
    if path is None:
        return None
    origin = _origin_of(text)
    if not origin:
        return None
    return (origin, path)


def url_within(scope: str, target: str) -> bool:
    """True when ``target`` is inside the URL path scope, after dot-segment removal."""
    left = url_scope(scope)
    right = url_scope(target)
    if left is None or right is None or left[0] != right[0]:
        return False
    return _url_path_within(left[1], right[1])


def parse_expires_token(token: str) -> int:
    """Accept only a canonical integer token. ``2000000000.0`` is refused."""
    if not isinstance(token, str) or not re.fullmatch(r"0|[1-9][0-9]{0,9}", token):
        raise ValueError("expires")
    value = int(token)
    if value > 4_000_000_000:
        raise ValueError("expires")
    return value


def parse_expires(value: Any) -> int | None:
    """Unix seconds, or None when the grant does not expire. Bad values raise."""
    if value is None or value == "":
        return None
    if isinstance(value, str):
        return parse_expires_token(value)
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("expires")
    if value < 0 or value > 4_000_000_000:
        raise ValueError("expires")
    return value


def scope_covers(
    kind: str,
    resource: str,
    target: str,
    *,
    allow_all: bool = False,
    file_base: str | None = None,
) -> bool:
    """Whether a verified grant covers ``target``. ``*`` is not a wildcard."""
    if allow_all:
        return True
    if kind == "file":
        return file_within(resource, target, file_base or os.getcwd())
    return url_within(resource, target)


class CapabilitySandbox:
    """Grants live with the engine. The receipt chain records a verified authorizer."""

    def __init__(
        self,
        ledger: Ledger,
        *,
        authorizer_key: bytes | str | None = None,
        authorizer_id: str | None = None,
        configure_from_env: bool = False,
        file_base: str | None = None,
    ) -> None:
        self.ledger = ledger
        self.grants: list[dict[str, Any]] = []
        self.file_base = os.path.realpath(file_base or os.getcwd())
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
            "revocation": "none",
            "limit": REPLAY_LIMIT,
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
        expires: Any = None,
        allow_all: bool = False,
    ) -> dict[str, Any]:
        kind = _KINDS.get(str(capability or "").strip().lower())
        origin_n = _origin_of(origin)
        resource_n = str(resource or "")
        if not kind or not origin_n or _forbidden_grant_text(resource_n):
            return self._refuse_grant("bad_grant", origin_n, tab_id=tab_id)
        try:
            expires_n = parse_expires(expires)
        except ValueError:
            return self._refuse_grant("bad_grant", origin_n, capability=kind, resource=resource_n, tab_id=tab_id)
        allow_all_n = allow_all is True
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
            expires=expires_n,
            allow_all=allow_all_n,
        ):
            return self._refuse_grant(
                "unverified_authorizer",
                origin_n,
                capability=kind,
                resource=resource_n,
                authorizer=claimed,
                tab_id=tab_id,
            )
        if expires_n is not None and expires_n <= int(time.time()):
            return self._refuse_grant(
                "grant_expired",
                origin_n,
                capability=kind,
                resource=resource_n,
                authorizer=claimed,
                tab_id=tab_id,
            )
        mac_norm = str(authorizer_mac or "").strip().lower()
        body: dict[str, Any] = {
            "origin": origin_n,
            "capability": kind,
            "resource": resource_n,
            "authorizer": self.authorizer_id,
            "authorizer_verified": True,
            "authorizer_mac": mac_norm,
            "keys_leave_node": False,
            "node_signature": None,
            "note": _GRANT_NOTE,
        }
        if allow_all_n:
            body["allow_all"] = True
        if expires_n is not None:
            body["expires"] = expires_n
        rec = self.ledger.append("capability_grant", body, tab_id=tab_id)
        row = {
            "origin": origin_n,
            "capability": kind,
            "resource": resource_n,
            "authorizer": self.authorizer_id,
            "authorizer_mac": mac_norm,
            "allow_all": allow_all_n,
            "expires": expires_n,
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
            "revocation": "none",
            "expires": expires_n,
            "limit": REPLAY_LIMIT,
        }

    def _row_verified(self, row: dict[str, Any]) -> bool:
        if not self.authorizer_key or not self.authorizer_id:
            return False
        if row.get("authorizer") != self.authorizer_id:
            return False
        expires = row.get("expires")
        if expires is not None and (not isinstance(expires, int) or isinstance(expires, bool) or expires <= int(time.time())):
            return False
        return mac_matches(
            self.authorizer_key,
            self.authorizer_id,
            str(row.get("origin") or ""),
            str(row.get("capability") or ""),
            str(row.get("resource") or ""),
            str(row.get("authorizer_mac") or ""),
            expires=expires if isinstance(expires, int) and not isinstance(expires, bool) else None,
            allow_all=row.get("allow_all") is True,
        )

    def _match(self, origin: str, kind: str, target: str) -> dict[str, Any] | None:
        origin_n = _origin_of(origin)
        for row in self.grants:
            if row["origin"] != origin_n or row["capability"] != kind:
                continue
            if not self._row_verified(row):
                continue
            if scope_covers(
                kind,
                str(row.get("resource") or ""),
                target,
                allow_all=row.get("allow_all") is True,
                file_base=self.file_base,
            ):
                return row
        return None

    def check(self, origin: str, kind: str, target: str, *, tab_id: str | None = None) -> dict[str, Any]:
        norm = _KINDS.get(str(kind or "").strip().lower(), "")
        origin_n = _origin_of(origin)
        target_s = str(target or "")
        if not norm or not origin_n or _forbidden_grant_text(target_s):
            rec = self.ledger.append("capability_check", {"ok": False, "reason": "bad_grant"}, tab_id=tab_id)
            return {"ok": False, "code": REFUSE, "reason": "bad_grant", "receipt": rec}

        try:
            return self._check_parsed(norm, origin_n, target_s, tab_id)
        except (ValueError, OSError, UnicodeError):
            return self._deny("bad_grant", origin_n, norm, target_s, tab_id)

    def _check_parsed(self, norm: str, origin_n: str, target_s: str, tab_id: str | None) -> dict[str, Any]:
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
        out = {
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
        if kind == "file":
            out["path_check"] = FILE_PATH_CHECK
            out["path_check_note"] = FILE_PATH_NOTE
        return out

    def _allow(self, grant: dict[str, Any], origin: str, kind: str, target: str, tab_id: str | None) -> dict[str, Any]:
        rec = self.ledger.append(
            "capability_check",
            {"ok": True, "origin": origin, "kind": kind, "target": target, "grant": grant["receipt"]["hash"]},
            tab_id=tab_id,
        )
        out = {
            "ok": True,
            "allowed": True,
            "origin": origin,
            "kind": kind,
            "target": target,
            "receipt": grant["receipt"],
            "check_receipt": rec,
            "keys_leave_node": False,
        }
        if kind == "file":
            out["path_check"] = FILE_PATH_CHECK
            out["path_check_note"] = FILE_PATH_NOTE
        return out
