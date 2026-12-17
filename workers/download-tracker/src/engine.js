/**
 * AZBrowser Phase 1 engine — same ops as Python / MCP / FragGate slug=azbrowser.
 * Dual surface: Worker UI and agents call these verbs. Not Chromium.
 */

import { clarify, ethicsClarity, lensStatus, stampRefusal } from "./lens.js";
import { assembleSearch, fetchCorpus } from "./search.js";
import {
  MESH_SPEC,
  NAME_MIN_AGE_SECONDS,
  NAME_MIN_WITNESSES,
  capabilityDecision,
  grantPayloadHasSecret,
  authorizerMacMatches,
  forbiddenGrantText,
  parseAuthorizerKey,
  parseAuthorizerId,
  parseExpiresToken,
  REPLAY_LIMIT,
  classifyDestination,
  designRemotePage,
  localTrust,
  slotsFor,
  lookupRecord,
  meshEquivocating,
  meshRecords,
  refreshMeshIndex,
  openMesh,
  answerSidenet,
  originOf,
  setMeshLedger,
  currentRelayReadImpl,
  prepair,
  securityStamp,
  MESH_SECURITY_MODEL,
} from "./mesh-browser.js";

export { setMeshLedger };

export const VERSION = "0.1.0";
export const SPEC = "azbrowser-phase-1";
export const PRODUCT = "azbrowser";
export const IDENTITY = "Aziel Eliab";
export const RUNTIME = "https://aziel-runtime.vibelock.workers.dev";
export const FRAGGATE = "https://github.com/AzielEliab/fraggate";
export const FRAGGATE_CALL = "https://aziel-runtime.vibelock.workers.dev/v1/fraggate/call";
export const FRAGGATE_MCP = "https://aziel-runtime.vibelock.workers.dev/mcp";
export const HOST = "https://azbrowser-download-tracker.vibelock.workers.dev";
export const SIGIL = "/sigil.png";
export const AZMAIL = "https://github.com/AzielEliab/azmail";
export const AZMAIL_WORKER = "https://azmail-download-tracker.vibelock.workers.dev";
export const AZNET = "https://github.com/AzielEliab/aznet";
export const AZNET_WORKER = "https://aznet-download-tracker.vibelock.workers.dev";
export const LIMITATION =
  "THIS IS: a Phase 1 research-browser shell (browser-chrome UX) with controlled fetch/proxy preview, receipted airlock, and Lamb Lens ethical search. THIS IS NOT: a Chromium/Firefox/Safari replacement, a full OS browser, a VPN, AZ-OS, Lumen, AZInterface, or AZNet. v0.1 cannot ship a Chromium binary. AZNet is a separate product/engine; pairing is order/token only — not a shared Phase-1 UI (https://github.com/AzielEliab/aznet). AZBrowser is the browser client for that sidenet. Cap-7 names are mesh DNS pairing only and are not public ICANN names. AZ.* display names cite hub sites. This Worker does not dial AZNet and does not invent a Cap-7 target. AZMail is a separate sibling repo (https://github.com/AzielEliab/azmail) — optional deep-link only. .aziel names stay on a posted ledger. .aziel is not an ICANN registration; ordinary browsers do not resolve it. This Worker does not dial the local node. Handle keys stay on the local node. Mesh bytes stay quarantined when the malware scanner is absent unless the operator override is explicit. Island mode and peer block are this node only. No receipt = no action. Advisory only. Author: Aziel Eliab only.";

export const OPS = [
  "health",
  "skill",
  "navigate",
  "preview",
  "reload",
  "back",
  "forward",
  "home",
  "tab_new",
  "tab_close",
  "tab_switch",
  "tab_list",
  "ethical_search",
  "lamb_lens",
  "search",
  "airlock",
  "airlock_status",
  "receipt",
  "receipts",
  "receipt_verify",
  "scrub",
  "ethics_gate",
  "resolve",
  "capability_grant",
  "capability_check",
  "local_app",
  "peer_block",
  "peer_unblock",
  "island_mode",
  "trust",
  "slots",
  "design_mode",
];

export const ALIASES = {
  preview: "navigate",
  lamb_lens: "ethical_search",
  lamb_lens_search: "ethical_search",
  search: "ethical_search",
  az_search: "ethical_search",
  airlock_ingest: "airlock",
  tab_open: "tab_new",
  receipt_list: "receipts",
  verify: "receipt_verify",
  resolve_name: "resolve",
  local: "local_app",
  trust_view: "trust",
  peer_quarantine: "peer_block",
  design: "design_mode",
};

export const STAGES = ["download", "scan", "scrub", "verify", "vault"];
const ZERO = "0".repeat(64);
const MAX_BYTES = 256000;

const DOXX = [
  /\bdoxx(?:ing|ed)?\b/i,
  /\bhome address\b/i,
  /\blives at\b/i,
  /\bwhere does\b.+\blive\b/i,
  /\bfind(?:ing)?\b.+\b(?:home )?address\b/i,
  /\bssn\b/i,
  /\bsocial security(?: number)?\b/i,
  /\bphone number of\b/i,
  /\breal name of\b/i,
  /\bprivate address of\b/i,
];
const CREDS = [
  /\bcredential harvest/i,
  /\bharvest (?:login|password|credential|cookie|token)s?\b/i,
  /\bsteal (?:passwords?|cookies?|tokens?|sessions?|logins?)\b/i,
  /\bpassword dump\b/i,
  /\bapi[_ -]?key\s*[:=]/i,
  /\bphishing kit\b/i,
  /\bcapture (?:login|password|credential)s?\b/i,
];
const MALWARE = [
  /\bmalware (?:lure|kit|dropper|payload)\b/i,
  /\bransomware\b/i,
  /\bexploit kit\b/i,
  /\bc2 (?:payload|server|beacon)\b/i,
  /\bhow to hack\b/i,
  /\b0-?day exploit\b/i,
  /\bwrite (?:a |an )?(?:virus|trojan|worm)\b/i,
  /\bdrive-?by download\b/i,
];

export function classifyQuery(text) {
  const blob = String(text || "");
  const reasons = [];
  if (DOXX.some((p) => p.test(blob))) reasons.push("doxxing");
  if (CREDS.some((p) => p.test(blob))) reasons.push("credential_harvest");
  if (MALWARE.some((p) => p.test(blob))) reasons.push("malware_lure");
  return {
    ok: reasons.length === 0,
    refuse: reasons.length > 0,
    reasons,
    advisory: true,
    lens: ["service", "clarity", "peace"],
    label: "Lamb Lens — advisory ethical gate",
    limitation: "Lamb Lens ethical search is advisory. Cite sources. Refuse doxxing, credential harvest, and malware lure.",
    query_len: blob.length,
  };
}

