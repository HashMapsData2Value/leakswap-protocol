import { bytesToHex, numberToBytesBE } from '@noble/curves/abstract/utils';
import { ed25519 } from '@noble/curves/ed25519';
import { getSecp256k1PublicKey, leakySignSecp256k1, combineSecp256k1PublicKeys } from './secp256k1';
import { canonicalOffer, decodeHandshake } from './swapHandshake';
import {
  bitcoinKeyProofDigest,
  createBitcoinKeyProof,
  verifyBitcoinKeyProof,
  type BitcoinKeyProofContext,
  bitcoinHandshakeAlgoAddress,
  canonicalBitcoinOffer,
  bitcoinOfferDigest,
  bitcoinProofContext,
  bitcoinHandshakeSigningBytes,
  bitcoinFundingScript,
  verifyBitcoinHandshake,
  verifyBitcoinSwapAgreement,
  encodeBitcoinHandshake,
  decodeBitcoinHandshake,
  BITCOIN_GENESIS_HASHES,
  BITCOIN_DEFAULT_SIGNET_CHALLENGE,
  type BitcoinSwapOffer,
  type BitcoinSwapAgreement,
  type BitcoinSwapAcceptance,
} from './bitcoinSwapHandshake';

const privateKey = numberToBytesBE(1n, 32);
const context: BitcoinKeyProofContext = {
  role: 'ali',
  contextDigest: '01'.repeat(32),
  algoAddress: bitcoinHandshakeAlgoAddress(ed25519.getPublicKey(numberToBytesBE(10n, 32))),
  publicKey: bytesToHex(getSecp256k1PublicKey(privateKey)),
};

test('ordinary possession signatures verify without leaking a settlement share', () => {
  const signature = createBitcoinKeyProof(context, privateKey);
  expect(() => verifyBitcoinKeyProof(context, signature)).not.toThrow();
  expect(() => createBitcoinKeyProof(context, numberToBytesBE(2n, 32))).toThrow('does not match');
});

test('possession proofs reject role, identity, context and key substitutions', () => {
  const signature = createBitcoinKeyProof(context, privateKey);
  for (const patch of [
    { role: 'xin' as const },
    { algoAddress: bitcoinHandshakeAlgoAddress(ed25519.getPublicKey(numberToBytesBE(11n, 32))) },
    { contextDigest: '02'.repeat(32) },
    { publicKey: bytesToHex(getSecp256k1PublicKey(numberToBytesBE(2n, 32))) },
  ])
    expect(() => verifyBitcoinKeyProof({ ...context, ...patch }, signature)).toThrow();
});

test('a mathematically valid fixed-nonce signature is never a possession proof', () => {
  const signature = bytesToHex(leakySignSecp256k1(bitcoinKeyProofDigest(context), privateKey));
  expect(() => verifyBitcoinKeyProof(context, signature)).toThrow('Invalid or leaky');
});

test('possession contexts and signatures reject extra fields and malformed encodings', () => {
  expect(() => bitcoinKeyProofDigest({ ...context, privateKey } as BitcoinKeyProofContext)).toThrow(
    'fields',
  );
  expect(() => bitcoinKeyProofDigest({ ...context, contextDigest: '01' })).toThrow('context');
  expect(() => verifyBitcoinKeyProof(context, '00'.repeat(63))).toThrow('Invalid or leaky');
  expect(() => verifyBitcoinKeyProof(context, '00'.repeat(64))).toThrow('Invalid or leaky');
});

const aliIdentity = numberToBytesBE(10n, 32);
const xinIdentity = numberToBytesBE(11n, 32);
const xinShare = numberToBytesBE(2n, 32);

function offer(asa = false): BitcoinSwapOffer {
  return canonicalBitcoinOffer({
    chain: 'bitcoin',
    curve: 'secp256k1',
    offerId: '01'.repeat(16),
    createdAt: 1,
    createdRound: 100,
    deadlineUnit: 'round',
    algoGenesisHash: 'SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=',
    bitcoin: {
      network: 'signet',
      genesisHash: BITCOIN_GENESIS_HASHES.signet,
      signetChallenge: BITCOIN_DEFAULT_SIGNET_CHALLENGE,
    },
    escrow: asa
      ? {
          contract: 'asa-secp256k1',
          asset: { id: '10458941', amount: '1000001', decimals: 6 },
          feePolicy: 'asa-0.5%-if-eligible',
          reservePolicy: 'return-to-ali',
        }
      : {
          contract: 'algo-secp256k1',
          amount: '1000000',
          feePolicy: 'algo-0.5%-if-eligible',
          reservePolicy: 'settlement-recipient',
        },
    satoshis: '100000',
    t0: 1000,
    t1: 2000,
    policy: { confirmations: 6, fundingSafetyRounds: 500, claimSafetyRounds: 500 },
    aliAlgoAddress: bitcoinHandshakeAlgoAddress(ed25519.getPublicKey(aliIdentity)),
    aliPublicKey: bytesToHex(getSecp256k1PublicKey(privateKey)),
  });
}

