import { ObservableStore } from '@metamask/obs-store';
import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';
import { strict as assert } from 'assert';
import EventEmitter from 'events';
import sinon from 'sinon';

import TransactionController from '../../../../../app/scripts/controllers/transactions';
import { PostQuantumTransactions } from '../../../../../app/scripts/controllers/transactions/post-quantum';
import {
  ecdsaDisabledDelegation,
  MIGRATOR_ADDRESS,
  migrateCalldata,
} from '../../../../../app/scripts/lib/pq/contracts';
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
    chain = {
      code: ecdsaDisabledDelegation(),
      stored: null,
      nonce: '0x3',
      record: { keyHash, migratedAt: 1, accountedNonce: 3, signatures: 0 },
    };
    providerResultStub = { eth_getCode: '0x' };
    const { provider } = createTestProviderTools({
      scaffold: providerResultStub,
    });
    const blockTracker = new EventEmitter();
    blockTracker.getCurrentBlock = noop;
    blockTracker.getLatestBlock = noop;
    const postQuantum = new PostQuantumTransactions({
      query: async (method) => {
        if (method === 'eth_getTransactionCount') {
          return chain.nonce;
        }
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
      getRecord: () => chain.record,
      setRecord: (_address, _chainId, record) => {
        chain.record = record;
      },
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
    if (
      !Object.hasOwn(overrides, 'postQuantum') &&
      chain.code === ecdsaDisabledDelegation() &&
      txMeta.txParams.gas
    ) {
      const { maxFee, maxGas } = txController.postQuantum.buildTransaction(
        txMeta.txParams,
        Number(CHAIN_ID),
        key.publicKey,
      );
      txMeta.postQuantum = {
        keyHash,
        maxFee: `0x${maxFee.toString(16)}`,
        maxGas,
        recipientExists: false,
      };
    }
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

  it('counts a signed transaction even if the node refuses the broadcast', async function () {
    addTx(1);
    const rawTx = await txController.signTransaction(1);
    providerResultStub.eth_sendRawTransaction = async (_, __, ___, end) => {
      end(new Error('broadcast failed'));
    };
    await assert.rejects(
      txController.publishTransaction(1, rawTx),
      /broadcast failed/u,
    );
    assert.equal(chain.record.signatures, 1);
  });

  it('requires review of restored usage even when account discovery has not run', async function () {
    chain.record = undefined;
    const initial = addTx(1);
    await assert.rejects(
      txController.signTransaction(1),
      /Signature history changed/u,
    );
    assert.equal(chain.record.signatures, 5);
    assert.equal(chain.record.signatureHistoryUncertain, true);
    await txController.updateTransaction(initial);
    const reviewed = txController.txStateManager.getTx(1);
    assert.equal(reviewed.postQuantum.signatureHistoryUncertain, true);
    await assert.rejects(
      txController.updateAndApproveTransaction({
        ...reviewed,
        postQuantum: {
          ...reviewed.postQuantum,
          signatureHistoryUncertain: false,
        },
      }),
      /Review the updated/u,
    );
    await txController.signTransaction(1);
    assert.equal(chain.record.signatures, 6);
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

  it('rejects a change of signing mode or an unquoted frame before signing', async function () {
    addTx(1, { postQuantum: undefined });
    addTx(2, { postQuantum: { keyHash } });
    const sign = sinon.spy(txController.postQuantum, 'sign');
    await assert.rejects(txController.signTransaction(1), /fee approval/u);
    await assert.rejects(
      txController.updateAndApproveTransaction(
        txController.txStateManager.getTx(2),
      ),
      /maximum fee/u,
    );
    assert.equal(sign.callCount, 0);
  });

  it('discards stale estimates and refuses approval of stale or pending edits', async function () {
    const initial = addTx(1);
    const estimate = txController.postQuantum.estimate.bind(
      txController.postQuantum,
    );
    let release;
    const blocked = new Promise((resolve) => {
      release = resolve;
    });
    txController.postQuantum.estimate = async (params, ...args) => {
      if (params.maxFeePerGas === '0x500000000') {
        await blocked;
      }
      return estimate(params, ...args);
    };
    const edit = (price) =>
      txController.updateTransaction({
        ...initial,
        txParams: { ...initial.txParams, maxFeePerGas: price },
      });
    const earlier = edit('0x500000000');
    await assert.rejects(
      txController.updateAndApproveTransaction(initial),
      /latest fee edit/u,
    );
    await edit('0x40000000');
    release();
    assert.equal(await earlier, false);
    const latest = txController.txStateManager.getTx(1);
    assert.equal(latest.txParams.maxFeePerGas, '0x40000000');
    await assert.rejects(
      txController.updateAndApproveTransaction(initial),
      /maximum fee/u,
    );
    assert.equal(latest.status, 'unapproved');
  });

  describe('frame replacements', function () {
    beforeEach(function () {
      sinon.stub(txController.pendingTxTracker, 'updatePendingTxs').resolves();
      sinon
        .stub(txController.pendingTxTracker, 'resubmitPendingTxs')
        .resolves();
      txController.getSelectedAddress = () => account.address.toLowerCase();
      txController.nonceTracker.getNonceLock = async () => ({
        nextNonce: 4,
        nonceDetails: {},
        releaseLock: noop,
      });
      providerResultStub.eth_sendRawTransaction = '0x00';
      addTx(1, {
        status: 'submitted',
        hash: `0x${'44'.repeat(32)}`,
        rawTx: '0x06c0',
      });
    });

    ['createCancelTransaction', 'createSpeedUpTransaction'].forEach(
      (method) => {
        it(`quotes the complete budget before ${method} and signs only after approval`, async function () {
          const original = txController.txStateManager.getTx(1);
          const sign = sinon.spy(txController.postQuantum, 'sign');
          const proposed = await txController[method](1);
          assert.equal(proposed.status, 'unapproved');
          assert.equal(sign.callCount, 0);
          assert.ok(
            BigInt(proposed.postQuantum.maxFee) * 10n >=
              BigInt(original.postQuantum.maxFee) * 11n,
          );
          assert.ok(
            BigInt(proposed.txParams.maxPriorityFeePerGas) * 10n >=
              BigInt(original.txParams.maxPriorityFeePerGas) * 11n,
          );
          assert.ok(proposed.postQuantum.maxGas > 21000);
          assert.equal(proposed.txParams.nonce, original.txParams.nonce);
          assert.equal(
            proposed.txParams.to,
            method === 'createCancelTransaction'
              ? account.address.toLowerCase()
              : RECIPIENT,
          );
          await assert.rejects(
            txController.updateTransaction({
              ...proposed,
              txParams: { ...proposed.txParams, maxPriorityFeePerGas: '0x1' },
            }),
            /priority fee/u,
          );
          await txController.updateAndApproveTransaction(proposed);
          const submitted = txController.txStateManager.getTx(proposed.id);
          assert.equal(submitted.status, 'submitted');
          assert.equal(
            parseFrameTransaction(submitted.rawTx).maxFee,
            BigInt(proposed.postQuantum.maxFee),
          );
          assert.equal(sign.callCount, 1);
        });
      },
    );

    it('quotes a frame cancellation even for an original legacy gas price', async function () {
      const original = txController.txStateManager.getTx(1);
      original.txParams.gasPrice = original.txParams.maxFeePerGas;
      delete original.txParams.maxFeePerGas;
      delete original.txParams.maxPriorityFeePerGas;
      original.txParams.type = '0x0';
      txController.txStateManager.updateTx(original, 'legacy price');
      const proposed = await txController.createCancelTransaction(1);
      assert.equal(proposed.txParams.gasPrice, undefined);
      assert.ok(
        BigInt(proposed.txParams.maxPriorityFeePerGas) >
          BigInt(original.txParams.gasPrice),
      );
      assert.ok(
        BigInt(proposed.postQuantum.maxFee) >
          BigInt(original.postQuantum.maxFee),
      );
      await txController.cancelTransaction(proposed.id);
      assert.equal(txController.txStateManager.getTx(1).status, 'submitted');
    });

    it('refuses a replacement when the original confirms during review', async function () {
      const proposed = await txController.createCancelTransaction(1);
      txController.txStateManager.setTxStatusConfirmed(1);
      await assert.rejects(
        txController.updateAndApproveTransaction(proposed),
        /no longer pending/u,
      );
    });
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

    [true, false].forEach((firstFinishesFirst) => {
      it(`keeps Max when a fee edit overlaps the initial fit (original finishes ${firstFinishesFirst ? 'first' : 'last'})`, async function () {
        const initial = addTx(1);
        const release = [];
        txController.query = {
          getBalance: () =>
            new Promise((resolve) => {
              release.push(() => resolve(`0x${BALANCE.toString(16)}`));
            }),
        };
        const fitting = txController.setPostQuantumSendMax(1);
        const editing = txController.updateTransaction({
          ...initial,
          txParams: { ...initial.txParams, maxFeePerGas: '0xee6b2800' },
        });
        if (firstFinishesFirst) {
          release[0]();
          await fitting;
          release[1]();
        } else {
          release[1]();
          await editing;
          release[0]();
        }
        await Promise.all([fitting, editing]);
        const latest = txController.txStateManager.getTx(1);
        assert.equal(latest.txParams.maxFeePerGas, '0xee6b2800');
        assert.equal(latest.postQuantum.sendMax, true);
        assert.ok(fits(latest));
        assert.ok(BigInt(latest.txParams.value) > BALANCE / 2n);
      });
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
      addTx(1, { postQuantum: undefined });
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

    it('does not expose an unlabelled proposal while defaults load, even on failure', async function () {
      stubDefaults();
      const shown = sinon.spy();
      txController.on('newUnapprovedTx', shown);
      txController.addTxGasDefaults.callsFake(async () => {
        assert.equal(shown.callCount, 0);
        assert.equal(txController.getUnapprovedTxCount(), 0);
        throw new Error('fee RPC offline');
      });
      await assert.rejects(
        txController.requestWalletTransaction(params(), {
          purpose: 'migration',
        }),
        /offline/u,
      );
      assert.equal(txController.getUnapprovedTxCount(), 0);
      assert.equal(txController.walletRequests.size, 0);
    });

    it('settles an immediate rejection and cleans up the completion listener', async function () {
      stubDefaults();
      txController.once('newUnapprovedTx', (tx) => {
        assert.equal(tx.walletPurpose, 'migration');
        assert.equal(tx.loadingDefaults, false);
        txController.cancelTransaction(tx.id);
      });
      const { txMeta, finished } = await txController.requestWalletTransaction(
        params(),
        { purpose: 'migration' },
      );
      await assert.rejects(finished, { code: 4001 });
      assert.equal(
        txController.txStateManager.listenerCount(`${txMeta.id}:finished`),
        0,
      );
      assert.equal(txController.walletRequests.size, 0);
    });

    it('aborts a pending wallet request on network change', async function () {
      stubDefaults();
      const { txMeta, finished } = await txController.requestWalletTransaction(
        params(),
        { purpose: 'migration' },
      );
      txController.networkStore.putState('loading');
      await assert.rejects(finished, /Network changed/u);
      assert.equal(txController.walletRequests.size, 0);
      txController.networkStore.putState('705632405');
      assert.equal(
        txController.txStateManager.getTx(txMeta.id).status,
        'failed',
      );
    });

    it('invalidates a waiting migration when the selected account changes', async function () {
      stubDefaults();
      const assertCurrent = () => {
        if (
          txController.preferencesStore.getState().selectedAddress === RECIPIENT
        ) {
          throw new Error('Select the account to migrate first');
        }
      };
      const { finished } = await txController.requestWalletTransaction(
        params(),
        { purpose: 'migration', assertCurrent },
      );
      txController.preferencesStore.putState({ selectedAddress: RECIPIENT });
      await assert.rejects(finished, /Select the account/u);
      assert.equal(txController.getUnapprovedTxCount(), 0);
      assert.equal(txController.walletRequests.size, 0);
    });

    it('locks every migration field except prices during editing and approval', async function () {
      stubDefaults();
      chain.code = '0x';
      const { txMeta } = await txController.requestWalletTransaction(
        { ...params(), data: '0xaabb' },
        { purpose: 'migration' },
      );
      for (const changes of [
        { to: account.address },
        { from: RECIPIENT },
        { nonce: '0x7' },
        { data: '0xccdd' },
        { gas: '0x6000' },
        { value: '0x1' },
        { chainId: '0x1' },
      ]) {
        const edited = {
          ...txMeta,
          txParams: { ...txMeta.txParams, ...changes },
        };
        await assert.rejects(txController.updateTransaction(edited));
        await assert.rejects(txController.updateAndApproveTransaction(edited));
      }
      await txController.updateTransaction({
        ...txMeta,
        txParams: { ...txMeta.txParams, maxFeePerGas: '0x90000000' },
      });
      assert.equal(
        txController.txStateManager.getTx(txMeta.id).txParams.maxFeePerGas,
        '0x90000000',
      );
      await txController.cancelTransaction(txMeta.id);
    });

    it('defers authorization until final approval under the nonce lock and never simulates it', async function () {
      chain.code = '0x';
      txController.getSelectedAddress = () => account.address.toLowerCase();
      providerResultStub.eth_getBlockByNumber = {
        baseFeePerGas: '0x1',
        requestsHash: '0x01',
      };
      providerResultStub.eth_sendRawTransaction = '0x00';
      sinon
        .stub(txController.transactionDefaults, '_getSuggestedPriorityFee')
        .resolves('0x1');
      const simulation = sinon.spy(txController, '_simulateTransaction');
      let locked = false;
      txController.nonceTracker.getNonceLock = async () => {
        locked = true;
        return {
          nextNonce: 7,
          nonceDetails: {},
          releaseLock: () => {
            locked = false;
          },
        };
      };
      signEthTx.callsFake(async (tx) => tx.sign(account.key));
      const delegation = {
        address: MIGRATOR_ADDRESS,
        sign: sinon.spy(async (nonce) => {
          assert.equal(locked, true);
          assert.equal(nonce, 8);
          return {
            address: MIGRATOR_ADDRESS,
            chainId: CHAIN_ID,
            nonce: '0x8',
            r: '0x1',
            s: '0x1',
            yParity: '0x0',
          };
        }),
      };
      const propose = () =>
        txController.requestWalletTransaction(
          {
            ...params(),
            to: account.address,
            type: '0x2',
            gas: '0xf4240',
            chainId: CHAIN_ID,
            data: migrateCalldata(keyHash),
          },
          { purpose: 'postQuantumPurposeMigrate', delegation },
        );
      const rejected = await propose();
      await txController.cancelTransaction(rejected.txMeta.id);
      await assert.rejects(rejected.finished, { code: 4001 });
      const { txMeta, finished } = await propose();
      assert.equal(txMeta.txParams.authorizationList, undefined);
      assert.equal(txMeta.txParams.nonce, undefined);
      assert.equal(txMeta.delegation.address, MIGRATOR_ADDRESS);
      assert.equal(delegation.sign.callCount, 0);
      await txController.updateAndApproveTransaction(txMeta);
      const submitted = await finished;
      assert.equal(submitted.txParams.nonce, '0x7');
      assert.equal(submitted.txParams.authorizationList[0].nonce, '0x8');
      assert.ok(submitted.rawTx.startsWith('0x04'));
      assert.equal(simulation.callCount, 0);
      assert.equal(delegation.sign.callCount, 1);
      assert.equal(locked, false);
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
