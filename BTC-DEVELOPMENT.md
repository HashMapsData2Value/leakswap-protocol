# BTC beta implementation

## Agreed construction

The escrow contract remains on Algorand. Native ALGO and curated ASA settlement
rules retain their current shape. The external Bitcoin output is an ordinary
single-key P2WPKH output controlled by the sum of two dedicated private shares.
There is no Bitcoin multisig escrow, timelock script, Ethereum contract, view key,
or distributed transaction-signing protocol in this implementation.

Each party creates a fresh secp256k1 scalar and proves possession of its public
share with an ordinary, non-leaky signature over authenticated swap context.
Public points are added; private shares are added modulo the subgroup order only
after Algorand settlement reveals the counterparty share. Duplicate and inverse
shares are rejected. Proof of possession is mandatory before either chain funds;
valid curve points alone do not prevent rogue-key substitution.

For the Algorand settlement signature, the ECDSA nonce is fixed to one. The
64-byte signature contains big-endian `r || s`, with `r` equal to the generator's
x-coordinate. Public keys crossing the AVM boundary are 64-byte `x || y`. The
digest is exactly SHA-256 of the 32-byte application address. The signature uses
canonical low `s`; extraction tests both signs and verifies the candidate against
the expected public key. Scalars are raw 32-byte big-endian values, not Ed25519
seeds or clamped Monero scalars.

Broken signatures must never be used for possession proofs, invitations,
ordinary Bitcoin transactions, telemetry, or arbitrary signing requests. Creating
or transmitting one reveals a share even before a transaction confirms. Preserve
the existing wallet-owned settlement authorization and explicitly assess the
pre-confirmation/simulation disclosure risk before funded BTC tests.

## Guided flow, fees and retained recovery

The BTC page now separates amounts, timing, review, invitation, deployment,
escrow funding, Bitcoin funding, settlement and recovery. Manual saved-contract
resumption and fee overrides remain collapsed advanced controls. Fast, Balanced
and Extra Margin presets use BTC-aware funding/claim windows of 5400/3600,
10800/7200 and 21600/14400 Algorand rounds respectively, with six BTC
confirmations. Displayed durations are estimates, not finality guarantees.

Automatic Bitcoin fees use only the explicitly selected backend, after query
consent, targeting two blocks. The wallet bounds the default maximum fee to 1%
of the agreed satoshis, clamped to 1000-100000 satoshis, and reviews the exact
transaction before approval. An unavailable estimate requires an explicit
advanced override; it never queries another server. The local regtest bridge
does not pretend to supply a market estimate, so browser fixtures explicitly
choose a manual test fee.

Confirmed counterparty claim or leaky refund can recover exclusive control
without moving the BTC. The wallet verifies the settlement against the accepted
agreement, reconstructs the combined key locally, and retains authenticated
settlement evidence in its encrypted lifecycle journal and swap backup. It does
not persist the combined private key in plaintext, reveal the holder's own
share, sign a Bitcoin transaction or broadcast anything. A later revealing
claim/refund by that holder is blocked. This recovery requires no ordinary BTC
destination wallet; a separately approved optional transfer does, and pays its
normal network fee. Retained funds currently remain managed through the swap
recovery flow, not ordinary HD-wallet inventory. Keep an up-to-date encrypted
swap backup: the ordinary wallet mnemonic alone does not back up swap shares.

Current validation includes 458 wallet unit checks, 48 headed task-first page
tests and both wallet/page typechecks. Full six-case native and disposable ASA
browser matrices pass with retained control and separately approved optional
transfers. Earlier intermittent approval-window and password failures remain
unexplained; a clean rerun does not establish their cause or resolution.
Existing public-network ASA deployment guards remain in place; disposable
fixture success is not public-network certification.

## Saved BTC visibility and resume

Zebgen's LeakSwap panel now lists accepted BTC agreements and locally saved
lifecycle evidence, including retained-control addresses and saved transfer
attempts. Inventory validation decrypts and verifies the accepted agreement and
lifecycle journal without unlocking private shares or querying a Bitcoin node.
Agreed quantities are not presented as live balances, and a saved transfer is
not presented as confirmed. A failed BTC inventory load does not suppress the
existing Monero records. Dedicated shares still require an encrypted swap backup;
the panel does not claim that a current backup has been exported.

The Open swap link carries only the public offer digest. The new explicitly
approved `listBitcoinSwaps` request accepts no page-selected identities or node
parameters and returns public records only for the trusted requesting origin and
active connected Algorand account. The BTC page checks the original account,
Algorand genesis and Bitcoin network before restoring the agreement, escrow
asset, application ID and retained settlement evidence. Without a saved
lifecycle journal, the record resumes deployment lookup rather than inventing
an application ID. The advanced manual resume controls remain available.

An active saved swap triggers one wallet confirmation-inspection prompt, still
requiring explicit node-query consent. Rejected inspection does not loop;
manual retry remains available. Listing and retained-control resume do not
request signatures, query BTC addresses or transfer funds. Ready, settlement and
optional transfers retain their existing separate reviews and approvals.

The connected BTC entry screen also offers saved-swap resume directly, without
requiring an ordinary Bitcoin destination wallet. This is separate from the
funding-wallet requirement for new BTC-holder swaps.

## Recovery hardening and browser validation

Controlled lifecycle checks exercise competing deposit approvals with one
signature/broadcast, competing retain approvals with one share unlock, and
native/ASA recovery in both directions. They also verify signed-byte retry after
backup restoration under a different password, refusal to overwrite populated
swap storage, rejection of stale retained backups after the deposit is spent,
and refusal to reveal the holder's own share after retained recovery.

Both full six-case headed browser matrices pass on owned Bitcoin regtest and
disposable Algorand AVM: Ready-claim, timeout-claim, leaky-refund, refund at t0,
Ready-punish and timeout-punish. Non-punish branches export the encrypted swap
backup through the UI, close the original profile, import the original Algorand
identity into a fresh profile with a different password, and restore the backup.
Saved-swap resume restores the application and settlement proof without a BTC
broadcast or ordinary destination wallet. Only afterward does the test create
a destination wallet, explicitly authorize the owned test backend, and approve
and confirm the optional transfer. Backend authorization is not imported by the
backup. Punish branches refuse recovery for both parties and leave BTC locked.

Ready-claim also invalidates the deposit's Bitcoin block after Ready review.
Final approval rejects the changed funding with zero Ready submissions;
reconsidering the block and obtaining a new review permits normal completion.
These are disposable-chain checks, not public-network or production ASA
certification. Production ASA deployment restrictions remain unchanged.

Earlier ASA runs intermittently lost an approval window or reported an invalid
password. Failure-only browser instrumentation now records request/event/phase
metadata and booleans for field presence, equality to the disposable test
password, duplication and whole-password insertion, never field contents or
private keys. Output is bounded to the last request's twenty events to avoid
losing the failure in terminal scrollback.

A later funding failure captured the expected password after one trusted input
event, then a different field value after a second trusted insertion and before
the single submit. This establishes pre-unlock field corruption for that failure,
not wallet rejection of the expected password. The harness now checks exact
field equality before submission. Sequential key entry also failed that check,
so the unsuccessful workaround was removed in favor of normal bulk fill with
the checkpoint retained. No password guard or signing approval was weakened.

