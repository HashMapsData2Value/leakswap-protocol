import {
  ALGORAND_ADDRESS as ADDRESS,
  HEX32 as HEX_KEY,
  algorandNetworkOf,
  buildHandshakeLink,
  curatedSwapAsset,
  decodeCapsule,
  domainBytes,
  encodeCapsule,
  exactFields,
  isGenesisHash,
  isOfferTiming,
  isQuantity,
  parseHandshakeLinkParts,
  sha256Hex,
  type CapsuleFormat,
} from './handshakeCodec';

export interface AlgoSwapOffer {
  offerId: string;
  createdAt: number;
  deadlineUnit: 'round';
  createdRound: number;
  moneroRestoreHeight?: number;
  algoGenesisHash: string;
  moneroNetwork: 'mainnet' | 'testnet' | 'stagenet' | 'regtest';
  algoAmount: string;
  xmrAmount: string;
  t0: number;
  t1: number;
  aliAlgoAddress: string;
  aliPublicSpendKey: string;
  aliPrivateViewKey: string;
}

export interface AsaSwapOffer extends Omit<AlgoSwapOffer, 'algoAmount'> {
  contract: 'asa';
  asset: { id: string; amount: string; decimals: number };
  feePolicy: 'asa-0.5%-if-eligible';
  reservePolicy: 'return-to-ali';
  algoAmount?: never;
}

export type SwapOffer = AlgoSwapOffer | AsaSwapOffer;

export function isAsaOffer(offer: SwapOffer): offer is AsaSwapOffer {
  return 'contract' in offer && offer.contract === 'asa';
}

export interface SwapAcceptance {
  offerDigest: string;
  xinAlgoAddress: string;
  xinPublicSpendKey: string;
  xinPrivateViewKey: string;
  contract?: 'asa';
}

export interface SignedOffer {
  kind: 'invite';
  payload: SwapOffer;
  signature: string;
}
export interface SignedAcceptance {
  kind: 'accept';
  payload: SwapAcceptance;
  signature: string;
}
export type Handshake = SignedOffer | SignedAcceptance;

const CAPSULE: CapsuleFormat = { prefix: 'v1', kinds: ['invite', 'accept'], padded: false };
const ERROR = 'Incomplete or damaged swap link. Ask your counterparty to resend the full link.';
const LEGACY_ERROR =
  'Legacy timestamp swaps are not supported. Request a new round-based invitation.';

export function canonicalOffer(value: unknown): SwapOffer {
  if (value && typeof value === 'object' && 'contract' in value) return canonicalAsaOffer(value);
  return canonicalAlgoOffer(value);
}

function canonicalAsaOffer(value: unknown): AsaSwapOffer {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid ASA swap offer.');
  const { contract, asset, feePolicy, reservePolicy, ...common } = value as AsaSwapOffer;
  if (
    contract !== 'asa' ||
    feePolicy !== 'asa-0.5%-if-eligible' ||
    reservePolicy !== 'return-to-ali' ||
    Object.prototype.hasOwnProperty.call(common, 'algoAmount')
  )
    throw new Error('Unsupported ASA swap policy.');
  exactFields(asset, ['id', 'amount', 'decimals']);
  if (typeof asset.id !== 'string' || typeof asset.amount !== 'string')
    throw new Error('Invalid ASA swap asset.');
  const network = algorandNetworkOf(common.algoGenesisHash);
  if (!network) throw new Error('ASA swaps require a supported public network.');
  const curated = curatedSwapAsset(
    network,
    asset,
    'ASA precision does not match the curated asset.',
  );
  if (common.moneroNetwork !== (network === 'mainnet' ? 'mainnet' : 'stagenet'))
    throw new Error('ASA swap network pair is not supported.');
  const { algoAmount, ...checked } = canonicalAlgoOffer({ ...common, algoAmount: asset.amount });
  return {
    ...checked,
    contract: 'asa',
    asset: { id: curated.id, amount: algoAmount, decimals: curated.decimals },
    feePolicy: 'asa-0.5%-if-eligible',
    reservePolicy: 'return-to-ali',
  };
}

function canonicalAlgoOffer(value: unknown): AlgoSwapOffer {
  const hasRestoreHeight = Object.prototype.hasOwnProperty.call(value ?? {}, 'moneroRestoreHeight');
  if (value && typeof value === 'object' && (value as SwapOffer).deadlineUnit !== 'round')
    throw new Error(LEGACY_ERROR);
  exactFields(value, [
    'offerId',
    'createdAt',
    'algoGenesisHash',
    'moneroNetwork',
    'algoAmount',
    'xmrAmount',
    't0',
    't1',
    'aliAlgoAddress',
    'aliPublicSpendKey',
    'aliPrivateViewKey',
    ...(hasRestoreHeight ? ['moneroRestoreHeight'] : []),
    'deadlineUnit',
    'createdRound',
  ]);
  const offer = value as unknown as AlgoSwapOffer;
  if (
    !isOfferTiming(offer) ||
    (hasRestoreHeight &&
      (!Number.isInteger(offer.moneroRestoreHeight) ||
        offer.moneroRestoreHeight! < 0 ||
        offer.moneroRestoreHeight! > 0xffffffff)) ||
    !isGenesisHash(offer.algoGenesisHash) ||
    !['mainnet', 'testnet', 'stagenet', 'regtest'].includes(offer.moneroNetwork) ||
    ![offer.algoAmount, offer.xmrAmount].every((amount) => isQuantity(amount)) ||
    typeof offer.aliAlgoAddress !== 'string' ||
    !ADDRESS.test(offer.aliAlgoAddress) ||
    ![offer.aliPublicSpendKey, offer.aliPrivateViewKey].every(
      (key) => typeof key === 'string' && HEX_KEY.test(key),
    )
  )
    throw new Error('Invalid swap offer.');
  return {
    offerId: offer.offerId,
    createdAt: offer.createdAt,
    algoGenesisHash: offer.algoGenesisHash,
    moneroNetwork: offer.moneroNetwork,
    algoAmount: offer.algoAmount,
    xmrAmount: offer.xmrAmount,
    t0: offer.t0,
    t1: offer.t1,
    aliAlgoAddress: offer.aliAlgoAddress,
    aliPublicSpendKey: offer.aliPublicSpendKey,
    aliPrivateViewKey: offer.aliPrivateViewKey,
    ...(hasRestoreHeight ? { moneroRestoreHeight: offer.moneroRestoreHeight } : {}),
    deadlineUnit: offer.deadlineUnit,
    createdRound: offer.createdRound,
  };
}

