import { sha256, sha512_256 } from '@noble/hashes/sha2';
import { base32, base64url, base64urlnopad } from '@scure/base';
import { bytesToHex } from '@noble/curves/abstract/utils';
import { requireCuratedAsset } from './algorandAssets';

// Chain-neutral handshake core; each chain module adds its schema, domain and signatures.
export type SwapChain = 'XMR' | 'BTC';
export type HandshakeLinkKind = 'invite' | 'accept';
export interface CapsuleFormat {
  prefix: string;
  kinds: readonly string[];
  padded: boolean;
}

export const HANDSHAKE_LIMIT = 12000;
export const DAMAGED_LINK_ERROR =
  'Incomplete or damaged swap link. Ask your counterparty to resend the full link.';
export const ALGORAND_ADDRESS = /^[A-Z2-7]{58}$/;
export const HEX32 = /^[0-9a-f]{64}$/;
const GENESIS: Record<string, 'mainnet' | 'testnet'> = {
  'wGHE2Pwdvd7S12BL5FaOP20EGYesN73ktiC1qzkkit8=': 'mainnet',
  'SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=': 'testnet',
};
const utf8 = (value: string) => new TextEncoder().encode(value);
const int = (value: unknown): value is number => Number.isSafeInteger(value);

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

export const isQuantity = (value: unknown, maximum = 0xffffffffffffffffn): value is string =>
  typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= maximum;
export const isGenesisHash = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value);
// Public networks that may carry curated ASA swaps; LocalNet returns null.
export const algorandNetworkOf = (genesisHash: string) => GENESIS[genesisHash] ?? null;

export function curatedSwapAsset(
  network: 'mainnet' | 'testnet',
  asset: { id: string; decimals: number },
  message: string,
) {
  const curated = requireCuratedAsset(network, asset.id);
  if (asset.decimals !== curated.decimals) throw new Error(message);
  return { id: curated.id, decimals: curated.decimals };
}

export function isOfferTiming(offer: object): boolean {
  const { offerId, createdAt, deadlineUnit, createdRound, t0, t1 } = offer as Record<
    string,
    unknown
  >;
  return (
    typeof offerId === 'string' &&
    /^[0-9a-f]{32}$/.test(offerId) &&
    int(createdAt) &&
    createdAt >= 0 &&
    deadlineUnit === 'round' &&
    int(createdRound) &&
    createdRound > 0 &&
    int(t0) &&
    t0 > createdRound &&
    int(t1) &&
    t1 > t0 &&
    t1 <= 8640000000000
  );
}

export function algorandAddress(publicKey: Uint8Array): string {
  if (publicKey.length !== 32) throw new Error('Invalid Algorand identity key.');
  const checksum = sha512_256(publicKey).slice(-4);
  return base32.encode(new Uint8Array([...publicKey, ...checksum])).replace(/=+$/, '');
}

export function algorandPublicKey(address: string): Uint8Array {
  if (typeof address !== 'string' || !ALGORAND_ADDRESS.test(address))
    throw new Error('Invalid Algorand identity.');
  const publicKey = base32.decode(`${address}======`).slice(0, 32);
  if (algorandAddress(publicKey) !== address)
    throw new Error('Invalid Algorand identity checksum.');
  return publicKey;
}

export const domainBytes = (domain: string, payload: unknown, extra: object = {}) =>
  utf8(JSON.stringify({ domain, payload, ...extra }));
export const sha256Hex = (bytes: Uint8Array) => bytesToHex(sha256(bytes));

export function encodeCapsule(format: CapsuleFormat, kind: string, envelope: object): string {
  const json = utf8(JSON.stringify(envelope));
  const body = `${format.prefix}.${kind}.${(format.padded ? base64url : base64urlnopad).encode(json)}`;
  const capsule = `${body}.${sha256Hex(utf8(body))}`;
  if (capsule.length > HANDSHAKE_LIMIT)
    throw new Error('Swap handshake exceeds the transport limit.');
  return capsule;
}

// Callers canonicalize the envelope and re-encode it to reject noncanonical capsules.
export function decodeCapsule(format: CapsuleFormat, value: string) {
  const parts =
    typeof value === 'string' && value.length <= HANDSHAKE_LIMIT ? value.split('.') : [];
  if (
    parts.length !== 4 ||
    parts[0] !== format.prefix ||
    !format.kinds.includes(parts[1]) ||
    !(format.padded ? /^[A-Za-z0-9_=-]+$/ : /^[A-Za-z0-9_-]+$/).test(parts[2]) ||
    parts[3] !== sha256Hex(utf8(parts.slice(0, 3).join('.')))
  )
    throw new Error('Invalid swap handshake capsule.');
  const json = (format.padded ? base64url : base64urlnopad).decode(parts[2]);
  return {
    kind: parts[1],
    envelope: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json)) as unknown,
  };
}

// `/swap#<kind>=<capsule>`; Bitcoin links add `chain=BTC`, Monero links carry no chain.
export function buildHandshakeLink(
  origin: string,
  chain: SwapChain,
  kind: HandshakeLinkKind,
  capsule: string,
): string {
  const url = new URL('/swap', origin);
  url.hash = new URLSearchParams({ ...(chain === 'BTC' && { chain }), [kind]: capsule }).toString();
  return url.href;
}

export function parseHandshakeLinkParts(value: string) {
  const url = new URL(value);
  const fields = new URLSearchParams(url.hash.slice(1));
  const chain: SwapChain = fields.get('chain') === 'BTC' ? 'BTC' : 'XMR';
  fields.delete('chain');
  const entries = [...fields.entries()];
  const [kind, capsule] = entries[0] ?? [];
  if (
    value.length > HANDSHAKE_LIMIT + 512 ||
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/swap' ||
    url.search ||
    [...new URLSearchParams(url.hash.slice(1)).keys()].length !==
      entries.length + +(chain === 'BTC') ||
    entries.length !== 1 ||
    !['invite', 'accept'].includes(kind) ||
    !capsule
  )
    throw new Error('Invalid swap link.');
  return { chain, kind: kind as HandshakeLinkKind, capsule };
}