The isolated `tests/bitcoinApprovalInput.test.mjs` probe exercises a
plain React-controlled form and the real built extension approval form, each
with twelve bulk fills and twelve sequential entries across two disposable
browser contexts. Extension checks also exercise tracing, distinct context
passwords and viewport/screenshot transitions. Pending-request lookup is stubbed;
the probe never unlocks a wallet or approves signing. It requires the existing
`.output-bitcoin-swap-ui/chrome-mv3-dev` build. The probes now default to headless,
matching the swap harness; `HEADED=1` explicitly opts into visible windows.
Both probes pass headlessly and headed without reproducing corruption.

After the diagnostic changes, both full six-case matrices pass with `HEADED=0`:
native ALGO/BTC and disposable ASA/BTC. No password corruption was observed.
These runs exclude accidental keyboard interaction with visible test windows.
Such interaction remains a plausible explanation for the earlier failures, not
an established cause. The source of corruption remains unconfirmed; passing
reruns do not establish a production fix. No wallet security code changed.

Post-hardening regression gates pass: 458 wallet unit checks, 48 headed page
workflow checks, and wallet/page typechecks. Responsive panel coverage from the
saved-inventory increment includes retained ASA/BTC records.

## Implemented foundation

- `leakswap-utils/src/secp256k1.ts`: key generation, public keys, ordinary digest
  signatures, fixed-nonce signatures, extraction, additive shares and application
  digest. Twelve focused tests cover normalization, malformed inputs, both
  recovery directions, zero signatures, and duplicate/cancelling shares.
- `smart_contracts/shared/secp256k1.algo.ts`: key validation and low-s fixed-r
  verification using real AVM secp256k1 opcodes.
- `LeakSwapSecp256k1` and `AsaLeakSwapSecp256k1`: generated from the original
  contracts by `scripts/generate-secp256k1-contracts.mjs`. The generator checks
  transformation counts; `--check` rejects source drift. Existing contracts and
  sponsor templates remain unchanged. Curve validation and verification have
  their own opcode-budget requirements.
- Contract-only Vitest suites cover both secp256k1 variants with 299 tests:
  creation key/deadline guards, real fixed-nonce signatures and both low-s
  extraction paths, malformed/high-s/ordinary-nonce/wrong-party/wrong-application
  rejection, readiness and exact round boundaries, sponsor/group authorization,
  settlement recipients, ALGO fees, ASA conditional fees and unavailable funding.
  Rejections require specific error messages, unchanged deployed contract state,
  account balances and ASA holdings, and no attempted payment/asset settlement
  inner transactions. Failed groups are captured while active because the
  emulator does not retain them in its completed-group history. Explicit tests
  preserve Ready after a rejected claim and permit the correctly signed retry.
  Cryptographic opcode implementations are not mocked. These are isolated
  in-memory contract tests, not compiled AVM or funded Bitcoin tests. Existing
  Ed25519 ALGO/ASA contract and sponsor suites are included in `test:contracts`.
- Real disposable AVM check passes: invalid creation keys, duplicate/inverse
  shares, eight valid signatures covering both low-s extraction paths, ordinary
  nonce/high-s/malformed signatures, substituted public keys and wrong application
  addresses. Both generated contracts compile; their ABI/state schemas match the
  original native/ASA forms. The executed verifier is the native variant; this is
  not itself funded settlement coverage; the wallet integration gate below
  exercises native ALGO settlement with a funded regtest output.
- A separate real AVM atomic-group regression places a payment before a high-s
  native verification call. Rejection preserves sender/escrow balances and the
  complete application state, with no fee charged; an otherwise identical valid
  signature group succeeds and a subsequent valid retry transfers the exact
  amount and pays the expected fee. Global-state entries are compared in binary
  key order because Algod does not guarantee response ordering. This proves
  atomic-group rejection for the native verifier, not full native/ASA settlement
  rollback or Bitcoin funding/recovery.
- Contract-only regression gates pass: 623 tests across five files. Scoped V8
  coverage reports 100% statements, lines and branches for the four contracts and
  shared secp256k1 verifier. Function coverage is 61.90%; the only uncalled
  functions are 32 generated global-state `has`/`get` counters. These figures do
  not prove all guard combinations or replace real AVM settlement tests.
- `leakswap-utils/src/bitcoinSwapHandshake.ts` adds strictly parsed ALGO/ASA BTC
  offers and acceptances, ordinary secp256k1 possession proofs and Algorand
  Ed25519 identity signatures with separate beta domains. Agreements bind the
  entire offer, distinct parties, additive public shares and recomputed P2WPKH
  funding script. Fixed-nonce possession proofs, duplicate/cancelling shares,
  unknown fields and context substitutions are rejected.
- BTC context binds exact genesis hashes for Mainnet, default Signet, Testnet4
  and regtest. Custom Signet and Testnet3 are unsupported. Public Algorand
  networks have explicit Bitcoin pairings; unknown Algorand genesis hashes may
  pair only with regtest. Parsing is not endpoint authentication. The wallet must
  independently verify both selected endpoints and actual funding evidence.
- Signed terms include satoshis, curated ASA precision, fee/reserve policy,
  Algorand round deadlines, confirmations and safety windows. This validates
  numeric consistency, not adequacy for real Bitcoin confirmation timing.
  `btc-beta` transport capsules authenticate before encoding and reject damaged
  or noncanonical decoding. Existing Monero parsing/domains remain unchanged.
- Shared-library build and tests pass, including 16 BTC handshake cases and the
  existing 32 utility cases. Tests use real possession/identity signatures and
  fully re-signed script/digest/share attacks; the generator P2WPKH HASH160 vector
  and four independent Algorand SDK address checks pass.
- Zebgen now owns encrypted dedicated BTC shares and authenticated agreements,
  portable backups, ordinary BIP84 wallet custody, validated P2WPKH signing,
  and explicit Esplora/Core settings. Native ALGO/BTC provider approvals now cover
  deployment, funding, confirmation checks, Ready, settlement and confirmed-share
  recovery with a sweep to an ordinary wallet. Native and explicitly test-curated
  ASA/BTC browser matrices pass on disposable chains. Public-network
  certification remains pending, and production ASA deployment stays gated.

From `algorand/projects/algorand`:

```sh
npm run test:contracts
npm run test:secp256k1:contracts
npm run test:secp256k1
npm run test:secp256k1:localnet
npm run test:asa
```

The two `:contracts` commands use Vitest without Docker, wallet profiles or
network calls; the secp256k1-only command runs the parameterized ALGO/ASA suite.
`test:secp256k1` separately runs the Jest crypto utility tests.

The LocalNet test uses a fresh UUID container, cached Algod image only, disposable
keys and random loopback ports. It does not use existing chains or wallet
profiles. All owned containers and temporary output are removed after execution.

## Bitcoin Data Backend Contract

Zebgen's chain-owned `lib/bitcoin/contracts.ts` defines `BitcoinDataSource`:
network identity, verified checkpoints, address balance, validated UTXO snapshots, fee estimates and
explicit broadcast. The client factory and balance UI consume this interface,
not the concrete Esplora class. Esplora remains the default backend, with public
mempool.space API defaults for mainnet, Signet and Testnet4. Users explicitly save
and authorize a server; backend failures never silently select another server.
Network settings offer direct authenticated Core RPC for mainnet, Testnet4 and
regtest. Core requires an RPC URL, username and password; self-hosted Esplora
does not inherently require Core RPC credentials.