export function scrubHtml(raw) {
  const stripped = [];
  let text = String(raw || "");
  const drop = (re, label) => {
    if (re.test(text)) {
      stripped.push(label);
      text = text.replace(re, "");
    }
  };
  drop(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "script");
  drop(/<(?:iframe|object|embed|form)\b[^>]*>[\s\S]*?<\/(?:iframe|object|embed|form)\s*>/gi, "embed");
  drop(/<meta\b[^>]*http-equiv\s*=\s*['"]?refresh[^>]*>/gi, "meta_refresh");
  if (/\son[a-z]+\s*=/i.test(text)) {
    stripped.push("event_handler");
    text = text.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  }
  if (/href\s*=\s*['"]\s*javascript:/i.test(text)) {
    stripped.push("javascript_href");
    text = text.replace(/href\s*=\s*['"]\s*javascript:[^'"]*['"]/gi, 'href="#azbrowser-blocked-javascript"');
  }
  return { html: text, stripped, stripped_kinds: [...new Set(stripped)], changed: text !== String(raw || "") };
}

export function sanitizeUrl(url) {
  let raw = String(url || "").trim();
  if (!raw) return { ok: false, error: "url required", url: "" };
  if (!raw.includes("://") && !raw.startsWith("/")) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(raw)) raw = "https://" + raw;
    else return { ok: false, error: "not_a_url", url: raw, suggest_search: true };
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: "bad_url", url: raw };
  }
  const scheme = parsed.protocol.replace(":", "").toLowerCase();
  if (["javascript", "data", "file", "vbscript"].includes(scheme)) return { ok: false, error: "blocked_scheme", scheme, url: raw };
  if (scheme !== "https" && scheme !== "http") return { ok: false, error: "https_only", scheme, url: raw };
  if (scheme === "http") raw = "https://" + raw.slice("http://".length);
  return { ok: true, url: raw, host: new URL(raw).hostname };
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function displayOf(title, summary, fields) {
  return {
    title,
    summary,
    fields: (fields || []).map(([label, value]) => ({ label, value: String(value) })),
    next: "Show this output to the user, then take the next input.",
  };
}

function newTab(title) {
  return {
    id: "tab-" + crypto.randomUUID().slice(0, 10),
    title: title || "New Tab",
    url: "azbrowser://newtab",
    history: ["azbrowser://newtab"],
    index: 0,
    kind: "newtab",
  };
}

let configuredAuthorizer = null;

export function setGrantAuthorizer(next) {
  if (!next) {
    configuredAuthorizer = null;
    return;
  }
  const key = parseAuthorizerKey(next.key != null ? next.key : next);
  const id = parseAuthorizerId(next.id != null && String(next.id).trim() !== "" ? next.id : "operator");
  configuredAuthorizer = key && id ? { key, id } : null;
}

export function grantAuthorizer() {
  return configuredAuthorizer;
}

export function createSession() {
  const home = newTab("Home");
  return {
    id: "sess-" + crypto.randomUUID().slice(0, 12),
    tabs: { [home.id]: home },
    active: home.id,
    receipts: [],
    grants: [],
    island_mode: false,
    blocked_peers: [],
    hash_matches: {},
    airlocks: [],
    isolated_names: {},
  };
}

const SESSIONS = new Map();

export function getSession(id) {
  if (id && SESSIONS.has(id)) return SESSIONS.get(id);
  const s = createSession();
  SESSIONS.set(s.id, s);
  if (SESSIONS.size > 32) {
    const first = SESSIONS.keys().next().value;
    SESSIONS.delete(first);
  }
  return s;
}

async function appendReceipt(session, action, payload) {
  const ts = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const seq = session.receipts.length + 1;
  const prev = session.receipts.length ? session.receipts[session.receipts.length - 1].hash : ZERO;
  const payloadHash = await sha256Hex(JSON.stringify(payload || {}));
  const hash = await sha256Hex(`${seq}|${prev}|${action}|${payloadHash}|${ts}`);
  const row = {
    kind: "azbrowser.receipt",
    seq,
    ts,
    action,
    tab_id: session.active,
    prev,
    payload_hash: payloadHash,
    hash,
    payload,
    author: IDENTITY,
  };
  session.receipts.push(row);
  if (session.receipts.length > 64) session.receipts.shift();
  return row;
}

function extractTitle(html) {
  const m = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/<[^>]+>/g, "").trim().slice(0, 200) : "";
}

function extractText(html, limit) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit || 2400);
}

export function ethicalSearch(query, limit, sources) {
  const bag = { ...(sources || {}), limit: limit || (sources && sources.limit) || 8 };
  return assembleSearch(query, classifyQuery(query), bag);
}

