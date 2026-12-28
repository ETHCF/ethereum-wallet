import assert from 'assert';
import sinon from 'sinon';

import ConfirmTransactionBase from './confirm-transaction-base.component';

describe('ConfirmTransactionBase', function () {
  const getErrorKey = (props) =>
    ConfirmTransactionBase.prototype.getErrorKey.call({
      state: {},
      props: {
        customGas: { gasLimit: '5208' },
        txData: { txParams: {} },
        ...props,
      },
    });

  it('cannot be confirmed when the transaction is missing', function () {
    assert.equal(getErrorKey({ transactionMissing: true }).valid, false);
  });

  it('can be confirmed when the transaction is waiting', function () {
    assert.equal(getErrorKey({ transactionMissing: false }).valid, true);
  });

  it('requires a complete post-quantum quote before confirmation', function () {
    assert.equal(
      getErrorKey({ txData: { postQuantum: { keyHash: '0xab' } } }).valid,
      false,
    );
    assert.equal(
      getErrorKey({
        txData: { postQuantum: { maxFee: '0x10' }, loadingDefaults: true },
      }).valid,
      false,
    );
    assert.equal(
      getErrorKey({ txData: { postQuantum: { maxFee: '0x10' } } }).valid,
      true,
    );
  });

  describe('inline gas edits', function () {
    const customGas = { gasPrice: '0x1', gasLimit: '0x5208' };
    const createComponent = (updateGasAndCalculate) => {
      const component = new ConfirmTransactionBase({
        customGas,
        txData: { id: 7, txParams: {} },
        updateGasAndCalculate,
      });
      component.setState = (state) => {
        component.state = { ...component.state, ...state };
      };
      return component;
    };

    it('cannot be confirmed until the edit is saved', async function () {
      let finish;
      const update = sinon.stub().returns(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      const component = createComponent(update);
      assert.equal(component.getErrorKey().valid, true);
      component.startGasEdit('gasPrice');
      assert.equal(component.getErrorKey().valid, false);
      const saving = component.saveGasEdit({ gasPrice: '0x2' });
      assert.equal(component.getErrorKey().valid, false);
      finish();
      await saving;
      assert.equal(component.getErrorKey().valid, true);
      assert.deepEqual(update.args, [[{ ...customGas, gasPrice: '0x2' }]]);
    });

    it('saves edits of both fields together', async function () {
      const update = sinon.stub().resolves();
      const component = createComponent(update);
      component.startGasEdit('gasPrice');
      component.startGasEdit('gasLimit');
      await component.saveGasEdit({ gasPrice: '0x2' });
      assert.equal(component.getErrorKey().valid, false);
      await component.saveGasEdit({ gasLimit: '0x6000' });
      assert.equal(component.getErrorKey().valid, true);
      assert.deepEqual(update.args, [
        [{ gasPrice: '0x2', gasLimit: '0x6000' }],
      ]);
    });

    it('shows a refused edit, and waits for a valid one', async function () {
      const update = sinon.stub();
      update.onFirstCall().rejects(new Error('Invalid gas'));
      update.onSecondCall().resolves();
      const component = createComponent(update);
      component.startGasEdit('gasLimit');
      await component.saveGasEdit({ gasLimit: '0x1.8' });
      assert.equal(component.state.submitError, 'Invalid gas');
      assert.equal(component.getErrorKey().valid, false);
      component.startGasEdit('gasLimit');
      await component.saveGasEdit({ gasLimit: '0x6000' });
      assert.equal(component.state.submitError, null);
      assert.equal(component.getErrorKey().valid, true);
    });
  });

  describe('the send form’s Max on a post-quantum account', function () {
    const txData = (overrides = {}) => ({
      id: 7,
      origin: 'ecf-wallet',
      txParams: { value: '0x1' },
      postQuantum: { keyHash: '0xab', maxFee: '0x10' },
      ...overrides,
    });
    const fit = (props) => {
      const component = {
        props: {
          sendMaxModeOn: true,
          setPostQuantumSendMax: sinon.stub().resolves(),
          txData: txData(),
          ...props,
        },
        setState: sinon.spy(),
      };
      ConfirmTransactionBase.prototype.fitPostQuantumSendMax.call(component);
      return component;
    };

    it('asks the background to fit the amount once its fee is estimated', function () {
      const component = fit();
      assert.ok(component.props.setPostQuantumSendMax.calledOnceWith(7));
      // Not again for the same transaction, as props update.
      ConfirmTransactionBase.prototype.fitPostQuantumSendMax.call(component);
      assert.equal(component.props.setPostQuantumSendMax.callCount, 1);
    });

    it('leaves other transactions alone', function () {
      const cases = [
        { sendMaxModeOn: false },
        {
          txData: txData({
            walletPurpose: 'postQuantumPurposeFirstTransaction',
          }),
        },
        { txData: txData({ frameReplacement: { originalId: 1 } }) },
        { txData: txData({ postQuantum: undefined }) },
        { txData: txData({ postQuantum: { keyHash: '0xab' } }) },
        {
          txData: txData({
            postQuantum: { keyHash: '0xab', maxFee: '0x10', sendMax: true },
          }),
        },
        { txData: txData({ origin: 'https://dapp.example' }) },
        { txData: txData({ txParams: { value: '0x0', data: '0xa9059cbb' } }) },
      ];
      for (const props of cases) {
        assert.equal(
          fit(props).props.setPostQuantumSendMax.called,
          false,
          JSON.stringify(props),
        );
      }
    });

    it('shows why the amount could not be fitted', async function () {
      const component = fit({
        setPostQuantumSendMax: sinon
          .stub()
          .rejects(
            new Error('The balance does not cover the post-quantum fee'),
          ),
      });
      await new Promise((resolve) => setImmediate(resolve));
      assert.ok(
        component.setState.calledWith({
          submitError: 'The balance does not cover the post-quantum fee',
        }),
      );
    });
  });
});