The Core implementation lives in `zebgen-wallet/lib/bitcoin/core/`: the data
source implements the same interface, with extension-origin HTTP fetch, explicit
host permissions, genesis verification and a strict public-only RPC allowlist.
RPC redirects are rejected, responses are bounded to 900 KB, server error text
is not reflected, and unencrypted HTTP is accepted only on loopback. Remote
connections require HTTPS; never expose unencrypted Core RPC publicly.
The only wallet
it creates is `zebgen-watchonly`, with private keys disabled and descriptors
enabled. Only public account descriptors, addresses, transaction data and signed
transactions cross this boundary; mnemonic derivation and signing remain in
Zebgen. RPC passwords persist in extension storage sealed under the wallet
password, like seeds and swap records, never unencrypted. Public
endpoint/username settings and a random revision persist per network beside the
sealed password, so Core works again after a browser restart once Zebgen is
unlocked. Missing credentials and old helper-only settings fail closed, without
falling back to Esplora. Swap reviews bind the endpoint and credential revision;
credentials never cross the provider API or enter the swap page.

### Pending Bitcoin transactions without historical recovery

Both selected backends expose a separate address-1 pending-transaction list in
Zebgen, with transaction IDs, signed net address amounts and whole-transaction
fees. This is a timestamped observation of the selected node's mempool, not a
global pending list or full recovered-account history. Net amounts include change
and outgoing fees; chained transactions resolve their parent outputs. No signing,
spendability, swap funding or recovery policies are changed.

Esplora uses `address/:address/txs/mempool`, bounds its response, validates input
previous outputs, amounts and fees, and compares inventories before displaying
them. Responses at the standard 50-transaction cap are treated as potentially
truncated, not complete. Its small address-specific query refreshes every minute
while visible and on focus.

Core uses only `getrawmempool false true`, raw mempool transactions and confirmed
`gettxout(...,false)` parents. It needs no txindex, historical block access, node
wallet, descriptor import or recovery. Inspection is bounded to 500 mempool
transactions, 2,000 inputs, 8 MB raw transaction data and 60 seconds, with existing
per-response HTTP limits. Genesis, synchronized tip, raw transaction IDs, amounts,
parents and the unchanged mempool sequence/inventory are checked. Larger or
changing mempools, unknown inputs, cancellation and errors are explicitly
unavailable, never reported as no pending activity. On busy public-network nodes
the bound may prevent a complete inspection; Core has no general address index.

Core inspects once when this panel opens and thereafter through the separate
pending refresh button. Focus and minute ticks do not repeat its broad mempool
inspection. Refreshing pending activity never repeats the UTXO scan or historical
recovery. Replacements, dropped and newly confirmed transactions disappear from
the next successful observation. Pending failures do not hide a valid confirmed
balance. Node settings, credentials and permissions still remain extension-only,
with no fallback backend.

Verification: affected Core/Esplora unit tests cover incoming, outgoing, change,
chained/unrelated/replaced transactions, malformed/conflicting/truncated/changing
responses, cancellation and restrictive RPC parameters. Headless extension tests
show incoming/outgoing Esplora rows on all configured network fixtures and a real
locally signed Core regtest payment before any recovery: its amount/fee appear,
it disappears after mining, and pending-only refresh does not rescan. An oversized
synthetic Core mempool shows unavailable while retaining the confirmed balance.
Mobile/desktop pending layouts are checked at 320, 390 and 1180 pixels.

Firefox pending activity is also tested with Selenium WebDriver and the installed
Firefox binary, headlessly in a disposable profile. The test installs the actual
built extension, adding only a temporary add-on ID; its background scripts,
content scripts, permissions and permission APIs are unchanged. Native WebDriver
input imports a fixture wallet and connects to loopback Esplora. Address-bound
HTTP observations are checked alongside exact incoming/outgoing IDs, net amounts
and fees, removal after an empty response, unavailable activity after HTTP 503,
and preservation of the confirmed balance. Failures save a screenshot and
sanitized pending/status, runtime-error and request diagnostics outside the
disposable profile. This is not a Firefox Core or public-network certification.

Run `npm --prefix zebgen-wallet run test:bitcoin:wallet-ui:firefox` for that test,
or `npm --prefix zebgen-wallet run test:firefox` for both it and the existing
scan-page handshake test. Both commands build first and prevent Selenium Manager
from downloading a browser. Firefox must already be installed (`FIREFOX_BINARY`
can override its location); GeckoDriver is discovered locally or obtained by
Selenium Manager on first use. Both tests passed on installed Firefox 160.0.
The earlier handwritten Bitcoin probe was removed from the scan-page test; no
production wallet change was needed to pass the Selenium pending-state checks.

### Core balance without historical recovery

An ordinary Core wallet without a historical-recovery receipt now uses
`scantxoutset start [addr(address)]` for its displayed first receiving address.
It searches the current confirmed UTXO set, not historical blocks, and does not
create a Core wallet, import descriptors or invoke a historical rescan. A synced
node is required, but this path does not require unpruned block history. The
lookup can still take time because Core has no general address index.

The result is explicitly a confirmed-only, address-1 snapshot at a displayed
block height, not full HD-account discovery. Its pending aggregate stays unknown
(`null`), never reported as zero; the separate pending list above does not silently
merge observations from different checkpoints. Confirmed outputs already spent by mempool transactions
remain in this chainstate-only view, and incoming mempool outputs are excluded.
Immature coinbase outputs are identified separately. The snapshot is not a
spendability assertion or a substitute for transaction validation.

The client verifies genesis, the synchronized scan checkpoint, output scripts,
outpoints, heights, amounts, immature status, aggregate total and live chainstate
outputs before displaying a result. Incomplete scans, oversized inventories,
spent/changed outputs, malformed responses and checkpoint changes fail closed.
Scans permit only a single public address descriptor; arbitrary descriptors and
node-global abort commands remain unavailable. Cancelling an HTTP request does
not guarantee Core stopped the scan, and the extension never aborts other scans.

While the balance panel remains open, focus and minute polling reuse the
snapshot instead of repeatedly scanning the full UTXO set. Explicit Refresh
requests a new scan. Reopening the panel or changing wallet/node settings can
request a fresh scan. Historical recovery remains an explicit separate operation
for receiving/change account history and the existing pending-inclusive account
view; no automatic recovery or switch to another backend occurs. The new
confirmed-only path does not change swap signing, funding or recovery policies.

Verification includes a real built-extension/Core regtest lookup of exactly
50 BTC before any node wallet exists, zero import/rescan calls, no repeat scan
on focus/minute polling, explicit refresh, and subsequent optional historical
recovery. Unit coverage includes pruned-node responses, empty and immature
balances, malformed totals/scripts, duplicate/spent outputs, changed checkpoints
and cancellation. Both the synthetic Esplora/Core browser workflow and real-Core
browser workflow pass headlessly. Public-network performance is not certified.

`deriveBitcoinPublicDescriptors` exports public BIP84 receiving and change
branches. Explicit recovery offers full history, a verified saved birth height,
or a custom starting height. Both branches default to indices 0 through 999;
the last index can be set from 19 through 9999. Recovery still requires an
unpruned, synchronized node, including for limited history. This is coverage for
the declared range, not certification that every
historically used HD address has been found. Failed or interrupted recovery
does not authorize recovered-account inventory reads: this client must successfully
recover its descriptor set before returning account balances. The separate
confirmed-only first-address scan above does not use a recovery receipt.
Successful recovery produces a receipt
bound to the exact network, genesis, public descriptors, range and verified
through-block hash. Core receipt version 2 additionally records the chosen start
height/hash and import timestamp; legacy version 1 full-history receipts remain
supported. Wallet payload version 2 encrypts that receipt and birth
metadata alongside the existing mnemonic/passphrase payload; version 1 wallets
remain supported with unknown legacy birth metadata.