export function canonicalAcceptance(value: unknown): SwapAcceptance {
  const assetAcceptance = Boolean(value && typeof value === 'object' && 'contract' in value);
  exactFields(value, [
    'offerDigest',
    'xinAlgoAddress',
    'xinPublicSpendKey',
    'xinPrivateViewKey',
    ...(assetAcceptance ? ['contract'] : []),
  ]);
  const accepted = value as unknown as SwapAcceptance;
  if (
    (assetAcceptance && accepted.contract !== 'asa') ||
    typeof accepted.offerDigest !== 'string' ||
    !HEX_KEY.test(accepted.offerDigest) ||
    typeof accepted.xinAlgoAddress !== 'string' ||
    !ADDRESS.test(accepted.xinAlgoAddress) ||
    ![accepted.xinPublicSpendKey, accepted.xinPrivateViewKey].every(
      (key) => typeof key === 'string' && HEX_KEY.test(key),
    )
  )
    throw new Error('Invalid swap acceptance.');
  return {
    offerDigest: accepted.offerDigest,
    xinAlgoAddress: accepted.xinAlgoAddress,
    xinPublicSpendKey: accepted.xinPublicSpendKey,
    xinPrivateViewKey: accepted.xinPrivateViewKey,
    ...(assetAcceptance ? { contract: 'asa' as const } : {}),
  };
}

export function handshakeSigningBytes(kind: 'invite' | 'accept', payload: unknown): Uint8Array {
  if (kind !== 'invite' && kind !== 'accept') throw new Error('Unsupported swap message type.');
  const checked = kind === 'invite' ? canonicalOffer(payload) : canonicalAcceptance(payload);
  const variant = 'contract' in checked && checked.contract === 'asa' ? 'ASA' : 'v1';
  return domainBytes(`LeakSwap/${kind === 'invite' ? 'Offer' : 'Acceptance'}/${variant}`, checked);
}

export async function offerDigest(offer: SwapOffer): Promise<string> {
  return sha256Hex(handshakeSigningBytes('invite', offer));
}

function envelope(message: Handshake): Handshake {
  exactFields(message, ['kind', 'payload', 'signature']);
  if (
    (message.kind !== 'invite' && message.kind !== 'accept') ||
    typeof message.signature !== 'string' ||
    !/^[0-9a-f]{128}$/.test(message.signature)
  )
    throw new Error('Invalid swap signature envelope.');
  return message.kind === 'invite'
    ? { kind: 'invite', payload: canonicalOffer(message.payload), signature: message.signature }
    : {
        kind: 'accept',
        payload: canonicalAcceptance(message.payload),
        signature: message.signature,
      };
}

export async function encodeHandshake(message: Handshake): Promise<string> {
  const checked = envelope(message);
  return encodeCapsule(CAPSULE, checked.kind, checked);
}

export async function decodeHandshake(value: string): Promise<Handshake> {
  try {
    const { kind, envelope: raw } = decodeCapsule(CAPSULE, value);
    const message = envelope(raw as Handshake);
    if (message.kind !== kind || (await encodeHandshake(message)) !== value) throw new Error(ERROR);
    return message;
  } catch (error) {
    throw new Error(
      error instanceof Error && error.message === LEGACY_ERROR ? LEGACY_ERROR : ERROR,
    );
  }
}

export async function buildHandshakeUrl(origin: string, message: Handshake): Promise<string> {
  return buildHandshakeLink(origin, 'XMR', message.kind, await encodeHandshake(message));
}

export async function parseHandshakeLink(value: string): Promise<Handshake> {
  try {
    const link = parseHandshakeLinkParts(value);
    if (link.chain !== 'XMR') throw new Error(ERROR);
    const message = await decodeHandshake(link.capsule);
    if (message.kind !== link.kind) throw new Error(ERROR);
    return message;
  } catch (error) {
    throw new Error(
      error instanceof Error && error.message === LEGACY_ERROR ? LEGACY_ERROR : ERROR,
    );
  }
}

export async function verifyHandshake(message: Handshake, publicKey: Uint8Array): Promise<void> {
  const checked = envelope(message);
  const key = await crypto.subtle.importKey('raw', new Uint8Array(publicKey), 'Ed25519', false, [
    'verify',
  ]);
  const signature = Uint8Array.from(checked.signature.match(/../g)!, (byte) => parseInt(byte, 16));
  if (
    !(await crypto.subtle.verify(
      'Ed25519',
      key,
      signature,
      new Uint8Array(handshakeSigningBytes(checked.kind, checked.payload)),
    ))
  ) {
    throw new Error('Swap authentication signature is invalid.');
  }
}
