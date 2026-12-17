# FED-MESH-BROWSER-1.0

**Browser plane for the local-first edge mesh**

Author: Aziel Eliab only
Software: AZBrowser
License: Apache-2.0
Date: September 2026

AZBrowser and AZNet are separate Softwares. This document is the
browser side of the pair. It does not merge AZNet, qnm-node, or
aziel-runtime into this repository.

## What this repository is

AZBrowser is a Phase 1 research-browser shell:

- Python library (`azbrowser/`) and loopback chrome (`azbrowser ui`,
  `127.0.0.1:8878`)
- Cloudflare Worker chrome with the same `/v1/{op}` ops
- Receipted airlock and Lamb Lens ethical search
- In-process tabs

It is not Chromium, Electron, Tauri, Firefox, Safari, or Edge. It does
not ship a browser engine that executes page scripts. Building a full
engine would not make `.aziel` names, handle keys, or local qnm-node
transport exist. Those belong in this shell's navigation plane, which
is what this spec adds.

The Worker does not dial `127.0.0.1` and does not proxy qnsd. Live
peer sockets are the local shell only. The Worker implements the same
name, hash, and capability decisions when a public ledger snapshot is
posted with the op, so the human chrome and the agent ops stay the
same shape.

## Planes

| Input | Plane | Transport |
| --- | --- | --- |
| Other `http`/`https` hosts | L0 public web | normal DNS, standard TLS (`http` is upgraded to `https`, as before) |
| `127.0.0.1:8787` and FragGate `/v1/fraggate/*` | L0 FragGate | loopback app, or the existing proxy to aziel-runtime |
| Any `.az` host that is not Cap-7 | L0 public web | normal DNS, standard TLS |
| `<handle>.aziel`, `https://<name>.aziel/…`, `aziel://<handle>/…` | mesh | local ledger, then qnm-node. Not an ICANN name |
| The seven Cap-7 factory names below | cap7 | AZNet name library when it is installed. Not public DNS |
| The four AZ.* display names | cite | hub HTTPS cite. Not a mesh target. This shell does not register `.az` |
| `azbrowser://local/<slug>`, `127.0.0.1:8891` | local app | loopback only |

`<handle>.aziel` is always a mesh name. A missing ledger row is
`FG-GATE-REFUSE` / `name_not_in_ledger`. It is not sent to DNS.

`.aziel` is not registered with ICANN. Ordinary browsers do not
resolve `.aziel` names. Nothing in this repository registers a TLD.

`.az` is Azerbaijan's country-code domain. It stays on normal DNS
except the seven Cap-7 factory names. That pairing is mesh DNS only.
It is not a public ICANN registration, and `resolves_to_hub` stays
false.

| Host | Ledger name | Cap-7 role |
| --- | --- | --- |
| `azgrid.az` | `azgrid.aziel` | real duplication |
| `azcloak.az` | `azcloak.aziel` | real duplication |
| `azvault.az` | `azvault.aziel` | real duplication |
| `azshift.az` | `azshift.aziel` | real duplication |
| `azbooth.az` | `azbooth.aziel` | false site (cloak) |
| `azflag.az` | `azflag.aziel` | false site (cloak) |
| `azstandby.az` | `azstandby.aziel` | false site (cloak) |

The three cloak names are still Cap-7. They are not sent to public DNS.
A false site is labeled `false_site` and is not presented as a hub.

These four display names are cites. AZNet does not return a mesh target
for them. Internet reach of each one is the hub site. This repository
does not register `.az`.

| Display name | Hub the public web actually uses |
| --- | --- |
| `AZ.AzielEliab.AZ` | `https://www.azieleliab.com/` |
| `AZ.AzielCorpusLibrary.AZ` | `https://www.azielcorpuslibrary.net/` |
| `AZ.Godlock.AZ` | `https://godlock.uk/` |
| `AZ.HeDidntJump.AZ` | `https://www.hedidntjump.com/` |

`AZBROWSER_AZ_ALLOWLIST` may add other hosts to the local hash gate.
Those extras are not Cap-7 and are not an ICANN registration. The
variable does not turn every `.az` name into a mesh name.

## Resolver adapter

AZBrowser does not embed the AZNet protocol. `MeshDirectory` in
`azbrowser/meshledger.py` is the adapter.

Lookup order for `*.aziel`:

