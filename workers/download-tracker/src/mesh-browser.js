/**
 * Local-first edge mesh plane for the Worker chrome.
 * Same gates as the Python shell. This Worker does not dial 127.0.0.1
 * and does not proxy qnsd. Live peer sockets stay on the local shell.
 * .aziel is not an ICANN TLD. Ordinary browsers do not resolve it.
 * Author: Aziel Eliab only.
 */

import { clarify } from "./lens.js";

export const MESH_SPEC = "FED-MESH-BROWSER-1.0";
export const REFUSE = "FG-GATE-REFUSE";
export const MESH_SECURITY_MODEL = "single-node-security-awareness";
export const RELAY_NAME_PATH = "/v1/mesh/relay/name";
export const MESH_RELAYS_ENV = "AZBROWSER_MESH_RELAYS";
export const DEFAULT_RELAY_ORIGIN = "https://aziel-runtime.vibelock.workers.dev";
const HEX64 = /^[0-9a-f]{64}$/;

export function securityStamp(reason = "") {
  const mismatch = reason === "hash_mismatch";
  return {
    security_model: MESH_SECURITY_MODEL,
    loopback_isolation: false,
    forced_loopback: false,
    browse_plane: "open",
    node_path: mismatch ? "isolated" : "open",
    node_path_isolated: mismatch,
    phoenix: {
      spec: "REHEAL",
      mode: "local-wait-reseal",
      state: mismatch ? "local-wait" : "idle",
      public_hostname_resurrection: false,
      controller_hunt: false,
      neighbor_vote: false,
    },
  };
}

export function localObjectHash(record) {
  const ref = record && record.ref;
  const value = String((ref && ref.object) || "").trim().toLowerCase();
  return HEX64.test(value) ? value : "";
}

export function relayTargetHash(row) {
  const target = row && row.target;
  if (!target || typeof target !== "object") return "";
  if (String(target.type || "") !== "hash") return "";
  const value = String(target.value || "").trim().toLowerCase();
  return HEX64.test(value) ? value : "";
}

export function relayStatementHash(row) {
  const value = String((row && row.statement_hash) || "").trim().toLowerCase();
  return HEX64.test(value) ? value : "";
}

/** Local page hash versus relay target hash. A disagreeing pair refuses this node path. */
export function ledgerHashConflict(record, row, expectHash) {
  const local = localObjectHash(record);
  const relay = relayTargetHash(row);
  const statement = relayStatementHash(row);
  const expect = String(expectHash || "").trim().toLowerCase();
  if (local && relay && local !== relay) return "hash_mismatch";
  if (!expect || expect === statement) return "";
  if (local && expect !== local) return "hash_mismatch";
  if (!local && relay && expect !== relay) return "hash_mismatch";
  if (!local && !relay && row) return "hash_mismatch";
  return "";
}

export function normalizeRelay(doc) {
  if (!doc || typeof doc !== "object") return { found: false };
  if (doc.found === true && doc.row) return doc;
  if (doc.found === false && (doc.unread || doc.isolated || doc.code)) return doc;
  const code = String(doc.code || "");
  if (code === "FED-MESH-ISOLATED") {
    return {
      found: false,
      isolated: true,
      code,
      reason: String(doc.reason || "unspecified"),
      evidence_hash: String(doc.evidence_hash || ""),
    };
  }
  const row = doc.record && typeof doc.record === "object"
    ? doc.record
    : (doc.name && (doc.statement_hash || doc.status || doc.owner) ? doc : null);
  if (!row || !row.name) {
    if (code === "FED-MESH-NO-NAME" || doc.ok === false) return { found: false, code: code || "FED-MESH-NO-NAME" };
    return { found: false };
  }
  return { found: true, row, source: "fed-mesh-relay" };
}

let relayReadImpl = null;

export function setRelayReadImpl(fn) {
  relayReadImpl = typeof fn === "function" ? fn : null;
}

export function currentRelayReadImpl() {
  return relayReadImpl;
}