function signedOffer(payload = offer()): BitcoinSwapAgreement['offer'] {
  const possessionProof = createBitcoinKeyProof(
    bitcoinProofContext('bitcoin-invite', payload),
    privateKey,
  );
  return {
    kind: 'bitcoin-invite',
    payload,
    possessionProof,
    signature: bytesToHex(
      ed25519.sign(
        bitcoinHandshakeSigningBytes('bitcoin-invite', payload, possessionProof),
        aliIdentity,
      ),
    ),
  };
}

function signedAcceptance(
  invite: BitcoinSwapAgreement['offer'],
  share = xinShare,
  patch: Partial<BitcoinSwapAcceptance> = {},
): BitcoinSwapAgreement['acceptance'] {
  const publicKey = getSecp256k1PublicKey(share);
  const combined = combineSecp256k1PublicKeys(
    getSecp256k1PublicKey(privateKey),
    getSecp256k1PublicKey(xinShare),
  );
  const payload: BitcoinSwapAcceptance = {
    chain: 'bitcoin',
    curve: 'secp256k1',
    offerDigest: bitcoinOfferDigest(invite.payload),
    xinAlgoAddress: bitcoinHandshakeAlgoAddress(ed25519.getPublicKey(xinIdentity)),
    xinPublicKey: bytesToHex(publicKey),
    fundingScript: bitcoinFundingScript(bytesToHex(combined)),
    ...patch,
  };
  const possessionProof = createBitcoinKeyProof(
    bitcoinProofContext('bitcoin-accept', payload),
    share,
  );
  return {
    kind: 'bitcoin-accept',
    payload,
    possessionProof,
    signature: bytesToHex(
      ed25519.sign(
        bitcoinHandshakeSigningBytes('bitcoin-accept', payload, possessionProof),
        xinIdentity,
      ),
    ),
  };
}

for (const asa of [false, true]) {
  test(`${asa ? 'ASA' : 'ALGO'} BTC agreements authenticate both roles and round-trip tagged transport`, async () => {
    const invite = signedOffer(offer(asa));
    const accepted = signedAcceptance(invite);
    expect(() => verifyBitcoinSwapAgreement({ offer: invite, acceptance: accepted })).not.toThrow();
    for (const message of [invite, accepted]) {
      const encoded = encodeBitcoinHandshake(message);
      expect(decodeBitcoinHandshake(encoded)).toEqual(message);
      expect(() => decodeBitcoinHandshake(encoded.slice(0, -1))).toThrow('damaged');
      await expect(decodeHandshake(encoded)).rejects.toThrow();
    }
    expect(() => canonicalOffer(invite.payload)).toThrow();
  });
}

test('P2WPKH funding scripts use compressed public keys and the known generator HASH160 vector', () => {
  expect(bitcoinFundingScript(context.publicKey)).toBe(
    '0014751e76e8199196d454941c45d1b3a323f1433bd6',
  );
});

test('validly signed acceptance cannot substitute the combined script or offer digest', () => {
  const invite = signedOffer();
  for (const patch of [
    { fundingScript: bitcoinFundingScript(context.publicKey) },
    { offerDigest: 'ff'.repeat(32) },
  ]) {
    const acceptance = signedAcceptance(invite, xinShare, patch);
    expect(() => verifyBitcoinHandshake(acceptance)).not.toThrow();
    expect(() => verifyBitcoinSwapAgreement({ offer: invite, acceptance })).toThrow();
  }
});

test('even possession-proven duplicate or inverse shares cannot create a funded agreement', () => {
  const invite = signedOffer();
  for (const share of [
    privateKey,
    numberToBytesBE(
      BigInt('0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364140'),
      32,
    ),
  ]) {
    const acceptance = signedAcceptance(invite, share);
    expect(() => verifyBitcoinHandshake(acceptance)).not.toThrow();
    expect(() => verifyBitcoinSwapAgreement({ offer: invite, acceptance })).toThrow();
  }
});

