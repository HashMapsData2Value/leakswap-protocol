import { sha256, sha512_256 } from '@noble/hashes/sha2';
import { ripemd160 } from '@noble/hashes/legacy';
import { ed25519 } from '@noble/curves/ed25519';
import { secp256k1 } from '@noble/curves/secp256k1';
import { base32, base64, base64url } from '@scure/base';
import { bytesToHex, hexToBytes } from '@noble/curves/abstract/utils';
import { requireCuratedAsset } from './algorandAssets';
import {
  getSecp256k1PublicKey,
  scalarSignSecp256k1,
  verifySecp256k1Signature,
  SECP256K1_LEAKY_R_HEX,
  combineSecp256k1PublicKeys,
} from './secp256k1';

export interface BitcoinKeyProofContext {
  role: 'ali' | 'xin';
  contextDigest: string;
  algoAddress: string;
  publicKey: string;
}

function exactFields(value: unknown, fields: string[]): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(',') !== [...fields].sort().join(',')
  ) {
    throw new Error('Invalid Bitcoin swap fields.');
  }
}

export function bitcoinHandshakeAlgoAddress(publicKey: Uint8Array): string {
  if (publicKey.length !== 32) throw new Error('Invalid Algorand identity key.');
  return base32
    .encode(new Uint8Array([...publicKey, ...sha512_256(publicKey).slice(-4)]))
    .replace(/=+$/, '');
}

function identityKey(address: string): Uint8Array {
  if (typeof address !== 'string' || !/^[A-Z2-7]{58}$/.test(address))
    throw new Error('Invalid Algorand identity.');
  const publicKey = base32.decode(`${address}======`).slice(0, 32);
  if (bitcoinHandshakeAlgoAddress(publicKey) !== address)
    throw new Error('Invalid Algorand identity checksum.');
  return publicKey;
}

function publicPoint(publicKey: string) {
  if (typeof publicKey !== 'string' || !/^[0-9a-f]{128}$/.test(publicKey))
    throw new Error('Invalid Bitcoin public share.');
  const point = secp256k1.Point.fromBytes(new Uint8Array([4, ...hexToBytes(publicKey)]));
  point.assertValidity();
  return point;
}

export function bitcoinKeyProofDigest(value: BitcoinKeyProofContext): Uint8Array {
  exactFields(value, ['role', 'contextDigest', 'algoAddress', 'publicKey']);
  if (
    !['ali', 'xin'].includes(value.role) ||
    typeof value.contextDigest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(value.contextDigest) ||
    typeof value.algoAddress !== 'string' ||
    !/^[A-Z2-7]{58}$/.test(value.algoAddress) ||
    typeof value.publicKey !== 'string' ||
    !/^[0-9a-f]{128}$/.test(value.publicKey)
  ) {
    throw new Error('Invalid Bitcoin key possession context.');
  }
  identityKey(value.algoAddress);
  publicPoint(value.publicKey);
  return sha256(
    new TextEncoder().encode(
      JSON.stringify({
        domain: 'LeakSwap/Bitcoin/KeyPossession/beta',
        role: value.role,
        contextDigest: value.contextDigest,
        algoAddress: value.algoAddress,
        publicKey: value.publicKey,
      }),
    ),
  );
}

export function verifyBitcoinKeyProof(context: BitcoinKeyProofContext, signature: string): void {
  const digest = bitcoinKeyProofDigest(context);
  if (
    typeof signature !== 'string' ||
    !/^[0-9a-f]{128}$/.test(signature) ||
    signature.slice(0, 64) === SECP256K1_LEAKY_R_HEX ||
    !verifySecp256k1Signature(hexToBytes(signature), digest, hexToBytes(context.publicKey))
  ) {
    throw new Error('Invalid or leaky Bitcoin key possession proof.');
  }
}

export function createBitcoinKeyProof(
  context: BitcoinKeyProofContext,
  privateKey: Uint8Array,
): string {
  const digest = bitcoinKeyProofDigest(context);
  if (bytesToHex(getSecp256k1PublicKey(privateKey)) !== context.publicKey) {
    throw new Error('Bitcoin possession key does not match the public share.');
  }
  const signature = bytesToHex(scalarSignSecp256k1(digest, privateKey));
  verifyBitcoinKeyProof(context, signature);
  return signature;
}