export function normalizeRelayBase(raw) {
  const text = String(raw || "").trim();
  if (!text.includes("://")) return "";
  let url;
  try {
    url = new URL(text);
  } catch {
    return "";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "";
  const host = String(url.hostname || "").toLowerCase();
  if (!host || host.endsWith(".aziel")) return "";
  let path = url.pathname || "";
  const lowerPath = path.toLowerCase().replace(/\/+$/, "");
  for (const suffix of ["/v1/mesh/relay/name", "/v1/mesh/relay"]) {
    if (lowerPath.endsWith(suffix)) {
      path = path.slice(0, -suffix.length);
      break;
    }
  }
  path = path.replace(/\/+$/, "");
  const port = url.port ? ":" + url.port : "";
  return url.protocol + "//" + host + port + path;
}

export function meshRelayBases(configured, l0Origin) {
  const l0 = normalizeRelayBase(l0Origin || DEFAULT_RELAY_ORIGIN);
  const ordered = [];
  const seen = new Set();
  for (const chunk of String(configured || "").trim().split(/[\s,]+/)) {
    if (!chunk) continue;
    const base = normalizeRelayBase(chunk);
    if (!base) continue;
    const key = base.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    ordered.push(base);
  }
  if (!ordered.length) return l0 ? [l0] : [];
  if (l0 && !seen.has(l0.toLowerCase())) ordered.push(l0);
  return ordered;
}

function stampRelay(relay, base, bases, tried, skipped, l0Origin) {
  const l0 = normalizeRelayBase(l0Origin || DEFAULT_RELAY_ORIGIN);
  const others = bases.filter((item) => item.toLowerCase() !== l0.toLowerCase());
  return {
    ...relay,
    dns: false,
    icann: false,
    aznet_replaces_internet: false,
    public_l1_live: false,
    l1_configured: bases.length > 1,
    l0_fallback: Boolean(l0) && String(base || "").toLowerCase() === l0.toLowerCase() && others.length > 0,
    tried: tried.slice(),
    skipped: skipped.slice(),
  };
}

export function relayReadMeta(relay) {
  if (!relay || (relay.tried == null && relay.skipped == null)) return {};
  return {
    relay_endpoint: String(relay.endpoint || ""),
    relays_tried: Array.isArray(relay.tried) ? relay.tried.slice() : [],
    relays_skipped: Array.isArray(relay.skipped) ? relay.skipped.slice() : [],
    l1_configured: Boolean(relay.l1_configured),
    public_l1_live: false,
    aznet_replaces_internet: false,
    l0_fallback: Boolean(relay.l0_fallback),
  };
}

export async function pullRelayNames(name, fetcher, options = {}) {
  const l0 = options.l0 || options.origin || DEFAULT_RELAY_ORIGIN;
  const bases = Array.isArray(options.bases)
    ? options.bases.map((item) => normalizeRelayBase(item)).filter(Boolean)
    : meshRelayBases(options.configured, l0);
  const query = encodeURIComponent(String(name || "").trim().toLowerCase());
  const tried = [];
  const skipped = [];
  let lastMiss = null;
  for (const base of bases) {
    const url = base.replace(/\/+$/, "") + RELAY_NAME_PATH + "?name=" + query;
    tried.push(url);
    let dead = false;
    let doc = null;
    try {
      const res = await fetcher(url, {
        method: "GET",
        headers: { "user-agent": "Mozilla/5.0", accept: "application/json" },
      });
      const status = res && typeof res.status === "number" ? res.status : 200;
      if (status >= 500) dead = true;
      else doc = await res.json();
    } catch {
      dead = true;
    }
    if (dead) {
      skipped.push(url);
      continue;
    }
    const relay = stampRelay(normalizeRelay(doc), base, bases, tried, skipped, l0);
    relay.endpoint = url;
    if (relay.found || relay.isolated) return relay;
    lastMiss = relay;
  }
  if (lastMiss) return { ...lastMiss, unread: false };
  return stampRelay(
    { found: false, unread: true, endpoint: "" },
    bases.length ? bases[bases.length - 1] : "",
    bases,
    tried,
    skipped,
    l0,
  );
}

export async function pullRelayName(name, fetcher, origin) {
  return pullRelayNames(name, fetcher, { bases: [origin || DEFAULT_RELAY_ORIGIN] });
}

export function prepair(payload) {
  const src = payload && typeof payload === "object" ? payload : {};
  const wants = src.aznet_verify === true || src.garden === true;
  if (!wants) {
    return {
      required: false,
      blocked: false,
      pair_ui: "hidden",
      pair_token_echoed: false,
      products_merged: false,
      tunnel: false,
    };
  }
  const token = String(
    src.pair_token != null ? src.pair_token : src.token != null ? src.token : src.aznet_token != null ? src.aznet_token : "",
  ).trim();
  const flag = String(
    src.pair_flag != null ? src.pair_flag : src.flag != null ? src.flag : src.azbrowser_flag != null ? src.azbrowser_flag : "",
  ).trim().toLowerCase();
  const tokenPresent = token.length >= 8;
  const flagOk = flag === "azbrowser";
  const base = {
    required: true,
    pair_token_present: tokenPresent,
    pair_flag_ok: flagOk,
    pair_flag_required: "azbrowser",
    pair_token_echoed: false,
    products_merged: false,
    tunnel: false,
    vpn: false,
    pairing: "order and token only",
  };
  if (tokenPresent && flagOk) return { ...base, blocked: false, pair_ui: "hidden", pair_status: "PAIRED" };
  return {
    ...base,
    blocked: true,
    pair_ui: "broken",
    pair_status: "UNPAIRED",
    code: "AZN-PAIR-REQUIRED",
    reason: "pair_required",
  };
}
export const NAME_MIN_AGE_SECONDS = 72 * 3600;
export const NAME_MIN_WITNESSES = 2;
export const CAP7_ALLOWLIST = ["azgrid.az", "azcloak.az", "azvault.az", "azshift.az"];
export const AZ_STAR_ALLOWLIST = ["az.azieleliab.az", "az.godlock.az", "az.azielcorpuslibrary.az", "az.hedidntjump.az"];
export const CAP7_FALSE_SITES = ["azbooth.az", "azflag.az", "azstandby.az"];
export const CAP7_FACTORY_LABELS = ["azgrid", "azbooth", "azcloak", "azvault", "azshift", "azflag", "azstandby"];
export const AZ_DOMAIN_REACH = [
  { display_name: "AZ.AzielEliab.AZ", mesh_key: "az.azieleliab.az", cap7_label: "azgrid", mirrors: "azieleliab.com", hub: "https://www.azieleliab.com/" },
  { display_name: "AZ.AzielCorpusLibrary.AZ", mesh_key: "az.azielcorpuslibrary.az", cap7_label: "azvault", mirrors: "azielcorpuslibrary.net", hub: "https://www.azielcorpuslibrary.net/" },
  { display_name: "AZ.Godlock.AZ", mesh_key: "az.godlock.az", cap7_label: "azcloak", mirrors: "godlock.uk", hub: "https://godlock.uk/" },
  { display_name: "AZ.HeDidntJump.AZ", mesh_key: "az.hedidntjump.az", cap7_label: "azshift", mirrors: "hedidntjump.com", hub: "https://www.hedidntjump.com/" },
];
const SECRET = new Set([
  "private_key", "privatekey", "secret_key", "secretkey", "signing_key", "signingkey",
  "seed", "priv", "privkey", "ed25519_secret", "sk", "secret",
]);
const HANDLE = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;

let ledger = [];
let indexBuilt = false;
const equivocations = new Set();
const maxSeq = new Map();
const digestAt = new Map();
const seenSeq = new Map();

export function setMeshLedger(records) {
  ledger = (records || []).filter((row) => row && !containsSecret(row));
  indexBuilt = false;
  equivocations.clear();
  maxSeq.clear();
  digestAt.clear();
  seenSeq.clear();
}

export function meshRecords() {
  return ledger.slice();
}

export function meshEquivocating(handle) {
  return equivocations.has(String(handle || "").toLowerCase());
}

export function allowlist() {
  return new Set([...CAP7_ALLOWLIST, ...AZ_STAR_ALLOWLIST]);
}

export function canonical(obj) {
  if (obj === null || typeof obj !== "object") return JSON.stringify(obj);
  if (Array.isArray(obj)) return "[" + obj.map((item) => canonical(item)).join(",") + "]";
  const keys = Object.keys(obj).sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonical(obj[key])).join(",") + "}";
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Bytes(bytes) {
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function containsSecret(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (Array.isArray(obj)) return obj.some((item) => containsSecret(item));
  for (const [key, value] of Object.entries(obj)) {
    if (SECRET.has(String(key).toLowerCase().replace(/-/g, "_"))) return true;
    if (containsSecret(value)) return true;
  }
  return false;
}

function hexToBytes(hex) {
  const text = String(hex || "");
  if (text.length % 2) return null;
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) return null;
    out[i] = byte;
  }
  return out;
}

export async function verifyHandle(publicKeyHex, message, signatureHex) {
  const raw = hexToBytes(publicKeyHex);
  const sig = hexToBytes(signatureHex);
  if (!raw || !sig || raw.length !== 32 || sig.length !== 64) return false;
  try {
    const key = await crypto.subtle.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, sig, new TextEncoder().encode(message));
  } catch {
    return false;
  }
}

export async function engineDigestFor(ref) {
  const body = {};
  for (const [key, value] of Object.entries(ref || {})) {
    if (key !== "engine_digest") body[key] = value;
  }
  return sha256Hex(canonical(body));
}

export function classifyDestination(raw) {
  const text = String(raw || "").trim();
  if (!text) return { ok: false, plane: "search", error: "url required", url: "" };
  if (/\s/.test(text)) return { ok: false, plane: "search", error: "not_a_url", url: text, suggest_search: true };
  let input = text;
  if (!input.includes("://")) input = "https://" + input;
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return { ok: false, plane: "search", error: "not_a_url", url: text, suggest_search: true };
  }
  const scheme = parsed.protocol.replace(":", "").toLowerCase();
  if (["javascript", "data", "file", "vbscript"].includes(scheme)) {
    return { ok: false, plane: "dns", error: "blocked_scheme", scheme, url: text };
  }
  if (scheme === "aziel") {
    const handle = parsed.hostname.toLowerCase();
    if (!HANDLE.test(handle)) return refuseName(text, "bad_handle");
    return mesh(handle + ".aziel", handle, parsed.pathname || "/", text, false);
  }
  if (scheme === "azbrowser" && ["local", "app"].includes(parsed.hostname.toLowerCase())) {
    const slug = (parsed.pathname || "/").replace(/^\/+|\/+$/g, "") || "app";
    return local(slug, "azbrowser", text);
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const port = parsed.port ? Number(parsed.port) : null;
  if ((host === "127.0.0.1" || host === "localhost") && (port === 8891 || port === 8787)) {
    const parts = parsed.pathname.split("/").filter(Boolean);
    return local(parts[parts.length - 1] || "app", port === 8891 ? "qnm" : "fraggate", text, port, parsed.pathname || "/");
  }
  if (host.endsWith(".aziel")) {
    const labels = host.split(".");
    const handle = labels[labels.length - 2] || "";
    if (!labels.slice(0, -1).every((part) => HANDLE.test(part))) return refuseName(text, "bad_handle");
    return mesh(host, handle, parsed.pathname || "/", text, false);
  }
  if (host.endsWith(".az")) {
    const cap7 = cap7Destination(host, parsed.pathname || "/", text);
    if (cap7) return cap7;
    const cite = citeDestination(host, parsed.pathname || "/", text);
    if (cite) return cite;
    return dns(host, port, parsed.pathname || "/", parsed.search, ".az is Azerbaijan's country domain. This host is not a Cap-7 name, so it uses normal DNS and standard TLS.");
  }
  if (scheme !== "https" && scheme !== "http") return { ok: false, plane: "dns", error: "https_only", scheme, url: text };
  return dns(host, port, parsed.pathname || "/", parsed.search, "");
}

function dns(host, port, path, search, note) {
  const suffix = port && port !== 443 && port !== 80 ? ":" + port : "";
  const pathname = path.startsWith("/") ? path : "/" + path;
  return {
    ok: true,
    plane: "dns",
    url: "https://" + host + suffix + pathname + (search || ""),
    host,
    path: pathname,
    dns: true,
    tls: "standard",
    icann: true,
    layer: "L0",
    l0: true,
    allowlisted: false,
    regular_browsers_resolve_aziel: false,
    note: note || "Normal DNS and standard TLS.",
  };
}