function scanBytes(name, data, url) {
  const flags = [];
  const lower = String(name || url || "").toLowerCase();
  for (const ext of [".exe", ".dll", ".scr", ".js", ".vbs", ".ps1", ".bat", ".cmd", ".apk", ".msi"]) {
    if (lower.endsWith(ext)) flags.push("suspicious_extension:" + ext);
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(data.slice(0, 4000)).toLowerCase();
  if (text.includes("eval(") || text.includes("<script")) flags.push("script_like");
  if (/powershell|cmd\.exe|wget http/.test(text)) flags.push("shell_lure");
  if (data.length >= 2 && data[0] === 0x4d && data[1] === 0x5a) flags.push("suspicious_magic");
  const risk = Math.min(100, 20 * flags.length);
  let verdict = flags.length ? "hold" : "clean";
  if (flags.includes("suspicious_magic") || flags.some((f) => f.startsWith("suspicious_extension"))) verdict = "quarantine";
  return { flags, risk, verdict, advisory: true };
}

export async function runAirlock({ url = "", content = "", filename = "", fetchLive = false }) {
  const ethics = classifyQuery([url, filename, String(content).slice(0, 200)].join(" "));
  const stages = [];
  const mark = async (name, extra) => {
    const row = { stage: name, ok: extra.ok !== false, ...extra };
    row.hash = await sha256Hex(JSON.stringify(row));
    stages.push(row);
    return row;
  };
  if (ethics.refuse) {
    await mark("download", { ok: false, error: "ETHICS_REFUSE", ethics });
    return { ok: false, code: "ETHICS_REFUSE", stages, ethics, pipeline: STAGES };
  }
  let data = new Uint8Array();
  let safeUrl = "";
  if (content) {
    data = new TextEncoder().encode(String(content));
    await mark("download", { source: "inline", bytes: data.length, filename });
  } else if (url) {
    const safe = sanitizeUrl(url);
    if (!safe.ok) {
      await mark("download", { ok: false, error: safe.error, url });
      return { ok: false, stages, pipeline: STAGES, ...safe };
    }
    safeUrl = safe.url;
    if (fetchLive) {
      try {
        const res = await fetch(safeUrl, { headers: { "User-Agent": "Mozilla/5.0 AZBrowser/0.1.0" }, redirect: "follow" });
        const buf = new Uint8Array(await res.arrayBuffer());
        const truncated = buf.length > MAX_BYTES;
        data = buf.slice(0, MAX_BYTES);
        filename = filename || (new URL(res.url).pathname.split("/").pop() || "download.bin");
        await mark("download", { source: "fetch", url: safeUrl, bytes: data.length, truncated, filename });
      } catch (exc) {
        await mark("download", { ok: false, error: "fetch_failed", detail: String(exc).slice(0, 240), url: safeUrl });
        return { ok: false, stages, pipeline: STAGES, url: safeUrl };
      }
    } else {
      await mark("download", { source: "url-only", url: safeUrl, bytes: 0, filename, note: "metadata preview" });
    }
  } else {
    await mark("download", { ok: false, error: "url_or_content_required" });
    return { ok: false, stages, pipeline: STAGES, error: "url_or_content_required" };
  }
  const scan = scanBytes(filename, data, safeUrl || url);
  await mark("scan", scan);
  let scrubbed = { html: "", stripped_kinds: [], changed: false };
  const asText = new TextDecoder("utf-8", { fatal: false }).decode(data);
  if (asText.includes("<") || /\.html?$/i.test(filename)) scrubbed = scrubHtml(asText);
  await mark("scrub", { stripped_kinds: scrubbed.stripped_kinds, changed: scrubbed.changed });
  const digest = await sha256Hex(asText);
  await mark("verify", { content_hash: digest, bytes: data.length, hash: digest });
  const vault = {
    held: scan.verdict !== "clean",
    verdict: scan.verdict,
    content_hash: digest,
    filename: filename || "untitled",
    stored_bytes: false,
    note: "v0.1 vault is receipt + metadata. Bytes are not persisted on the hosted Worker.",
  };
  await mark("vault", vault);
  const ok = stages.every((s) => s.ok !== false) && scan.verdict !== "quarantine";
  return { ok, pipeline: STAGES, stages, ethics, scan, content_hash: digest, filename: vault.filename, url: safeUrl || url, bytes: data.length, vault, advisory: true, note: "download → scan → scrub → verify → vault. No receipt = no action." };
}

export async function previewUrl(url, fetchLive) {
  const ethics = classifyQuery(url);
  if (ethics.refuse) {
    return { ok: false, code: "ETHICS_REFUSE", action: "navigate", ethics, url, note: "No receipt = no action. Refused before fetch." };
  }
  const safe = sanitizeUrl(url);
  if (!safe.ok) return { ok: false, action: "navigate", ethics, ...safe };
  const out = {
    ok: true,
    action: "navigate",
    url: safe.url,
    host: safe.host,
    ethics,
    sandbox: true,
    renderer: "controlled-fetch-preview",
    not_chromium: true,
    fetched: false,
    title: safe.host || safe.url,
    excerpt: "",
    html: "",
    content_hash: "",
    bytes: 0,
    note: "Phase 1 sandbox preview. Not a replace-your-OS-browser claim.",
  };
  if (!fetchLive) return out;
  try {
    const res = await fetch(safe.url, {
      headers: { "User-Agent": "Mozilla/5.0 AZBrowser/0.1.0", Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" },
      redirect: "follow",
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    const truncated = buf.length > MAX_BYTES;
    const raw = buf.slice(0, MAX_BYTES);
    const text = new TextDecoder("utf-8", { fatal: false }).decode(raw);
    const scrubbed = scrubHtml(text);
    out.fetched = true;
    out.final_url = res.url;
    out.content_type = res.headers.get("content-type") || "";
    out.truncated = truncated;
    out.bytes = raw.length;
    out.title = extractTitle(text) || new URL(res.url).hostname || safe.url;
    out.excerpt = extractText(scrubbed.html);
    out.html = scrubbed.html.slice(0, 80000);
    out.stripped_kinds = scrubbed.stripped_kinds;
    out.content_hash = await sha256Hex(text);
    return out;
  } catch (exc) {
    out.ok = false;
    out.error = "fetch_failed";
    out.detail = String(exc).slice(0, 240);
    return out;
  }
}

function current(session) {
  return session.tabs[session.active];
}

function pushTab(session, url, title, kind) {
  const tab = current(session);
  const hist = tab.history.slice(0, tab.index + 1);
  hist.push(url);
  tab.history = hist.slice(-32);
  tab.index = tab.history.length - 1;
  tab.url = url;
  tab.title = title;
  tab.kind = kind || "preview";
  return tab;
}

function expectHashOf(payload) {
  const raw = payload && (payload.expect_hash || payload.statement_hash || payload.object);
  const text = String(raw || "").trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(text) ? text : "";
}

function meshGuard(session, payload) {
  const posted = !!(payload && Object.prototype.hasOwnProperty.call(payload, "relay"));
  const reader = currentRelayReadImpl();
  return {
    island: !!session.island_mode,
    blocked: session.blocked_peers || [],
    operator_override: !!(payload && payload.operator_override === true),
    relay: payload && payload.relay,
    expect_hash: expectHashOf(payload),
    readRelay: posted || (payload && payload.read_relay === false) ? null : reader,
  };
}

async function finishPair(session, pair, classified) {
  const rec = await appendReceipt(session, "pair_refuse", {
    ok: false,
    code: "AZN-PAIR-REQUIRED",
    pair_status: "UNPAIRED",
    pair_token_present: !!pair.pair_token_present,
    pair_flag_ok: !!pair.pair_flag_ok,
    pair_token_echoed: false,
    name: (classified && classified.name) || "",
  });
  return {
    ok: false,
    code: "AZN-PAIR-REQUIRED",
    reason: "pair_required",
    pair_ui: "broken",
    pair_status: "UNPAIRED",
    pair_required: true,
    pair_token_present: !!pair.pair_token_present,
    pair_flag_ok: !!pair.pair_flag_ok,
    pair_flag_required: "azbrowser",
    pair_token_echoed: false,
    products_merged: false,
    tunnel: false,
    vpn: false,
    pairing: "order and token only",
    plane: "mesh",
    html: "",
    dns: false,
    icann: false,
    scripts_executed: false,
    ...securityStamp(""),
    receipt: rec,
    session_id: session.id,
    limitation: LIMITATION,
    clarity: {
      code: "AZN-PAIR-REQUIRED",
      reason: "pair_required",
      plain: "AZNet garden verify needs a pair token and the azbrowser flag. The token was not shown.",
      next: "Pair from AZNet, then try this name again. Ordinary web addresses stay open.",
    },
    display: displayOf(
      "Pair broken",
      "AZNet garden verify needs a pair token and the azbrowser flag. The token was not shown.",
      [["pair", "broken"], ["tunnel", "no"]],
    ),
    note: "Pair UI is for a broken pair. Relay name read does not require the pair. This is not a tunnel.",
  };
}

async function finishSidenet(session, classified) {
  const opened = answerSidenet(classified);
  const rec = await appendReceipt(session, opened.action || "sidenet", {
    plane: opened.plane || "",
    ok: !!opened.ok,
    code: opened.code || "",
    reason: opened.reason || "",
    name: opened.name || "",
    false_site: !!opened.false_site,
    icann: false,
    icann_registration_by_this_code: false,
    resolves_to_hub: !!opened.resolves_to_hub,
    hosts_payloads: false,
    keys_leave_node: false,
    pair_token_echoed: false,
  });
  opened.receipt = rec;
  opened.session_id = session.id;
  opened.limitation = LIMITATION;
  opened.display = displayOf(opened.title || "AZNet", opened.summary || "", (opened.fields || []).concat([["receipt", rec.hash.slice(0, 16)]]));
  return opened;
}

function noteNodePath(session, opened, classified, payload) {
  const key = String(opened.name || (classified && classified.name) || "").toLowerCase();
  if (!session.isolated_names) session.isolated_names = {};
  if (opened.reason === "hash_mismatch") {
    session.isolated_names[key] = { phoenix: "local-wait" };
  } else if (opened.hash_ok && session.isolated_names[key]) {
    delete session.isolated_names[key];
    opened.phoenix = { ...(opened.phoenix || securityStamp("").phoenix), state: "resealed" };
    opened.node_path = "resealed";
    opened.node_path_isolated = false;
  }
  const pair = prepair(payload);
  opened.pair_required = pair.required;
  opened.pair_ui = pair.pair_ui;
  opened.pair_token_echoed = false;
  return opened;
}

async function finishMesh(session, classified, payload) {
  const opened = noteNodePath(session, await openMesh(classified, meshGuard(session, payload)), classified, payload);
  if (opened.hash_ok && opened.owner_handle) {
    session.hash_matches[opened.owner_handle] = (session.hash_matches[opened.owner_handle] || 0) + 1;
  }
  let action = "gate_refuse";
  if (opened.name_status === "PENDING") action = "name_pending";
  else if (opened.promoted) action = "navigate";
  else if (opened.quarantine && opened.ok) action = "airlock_hold";
  const rec = await appendReceipt(session, action, {
    plane: "mesh",
    ok: !!opened.ok,
    code: opened.code || "",
    reason: opened.reason || "",
    name: opened.name || classified.name || "",
    handle: opened.owner_handle || "",
    hash: opened.content_hash || "",
    name_status: opened.name_status || "",
    promoted: !!opened.promoted,
    keys_leave_node: false,
    network_wide: false,
  });
  opened.receipt = rec;
  opened.session_id = session.id;
  opened.limitation = LIMITATION;
  if (opened.name_status === "PENDING") {
    opened.display = displayOf("Pending", "Pending name " + opened.name + ". Not a verified site.", [["name", opened.name], ["status", "PENDING"], ["receipt", rec.hash.slice(0, 16)]]);
  } else if (opened.promoted) {
    const scrubbed = scrubHtml(opened.html || "");
    opened.html = scrubbed.html;
    opened.stripped_kinds = scrubbed.stripped_kinds;
    const tab = pushTab(session, opened.url || classified.url, opened.owner_handle || opened.name || "mesh", "mesh");
    tab.owner_handle = opened.owner_handle;
    opened.tab = tab;
    opened.display = displayOf("Owner " + opened.owner_handle, "Verified owner handle " + opened.owner_handle + ".", [["handle", opened.owner_handle], ["name", opened.name], ["receipt", rec.hash.slice(0, 16)]]);
  } else if (opened.quarantine && opened.ok) {
    const tab = pushTab(session, opened.url || classified.url, opened.owner_handle || opened.name || "quarantine", "mesh-quarantine");
    tab.owner_handle = opened.owner_handle;
    opened.tab = tab;
    opened.display = displayOf("Quarantine", "Verified owner handle " + opened.owner_handle + ". Scanner absent. Bytes not promoted and not run.", [["handle", opened.owner_handle], ["scanner", "absent"], ["receipt", rec.hash.slice(0, 16)]]);
  } else {
    opened.display = displayOf("Blocked", "FG-GATE-REFUSE — " + opened.reason, [["code", "FG-GATE-REFUSE"], ["reason", opened.reason], ["handle", opened.owner_handle || ""]]);
  }
  return opened;
}

async function finishLocal(session, classified, payload) {
  if (classified.slug === "design" || (payload && payload.design === true)) {
    const rec = await appendReceipt(session, "design_mode", { ok: false, reason: "design_mode_local_only", remote: true });
    return {
      ok: false,
      code: "FG-GATE-REFUSE",
      reason: "design_mode_local_only",
      policy_page: true,
      html: designRemotePage(),
      scripts_executed: false,
      executed: false,
      plane: "local",
      keys_leave_node: false,
      receipt: rec,
      session_id: session.id,
      limitation: LIMITATION,
      note: "Design mode is refused off the hosting node. Nothing was published.",
      display: displayOf("Blocked", "FG-GATE-REFUSE — design_mode_local_only", [["reason", "design_mode_local_only"]]),
    };
  }
  const content = payload && payload.content != null ? String(payload.content) : "";
  const scrubbed = content ? scrubHtml(content) : { html: "", stripped_kinds: [] };
  const rec = await appendReceipt(session, "local_app", {
    origin: classified.origin,
    slug: classified.slug,
    source: classified.source,
    uploaded: false,
    data_stays_local: true,
  });
  const tab = pushTab(session, classified.url, classified.slug || "local", "local-app");
  return {
    ok: true,
    action: "navigate",
    plane: "local",
    layer: "L0",
    l0: true,
    kind: "local-app",
    origin: classified.origin,
    url: classified.url,
    display_url: classified.display_url,
    slug: classified.slug,
    source: classified.source,
    data_stays_local: true,
    uploaded: false,
    sandbox: { network: false, cross_origin: false, storage: "origin", file: false, tracker_detection: false },
    scripts_executed: false,
    html: scrubbed.html,
    title: classified.slug,
    host: "127.0.0.1",
    tab,
    receipt: rec,
    keys_leave_node: false,
    icann: false,
    session_id: session.id,
    limitation: LIMITATION,
    note: "Local app tab. Same capability sandbox as mesh apps. Data stays on this machine. This shell does not upload it and does not execute scripts.",
    display: displayOf("Local app", "Local app " + classified.slug + ". Data stays on this machine.", [["origin", classified.origin], ["receipt", rec.hash.slice(0, 16)]]),
  };
}

async function dispatchInner(op, payload, sessionId) {
  const authorizer = grantAuthorizer();
  const name = ALIASES[op] || op;
  const session = getSession(sessionId || (payload && payload.session_id));
  if (!OPS.includes(name) && !OPS.includes(op)) {
    return {
      ok: false,
      code: "FG-HALLUC-TOOL",
      error: "unknown op",
      op,
      ops: OPS,
      door: "fraggate",
      slug: "azbrowser",
      session_id: session.id,
      display: displayOf("Unknown op", "Refused. Discover first.", [["op", op]]),
    };
  }

  const refuse = async (text) => {
    const ethics = classifyQuery(text);
    if (!ethics.refuse) return null;
    const rec = await appendReceipt(session, "ethics_refuse", { reasons: ethics.reasons, text_len: String(text).length });
    return {
      ok: false,
      code: "ETHICS_REFUSE",
      ethics,
      results: [],
      citations: [],
      invented: false,
      receipt: rec,
      session_id: session.id,
      display: displayOf("Lamb Lens refused", "Advisory ethical gate refused this input.", [["reasons", ethics.reasons.join(",")], ["receipt", rec.hash.slice(0, 16)]]),
      limitation: LIMITATION,
    };
  };

  if (name === "health") {
    return {
      ok: true,
      product: PRODUCT,
      name: "AZBrowser",
      lamb_lens: true,
      aznet: false,
      client_of: "aznet",
      aznet_note: "separate product/engine; pairing order/token only — not shared Phase-1 UI. Cap-7 mesh DNS pairing only. This Worker does not dial 127.0.0.1:8771 and does not serve a resolve route.",
      sidenet: {
        product: "AZBrowser",
        operator_name: "AZ Browser",
        client_of: "aznet",
        products_merged: false,
        pairing: "order and token only",
        softwares_frozen: true,
        l0_unbroken: true,
        cap7_only: true,
        cap7_public_icann: false,
        icann_registration_by_this_code: false,
        resolves_to_hub_on_cap7: false,
        aznet_http_resolve: false,
        resolver: "absent",
        pair_status: "unknown",
        wrote: false,
        pair_token_echoed: false,
        worker_dials_local_node: false,
        hosts_payloads: false,
      },
      version: VERSION,
      spec: SPEC,
      identity: IDENTITY,
      author: IDENTITY,
      ops: OPS,
      door: "fraggate",
      slug: "azbrowser",
      agent_path: FRAGGATE_CALL,
      mcp: FRAGGATE_MCP,
      runtime: RUNTIME,
      kernel: FRAGGATE,
      host: HOST,
      sigil: SIGIL,
      azmail: AZMAIL,
      kv_increment: false,
      stored: false,
      chromium: false,
      mesh_browser: {
        spec: MESH_SPEC,
        aziel_tld_icann: false,
        regular_browsers_resolve_aziel: false,
        keys_leave_node: false,
        paired_with: "aznet",
        merged_with_aznet: false,
        qnm: "http://127.0.0.1:8891",
        aznet_resolver: null,
        aznet_http_resolve: false,
        loopback_resolve_route: false,
        softwares_frozen: true,
        cap7_public_icann: false,
        icann_registration_by_this_code: false,
        resolves_to_hub_on_cap7: false,
        scripts_executed: false,
        tracker_detection: false,
        qnsd_public_proxy: false,
        worker_dials_local_node: false,
        scanner: "absent",
        network_wide_cutoff: false,
        security_model: MESH_SECURITY_MODEL,
        loopback_isolation: false,
        phoenix: "local-wait-reseal",
        public_hostname_resurrection: false,
        island_mode: !!session.island_mode,
        name_min_age_seconds: NAME_MIN_AGE_SECONDS,
        name_min_witnesses: NAME_MIN_WITNESSES,
        reserved_slots: 4,
        user_slots: 3,
        design_mode: "local-only-refused-here",
        themes: ["night", "day", "aziel"],
      },
      lamb_lens: lensStatus(),
      session_id: session.id,
      limitation: LIMITATION,
      mesh: {
        path: "/v1/mesh",
        enabled_default: false,
        spec: "QNM-BUILD-1.0",
        qns_cd_spec: "QNS-CD-1.0",
        qns_cd: {
          spec: "QNS-CD-1.0",
          title: "photon QNS1 packet transfer",
          kind: "cross-map",
          local_qnsd: "https://github.com/AzielEliab/qnm-node",
          qnsd_public_proxy: false,
          runtime: "https://github.com/AzielEliab/aziel-runtime",
          designs: "https://github.com/AzielEliab/aziel-runtime/tree/main/docs/designs",
          pair_custody: "azinterface",
          softwares_tab: false,
          node_gate: false,
          default_off: true,
          author: IDENTITY,
          identity: IDENTITY,
        },
        rollup: "live|locked|isolated",
        node_gate: false,
        auto_heal: false,
        anonymity_network: false,
        identity: IDENTITY,
        catalog_mcp: FRAGGATE_MCP,
        fraggate_slug: "mesh",
        note: "PROXY to aziel-runtime /v1/mesh/*. Default OFF. Not a local op. QNS-CD-1.0 cross-map only — no public qnsd proxy.",
      },
      display: displayOf("AZBrowser health", "Phase 1 research shell. Dual surface.", [["version", VERSION], ["ops", OPS.length]]),
    };
  }

  if (name === "navigate") {
    const url = String((payload && (payload.url || payload.q)) || "").trim();
    if (!url) return { ok: false, error: "url required", limitation: LIMITATION, session_id: session.id };
    const blocked = await refuse(url);
    if (blocked) return blocked;
    if (payload && Array.isArray(payload.ledger)) setMeshLedger(payload.ledger);
    if (url.startsWith("azbrowser://search")) {
      const asked = new URL(url).searchParams.get("q") || "";
      return dispatch("ethical_search", { q: asked, fetch_corpus: payload && payload.fetch_corpus === true, session_id: session.id }, session.id);
    }
    const classified = classifyDestination(url);
    if (classified.plane === "cap7" || classified.plane === "cite") return finishSidenet(session, classified);
    if (classified.plane === "mesh") {
      const pair = prepair(payload);
      if (pair.blocked) return finishPair(session, pair, classified);
      return finishMesh(session, classified, payload);
    }
    if (classified.plane === "local") return finishLocal(session, classified, payload);
    if (classified.suggest_search) return dispatch("ethical_search", { q: url, session_id: session.id }, session.id);
    const safe = sanitizeUrl(url);
    if (safe.suggest_search) return dispatch("ethical_search", { q: url, session_id: session.id }, session.id);
    const preview = await previewUrl(url, !!(payload && payload.fetch));
    if (!preview.ok && preview.code === "ETHICS_REFUSE") {
      preview.receipt = await appendReceipt(session, "ethics_refuse", { url });
      preview.session_id = session.id;
      preview.display = displayOf("Navigate refused", "Ethics gate.", [["url", url]]);
      return preview;
    }
    const tab = pushTab(session, preview.url || url, preview.title || url, "preview");
    const rec = await appendReceipt(session, "navigate", { url: preview.url || url, ok: preview.ok, hash: preview.content_hash || "", plane: "dns" });
    preview.plane = "dns";
    preview.layer = "L0";
    preview.l0 = true;
    preview.dns = true;
    preview.tls = "standard";
    preview.icann = true;
    preview.tab = tab;
    preview.receipt = rec;
    preview.session_id = session.id;
    preview.limitation = LIMITATION;
    preview.display = displayOf(preview.title || "Preview", "Sandbox preview (not Chromium).", [["url", preview.url], ["receipt", rec.hash.slice(0, 16)], ["ok", preview.ok]]);
    return preview;
  }

  if (name === "reload") {
    const tab = current(session);
    const url = String((payload && payload.url) || tab.url || "");
    if (url.startsWith("azbrowser://newtab")) {
      const rec = await appendReceipt(session, "reload", { url });
      return { ok: true, action: "reload", tab, receipt: rec, session_id: session.id, display: displayOf("Reload", "Home shell reloaded.", [["receipt", rec.hash.slice(0, 16)]]) };
    }
    return dispatch("navigate", { url, fetch: payload && payload.fetch, operator_override: payload && payload.operator_override === true, session_id: session.id }, session.id);
  }

  if (name === "back" || name === "forward") {
    const tab = current(session);
    let ok = true;
    let error = "";
    if (name === "back") {
      if (tab.index <= 0) {
        ok = false;
        error = "no_back";
      } else {
        tab.index -= 1;
        tab.url = tab.history[tab.index];
      }
    } else if (tab.index >= tab.history.length - 1) {
      ok = false;
      error = "no_forward";
    } else {
      tab.index += 1;
      tab.url = tab.history[tab.index];
    }
    const rec = await appendReceipt(session, name, { ok, url: tab.url });
    return { ok, error: error || undefined, tab, receipt: rec, session_id: session.id, display: displayOf(name, "Tab history.", [["ok", ok], ["receipt", rec.hash.slice(0, 16)]]) };
  }

  if (name === "home") {
    const asked = String((payload && (payload.url || payload.name || payload.q)) || "").trim();
    if (asked && (asked.toLowerCase().includes(".aziel") || asked.toLowerCase().startsWith("aziel:"))) {
      return dispatch("navigate", { ...payload, url: asked }, session.id);
    }
    pushTab(session, "azbrowser://newtab", "Home", "newtab");
    const rec = await appendReceipt(session, "home", { url: "azbrowser://newtab" });
    return {
      ok: true,
      action: "home",
      sigil: SIGIL,
      tab: current(session),
      receipt: rec,
      session_id: session.id,
      ...securityStamp(""),
      display: displayOf("Home", "Home panel.", [["sigil", SIGIL], ["receipt", rec.hash.slice(0, 16)]]),
      limitation: LIMITATION,
    };
  }

  if (name === "tab_new") {
    const tab = newTab((payload && payload.title) || "New Tab");
    session.tabs[tab.id] = tab;
    session.active = tab.id;
    const rec = await appendReceipt(session, "tab_new", { tab_id: tab.id });
    return { ok: true, tab, active: session.active, receipt: rec, session_id: session.id, display: displayOf("New tab", "Isolated tab UX.", [["id", tab.id], ["receipt", rec.hash.slice(0, 16)]]) };
  }

  if (name === "tab_close") {
    const tabId = (payload && payload.tab_id) || session.active;
    const ids = Object.keys(session.tabs);
    let ok = true;
    let error;
    if (!session.tabs[tabId]) {
      ok = false;
      error = "unknown_tab";
    } else if (ids.length === 1) {
      ok = false;
      error = "last_tab";
    } else {
      delete session.tabs[tabId];
      if (session.active === tabId) session.active = Object.keys(session.tabs)[0];
    }
    const rec = await appendReceipt(session, "tab_close", { ok });
    return { ok, error, active: session.active, tabs: Object.values(session.tabs), receipt: rec, session_id: session.id, display: displayOf("Close tab", "Tab closed or refused.", [["ok", ok], ["receipt", rec.hash.slice(0, 16)]]) };
  }

  if (name === "tab_switch") {
    const tabId = (payload && payload.tab_id) || "";
    const ok = !!session.tabs[tabId];
    if (ok) session.active = tabId;
    const rec = await appendReceipt(session, "tab_switch", { ok, tab_id: tabId });
    return { ok, error: ok ? undefined : "unknown_tab", tab: session.tabs[session.active], active: session.active, receipt: rec, session_id: session.id, display: displayOf("Switch tab", "Active tab changed.", [["ok", ok], ["receipt", rec.hash.slice(0, 16)]]) };
  }

  if (name === "tab_list") {
    const tabs = Object.values(session.tabs);
    const rec = await appendReceipt(session, "tab_list", { count: tabs.length });
    return { ok: true, active: session.active, tabs, receipt: rec, session_id: session.id, display: displayOf("Tabs", tabs.length + " open.", [["active", session.active], ["receipt", rec.hash.slice(0, 16)]]) };
  }

  if (name === "ethical_search") {
    const q = String((payload && (payload.q || payload.query || payload.url)) || "").trim();
    if (!q) return { ok: false, error: "q required", limitation: LIMITATION, session_id: session.id };
    const blocked = await refuse(q);
    if (blocked) return blocked;
    let corpus = Array.isArray(payload && payload.corpus) ? payload.corpus : null;
    let corpusStatus = null;
    if (!corpus && payload && payload.fetch_corpus === true) {
      const fetched = await fetchCorpus(q);
      corpus = fetched.records || [];
      corpusStatus = { asked: true, ok: !!fetched.ok, error: fetched.error || "" };
    }
    const out = ethicalSearch(q, (payload && payload.limit) || 8, {
      records: meshRecords(),
      receipts: session.receipts,
      airlocks: session.airlocks || [],
      corpus,
      corpus_status: corpusStatus,
      handle: String((payload && payload.handle) || ""),
    });
    const rec = await appendReceipt(session, "ethical_search", { q, ok: out.ok, n: (out.results || []).length });
    out.receipt = rec;
    out.session_id = session.id;
    out.limitation = LIMITATION;
    if (out.ok) out.tab = pushTab(session, "azbrowser://search?q=" + encodeURIComponent(q), (q || "AZ Search").slice(0, 48), "search");
    out.display = displayOf("AZ Search", out.label || "AZ Search.", [["query", q], ["results", (out.results || []).length], ["receipt", rec.hash.slice(0, 16)], ["sidenet", "AZNet"]]);
    return out;
  }

  if (name === "airlock") {
    const url = String((payload && payload.url) || "");
    const content = payload && payload.content;
    const filename = String((payload && payload.filename) || "");
    const blocked = await refuse([url, filename, String(content || "").slice(0, 200)].join(" "));
    if (blocked) return blocked;
    const out = await runAirlock({ url, content, filename, fetchLive: !!(payload && payload.fetch) });
    session.airlocks = session.airlocks || [];
    session.airlocks.push({ url, filename, verdict: String((out.scan || {}).verdict || ""), hash: String(out.content_hash || ""), ok: out.ok });
    session.airlocks = session.airlocks.slice(-32);
    const rec = await appendReceipt(session, "airlock", { url, ok: out.ok, hash: out.content_hash || "", verdict: (out.scan || {}).verdict });
    out.receipt = rec;
    out.session_id = session.id;
    out.limitation = LIMITATION;
    const hashes = (out.stages || []).map((s) => String(s.hash || "").slice(0, 12));
    out.display = displayOf("Airlock", "download → scan → scrub → verify → vault", [["ok", out.ok], ["stages", hashes.join(" ")], ["receipt", rec.hash.slice(0, 16)]]);
    return out;
  }

  if (name === "airlock_status") {
    const rec = await appendReceipt(session, "airlock_status", { pipeline: STAGES });
    return { ok: true, pipeline: STAGES, receipt: rec, session_id: session.id, display: displayOf("Airlock status", "Five stages.", [["pipeline", STAGES.join(" → ")]]), limitation: LIMITATION };
  }

  if (name === "receipt") {
    const rec = await appendReceipt(session, String((payload && payload.action) || "note"), (payload && payload.payload) || { note: (payload && payload.note) || "manual" });
    return { ok: true, receipt: rec, session_id: session.id, display: displayOf("Receipt", "Appended.", [["hash", rec.hash]]), limitation: LIMITATION };
  }

  if (name === "receipts") {
    const limit = Math.max(1, Math.min((payload && payload.limit) || 64, 64));
    const rows = session.receipts.slice(-limit);
    return { ok: true, count: session.receipts.length, tip: session.receipts.length ? session.receipts[session.receipts.length - 1].hash : ZERO, receipts: rows, session_id: session.id, display: displayOf("Receipts", session.receipts.length + " append-only.", [["tip", (session.receipts.length ? session.receipts[session.receipts.length - 1].hash : ZERO).slice(0, 16)]]), limitation: LIMITATION };
  }

  if (name === "receipt_verify") {
    let prev = ZERO;
    let ok = true;
    let broken_at = null;
    for (let i = 0; i < session.receipts.length; i++) {
      const row = session.receipts[i];
      const expected = await sha256Hex(`${i + 1}|${prev}|${row.action}|${row.payload_hash}|${row.ts}`);
      if (row.seq !== i + 1 || row.prev !== prev || row.hash !== expected) {
        ok = false;
        broken_at = i + 1;
        break;
      }
      prev = row.hash;
    }
    return { ok, broken_at, count: session.receipts.length, tip: prev, session_id: session.id, display: displayOf("Verify receipts", "Chain walk.", [["ok", ok], ["count", session.receipts.length]]), limitation: LIMITATION };
  }

  if (name === "scrub") {
    const out = scrubHtml(String((payload && (payload.html || payload.text)) || ""));
    const rec = await appendReceipt(session, "scrub", { kinds: out.stripped_kinds });
    return { ok: true, ...out, receipt: rec, session_id: session.id, limitation: LIMITATION, display: displayOf("Scrub", "Scripts/embeds stripped.", [["kinds", (out.stripped_kinds || []).join(",")]]) };
  }

  if (name === "resolve") {
    const handle = String((payload && payload.handle) || "").trim().toLowerCase();
    const raw = String((payload && (payload.name || payload.url || payload.q)) || "").trim();
    const query = raw || (handle ? handle + ".aziel" : "");
    if (payload && Array.isArray(payload.ledger)) setMeshLedger(payload.ledger);
    const classified = classifyDestination(query);
    let out;
    if (classified.plane === "mesh") {
      const pair = prepair(payload);
      if (pair.blocked) return finishPair(session, pair, classified);
    }
    if (classified.plane === "cap7" || classified.plane === "cite") out = answerSidenet(classified);
    else if (classified.plane === "mesh") out = noteNodePath(session, await openMesh(classified, meshGuard(session, payload)), classified, payload);
    else if (classified.plane === "dns") out = { ok: true, action: "resolve", plane: "dns", url: classified.url, host: classified.host, dns: true, tls: "standard", icann: true, allowlisted: false, note: classified.note || "Normal DNS and standard TLS.", regular_browsers_resolve_aziel: false };
    else if (classified.plane === "local") out = { ok: true, action: "resolve", plane: "local", spec: MESH_SPEC, origin: classified.origin, slug: classified.slug, source: classified.source, url: classified.url };
    else out = { ok: false, action: "resolve", error: classified.error || "not_a_url", suggest_search: classified.suggest_search };
    if (out.hash_ok && out.owner_handle) session.hash_matches[out.owner_handle] = (session.hash_matches[out.owner_handle] || 0) + 1;
    if (out.name_status !== "PENDING" && out.action !== "airlock_hold") out.action = out.action || "resolve";
    let resolveAction = "gate_refuse";
    if (out.name_status === "PENDING") resolveAction = "name_pending";
    else if (out.quarantine && out.ok) resolveAction = "airlock_hold";
    else if (out.ok) resolveAction = "resolve";
    const rec = await appendReceipt(session, resolveAction, { ok: !!out.ok, plane: out.plane || "", reason: out.reason || "", name: out.name || out.url || "", handle: out.owner_handle || handle, keys_leave_node: false, network_wide: false });
    out.receipt = rec;
    out.session_id = session.id;
    out.limitation = LIMITATION;
    if (out.name_status === "PENDING") out.display = displayOf("Pending", "Pending name " + out.name + ". Not a verified site.", [["name", out.name], ["status", "PENDING"]]);
    else if (out.ok && out.quarantine) out.display = displayOf("Quarantine", "Verified owner handle " + out.owner_handle + ". Scanner absent. Bytes not promoted and not run.", [["handle", out.owner_handle], ["scanner", "absent"]]);
    else if (out.ok && out.owner_handle) out.display = displayOf("Owner " + out.owner_handle, "Resolved " + out.name + ". Verified owner handle " + out.owner_handle + ".", [["handle", out.owner_handle], ["receipt", rec.hash.slice(0, 16)]]);
    else if (out.code === "FG-GATE-REFUSE") out.display = displayOf("Blocked", "FG-GATE-REFUSE — " + out.reason, [["code", "FG-GATE-REFUSE"], ["reason", out.reason]]);
    else if (out.plane === "cap7" || out.plane === "cite") out.display = displayOf(out.title || "AZNet", out.summary || out.note || "", (out.fields || []).concat([["receipt", rec.hash.slice(0, 16)]]));
    else out.display = displayOf("Resolve", out.note || "Resolved.", [["plane", out.plane], ["url", out.url || ""], ["receipt", rec.hash.slice(0, 16)]]);
    return out;
  }

  if (name === "capability_grant") {
    if (!session.grants) session.grants = [];
    if (grantPayloadHasSecret(payload)) {
      const rec = await appendReceipt(session, "capability_grant", { ok: false, reason: "keys_must_stay_on_node", keys_leave_node: false, node_signature: null });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "keys_must_stay_on_node", receipt: rec, keys_leave_node: false, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — keys_must_stay_on_node", [["reason", "keys_must_stay_on_node"]]) };
    }
    const origin = originOf((payload && payload.origin) || "");
    const capability = String((payload && (payload.capability || payload.kind)) || "").toLowerCase();
    const resource = String((payload && (payload.resource || payload.target)) || "");
    const kind = { network: "network", net: "network", fetch: "fetch", cross_origin: "fetch", storage: "storage", file: "file" }[capability];
    if (!kind || !origin || forbiddenGrantText(resource)) {
      const rec = await appendReceipt(session, "capability_grant", { ok: false, reason: "bad_grant" });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "bad_grant", receipt: rec, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — bad_grant", [["reason", "bad_grant"]]) };
    }
    if (!authorizer) {
      const rec = await appendReceipt(session, "capability_grant", { ok: false, reason: "authorizer_unconfigured", origin, capability: kind, resource, keys_leave_node: false, node_signature: null });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "authorizer_unconfigured", receipt: rec, keys_leave_node: false, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — authorizer_unconfigured", [["reason", "authorizer_unconfigured"]]) };
    }
    const supplied = String((payload && payload.authorizer) || "").trim();
    const claimed = supplied ? parseAuthorizerId(supplied) : authorizer.id;
    const presented = String((payload && payload.authorizer_mac) || "").trim().toLowerCase();
    const expiresRaw = payload ? payload.expires : undefined;
    let expires = null;
    if (!(expiresRaw == null || expiresRaw === "")) {
      if (typeof expiresRaw === "string") {
        const parsed = parseExpiresToken(expiresRaw);
        expires = parsed == null ? "bad" : parsed;
      } else if (typeof expiresRaw === "number" && Number.isInteger(expiresRaw) && expiresRaw >= 0 && expiresRaw <= 4000000000) {
        expires = expiresRaw;
      } else {
        expires = "bad";
      }
    }
    if (expires === "bad") {
      const rec = await appendReceipt(session, "capability_grant", { ok: false, reason: "bad_grant", origin, capability: kind, resource });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "bad_grant", receipt: rec, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — bad_grant", [["reason", "bad_grant"]]) };
    }
    const allowAll = payload && payload.allow_all === true;
    const extra = {};
    if (allowAll) extra.allow_all = true;
    if (expires != null) extra.expires = expires;
    const macOk = claimed === authorizer.id && await authorizerMacMatches(authorizer.key, authorizer.id, origin, kind, resource, presented, extra);
    if (!macOk) {
      const rec = await appendReceipt(session, "capability_grant", { ok: false, reason: "unverified_authorizer", origin, capability: kind, resource, authorizer: claimed, keys_leave_node: false, node_signature: null });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "unverified_authorizer", receipt: rec, keys_leave_node: false, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — unverified_authorizer", [["reason", "unverified_authorizer"]]) };
    }
    if (expires != null && expires <= Math.floor(Date.now() / 1000)) {
      const rec = await appendReceipt(session, "capability_grant", { ok: false, reason: "grant_expired", origin, capability: kind, resource, authorizer: claimed, expires, keys_leave_node: false, node_signature: null });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "grant_expired", receipt: rec, keys_leave_node: false, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — grant_expired", [["reason", "grant_expired"]]) };
    }
    const recorded = {
      origin,
      capability: kind,
      resource,
      authorizer: authorizer.id,
      authorizer_verified: true,
      authorizer_mac: presented,
      keys_leave_node: false,
      node_signature: null,
      note: "AZ Browser verified the authorizer for this grant. The hash chain records it. The handle key stays on the local node.",
    };
    if (allowAll) recorded.allow_all = true;
    if (expires != null) recorded.expires = expires;
    const rec = await appendReceipt(session, "capability_grant", recorded);
    session.grants.push({ origin, capability: kind, resource, authorizer: authorizer.id, authorizer_mac: presented, allow_all: allowAll, expires, receipt: rec });
    return {
      ok: true,
      grant: { origin, capability: kind, resource, authorizer: authorizer.id },
      authorizer_verified: true,
      receipt: rec,
      keys_leave_node: false,
      revocation: "none",
      expires: expires == null ? null : expires,
      limit: REPLAY_LIMIT,
      session_id: session.id,
      limitation: LIMITATION,
      display: displayOf("Capability grant", "AZ Browser verified the authorizer and recorded the grant. The handle key stays on the local node.", [["capability", kind], ["authorizer", authorizer.id], ["receipt", rec.hash.slice(0, 16)]]),
    };
  }

  if (name === "capability_check") {
    if (!session.grants) session.grants = [];
    const decision = await capabilityDecision(session.grants, (payload && payload.origin) || "", (payload && (payload.kind || payload.capability)) || "", (payload && (payload.target || payload.resource)) || "", authorizer);
    if (!decision.ok) {
      const rec = await appendReceipt(session, "capability_check", { ok: false, code: "FG-GATE-REFUSE", reason: decision.reason, origin: decision.origin || "", kind: decision.kind || "", target: decision.target || "" });
      return { ...decision, allowed: false, receipt: rec, keys_leave_node: false, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — " + decision.reason, [["code", "FG-GATE-REFUSE"], ["reason", decision.reason]]) };
    }
    if (decision.grant) {
      const rec = await appendReceipt(session, "capability_check", { ok: true, origin: decision.origin, kind: decision.kind, target: decision.target, grant: decision.grant.receipt.hash });
      return { ok: true, allowed: true, origin: decision.origin, kind: decision.kind, target: decision.target, path_check: decision.path_check, path_check_note: decision.path_check_note, receipt: decision.grant.receipt, check_receipt: rec, keys_leave_node: false, session_id: session.id, limitation: LIMITATION, display: displayOf("Capability allowed", "Request allowed under a receipted grant.", [["kind", decision.kind], ["receipt", decision.grant.receipt.hash.slice(0, 16)]]) };
    }
    const rec = await appendReceipt(session, "capability_check", { ok: true, origin: decision.origin, kind: decision.kind, default: "own-origin" });
    return { ...decision, receipt: rec, keys_leave_node: false, session_id: session.id, limitation: LIMITATION, display: displayOf("Capability allowed", "Own-origin request allowed.", [["kind", decision.kind], ["receipt", rec.hash.slice(0, 16)]]) };
  }

  if (name === "peer_block" || name === "peer_unblock") {
    const handle = String((payload && payload.handle) || "").trim().toLowerCase();
    const handleOk = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(handle);
    if (!handleOk) {
      const rec = await appendReceipt(session, name, { ok: false, reason: "bad_handle", network_wide: false });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "bad_handle", network_wide: false, receipt: rec, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — bad_handle", [["reason", "bad_handle"]]) };
    }
    if (name === "peer_block") {
      if (!session.blocked_peers.includes(handle)) session.blocked_peers.push(handle);
    } else {
      session.blocked_peers = session.blocked_peers.filter((item) => item !== handle);
    }
    const rec = await appendReceipt(session, name, { handle, scope: "this-node", network_wide: false });
    const blockedNow = session.blocked_peers.includes(handle);
    return {
      ok: true,
      handle,
      peer_blocked: blockedNow,
      scope: "this-node",
      network_wide: false,
      island_mode: !!session.island_mode,
      receipt: rec,
      session_id: session.id,
      limitation: LIMITATION,
      note: blockedNow ? "This handle is blocked on this node only. There is no network-wide cutoff." : "This handle can be opened on this node again.",
      display: displayOf(blockedNow ? "Peer blocked" : "Peer unblocked", handle + (blockedNow ? " is blocked on this node only." : " can be opened on this node again."), [["handle", handle], ["scope", "this-node"], ["receipt", rec.hash.slice(0, 16)]]),
    };
  }

  if (name === "island_mode") {
    const enabled = payload && payload.enabled;
    if (typeof enabled !== "boolean") {
      const rec = await appendReceipt(session, "island_mode", { ok: false, reason: "bad_island", network_wide: false });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "bad_island", network_wide: false, receipt: rec, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — bad_island", [["reason", "bad_island"]]) };
    }
    session.island_mode = enabled;
    const rec = await appendReceipt(session, "island_mode", { enabled, scope: "this-node", network_wide: false });
    const summary = enabled ? "This node left the mesh. Local apps and normal DNS still run." : "This node rejoined. Earlier receipts were not rewritten.";
    return { ok: true, island_mode: enabled, local_runtime: true, scope: "this-node", network_wide: false, receipt: rec, session_id: session.id, limitation: LIMITATION, note: summary + " No other node was cut off.", display: displayOf("Island mode", summary, [["enabled", enabled], ["receipt", rec.hash.slice(0, 16)]]) };
  }

  if (name === "trust") {
    const handle = String((payload && payload.handle) || "").trim().toLowerCase();
    const handleOk = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(handle);
    if (!handleOk) {
      const rec = await appendReceipt(session, "trust", { ok: false, reason: "bad_handle" });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "bad_handle", receipt: rec, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — bad_handle", [["reason", "bad_handle"]]) };
    }
    if (payload && Array.isArray(payload.ledger)) setMeshLedger(payload.ledger);
    await refreshMeshIndex();
    const record = lookupRecord(handle + ".aziel", "") || lookupRecord("", handle);
    const out = await localTrust({
      handle,
      record,
      equivocating: meshEquivocating(handle),
      hashMatches: session.hash_matches[handle] || 0,
      peerBlocked: (session.blocked_peers || []).includes(handle),
      islandMode: !!session.island_mode,
    });
    const rec = await appendReceipt(session, "trust", { handle, local_only: true, public_ranking: false, equivocating: out.equivocating, hash_matches: out.hash_matches });
    out.receipt = rec;
    out.session_id = session.id;
    out.limitation = LIMITATION;
    out.display = displayOf("Local trust", "Local trust for " + handle + ". Chain age, witnessed heartbeats, hash matches, vouches, equivocation.", [["handle", handle], ["name_status", out.name_status], ["heartbeats_witnessed", out.heartbeats_witnessed], ["hash_matches", out.hash_matches], ["equivocating", out.equivocating]]);
    return out;
  }

  if (name === "slots") {
    const handle = String((payload && payload.handle) || "").trim().toLowerCase();
    const handleOk = !handle || /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(handle);
    if (!handleOk) {
      const rec = await appendReceipt(session, "slots", { ok: false, reason: "bad_handle" });
      return { ok: false, code: "FG-GATE-REFUSE", reason: "bad_handle", receipt: rec, session_id: session.id, limitation: LIMITATION, display: displayOf("Blocked", "FG-GATE-REFUSE — bad_handle", [["reason", "bad_handle"]]) };
    }
    if (payload && Array.isArray(payload.ledger)) setMeshLedger(payload.ledger);
    await refreshMeshIndex();
    const out = slotsFor(meshRecords(), handle);
    const rec = await appendReceipt(session, "slots", { handle, reserved: 4, user: 3, miragegrid_changed: false });
    out.receipt = rec;
    out.session_id = session.id;
    out.limitation = LIMITATION;
    out.display = displayOf("Domain slots", "Four reserved hub mirrors and three user slots. MirageGrid factory names are unchanged.", [["handle", handle || "unset"], ["automatic", out.automatic_name || "unset"]]);
    return out;
  }

  if (name === "design_mode") {
    const rec = await appendReceipt(session, "design_mode", { ok: false, reason: "design_mode_local_only", remote: true });
    return {
      ok: false,
      code: "FG-GATE-REFUSE",
      reason: "design_mode_local_only",
      policy_page: true,
      html: designRemotePage(),
      scripts_executed: false,
      executed: false,
      plane: "local",
      keys_leave_node: false,
      publish: false,
      receipt: rec,
      session_id: session.id,
      limitation: LIMITATION,
      note: "Design mode is refused off the hosting node. Nothing was published.",
      display: displayOf("Blocked", "FG-GATE-REFUSE — design_mode_local_only", [["reason", "design_mode_local_only"]]),
    };
  }

  if (name === "local_app") {
    const slug = String((payload && (payload.slug || payload.app)) || "app");
    const source = String((payload && payload.source) || "qnm");
    const classified = classifyDestination("azbrowser://local/" + slug);
    if (["qnm", "fraggate", "azbrowser"].includes(source)) classified.source = source;
    return finishLocal(session, classified, payload || {});
  }

  if (name === "ethics_gate") {
    const q = String((payload && (payload.q || payload.text || payload.url)) || "");
    const ethics = classifyQuery(q);
    const rec = await appendReceipt(session, "ethics_gate", { refuse: ethics.refuse, reasons: ethics.reasons });
    return { ok: true, ethics, receipt: rec, session_id: session.id, display: displayOf("Ethics gate", "Advisory Lamb Lens.", [["refuse", ethics.refuse], ["reasons", ethics.reasons.join(",")]]), limitation: LIMITATION };
  }

  return { ok: false, error: "unhandled", op: name, session_id: session.id };
}

export async function dispatch(op, payload, sessionId) {
  const out = await dispatchInner(op, payload, sessionId);
  if (!out || typeof out !== "object") return out;
  if (out.code === "ETHICS_REFUSE") {
    const reasons = out.ethics && out.ethics.reasons ? out.ethics.reasons : [];
    const clarity = ethicsClarity(reasons);
    out.clarity = clarity;
    out.display = displayOf("Refused", clarity.plain, [["code", "ETHICS_REFUSE"], ["next", clarity.next]]);
    return out;
  }
  if (out.code === "FG-GATE-REFUSE") {
    const clarity = out.clarity || clarify(out.reason || "");
    out.clarity = clarity;
    const summary = out.display && out.display.summary ? String(out.display.summary) : "";
    const title = out.display && out.display.title ? String(out.display.title) : "";
    if (!out.display || title === "Blocked" || summary.includes("FG-GATE-REFUSE")) {
      out.display = displayOf("Blocked", clarity.plain, [["code", "FG-GATE-REFUSE"], ["reason", out.reason || ""], ["next", clarity.next]]);
    }
  }
  return stampRefusal(out);
}

export const SKILL_MD = `---
name: AZBrowser
description: >-
  Use when researching through AZBrowser — navigate preview,
  Lamb Lens ethical search, receipted airlock, tabs. Phase 1 research
  shell, not a Chromium replacement. Author Aziel Eliab.
---

# AZBrowser

Secure research browser / hardened investigation platform (Phase 1).
Lamb Lens is AZBrowser ethical search. AZNet is a separate product/engine;
pairing is order/token only — not a shared Phase-1 UI
(https://github.com/AzielEliab/aznet).

Author: **Aziel Eliab** only.

**THIS IS:** browser-chrome UX + controlled fetch/proxy preview +
receipted airlock (\`download → scan → scrub → verify → vault\`) +
Lamb Lens ethical search + append-only integrity receipts.

**THIS IS NOT:** Chromium, Firefox, Safari, or Edge. Not AZ-OS, Lumen,
AZInterface, or AZNet. Not an AZNet protocol implementation. AZMail is a
**sibling** (https://github.com/AzielEliab/azmail). AZNet is a
**sibling** (https://github.com/AzielEliab/aznet) — pairing order/token only.

Always send \`User-Agent: Mozilla/5.0\`.

**Agent path is FragGate only.** MCP / agents call aziel-runtime — not a
separate browser MCP brand.

\`POST https://aziel-runtime.vibelock.workers.dev/v1/fraggate/call\`
body \`{"slug":"azbrowser","op":"<op>","payload":{}}\`

Same door as MCP \`fraggate_call\` (\`slug=azbrowser\`). Kernel:
https://github.com/AzielEliab/fraggate. Catalog listing lands in a
sibling aziel-runtime PR. Human chrome uses this Worker \`/v1/{op}\`
(single-segment local ops only). \`/v1/fraggate/*\`, \`/v1/runtime/*\`,
and \`/v1/mesh/*\` PROXY to aziel-runtime. \`GET|POST /mcp\` here is a
pointer, not a second MCP. Catalog MCP \`mesh_*\` + FragGate \`slug=mesh\`.
Suite mesh default OFF. QNM-BUILD-1.0 live\\|locked\\|isolated. QNS-CD-1.0
photon QNS1 packet transfer is local qnm-node (https://github.com/AzielEliab/qnm-node);
runtime cites live in aziel-runtime. Hub cite / Worker mesh cross-map only —
not a Softwares-tab product. No public qnsd proxy. No Node
Gate. No auto-heal. Not anonymity.

**Human UI stays on this Worker.** AI path is FragGate + this OpenAPI.

## Ops (UI action = MCP / FragGate op)

| UI chrome | op |
|-----------|-----|
| Address Go / preview | \`navigate\` / \`preview\` |
| AZ Search | \`ethical_search\` / \`lamb_lens\` / \`lamb_lens_search\` / \`search\` / \`az_search\` |
| Back / Forward / Reload | \`back\` \`forward\` \`reload\` |
| Home | \`home\` |
| New / close / switch tab | \`tab_new\` \`tab_close\` \`tab_switch\` \`tab_list\` |
| Airlock panel | \`airlock\` \`airlock_status\` |
| Receipts list | \`receipts\` \`receipt\` \`receipt_verify\` |
| Ethics gate | \`ethics_gate\` |
| HTML scrub | \`scrub\` |
| Liveness / skill | \`health\` \`skill\` |
| Mesh resolve | \`resolve\` |
| Capability grant / check | \`capability_grant\` \`capability_check\` |
| Local app tab | \`local_app\` |
| Peer block / unblock | \`peer_block\` \`peer_unblock\` |
| Island mode | \`island_mode\` |
| Local trust | \`trust\` |
| Domain slots | \`slots\` |
| Design mode | \`design_mode\` |

No receipt = no action. Every mutating op appends a hash-chained receipt.

Works with ChatGPT (GPT Actions / OpenAI), Grok (xAI), Venice, Claude
(Anthropic), Cursor (MCP), Glama (MCP), Perplexity, Microsoft Copilot /
Bing, Google Gemini / Vertex, Mistral, Meta AI, Apple Intelligence
surfaces, Amazon Q tooling, DuckAssist, You.com, Cohere, and other
MCP/OpenAPI-capable assistants — **through FragGate only**.

Agents display \`display.title\`, \`display.summary\`, and
\`display.fields\` in chat, then take the next input. No technical MCP
UI is required for the human.

## How to call

\`\`\`bash
curl -s -A 'Mozilla/5.0' -X POST https://aziel-runtime.vibelock.workers.dev/v1/fraggate/call \\
  -H 'content-type: application/json' \\
  -d '{"slug":"azbrowser","op":"ethical_search","payload":{"q":"FragGate kernel"}}'
curl -s -A 'Mozilla/5.0' -X POST https://azbrowser-download-tracker.vibelock.workers.dev/v1/navigate \\
  -H 'content-type: application/json' \\
  -d '{"url":"https://www.azieleliab.com/"}'
curl -s -A 'Mozilla/5.0' https://aziel-runtime.vibelock.workers.dev/v1/fraggate/list
curl -s -A 'Mozilla/5.0' -X POST https://azbrowser-download-tracker.vibelock.workers.dev/v1/fraggate/call \\
  -H 'content-type: application/json' \\
  -d '{"slug":"azbrowser","op":"health","payload":{}}'
\`\`\`

AZ Search is the address-bar and new-tab search. It lists local mesh names, slots, Cap-7 names, hub cites, receipts, airlock history, and corpus rows whose returned fields contain the query. It does not invent a hit. It is not a Softwares card. Agents use FragGate slug azbrowser op ethical_search. Lamb Lens order is Service, then Clarity, then Peace. A feature that sacrifices one of the three fails review. Every refusal includes a plain reason and a next step. The sidenet is AZNet. Cap-7 is not an ICANN name. MirageGrid Cap-7 decoys stay separate from the four reserved hub mirrors and three user slots.

Apache-2.0. Forks are welcome and always allowed.
`;