export const BITCOIN_GENESIS_HASHES = Object.freeze({
  mainnet: '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f',
  signet: '00000008819873e925422c1ff0f99f7cc9bbb232af63a077a480a3633bee1ef6',
  testnet4: '00000000da84f2bafbbc53dee25a72ae507ff4914b867c565be350b0da8bf043',
  regtest: '0f9188f13cb7b2c71f2a335e3a4fc328bf5beb436012afca590b1a11466e2206',
});
export const BITCOIN_DEFAULT_SIGNET_CHALLENGE =
  '512103ad5e0edad18cb1f0fc0d28a3d4f1f3e445640337489abb10404f2d1e086be430210359ef5021964fe22d6f8e05b2463c9540ce96883fe3b278760f048f5189f2e6c452ae';

export interface BitcoinNetworkIdentity {
  network: keyof typeof BITCOIN_GENESIS_HASHES;
  genesisHash: string;
  signetChallenge: string;
}
export type BitcoinAlgoEscrow =
  | {
      contract: 'algo-secp256k1';
      amount: string;
      feePolicy: 'algo-0.5%-if-eligible';
      reservePolicy: 'settlement-recipient';
    }
  | {
      contract: 'asa-secp256k1';
      asset: { id: string; amount: string; decimals: 6 };
      feePolicy: 'asa-0.5%-if-eligible';
      reservePolicy: 'return-to-ali';
    };
export interface BitcoinSwapOffer {
  chain: 'bitcoin';
  curve: 'secp256k1';
  offerId: string;
  createdAt: number;
  createdRound: number;
  deadlineUnit: 'round';
  algoGenesisHash: string;
  bitcoin: BitcoinNetworkIdentity;
  escrow: BitcoinAlgoEscrow;
  satoshis: string;
  t0: number;
  t1: number;
  policy: { confirmations: number; fundingSafetyRounds: number; claimSafetyRounds: number };
  aliAlgoAddress: string;
  aliPublicKey: string;
}
export interface BitcoinSwapAcceptance {
  chain: 'bitcoin';
  curve: 'secp256k1';
  offerDigest: string;
  xinAlgoAddress: string;
  xinPublicKey: string;
  fundingScript: string;
}
export type BitcoinHandshake =
  | {
      kind: 'bitcoin-invite';
      payload: BitcoinSwapOffer;
      possessionProof: string;
      signature: string;
    }
  | {
      kind: 'bitcoin-accept';
      payload: BitcoinSwapAcceptance;
      possessionProof: string;
      signature: string;
    };
export interface BitcoinSwapAgreement {
  offer: Extract<BitcoinHandshake, { kind: 'bitcoin-invite' }>;
  acceptance: Extract<BitcoinHandshake, { kind: 'bitcoin-accept' }>;
}

function quantity(value: unknown, maximum = 0xffffffffffffffffn): asserts value is string {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,19}$/.test(value) || BigInt(value) > maximum)
    throw new Error('Invalid Bitcoin swap quantity.');
}

