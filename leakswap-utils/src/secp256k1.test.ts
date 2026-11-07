import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToNumberBE, numberToBytesBE } from '@noble/curves/abstract/utils';
import { sha256 } from '@noble/hashes/sha2';
import {
  SECP256K1_LEAKY_R_HEX,
  combineSecp256k1PrivateKeys,
  combineSecp256k1PublicKeys,
  extractScalarFromLeakySecp256k1Signature,
  generateSecp256k1KeyPair,
  getSecp256k1PublicKey,
  leakySignSecp256k1,
  scalarSignSecp256k1,
  secp256k1SettlementDigest,
  verifySecp256k1Signature,
} from './secp256k1';

const order = secp256k1.Point.Fn.ORDER;
const scalar = (value: bigint): Uint8Array => numberToBytesBE(value, 32);
const digest = new Uint8Array(32);

describe('Leaky secp256k1 signatures', () => {
  it('pins r to G.x with no second x-coordinate lift', () => {
    const fixedR = BigInt(`0x${SECP256K1_LEAKY_R_HEX}`);
    expect(fixedR).toBe(secp256k1.Point.BASE.toAffine().x);
    expect(fixedR + order > secp256k1.Point.Fp.ORDER).toBe(true);
  });

  it.each([1n, 2n, order - 1n])(
    'recovers scalar %s after canonical low-s normalization',
    (value) => {
      const privateKey = scalar(value);
      const publicKey = getSecp256k1PublicKey(privateKey);
      const signature = leakySignSecp256k1(digest, privateKey);
      const parsed = secp256k1.Signature.fromBytes(signature, 'compact');
      expect(signature.length).toBe(64);
      expect(publicKey.length).toBe(64);
      expect(parsed.r).toBe(BigInt(`0x${SECP256K1_LEAKY_R_HEX}`));
      expect(parsed.s <= order / 2n).toBe(true);
      expect(
        secp256k1.verify(signature, digest, new Uint8Array([4, ...publicKey]), {
          prehash: false,
          lowS: true,
        }),
      ).toBe(true);
      expect(extractScalarFromLeakySecp256k1Signature(signature, digest, publicKey)).toEqual(
        privateKey,
      );
    },
  );

  it('uses both signs of s to recover the original key rather than its negation', () => {
    const fixedR = BigInt(`0x${SECP256K1_LEAKY_R_HEX}`);
    const first = secp256k1.Signature.fromBytes(leakySignSecp256k1(digest, scalar(1n)), 'compact');
    const second = secp256k1.Signature.fromBytes(leakySignSecp256k1(digest, scalar(2n)), 'compact');
    expect(first.s).toBe(fixedR);
    expect(second.s).toBe(order - 2n * fixedR);
  });

  it('hashes the application address exactly once and binds the signature to that application', () => {
    const address = new Uint8Array(32).fill(7);
    const message = secp256k1SettlementDigest(address);
    expect(message).toEqual(sha256(address));
    const pair = generateSecp256k1KeyPair();
    const signature = leakySignSecp256k1(message, pair.privateKey);
    const changed = secp256k1SettlementDigest(new Uint8Array(32).fill(8));
    expect(() =>
      extractScalarFromLeakySecp256k1Signature(signature, changed, pair.publicKey),
    ).toThrow();
  });

  it('rejects malformed, ordinary-nonce and noncanonical high-s signatures', () => {
    const privateKey = scalar(2n);
    const publicKey = getSecp256k1PublicKey(privateKey);
    const signature = leakySignSecp256k1(digest, privateKey);
    const parsed = secp256k1.Signature.fromBytes(signature, 'compact');
    const highS = new secp256k1.Signature(parsed.r, order - parsed.s).toBytes('compact');
    expect(() =>
      extractScalarFromLeakySecp256k1Signature(signature.slice(1), digest, publicKey),
    ).toThrow();
    expect(() => extractScalarFromLeakySecp256k1Signature(highS, digest, publicKey)).toThrow();
    expect(() =>
      extractScalarFromLeakySecp256k1Signature(
        scalarSignSecp256k1(digest, privateKey),
        digest,
        publicKey,
      ),
    ).toThrow();
    expect(() =>
      extractScalarFromLeakySecp256k1Signature(
        signature,
        digest,
        getSecp256k1PublicKey(scalar(3n)),
      ),
    ).toThrow();
    const invalid = new Uint8Array(64);
    expect(() => extractScalarFromLeakySecp256k1Signature(invalid, digest, publicKey)).toThrow();
  });

  it('rejects invalid scalars, digests, application addresses and public-key encodings', () => {
    for (const privateKey of [new Uint8Array(31), scalar(0n), scalar(order)]) {
      expect(() => getSecp256k1PublicKey(privateKey)).toThrow();
      expect(() => leakySignSecp256k1(digest, privateKey)).toThrow();
    }
    expect(() => leakySignSecp256k1(new Uint8Array(31), scalar(1n))).toThrow();
    expect(() => secp256k1SettlementDigest(new Uint8Array(33))).toThrow();
    expect(() =>
      verifySecp256k1Signature(new Uint8Array(64), digest, new Uint8Array(64)),
    ).toThrow();
    expect(() =>
      verifySecp256k1Signature(new Uint8Array(64), digest, secp256k1.getPublicKey(scalar(1n))),
    ).toThrow();
  });

  it('fails closed for the exceptional zero-s fixed-nonce signature', () => {
    const fixedR = BigInt(`0x${SECP256K1_LEAKY_R_HEX}`);
    expect(() => leakySignSecp256k1(scalar(order - fixedR), scalar(1n))).toThrow('zero s');
  });
});