1. Records already in the local directory (tests, or
   `AZBROWSER_MESH_LEDGER`, a JSON file of public records).
2. If HTTP transport is on (`AZBROWSER_MESH_HTTP` unset or not `0`):
   `POST http://127.0.0.1:8891/local/resolve` with `{"name","handle"}`.
   AZNet's loopback page does not serve `POST /v1/resolve`. A miss is
   not a resolution. Cap-7 names do not use this ledger; they use
   `aznet.names.resolve` when that package is installed, and otherwise
   the shell says the resolver is absent. The hosted Worker does not
   dial this address.
3. Ordered FED-MESH relay name read. Each base is
   `GET <base>/v1/mesh/relay/name?name=<name>`. A posted `relay`
   snapshot on the op is the same record and skips the list. Dead
   relays are skipped. A name that is not on any live relay is
   `FG-GATE-REFUSE` / `name_not_in_ledger`. The `.aziel` name is a
   query parameter. It is not sent to ICANN DNS.

With `AZBROWSER_MESH_RELAYS` unset, step 3 is one URL: the public
runtime `https://aziel-runtime.vibelock.workers.dev`. That is L0.
`l1_configured` is false and this shell sets `public_l1_live` false.
It does not paint the public Worker L1 live.

With `AZBROWSER_MESH_RELAYS` set, step 3 walks that list in order, then
appends the public runtime when the operator did not already include
it. The public runtime remains the L0 fallback. `aznet_replaces_internet`
stays false. Cap-7 stays off this list.

If the local page hash and the relay target hash disagree, the result
is `FG-GATE-REFUSE` / `hash_mismatch`. Page bytes are not returned.

A hit must be a public record:

```json
{
  "name": "library.aziel",
  "handle": "library",
  "public_key": "<64 hex chars, Ed25519>",
  "signature": "<128 hex chars>",
  "ref": {
    "name": "library.aziel",
    "handle": "library",
    "public_key": "<same 64 hex chars>",
    "object": "<sha256 hex of the page bytes>",
    "engine_digest": "<sha256 hex>",
    "seq": 1,
    "prev": "<64 hex chars>",
    "modules": [{"path": "/app.js", "hash": "<sha256 hex>", "signed": true, "kind": "script"}]
  },
  "connect": {"mode": "direct", "peer": "library", "relay": null},
  "objects": {"<sha256 hex>": "<utf-8 body>"}
}
```

`engine_digest` is SHA-256 of the canonical JSON of `ref` with the
`engine_digest` field removed. Canonical JSON is UTF-8, keys sorted,
separators `,` and `:`. The Ed25519 signature covers the canonical
JSON of the full `ref`, including `engine_digest`. The public key
inside the ref must equal the record's `public_key`.

Handle resolution (`resolve` with `{"handle":"library"}`) looks up
`library.aziel`.

## When the public runtime is unreachable

L0 stays the fallback. Survival for a `.aziel` name is the local ledger,
local qnm-node, and any relays the operator already configured. This
repository does not merge AZNet into AZBrowser. Pairing stays order and
token only. It is not a tunnel. Softwares desk count is unchanged.

```bash
# Local public records. Tried before any relay.
export AZBROWSER_MESH_LEDGER=./ledger.json

# Ordered relay bases. Comma or whitespace. Paths ending in
# /v1/mesh/relay are accepted. A .aziel host in this list is ignored.
# The public runtime is appended when it is not already here.
export AZBROWSER_MESH_RELAYS="http://127.0.0.1:8780/v1/mesh/relay,http://192.168.1.20:8783/v1/mesh/relay"

# Local qnm-node resolve / connect / pull. Default on.
export AZBROWSER_MESH_HTTP=1

azbrowser navigate library.aziel
```

`azbrowser ui` and `azbrowser navigate` use this list. A relay that
times out, refuses the connection, or returns HTTP 500 is skipped.
The next base is tried. The shell does not look the `.aziel` name up
in DNS when every relay is down. `azbrowser doctor` stays a local
check and does not dial the list.

Two loopback relays on one machine match the qnm-node recipe
(`--relays` with more than one URL). Two machines on a LAN use the
peer URL the operator already has for direct connect. This shell does
not punch NAT and does not open public egress for Cap-7.

The hosted Worker reads the same env name (`AZBROWSER_MESH_RELAYS`)
when it is set on that Worker. Unset, it reads the public runtime
only and does not mark L1 live. It still does not dial
`127.0.0.1:8891`. Live qnm-node connect stays on the local shell.