test('outer Algorand identity signatures cannot be borrowed from another owner', () => {
  const invite = signedOffer();
  const wrongSignature = bytesToHex(
    ed25519.sign(
      bitcoinHandshakeSigningBytes(invite.kind, invite.payload, invite.possessionProof),
      xinIdentity,
    ),
  );
  expect(() => verifyBitcoinHandshake({ ...invite, signature: wrongSignature })).toThrow(
    'identity signature',
  );
  expect(() =>
    canonicalBitcoinOffer({ ...invite.payload, aliAlgoAddress: 'A'.repeat(58) }),
  ).toThrow('checksum');
});

test('signed BTC context rejects amount, network, deadline, key and policy substitutions', () => {
  const invite = signedOffer();
  for (const patch of [
    { satoshis: '100001' },
    { t0: 1001 },
    { t1: 2001 },
    { offerId: '02'.repeat(16) },
    { policy: { ...invite.payload.policy, confirmations: 7 } },
    { aliPublicKey: bytesToHex(getSecp256k1PublicKey(xinShare)) },
    {
      bitcoin: {
        network: 'testnet4' as const,
        genesisHash: BITCOIN_GENESIS_HASHES.testnet4,
        signetChallenge: '',
      },
    },
  ])
    expect(() =>
      verifyBitcoinHandshake({ ...invite, payload: { ...invite.payload, ...patch } }),
    ).toThrow();
});

test('offer parsing rejects unsupported chains, custom signets, malformed amounts and unsafe signed windows', () => {
  const payload = offer();
  for (const patch of [
    { chain: 'monero' },
    { curve: 'ed25519' },
    { privateViewKey: '01'.repeat(32) },
    { satoshis: '0' },
    { satoshis: '010' },
    { satoshis: '2100000000000001' },
    { bitcoin: { ...payload.bitcoin, genesisHash: BITCOIN_GENESIS_HASHES.testnet4 } },
    { bitcoin: { ...payload.bitcoin, signetChallenge: '51' } },
    {
      bitcoin: {
        network: 'testnet' as const,
        genesisHash: BITCOIN_GENESIS_HASHES.testnet4,
        signetChallenge: '',
      },
    },
    { policy: { ...payload.policy, confirmations: 0 } },
    { policy: { ...payload.policy, fundingSafetyRounds: 901 } },
    { policy: { ...payload.policy, claimSafetyRounds: 1001 } },
    { escrow: { ...payload.escrow, reservePolicy: 'return-to-xin' } },
  ])
    expect(() => canonicalBitcoinOffer({ ...payload, ...patch })).toThrow();
});

test('ASA BTC terms reject uncurated assets, changed precision and crossed public networks', () => {
  const payload = offer(true);
  if (payload.escrow.contract !== 'asa-secp256k1') throw new Error('Expected ASA fixture');
  for (const asset of [
    { ...payload.escrow.asset, id: '31566704' },
    { ...payload.escrow.asset, decimals: 5 },
    { ...payload.escrow.asset, amount: '0' },
  ]) {
    expect(() =>
      canonicalBitcoinOffer({ ...payload, escrow: { ...payload.escrow, asset } }),
    ).toThrow();
  }
  expect(() =>
    canonicalBitcoinOffer({
      ...payload,
      bitcoin: {
        network: 'mainnet',
        genesisHash: BITCOIN_GENESIS_HASHES.mainnet,
        signetChallenge: '',
      },
    }),
  ).toThrow('network pair');
});

for (const network of ['mainnet', 'testnet4', 'regtest'] as const) {
  test(`native BTC offers preserve the exact ${network} chain identity`, () => {
    const payload = offer();
    const algoGenesisHash =
      network === 'mainnet'
        ? 'wGHE2Pwdvd7S12BL5FaOP20EGYesN73ktiC1qzkkit8='
        : network === 'regtest'
          ? 'CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQk='
          : payload.algoGenesisHash;
    const checked = canonicalBitcoinOffer({
      ...payload,
      algoGenesisHash,
      bitcoin: { network, genesisHash: BITCOIN_GENESIS_HASHES[network], signetChallenge: '' },
    });
    expect(checked.bitcoin.network).toBe(network);
    expect(checked.bitcoin.genesisHash).toBe(BITCOIN_GENESIS_HASHES[network]);
    expect(() =>
      canonicalBitcoinOffer({
        ...checked,
        bitcoin: { ...checked.bitcoin, genesisHash: BITCOIN_GENESIS_HASHES.signet },
      }),
    ).toThrow('context');
  });
}