export function canonicalBitcoinOffer(value: unknown): BitcoinSwapOffer {
  exactFields(value, [
    'chain',
    'curve',
    'offerId',
    'createdAt',
    'createdRound',
    'deadlineUnit',
    'algoGenesisHash',
    'bitcoin',
    'escrow',
    'satoshis',
    't0',
    't1',
    'policy',
    'aliAlgoAddress',
    'aliPublicKey',
  ]);
  const offer = value as unknown as BitcoinSwapOffer;
  exactFields(offer.bitcoin, ['network', 'genesisHash', 'signetChallenge']);
  exactFields(offer.policy, ['confirmations', 'fundingSafetyRounds', 'claimSafetyRounds']);
  if (
    offer.chain !== 'bitcoin' ||
    offer.curve !== 'secp256k1' ||
    offer.deadlineUnit !== 'round' ||
    typeof offer.offerId !== 'string' ||
    !/^[0-9a-f]{32}$/.test(offer.offerId) ||
    !Number.isSafeInteger(offer.createdAt) ||
    offer.createdAt < 0 ||
    !Number.isSafeInteger(offer.createdRound) ||
    offer.createdRound <= 0 ||
    !Number.isSafeInteger(offer.t0) ||
    offer.t0 <= offer.createdRound ||
    !Number.isSafeInteger(offer.t1) ||
    offer.t1 <= offer.t0 ||
    offer.t1 > 8640000000000 ||
    !Object.prototype.hasOwnProperty.call(BITCOIN_GENESIS_HASHES, offer.bitcoin.network) ||
    offer.bitcoin.genesisHash !== BITCOIN_GENESIS_HASHES[offer.bitcoin.network] ||
    offer.bitcoin.signetChallenge !==
      (offer.bitcoin.network === 'signet' ? BITCOIN_DEFAULT_SIGNET_CHALLENGE : '') ||
    !Number.isInteger(offer.policy.confirmations) ||
    offer.policy.confirmations < 1 ||
    offer.policy.confirmations > 1000 ||
    ![offer.policy.fundingSafetyRounds, offer.policy.claimSafetyRounds].every(
      (rounds) => Number.isSafeInteger(rounds) && rounds > 0,
    ) ||
    offer.t0 - offer.createdRound < offer.policy.fundingSafetyRounds ||
    offer.t1 - offer.t0 < offer.policy.claimSafetyRounds
  ) {
    throw new Error('Invalid Bitcoin offer context or timing policy.');
  }
  if (
    typeof offer.algoGenesisHash !== 'string' ||
    !/^[A-Za-z0-9+/]{43}=$/.test(offer.algoGenesisHash) ||
    base64.encode(base64.decode(offer.algoGenesisHash)) !== offer.algoGenesisHash
  )
    throw new Error('Invalid Algorand genesis hash.');
  const algoNetwork =
    offer.algoGenesisHash === 'wGHE2Pwdvd7S12BL5FaOP20EGYesN73ktiC1qzkkit8='
      ? 'mainnet'
      : offer.algoGenesisHash === 'SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI='
        ? 'testnet'
        : null;
  if (
    algoNetwork === 'mainnet'
      ? offer.bitcoin.network !== 'mainnet'
      : algoNetwork === 'testnet'
        ? !['signet', 'testnet4'].includes(offer.bitcoin.network)
        : offer.bitcoin.network !== 'regtest'
  )
    throw new Error('Unsupported Bitcoin/Algorand network pair.');
  quantity(offer.satoshis, 2100000000000000n);
  identityKey(offer.aliAlgoAddress);
  publicPoint(offer.aliPublicKey);
  let escrow: BitcoinAlgoEscrow;
  if (offer.escrow?.contract === 'algo-secp256k1') {
    exactFields(offer.escrow, ['contract', 'amount', 'feePolicy', 'reservePolicy']);
    quantity(offer.escrow.amount);
    if (
      offer.escrow.feePolicy !== 'algo-0.5%-if-eligible' ||
      offer.escrow.reservePolicy !== 'settlement-recipient'
    )
      throw new Error('Invalid native Bitcoin escrow policy.');
    escrow = {
      contract: offer.escrow.contract,
      amount: offer.escrow.amount,
      feePolicy: offer.escrow.feePolicy,
      reservePolicy: offer.escrow.reservePolicy,
    };
  } else {
    exactFields(offer.escrow, ['contract', 'asset', 'feePolicy', 'reservePolicy']);
    exactFields(offer.escrow.asset, ['id', 'amount', 'decimals']);
    if (
      offer.escrow.contract !== 'asa-secp256k1' ||
      !algoNetwork ||
      offer.escrow.feePolicy !== 'asa-0.5%-if-eligible' ||
      offer.escrow.reservePolicy !== 'return-to-ali'
    )
      throw new Error('Invalid ASA Bitcoin escrow policy.');
    quantity(offer.escrow.asset.amount);
    quantity(offer.escrow.asset.id);
    const asset = requireCuratedAsset(algoNetwork, offer.escrow.asset.id);
    if (offer.escrow.asset.decimals !== asset.decimals)
      throw new Error('Invalid ASA Bitcoin precision.');
    escrow = {
      contract: offer.escrow.contract,
      asset: { id: asset.id, amount: offer.escrow.asset.amount, decimals: 6 },
      feePolicy: offer.escrow.feePolicy,
      reservePolicy: offer.escrow.reservePolicy,
    };
  }
  return {
    chain: 'bitcoin',
    curve: 'secp256k1',
    offerId: offer.offerId,
    createdAt: offer.createdAt,
    createdRound: offer.createdRound,
    deadlineUnit: 'round',
    algoGenesisHash: offer.algoGenesisHash,
    bitcoin: {
      network: offer.bitcoin.network,
      genesisHash: offer.bitcoin.genesisHash,
      signetChallenge: offer.bitcoin.signetChallenge,
    },
    escrow,
    satoshis: offer.satoshis,
    t0: offer.t0,
    t1: offer.t1,
    policy: {
      confirmations: offer.policy.confirmations,
      fundingSafetyRounds: offer.policy.fundingSafetyRounds,
      claimSafetyRounds: offer.policy.claimSafetyRounds,
    },
    aliAlgoAddress: offer.aliAlgoAddress,
    aliPublicKey: offer.aliPublicKey,
  };
}

