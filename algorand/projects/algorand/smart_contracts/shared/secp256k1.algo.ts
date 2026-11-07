import { assert, BigUint, Bytes, bytes, ensureBudget, Global } from '@algorandfoundation/algorand-typescript'
import {
  Ecdsa,
  ecdsaPkDecompress,
  ecdsaVerify,
  extract,
  getByte,
  sha256,
} from '@algorandfoundation/algorand-typescript/op'

export function validateSecp256k1PublicKey(publicKey: bytes): void {
  assert(publicKey.length === 64, 'Secp256k1 public key must be 64-byte x || y')
  const prefix = getByte(publicKey, 63) % 2 === 0 ? Bytes.fromHex('02') : Bytes.fromHex('03')
  const [publicX, publicY] = ecdsaPkDecompress(Ecdsa.Secp256k1, prefix.concat(extract(publicKey, 0, 32)))
  assert(
    publicX === extract(publicKey, 0, 32) && publicY === extract(publicKey, 32, 32),
    'Invalid secp256k1 public key',
  )
}

export function validateSecp256k1KeyShares(firstPublicKey: bytes, secondPublicKey: bytes): void {
  validateSecp256k1PublicKey(firstPublicKey)
  validateSecp256k1PublicKey(secondPublicKey)
  assert(
    extract(firstPublicKey, 0, 32) !== extract(secondPublicKey, 0, 32),
    'Secp256k1 key shares must be distinct and must not cancel',
  )
}

export function verifyLeakySecp256k1(signature: bytes, publicKey: bytes): void {
  assert(signature.length === 64, 'Invalid leaky secp256k1 signature length')
  assert(publicKey.length === 64, 'Invalid secp256k1 public key length')
  const signatureR = extract(signature, 0, 32)
  const signatureS = extract(signature, 32, 32)
  assert(
    signatureR === Bytes.fromHex('79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'),
    'Signature must leak the secp256k1 secret',
  )
  assert(
    BigUint(signatureS) > BigUint(0) &&
      BigUint(signatureS) <= BigUint(Bytes.fromHex('7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0')),
    'Secp256k1 signature must use canonical low s',
  )
  ensureBudget(2400)
  assert(
    ecdsaVerify(
      Ecdsa.Secp256k1,
      sha256(Global.currentApplicationAddress.bytes),
      signatureR,
      signatureS,
      extract(publicKey, 0, 32),
      extract(publicKey, 32, 32),
    ),
    'Secp256k1 signature verification failed',
  )
}
