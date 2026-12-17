/**
 * Same grant-scope vectors as tests/test_grant_scope_vectors.py.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dispatch, getSession, setGrantAuthorizer } from "../workers/download-tracker/src/engine.js";
import {
  authorizerMac,
  collapseUrlPath,
  grantBinding,
  parseExpiresToken,
  normalizeFilePath,
  urlPathOf,
  urlRejected,
  urlScope,
  urlWithin,
  WORKER_FILE_NOTE,
} from "../workers/download-tracker/src/mesh-browser.js";

const vectors = JSON.parse(readFileSync(new URL("./fixtures/grant-scope-vectors.json", import.meta.url), "utf8"));
const key = vectors.key_utf8;
const origin = vectors.origin;

setGrantAuthorizer({ key, id: vectors.authorizer });

for (const caseRow of vectors.urls) {
  assert.equal(urlWithin(caseRow.resource, caseRow.target), caseRow.expect === "allow", caseRow.id);
  const mac = await authorizerMac(key, vectors.authorizer, origin, caseRow.kind, caseRow.resource);
  const grant = await dispatch("capability_grant", {
    origin,
    capability: caseRow.kind,
    resource: caseRow.resource,
    authorizer_mac: mac,
  }, "vec-" + caseRow.id);
  assert.equal(grant.ok, true, caseRow.id);
  assert.equal(grant.revocation, "none");
  assert.match(grant.limit, /no revocation list/);
  assert.match(grant.limit, /no expires does not expire/);
  const out = await dispatch("capability_check", {
    origin,
    kind: caseRow.kind,
    target: caseRow.target,
  }, grant.session_id);
  assert.equal(out.ok, caseRow.expect === "allow", caseRow.id);
}

for (const caseRow of vectors.unguarded) {
  const out = await dispatch("capability_check", {
    origin: caseRow.origin,
    kind: caseRow.kind,
    target: caseRow.target,
  }, "unguarded-" + caseRow.id);
  assert.equal(out.ok, false, caseRow.id);
  assert.notEqual(out.allowed, true, caseRow.id);
}

const hmac = vectors.hmac;
assert.equal(
  grantBinding(vectors.authorizer, origin, hmac.capability, hmac.resource, { expires: hmac.expires }),
  hmac.binding,
);
assert.equal(
  await authorizerMac(key, vectors.authorizer, origin, hmac.capability, hmac.resource, { expires: hmac.expires }),
  hmac.mac,
);
const minted = await dispatch("capability_grant", {
  origin,
  capability: hmac.capability,
  resource: hmac.resource,
  expires: hmac.expires,
  authorizer_mac: hmac.mac,
}, "hmac-ok");
assert.equal(minted.ok, true);
const moved = await dispatch("capability_grant", {
  origin,
  capability: hmac.capability,
  resource: hmac.resource,
  expires: hmac.expires + 1,
  authorizer_mac: hmac.mac,
}, "hmac-moved");
assert.equal(moved.reason, "unverified_authorizer");
const bare = await authorizerMac(key, vectors.authorizer, origin, hmac.capability, hmac.resource);
const smuggled = await dispatch("capability_grant", {
  origin,
  capability: hmac.capability,
  resource: hmac.resource,
  expires: hmac.expires,
  authorizer_mac: bare,
}, "hmac-smuggle");
assert.equal(smuggled.reason, "unverified_authorizer");

for (const caseRow of vectors.expires_tokens) {
  const parsed = parseExpiresToken(caseRow.token);
  if (caseRow.expect === "accept") assert.equal(parsed, Number(caseRow.token));
  else assert.equal(parsed, null, caseRow.id);
}
const floatGrant = await dispatch("capability_grant", {
  origin,
  capability: "network",
  resource: "https://files.example/v1",
  expires: "2000000000.0",
  authorizer_mac: bare,
}, "expires-float");
assert.equal(floatGrant.reason, "bad_grant");
const fraction = await dispatch("capability_grant", {
  origin,
  capability: "network",
  resource: "https://files.example/v1",
  expires: 1.5,
  authorizer_mac: bare,
}, "expires-fraction");
assert.equal(fraction.reason, "bad_grant");

for (const row of vectors.parsed_urls) {
  assert.equal(urlRejected(row.value), false, row.id);
  assert.equal(urlPathOf(row.value), row.raw_path, row.id);
  assert.equal(collapseUrlPath(row.raw_path), row.path, row.id);
  assert.deepEqual(urlScope(row.value), [row.origin, row.path], row.id);
}
for (const row of vectors.collapsed_paths) {
  assert.equal(collapseUrlPath(row.path), row.expect, row.id);
}
for (const row of vectors.url_guards) {
  assert.equal(urlRejected(row.value), row.rejected, row.id);
}

assert.deepEqual(vectors.control_codes, [...Array(32).keys(), 127]);
assert.deepEqual(vectors.edge_codes, [
  0x20, 0x85, 0xa0, 0x1680, ...Array.from({ length: 11 }, (_, i) => 0x2000 + i),
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
]);
const controlMac = await authorizerMac(key, vectors.authorizer, origin, "fetch", "https://h/public");
const controlGrant = await dispatch("capability_grant", {
  origin,
  capability: "fetch",
  resource: "https://h/public",
  authorizer_mac: controlMac,
}, "controls");
assert.equal(controlGrant.ok, true);
for (const code of vectors.control_codes) {
  const ch = String.fromCharCode(code);
  const trailing = "https://h/public/.." + ch;
  const inside = "https://h/a" + ch + "b";
  assert.equal(urlRejected(trailing), true, code.toString(16));
  assert.equal(urlRejected(inside), true, code.toString(16));
  const out = await dispatch("capability_check", {
    origin, kind: "fetch", target: trailing,
  }, controlGrant.session_id);
  assert.equal(out.ok, false, code.toString(16));
  assert.notEqual(out.allowed, true, code.toString(16));
  const dirty = await dispatch("capability_grant", {
    origin,
    capability: "fetch",
    resource: "https://h/public" + ch,
    authorizer_mac: "ab".repeat(32),
  }, "dirty-" + code);
  assert.equal(dirty.reason, "bad_grant", code.toString(16));
}
for (const code of vectors.edge_codes) {
  const ch = String.fromCharCode(code);
  assert.equal(urlRejected(ch + "https://h/public"), true, code.toString(16));
  assert.equal(urlRejected("https://h/public" + ch), true, code.toString(16));
}
const bomGrant = await dispatch("capability_grant", {
  origin,
  capability: "fetch",
  resource: "https://h/public\ufeff",
  authorizer_mac: "ab".repeat(32),
}, "bom-grant");
assert.equal(bomGrant.reason, "bad_grant");
assert.equal(normalizeFilePath("/tmp/docs\ufeff"), null);
assert.equal(normalizeFilePath("/tmp/docs\u001c"), null);
for (const code of vectors.control_codes) {
  for (const token of ["%" + code.toString(16).padStart(2, "0"), "%" + code.toString(16).toUpperCase().padStart(2, "0")]) {
    const target = "https://h/public/a" + token + "b";
    assert.equal(urlRejected(target), true, token);
    const out = await dispatch("capability_check", {
      origin, kind: "fetch", target,
    }, controlGrant.session_id);
    assert.equal(out.ok, false, token);
    assert.notEqual(out.allowed, true, token);
  }
}

assert.equal(collapseUrlPath("/../admin"), null);

const expiredMac = await authorizerMac(key, vectors.authorizer, origin, "file", "/tmp/docs", { expires: 1 });
const host = await dispatch("capability_check", { origin, kind: "file", target: "/tmp/docs/note.txt" }, "planted");
const session = getSession(host.session_id);
session.grants.push({
  origin,
  capability: "file",
  resource: "/tmp/docs",
  authorizer: vectors.authorizer,
  authorizer_mac: expiredMac,
  allow_all: false,
  expires: 1,
  receipt: { hash: "expired", action: "capability_grant" },
});
assert.equal((await dispatch("capability_check", {
  origin, kind: "file", target: "/tmp/docs/note.txt",
}, host.session_id)).reason, "file_not_granted");
const otherMac = await authorizerMac(key, vectors.authorizer, "aziel://other", "fetch", "https://files.example/v1");
session.grants.push({
  origin: "aziel://other",
  capability: "fetch",
  resource: "https://files.example/v1",
  authorizer: vectors.authorizer,
  authorizer_mac: otherMac,
  allow_all: false,
  expires: null,
  receipt: { hash: "other", action: "capability_grant" },
});
assert.equal((await dispatch("capability_check", {
  origin, kind: "fetch", target: "https://files.example/v1/ok",
}, host.session_id)).reason, "cross_origin_not_granted");

const fileMac = await authorizerMac(key, vectors.authorizer, origin, "file", "/tmp/docs");
const fileGrant = await dispatch("capability_grant", {
  origin,
  capability: "file",
  resource: "/tmp/docs",
  authorizer_mac: fileMac,
}, "file-note");
assert.equal(fileGrant.ok, true);
const allowed = await dispatch("capability_check", {
  origin, kind: "file", target: "/tmp/docs/note.txt",
}, fileGrant.session_id);
assert.equal(allowed.ok, true);
assert.equal(allowed.path_check, "lexical");
assert.equal(allowed.path_check_note, WORKER_FILE_NOTE);
const denied = await dispatch("capability_check", {
  origin, kind: "file", target: "/tmp/docsevil",
}, fileGrant.session_id);
assert.equal(denied.path_check, "lexical");
assert.match(denied.path_check_note, /lexical only/);
assert.match(denied.path_check_note, /host must enforce the real path/);

assert.equal(urlRejected(" https://files.example/v1"), true);
assert.equal(urlRejected("https://files.example/v1 "), true);
assert.equal(urlRejected("https://files.example/a\\b"), true);
assert.equal(urlRejected("https://files.example/%zz"), true);
assert.equal(urlRejected("https://files.example/v1/%c0%ae"), true);
assert.equal(collapseUrlPath("/v1/..\\admin"), null);
assert.equal(collapseUrlPath("/a+b"), null);
assert.equal(collapseUrlPath("/a\u0000b"), null);
assert.equal(collapseUrlPath("/v1/%zz"), null);
assert.equal(collapseUrlPath("/v1/%c0%ae"), null);
const nulFile = await dispatch("capability_check", {
  origin, kind: "file", target: "docs/%00.txt",
}, "nul-file");
assert.equal(nulFile.ok, false);
assert.equal(nulFile.receipt.action, "capability_check");

const bomScope = "https://h/public";
const bomMac = await authorizerMac(key, vectors.authorizer, origin, "fetch", bomScope);
const bomProbeGrant = await dispatch("capability_grant", {
  origin,
  capability: "fetch",
  resource: bomScope,
  authorizer_mac: bomMac,
}, "bom-probes");
assert.equal(bomProbeGrant.ok, true);
for (const row of vectors.bom_probes) {
  assert.equal(urlRejected(row.target), row.rejected, row.id);
  assert.equal(urlWithin(bomScope, row.target), row.within, row.id);
  const got = urlScope(row.target);
  assert.deepEqual(got, row.scope, row.id);
  assert.notDeepEqual(got, ["https://h", "/public/secret"], row.id);
  const out = await dispatch("capability_check", {
    origin, kind: "fetch", target: row.target,
  }, bomProbeGrant.session_id);
  assert.equal(out.ok, row.within, row.id);
  if (row.within) assert.equal(out.allowed, true, row.id);
  else assert.notEqual(out.allowed, true, row.id);
}

setGrantAuthorizer(null);
console.log("worker grant scope vectors ok");