export function canonicalBitcoinAcceptance(value: unknown): BitcoinSwapAcceptance {
  exactFields(value, [
    'chain',
    'curve',
    'offerDigest',
    'xinAlgoAddress',
    'xinPublicKey',
    'fundingScript',
  ]);
  const accepted = value as unknown as BitcoinSwapAcceptance;
  if (
    accepted.chain !== 'bitcoin' ||
    accepted.curve !== 'secp256k1' ||
    typeof accepted.offerDigest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(accepted.offerDigest) ||
    typeof accepted.fundingScript !== 'string' ||
    !/^0014[0-9a-f]{40}$/.test(accepted.fundingScript)
  )
    throw new Error('Invalid Bitcoin acceptance.');
  identityKey(accepted.xinAlgoAddress);
  publicPoint(accepted.xinPublicKey);
  return {
    chain: 'bitcoin',
    curve: 'secp256k1',
    offerDigest: accepted.offerDigest,
    xinAlgoAddress: accepted.xinAlgoAddress,
    xinPublicKey: accepted.xinPublicKey,
    fundingScript: accepted.fundingScript,
  };
}

function contextDigest(kind: BitcoinHandshake['kind'], payload: unknown): string {
  const checked =
    kind === 'bitcoin-invite'
      ? canonicalBitcoinOffer(payload)
      : canonicalBitcoinAcceptance(payload);
  return bytesToHex(
    sha256(
      new TextEncoder().encode(
        JSON.stringify({ domain: `LeakSwap/Bitcoin/${kind}/beta`, payload: checked }),
      ),
    ),
  );
}

export function bitcoinOfferDigest(offer: BitcoinSwapOffer): string {
  return contextDigest('bitcoin-invite', offer);
}

export function bitcoinProofContext(
  kind: BitcoinHandshake['kind'],
  payload: unknown,
): BitcoinKeyProofContext {
  if (kind === 'bitcoin-invite') {
    const offer = canonicalBitcoinOffer(payload);
    return {
      role: 'ali',
      contextDigest: bitcoinOfferDigest(offer),
      algoAddress: offer.aliAlgoAddress,
      publicKey: offer.aliPublicKey,
    };
  }
  if (kind !== 'bitcoin-accept') throw new Error('Unsupported Bitcoin handshake kind.');
  const accepted = canonicalBitcoinAcceptance(payload);
  return {
    role: 'xin',
    contextDigest: contextDigest(kind, accepted),
    algoAddress: accepted.xinAlgoAddress,
    publicKey: accepted.xinPublicKey,
  };
}

