import { TestExecutionContext } from '@algorandfoundation/algorand-typescript-testing'
import { Bytes, Global, OnCompleteAction, Uint64 } from '@algorandfoundation/algorand-typescript'
import { AssetHolding } from '@algorandfoundation/algorand-typescript/op'
import { beforeEach, describe, expect, it } from 'vitest'
import { numberToBytesBE } from '@noble/curves/abstract/utils'
import { secp256k1 } from '@noble/curves/secp256k1'
import {
  extractScalarFromLeakySecp256k1Signature,
  getSecp256k1PublicKey,
  leakySignSecp256k1,
  scalarSignSecp256k1,
  secp256k1SettlementDigest,
} from '../../../../../leakswap-utils/src/secp256k1'
import { LeakSwapSecp256k1 } from '../leak_swap_secp256k1/contract.algo'
import { AsaLeakSwapSecp256k1 } from '../leak_swap_asa_secp256k1/contract.algo'
import { sponsorAddress } from '../leak_swap/sponsor_address.algo'
import { asaSponsorAddress } from '../leak_swap_asa/sponsor_address.algo'

const ctx = new TestExecutionContext()
const networks = {
  mainnet: 'wGHE2Pwdvd7S12BL5FaOP20EGYesN73ktiC1qzkkit8=',
  testnet: 'SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=',
  betanet: 'mFgazF+2uRS1tMiL9dsj01hJGySEmPN28B/TjjvpVW0=',
}