function mesh(name, handle, path, raw, allowlisted) {
  const pathname = path.startsWith("/") ? path : "/" + path;
  return {
    ok: true,
    plane: "mesh",
    name,
    handle,
    path: pathname,
    url: "aziel://" + handle + pathname,
    display_url: name + (pathname === "/" ? "" : pathname),
    raw,
    dns: false,
    tls: "handle-key",
    ca: false,
    icann: false,
    allowlisted,
    layer: "aziel",
    l0: false,
    regular_browsers_resolve_aziel: false,
    keys_leave_node: false,
  };
}

function cap7Destination(host, path, raw) {
  const label = host.endsWith(".az") ? host.slice(0, -3) : "";
  if (!label || label.includes(".") || !CAP7_FACTORY_LABELS.includes(label)) return null;
  const pathname = path.startsWith("/") ? path : "/" + path;
  const falseSite = CAP7_FALSE_SITES.includes(host);
  const name = label + ".aziel";
  return {
    ok: true,
    plane: "cap7",
    layer: "cap7",
    l0: false,
    name,
    canonical_name: name,
    handle: label,
    label,
    host,
    path: pathname,
    url: "",
    display_url: host + (pathname === "/" ? "" : pathname),
    raw,
    dns: false,
    tls: "handle-key",
    ca: false,
    icann: false,
    public_icann: false,
    icann_registration_by_this_code: false,
    allowlisted: true,
    false_site: falseSite,
    resolves_to_hub: false,
    standard_internet_reaches_cap7: false,
    mesh_answer: true,
    regular_browsers_resolve_aziel: false,
    keys_leave_node: false,
    note: "Cap-7 mesh duplication. The .az spelling is an allowlisted alias of " + name + ", not the Azerbaijan ccTLD, and not a public ICANN name. Standard internet does not reach it. It does not resolve to a hub.",
  };
}

function citeDestination(host, path, raw) {
  const row = AZ_DOMAIN_REACH.find((item) => item.mesh_key === host);
  if (!row) return null;
  const pathname = path.startsWith("/") ? path : "/" + path;
  return {
    ok: true,
    plane: "cite",
    layer: "az_domains",
    l0: false,
    name: row.mesh_key,
    display_name: row.display_name,
    host: row.mesh_key,
    hub: row.hub,
    mirrors: row.mirrors,
    cap7_label: row.cap7_label,
    path: pathname,
    url: "",
    display_url: row.display_name,
    raw,
    dns: false,
    icann: false,
    public_icann: true,
    icann_tld_az: false,
    icann_registration_by_this_code: false,
    allowlisted: false,
    false_site: false,
    resolves_to_hub: true,
    mesh_answer: false,
    internet_reachable: true,
    public_reach: "hub_https",
    regular_browsers_resolve_aziel: false,
    keys_leave_node: false,
    note: row.display_name + " is a cite of " + row.hub + ". It is not a FED-MESH name record and not a Cap-7 mesh target. This shell did not register .az. The hub site itself is ordinary public web.",
  };
}

export function answerSidenet(classified) {
  if (classified && classified.plane === "cite") return citeAnswer(classified);
  return cap7Answer(classified || {});
}

function citeAnswer(classified) {
  const hub = String(classified.hub || "");
  const display = String(classified.display_name || classified.name || "");
  return {
    ok: true,
    action: "cite",
    code: "UNCLAIMED",
    reason: "hub_cite",
    product: "AZBrowser",
    client_of: "aznet",
    products_merged: false,
    pairing: "order and token only",
    softwares_frozen: true,
    plane: "cite",
    layer: "az_domains",
    l0: false,
    spec: "AZN-NAME-1.0",
    name: classified.name,
    display_name: display,
    display_url: display,
    url: "",
    hub,
    mirrors: classified.mirrors,
    owner: null,
    target: null,
    false_site: false,
    dns: false,
    icann: false,
    public_icann: true,
    allowlisted: false,
    resolves_to_hub: true,
    mesh_answer: false,
    internet_reachable: true,
    public_reach: "hub_https",
    navigable: false,
    hosts_payloads: false,
    html: "",
    scripts_executed: false,
    executed: false,
    socket: false,
    qnsd_public_proxy: false,
    worker_dials_local_node: false,
    keys_leave_node: false,
    icann_registration_by_this_code: false,
    wrote: false,
    pair_token_echoed: false,
    title: "Hub cite",
    summary: display + " cites " + hub + ". This shell did not register .az and did not open a mesh page.",
    fields: [["name", display], ["hub", hub], ["mesh", "no"], ["registered .az", "no"]],
    address_line: "Hub cite · " + display + " · public site is " + hub + " · this shell did not register .az",
    clarity: clarify("hub_cite", "UNCLAIMED"),
    note: classified.note || "",
  };
}

function cap7Answer(classified) {
  const query = String(classified.host || classified.display_url || "");
  const name = String(classified.canonical_name || classified.name || "");
  const falseSite = !!classified.false_site;
  const summary = "This Worker does not dial AZNet. " + query + " was not sent to public DNS and no mesh target was invented.";
  return {
    ok: false,
    action: "cap7",
    code: "RESOLVER_ABSENT",
    reason: "resolver_absent",
    product: "AZBrowser",
    client_of: "aznet",
    products_merged: false,
    pairing: "order and token only",
    softwares_frozen: true,
    plane: "cap7",
    layer: "cap7",
    l0: false,
    spec: "AZN-NAME-1.0",
    name,
    display_url: classified.display_url || query,
    url: "",
    host: query,
    label: classified.label,
    false_site: falseSite,
    dns: false,
    icann: false,
    public_icann: false,
    allowlisted: true,
    resolves_to_hub: false,
    standard_internet_reaches_cap7: false,
    mesh_answer: false,
    navigable: false,
    owner: null,
    target: null,
    hosts_payloads: false,
    html: "",
    scripts_executed: false,
    executed: false,
    socket: false,
    qnsd_public_proxy: false,
    worker_dials_local_node: false,
    keys_leave_node: false,
    icann_registration_by_this_code: false,
    wrote: false,
    pair_token_echoed: false,
    resolver: "absent",
    names_ledger: "absent",
    title: falseSite ? "Cap-7 false site" : "Cap-7",
    summary,
    fields: [["name", name], ["code", "RESOLVER_ABSENT"], ["public ICANN", "no"]],
    address_line: "Cap-7 · " + (falseSite ? "false site · " : "") + query + " · RESOLVER_ABSENT · not public DNS",
    clarity: clarify("resolver_absent", "RESOLVER_ABSENT"),
    note: summary,
  };
}

function local(slug, source, raw, port, path) {
  const safe = String(slug || "app").toLowerCase().replace(/[^a-z0-9._-]/g, "") || "app";
  return {
    ok: true,
    plane: "local",
    slug: safe,
    source,
    port: port || null,
    path: path || "/",
    origin: "azbrowser://local/" + safe,
    url: "azbrowser://local/" + safe,
    display_url: "azbrowser://local/" + safe,
    raw,
    dns: false,
    icann: false,
    layer: "L0",
    l0: true,
    data_stays_local: true,
    keys_leave_node: false,
  };
}

function refuseName(raw, reason) {
  return {
    ok: false,
    plane: "mesh",
    code: REFUSE,
    reason,
    url: raw,
    icann: false,
    regular_browsers_resolve_aziel: false,
    keys_leave_node: false,
  };
}

export function witnessMessage(record, witnessHandle) {
  const ref = (record && record.ref) || {};
  const seq = Number.isInteger(ref.seq) ? ref.seq : 0;
  return {
    claimed_at: String(record.claimed_at || ""),
    engine_digest: String(ref.engine_digest || ""),
    handle: String(ref.handle || ""),
    name: String(ref.name || ""),
    object: String(ref.object || ""),
    seq,
    witness: String(witnessHandle),
  };
}

export function vouchMessage(ownerHandle, vouchHandle) {
  return { handle: String(ownerHandle), vouch: String(vouchHandle) };
}

function noteVerified(record) {
  const ref = record.ref || {};
  const handle = String(record.handle || "").toLowerCase();
  if (!handle || !Number.isInteger(ref.seq)) return;
  const digest = String(ref.engine_digest || "") + "|" + String(ref.object || "");
  const key = handle + "#" + ref.seq;
  const previous = seenSeq.get(key);
  if (previous != null && previous !== digest) equivocations.add(handle);
  else seenSeq.set(key, digest);
  digestAt.set(key, String(ref.engine_digest || ""));
  maxSeq.set(handle, Math.max(maxSeq.get(handle) ?? ref.seq, ref.seq));
}

