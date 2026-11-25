import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, numberToBytesBE } from '@noble/curves/abstract/utils';
import { webcrypto } from 'node:crypto';
import {
  buildHandshakeUrl,
  encodeHandshake,
  handshakeSigningBytes,
  offerDigest,
  type AlgoSwapOffer,
  type AsaSwapOffer,
  type Handshake,
  type SwapAcceptance,
} from './swapHandshake';
import {
  bitcoinFundingScript,
  bitcoinHandshakeAlgoAddress,
  bitcoinHandshakeSigningBytes,
  bitcoinOfferDigest,
  bitcoinProofContext,
  createBitcoinKeyProof,
  encodeBitcoinHandshake,
  canonicalBitcoinOffer,
  BITCOIN_DEFAULT_SIGNET_CHALLENGE,
  BITCOIN_GENESIS_HASHES,
  type BitcoinHandshake,
  type BitcoinSwapAcceptance,
} from './bitcoinSwapHandshake';
import { buildHandshakeLink, parseHandshakeLinkParts } from './handshakeCodec';
import { combineSecp256k1PublicKeys, getSecp256k1PublicKey } from './secp256k1';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
const h = (value: string | Uint8Array) =>
  bytesToHex(sha256(typeof value === 'string' ? new TextEncoder().encode(value) : value));
const aliIdentity = numberToBytesBE(10n, 32);
const xinIdentity = numberToBytesBE(11n, 32);
const aliAddress = bitcoinHandshakeAlgoAddress(ed25519.getPublicKey(aliIdentity));
const xinAddress = bitcoinHandshakeAlgoAddress(ed25519.getPublicKey(xinIdentity));

// Frozen from the pre-refactor implementation: every handshake digest, signing
// payload, capsule and link must stay byte-identical across refactors.
const GOLDEN = {
  aliAddress: 'KJZFACA33TOC5AIB5S6U63RVG3TQ2FF6SH2FCUTTE24X2DPCBZIT3M5KPI',
  xinAddress: 'IOVOR2555W4WSQK5AIFQCIIRQARHEKSXO5MML6UI3TM5RIQRMUZ2QWUKEU',
  xmrAlgo: {
    offerDigest: '9ff9e5c37cc54e019093645e1dd6a66297d2726ce3ded26b80625b6e9a9d1c06',
    inviteSigningBytes: '9ff9e5c37cc54e019093645e1dd6a66297d2726ce3ded26b80625b6e9a9d1c06',
    acceptSigningBytes: '5ccd691f6b32d6ccb5911b2aa8a238e1e4b8ac86cfa70135753ea8ced1ac18a6',
    inviteCapsule: '4d036c5fee2a4519b7684049c1fb145e553352bc9fe0e7b5f13a8332642424ce',
    acceptCapsule: '33cc6748adc50d7dab677c2cf0912264aab147a9ace4201b721d2205e914a060',
    inviteLink: '178209a91b05106d9a8b4b789d30941788ff1623e70e142271d8563336e5275c',
    acceptLink: '998cabd2ec1cbdc1389b9706b1fb49bb353ac8639b80f41092b1c3d60a9a4b8f',
    sharedInviteLink: '178209a91b05106d9a8b4b789d30941788ff1623e70e142271d8563336e5275c',
  },
  xmrAsa: {
    offerDigest: '685365cf663f978178b6043f71b743c7f9023ddd65b703336cdefa18f7097227',
    inviteSigningBytes: '685365cf663f978178b6043f71b743c7f9023ddd65b703336cdefa18f7097227',
    acceptSigningBytes: '4e0663443d64255720801bd6ca7fca62172077bdb92d748b5656ee0e1829f37f',
    inviteCapsule: 'e2b21beb6d89906747d65181b836d75acfaf18cea6d1f7dbd8e7a0a359862616',
    acceptCapsule: 'cfe925e4f1ce4fc84bd9ee9dc8f2d612d9d3d0ec8205a0a753113045b9023917',
    inviteLink: 'fde0fe3f57f9ff33b849666e73ee2e83d2e0027722a28cb367f43800e0e8f77c',
    acceptLink: '0863b5bb9992e6213c24713e80536a64b2849375e5c20608fe3124993506eb83',
    sharedInviteLink: 'fde0fe3f57f9ff33b849666e73ee2e83d2e0027722a28cb367f43800e0e8f77c',
  },
  btcAlgo: {
    offerDigest: '3ed68b91c74e75a36b77a09ae976cbaf02b207cfc0b14b721af14dc9812a2cc4',
    inviteSigningBytes: '5b6caf04b6dbd99b3e01454baa355c41870e261848e80836cf5ecd0a37cee0a9',
    acceptSigningBytes: '0254969b90744cf84250020bd75264eb16b7614ac59a1577de1963d2bc96a31f',
    inviteCapsule: '30f18247fd0651a843347aaa6075bbc5551b73675557f0a4337ca78b73893ac8',
    acceptCapsule: '67e48f31a20b2acb5c2b64b3196d5cd08ded3dcdd03f62c7bb0625e6126f852d',
    inviteLink: 'f5418a19f337aaeba2c3c4f81a28f6b7c4a5ae3d13a6ac8c12a3c957cc96d53c',
    acceptLink: '0f23d6b1cb46a62332bae9c3b0006941ad4951ef2c82f25404949223d2071a92',
  },
  btcAsa: {
    offerDigest: 'c10aa8cc2e40bdf6e0e218405a5534ec2ec8a068b6c44a65252e57af4be7fbc2',
    inviteSigningBytes: 'a9a2597bd5388f91a1e714bdfaa3ddcdb8151aac6bd67795f40a4203a7395669',
    acceptSigningBytes: '37d7ed78854a8ead69c6134520342407f647ae0436f7d8d421f071426eeb1c1a',
    inviteCapsule: 'fd360808543e1300380e9f7001ea0e7f83117dcfe502dc8c9c9c9ee5234f3b6b',
    acceptCapsule: 'aaae8c0ad789cc7af90910b47d0612dcaaea21abcc3d1afac1e0607f48347b9f',
    inviteLink: 'edbb08893ecb377ea503e62ac936bff9c80ab74fde05161dea3aeb2b334039ab',
    acceptLink: '258c25a921129cf03624ff8179f281de1ff0aa00ffb06bdfea24e20e2ef1d0fe',
  },
};