Full recovery imports descriptors with timestamp zero. Limited recovery verifies
the start block hash, imports using the verified tip's timestamp, then explicitly
calls `rescanblockchain` from the chosen height. Import success alone is not scan
completion: the returned interval must cover the initial tip and the wallet must
be idle and caught up. Saved birth checkpoints must still match the node.
Repeated recovery preserves Core's existing keypool range instead of shrinking
it, with a bounded RPC import limit of 19999 to accommodate Core look-ahead.
The receipt records only the user-selected range, not extra keypool coverage.

Reopening verifies the saved receipt against Core's genesis, start/through hashes,
private-keys-disabled wallet, processed tip and public descriptor inventory.
Core normalizes timestamp zero to one; either is accepted as full temporal
history. Limited receipts allow no timestamp later than their recorded import;
insufficient ranges and missing descriptors fail
closed. Reopening and balance polling never re-import descriptors or rescan
history. A reset node or changed receipt checkpoint requires explicit recovery
again. These receipts do not certify addresses outside their declared ranges.
Limited history is visibly labeled because earlier funds may be missing.
Timestamp-based imports and previous scans may retain older discoveries; the
receipt describes guaranteed coverage, not an exclusive history filter.

The wallet exposes an explicit Core recovery command and request cancellation.
Balance reads do not create node wallets or begin recovery. Core receipt
descriptors must match the account derived from the encrypted wallet on import,
load and update. The separate recovery metadata download contains no mnemonic or
passphrase; it can accompany a mnemonic restore and must match the network,
account and derived address. Keep it private: public descriptors reveal linkable
wallet addresses. It is metadata, not a substitute for the mnemonic or passphrase.

Generated wallets query only their explicitly selected and permitted backend
before exposing the first receiving address, storing a genesis-verified,
block-hash-bound checkpoint with a six-block look-back. Missing permission,
unconfigured/offline nodes and failed verification leave the birth height unknown
without blocking wallet creation. Imported mnemonics do not invent a birth height;
a matching metadata backup can preserve one. Full/birth/custom scan choices and
manual receiving/change range expansion and opt-in bounded gap discovery are
implemented. Core now reports an aggregate for the recovered receiving/change
ranges; Esplora remains Address-1-only. Neither is a claim that every historically
used HD address has been discovered.

`BitcoinCore.discoverPublicDescriptors` reuses explicit recovery, then queries
`listsinceblock` from genesis with change included. Core's received-address list
is not used: the funded fixture proved it omits internal change addresses.
Discovery includes historical spent outputs and coinbase activity, validates
each relevant address against the account's public child key and descriptor,
and requires stable start/tip hashes and a caught-up, idle watch-only wallet.
No mnemonic, private key or raw-transaction download is needed by discovery.

The default unused-address gap is 20, configurable from 1 through 1000, with a
hard maximum index no greater than 9999. Both branches expand together until
their last used indexes have the requested trailing gap or the hard cap is
reached. Expansion batches are at least 100 indices, with at most 32 recovery
rounds; Core responses retain the existing 900 KB/500-entry inventory bounds.
Oversized histories, cancellation, changed checkpoints and exhausted scan budgets
fail rather than claim a successful discovery result. This is an explicit user
operation, never part of balance polling, focus refresh or wallet reopening.

The encrypted version-2 Core receipt optionally stores gap, maximum index,
last-used receiving/change indexes and `gap-found` or `range-limit` status.
Metadata-only backups preserve these fields; old receipts remain supported.
The wallet persistently warns when the cap prevents finding the requested gap.
A found gap is a result for the chosen history/range and gap assumption, not a
guarantee against addresses beyond a larger unused gap. Limited-history scans
can miss older usage too; explicit full history and wider ranges remain available.

Normal balance reads use anchored watch-only inventory and pending wallet
activity, not historical rescans or bulk raw-transaction downloads. Signing
snapshots additionally validate the selected raw prevouts and confirmations.
`BitcoinAccountDataSource` adds `getAccountBalance` without requiring address-only
backends to implement account queries. `BitcoinCore` scopes its aggregate to the
verified receipt's public descriptors and declared index range, even when the
same watch-only wallet contains other accounts or extra look-ahead addresses.
Public child keys, output scripts, values, confirmations, outpoints and node
checkpoints must agree. Core omits `internal` for inactive descriptors; restore
accepts that only when `active` is explicitly false and the exact public branch
descriptor, timestamp and range still match.

The account UTXO query includes immature coinbases and requests at most 501
outputs; an inventory over the 500-output budget fails rather than returning a
truncated total. Confirmed-chain funds, signed pending deltas and immature
coinbase funds are separate fields; total includes all three. Coinbase outputs
with at most 100 confirmations are shown as immature and not spendable.
Pending transfers between recovered branches change the account only by fees;
external receipts and spends retain their signed effects. Only pending activity
needs raw transactions, capped at 500 inputs and 8 MB with per-request caching.
Polling without pending wallet activity does not download raw transactions or rescan. Changing
inventories, conflicting pending inputs, cancelled requests and invalid data fail
instead of producing a balance. The wallet shows recovered index coverage,
limited-history/cap warnings and the immature portion beside the total.

Core maintains new transactions and block rollback. `txindex` is not an address
index. Known swap outpoints can still be checked without a wallet rescan.

No native host, installer or separate local program is required by Zebgen.
The shipping extension no longer requests native-messaging permission. Core
selection is available in both browser builds, although runtime browser
verification currently covers Chromium only. Existing native-host utilities
remain legacy test tooling, not part of the wallet connection path.

For your own Core node, enable its RPC server and configure authentication
(for example `rpcauth`), then enter the RPC URL and credentials in Zebgen's
Bitcoin network settings and select Save and test. Credentials do not belong
in the URL. The node must support descriptor wallets with private keys disabled;
historical recovery needs the existing unpruned-node requirements. A locally
read cookie can also be supplied manually as username/password, but the
extension does not read OS cookie files or start node processes. Cookie rotation
requires updating the supplied credentials.

The repository's isolated regtest Compose service also accepts the fixed public
development login `leakswap` / `leakswap-regtest` through `rpcauth`, retaining
cookie authentication for CLI/tests and loopback-only host publishing. Zebgen
prefills these values only for an unsaved Local Regtest Core configuration;
saved custom settings and other networks are unchanged. Explicit selection,
Save and test, genesis validation and session-only credential storage still
apply. Real-Core browser coverage checks this login, cookie coexistence and
empty Mainnet credential defaults. This change does not restart a manual node
or overwrite an extension build already used by a manual wallet; those sessions
must be updated separately when safe.

Cancelling a client request does not prove Core stopped an already-started scan
or broadcast; retain uncertainty and never automatically retry those operations.
Core Signet is deliberately unavailable until its challenge can be verified;
Esplora's existing four-network support is unchanged. Funded Core certification
currently covers regtest only.