function chainCheck(record) {
  const ref = record.ref || {};
  const handle = String(record.handle || "").toLowerCase();
  if (equivocations.has(handle)) return { ok: false, reason: "equivocating_handle" };
  if (!Number.isInteger(ref.seq) || ref.seq < 1) return { ok: false, reason: "bad_prev" };
  const prev = String(ref.prev || "");
  if (ref.seq === 1) {
    if (prev !== "0".repeat(64)) return { ok: false, reason: "bad_prev" };
  } else {
    const parent = digestAt.get(handle + "#" + (ref.seq - 1));
    if (!parent || prev !== parent) return { ok: false, reason: "bad_prev" };
  }
  const known = maxSeq.get(handle) ?? ref.seq;
  if (ref.seq < known) return { ok: false, reason: "rollback" };
  return { ok: true, reason: "" };
}

export async function refreshMeshIndex() {
  await ensureIndex();
}

async function ensureIndex() {
  if (indexBuilt) return;
  for (const row of ledger) {
    const checked = await verifyRecord(row);
    if (checked.ok) noteVerified(row);
  }
  indexBuilt = true;
}

async function verifiedWitnesses(record) {
  const raw = Array.isArray(record.witnesses) ? record.witnesses : [];
  const owner = String(record.handle || "").toLowerCase();
  const found = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const handle = String(item.handle || "").trim().toLowerCase();
    if (!handle || handle === owner || found.includes(handle)) continue;
    const message = witnessMessage(record, handle);
    const digest = await sha256Hex(canonical(message));
    if (String(item.receipt || "") !== digest) continue;
    const ok = await verifyHandle(item.public_key, canonical(message), item.signature);
    if (!ok) continue;
    found.push(handle);
  }
  return found;
}

export async function evaluateName(record, nowMs) {
  const moment = Number.isFinite(nowMs) ? nowMs : Date.now();
  const status = String(record.status || "").trim().toUpperCase();
  const claimed = Date.parse(String(record.claimed_at || ""));
  const age = Number.isNaN(claimed) ? null : Math.floor((moment - claimed) / 1000);
  const witnesses = await verifiedWitnesses(record);
  const aged = age != null && age >= NAME_MIN_AGE_SECONDS;
  const witnessed = witnesses.length >= NAME_MIN_WITNESSES;
  const base = {
    witnesses,
    witness_count: witnesses.length,
    chain_age_seconds: age,
    min_age_seconds: NAME_MIN_AGE_SECONDS,
    min_witnesses: NAME_MIN_WITNESSES,
    status_declared: status,
  };
  if (status === "FINAL" && aged && witnessed) return { ...base, state: "FINAL", reason: "" };
  if (status === "FINAL") return { ...base, state: "REFUSED", reason: "name_not_final" };
  return { ...base, state: "PENDING", reason: "name_pending" };
}

export async function verifiedVouches(record) {
  const raw = Array.isArray(record.vouches) ? record.vouches : [];
  const owner = String(record.handle || "").toLowerCase();
  const found = [];
  for (const item of raw) {
    if (!item) continue;
    const handle = String(item.handle || "").trim().toLowerCase();
    if (!handle || handle === owner || found.includes(handle)) continue;
    const ok = await verifyHandle(item.public_key, canonical(vouchMessage(owner, handle)), item.signature);
    if (!ok) continue;
    found.push(handle);
  }
  return found;
}

function meshVerdict(flags) {
  const hard = flags.filter((flag) => flag === "suspicious_magic" || (flag.startsWith("suspicious_extension:") && flag !== "suspicious_extension:.js"));
  if (hard.length) return "quarantine";
  if (flags.length) return "hold";
  return "clean";
}

function advisoryFlags(filename, bytes) {
  const flags = [];
  const lower = String(filename || "").toLowerCase();
  for (const ext of [".exe", ".dll", ".scr", ".js", ".vbs", ".ps1", ".bat", ".cmd", ".apk", ".msi"]) {
    if (lower.endsWith(ext)) flags.push("suspicious_extension:" + ext);
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 4000)).toLowerCase();
  if (text.includes("eval(") || text.includes("<script")) flags.push("script_like");
  if (/powershell|cmd\.exe|wget http/.test(text)) flags.push("shell_lure");
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) flags.push("suspicious_magic");
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) flags.push("suspicious_magic");
  return flags;
}

export async function promoteObjects(page, modules, objects, operatorOverride) {
  let flags = advisoryFlags("page.html", page);
  let verdict = meshVerdict(flags);
  const moduleRows = [];
  for (const item of modules || []) {
    const digest = String(item.hash || "");
    const blob = objects[digest];
    if (!blob) continue;
    const path = String(item.path || "module");
    const name = path.split("/").pop() || "module";
    const moduleFlags = advisoryFlags(name, blob);
    const moduleVerdict = meshVerdict(moduleFlags);
    if (moduleVerdict === "quarantine") verdict = "quarantine";
    else if (moduleVerdict === "hold" && verdict === "clean") verdict = "hold";
    flags = flags.concat(moduleFlags);
    moduleRows.push({ path, hash: digest, quarantined: true, verdict: moduleVerdict, body_included: false });
  }
  let promoted = false;
  let reason = "";
  if (verdict === "quarantine") reason = "airlock_quarantine";
  else if (operatorOverride === true) promoted = true;
  else reason = "scanner_absent";
  return {
    scanner: "absent",
    scanner_version: null,
    clamav: false,
    yara: false,
    advisory: true,
    verdict,
    flags,
    content_hash: await sha256Bytes(page),
    operator_override: operatorOverride === true,
    promoted,
    scripts_executed: false,
    executed: false,
    modules: moduleRows,
    reason,
    pipeline: ["download", "scan", "scrub", "verify", "vault"],
  };
}

export async function localTrust({ handle, record, equivocating, hashMatches, peerBlocked, islandMode }) {
  const status = record ? await evaluateName(record) : null;
  let beats = 0;
  let vouches = [];
  if (record) {
    if (Array.isArray(record.heartbeats)) {
      const seen = [];
      for (const item of record.heartbeats) {
        const who = String((item && item.handle) || "").trim().toLowerCase();
        if (who && !seen.includes(who)) seen.push(who);
      }
      beats = seen.length;
    } else if (status) beats = status.witness_count;
    vouches = await verifiedVouches(record);
  }
  return {
    ok: true,
    local_only: true,
    public_ranking: false,
    handle,
    name_status: status ? status.state : null,
    chain_age_seconds: status ? status.chain_age_seconds : null,
    heartbeats_witnessed: beats,
    hash_matches: Number(hashMatches || 0),
    vouches,
    equivocating: !!equivocating,
    peer_blocked: !!peerBlocked,
    island_mode: !!islandMode,
    network_wide: false,
    spec_note: "Local trust view. Relays, proof-of-work, and witness gossip are not decided here. This node does not publish a ranking.",
  };
}

function isolationFor(handle) {
  const who = String(handle || "").toLowerCase();
  if (!who) return null;
  for (const row of ledger) {
    if (String(row.handle || "").toLowerCase() !== who) continue;
    const isolation = row.isolation;
    if (isolation && String(isolation.state || "").toUpperCase() === "ISOLATED") return isolation;
  }
  return null;
}

function policyPage(handle, isolation) {
  const row = isolation || {};
  const esc = (value) => String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const reason = String(row.reason || "unspecified");
  const check = String(row.check || "unspecified");
  const evidence = String(row.evidence_hash || "");
  return `<article class="policy-page">
<h1>This handle is isolated</h1>
<p>Handle <strong>${esc(handle)}</strong> is isolated from the mesh. Its pages are not shown. This browser will not resolve its names or show its objects.</p>
<p>What you can do next: go back, or open a different site. If this is your handle, you can file a signed appeal to ask for a re-check.</p>
<p>Isolation does not delete data on this machine. This browser does not store or forward the reported content, and it does not decide the appeal.</p>
<details>
<summary>Details</summary>
<p>FG-GATE-REFUSE · handle_isolated</p>
<dl>
<dt>Reason code</dt><dd>${esc(reason)}</dd>
<dt>Check</dt><dd>${esc(check)}</dd>
<dt>Evidence</dt><dd>${esc(evidence) || "none recorded"}</dd>
</dl>
<p>The evidence field is a hash only. Relays that follow the policy refuse to relay or witness this handle. The local runtime can keep running.</p>
<p>Name checks, and the hosting node's local image and text checks, can miss and can false-positive. This page does not claim those checks catch everything. If a classifier is absent on the hosting node, publish stays blocked there. This browser does not run those classifiers.</p>
<p>Operators must follow the law in their jurisdiction, including US reporting of child sexual abuse material to NCMEC where that duty applies. This browser does not keep that material as evidence.</p>
</details>
</article>`;
}