## Connect

After the hash gate passes, the local shell posts:

```json
POST http://127.0.0.1:8891/local/connect
{"handle":"library","mode":"direct","peer":"library","relay":null}
```

`mode` is `direct`, `lan`, or `relay`. When HTTP transport is off, or
the node does not answer, the name can still be shown from the ledger
and `connect.socket` is `false`. That is not a live peer session.
When the node answers `connected: true`, `connect.socket` is `true`
and `connect.via` is `qnm-node`.

Object bytes come from the record's `objects` map. If the hash is
missing and HTTP is on, the shell posts `POST /local/pull` with
`{"name","handle","object"}` and accepts `body` or `body_b64` only.

No private key is sent. If a record or a response contains
`private_key`, `secret`, `seed`, `sk`, or the other secret field names
in `azbrowser/hashgate.py`, the shell refuses `keys_must_stay_on_node`
and does not echo the secret.

## Hash gate

Shown mesh bytes must match the signed ref.

| Condition | `reason` |
| --- | --- |
| Page SHA-256 ≠ `ref.object` | `hash_mismatch` |
| Script `src` or inline script has no `signed: true` module | `unsigned_module` |
| Module bytes ≠ declared hash | `hash_mismatch` |
| `engine_digest` ≠ recomputed digest | `engine_digest_mismatch` |
| Ed25519 verify fails | `bad_handle_signature` |
| Name not in the ledger | `name_not_in_ledger` |
| Object bytes absent | `object_missing` |
| Secret field present | `keys_must_stay_on_node` |

Every one of those returns `code: "FG-GATE-REFUSE"`. The tampered body
is not returned. The address line shows `FG-GATE-REFUSE` and the
reason. Mesh identity is the owner handle, not a certificate authority.

This shell then scrubs the HTML for the preview iframe and does not
execute scripts (`scripts_executed: false`). A later renderer that
does execute modules has to keep this gate in front of execution.

## Capability sandbox

Mesh origins (`aziel://<handle>`) and local apps
(`azbrowser://local/<slug>`) start from default deny:

- outside network
- cross-origin fetch
- storage outside that origin
- local files

Own-origin storage and same-origin fetch are allowed and receipted.
Anything else needs `capability_grant`. AZ Browser accepts that grant
only when an HMAC binds the authorizer id, origin, capability, and
resource, and that HMAC verifies against the configured authorizer key
(`AZBROWSER_GRANT_AUTHORIZER_KEY`, at least 16 bytes, or even-length
hex of at least 32 digits). The authorizer id defaults to `operator`
(`AZBROWSER_GRANT_AUTHORIZER_ID`). A missing key is
`authorizer_unconfigured`. A bad or missing HMAC is
`unverified_authorizer`. `capability_check` verifies the same HMAC
again before it allows the request, so a hash chain alone does not
prove who authorized the grant.

The local shell resolves every file path one segment at a time with
`realpath` against a fixed base. It does not collapse `..` before that
walk, so a symlink followed by `..` cannot hide a path outside the
scope. That resolution happens only when the decision is made: the
path can change before a later use. A hardlink to a file outside the
scope is not detected. The Worker has no filesystem access, so its
file check is lexical only. The decision says so, and the host must
enforce the real path. Both compare on a segment boundary. The target
must equal the scope or begin with the scope plus `/`.

The authority of a URL ends at `/`, `?`, `#`, or `\`, and an empty path
is `/`. The scheme separator is the first `://` only. A later `://` stays
in the path, so `https://h/public/x://../../../secret` scores as `/secret`
and does not match a `/public` grant. Empty segments stay in the path:
`//public` is not `/public`, and the scope check does not delete them to
form an allowed prefix. `.` and `..` are resolved with those segments
kept. Every C0 control and DEL is refused anywhere in the grant or
target text. Python and the Worker use that same set: they also refuse
a leading or trailing edge character, including space, the Unicode
spaces `strip` removes, and U+FEFF, instead of stripping different
characters. A backslash, userinfo, `+` in the path, a broken
percent-escape such as `%zz` or `%c0%ae`, an ideographic dot in the
host, an empty port, and a leading-zero port are refused. An encoded
slash (`%2f`), an encoded backslash (`%5c`), a double-encoded dot or
slash (`%252e`, `%252f`), a percent-encoded C0 control or DEL, and a
dot segment with a `;` parameter (`..;`) are refused. A literal percent
(`50%25`, `%25`, `50%25off`) stays allowed. A second decode that fails
is not treated as a double encoding. Triple-encoded dots and Unicode
look-alike dots and slashes stay literal path text.
The host still ends at `?` or `#`, so `https://files.example?/v1/x`
is path `/`. AZ Browser does not guess a second
reading of those strings. `..` that would climb above the URL root is
refused rather than clamped. A resource of `*` does not match every target.
`allow_all: true` is an explicit opt-in, and it has to be inside the
HMAC. Optional `expires` is a unix second inside the same HMAC; a past
value is `grant_expired`. A decimal such as `2000000000.0` is refused.