From `zebgen-wallet`, `npm run test:bitcoin:regtest` exercises both the existing
wallet-disabled signing fixture and the new explicit disposable watch-only mode
with the cached pinned Core 29 image. The watch-only test uses real native-helper
subprocesses: a scan from height 100 misses old deposits, full recovery finds
receiving index 7/change index 5, and range expansion to 2999 finds receiving
index 2007/change index 2005. It validates Zebgen-only signing, a birth checkpoint,
repeated full-to-limited recovery, receipt restoration without rescanning,
outgoing/external incoming pending balances and block invalidation rollback.
It also proves gap discovery on both branches, retained spent-address history,
incomplete hard-cap status, and a distant funded address remaining undiscovered
past a large unused gap until a wider explicit scan covers it.
Account-balance checks cover both branches, negative pending spends, external
incoming funds, foreign-account isolation in the same watch-only wallet,
inactive-descriptor reopening and immature rewards including collected fees.
The built-browser gate now uses a real authenticated HTTP fixture, not a
native-messaging stub, for scan/discovery controls, gap-found and cap warnings,
encrypted metadata persistence, both branch ranges, scoped totals, immature
breakdowns, responsive layouts and no-rescan switching/polling. It also checks
wrong credentials, wrong genesis, host-permission denial, session-only secrets,
missing-session failure without fallback, wallet switching and disconnect.

An additional headless extension-to-real-Core check passed using the cached
Core 29 image and owned disposable watch-only regtest: direct HTTP authentication
through the settings UI, exactly 50 BTC recovered, private keys disabled in Core,
page isolation, reload persistence and credential removal on disconnect.
Run both browser checks from `zebgen-wallet` with
`BITCOIN_CORE_UI_REGTEST=1 npm run test:bitcoin:wallet-ui`.
Tests remove only their own projects, volumes and profiles; they never touch
the manual regtest node, saved browser settings or wallet profiles. These checks
do not certify public-network Core operation or Firefox runtime behavior.

For fresh generated wallets, record a verified network and tip before exposing
receiving addresses, with a reorg look-back. If no trusted tip is available,
preserve that uncertainty rather than inventing a birth height. Imported wallets
choose an indexed-service query or an explicit Core starting height/full-history
scan. Backend choice belongs in network settings; birth height and limited-history
coverage belong to each wallet and its backup metadata, not to the mnemonic.
Discover both receiving and change branches. A partial scan must not be presented
as complete recovery, and pruned/unavailable blocks must be surfaced explicitly.

Do not trigger historical rescans from routine balance polling or silently fall
back to another explorer. Automatic multi-explorer requests require explicit
consent because each operator learns the queried addresses. Any Zebgen-managed
scan checkpoints must also bind block hashes and retain outputs/spends with reorg
rollback, not merely record covered intervals.

## Funded Local ALGO/BTC Gate

From `zebgen-wallet`, run:

```sh
npm run test:bitcoin:swap-regtest
```

Each test uses fresh disposable Algorand LocalNet and Bitcoin Core
regtest chains with cached images only, random loopback ports and independent
test keys. It never resets, mines on, or spends from existing chains or wallets.
Core has its wallet disabled; ordinary BTC signing runs through Zebgen.

The six native ALGO/BTC scenarios cover Ready claim, timeout claim at `t0 + 1`,
leaky refund before and exactly at `t0`, and Ready/non-Ready punish refunds
exactly at `t1`. Each confirms a 1,000,000-satoshi combined-key P2WPKH deposit
six blocks deep, rejects signing with either individual share, and funds a
5-ALGO native secp256k1 escrow and its sponsor. Settlement checks the exact ALGO
payout, confirmed application/sender/method, application deletion and empty
escrow/sponsor. Claims include an initially unfunded Xin account.

Claims recover Xin's share and leaky refunds recover Ali's share from the
actual confirmed Algorand transaction. The other party's retained share then
reconstructs the combined key. Bitcoin Core independently verifies the resulting
BTC spend, fee, change, confirmation and spent deposit outpoint. Punish refunds
instead assert a signature-free call with no logs, unchanged BTC deposit and
empty Bitcoin mempool; neither individual share can sign afterward.

Negative checks reject claim before Ready/timeout, refund after Ready or `t0`,
claim at `t1`, and punish before `t1`, as applicable. Rejections leave all four
ALGO balances, the application and confirmed BTC output intact without advancing
the AVM round. Both owned chains and temporary compiler output are cleaned up
on success or failure.

This is a funded protocol/wallet-signer integration gate, not an authenticated
offer-to-browser workflow: the fixture supplies keys and transaction context
directly. It does not certify vault-backed approvals, signed agreement routing,
funding/readiness policy, restart persistence, public networks, or ASA/BTC swaps.

Next test phases are wallet/provider/page flows with restart and adversarial funding
checks; then the equivalent ASA/BTC matrix, including opt-in, conditional fees,
missing/frozen holdings and reserve accounting. Never treat punish as a BTC refund:
without a revealed counterparty share the combined BTC remains locked.

## Authenticated Agreement Browser Gate

The swap page's shared pair picker supports native ALGO/BTC signed offers,
acceptances and confirmation through Zebgen's injected provider and real wallet
approval windows. The wallet verifies canonical terms, Algorand identity
signatures and secp256k1 possession proofs; dedicated shares and saved handshakes
remain encrypted inside Zebgen. No private signing material is returned to the
page. Native contract deployment is also wallet-owned: unlock to review the saved
agreement, then separately approve the exact pinned transaction. Deployment pays
the reviewed fee and locks the creator's minimum balance; it does not fund the
escrow or Bitcoin address. Native ALGO escrow funding is a separate wallet-owned
operation: `fundBitcoinSwap` accepts only the saved agreement digest and an
explicit fee limit. It resolves the wallet's confirmed deployment, verifies the
exact live application and empty escrow/sponsor balances, then reviews and
atomically transfers the agreed ALGO and fee-sponsor reserve. Sponsor bytecode
is derived locally from the pinned artifact, not from a page-supplied address or
remote compiler. Unlocking the review does not sign, reserve or broadcast;
approval rechecks identity, network, state, balance, deadline margin and
simulation. The separate `manageBitcoinSwap` operation handles BTC deposits,
confirmation checks, Ready, claim, leaky refund, punish and recovery. It accepts
only agreement/application identifiers, an action and fee limits, never keys,
recipients, amounts, endpoint overrides or raw transactions from the page.
ASA/BTC lifecycle funding remains unsupported. The legacy `/bitcoin` route is only an alias into
the same picker, not a separate trading experience.

Start the swap page from `leakswap-private/swap-page`:

```sh
VITE_BETA_PAGE=true npm run dev -- --host 127.0.0.1 --port 5289
```

Then, from `zebgen-wallet`:

```sh
SWAP_URL=http://127.0.0.1:5289 npm run test:bitcoin:swap-ui
```

Use the actual reported local URL if the requested port is occupied. The gate
builds a separate localhost-enabled extension and uses two disposable Chromium
profiles, leaving existing wallets and the manual preview untouched. It clicks
actual page controls, denies an initial offer, completes and cryptographically
verifies both parties' signed agreement, rejects malformed capsules before
approval and same-identity acceptance without storage changes, checks encrypted
storage envelopes, and reopens Xin's profile to verify reuse of the saved
acceptance. Deployment checks cover denial without journal writes, rejection of
the wrong party and failed simulation, a lost submission response, encrypted
single-transaction journaling, restart recovery, identical signed resubmission,
and receipt-only reuse after expiry. Funding checks cover review denial and
failed simulation without writes, both payment signatures and exact atomic
recipients/amounts, lost responses, encrypted group journaling, restart-safe
identical resubmission and confirmed receipt reuse without another deposit.
The actual wallet signatures are independently verified. Generic Algorand signing rejects the pinned BTC creation program before
approval, so it cannot bypass this flow. Page and approval layouts are checked at
360 and 1000 pixels.