export function designRemotePage() {
  return `<article class="policy-page">
<h1>Design mode stays on the hosting node</h1>
<p>FG-GATE-REFUSE · design_mode_local_only</p>
<p>This chrome is not the hosting node. Design mode is bound to localhost on the machine that holds the handle key. Remote access is refused. Nothing was published.</p>
<p>What you can do next: open AZBrowser on that machine. This page does not publish.</p>
</article>`;
}

export const RESERVED_SLOTS = [
  { id: "ae", label: "AZ.AzielEliab.AZ", host: "az.azieleliab.az", user_nameable: false, role: "hub-mirror" },
  { id: "corpus", label: "AZ.AzielCorpusLibrary.AZ", host: "az.azielcorpuslibrary.az", user_nameable: false, role: "hub-mirror" },
  { id: "godlock", label: "AZ.Godlock.AZ", host: "az.godlock.az", user_nameable: false, role: "hub-mirror" },
  { id: "hdj", label: "AZ.HeDidntJump.AZ", host: "az.hedidntjump.az", user_nameable: false, role: "hub-mirror" },
];

function userSlotIndex(value) {
  if (typeof value === "boolean") return null;
  if (Number.isInteger(value) && value >= 1 && value <= 3) return value - 1;
  const text = String(value || "").trim().toLowerCase();
  if (["1", "2", "3", "user-1", "user-2", "user-3"].includes(text)) return Number(text.slice(-1)) - 1;
  return null;
}

export function slotsFor(records, handle) {
  const who = String(handle || "").trim().toLowerCase();
  const user = [1, 2, 3].map((n) => ({ id: "user-" + n, name: null, status: "empty", user_nameable: true, conflict: false }));
  for (const record of records || []) {
    if (!record) continue;
    if (who && String(record.handle || "").trim().toLowerCase() !== who) continue;
    const index = userSlotIndex(record.slot);
    if (index == null) continue;
    const name = String(record.name || "") || null;
    const status = String(record.status || "PENDING").toUpperCase() || "PENDING";
    if (user[index].name && user[index].name !== name) {
      user[index].conflict = true;
      continue;
    }
    user[index].name = name;
    user[index].status = status;
  }
  return {
    ok: true,
    handle: who,
    automatic_name: who ? who + ".aziel" : "",
    reserved: RESERVED_SLOTS.map((row) => ({ ...row })),
    user,
    reserved_count: 4,
    user_count: 3,
    user_nameable_reserved: false,
    miragegrid: {
      separate_layer: true,
      changed: false,
      real: ["azcloak.az", "azgrid.az", "azshift.az", "azvault.az"],
      decoy: ["azbooth.az", "azflag.az", "azstandby.az"],
      note: "MirageGrid global Cap-7 factory names are a separate layer and are unchanged.",
    },
    note: "Four reserved slots mirror the hub names and are not user-nameable. Three user slots are claimed with the existing name rules. The automatic handle name is separate from those three.",
  };
}

function lookup(name, handle) {
  const nameL = String(name || "").toLowerCase();
  const handleL = String(handle || "").toLowerCase();
  if (nameL) {
    const found = ledger.find((row) => String(row.name || "").toLowerCase() === nameL);
    if (found) return found;
  }
  if (!nameL && handleL) {
    return ledger.find((row) => String(row.name || "").toLowerCase() === handleL + ".aziel")
      || ledger.find((row) => String(row.handle || "").toLowerCase() === handleL)
      || null;
  }
  return null;
}

function objectsOf(record) {
  const raw = record.objects || {};
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") out[key] = new TextEncoder().encode(value);
  }
  return out;
}

export async function verifyRecord(record) {
  if (!record || containsSecret(record)) return { ok: false, code: REFUSE, reason: "keys_must_stay_on_node" };
  const ref = record.ref;
  if (!ref || typeof ref !== "object") return { ok: false, code: REFUSE, reason: "bad_handle_signature" };
  if (String(record.handle || "") !== String(ref.handle || "")) return { ok: false, code: REFUSE, reason: "bad_handle_signature" };
  if (String(record.name || "") !== String(ref.name || "")) return { ok: false, code: REFUSE, reason: "bad_handle_signature" };
  if (String(record.public_key || "") !== String(ref.public_key || "")) return { ok: false, code: REFUSE, reason: "bad_handle_signature" };
  const expect = await engineDigestFor(ref);
  if (String(ref.engine_digest || "") !== expect) return { ok: false, code: REFUSE, reason: "engine_digest_mismatch" };
  const ok = await verifyHandle(record.public_key, canonical(ref), record.signature);
  if (!ok) return { ok: false, code: REFUSE, reason: "bad_handle_signature" };
  return { ok: true, engine_digest: expect };
}

export async function gateBytes(record, pageBytes, objects) {
  const checked = await verifyRecord(record);
  if (!checked.ok) return checked;
  const pageHash = await sha256Bytes(pageBytes);
  if (pageHash !== String(record.ref.object || "")) return { ok: false, code: REFUSE, reason: "hash_mismatch" };
  const modules = Array.isArray(record.ref.modules) ? record.ref.modules : [];
  const byPath = new Map(modules.map((item) => [String(item.path || ""), item]));
  const byHash = new Map(modules.map((item) => [String(item.hash || ""), item]));
  const text = new TextDecoder("utf-8", { fatal: false }).decode(pageBytes);
  const srcs = [...text.matchAll(/<script\b[^>]*\bsrc\s*=\s*['"]([^'"]+)['"][^>]*>/gi)].map((m) => m[1]);
  for (const src of srcs) {
    const item = byPath.get(src);
    if (!item || item.signed !== true) return { ok: false, code: REFUSE, reason: "unsigned_module" };
    const blob = objects[String(item.hash || "")];
    if (!blob || (await sha256Bytes(blob)) !== String(item.hash || "")) return { ok: false, code: REFUSE, reason: "hash_mismatch" };
  }
  const inlines = [...text.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script\s*>/gi)].map((m) => m[1].trim()).filter(Boolean);
  for (const inline of inlines) {
    const digest = await sha256Hex(inline);
    const item = byHash.get(digest);
    if (!item || item.signed !== true) return { ok: false, code: REFUSE, reason: "unsigned_module" };
    const blob = objects[digest];
    if (!blob || (await sha256Bytes(blob)) !== digest) return { ok: false, code: REFUSE, reason: "hash_mismatch" };
  }
  for (const item of modules) {
    if (item.signed !== true) return { ok: false, code: REFUSE, reason: "unsigned_module" };
    const blob = objects[String(item.hash || "")];
    if (blob && (await sha256Bytes(blob)) !== String(item.hash || "")) return { ok: false, code: REFUSE, reason: "hash_mismatch" };
  }
  return { ok: true, content_hash: pageHash, engine_digest: checked.engine_digest };
}

function blocked(reason, classified) {
  return {
    clarity: clarify(reason),
    ok: false,
    code: REFUSE,
    reason,
    plane: classified.plane || "mesh",
    owner_handle: classified.handle || "",
    verified_owner: false,
    url: classified.display_url || classified.url || "",
    display_url: classified.display_url || classified.url || "",
    icann: false,
    dns: false,
    ca: false,
    allowlisted: !!classified.allowlisted,
    regular_browsers_resolve_aziel: false,
    keys_leave_node: false,
    spec: MESH_SPEC,
    html: "",
    scripts_executed: false,
    qnsd_public_proxy: false,
    socket: false,
    worker_dials_local_node: false,
    ...securityStamp(reason),
  };
}