describe('Dedicated additive secp256k1 key shares', () => {
  it('generates distinct valid keypairs and ordinary proof-of-possession signatures', () => {
    const first = generateSecp256k1KeyPair();
    const second = generateSecp256k1KeyPair();
    expect(first.privateKey).not.toEqual(second.privateKey);
    expect(getSecp256k1PublicKey(first.privateKey)).toEqual(first.publicKey);
    const proof = scalarSignSecp256k1(digest, first.privateKey);
    expect(verifySecp256k1Signature(proof, digest, first.publicKey)).toBe(true);
    expect(verifySecp256k1Signature(proof, digest, second.publicKey)).toBe(false);
  });

  it('combines keys and reconstructs the same key after either party reveals a share', () => {
    const first = generateSecp256k1KeyPair();
    const second = generateSecp256k1KeyPair();
    const combined = combineSecp256k1PublicKeys(first.publicKey, second.publicKey);
    const complete = combineSecp256k1PrivateKeys(first.privateKey, second.privateKey);
    expect(getSecp256k1PublicKey(complete)).toEqual(combined);
    for (const [revealer, recipient] of [
      [first, second],
      [second, first],
    ]) {
      const signature = leakySignSecp256k1(digest, revealer.privateKey);
      const recovered = extractScalarFromLeakySecp256k1Signature(
        signature,
        digest,
        revealer.publicKey,
      );
      expect(
        getSecp256k1PublicKey(combineSecp256k1PrivateKeys(recovered, recipient.privateKey)),
      ).toEqual(combined);
    }
  });

  it('reduces combined scalars modulo n and rejects zero/infinity sums', () => {
    expect(() => combineSecp256k1PrivateKeys(scalar(1n), scalar(1n))).toThrow('distinct');
    expect(() =>
      combineSecp256k1PublicKeys(
        getSecp256k1PublicKey(scalar(1n)),
        getSecp256k1PublicKey(scalar(1n)),
      ),
    ).toThrow('distinct');
    expect(bytesToNumberBE(combineSecp256k1PrivateKeys(scalar(order - 1n), scalar(2n)))).toBe(1n);
    expect(() => combineSecp256k1PrivateKeys(scalar(1n), scalar(order - 1n))).toThrow('zero');
    expect(() =>
      combineSecp256k1PublicKeys(
        getSecp256k1PublicKey(scalar(1n)),
        getSecp256k1PublicKey(scalar(order - 1n)),
      ),
    ).toThrow('infinity');
  });
});