BTC operations separately require explicit consent before querying shared and
ordinary wallet addresses through the configured backend. Deposit amounts and
recipients are derived from the signed agreement. Signed Bitcoin bytes are
encrypted before broadcast; an uncertain result can only resume the saved
payment. Confirmation evidence is refreshed from unspent outputs and chain
checkpoints; Ready and claim recheck mature funding before signing. Claim and
refund additionally require an explicit disclosure checkbox: their fixed-nonce
signature reveals the dedicated share to the node even during a failed
simulation. Punish neither unlocks a share nor refunds BTC. Recovery verifies an
actual confirmed counterparty settlement in its Algod block, reconstructs the
combined key only inside Zebgen, and sweeps the agreed output to the selected
ordinary same-network wallet without shared-key change. Signed Algorand groups
and recovery payments are also saved before simulation/broadcast, with exact
receipt reuse after restart. Private key buffers are wiped on exit.

By default all chain RPC is intercepted locally, including simulation and
submission responses; no chains are mined or mutated. This mode exercises BTC
deposit denial/review, signed persistence, lost-response restart, confirmation
progression and refusal of Ready before maturity. To exercise actual
browser-approved deployment, ALGO funding, Ready, claim and BTC recovery on a fresh disposable AVM
with cached images only:

```sh
SWAP_URL=http://127.0.0.1:5289 npm run test:bitcoin:swap-ui:avm
```

This mode funds only the two disposable browser-generated Algorand identities,
submits the real wallet-signed creation, drops its response, restarts Ali's
profile and independently checks the confirmed application and exact agreed
state. It then funds the escrow with exactly 5 ALGO and its locally derived
sponsor with 0.21 ALGO in one real wallet-signed group, loses the response and
recovers the receipt after restart without another deposit. It advances only
that owned chain and verifies deployment and funding
receipt reuse past the original transactions' last valid rounds without
rebroadcast, then uses local Bitcoin RPC fixtures to exercise deposit,
confirmations, Ready, revealing claim and recovery. Other endpoints
remain blocked; existing chains and wallet profiles are untouched.

For the same real browser flow with actual Bitcoin consensus as well:

```sh
SWAP_URL=http://127.0.0.1:5289 npm run test:bitcoin:swap-ui:regtest

# All six native funded browser branches, serially:
SWAP_URL=http://127.0.0.1:5289 BITCOIN_UI_SCENARIO=all npm run test:bitcoin:swap-ui:regtest
```

This mode uses cached images only and a fresh owned Bitcoin regtest. A bounded
loopback Esplora-shaped test bridge reads that Core's actual UTXOs, blocks, raw
transactions and mempool; signing still happens in the real extension. It mines
only disposable coinbases, broadcasts the wallet deposit, deliberately loses its
response, restarts Xin, confirms it six blocks, approves Ready and an explicitly
revealing claim, and sweeps BTC after verified share recovery. Independent Core
checks require the original output to be spent and the sweep confirmed. This
Ready-claim-recovery branch is the default. The six-branch browser matrix passes
on the rebuilt extension: `ready-claim`, `timeout-claim`, `leaky-refund`,
`leaky-refund-at-t0`, `ready-punish-refund`, and `timeout-punish-refund`.
`BITCOIN_UI_SCENARIO` also selects one exact branch; unknown names are rejected,
and nondefault branches require both disposable chains. Test offers use the real
300/300-round page inputs without changing signed 100-round safety margins.
Timeout claim advances past `t0`; the boundary refund must confirm exactly at
`t0`; punish confirms at or after `t1`. All terminal receipts independently
require the expected selector, sender, application deletion and empty escrow and
sponsor accounts. Both revealing actions reject approval without the disclosure
checkbox before signing, simulation or broadcasting. Claim lets Ali recover BTC;
leaky refund lets Xin recover it. Both sweeps spend the actual deposit and confirm
in Core. Both punish branches carry no signature argument, reject recovery for
both parties, and leave the actual BTC output unspent with an empty mempool.
The final six-case run passes in approximately 15 minutes using disposable
profiles, blocked public endpoints and no manual-chain changes.
The separate native-helper/Core regtest also verifies public static swap
descriptor import and reopening without another historical scan. Core's normalized
full-history timestamp of 1 is accepted alongside 0.

The wallet's native and ASA BTC artifacts are generated from the same clean protocol
commit as its pinned shared library. `node scripts/package-bitcoin-contract.mjs
--check` in `zebgen-wallet` recompiles and checks the artifact, schema, source
tree, compiler version and program hashes, plus sponsor template substitution
against four independently compiled uint64-boundary fixtures. Application verification independently
checks bytecode, creator, schema, both parties' keys, deadlines, and readiness.
Encrypted deployment, funding and lifecycle journals are included in swap backups and require the
matching accepted agreement and private share before restoration; signed
transactions are reverified before any write. Funding journals also require the
matching signed deployment journal and exact phase-specific group. Native funding
retains its two-payment group; ASA funding additionally requires the signed
initialization journal for the same app, deployment, agreement and origin. A backup taken before deployment
is not evidence that the agreement has never been used on-chain.

Lifecycle backups verify exact approved groups and signatures, Bitcoin witnesses,
party/origin/network bindings and dependencies before restoration writes. An
ordinary wallet's recovery phrase remains a separate backup; resuming a saved
deposit or sweep requires selecting its original wallet.

The backup registry names its active chain adapters explicitly:
`lib/monero/wallet/swapBackup.ts` and `lib/bitcoin/wallet/swapBackup.ts`.
The misleading `legacySwapBackup` name and unused Bitcoin compatibility re-export
were removed; current Monero record validation and restore behavior are retained.

Public networks, actual Bitcoin reorg injection, competing browser approvals,
stale-backup reuse and ASA/BTC remain uncertified. The existing six-case funded
native gate remains separate evidence alongside the wallet/provider/browser
matrix.

## ASA/BTC Deployment Foundation

The contract packager now independently compiles and checks `NativeLeakSwap.json`
and `AsaLeakSwap.json`, including each contract's own sponsor template and four
uint64-boundary substitution fixtures. The pinned ASA approval program is 2352
bytes, uses six integer and four byte-slice globals, and requires one extra
program page. Native bytecode and sponsor fixtures are unchanged.

The pure deployment builder selects bytecode, schema, page count and ABI from the
authenticated escrow kind. ASA creation binds the exact asset ID and quantity.
Live application validation checks those values and the initialization flag;
Ready before initialization is rejected. Deployment journals revalidate the
complete transaction, and generic Algorand signing rejects creation of either
Bitcoin contract outside wallet-owned review. Focused mutation tests cover asset,
quantity, bytecode, schema, pages, state, signatures, origin, validity and fees.
Both artifact reproducibility checks, the wallet typecheck and all 438 unit
tests pass.

This is not enabled ASA/BTC runtime deployment or funded ASA certification. The
wallet's ASA deployment guard remains in place. Initialization, funding,
settlement, recovery and ASA offer-page integration are implemented as described
below. Runtime deployment review, funded ASA AVM contract checks and the
explicitly test-curated ASA wallet/browser and BTC recovery matrix are now
implemented. Public-network certification remains necessary before enabling
production ASA/BTC deployment. No XMR/BTC path is introduced.

