import { ObservableStore } from '@metamask/obs-store';
import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';
import { strict as assert } from 'assert';
import EventEmitter from 'events';
import sinon from 'sinon';

import TransactionController from '../../../../../app/scripts/controllers/transactions';
import { PostQuantumTransactions } from '../../../../../app/scripts/controllers/transactions/post-quantum';
import { ecdsaDisabledDelegation } from '../../../../../app/scripts/lib/pq/contracts';
import {
  bytesToHex,
  computeTxHash,
  parseFrameTransaction,
  verifyLeanSphincsProofs,
} from '../../../../../app/scripts/lib/pq/frame-transaction';
import {
  LeanSphincsKey,
  verify,
} from '../../../../../app/scripts/lib/pq/leansphincs';
import {
  createTestProviderTools,
  getTestAccounts,
} from '../../../../stub/provider';

const noop = () => true;
const CHAIN_ID = '0x2a0f1895';
const RECIPIENT = '0x2222222222222222222222222222222222222222';

describe('Transaction Controller with post-quantum accounts', function () {
  this.timeout(60000);

  let key;
  let keyHash;
  let account;
  let chain;
  let txController;
  let signEthTx;
  let providerResultStub;

  before(function () {
    key = new LeanSphincsKey(new Uint8Array(32).fill(9));
    keyHash = bytesToHex(keccak256(key.publicKey));
    account = getTestAccounts()[0];
  });

  beforeEach(function () {
    chain = { code: ecdsaDisabledDelegation(), stored: null };
    providerResultStub = { eth_getCode: '0x' };
    const { provider } = createTestProviderTools({
      scaffold: providerResultStub,
    });
    const blockTracker = new EventEmitter();
    blockTracker.getCurrentBlock = noop;
    blockTracker.getLatestBlock = noop;
    const postQuantum = new PostQuantumTransactions({
      query: async (method) => {
        if (method === 'eth_getCode') {
          return chain.code;
        }
        if (method === 'eth_getStorageAt') {
          return chain.stored ?? keyHash;
        }
        throw new Error(`unexpected ${method}`);
      },
      isEnabled: () => true,
      getKey: async () => ({ key, keyHash }),
    });
    signEthTx = sinon.stub().rejects(new Error('ECDSA signing was used'));
    txController = new TransactionController({
      provider,
      networkStore: new ObservableStore('705632405'),
      getChainId: () => CHAIN_ID,
      txHistoryLimit: 10,
      blockTracker,
      signTransaction: signEthTx,
      getPermittedAccounts: () => undefined,
      postQuantum,
    });
  });

  function addTx(id, overrides = {}) {
    const txMeta = {
      id,
      status: 'unapproved',
      time: id,
      ecfWalletNetworkId: '705632405',
      signingChainId: Number(CHAIN_ID),
      origin: 'ecf-wallet',
      txParams: {
        from: account.address,
        to: RECIPIENT,
        nonce: '0x3',
        value: '0x1',
        gas: '0x5208',
        maxFeePerGas: '0x77359400',
        maxPriorityFeePerGas: '0x3b9aca00',
        type: '0x2',
      },
      history: [{}],
      ...overrides,
    };
    txController.txStateManager.addTx(txMeta);
    return txMeta;
  }

  it('signs a migrated account’s transaction as a frame transaction', async function () {
    addTx(1);
    const rawTx = await txController.signTransaction(1);
    assert.ok(rawTx.startsWith('0x06'));
    assert.equal(signEthTx.callCount, 0);
    const tx = parseFrameTransaction(rawTx);
    assert.ok(verifyLeanSphincsProofs(tx, verify));
    assert.equal(tx.sender, account.address.toLowerCase());
    assert.equal(tx.nonce, 3n);
    assert.equal(tx.chainId, BigInt(CHAIN_ID));
    assert.equal(tx.frames[2].target, RECIPIENT);
    assert.equal(tx.frames[2].value, 1n);
    const txMeta = txController.txStateManager.getTx(1);
    assert.equal(txMeta.status, 'signed');
    assert.equal(txMeta.postQuantum.hash, bytesToHex(computeTxHash(tx)));
    assert.equal(txMeta.postQuantum.keyHash, keyHash);
    assert.equal(txMeta.postQuantum.signatures, 1);
    assert.equal(txMeta.r, undefined);
  });

  it('signs with ECDSA for an account that has not migrated', async function () {
    chain.code = '0x';
    signEthTx.callsFake(async (ethTx) => ethTx.sign(account.key));
    addTx(1);
    const rawTx = await txController.signTransaction(1);
    assert.ok(rawTx.startsWith('0x02'));
    assert.equal(signEthTx.callCount, 1);
    assert.equal(txController.txStateManager.getTx(1).postQuantum, undefined);
  });

  it('refuses to sign with ECDSA a transaction created as post-quantum', async function () {
    chain.code = '0x';
    addTx(1, { postQuantum: { keyHash } });
    await assert.rejects(
      txController.signTransaction(1),
      /no longer a post-quantum account/u,
    );
    assert.equal(signEthTx.callCount, 0);
  });

  it('refuses an account controlled by another post-quantum key', async function () {
    chain.stored = `0x${'77'.repeat(32)}`;
    addTx(1);
    await assert.rejects(
      txController.signTransaction(1),
      /post-quantum key this wallet does not hold/u,
    );
  });

  it('keeps one pending frame transaction per sender, but allows a replacement', async function () {
    // A submitted transaction has a hash; without one the pending tracker
    // would mark it failed.
    addTx(1, {
      status: 'submitted',
      hash: `0x${'12'.repeat(32)}`,
      rawTx: '0x06c0',
      txParams: { from: account.address, to: RECIPIENT, nonce: '0x2' },
    });
    sinon.stub(txController.pendingTxTracker, 'updatePendingTxs').resolves();
    sinon.stub(txController.pendingTxTracker, 'resubmitPendingTxs').resolves();
    addTx(2);
    await assert.rejects(
      txController.signTransaction(2),
      /one pending transaction at a time/u,
    );
    // A replacement for the pending nonce may be signed.
    addTx(3, {
      txParams: {
        ...txController.txStateManager.getTx(2).txParams,
        nonce: '0x2',
      },
    });
    const rawTx = await txController.signTransaction(3);
    assert.ok(rawTx.startsWith('0x06'));
  });

  it('records the frame hash, whatever hash the node returns', async function () {
    addTx(1);
    const rawTx = await txController.signTransaction(1);
    const expected = txController.txStateManager.getTx(1).postQuantum.hash;
    // keccak256(rawTx) would be wrong for a frame transaction.
    providerResultStub.eth_sendRawTransaction = bytesToHex(
      keccak256(Buffer.from(rawTx.slice(2), 'hex')),
    );
    await txController.publishTransaction(1, rawTx);
    assert.equal(txController.txStateManager.getTx(1).hash, expected);
    assert.equal(txController.txStateManager.getTx(1).status, 'submitted');
  });

  it('uses the frame hash for an already known transaction', async function () {
    addTx(1);
    const rawTx = await txController.signTransaction(1);
    providerResultStub.eth_sendRawTransaction = async (_, __, ___, end) => {
      end(new Error('known transaction'));
    };
    await txController.publishTransaction(1, rawTx);
    assert.equal(
      txController.txStateManager.getTx(1).hash,
      txController.txStateManager.getTx(1).postQuantum.hash,
    );
  });

  it('marks a frame transaction failed when any frame failed', async function () {
    addTx(1, { status: 'submitted', postQuantum: { keyHash } });
    await txController.confirmTransaction(1, {
      status: '0x1',
      frameReceipts: [{ status: '0x1' }, { status: '0x1' }, { status: '0x0' }],
    });
    assert.equal(txController.txStateManager.getTx(1).txReceipt.status, '0x0');
    addTx(2, { status: 'submitted', postQuantum: { keyHash } });
    await txController.confirmTransaction(2, {
      status: '0x1',
      frameReceipts: [{ status: '0x1' }, { status: '0x1' }, { status: '0x1' }],
    });
    assert.equal(txController.txStateManager.getTx(2).txReceipt.status, '0x1');
  });

  it('keeps the post-quantum details the background set when the UI edits a transaction', async function () {
    addTx(1, { postQuantum: { keyHash } });
    const edited = txController.txStateManager.getTx(1);
    await txController.updateTransaction({
      ...edited,
      txParams: { ...edited.txParams, gas: '0x6000' },
      postQuantum: { keyHash: '0xforged', hash: '0xforged' },
    });
    const stored = txController.txStateManager.getTx(1);
    assert.equal(stored.postQuantum.keyHash, keyHash);
    assert.equal(stored.postQuantum.hash, undefined);
    // The total is recomputed for the edited gas.
    assert.ok(stored.postQuantum.maxGas > 0x6000);
  });

  describe('sending the whole balance (the send form’s Max)', function () {
    const BALANCE = 10n ** 18n;

    beforeEach(function () {
      providerResultStub.eth_getBalance = `0x${BALANCE.toString(16)}`;
    });

    const fits = (txMeta) =>
      BigInt(txMeta.txParams.value) + BigInt(txMeta.postQuantum.maxFee) <=
      BALANCE;

    it('sends the balance less the post-quantum fee budget, not less a plain send’s fee', async function () {
      addTx(1, { postQuantum: { keyHash } });
      const txMeta = await txController.setPostQuantumSendMax(1);
      const stored = txController.txStateManager.getTx(1);
      assert.equal(stored.txParams.value, txMeta.txParams.value);
      assert.equal(stored.postQuantum.sendMax, true);
      assert.ok(fits(stored));
      const value = BigInt(stored.txParams.value);
      const fee = BigInt(stored.postQuantum.maxFee);
      // Far more than 21000 gas: the proof and its verification.
      assert.ok(fee > 21000n * 0x77359400n * 10n);
      // Nothing is left but rounding from refitting the encoded size.
      assert.ok(BALANCE - value - fee < 64n * 0x77359400n);

      // The signed transaction carries that value within that budget.
      const tx = parseFrameTransaction(await txController.signTransaction(1));
      assert.equal(tx.frames[2].value, value);
      assert.ok(tx.maxFee + value <= BALANCE);
    });

    it('refits the amount when the fees are edited', async function () {
      addTx(1, { postQuantum: { keyHash } });
      await txController.setPostQuantumSendMax(1);
      const before = txController.txStateManager.getTx(1);
      await txController.updateTransaction({
        ...before,
        txParams: { ...before.txParams, maxFeePerGas: '0xee6b2800' },
      });
      const after = txController.txStateManager.getTx(1);
      assert.equal(after.postQuantum.sendMax, true);
      assert.ok(fits(after));
      assert.ok(BigInt(after.txParams.value) < BigInt(before.txParams.value));
    });

    it('ends when the amount is edited', async function () {
      addTx(1, { postQuantum: { keyHash } });
      await txController.setPostQuantumSendMax(1);
      const before = txController.txStateManager.getTx(1);
      await txController.updateTransaction({
        ...before,
        txParams: { ...before.txParams, value: '0x2' },
      });
      const after = txController.txStateManager.getTx(1);
      assert.equal(after.txParams.value, '0x2');
      assert.equal(after.postQuantum.sendMax, undefined);
    });

    it('applies only to the wallet’s own post-quantum ETH sends', async function () {
      addTx(1);
      addTx(2, { postQuantum: { keyHash }, origin: 'https://dapp.example' });
      addTx(3, { postQuantum: { keyHash } });
      txController.txStateManager.updateTx(
        {
          ...txController.txStateManager.getTx(3),
          txParams: {
            ...txController.txStateManager.getTx(3).txParams,
            data: '0xa9059cbb',
          },
        },
        'test',
      );
      for (const id of [1, 2, 3]) {
        const { value } = txController.txStateManager.getTx(id).txParams;
        await assert.rejects(txController.setPostQuantumSendMax(id));
        assert.equal(
          txController.txStateManager.getTx(id).txParams.value,
          value,
        );
      }
    });

    it('refuses when the balance does not cover the fee', async function () {
      providerResultStub.eth_getBalance = '0x3e8';
      addTx(1, { postQuantum: { keyHash } });
      await assert.rejects(
        txController.setPostQuantumSendMax(1),
        /does not cover the post-quantum fee/u,
      );
      assert.equal(txController.txStateManager.getTx(1).txParams.value, '0x1');
    });
  });

  describe('a transaction the wallet proposes (post-quantum migration)', function () {
    function stubDefaults() {
      sinon.stub(txController, 'addTxGasDefaults').callsFake(async (txMeta) => {
        txMeta.txParams = {
          ...txMeta.txParams,
          gas: '0x5208',
          maxFeePerGas: '0x77359400',
          maxPriorityFeePerGas: '0x3b9aca00',
          type: '0x2',
        };
        return txMeta;
      });
      sinon.stub(txController, '_determineTransactionCategory').resolves({});
      sinon.stub(txController, '_getSecurityAlerts').resolves([]);
      sinon.stub(txController, '_simulateTransaction');
      txController.getSelectedAddress = () => account.address.toLowerCase();
      txController.nonceTracker.getNonceLock = async () => ({
        nextNonce: 4,
        nonceDetails: {},
        releaseLock: noop,
      });
    }

    afterEach(function () {
      sinon.restore();
    });

    const params = () => ({
      from: account.address.toLowerCase(),
      to: RECIPIENT,
      value: '0x0',
    });

    it('waits for the user to approve it on the confirmation page, saying why', async function () {
      stubDefaults();
      const shown = sinon.spy();
      txController.on('newUnapprovedTx', shown);
      providerResultStub.eth_sendRawTransaction = '0x00';
      const { txMeta, finished } = await txController.requestWalletTransaction(
        params(),
        { purpose: 'postQuantumPurposeFirstTransaction' },
      );
      assert.equal(shown.callCount, 1);
      const stored = txController.txStateManager.getTx(txMeta.id);
      assert.equal(stored.status, 'unapproved');
      assert.equal(stored.origin, 'ecf-wallet');
      assert.equal(stored.walletPurpose, 'postQuantumPurposeFirstTransaction');

      // The UI cannot change why the wallet proposes it.
      await txController.updateTransaction({
        ...stored,
        walletPurpose: 'somethingElse',
      });
      assert.equal(
        txController.txStateManager.getTx(txMeta.id).walletPurpose,
        'postQuantumPurposeFirstTransaction',
      );

      await txController.updateAndApproveTransaction(
        txController.txStateManager.getTx(txMeta.id),
      );
      const submitted = await finished;
      assert.equal(submitted.status, 'submitted');
      assert.equal(submitted.hash, submitted.postQuantum.hash);
    });

    it('reports the user’s rejection', async function () {
      stubDefaults();
      const { txMeta, finished } =
        await txController.requestWalletTransaction(params());
      txController.cancelTransaction(txMeta.id);
      await assert.rejects(finished, { code: 4001 });
      // A rejected transaction is dropped from the list.
      assert.equal(txController.txStateManager.getTx(txMeta.id), undefined);
    });
  });
});