async function vectors(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { aliAddress, xinAddress };

  const algo: AlgoSwapOffer = {
    offerId: '01'.repeat(16),
    createdAt: 1,
    deadlineUnit: 'round',
    createdRound: 100,
    moneroRestoreHeight: 42,
    algoGenesisHash: 'SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=',
    moneroNetwork: 'stagenet',
    algoAmount: '1000000',
    xmrAmount: '1000000000',
    t0: 1000,
    t1: 2000,
    aliAlgoAddress: aliAddress,
    aliPublicSpendKey: '02'.repeat(32),
    aliPrivateViewKey: '03'.repeat(32),
  };
  const { algoAmount: _drop, ...common } = algo;
  const asa: AsaSwapOffer = {
    ...common,
    contract: 'asa',
    asset: { id: '10458941', amount: '1000001', decimals: 6 },
    feePolicy: 'asa-0.5%-if-eligible',
    reservePolicy: 'return-to-ali',
  };
  for (const [name, payload] of [
    ['xmrAlgo', algo],
    ['xmrAsa', asa],
  ] as const) {
    const invite: Handshake = {
      kind: 'invite',
      payload,
      signature: bytesToHex(ed25519.sign(handshakeSigningBytes('invite', payload), aliIdentity)),
    };
    const digest = await offerDigest(payload);
    const acceptancePayload: SwapAcceptance = {
      offerDigest: digest,
      xinAlgoAddress: xinAddress,
      xinPublicSpendKey: '04'.repeat(32),
      xinPrivateViewKey: '05'.repeat(32),
      ...(name === 'xmrAsa' ? { contract: 'asa' as const } : {}),
    };
    const accept: Handshake = {
      kind: 'accept',
      payload: acceptancePayload,
      signature: bytesToHex(
        ed25519.sign(handshakeSigningBytes('accept', acceptancePayload), xinIdentity),
      ),
    };
    out[name] = {
      offerDigest: digest,
      inviteSigningBytes: h(handshakeSigningBytes('invite', payload)),
      acceptSigningBytes: h(handshakeSigningBytes('accept', acceptancePayload)),
      inviteCapsule: h(await encodeHandshake(invite)),
      acceptCapsule: h(await encodeHandshake(accept)),
      inviteLink: h(await buildHandshakeUrl('https://app.leakswap.com', invite)),
      sharedInviteLink: h(
        buildHandshakeLink(
          'https://app.leakswap.com',
          'XMR',
          'invite',
          await encodeHandshake(invite),
        ),
      ),
      acceptLink: h(await buildHandshakeUrl('https://app.leakswap.com', accept)),
    };
  }

  const aliShare = numberToBytesBE(1n, 32);
  const xinShare = numberToBytesBE(2n, 32);
  for (const name of ['btcAlgo', 'btcAsa'] as const) {
    const payload = canonicalBitcoinOffer({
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
      escrow:
        name === 'btcAsa'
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
      aliAlgoAddress: aliAddress,
      aliPublicKey: bytesToHex(getSecp256k1PublicKey(aliShare)),
    });
    const inviteProof = createBitcoinKeyProof(
      bitcoinProofContext('bitcoin-invite', payload),
      aliShare,
    );
    const invite: BitcoinHandshake = {
      kind: 'bitcoin-invite',
      payload,
      possessionProof: inviteProof,
      signature: bytesToHex(
        ed25519.sign(
          bitcoinHandshakeSigningBytes('bitcoin-invite', payload, inviteProof),
          aliIdentity,
        ),
      ),
    };
    const acceptancePayload: BitcoinSwapAcceptance = {
      chain: 'bitcoin',
      curve: 'secp256k1',
      offerDigest: bitcoinOfferDigest(payload),
      xinAlgoAddress: xinAddress,
      xinPublicKey: bytesToHex(getSecp256k1PublicKey(xinShare)),
      fundingScript: bitcoinFundingScript(
        bytesToHex(
          combineSecp256k1PublicKeys(
            getSecp256k1PublicKey(aliShare),
            getSecp256k1PublicKey(xinShare),
          ),
        ),
      ),
    };
    const acceptProof = createBitcoinKeyProof(
      bitcoinProofContext('bitcoin-accept', acceptancePayload),
      xinShare,
    );
    const accept: BitcoinHandshake = {
      kind: 'bitcoin-accept',
      payload: acceptancePayload,
      possessionProof: acceptProof,
      signature: bytesToHex(
        ed25519.sign(
          bitcoinHandshakeSigningBytes('bitcoin-accept', acceptancePayload, acceptProof),
          xinIdentity,
        ),
      ),
    };
    const inviteCapsule = encodeBitcoinHandshake(invite);
    const acceptCapsule = encodeBitcoinHandshake(accept);
    const link = (kind: 'invite' | 'accept', capsule: string) => {
      const built = buildHandshakeLink('https://app.leakswap.com', 'BTC', kind, capsule);
      expect(parseHandshakeLinkParts(built)).toEqual({ chain: 'BTC', kind, capsule });
      return built;
    };
    out[name] = {
      offerDigest: bitcoinOfferDigest(payload),
      inviteSigningBytes: h(bitcoinHandshakeSigningBytes('bitcoin-invite', payload, inviteProof)),
      acceptSigningBytes: h(
        bitcoinHandshakeSigningBytes('bitcoin-accept', acceptancePayload, acceptProof),
      ),
      inviteCapsule: h(inviteCapsule),
      acceptCapsule: h(acceptCapsule),
      inviteLink: h(link('invite', inviteCapsule)),
      acceptLink: h(link('accept', acceptCapsule)),
    };
  }
  return out;
}

test('handshake wire formats stay byte-identical for XMR and BTC, ALGO and ASA', async () => {
  expect(await vectors()).toEqual(GOLDEN);
});