function relayOnlyView(classified, row) {
  const status = String(row.status || "").toLowerCase();
  const released = row.released === true || status === "released";
  const final = !released && (row.final === true || status === "final");
  const owner = String(row.owner || classified.handle || "");
  const base = {
    ...securityStamp(""),
    plane: "mesh",
    spec: MESH_SPEC,
    name: row.name || classified.name,
    url: classified.url,
    display_url: classified.display_url,
    owner_handle: owner,
    source: "fed-mesh-relay",
    ledger_source: "fed-mesh-relay",
    statement_hash: String(row.statement_hash || ""),
    target: row.target || null,
    icann: false,
    dns: false,
    ca: false,
    html: "",
    scripts_executed: false,
    executed: false,
    socket: false,
    qnsd_public_proxy: false,
    worker_dials_local_node: false,
    keys_leave_node: false,
    regular_browsers_resolve_aziel: false,
    name_resolved: true,
    navigable: false,
    allowlisted: !!classified.allowlisted,
  };
  if (released) {
    return {
      ...blocked("name_not_in_ledger", classified),
      source: "fed-mesh-relay",
      ledger_source: "fed-mesh-relay",
      name_resolved: false,
      dns: false,
      note: "The relay released this name. It was not sent to DNS.",
    };
  }
  if (!final) {
    return {
      ...base,
      ok: true,
      action: "name_pending",
      code: "",
      reason: "name_pending",
      name_status: "PENDING",
      verified_owner: false,
      note: "Pending name on the FED-MESH relay. Not a verified site. Not sent to DNS.",
    };
  }
  return {
    ...blocked("object_missing", classified),
    ...base,
    ok: false,
    code: REFUSE,
    reason: "object_missing",
    name_status: "FINAL",
    verified_owner: false,
    note: "The relay has this .aziel name. Page bytes are not on this node. The name was not sent to DNS.",
  };
}

function pendingView(classified, record, status) {
  const name = record.name || classified.name || "";
  return {
    ok: true,
    action: "name_pending",
    code: "",
    reason: "name_pending",
    plane: "mesh",
    spec: MESH_SPEC,
    name,
    name_status: "PENDING",
    status_declared: status.status_declared || "",
    url: classified.url,
    display_url: classified.display_url,
    owner_handle: record.handle || classified.handle || "",
    verified_owner: false,
    navigable: false,
    promoted: false,
    quarantine: false,
    html: "",
    scripts_executed: false,
    executed: false,
    icann: false,
    ca: false,
    allowlisted: !!classified.allowlisted,
    regular_browsers_resolve_aziel: false,
    keys_leave_node: false,
    witness_count: status.witness_count || 0,
    chain_age_seconds: status.chain_age_seconds,
    network_wide: false,
    qnsd_public_proxy: false,
    socket: false,
    note: "Pending name " + name + ". Not a verified site. A name stays pending until it has aged and enough independent witnesses exist, and the record says FINAL. Ordinary browsers do not resolve .aziel names.",
  };
}

export async function openMesh(classified, guard = {}) {
  if (!classified.ok) return blocked(classified.reason || "bad_handle", classified);
  const handle = String(classified.handle || "").toLowerCase();
  if (guard.island) {
    return {
      ...blocked("island_mode", classified),
      island_mode: true,
      network_wide: false,
      note: "This node dropped its mesh peers and relays. Local apps and normal DNS still run. No other node was cut off.",
    };
  }
  const blockedSet = guard.blocked instanceof Set ? guard.blocked : new Set(guard.blocked || []);
  if (handle && blockedSet.has(handle)) {
    return {
      ...blocked("peer_blocked", classified),
      peer_blocked: true,
      network_wide: false,
      note: "This handle is blocked on this node only. Other peers stay reachable.",
    };
  }
  await ensureIndex();
  const record = lookup(classified.name, "");
  let relay = normalizeRelay(guard.relay);
  if (!relay.found && !relay.isolated && !guard.relay && typeof guard.readRelay === "function") {
    try {
      relay = normalizeRelay(await guard.readRelay(classified.name));
    } catch {
      relay = { found: false, unread: true };
    }
  }
  const relayRow = relay.found ? relay.row : null;
  const relayMeta = relayReadMeta(relay);
  if (ledgerHashConflict(record, relayRow, guard.expect_hash)) return { ...blocked("hash_mismatch", classified), ...relayMeta };
  if (!record && relay.isolated) {
    const owner = String(classified.handle || "");
    return {
      ...blocked("handle_isolated", classified),
      policy_page: true,
      html: policyPage(owner, { reason: relay.reason, evidence_hash: relay.evidence_hash, check: "fed-mesh-relay" }),
      source: "fed-mesh-relay",
      ledger_source: "fed-mesh-relay",
      dns: false,
      note: "This handle is isolated on the relay. The page is this shell's policy refusal. The name was not sent to DNS.",
      ...relayMeta,
    };
  }
  if (!record) {
    if (relayRow) return { ...relayOnlyView(classified, relayRow), ...relayMeta };
    return {
      ...blocked("name_not_in_ledger", classified),
      dns: false,
      relay_unread: !!relay.unread,
      note: "This .aziel name is not on the local ledger or a configured FED-MESH relay. It was not sent to DNS. Local qnm-node is the shell, and this Worker does not dial it.",
      ...relayMeta,
    };
  }
  if (containsSecret(record)) return blocked("keys_must_stay_on_node", classified);
  const owner = String(record.handle || handle || "");
  const isolation = isolationFor(owner);
  if (isolation) {
    return {
      ...blocked("handle_isolated", classified),
      policy_page: true,
      html: policyPage(owner, isolation),
      isolation: {
        state: "ISOLATED",
        reason: String(isolation.reason || "unspecified"),
        check: String(isolation.check || "unspecified"),
        evidence_hash: String(isolation.evidence_hash || ""),
        content_stored: false,
        content_forwarded: false,
        deletes_local_data: false,
        local_runtime: true,
      },
      executed: false,
      network_wide: false,
      note: "This handle is isolated from the mesh. The page is this shell's policy refusal. Peer bytes were not loaded.",
    };
  }
  const checked = await verifyRecord(record);
  if (!checked.ok) return blocked(checked.reason, classified);
  noteVerified(record);
  const chain = chainCheck(record);
  if (!chain.ok) return { ...blocked(chain.reason, classified), html: "", executed: false };
  const status = await evaluateName(record, guard.nowMs);
  if (status.state === "PENDING") return pendingView(classified, record, status);
  if (status.state !== "FINAL") return { ...blocked(status.reason || "name_not_final", classified), name_status: "REFUSED", html: "" };
  const objects = objectsOf(record);
  const page = objects[String(record.ref && record.ref.object)];
  if (!page) return blocked("object_missing", classified);
  const gated = await gateBytes(record, page, objects);
  if (!gated.ok) return blocked(gated.reason, classified);
  const modules = Array.isArray(record.ref.modules) ? record.ref.modules : [];
  const air = await promoteObjects(page, modules, objects, guard.operator_override === true);
  const common = {
    plane: "mesh",
    spec: MESH_SPEC,
    name: record.name,
    url: classified.url,
    display_url: classified.display_url,
    host: record.name,
    owner_handle: record.handle,
    public_key: record.public_key,
    identity: "handle-key",
    ca: false,
    icann: false,
    allowlisted: !!classified.allowlisted,
    regular_browsers_resolve_aziel: false,
    keys_leave_node: false,
    content_hash: gated.content_hash,
    engine_digest: gated.engine_digest,
    hash_ok: true,
    signature_ok: true,
    name_status: "FINAL",
    sandbox: { network: false, cross_origin: false, storage: "origin", file: false, tracker_detection: false },
    origin: "aziel://" + record.handle,
    title: record.name,
    scripts_executed: false,
    executed: false,
    not_chromium: true,
    airlock: air,
    network_wide: false,
    qnsd_public_proxy: false,
    socket: false,
    ledger_source: relayRow ? "local-ledger+fed-mesh-relay" : "local-ledger",
    relay_statement_hash: relayRow ? String(relayRow.statement_hash || "") : "",
    ...securityStamp(""),
    ...relayMeta,
  };
  if (!air.promoted) {
    const reason = air.reason || "scanner_absent";
    if (reason === "airlock_quarantine") {
      return { ...blocked(reason, classified), ...common, ok: false, verified_owner: false, html: "", promoted: false, quarantine: true };
    }
    return {
      ...common,
      ok: true,
      action: "airlock_hold",
      verified_owner: true,
      navigable: false,
      promoted: false,
      quarantine: true,
      html: "",
      excerpt: "",
      renderer: "mesh-quarantine",
      bytes_from: "quarantine",
      reason,
      clarity: clarify(reason),
      note: "FINAL name. Handle key and content hash matched. Bytes are in non-executable quarantine. Malware scanner is absent (no ClamAV, no YARA). They are not shown and not run until an explicit operator override. This Worker does not dial the local node.",
    };
  }
  const hint = record.connect || {};
  const mode = ["direct", "lan", "relay"].includes(hint.mode) ? hint.mode : "direct";
  const text = new TextDecoder("utf-8", { fatal: false }).decode(page);
  return {
    ...common,
    ok: true,
    action: "navigate",
    verified_owner: true,
    navigable: true,
    promoted: true,
    quarantine: false,
    connect: {
      mode,
      peer: hint.peer || record.handle,
      relay: mode === "relay" ? hint.relay || null : null,
      resolved: true,
      connected: false,
      socket: false,
      via: "worker-ledger",
      keys_leave_node: false,
      qnsd_public_proxy: false,
      note: "Worker verified the handle key and content hash, then promoted the bytes after an explicit operator override. It did not open a peer socket. Scanner is absent. Live direct / LAN / relay connect is the local shell to qnm-node.",
    },
    html: text.slice(0, 80000),
    renderer: "mesh-hash-gate",
    bytes_from: "worker-ledger",
    note: "Mesh site promoted out of quarantine by an explicit operator override. Scanner is absent. Handle key, not a certificate authority. .aziel is not registered with ICANN. Ordinary browsers do not resolve .aziel names. This Worker does not dial the local node and does not execute scripts.",
  };
}