Correction 2026-12-17. A path segment that becomes `.`, `..`, or a
dot segment with a `;` parameter after every U+FEFF is removed is
refused. The check covers a literal U+FEFF in the segment and a
percent-encoded BOM (`%EF%BB%BF`), including a BOM that shows up only
after a second decode. While a grant URL segment is scored, Python
and the Worker both keep that character through percent-decoding and
then apply the same removal check, so a decoder that strips a leading
U+FEFF cannot treat the segment as `..` while the grant allows it.
A literal percent (`50%25`, `%25`,
`50%25off`) stays allowed.

A grant HMAC can be presented again. AZ Browser has no revocation list.
A grant with no `expires` does not expire.

The grant is still an append-only
`azbrowser.receipt` (`capability_grant`). The handle key is not the
authorizer key and is not used here: `node_signature` is null and
`keys_leave_node` is false. The grant request cannot supply the
authorizer key. When qnm-node grows a sign-on-node op, the adapter can
attach the returned handle signature without ever receiving the key.

This sandbox is what stops mesh apps from calling trackers or loading
injected third-party ads. It is not a detector and it does not claim
to classify the normal web. This repository does not ship a URL
blocklist. The normal web still uses Lamb Lens (Service, then Clarity,
then Peace) and the existing HTML scrub.

## Local apps

`local_app`, `azbrowser://local/<slug>`, `http://127.0.0.1:8891/…`
(qnm-node), and `http://127.0.0.1:8787/…` (local FragGate) open a tab
with `kind: local-app`. The same capability sandbox applies.
`uploaded` is false. `data_stays_local` is true. The shell does not
upload the body.

## Mesh Security

Mesh security is single-node security-awareness isolation, plus a
phoenix reboot loop. It is not loopback isolation. `127.0.0.1` is the
local app transport for this shell, qnm-node, and local FragGate. A
hash mismatch does not move the browse plane onto that address.

| Event | What this node does |
| --- | --- |
| Hash mismatch | `FG-GATE-REFUSE` / `hash_mismatch`. This node's path for that name is isolated. The tampered body is not shown. |
| Other names and `https` | Stay open. Advisory `https` navigate is unchanged. |
| Phoenix | Local wait, then re-seal when a later record's hash matches. No public hostname resurrection. No controller hunt. No neighbor vote-to-fix. |

AZNet garden verify (`aznet_verify` or `garden`) needs the pair token
and the flag `azbrowser`. The token is not echoed. The pair panel is
shown only when that pair is broken. Relay name read does not require
the pair. Pairing is order and token only. It is not a tunnel.

This section is the browser side of the operator brief dated 2026-09-24.
aziel-runtime `main` (`bba1d3e`) still has no `docs/designs/FED-MESH-1.0.md`
Mesh Security section. The constants below are the brief's example
(`72h`, `K = 2`) so Python and the Worker agree. If the runtime spec
lands with different names or numbers, change `azbrowser/meshguard.py`
and `workers/download-tracker/src/mesh-browser.js` together.

| Constant | Value |
| --- | --- |
| `NAME_MIN_AGE_SECONDS` | `259200` (72 hours) |
| `NAME_MIN_WITNESSES` | `2` |

A name record may add:

```json
{
  "status": "PENDING",
  "claimed_at": "2020-01-01T00:00:00Z",
  "witnesses": [
    {"handle": "relay-a", "public_key": "<64 hex>", "signature": "<128 hex>", "receipt": "<sha256 of the witness message>"}
  ],
  "vouches": [
    {"handle": "elder", "public_key": "<64 hex>", "signature": "<128 hex>"}
  ],
  "heartbeats": [{"handle": "relay-a"}]
}
```