for (const variant of ['ALGO', 'ASA'] as const) {
  describe(`${variant} secp256k1 contract`, () => {
    const aliSecret = numberToBytesBE(1n, 32)
    const xinSecret = numberToBytesBE(2n, 32)
    let cachedAsset: ReturnType<typeof ctx.any.asset> | undefined
    let cachedTreasury: ReturnType<typeof ctx.any.account> | undefined
    const attemptedGroups: Array<typeof ctx.txn.activeGroup> = []

    beforeEach(() => {
      ctx.reset()
      cachedAsset = undefined
      cachedTreasury = undefined
      attemptedGroups.length = 0
      ctx.defaultSender = ctx.any.account()
      ctx.ledger.patchGlobalData({
        round: 100,
        minTxnFee: 1000,
        minBalance: 100_000,
        assetOptInMinBalance: 100_000,
        genesisHash: Bytes.fromBase64('SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI='),
      })
    })

    function fixture(
      quantity = 1_000_199n,
      first = getSecp256k1PublicKey(aliSecret),
      second = getSecp256k1PublicKey(xinSecret),
      t0 = 1000,
      t1 = 2000,
      network: keyof typeof networks = 'testnet',
      assetId = network === 'mainnet' ? 31566704 : 10458941,
    ) {
      ctx.ledger.patchGlobalData({ genesisHash: Bytes.fromBase64(networks[network]) })
      const contract =
        variant === 'ASA' ? ctx.contract.create(AsaLeakSwapSecp256k1) : ctx.contract.create(LeakSwapSecp256k1)
      const ali = ctx.defaultSender
      const xin = ctx.any.account()
      const asset = (cachedAsset ??= ctx.any.asset({ assetId, decimals: Uint64(6), defaultFrozen: false }))
      ctx.txn.createScope([ctx.any.txn.applicationCall({ appId: contract })]).execute(() => {
        if (contract instanceof AsaLeakSwapSecp256k1)
          contract.createApplication(Bytes(first), xin, Bytes(second), t0, t1, asset, Uint64(quantity))
        else contract.createApplication(Bytes(first), xin, Bytes(second), t0, t1)
      })
      const app = ctx.ledger.getApplicationForContract(contract)
      ctx.ledger.patchAccountData(app.address, { account: { balance: Uint64(5_000_000), minBalance: Uint64(100_000) } })
      if (contract instanceof AsaLeakSwapSecp256k1) {
        const funding = ctx.any.txn.payment({ sender: ali, receiver: app.address, amount: 200_000 })
        ctx.txn
          .createScope([funding, ctx.any.txn.applicationCall({ appId: contract })], 1)
          .execute(() => contract.initializeEscrow(funding))
        ctx.ledger.updateAssetHolding(app.address, asset, quantity, false)
        ctx.ledger.updateAssetHolding(ali, asset, 0, false)
        ctx.ledger.updateAssetHolding(xin, asset, 0, false)
      }
      const treasury = (cachedTreasury ??= ctx.any.account({
        address: Bytes.fromHex('53221b015cfadb890ec7d16db87c2bc96ea3de91c9b72ad1cd384e6eb1e16874'),
        balance: Uint64(100_000),
        minBalance: Uint64(100_000),
      }))
      const sponsor = variant === 'ASA' ? asaSponsorAddress(app.id, ali, xin) : sponsorAddress(app.id, ali, xin)
      ctx.any.account({ address: sponsor.bytes, balance: Uint64(320_000), minBalance: Uint64(100_000) })
      const digest = secp256k1SettlementDigest(Buffer.from(app.address.bytes as unknown as string, 'hex'))
      return { contract, app, ali, xin, asset, sponsor, digest, treasury }
    }

    function ready(state: ReturnType<typeof fixture>, attack = '') {
      const stranger = ctx.any.account()
      const payment = ctx.any.txn.payment({
        sender: state.sponsor,
        receiver: state.ali,
        amount: 102_000,
        fee: 0,
        closeRemainderTo: Global.zeroAddress,
      })
      const call = ctx.any.txn.applicationCall({
        appId: state.contract,
        sender: attack === 'caller' ? stranger : state.ali,
      })
      return ctx.txn.createScope([payment, call], 1).execute(() => {
        attemptedGroups.push(ctx.txn.activeGroup)
        return state.contract.setReady(payment)
      })
    }

    function settle(
      state: ReturnType<typeof fixture>,
      method: 'claim' | 'refund' | 'punish',
      signature?: Uint8Array,
      attack = '',
      withOptIn = false,
    ) {
      const recipient = method === 'claim' ? state.xin : state.ali
      const stranger = ctx.any.account()
      const payment = ctx.any.txn.payment({
        sender: attack === 'sponsor' ? stranger : state.sponsor,
        receiver: attack === 'receiver' ? stranger : recipient,
        amount: attack === 'amount' ? 1 : 0,
        fee: attack === 'fee' ? 1 : 0,
        closeRemainderTo: attack === 'close' ? stranger : recipient,
        rekeyTo: attack === 'payment-rekey' ? stranger : Global.zeroAddress,
      })
      const call = ctx.any.txn.applicationCall({
        appId: state.contract,
        sender: attack === 'caller' ? stranger : recipient,
        onCompletion: OnCompleteAction.DeleteApplication,
        rekeyTo: attack === 'call-rekey' ? stranger : Global.zeroAddress,
      })
      const extra = ctx.any.txn.payment()
      const optIn = withOptIn
        ? ctx.any.txn.assetTransfer({
            sender: attack === 'opt-sender' ? stranger : recipient,
            assetReceiver: attack === 'opt-receiver' ? stranger : recipient,
            xferAsset: attack === 'opt-asset' ? ctx.any.asset() : state.asset,
            assetAmount: attack === 'opt-amount' ? 1 : 0,
            fee: attack === 'opt-fee' ? 1 : 0,
            assetCloseTo: attack === 'opt-close' ? stranger : Global.zeroAddress,
            assetSender: attack === 'opt-clawback' ? stranger : Global.zeroAddress,
            rekeyTo: attack === 'opt-rekey' ? stranger : Global.zeroAddress,
          })
        : undefined
      const group =
        attack === 'prefix'
          ? [extra, ctx.any.txn.payment(), payment, call]
          : attack === 'suffix'
            ? [payment, call, extra]
            : attack === 'reversed'
              ? [call, payment]
              : [payment, ...(optIn ? [optIn] : []), call]
      return ctx.txn
        .createScope(group, attack === 'prefix' ? 3 : attack === 'reversed' ? 0 : withOptIn ? 2 : 1)
        .execute(() => {
          attemptedGroups.push(ctx.txn.activeGroup)
          const signed = Bytes(
            method === 'punish'
              ? new Uint8Array()
              : (signature ?? leakySignSecp256k1(state.digest, method === 'claim' ? xinSecret : aliSecret)),
          )
          if (state.contract instanceof AsaLeakSwapSecp256k1) {
            if (method === 'claim') state.contract.leakyClaim(signed)
            else if (method === 'refund') state.contract.leakyRefund(signed)
            else state.contract.punishRefund()
          } else {
            if (method === 'claim') state.contract.leakyClaim(signed, payment)
            else if (method === 'refund') state.contract.leakyRefund(signed, payment)
            else state.contract.punishRefund(payment)
          }
        })
    }

    function snapshot(state: ReturnType<typeof fixture>) {
      const accounts = [state.app.address, state.ali, state.xin, state.treasury, state.sponsor]
      return {
        appId: ctx.ledger.getApplicationForContract(state.contract).id.toString(),
        ali: state.contract.aliAlgoAddr.value.bytes.toString(),
        xin: state.contract.xinAlgoAddr.value.bytes.toString(),
        aliKey: state.contract.aliXternalPK.value.toString(),
        xinKey: state.contract.xinXternalPK.value.toString(),
        t0: state.contract.t0.value.toString(),
        t1: state.contract.t1.value.toString(),
        ready: state.contract.aliReady.value,
        initialized: state.contract instanceof AsaLeakSwapSecp256k1 ? state.contract.initialized.value : undefined,
        asset:
          state.contract instanceof AsaLeakSwapSecp256k1 ? state.contract.swapAsset.value.id.toString() : undefined,
        quantity: state.contract instanceof AsaLeakSwapSecp256k1 ? state.contract.quantity.value.toString() : undefined,
        balances: accounts.map((account) => account.balance.toString()),
        holdings:
          variant === 'ASA'
            ? accounts.map((account) => {
                const [balance, exists] = AssetHolding.assetBalance(account, state.asset)
                const [frozen] = AssetHolding.assetFrozen(account, state.asset)
                return { balance: balance.toString(), exists, frozen }
              })
            : [],
      }
    }

    function expectRejected(state: ReturnType<typeof fixture>, action: () => unknown, reason: string) {
      const before = snapshot(state)
      const groupCount = ctx.txn.groups.length
      attemptedGroups.length = 0
      expect(action).toThrowError(new Error(reason))
      expect(snapshot(state)).toEqual(before)
      expect(ctx.txn.groups).toHaveLength(groupCount)
      expect(attemptedGroups).toHaveLength(1)
      const settlements = attemptedGroups
        .flatMap((group) => group.itxnGroups.flatMap((inner) => inner.itxns))
        .filter((transaction) => Number(transaction.type) === 1 || Number(transaction.type) === 4)
      expect(settlements).toHaveLength(0)
    }

    it('verifies a real fixed-nonce signature and refunds Ali', () => {
      const state = fixture()
      settle(state, 'refund')
      expect(ctx.txn.lastGroup.lastItxnGroup().getPaymentInnerTxn().closeRemainderTo).toEqual(state.ali)
    })

    for (const party of ['Ali', 'Xin'] as const) {
      for (const length of [0, 32, 63, 65]) {
        it(`rejects ${party}'s ${length}-byte public key at creation`, () => {
          const invalid = new Uint8Array(length)
          expect(() =>
            fixture(
              1n,
              party === 'Ali' ? invalid : getSecp256k1PublicKey(aliSecret),
              party === 'Xin' ? invalid : getSecp256k1PublicKey(xinSecret),
            ),
          ).toThrowError(new Error('Secp256k1 public key must be 64-byte x || y'))
        })
      }
      it(`rejects ${party}'s invalid curve point`, () => {
        const invalid = getSecp256k1PublicKey(party === 'Ali' ? aliSecret : xinSecret)
        invalid[63] ^= 2
        expect(() =>
          fixture(
            1n,
            party === 'Ali' ? invalid : getSecp256k1PublicKey(aliSecret),
            party === 'Xin' ? invalid : getSecp256k1PublicKey(xinSecret),
          ),
        ).toThrowError(new Error('Invalid secp256k1 public key'))
      })
    }

    for (const cancellation of [false, true]) {
      it(`rejects ${cancellation ? 'inverse' : 'duplicate'} public shares`, () => {
        const first = getSecp256k1PublicKey(aliSecret)
        const second = cancellation ? secp256k1.Point.BASE.negate().toBytes(false).slice(1) : first
        expect(() => fixture(1n, first, second)).toThrowError(
          new Error('Secp256k1 key shares must be distinct and must not cancel'),
        )
      })
    }

    for (const [t0, t1] of [
      [99, 2000],
      [100, 2000],
      [1000, 1000],
      [1000, 999],
    ]) {
      it(`rejects invalid creation deadlines ${t0}/${t1}`, () => {
        const reason =
          variant === 'ASA'
            ? 'Invalid round deadlines'
            : t1 <= t0
              ? 't1 must be greater than t0'
              : 't0 must be in the future'
        expect(() => fixture(1n, undefined, undefined, t0, t1)).toThrowError(new Error(reason))
      })
    }

    it('only Ali can set Ready with the designated sponsor', () => {
      const state = fixture()
      expectRejected(
        state,
        () => ready(state, 'caller'),
        variant === 'ASA' ? 'Wrong settlement sender' : 'Only Ali can set the contract to ready!',
      )
      expect(state.contract.aliReady.value).toBe(false)
      ready(state)
      expect(state.contract.aliReady.value).toBe(true)
      expect(state.contract.getContractState()).toEqual(1)
    })

    for (const isReady of [false, true]) {
      for (const round of [999, 1000, 1001, 1999, 2000, 2001]) {
        for (const method of ['claim', 'refund', 'punish'] as const) {
          it(`${method} at round ${round}, Ready=${isReady}`, () => {
            const state = fixture()
            if (isReady) ready(state)
            ctx.ledger.patchGlobalData({ round, latestTimestamp: 4_000_000_000 })
            expect(state.contract.getContractState()).toEqual(round >= 2000 ? 3 : round > 1000 ? 2 : isReady ? 1 : 0)
            const allowed =
              method === 'claim'
                ? (isReady || round > 1000) && round < 2000
                : method === 'refund'
                  ? !isReady && round <= 1000
                  : round >= 2000
            if (allowed) {
              settle(state, method)
              const receiver = method === 'claim' ? state.xin : state.ali
              const reserve = ctx.txn.lastGroup.lastItxnGroup().getPaymentInnerTxn()
              expect(reserve.closeRemainderTo).toEqual(variant === 'ASA' ? state.ali : receiver)
              if (variant === 'ASA') {
                const transfers = ctx.txn.lastGroup.itxnGroups
                  .flatMap((group) => group.itxns)
                  .filter((transaction) => 'assetReceiver' in transaction)
                expect(transfers).toHaveLength(1)
                expect(transfers[0].assetCloseTo).toEqual(receiver)
                expect(transfers[0].xferAsset).toEqual(state.asset)
              }
            } else {
              const reason =
                variant === 'ASA'
                  ? method === 'claim'
                    ? 'Claim is outside its round window'
                    : method === 'refund'
                      ? 'Refund is outside its round window'
                      : 'Cannot punish before t1'
                  : method === 'claim'
                    ? round >= 2000
                      ? 'Cannot claim after t1!'
                      : 'Cannot claim: time must be past t0 OR Ali must have set ready!'
                    : method === 'refund'
                      ? round > 1000
                        ? 'Cannot refund after t0!'
                        : 'Cannot refund after set ready!'
                      : 'Cannot punish refund before t1!'
              expectRejected(state, () => settle(state, method), reason)
            }
          })
        }
      }
    }

    for (const method of ['claim', 'refund'] as const) {
      for (const attack of [
        'short',
        'long',
        'zero-s',
        'high-s',
        'ordinary-nonce',
        'wrong-party',
        'wrong-application',
        'wrong-r',
        'changed-s',
      ]) {
        it(`${method} rejects ${attack} signatures`, () => {
          const state = fixture()
          const otherDigest = attack === 'wrong-application' ? fixture().digest : state.digest
          if (method === 'claim') ctx.ledger.patchGlobalData({ round: 1001 })
          const secret = method === 'claim' ? xinSecret : aliSecret
          let signature = leakySignSecp256k1(state.digest, secret)
          if (attack === 'short') signature = signature.slice(0, 63)
          else if (attack === 'long') signature = new Uint8Array([...signature, 0])
          else if (attack === 'zero-s') signature.set(new Uint8Array(32), 32)
          else if (attack === 'high-s') {
            const parsed = secp256k1.Signature.fromBytes(signature, 'compact')
            signature.set(numberToBytesBE(secp256k1.Point.Fn.ORDER - parsed.s, 32), 32)
          } else if (attack === 'ordinary-nonce') signature = scalarSignSecp256k1(state.digest, secret)
          else if (attack === 'wrong-party')
            signature = leakySignSecp256k1(state.digest, method === 'claim' ? aliSecret : xinSecret)
          else if (attack === 'wrong-application') signature = leakySignSecp256k1(otherDigest, secret)
          else if (attack === 'wrong-r') signature[0] ^= 1
          else signature[63] ^= 1
          const reason =
            attack === 'short' || attack === 'long'
              ? 'Invalid leaky secp256k1 signature length'
              : attack === 'zero-s' || attack === 'high-s'
                ? 'Secp256k1 signature must use canonical low s'
                : attack === 'ordinary-nonce' || attack === 'wrong-r'
                  ? 'Signature must leak the secp256k1 secret'
                  : 'Secp256k1 signature verification failed'
          expectRejected(state, () => settle(state, method, signature), reason)
          expect(state.contract.aliReady.value).toBe(false)
        })
      }
    }

    it('preserves Ready after a rejected claim and permits a correctly signed retry', () => {
      const state = fixture()
      ready(state)
      const wrongSignature = leakySignSecp256k1(state.digest, aliSecret)
      expectRejected(state, () => settle(state, 'claim', wrongSignature), 'Secp256k1 signature verification failed')
      expect(state.contract.aliReady.value).toBe(true)
      settle(state, 'claim')
      const payment = ctx.txn.lastGroup.lastItxnGroup().getPaymentInnerTxn()
      expect(payment.closeRemainderTo).toEqual(variant === 'ASA' ? state.ali : state.xin)
      if (variant === 'ASA') {
        const transfer = ctx.txn.lastGroup.getItxnGroup(0).getAssetTransferInnerTxn()
        expect(transfer.assetCloseTo).toEqual(state.xin)
      }
    })

    it('accepts both normalization paths and exposes the expected Ali share', () => {
      const paths = new Set<boolean>()
      for (let scalar = 1n; scalar <= 8n; scalar++) {
        const secret = numberToBytesBE(scalar, 32)
        const publicKey = getSecp256k1PublicKey(secret)
        const state = fixture(1n, publicKey, getSecp256k1PublicKey(numberToBytesBE(11n, 32)))
        const signature = leakySignSecp256k1(state.digest, secret)
        const rawS =
          (BigInt(`0x${Buffer.from(state.digest).toString('hex')}`) + secp256k1.Point.BASE.x * scalar) %
          secp256k1.Point.Fn.ORDER
        paths.add(rawS > secp256k1.Point.Fn.ORDER / 2n)
        settle(state, 'refund', signature)
        expect(extractScalarFromLeakySecp256k1Signature(signature, state.digest, publicKey)).toEqual(secret)
      }
      expect(paths).toEqual(new Set([false, true]))
    })

    for (const method of ['claim', 'refund', 'punish'] as const) {
      for (const attack of [
        'sponsor',
        'caller',
        'receiver',
        'amount',
        'fee',
        'close',
        'payment-rekey',
        'call-rekey',
        'prefix',
        'suffix',
        'reversed',
      ]) {
        it(`${method} rejects sponsor/group attack: ${attack}`, () => {
          const state = fixture()
          ctx.ledger.patchGlobalData({ round: method === 'claim' ? 1001 : method === 'punish' ? 2000 : 100 })
          const reasons =
            variant === 'ASA'
              ? {
                  sponsor: 'Wrong ASA sponsor',
                  caller: 'Wrong settlement sender',
                  receiver: 'Invalid sponsor payment',
                  amount: 'Invalid sponsor close-out',
                  fee: 'Invalid sponsor payment',
                  close: 'Invalid sponsor close-out',
                  'payment-rekey': 'Settlement must not rekey',
                  'call-rekey': 'Settlement must not rekey',
                  prefix: 'Invalid ASA sponsor group',
                  suffix: 'Invalid ASA sponsor group',
                  reversed: 'Invalid transaction type: 6',
                }
              : {
                  sponsor: 'Payment must come from the designated sponsor',
                  caller:
                    method === 'claim'
                      ? 'Only Xin can do leaky claim!'
                      : method === 'refund'
                        ? 'Only Ali can do leaky refund!'
                        : 'Only Ali can do punish refund!',
                  receiver: 'Wrong sponsor payment receiver',
                  amount: 'Settlement sponsor payment must have zero amount',
                  fee: 'Sponsor payment must not pay a fee',
                  close: 'Wrong sponsor close-out recipient',
                  'payment-rekey': 'Sponsor payment must not rekey',
                  'call-rekey': 'Swap application call must not rekey',
                  prefix: 'Sponsored group must contain exactly two transactions',
                  suffix: 'Sponsored group must contain exactly two transactions',
                  reversed: 'Swap application call must be second in the group',
                }
          expectRejected(state, () => settle(state, method, undefined, attack), reasons[attack as keyof typeof reasons])
        })
      }
    }

    if (variant === 'ASA') {
      for (const network of ['mainnet', 'testnet', 'betanet'] as const) {
        for (const assetId of [31566704, 246516580, 246519683, 10458941, 12345]) {
          it(`${network} only accepts its curated asset: ${assetId}`, () => {
            const create = () => fixture(1n, undefined, undefined, 1000, 2000, network, assetId)
            const allowed =
              network === 'mainnet'
                ? [31566704, 246516580, 246519683].includes(assetId)
                : network === 'testnet' && assetId === 10458941
            if (allowed) expect(create).not.toThrow()
            else expect(create).toThrowError(new Error('Asset is not curated on this network'))
          })
        }
      }

      for (const method of ['claim', 'refund', 'punish'] as const) {
        it(`${method} permits an exact recipient opt-in and closes the correct asset`, () => {
          const state = fixture()
          ctx.ledger.patchGlobalData({ round: method === 'claim' ? 1001 : method === 'punish' ? 2000 : 100 })
          settle(state, method, undefined, '', true)
          const transfer = ctx.txn.lastGroup.getItxnGroup(0).getAssetTransferInnerTxn()
          expect(transfer.xferAsset).toEqual(state.asset)
          expect(transfer.assetCloseTo).toEqual(method === 'claim' ? state.xin : state.ali)
        })
        for (const attack of [
          'opt-sender',
          'opt-receiver',
          'opt-asset',
          'opt-amount',
          'opt-fee',
          'opt-close',
          'opt-clawback',
          'opt-rekey',
        ]) {
          it(`${method} rejects recipient opt-in attack: ${attack}`, () => {
            const state = fixture()
            ctx.ledger.patchGlobalData({ round: method === 'claim' ? 1001 : method === 'punish' ? 2000 : 100 })
            const reason =
              attack === 'opt-sender' || attack === 'opt-receiver'
                ? 'Wrong opt-in recipient'
                : attack === 'opt-asset' || attack === 'opt-amount'
                  ? 'Wrong opt-in asset or amount'
                  : attack === 'opt-fee'
                    ? 'Opt-in fees must be pooled'
                    : 'Unsafe opt-in fields'
            expectRejected(state, () => settle(state, method, undefined, attack, true), reason)
          })
        }
      }

      for (const quantity of [1n, 199n, 200n, 201n, 1_000_199n, 1_000_200n, 18_446_744_073_709_551_615n]) {
        for (const eligibility of ['eligible', 'missing', 'frozen']) {
          it(`claim fee for quantity=${quantity}, treasury=${eligibility}`, () => {
            const state = fixture(quantity)
            if (eligibility !== 'missing')
              ctx.ledger.updateAssetHolding(state.treasury, state.asset, 0, eligibility === 'frozen')
            ctx.ledger.patchGlobalData({ round: 1001 })
            settle(state, 'claim')
            const fee = eligibility === 'eligible' ? quantity / 200n : 0n
            const transfers = ctx.txn.lastGroup.itxnGroups
              .flatMap((group) => group.itxns)
              .filter((transaction) => 'assetReceiver' in transaction)
            expect(transfers).toHaveLength(fee > 0n ? 2 : 1)
            if (fee > 0n) {
              expect(transfers[0].assetReceiver).toEqual(state.treasury)
              expect(BigInt(transfers[0].assetAmount.toString())).toBe(fee)
              expect(Number(transfers[0].fee)).toBe(0)
            }
            expect(transfers[transfers.length - 1]?.assetCloseTo).toEqual(state.xin)
            expect(ctx.txn.lastGroup.lastItxnGroup().getPaymentInnerTxn().closeRemainderTo).toEqual(state.ali)
          })
        }
      }
      for (const failure of ['underfunded', 'escrow-frozen', 'recipient-frozen']) {
        it(`claim rejects ${failure} ASA funding`, () => {
          const state = fixture()
          ctx.ledger.patchGlobalData({ round: 1001 })
          ctx.ledger.updateAssetHolding(
            state.app.address,
            state.asset,
            failure === 'underfunded' ? 1 : 1_000_199,
            failure === 'escrow-frozen',
          )
          ctx.ledger.updateAssetHolding(state.xin, state.asset, 0, failure === 'recipient-frozen')
          const reason =
            failure === 'underfunded'
              ? 'Escrow ASA funding is unavailable'
              : failure === 'escrow-frozen'
                ? 'Escrow ASA holding is unavailable'
                : 'Recipient must have an unfrozen ASA holding'
          expectRejected(state, () => settle(state, 'claim'), reason)
        })
      }
      for (const method of ['refund', 'punish'] as const) {
        for (const quantity of [0, 100, 1_000_199, 2_000_398]) {
          it(`${method} returns deposited quantity=${quantity} without a fee`, () => {
            const state = fixture()
            if (method === 'punish') ctx.ledger.patchGlobalData({ round: 2000 })
            ctx.ledger.updateAssetHolding(state.app.address, state.asset, quantity, false)
            ctx.ledger.updateAssetHolding(state.treasury, state.asset, 0, false)
            settle(state, method)
            const transfers = ctx.txn.lastGroup.itxnGroups
              .flatMap((group) => group.itxns)
              .filter((transaction) => 'assetReceiver' in transaction)
            expect(transfers).toHaveLength(1)
            expect(Number(transfers[0].assetAmount)).toBe(0)
            expect(transfers[0].assetCloseTo).toEqual(state.ali)
          })
        }
      }
    } else {
      for (const attack of ['valid', 'short-key', 'wrong-key', 'bad-signature']) {
        it(`public verifier ${attack === 'valid' ? 'accepts' : 'rejects'} ${attack}`, () => {
          const state = fixture()
          const signature =
            attack === 'bad-signature' ? new Uint8Array(64) : leakySignSecp256k1(state.digest, aliSecret)
          const publicKey = getSecp256k1PublicKey(attack === 'wrong-key' ? xinSecret : aliSecret)
          const call = ctx.any.txn.applicationCall({ appId: state.contract })
          const verify = () =>
            ctx.txn.createScope([call]).execute(() => {
              attemptedGroups.push(ctx.txn.activeGroup)
              if (state.contract instanceof LeakSwapSecp256k1)
                state.contract.verifySignature(
                  Bytes(signature),
                  Bytes(attack === 'short-key' ? publicKey.slice(1) : publicKey),
                )
            })
          if (attack === 'valid') expect(verify).not.toThrow()
          else
            expectRejected(
              state,
              verify,
              attack === 'short-key'
                ? 'Invalid secp256k1 public key length'
                : attack === 'bad-signature'
                  ? 'Signature must leak the secp256k1 secret'
                  : 'Secp256k1 signature verification failed',
            )
        })
      }

      for (const [balance, treasuryBalance, expectedFee, treasuryMinimum = 100_000n] of [
        [5_000_199n, 100_000n, 25_000n],
        [5_000_000n, 0n, 0n],
        [20_000_000n, 0n, 100_000n],
        [100_000n, 100_000n, 0n],
        [100_502n, 100_000n, 502n],
        [5_000_000n, 200_000n, 25_000n, 200_000n],
        [5_000_000n, 100_000n, 0n, 200_000n],
      ]) {
        it(`claim fee for ALGO balance=${balance}, treasury=${treasuryBalance}/${treasuryMinimum}`, () => {
          const state = fixture()
          ctx.ledger.patchGlobalData({ round: 1001 })
          ctx.ledger.patchAccountData(state.app.address, { account: { balance: Uint64(balance) } })
          ctx.ledger.patchAccountData(state.treasury, {
            account: { balance: Uint64(treasuryBalance), minBalance: Uint64(treasuryMinimum) },
          })
          settle(state, 'claim')
          const payments = ctx.txn.lastGroup.itxnGroups
            .flatMap((group) => group.itxns)
            .filter((transaction) => Number(transaction.type) === 1)
          expect(payments).toHaveLength(expectedFee > 0n ? 2 : 1)
          if (expectedFee > 0n) {
            const payment = ctx.txn.lastGroup.getItxnGroup(0).getPaymentInnerTxn()
            expect(payment.receiver).toEqual(state.treasury)
            expect(BigInt(payment.amount.toString())).toBe(expectedFee)
            expect(Number(payment.fee)).toBe(0)
          }
          expect(ctx.txn.lastGroup.lastItxnGroup().getPaymentInnerTxn().closeRemainderTo).toEqual(state.xin)
        })
      }
    }
  })
}