export function lookupRecord(name, handle) {
  return lookup(name, handle);
}

export function originOf(target) {
  const text = String(target || "").trim();
  if (!text.includes("://")) return text.replace(/\/$/, "");
  try {
    const parsed = new URL(text);
    if (parsed.protocol === "aziel:" || parsed.protocol === "azbrowser:") return parsed.protocol + "//" + parsed.host;
    return parsed.protocol + "//" + parsed.host;
  } catch {
    return text.replace(/\/$/, "");
  }
}

const GRANT_KINDS = { network: "network", net: "network", fetch: "fetch", cross_origin: "fetch", storage: "storage", file: "file" };
const GRANT_SECRET = new Set([
  "private_key", "privatekey", "secret_key", "secretkey", "signing_key", "signingkey",
  "seed", "priv", "privkey", "ed25519_secret", "sk", "secret",
  "authorizer_key", "authorizer_secret", "authorizerkey",
  "hmac_key", "hmackey", "api_key", "apikey", "key",
]);
const AUTHORIZER_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,78}[A-Za-z0-9])?$/;

function fieldNames(key) {
  const text = String(key).trim();
  const folded = text.toLowerCase().replace(/-/g, "_");
  const snake = text.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/-/g, "_");
  const compact = folded.replace(/_/g, "");
  return [folded, snake, compact];
}

export function grantPayloadHasSecret(payload) {
  if (!payload || typeof payload !== "object") return false;
  return Object.keys(payload).some((key) => fieldNames(key).some((name) => GRANT_SECRET.has(name)));
}

export function parseAuthorizerKey(raw) {
  if (raw instanceof Uint8Array) return raw.byteLength >= 16 ? raw : null;
  const text = String(raw || "").trim();
  if (!text) return null;
  if (/^[0-9a-fA-F]{32,}$/.test(text) && text.length % 2 === 0) {
    const out = new Uint8Array(text.length / 2);
    for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16);
    return out.byteLength >= 16 ? out : null;
  }
  const bytes = new TextEncoder().encode(text);
  return bytes.byteLength >= 16 ? bytes : null;
}

export function parseAuthorizerId(raw) {
  const text = String(raw || "").trim();
  return AUTHORIZER_ID.test(text) ? text : "";
}

export function grantBinding(authorizer, origin, capability, resource, extra = {}) {
  const body = {
    authorizer,
    capability,
    origin,
    product: "AZ Browser",
    resource,
    v: 1,
  };
  if (extra && extra.allow_all === true) body.allow_all = true;
  if (extra && Number.isInteger(extra.expires)) body.expires = extra.expires;
  return canonical(body);
}

const HOST_DOTS = ["\u3002", "\uff0e", "\uff61"];
const HEX = /^[0-9a-fA-F]{2}$/;
export const REPLAY_LIMIT = "A grant HMAC can be presented again. AZ Browser has no revocation list. A grant with no expires does not expire.";
export const WORKER_FILE_CHECK = "lexical";
export const WORKER_FILE_NOTE = "The Worker file check is lexical only. The host must enforce the real path.";

function utf8Bytes(value) {
  const text = String(value);
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "%") {
      const pair = text.slice(i + 1, i + 3);
      if (!HEX.test(pair)) return null;
      bytes.push(Number.parseInt(pair, 16));
      i += 2;
      continue;
    }
    for (const b of new TextEncoder().encode(text[i])) bytes.push(b);
  }
  return bytes;
}

function badPercent(value) {
  const bytes = utf8Bytes(value);
  if (!bytes) return true;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return true;
  }
  return false;
}

// Characters either Python str.strip or JavaScript trim would drop at the
// ends, except C0 controls, which are refused anywhere. U+FEFF is the one
// JavaScript drops and Python does not.
const EDGE = "\u0020\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";

function hasControls(value) {
  const text = String(value);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function forbiddenGrantText(value) {
  if (typeof value !== "string" || !value) return true;
  if (hasControls(value)) return true;
  return EDGE.includes(value[0]) || EDGE.includes(value[value.length - 1]);
}

function splitRest(rest) {
  let cut = rest.length;
  for (const sep of ["/", "?", "#", "\\"]) {
    const idx = rest.indexOf(sep);
    if (idx !== -1 && idx < cut) cut = idx;
  }
  const authority = rest.slice(0, cut);
  const tail = rest.slice(cut);
  if (tail.startsWith("/")) return { authority, path: tail.split("?")[0].split("#")[0] || "/" };
  return { authority, path: "/" };
}

function schemeSplit(value) {
  const text = String(value);
  const mark = text.indexOf("://");
  if (mark === -1) return null;
  return { scheme: text.slice(0, mark), rest: text.slice(mark + 3) };
}

export function urlPathOf(value) {
  const text = String(value);
  const parts = schemeSplit(text);
  if (!parts) return text.split("?")[0].split("#")[0];
  return splitRest(parts.rest).path;
}

function authorityRejected(authority) {
  if (!authority || authority.includes("@") || hasControls(authority)) return true;
  if (HOST_DOTS.some((dot) => authority.includes(dot)) || authority.includes("\uff0f")) return true;
  if (!/^[A-Za-z0-9._-]+(?::[0-9]+)?$/.test(authority)) return true;
  if (!authority.includes(":")) return false;
  const port = authority.slice(authority.lastIndexOf(":") + 1);
  const host = authority.slice(0, authority.lastIndexOf(":"));
  if (!host || port === "" || !/^[0-9]+$/.test(port)) return true;
  if (port.length > 1 && port.startsWith("0")) return true;
  if (Number(port) > 65535) return true;
  return false;
}

function dangerousSegment(text) {
  if (text.includes("/") || text.includes("\\")) return true;
  const name = text.split(";")[0];
  return name === "." || name === "..";
}

function feffHidesDot(text) {
  const raw = String(text);
  if (!raw.includes("\ufeff")) return false;
  return dangerousSegment(raw.split("\ufeff").join(""));
}

function ambiguousUrlPath(path) {
  // keepBom: TextDecoder drops one leading U+FEFF by default. The segment
  // has to keep that character, then fail closed if removing every U+FEFF
  // leaves ".", "..", or a dot segment with a ";" parameter. A literal
  // "%" (%25) is unchanged.
  const parts = String(path).split("/");
  for (const seg of parts) {
    if (!seg) continue;
    const lower = seg.toLowerCase();
    if (lower.includes("%2f") || lower.includes("%5c")) return true;
    const once = decodePercent(seg, true);
    if (once == null) return true;
    if (once.includes("\\") || feffHidesDot(once)) return true;
    const name = once.split(";")[0];
    if ((name === "." || name === "..") && once !== name) return true;
    if (!once.includes("%")) continue;
    const twice = decodePercent(once, true);
    if (twice == null) {
      if (dangerousSegment(once)) return true;
      continue;
    }
    if (dangerousSegment(twice) || feffHidesDot(twice)) return true;
  }
  return false;
}

export function urlRejected(value) {
  if (forbiddenGrantText(value)) return true;
  if (value.includes("\\") || badPercent(value)) return true;
  const path = urlPathOf(value);
  if (path.includes("+") || ambiguousUrlPath(path)) return true;
  const parts = schemeSplit(value);
  if (!parts) return false;
  if (!parts.scheme) return true;
  return authorityRejected(splitRest(parts.rest).authority);
}

export function parseExpiresToken(token) {
  if (typeof token !== "string" || !/^(?:0|[1-9][0-9]{0,9})$/.test(token)) return null;
  const value = Number(token);
  if (!Number.isInteger(value) || value < 0 || value > 4000000000) return null;
  return value;
}

function decodePercent(value, keepBom = false) {
  const text = String(value);
  if (
    text.includes("\0")
    || text.includes("\\")
    || text.includes("+")
    || hasControls(text)
    || badPercent(text)
  ) return null;
  const bytes = utf8Bytes(text);
  if (!bytes) return null;
  try {
    // Grant URL segments pass keepBom so a leading U+FEFF stays in the
    // text. File and collapse callers keep the default strip.
    const decoded = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: keepBom === true,
    }).decode(new Uint8Array(bytes));
    if (hasControls(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function dotdotLeft(path) {
  return String(path).split("/").some((part) => part === "..");
}

export function normalizeFilePath(value) {
  if (forbiddenGrantText(value)) return null;
  const text = decodePercent(value);
  if (text == null) return null;
  const absolute = text.startsWith("/");
  const parts = [];
  let climbed = false;
  for (const seg of text.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) {
        if (absolute) continue;
        climbed = true;
        break;
      }
      parts.pop();
      continue;
    }
    parts.push(seg);
  }
  if (climbed) return null;
  const resolved = (absolute ? "/" : "") + parts.join("/");
  if (!resolved || resolved === "." || dotdotLeft(resolved)) return null;
  return resolved;
}

export function fileWithin(scope, target) {
  const left = normalizeFilePath(scope);
  const right = normalizeFilePath(target);
  if (!left || !right) return false;
  if (left === right) return true;
  const prefix = left.replace(/\/$/, "");
  if (!prefix) return false;
  return right.startsWith(prefix + "/");
}

export function collapseUrlPath(path) {
  if (typeof path !== "string") return null;
  const decoded = decodePercent(path);
  if (decoded == null) return null;
  const absolute = decoded.startsWith("/");
  const parts = [];
  const segs = decoded.split("/");
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (seg === ".") continue;
    if (seg === "" && i === 0 && absolute) continue;
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
      continue;
    }
    parts.push(seg);
  }
  const collapsed = "/" + parts.join("/");
  if (dotdotLeft(collapsed)) return null;
  return collapsed;
}