## ASA/BTC Initialization and Funding

The wallet now has two separately approved and encrypted phases. Initialization
uses the contract-required two-transaction group: exactly 0.2 ALGO to the escrow,
followed by `initializeEscrow(pay)void` with the signed asset in foreign resources.
Fees cover both outer transactions and the inner opt-in. The later funding group
transfers the exact signed ASA quantity and funds the ASA-specific sponsor; it
cannot initialize and deposit in one group.

`leakswapBitcoinInitialization:` stores the initialization journal separately from
`leakswapBitcoinFunding:`. Phase selection requires both exact confirmed
initialization transactions, in the same round and inside their original
validity interval, with matching signed journal bytes. Lost responses and restart
reuse the exact saved group; an expired unconfirmed reservation cannot become a
replacement deposit. A historical initialization receipt is verified against the
hard fee ceiling, not charged against the later funding approval's fee cap.

Before either phase signs or broadcasts, fresh application identity/state, asset
metadata, source holding, unfrozen status, quantity, escrow holding and sponsor
balance must match. Funding requires initialized state, an empty unfrozen ASA
holding, the exact escrow reserve and an empty sponsor. Storage failure prevents
broadcast. No swap share is unlocked and no Bitcoin address is queried. Existing
native journal keys and funding groups are preserved.

Backups include the initialization namespace and validate signed deployment and
initialization dependencies before any restore write. Missing, crossed or
phase-substituted journals fail closed. Approval rendering separates the escrow
opt-in reserve from the asset deposit and computes ALGO debit only from payments
and fees. Page receipts distinguish initialized from funded state.

Verification passes: 15 focused lifecycle/approval tests, 11 backup tests, 34
handshake tests, all 443 wallet unit tests, 46 page workflow tests, wallet/page
typechecks and the rebuilt native Ready-claim browser regression with real
disposable AVM and owned Core (~167 seconds). The new ASA phase tests use
controlled dependencies; they are not funded ASA AVM/browser certification.
The earlier six-case native matrix remains separate evidence. Saved profiles,
manual chains and public endpoints are untouched.

## ASA/BTC Settlement and Recovery

The lifecycle runtime now recognizes authenticated ASA agreements while wallet
deployment remains gated. The builder uses the ASA terminal ABI:
`leakyClaim(byte[])void`, `leakyRefund(byte[])void`, and `punishRefund()void`.
Ready retains `setReady(pay)void`. Every ASA call binds the agreed foreign asset
and the ASA-specific sponsor. A terminal recipient without a holding gets a
zero-amount self-transfer between sponsor and app call, with all opt-in fields
reconstructed and verified. Pooled refund/punish fees are bounded at eight
minimum fees, or nine with opt-in. Claim reserves nine minimum fees for the
conditional treasury transfer, or ten with opt-in; Ready retains two. The
claim-specific correction was established by funded AVM execution below.

Before share unlock, the runtime rechecks app identity/initialization, asset
metadata, unfrozen escrow/recipient holdings, reserve, sponsor and recipient ALGO
minimum balance. Deposit, Ready and claim require the exact agreed ASA funding.
Refund/punish may close a smaller remaining holding, whose actual amount is
shown in review. Changes to the reviewed holding or opt-in decision require a
new review. Claim/refund retain explicit disclosure approval; punish and Ready
never unlock a share.

Journals verify every member of two- or three-transaction groups, including the
sponsor signature, optional opt-in signature and final app-call signature.
Confirmed retries reuse the final app-call receipt after app deletion and
validity expiry without another signature or broadcast. Recovery accepts only
the agreement-specific confirmed counterparty selector and reconstructs its
actual block inclusion; native selectors cannot substitute for ASA selectors.
Both ASA recovery directions exercise local share combination, a zero-change
BTC sweep, encrypted backup verification and lost-response restart reuse.

Approval facts name the ASA and actual holding, optional 0.1 ALGO opt-in minimum
balance, reserve return to Ali, and conditional 0.5% claim fee. The share
disclosure checkbox remains unchecked until explicitly selected.

Verification passes: 20 focused lifecycle tests, all 448 wallet unit tests,
wallet typecheck, editor diagnostics, and the rebuilt actual native
Ready-claim-recovery browser regression (~168 seconds) with disposable AVM and
owned Core. Controlled ASA cases cover Ready/timeout claims, leaky refund, both
punish states, with/without recipient opt-in, signed-group tampering, fresh
pre-disclosure rejection and confirmed receipt reuse. These are not funded ASA
AVM/browser certification. The six-case native browser matrix from the earlier
milestone remains separate evidence. No saved profile or manual chain changed.

## ASA/BTC Offer Page

The shared pair selector now passes its curated Algorand asset into the Bitcoin
agreement wizard. Offers bind the asset ID, exact decimal-to-base-unit quantity,
six-decimal precision, conditional ASA claim fee and reserve return to Ali. The
page rechecks network curation rather than accepting arbitrary asset IDs. Native
ALGO terms and fee defaults remain unchanged.

Wallet-returned authenticated offers and acceptances determine the asset labels
for funding and settlement, including an ASA acceptance opened from an initially
ALGO-selected wizard. ASA defaults allow the 3,000-microALGO initialization group
and 10,000-microALGO claim group with recipient opt-in; the wallet still owns
the exact phase, transaction construction and approval.

All 47 page workflow browser tests pass. The new case verifies curated USDC/BTC
terms, exact units, precision rejection, native defaults, authenticated ASA
acceptance labels, Back navigation and desktop/mobile layout. These tests use
intercepted Algod responses and a provider spy, not funded ASA AVM transactions.
The wallet ASA deployment guard remains in place; saved Chromium profiles,
wallets, node selections and manual chains are unchanged.

## ASA/BTC Deployment Review and Funded AVM Checks

Read-only deployment preparation now supports authenticated ASA agreements.
Creator reserve is derived from the pinned schema and extra program pages:
0.3855 ALGO for native and 0.571 ALGO for ASA. The wallet checks available ALGO
against that reserve plus the deployment fee and independently queries the
agreed asset ID, six-decimal precision, default freeze state and the holder's
unfrozen quantity. Execution rechecks resources before simulation and signing.
Confirmed signed deployment journals still reopen after expiry, depleted
balances or application deletion without reserving another creator balance.
The approval names the exact ASA and quantity, reserve return to Ali and correct
creator minimum balance. New ASA deployment submission remains blocked.

The existing ASA LocalNet fixture generator now accepts a secp256k1 variant.
Its AST transformation retains production cryptography and changes only test
curation and treasury selection, plus class naming and relative import paths.
Production source, wallet artifacts and provenance are unchanged. The production
contract still rejects an uncurated LocalNet asset even with a USDC ticker.

The funded matrix initially exposed a one-minimum-fee claim shortfall when the
conditional treasury transfer was included. Wallet policy, recipient
affordability, signed-journal validation and page defaults now use nine minimum
fees for ASA claim, ten with opt-in. Refund/punish remain eight or nine; native
fees are unchanged. One-microALGO-short claim limits reject before share unlock.