export function bitcoinHandshakeSigningBytes(
  kind: BitcoinHandshake['kind'],
  payload: unknown,
  possessionProof: string,
): Uint8Array {
  const context = bitcoinProofContext(kind, payload);
  verifyBitcoinKeyProof(context, possessionProof);
  const checked =
    kind === 'bitcoin-invite'
      ? canonicalBitcoinOffer(payload)
      : canonicalBitcoinAcceptance(payload);
  return new TextEncoder().encode(
    JSON.stringify({
      domain: `LeakSwap/Bitcoin/Identity/${kind}/beta`,
      payload: checked,
      possessionProof,
    }),
  );
}

export function verifyBitcoinHandshake(message: BitcoinHandshake): void {
  exactFields(message, ['kind', 'payload', 'possessionProof', 'signature']);
  const context = bitcoinProofContext(message.kind, message.payload);
  if (
    typeof message.signature !== 'string' ||
    !/^[0-9a-f]{128}$/.test(message.signature) ||
    !ed25519.verify(
      hexToBytes(message.signature),
      bitcoinHandshakeSigningBytes(message.kind, message.payload, message.possessionProof),
      identityKey(context.algoAddress),
      { zip215: false },
    )
  )
    throw new Error('Invalid Bitcoin handshake identity signature.');
}

export function bitcoinFundingScript(publicKey: string): string {
  const hash = ripemd160(sha256(publicPoint(publicKey).toBytes(true)));
  return bytesToHex(new Uint8Array([0, 20, ...hash]));
}

export function verifyBitcoinSwapAgreement(value: BitcoinSwapAgreement): void {
  exactFields(value, ['offer', 'acceptance']);
  if (value.offer.kind !== 'bitcoin-invite' || value.acceptance.kind !== 'bitcoin-accept')
    throw new Error('Invalid Bitcoin agreement kinds.');
  verifyBitcoinHandshake(value.offer);
  verifyBitcoinHandshake(value.acceptance);
  const offer = canonicalBitcoinOffer(value.offer.payload);
  const accepted = canonicalBitcoinAcceptance(value.acceptance.payload);
  if (
    accepted.offerDigest !== bitcoinOfferDigest(offer) ||
    accepted.xinAlgoAddress === offer.aliAlgoAddress
  )
    throw new Error('Bitcoin acceptance does not match distinct offer parties.');
  const combined = bytesToHex(
    combineSecp256k1PublicKeys(hexToBytes(offer.aliPublicKey), hexToBytes(accepted.xinPublicKey)),
  );
  if (accepted.fundingScript !== bitcoinFundingScript(combined))
    throw new Error('Bitcoin funding script does not match authenticated shares.');
}

export function encodeBitcoinHandshake(message: BitcoinHandshake): string {
  verifyBitcoinHandshake(message);
  const payload =
    message.kind === 'bitcoin-invite'
      ? canonicalBitcoinOffer(message.payload)
      : canonicalBitcoinAcceptance(message.payload);
  const checked = {
    kind: message.kind,
    payload,
    possessionProof: message.possessionProof,
    signature: message.signature,
  };
  const body = `btc-beta.${message.kind}.${base64url.encode(new TextEncoder().encode(JSON.stringify(checked)))}`;
  const encoded = `${body}.${bytesToHex(sha256(new TextEncoder().encode(body)))}`;
  if (encoded.length > 12000) throw new Error('Bitcoin handshake exceeds the transport limit.');
  return encoded;
}

export function decodeBitcoinHandshake(value: string): BitcoinHandshake {
  try {
    if (typeof value !== 'string' || value.length > 12000)
      throw new Error('Invalid Bitcoin handshake size.');
    const parts = value.split('.');
    if (
      parts.length !== 4 ||
      parts[0] !== 'btc-beta' ||
      !['bitcoin-invite', 'bitcoin-accept'].includes(parts[1]) ||
      parts[3] !== bytesToHex(sha256(new TextEncoder().encode(parts.slice(0, 3).join('.'))))
    )
      throw new Error('Invalid Bitcoin handshake checksum.');
    const message: BitcoinHandshake = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(base64url.decode(parts[2])),
    );
    if (message.kind !== parts[1] || encodeBitcoinHandshake(message) !== value)
      throw new Error('Noncanonical Bitcoin handshake.');
    return message;
  } catch {
    throw new Error('Invalid or damaged Bitcoin handshake.');
  }
}
