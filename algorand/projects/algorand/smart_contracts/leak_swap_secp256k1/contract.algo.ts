import { validateSecp256k1KeyShares, verifyLeakySecp256k1 } from '../shared/secp256k1.algo'
import {
  abimethod,
  Account,
  assert,
  assertMatch,
  Bytes,
  bytes,
  Contract,
  ensureBudget,
  Global,
  GlobalState,
  itxn,
  uint64,
} from '@algorandfoundation/algorand-typescript'
import { gtxn } from '@algorandfoundation/algorand-typescript'
import { AcctParams, Txn } from '@algorandfoundation/algorand-typescript/op'
import { sponsorAddress } from '../leak_swap/sponsor_address.algo'
export class LeakSwapSecp256k1 extends Contract {
  public aliAlgoAddr = GlobalState<Account>()
  public xinAlgoAddr = GlobalState<Account>()
  public aliXternalPK = GlobalState<bytes>()
  public xinXternalPK = GlobalState<bytes>()
  public t0 = GlobalState<uint64>()
  public t1 = GlobalState<uint64>()
  public aliReady = GlobalState({ initialValue: false })
  @abimethod({ allowActions: 'NoOp', onCreate: 'require' })
  public createApplication(
    aliXternalPK: bytes,
    xinAlgoAddr: Account,
    xinXternalPK: bytes,
    t0: uint64,
    t1: uint64,
  ): void {
    ensureBudget(2400)
    validateSecp256k1KeyShares(aliXternalPK, xinXternalPK)
    this.aliAlgoAddr.value = Global.creatorAddress
    this.aliXternalPK.value = aliXternalPK
    this.xinAlgoAddr.value = xinAlgoAddr
    this.xinXternalPK.value = xinXternalPK
    this.t0.value = t0
    this.t1.value = t1
    assert(t1 > t0, 't1 must be greater than t0')
    assert(t0 > Global.round, 't0 must be in the future')
    assert(t1 > Global.round, 't1 must be in the future')
  }
  private requireSponsor(payment: gtxn.PaymentTxn, recipient: Account, ready: boolean): void {
    assert(Global.groupSize === 2, 'Sponsored group must contain exactly two transactions')
    assert(Txn.groupIndex === 1, 'Swap application call must be second in the group')
    assert(payment.groupIndex === 0, 'Sponsor payment must be first in the group')
    assert(Txn.rekeyTo === Global.zeroAddress, 'Swap application call must not rekey')
    assert(payment.rekeyTo === Global.zeroAddress, 'Sponsor payment must not rekey')
    assert(payment.fee === 0, 'Sponsor payment must not pay a fee')
    assert(payment.receiver === recipient, 'Wrong sponsor payment receiver')
    if (ready) {
      assert(payment.amount === Global.minBalance + Global.minTxnFee * 2, 'Wrong setReady funding amount')
      assert(payment.closeRemainderTo === Global.zeroAddress, 'Cannot close out for setReady')
    } else {
      assert(payment.amount === 0, 'Settlement sponsor payment must have zero amount')
      assert(payment.closeRemainderTo === recipient, 'Wrong sponsor close-out recipient')
    }
    const sponsor = sponsorAddress(Global.currentApplicationId.id, this.aliAlgoAddr.value, this.xinAlgoAddr.value)
    assert(payment.sender === sponsor, 'Payment must come from the designated sponsor')
  }
  private disburseFunds(recipient: Account): void {
    itxn
      .payment({
        amount: 0,
        closeRemainderTo: recipient,
        receiver: recipient,
      })
      .submit()
  }
  public verifySignature(signature: bytes, xternalPK: bytes): void {
    this.leakyVerifySecp256k1(signature, xternalPK)
  }
  private leakyVerifySecp256k1(signature: bytes, xternalPK: bytes): void {
    verifyLeakySecp256k1(signature, xternalPK)
  }
  public setReady(sponsorPayment: gtxn.PaymentTxn): void {
    assertMatch(Txn, { sender: this.aliAlgoAddr.value }, 'Only Ali can set the contract to ready!')
    this.requireSponsor(sponsorPayment, this.aliAlgoAddr.value, true)
    assert(sponsorPayment.fee === 0, 'Sponsor payment must not pay a fee')
    this.aliReady.value = true
  }
  public getContractState(): uint64 {
    if (Global.round >= this.t1.value) {
      return 3
    }
    if (Global.round > this.t0.value) {
      return 2
    }
    if (this.aliReady.value) {
      return 1
    }
    return 0
  }
  @abimethod({ allowActions: 'DeleteApplication' })
  public leakyRefund(signature: bytes, sponsorPayment: gtxn.PaymentTxn): void {
    assertMatch(Txn, { sender: this.aliAlgoAddr.value }, 'Only Ali can do leaky refund!')
    this.requireSponsor(sponsorPayment, this.aliAlgoAddr.value, false)
    ensureBudget(2400)
    assert(Global.round <= this.t0.value, 'Cannot refund after t0!')
    assert(!this.aliReady.value, 'Cannot refund after set ready!')
    assert(sponsorPayment.fee === 0, 'Sponsor payment must not pay a fee')
    this.leakyVerifySecp256k1(signature, this.aliXternalPK.value)
    this.disburseFunds(this.aliAlgoAddr.value)
  }
  @abimethod({ allowActions: 'DeleteApplication' })
  public leakyClaim(signature: bytes, sponsorPayment: gtxn.PaymentTxn): void {
    assertMatch(Txn, { sender: this.xinAlgoAddr.value }, 'Only Xin can do leaky claim!')
    this.requireSponsor(sponsorPayment, this.xinAlgoAddr.value, false)
    ensureBudget(2400)
    assert(
      Global.round > this.t0.value || this.aliReady.value,
      'Cannot claim: time must be past t0 OR Ali must have set ready!',
    )
    assert(Global.round < this.t1.value, 'Cannot claim after t1!')
    assert(sponsorPayment.fee === 0, 'Sponsor payment must not pay a fee')
    this.leakyVerifySecp256k1(signature, this.xinXternalPK.value)
    const feeRecipient = Account(Bytes.fromHex('53221b015cfadb890ec7d16db87c2bc96ea3de91c9b72ad1cd384e6eb1e16874'))
    const platformFee: uint64 = Global.currentApplicationAddress.balance / 200
    const [recipientBalance] = AcctParams.acctBalance(feeRecipient)
    const [minimumBalance, recipientExists] = AcctParams.acctMinBalance(feeRecipient)
    const recipientMinimum = recipientExists && minimumBalance > Global.minBalance ? minimumBalance : Global.minBalance
    if (
      platformFee > 0 &&
      Global.currentApplicationAddress.balance - platformFee >= Global.minBalance &&
      (recipientBalance >= recipientMinimum || platformFee >= recipientMinimum - recipientBalance)
    ) {
      itxn.payment({ receiver: feeRecipient, amount: platformFee, fee: 0 }).submit()
    }
    this.disburseFunds(this.xinAlgoAddr.value)
  }
  @abimethod({ allowActions: 'DeleteApplication' })
  public punishRefund(sponsorPayment: gtxn.PaymentTxn): void {
    assertMatch(Txn, { sender: this.aliAlgoAddr.value }, 'Only Ali can do punish refund!')
    this.requireSponsor(sponsorPayment, this.aliAlgoAddr.value, false)
    assert(Global.round >= this.t1.value, 'Cannot punish refund before t1!')
    assert(sponsorPayment.fee === 0, 'Sponsor payment must not pay a fee')
    this.disburseFunds(this.aliAlgoAddr.value)
  }
}
