import { sha256, sha512_256 } from '@noble/hashes/sha2';
import { base32, base64url, base64urlnopad } from '@scure/base';
import { bytesToHex } from '@noble/curves/abstract/utils';
import { requireCuratedAsset } from './algorandAssets';

// Chain-neutral handshake core shared by the Monero and Bitcoin swap handshakes.
// Each chain module supplies only its schema, signing domain and signature scheme.

export type SwapChain = 'XMR' | 'BTC';
export type HandshakeLinkKind = 'invite' | 'accept';

export const HANDSHAKE_LIMIT = 12000;
export const ALGORAND_ADDRESS = /^[A-Z2-7]{58}$/;
export const HEX32 = /^[0-9a-f]{64}$/;
const ALGORAND_GENESIS = {
  mainnet: 'wGHE2Pwdvd7S12BL5FaOP20EGYesN73ktiC1qzkkit8=',
  testnet: 'SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=',
} as const;

export function exactFields(
  value: unknown,
  fields: string[],
  message = 'Invalid swap message fields.',
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(',') !== [...fields].sort().join(',')
  )
    throw new Error(message);
}

export function isQuantity(value: unknown, maximum = 0xffffffffffffffffn): value is string {
  return typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= maximum;
}

export function isGenesisHash(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value);
}

// Public Algorand networks that may carry curated ASA swaps; LocalNet returns null.
export function algorandNetworkOf(genesisHash: string): 'mainnet' | 'testnet' | null {
  return genesisHash === ALGORAND_GENESIS.mainnet
    ? 'mainnet'
    : genesisHash === ALGORAND_GENESIS.testnet
      ? 'testnet'
      : null;
}

export function curatedSwapAsset(
  network: 'mainnet' | 'testnet',
  asset: { id: string; decimals: number },
  message: string,
): { id: string; decimals: number } {
  const curated = requireCuratedAsset(network, asset.id);
  if (asset.decimals !== curated.decimals) throw new Error(message);
  return { id: curated.id, decimals: curated.decimals };
}

// Shared identity and round-deadline rules of every signed offer.
export function isOfferTiming(offer: {
  offerId: unknown;
  createdAt: unknown;
  deadlineUnit: unknown;
  createdRound: unknown;
  t0: unknown;
  t1: unknown;
}): boolean {
  return (
    typeof offer.offerId === 'string' &&
    /^[0-9a-f]{32}$/.test(offer.offerId) &&
    Number.isSafeInteger(offer.createdAt) &&
    (offer.createdAt as number) >= 0 &&
    offer.deadlineUnit === 'round' &&
    Number.isSafeInteger(offer.createdRound) &&
    (offer.createdRound as number) > 0 &&
    Number.isSafeInteger(offer.t0) &&
    (offer.t0 as number) > (offer.createdRound as number) &&
    Number.isSafeInteger(offer.t1) &&
    (offer.t1 as number) > (offer.t0 as number) &&
    (offer.t1 as number) <= 8640000000000
  );
}

export function algorandAddress(publicKey: Uint8Array): string {
  if (publicKey.length !== 32) throw new Error('Invalid Algorand identity key.');
  return base32
    .encode(new Uint8Array([...publicKey, ...sha512_256(publicKey).slice(-4)]))
    .replace(/=+$/, '');
}

export function algorandPublicKey(address: string): Uint8Array {
  if (typeof address !== 'string' || !ALGORAND_ADDRESS.test(address))
    throw new Error('Invalid Algorand identity.');
  const publicKey = base32.decode(`${address}======`).slice(0, 32);
  if (algorandAddress(publicKey) !== address)
    throw new Error('Invalid Algorand identity checksum.');
  return publicKey;
}

// Domain-separated JSON that every handshake signs and digests.
export function domainBytes(domain: string, payload: unknown, extra: object = {}): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ domain, payload, ...extra }));
}

export function sha256Hex(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

export interface CapsuleFormat {
  prefix: string;
  kinds: readonly string[];
  // The Monero format predates padding; Bitcoin capsules keep base64url padding.
  padded: boolean;
}

export function encodeCapsule(format: CapsuleFormat, kind: string, envelope: object): string {
  const json = new TextEncoder().encode(JSON.stringify(envelope));
  const body = `${format.prefix}.${kind}.${(format.padded ? base64url : base64urlnopad).encode(json)}`;
  const capsule = `${body}.${sha256Hex(new TextEncoder().encode(body))}`;
  if (capsule.length > HANDSHAKE_LIMIT)
    throw new Error('Swap handshake exceeds the transport limit.');
  return capsule;
}

// Returns the claimed kind and raw envelope; callers canonicalize it and must
// re-encode to the same capsule so non-canonical encodings are rejected.
export function decodeCapsule(
  format: CapsuleFormat,
  value: string,
): { kind: string; envelope: unknown } {
  if (typeof value !== 'string' || value.length > HANDSHAKE_LIMIT)
    throw new Error('Invalid swap handshake size.');
  const parts = value.split('.');
  if (
    parts.length !== 4 ||
    parts[0] !== format.prefix ||
    !format.kinds.includes(parts[1]) ||
    !/^[A-Za-z0-9_=-]+$/.test(parts[2]) ||
    (!format.padded && parts[2].includes('=')) ||
    parts[3] !== sha256Hex(new TextEncoder().encode(parts.slice(0, 3).join('.')))
  )
    throw new Error('Invalid swap handshake checksum.');
  const json = (format.padded ? base64url : base64urlnopad).decode(parts[2]);
  return {
    kind: parts[1],
    envelope: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json)),
  };
}

// One link format for both chains: `/swap#<kind>=<capsule>`, with `chain=BTC`
// marking Bitcoin capsules. Monero links carry no chain field.
export function buildHandshakeLink(
  origin: string,
  chain: SwapChain,
  kind: HandshakeLinkKind,
  capsule: string,
): string {
  const url = new URL('/swap', origin);
  url.hash = new URLSearchParams(
    chain === 'BTC' ? { chain: 'BTC', [kind]: capsule } : { [kind]: capsule },
  ).toString();
  return url.href;
}

export function parseHandshakeLinkParts(value: string): {
  chain: SwapChain;
  kind: HandshakeLinkKind;
  capsule: string;
} {
  if (typeof value !== 'string' || value.length > HANDSHAKE_LIMIT + 512)
    throw new Error('Invalid swap link.');
  const url = new URL(value);
  const entries = [...new URLSearchParams(url.hash.slice(1)).entries()];
  const chain: SwapChain = entries.some(([key]) => key === 'chain') ? 'BTC' : 'XMR';
  const capsules = entries.filter(([key]) => key !== 'chain');
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/swap' ||
    url.search ||
    (chain === 'BTC' &&
      (entries.length !== 2 || entries.find(([key]) => key === 'chain')?.[1] !== 'BTC')) ||
    capsules.length !== 1 ||
    !['invite', 'accept'].includes(capsules[0][0]) ||
    !capsules[0][1]
  )
    throw new Error('Invalid swap link.');
  return { chain, kind: capsules[0][0] as HandshakeLinkKind, capsule: capsules[0][1] };
}