Verification: all 454 wallet unit tests, 47 page workflow tests, typechecks and
both artifact reproducibility checks pass. Both funded ASA AVM matrices pass
64 checks total, including 32 secp256k1 checks at exact wallet fees and the
Algod-observed 0.571 ALGO creator reserve. Coverage includes treasury states,
recipient opt-in, frozen-account rollback, deadline boundaries, real claim and
refund share extraction, punish without a share, and emptied/deleted escrow and
sponsor. The rebuilt native Ready-claim-BTC-recovery browser test also passes
(~168 seconds). These ASA checks are contract-level tests with explicit test
curation, not a full ASA wallet/browser and funded BTC recovery certification.
Saved profiles, wallet storage, node settings and manual chains are untouched.

## Disposable ASA/BTC Browser Matrix

The funded browser matrix now passes all six ASA/BTC branches: Ready claim,
timeout claim, leaky refund, leaky refund exactly at `t0`, Ready punish and
timeout punish. It uses real extension-generated keys, approvals and signatures,
an owned disposable Algod and cached Bitcoin Core regtest. The temporary Vite
server explicitly sets `VITE_BETA_PAGE=true` so LocalNet is available; production
network visibility and the saved manual preview are unchanged.

The distinct `leakswap-disposable-asa-bitcoin-browser-test` fixture adds only its
exact local asset/genesis, replaces compiled ASA approval/clear programs and the
treasury account in memory, and bypasses exactly the expected deployment guard
in the temporary development bundle. Schema and sponsor metadata remain pinned.
Production mode, non-disposable output, public genesis identities, nonlocal
endpoints and transform drift are rejected. The XMR fixture cannot activate
these Bitcoin overrides. Node-side validators use matching in-memory transforms;
the production artifact and treasury source are asserted unchanged on disk.

Each branch exercises asset opt-in, authenticated offer/acceptance, deployment,
initialization, funding, response loss and restart. Confirmed initialization
advances directly to funding without a second initialization submission. The
checks cover recipient opt-in, exact ASA recipient/treasury deltas, claim-only
0.5% fees, exact Algorand group fees and ordinary signatures. Claims and leaky
refunds recover the counterparty share from confirmed settlement and confirm an
ordinary BTC sweep. Both punish cases reject recovery for both parties and leave
the original BTC output unspent. Disclosure approval remains required and off
by default; all public or unrelated background HTTP requests stay blocked.

From the workspace root:

```sh
BITCOIN_UI_SCENARIO=all VITE_BETA_PAGE=true node --experimental-transform-types --no-warnings --test zebgen-wallet/tests/bitcoinAsaSwapUi.test.mjs
BITCOIN_UI_SCENARIO=all npm --prefix zebgen-wallet run test:bitcoin:swap-ui:regtest
```

Results: all six ASA branches pass (~13 minutes), all six rebuilt native ALGO
branches pass (~15 minutes), and all 10 browser-infrastructure tests pass.
No public requests, saved-profile changes or manual-chain changes were made.
Production ASA submission remains blocked: this explicit LocalNet curation is
not public-network certification. Reorg injection, competing approvals and
stale-backup reuse remain separate release gates. No README progress is added.

## Implementation Roadmap

1. Integrate the authenticated BTC contexts into wallet-owned approval, encrypted
   dedicated share inventory, agreements and backups. Preserve the separate
   domains and possession-proof requirements; reject substitutions independently
   of the page. Keep existing Monero parsing intact. Validate and commit the
   canonical shared source before refreshing the wallet's provenance-pinned
   archive; do not bypass the packaging helper's dirty-source guard.
2. Integrate a pinned, reviewed `@scure/btc-signer` release into Zebgen for
   P2WPKH address derivation, raw-transaction validation, PSBT handling and ordinary
   Bitcoin signing. Reuse the existing noble/scure family; do not hand-write a
   transaction serializer or coin-selection algorithm. Review audit coverage and
   changes since audit, especially unaudited coin selection. Validate actual
   previous transactions/outpoints, amounts and scripts before displaying fees or
   signing; reject unsupported sighash modes and hostile PSBT fields.
3. Add separate chain transports behind a small Bitcoin adapter. Esplora supports
   indexed address history, UTXOs, raw transactions, output spend status, fees and
   broadcast. Bitcoin Core RPC is suitable for owned local regtest nodes and
   watch-only descriptors; `txindex` alone is not an address index. Never expose
   RPC credentials to the swap page. Network identity must be verified before
   signing/broadcast, not inferred from a localhost URL or an address prefix.
4. Start public testing with Signet, retain Mainnet and Testnet4 as distinct
   identities, and use regtest for deterministic local mining. Testnet3, Testnet4
   and Signet can share address encodings and must not be conflated. Reference
   Esplora endpoints are `https://blockstream.info/api`,
   `https://blockstream.info/signet/api`, and
   `https://blockstream.info/testnet4/api`; availability, CORS, limits and independent
   backend corroboration still need live read-only evaluation. Core supports
   `-testnet4` from 28.0. Pin a supported Core release for owned regtest testing;
   ask before downloading any uncached node image or large chain data.
5. Replace Monero timing presets with chain-aware policies. Bitcoin's ten-minute
   target is not a confirmation-time guarantee. Choose signed confirmation and
   safety-margin policies before deployment; convert planning durations to
   Algorand round windows conservatively. Recheck the actual signed deadlines
   before funding. Require sufficient confirmations on unspent escrow outputs
   before Ready, and handle stale tips, reorgs, replaced deposits, coinbase
   maturity, low fees, spent outpoints and recovery-sweep fee reserves. A mempool
   transaction is not funded confirmation.
6. Extend Zebgen's chain/account/network navigation and encrypted inventory to
   Algorand, Monero and Bitcoin using the existing UI conventions. Add Bitcoin
   receive/send, UTXO-aware balances, pending/confirmed activity, fee rates,
   wallet-owned approval and recovery/sweep. Keep normal wallet keys separate
   from dedicated swap shares. Bitcoin has no view-key UI. Use existing backup,
   reauthentication, origin isolation and persistence protections.
7. Extend the swap page to choose the external chain and show chain-specific
   network, amount, confirmations, funding progress and deadlines. The wallet
   verifies the contract variant, scripts and funding evidence independently;
   page-provided evidence cannot authorize signing by itself. Preserve the
   existing ALGO/ASA fee, sponsor, reserve and settlement behavior.

## Funded release gates

Use isolated Algod plus Bitcoin Core regtest and real browser extension signing.
Execute Ready claim, timeout claim, funded leaky refund, Ready punish and timeout
punish for both native ALGO and ASA escrows. Claims/refunds must recover the
correct combined Bitcoin key, broadcast an ordinary sweep, and independently
confirm destination receipt with exact input/output/fee accounting. Punish must
reveal no share and must not permit unilateral BTC recovery; it does not create
an automatic Bitcoin refund path.

Also exercise ASA conditional fees, cross-network/key/agreement substitution,
rogue-key proofs, changed/spent/replaced deposits, low fees, reorgs, response loss,
restart/backup recovery, competing tabs and chain/account changes. Distinguish
Docker/node startup failures from AVM, wallet-signing and Bitcoin-consensus
failures. Unit counts and the crypto AVM probe are not funded BTC certification.

Only package/pin generated artifacts and update dependent repository references
after their corresponding validation gates. This foundation is not enabled in
the wallet or page and is not ready for public funding.

## Primary references

- [Scure Bitcoin signer, API and security scope](https://github.com/paulmillr/scure-btc-signer)
- [Esplora APIs and published network endpoints](https://github.com/Blockstream/esplora/blob/master/API.md)
- [Bitcoin Core 28.0: Testnet4 and RPC changes](https://bitcoincore.org/en/releases/28.0/)