The witness message is the canonical JSON of `claimed_at`,
`engine_digest`, `handle`, `name`, `object`, `seq`, and `witness`.
A vouch message is the canonical JSON of `handle` (the owner) and
`vouch` (the vouching handle). Witnesses must be handles other than
the owner. The browser does not invent witnesses.

| State | What the address line does |
| --- | --- |
| `status` missing or `PENDING` | `Pending · <name> · not a verified site`. No page bytes. |
| `FINAL` but the claim is younger than 72h or has fewer than 2 verified witnesses | `FG-GATE-REFUSE` / `name_not_final` |
| `FINAL` and both rules pass | Verified owner handle. Bytes still sit in quarantine until promotion. |

Two verified refs for the same handle at the same `seq` with different
object bytes or `engine_digest` values are an equivocating handle:
`FG-GATE-REFUSE` / `equivocating_handle`. No page bytes. Gossip of that
proof is a relay's job. This browser only refuses what the local ledger
already holds.

`seq` 1 must use `prev` of 64 zero hex chars. A later `seq` must name
the previous ref's `engine_digest`. A lower `seq` than the highest
verified seq for that handle is `rollback`. A broken link is `bad_prev`.

### Airlock before run

Hash-checked mesh page and module bytes go through the existing airlock
(download, scan, scrub, verify, vault) before they are shown. This
process has no ClamAV and no YARA. The response says `scanner: "absent"`.
The extension and magic flags are advisory only. Scanners, when a node
has them, catch known malware. The capability sandbox is the main defense.

Promotion requires `operator_override: true` on the op. That flag does
not promote a quarantine verdict (`airlock_quarantine`), and it does not
execute scripts. `scripts_executed` and `executed` stay false. Module
bodies are not returned. A signed `.js` path is held, not treated as a
malware hit, because the hash gate already required a signature and this
shell does not run it.

### This node only

`peer_block` / `peer_unblock` record a local receipt and refuse that one
handle on this engine. `island_mode` with `{"enabled": true}` drops mesh
names on this engine (`island_mode`) while local apps and normal DNS keep
working. `{"enabled": false}` rejoins by appending a receipt. Earlier
receipt hashes are not rewritten. `receipt_verify` still walks the chain.

There is no local op that cuts the mesh off for every node.
`network_wide` is false on these results. `health.mesh_browser.network_wide_cutoff`
is false. The suite strip's `/v1/mesh/*` proxy is a different plane and
is not an edge-mesh cutoff.

`trust` (alias `trust_view`) returns local signals only: chain age,
heartbeats witnessed by other handles, hash-match count, vouches, and
whether the handle is equivocating. `local_only` is true. `public_ranking`
is false. The payload has no ranking field.

### What this repository does not do

Proof-of-work on claims, relay witness co-signing, equivocation gossip,
end-to-end Noise or WireGuard, two-hop relay, a Tor bearer, per-peer
relay rate limits, ClamAV, YARA, and airgap bundle import/export belong
to aziel-runtime, qnm-node, and aznet. This shell consumes their fields
when a ledger row carries them.

This is not zero-knowledge. It is not a claim of protection against a
state-level adversary. Keys do not leave the local node. The Worker
still does not open a peer socket.

## Wave 3 chrome, slots, and isolation

The loopback chrome and the Worker chrome share three looks:

| Look | Surface |
| --- | --- |
| Night | Black background, white text. This is the default when the OS preference is dark or missing. |
| Day | White background, black text. |
| Aziel mode | Black base, royal purple bars and panels, gold on the active tab, the Go button, and the focus ring. |

The first visit is night: black background, white text. A later choice of day or Aziel mode is stored on this machine as `azbrowser-appearance`. The theme control offers night, day, and Aziel. There is no lock icon and no identity-lock banner. The new-tab page is the sigil, one search box, and quick links. Honest limits sit in Settings under About. The footer is one status line: mesh connected, mesh off, or island, plus node counts. Tool buttons stay in a panel that starts closed.

