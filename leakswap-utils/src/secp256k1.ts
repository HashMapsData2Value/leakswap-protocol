import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToNumberBE, numberToBytesBE } from '@noble/curves/abstract/utils';
import { sha256 } from '@noble/hashes/sha2';

export const SECP256K1_LEAKY_R_HEX =
  '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';

const order = secp256k1.Point.Fn.ORDER;
const fixedR = BigInt(`0x${SECP256K1_LEAKY_R_HEX}`);
const reduce = (value: bigint): bigint => ((value % order) + order) % order;

function requireDigest(digest: Uint8Array): void {
  if (digest.length !== 32) throw new Error('Secp256k1 digest must be exactly 32 bytes');
}

function privateScalar(privateKey: Uint8Array): bigint {
  if (privateKey.length !== 32 || !secp256k1.utils.isValidSecretKey(privateKey)) {
    throw new Error('Invalid secp256k1 private scalar');
  }
  return bytesToNumberBE(privateKey);
}

function publicPoint(publicKey: Uint8Array) {
  if (publicKey.length !== 64) throw new Error('Secp256k1 public key must be 64-byte x || y');
  const point = secp256k1.Point.fromBytes(new Uint8Array([4, ...publicKey]));
  point.assertValidity();
  return point;
}

export function getSecp256k1PublicKey(privateKey: Uint8Array): Uint8Array {
  privateScalar(privateKey);
  return secp256k1.getPublicKey(privateKey, false).slice(1);
}

export function generateSecp256k1KeyPair(): { privateKey: Uint8Array; publicKey: Uint8Array } {
  const privateKey = secp256k1.utils.randomSecretKey();
  return { privateKey, publicKey: getSecp256k1PublicKey(privateKey) };
}

export function secp256k1SettlementDigest(applicationAddress: Uint8Array): Uint8Array {
  if (applicationAddress.length !== 32) throw new Error('Application address must be 32 bytes');
  return sha256(applicationAddress);
}

export function scalarSignSecp256k1(digest: Uint8Array, privateKey: Uint8Array): Uint8Array {
  requireDigest(digest);
  privateScalar(privateKey);
  return secp256k1.sign(digest, privateKey, { prehash: false, lowS: true }).toBytes('compact');
}

export function verifySecp256k1Signature(
  signature: Uint8Array,
  digest: Uint8Array,
  publicKey: Uint8Array,
): boolean {
  requireDigest(digest);
  const point = publicPoint(publicKey);
  return (
    signature.length === 64 &&
    secp256k1.verify(signature, digest, point.toBytes(false), {
      prehash: false,
      lowS: true,
    })
  );
}

export function leakySignSecp256k1(digest: Uint8Array, privateKey: Uint8Array): Uint8Array {
  requireDigest(digest);
  const secret = privateScalar(privateKey);
  const rawS = reduce(bytesToNumberBE(digest) + fixedR * secret);
  if (rawS === 0n) throw new Error('Fixed-nonce signature has zero s');
  const lowS = rawS > order / 2n ? order - rawS : rawS;
  const signature = new secp256k1.Signature(fixedR, lowS).toBytes('compact');
  const publicKey = getSecp256k1PublicKey(privateKey);
  const extracted = extractScalarFromLeakySecp256k1Signature(signature, digest, publicKey);
  if (bytesToNumberBE(extracted) !== secret) throw new Error('Leaky scalar extraction mismatch');
  return signature;
}

export function extractScalarFromLeakySecp256k1Signature(
  signature: Uint8Array,
  digest: Uint8Array,
  publicKey: Uint8Array,
): Uint8Array {
  requireDigest(digest);
  if (signature.length !== 64) throw new Error('Invalid leaky secp256k1 signature length');
  const parsed = secp256k1.Signature.fromBytes(signature, 'compact');
  if (parsed.r !== fixedR) throw new Error('Leaky secp256k1 r must be the basepoint x coordinate');
  const expected = publicPoint(publicKey);
  if (!verifySecp256k1Signature(signature, digest, publicKey)) {
    throw new Error('Invalid leaky secp256k1 signature');
  }
  const inverse = secp256k1.Point.Fn.inv(fixedR);
  const message = bytesToNumberBE(digest);
  for (const signedS of [parsed.s, -parsed.s]) {
    const candidate = reduce((signedS - message) * inverse);
    if (candidate !== 0n && secp256k1.Point.BASE.multiply(candidate).equals(expected)) {
      return numberToBytesBE(candidate, 32);
    }
  }
  throw new Error('Leaky secp256k1 signature cannot recover the expected scalar');
}

export function combineSecp256k1PublicKeys(
  firstPublicKey: Uint8Array,
  secondPublicKey: Uint8Array,
): Uint8Array {
  const first = publicPoint(firstPublicKey);
  const second = publicPoint(secondPublicKey);
  if (first.equals(second)) throw new Error('Secp256k1 key shares must be distinct');
  const combined = first.add(second);
  if (combined.is0()) throw new Error('Combined secp256k1 public key is the point at infinity');
  return combined.toBytes(false).slice(1);
}

export function combineSecp256k1PrivateKeys(
  firstPrivateKey: Uint8Array,
  secondPrivateKey: Uint8Array,
): Uint8Array {
  const first = privateScalar(firstPrivateKey);
  const second = privateScalar(secondPrivateKey);
  if (first === second) throw new Error('Secp256k1 key shares must be distinct');
  const combined = reduce(first + second);
  if (combined === 0n) throw new Error('Combined secp256k1 private scalar is zero');
  return numberToBytesBE(combined, 32);
}