function urlPathWithin(scope, target) {
  if (scope === "/") return true;
  if (scope === target) return true;
  const directory = scope.endsWith("/") ? scope : scope + "/";
  return target.startsWith(directory);
}

function rawOrigin(value) {
  const parts = schemeSplit(value);
  if (!parts || !parts.scheme) return "";
  const authority = splitRest(parts.rest).authority.toLowerCase();
  if (!authority || authorityRejected(authority)) return "";
  return parts.scheme.toLowerCase() + "://" + authority;
}

export function urlScope(value) {
  if (urlRejected(value)) return null;
  if (!value.includes("://")) {
    const path = collapseUrlPath(value.startsWith("/") ? value : "/" + value);
    if (path == null) return null;
    return ["", path];
  }
  const path = collapseUrlPath(urlPathOf(value) || "/");
  if (path == null) return null;
  const origin = rawOrigin(value);
  if (!origin) return null;
  return [origin, path];
}

export function urlWithin(scope, target) {
  let left;
  let right;
  try {
    left = urlScope(scope);
    right = urlScope(target);
  } catch {
    return false;
  }
  if (!left || !right || left[0] !== right[0]) return false;
  return urlPathWithin(left[1], right[1]);
}

export function scopeCovers(kind, resource, target, allowAll = false) {
  if (allowAll === true) return true;
  if (kind === "file") return fileWithin(resource, target);
  return urlWithin(resource, target);
}

function macEqual(presented, expected) {
  const got = String(presented || "").trim().toLowerCase();
  const want = String(expected || "");
  if (got.length !== want.length || got.length !== 64) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i += 1) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

export async function authorizerMacMatches(key, authorizer, origin, capability, resource, presented, extra = {}) {
  try {
    const expected = await authorizerMac(key, authorizer, origin, capability, resource, extra);
    return macEqual(presented, expected);
  } catch {
    return false;
  }
}

export async function authorizerMac(key, authorizer, origin, capability, resource, extra = {}) {
  const raw = parseAuthorizerKey(key);
  const kind = GRANT_KINDS[String(capability || "").trim().toLowerCase()] || "";
  const originN = originOf(origin);
  const resourceN = String(resource || "");
  if (forbiddenGrantText(resourceN)) {
    throw new Error("authorizer mac needs a key, authorizer, origin, capability, and resource");
  }
  const ident = parseAuthorizerId(authorizer);
  if (!raw || !kind || !originN || !resourceN || !ident) {
    throw new Error("authorizer mac needs a key, authorizer, origin, capability, and resource");
  }
  const cryptoKey = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(grantBinding(ident, originN, kind, resourceN, extra)));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function grantExtra(row) {
  const extra = {};
  if (row && row.allow_all === true) extra.allow_all = true;
  if (row && Number.isInteger(row.expires)) extra.expires = row.expires;
  return extra;
}

async function grantRowVerified(authorizer, row) {
  if (!authorizer || !authorizer.key || !authorizer.id) return false;
  if (row.authorizer !== authorizer.id) return false;
  if (Number.isInteger(row.expires) && row.expires <= Math.floor(Date.now() / 1000)) return false;
  let expected = "";
  try {
    expected = await authorizerMac(authorizer.key, authorizer.id, row.origin, row.capability, row.resource, grantExtra(row));
  } catch {
    return false;
  }
  return macEqual(row.authorizer_mac, expected);
}

function annotate(decision, norm) {
  if (norm === "file") {
    decision.path_check = WORKER_FILE_CHECK;
    decision.path_check_note = WORKER_FILE_NOTE;
  }
  return decision;
}

export async function capabilityDecision(grants, origin, kind, target, authorizer) {
  const norm = GRANT_KINDS[String(kind || "").toLowerCase()] || "";
  const originN = originOf(origin);
  const targetS = String(target || "");
  if (!norm || !originN || forbiddenGrantText(targetS)) return annotate({ ok: false, code: REFUSE, reason: "bad_grant" }, norm);
  const targetOrigin = originOf(targetS);
  const rejectedUrl = targetS.includes("://") && urlRejected(targetS);
  if (norm === "storage" && !rejectedUrl && originN === targetOrigin) return { ok: true, allowed: true, origin: originN, kind: "storage" };
  if (norm === "storage") return { ok: false, code: REFUSE, reason: "storage_outside_origin", origin: originN, kind: norm, target: targetS };
  if (norm === "fetch" && !rejectedUrl && originN === targetOrigin) return { ok: true, allowed: true, origin: originN, kind: "fetch" };
  let grant = null;
  for (const row of grants || []) {
    if (row.origin !== originN || row.capability !== norm) continue;
    if (!scopeCovers(norm, row.resource, targetS, row.allow_all === true)) continue;
    if (!(await grantRowVerified(authorizer, row))) continue;
    grant = row;
    break;
  }
  if (norm === "fetch" && !grant) return { ok: false, code: REFUSE, reason: "cross_origin_not_granted", origin: originN, kind: norm, target: targetS };
  if (norm === "file" && !grant) return annotate({ ok: false, code: REFUSE, reason: "file_not_granted", origin: originN, kind: norm, target: targetS }, norm);
  if (norm === "network" && originN !== targetOrigin && !grant) {
    return { ok: false, code: REFUSE, reason: "network_not_granted", origin: originN, kind: norm, target: targetS };
  }
  if (norm === "network" && !rejectedUrl && originN === targetOrigin) return { ok: true, allowed: true, origin: originN, kind: "network" };
  if (!grant) return { ok: false, code: REFUSE, reason: "network_not_granted", origin: originN, kind: norm, target: targetS };
  return annotate({ ok: true, allowed: true, origin: originN, kind: norm, target: targetS, grant }, norm);
}