`slots` returns four reserved hub mirrors (`AZ.AzielEliab.AZ`, `AZ.AzielCorpusLibrary.AZ`, `AZ.Godlock.AZ`, `AZ.HeDidntJump.AZ`). Those are not user-nameable. Three user slots show ledger claims whose `slot` is `1`, `2`, or `3` for that handle, plus the automatic `<handle>.aziel` name. A second digest for the same handle at the same sequence is still `equivocating_handle`. Slot display does not create a second chain. MirageGrid's global Cap-7 factory names (`azgrid.az`, `azcloak.az`, `azvault.az`, `azshift.az`, and the three cloak names) are a separate layer and are not edited by this display.

`design_mode` on the loopback shell opens `azbrowser://local/design`. The page lists the slots and says the designer itself is qnm-node on `127.0.0.1`. This process does not publish and does not unlock the handle key. The hosted Worker returns `FG-GATE-REFUSE` / `design_mode_local_only`.

A ledger record with `isolation.state` of `ISOLATED` makes every name for that handle `FG-GATE-REFUSE` / `handle_isolated`. The response HTML is this shell's policy page. The reason, the next step, and one short limit come first. The next step is to go back or open a different site, and a person can file a signed appeal for their own handle. This shell does not decide that appeal, and isolation does not delete local data. The reason code, the check, the evidence hash, the classifier notes, and the jurisdictional note (including US reporting to NCMEC where that duty applies) sit under Details. The page does not include peer bytes. This browser does not keep that material.

aziel-runtime `main` still has no FED-MESH Mesh Security or wave-3 section. These field names are the browser contract until that spec says otherwise.

## Human chrome

The address area shows:

- `Pending · <name> · not a verified site` for a pending or unstamped name
- `Verified owner handle · <handle> · quarantined · scanner absent` when a FINAL name matched and bytes are not promoted
- `Verified owner handle · <handle>` after an explicit operator override promotes scrubbed HTML
- `Blocked · FG-GATE-REFUSE · <reason>` when the gate refuses
- `Local app · azbrowser://local/<slug> · data stays on this machine`
  for a local app
- `Island mode · this node only · local runtime stays up` when this node leaves the mesh
- `Local trust · <handle> · …` for the local trust view

Promote, Island, Block peer, and Trust call `navigate` (with
`operator_override`), `island_mode`, `peer_block`, and `trust`. There
is no control that disconnects every node.

There is no lock icon and no identity-lock treatment of the author.
The author line elsewhere on the page is the product signature, not a
site certificate.

## Lamb Lens

Operator lock. AZBrowser follows Lamb Lens under all conditions, in this
order: Service, then Clarity, then Peace. A feature that sacrifices one
of the three fails review.

- Service: do what the person asked, in one request. `navigate` opens an
  ordinary web address. `local_app` and `azbrowser://local/<slug>` open
  a local app. A mesh name resolves in that same request. Quarantine is
  a status on that result, not a second product. The ordinary web keeps
  working when the mesh is islanded or a handle is blocked.
- Clarity: verified handles, pending names, and isolated handles are
  different states. A verified handle is named in the address line. A
  pending name says it is not a verified site and returns no page bytes.
  An isolated handle shows the policy page and the address chip
  `Isolated`. Every `FG-GATE-REFUSE`, ethics refusal, and blocked
  capability carries `clarity.plain` (what happened) and `clarity.next`
  (what to do next). Settings lists Day/Night, Aziel mode, bookmarks,
  and the side-panel mesh tools. There is no hidden switch and no dark
  pattern.
- Peace: no ads, no tracking, no telemetry, and no notification spam.
  There is no telemetry channel to opt into. Capability grants stay
  receipted and rare: own-origin storage does not ask, and a denial
  names the resource instead of raising a prompt. The chrome stays on
  the three themes above. Mesh and local apps stay default-deny until
  a grant.

Health reports this lock as `lamb_lens`. `miragegrid_decoys` is
`separate`: the live MirageGrid global Cap-7 decoys (`azbooth.az`,
`azflag.az`, `azstandby.az`) are not the per-node slots. Those slots
remain four reserved hub mirrors plus three user domains, plus the
automatic `<handle>.aziel` name. `search_engine` is `AZ Search`.
The user-facing product name is AZ Browser. `sidenet` is AZNet.

## AZ Search

AZ Search is the address bar and the new-tab box. It is not a new
Softwares card. Agents keep the FragGate door: `slug=azbrowser`,
`op=ethical_search` (aliases `lamb_lens`, `search`, `az_search`).

| Input | What happens |
| --- | --- |
| `http`/`https` URL, `.aziel` name, Cap-7 host, or AZ.* cite | `navigate` |
| Plain words | AZ Search results page |

