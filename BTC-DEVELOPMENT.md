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
  not yet funded settlement coverage for either BTC contract variant.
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
- Wallet encrypted share inventory, approval/signing, backups, Bitcoin adapters,
  transaction signing and page integration are still pending. The wallet's
  committed-source archive and the page's protocol gitlink are unchanged; no
  BTC commits, pushes, public enablement or funded BTC certification yet.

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

## Next implementation stages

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
