import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import { CONFIRM_TRANSACTION_ROUTE } from '../../../../helpers/constants/routes';
import SendFooter from '../send-footer.component';

describe('SendFooter Component', function () {
  const propsMethodSpies = {
    addToAddressBookIfNew: sinon.spy(),
    clearSend: sinon.spy(),
    sign: sinon.spy(),
    update: sinon.spy(),
  };
  const navigateSpy = sinon.spy();

  function render(props = {}) {
    return renderWithProvider(
      <SendFooter
        addToAddressBookIfNew={propsMethodSpies.addToAddressBookIfNew}
        amount="mockAmount"
        clearSend={propsMethodSpies.clearSend}
        editingTransactionId="mockEditingTransactionId"
        from={{ address: 'mockAddress', balance: 'mockBalance' }}
        gasLimit="mockGasLimit"
        gasPrice="mockGasPrice"
        gasPriceIsCustom
        gasTotal="mockGasTotal"
        navigate={navigateSpy}
        inError={false}
        sendToken={{ mockProp: 'mockSendTokenProp' }}
        sign={propsMethodSpies.sign}
        to="mockTo"
        toNickname="mockToNickname"
        toAccounts={['mockAccount']}
        tokenBalance="mockTokenBalance"
        unapprovedTxs={{}}
        update={propsMethodSpies.update}
        mostRecentOverviewPage="mostRecentOverviewPage"
        {...props}
      />,
      undefined,
      { t: (str) => str },
    );
  }

  const cancelButton = ({ getByTestId }) =>
    getByTestId('page-container-footer-cancel');
  const submitButton = ({ getByTestId }) =>
    getByTestId('page-container-footer-next');

  before(function () {
    sinon.spy(SendFooter.prototype, 'onCancel');
    sinon.spy(SendFooter.prototype, 'onSubmit');
  });

  afterEach(function () {
    propsMethodSpies.addToAddressBookIfNew.resetHistory();
    propsMethodSpies.clearSend.resetHistory();
    propsMethodSpies.sign.resetHistory();
    propsMethodSpies.update.resetHistory();
    navigateSpy.resetHistory();
    SendFooter.prototype.onCancel.resetHistory();
    SendFooter.prototype.onSubmit.resetHistory();
  });

  after(function () {
    sinon.restore();
  });

  describe('onCancel', function () {
    it('should call clearSend', function () {
      const screen = render();
      assert.equal(propsMethodSpies.clearSend.callCount, 0);
      fireEvent.click(cancelButton(screen));
      assert.equal(propsMethodSpies.clearSend.callCount, 1);
    });

    it('should call navigate', function () {
      const screen = render();
      assert.equal(navigateSpy.callCount, 0);
      fireEvent.click(cancelButton(screen));
      assert.equal(navigateSpy.callCount, 1);
      assert.equal(navigateSpy.getCall(0).args[0], 'mostRecentOverviewPage');
    });
  });

  describe('formShouldBeDisabled()', function () {
    const config = {
      'should return true if inError is truthy': {
        inError: true,
        expectedResult: true,
        gasIsLoading: false,
      },
      'should return true if gasTotal is falsy': {
        inError: false,
        gasTotal: '',
        expectedResult: true,
        gasIsLoading: false,
      },
      'should return true if sendToken is truthy and tokenBalance is falsy': {
        sendToken: { mockProp: 'mockSendTokenProp' },
        tokenBalance: '',
        expectedResult: true,
        gasIsLoading: false,
      },
      'should return true if gasIsLoading is truthy but all other params are falsy':
        {
          inError: false,
          gasTotal: '',
          sendToken: null,
          tokenBalance: '',
          expectedResult: true,
          gasIsLoading: true,
        },
      'should return false if inError is false and all other params are truthy':
        {
          inError: false,
          gasTotal: '0x123',
          sendToken: { mockProp: 'mockSendTokenProp' },
          tokenBalance: '123',
          expectedResult: false,
          gasIsLoading: false,
        },
    };
    Object.entries(config).forEach(
      ([description, { expectedResult, ...props }]) => {
        it(description, function () {
          const screen = render(props);
          assert.equal(submitButton(screen).disabled, expectedResult);
        });
      },
    );
  });

  describe('onSubmit', function () {
    it('should call addToAddressBookIfNew with the correct params', function () {
      const screen = render();
      fireEvent.click(submitButton(screen));
      assert(propsMethodSpies.addToAddressBookIfNew.calledOnce);
      assert.deepEqual(propsMethodSpies.addToAddressBookIfNew.getCall(0).args, [
        'mockTo',
        ['mockAccount'],
        'mockToNickname',
      ]);
    });

    it('should call props.update if editingTransactionId is truthy', async function () {
      const screen = render();
      fireEvent.click(submitButton(screen));
      await waitFor(() => assert(propsMethodSpies.update.calledOnce));
      assert.equal(propsMethodSpies.sign.callCount, 0);
      assert.deepEqual(propsMethodSpies.update.getCall(0).args[0], {
        data: undefined,
        amount: 'mockAmount',
        editingTransactionId: 'mockEditingTransactionId',
        from: 'mockAddress',
        gas: 'mockGasLimit',
        gasPrice: 'mockGasPrice',
        gasPriceIsCustom: true,
        sendToken: { mockProp: 'mockSendTokenProp' },
        to: 'mockTo',
        unapprovedTxs: {},
      });
    });

    it('should call props.sign if editingTransactionId is falsy', async function () {
      const screen = render({ editingTransactionId: null });
      fireEvent.click(submitButton(screen));
      await waitFor(() => assert(propsMethodSpies.sign.calledOnce));
      assert.equal(propsMethodSpies.update.callCount, 0);
      assert.deepEqual(propsMethodSpies.sign.getCall(0).args[0], {
        data: undefined,
        amount: 'mockAmount',
        from: 'mockAddress',
        gas: 'mockGasLimit',
        gasPrice: 'mockGasPrice',
        gasPriceIsCustom: true,
        sendToken: { mockProp: 'mockSendTokenProp' },
        to: 'mockTo',
      });
    });

    it('opens the transaction it made, and makes only one', async function () {
      let finish;
      const sign = sinon.stub().returns(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      const screen = render({ editingTransactionId: null, sign });
      fireEvent.click(submitButton(screen));
      await waitFor(() => assert(sign.calledOnce));
      fireEvent.click(submitButton(screen));
      finish(42);
      await waitFor(() => assert(navigateSpy.calledOnce));
      assert.equal(
        navigateSpy.getCall(0).args[0],
        `${CONFIRM_TRANSACTION_ROUTE}/42`,
      );
      assert.equal(sign.callCount, 1);
    });

    it('stays on the form when no transaction was made', async function () {
      const sign = sinon.stub().rejects(new Error('refused'));
      const screen = render({ editingTransactionId: null, sign });
      fireEvent.click(submitButton(screen));
      await waitFor(() => assert(sign.calledOnce));
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(navigateSpy.callCount, 0);
    });

    it('should call navigate', async function () {
      const screen = render();
      fireEvent.click(submitButton(screen));
      await waitFor(() => assert.equal(navigateSpy.callCount, 1));
      assert.equal(navigateSpy.getCall(0).args[0], CONFIRM_TRANSACTION_ROUTE);
    });
  });

  describe('render', function () {
    it('disables the submit button when formShouldBeDisabled says so', function () {
      const formShouldBeDisabledStub = sinon
        .stub(SendFooter.prototype, 'formShouldBeDisabled')
        .returns(true);
      try {
        const screen = render();
        assert.equal(submitButton(screen).disabled, true);
      } finally {
        formShouldBeDisabledStub.restore();
      }
    });

    it('wires the footer buttons to onSubmit and onCancel', function () {
      const screen = render();

      assert.equal(SendFooter.prototype.onSubmit.callCount, 0);
      fireEvent.click(submitButton(screen));
      assert.equal(SendFooter.prototype.onSubmit.callCount, 1);

      assert.equal(SendFooter.prototype.onCancel.callCount, 0);
      fireEvent.click(cancelButton(screen));
      assert.equal(SendFooter.prototype.onCancel.callCount, 1);
    });
  });
});