A result is included only when it is one of these records and the
query occurs in that record:

- a local or posted mesh `.aziel` name
- a reserved hub-mirror slot, a claimed user slot, or an automatic
  `<handle>.aziel` name already on the ledger
- a Cap-7 factory name (false sites stay labeled `false_site`;
  `icann` and `public_icann` stay false)
- an AZ.* hub cite, with the hub URL the public site actually uses
- a local receipt or airlock history row
- a fixed public cite this shell already lists (library, FragGate,
  runtime, and the other named pages)
- a FragGate `aziel-corpus` row, and only when that response's
  title, record id, keywords, or subjects contain the query

Corpus lookup is `POST /v1/fraggate/call` with `slug=aziel-corpus`
and `op=search`. The human chrome asks for it with `fetch_corpus`.
If the door is unreachable, those rows are absent. They are not
replaced with a guessed page. A corpus row is given an `http` URL
only when the row itself carried one.

An empty result list is a completed search. The page says nothing
matched and what to try next. Ethics refusals still return
`ETHICS_REFUSE` and no hits. Every search appends a receipt. The
results page shows that receipt hash and the cite for each hit.

## Open alignment points

Checked against the public default branches on 24 September 2026.
Other agents may land these after this browser plane. The adapter is
the only place that should change when they do.

1. `docs/designs/FED-MESH-1.0.md` is not on
   [aziel-runtime](https://github.com/AzielEliab/aziel-runtime) `main`
   (tree `bba1d3e`), and that tree has no Mesh Security section.
   This file is the browser contract until that spec names the fields.
   Name age and witness count use the brief's example (72 hours, K=2).
   If the runtime spec uses different JSON names or constants, change
   `azbrowser/meshguard.py`, `azbrowser/meshledger.py`, and
   `workers/download-tracker/src/mesh-browser.js` together.

2. [aznet](https://github.com/AzielEliab/aznet) `main` (`f7e6a788`) has
   `aznet.names.resolve` (AZN-NAME-1.0) and does not serve
   `POST /v1/resolve` on `127.0.0.1:8771`. This browser calls that
   library for Cap-7 names when the package is installed. It does not
   invent an owner or a target when the package or the name file is
   absent. AZNet stores hashes and handles, not page bytes. The
   `.aziel` page-byte record above remains this shell's local hash
   gate. It is not a claim that AZNet hosts those bytes.

3. [qnm-node](https://github.com/AzielEliab/qnm-node) `main` already
   binds `127.0.0.1:8891` and already has `POST /local/pull` for the
   payload plane. It does not list `/local/resolve` or
   `/local/connect`. This browser posts those paths. `/local/pull` is
   called with `{"name","handle","object"}` and only `body` or
   `body_b64` is read. The live QNM pull body is the cite/lockset
   contract; if that stays the only pull, name resolution still needs
   a distinct route so a cite pull is not overloaded into a browser
   fetch. Connect modes are `direct`, `lan`, and `relay`.

4. Signature suite assumed here is Ed25519 (RFC 8032) over the
   canonical ref. Python `azbrowser/ed25519.py` verifies. The Worker
   verifies with WebCrypto `Ed25519`. `node_sign` is not on the
   navigate path. If FED-MESH picks another suite, replace `verify`
   only.

5. Cap-7 pairing follows AZNet AZN-NAME-1.0. All seven factory labels
   are mesh aliases. `resolves_to_hub` stays false. The three cloak
   names are false sites and are not sent to public DNS. The four
   AZ.* display names are hub cites (`public_icann` on that hub layer,
   `icann_registration_by_this_code` false, `mesh_answer` false). This
   browser does not pretend a Cap-7 name is an ICANN `.az` domain.

6. The Worker hash gate matches the local shell, but
   `connect.socket` stays false there. A posted `ledger` on the op is
   a public snapshot for the hosted chrome, not a peer session and not
   a qnsd proxy.

7. Capability receipts are hash-chained `azbrowser.receipt` rows.
   They are not yet ChainLock / TemporalLock rows from aziel-runtime.
   When those products expose a local append that does not take a
   private key, the grant can also be appended there. This shell will
   not grow a second key store to do that.

8. There is no normal-web blocklist in this repository. Adding one
   later must stay a list, not a claim that the mesh sandbox detects
   trackers on the public web.
