import { act, fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import PropTypes from 'prop-types';
import proxyquire from 'proxyquire';
import React from 'react';
import { Provider } from 'react-redux';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import mockState from '../../../../../test/data/mock-state.json';
import { I18nContext } from '../../../contexts/i18n';
import gasReducer from '../../../ducks/gas/gas.duck';
import sendReducer from '../../../ducks/send/send.duck';

describe('Send Component', function () {
  const mockBasicGasEstimates = {};

  const propsMethodSpies = {
    updateAndSetGasLimit: sinon.spy(),
    updateSendAmount: sinon.spy(),
    updateSendErrors: sinon.spy(),
    updateSendTokenBalance: sinon.spy(),
    resetSendState: sinon.spy(),
    fetchBasicGasEstimates: sinon
      .stub()
      .returns(Promise.resolve(mockBasicGasEstimates)),
    updateToNicknameIfNecessary: sinon.spy(),
  };
  const utilsMethodStubs = {
    getAmountErrorObject: sinon.stub().returns({ amount: 'mockAmountError' }),
    getGasFeeErrorObject: sinon.stub().returns({ gasFee: 'mockGasFeeError' }),
    doesAmountErrorRequireUpdate: sinon
      .stub()
      .callsFake((obj) => obj.balance !== obj.prevBalance),
  };

  const SendTransactionScreen = proxyquire('../send.component.js', {
    './send.utils': utilsMethodStubs,
  }).default;

  const mockSendToken = {
    address: 'mockTokenAddress',
    decimals: 18,
    symbol: 'TST',
  };

  const defaultProps = {
    amount: 'mockAmount',
    blockGasLimit: 'mockBlockGasLimit',
    editingTransactionId: 'mockEditingTransactionId',
    fetchBasicGasEstimates: propsMethodSpies.fetchBasicGasEstimates,
    from: { address: 'mockAddress', balance: 'mockBalance' },
    gasLimit: 'mockGasLimit',
    gasPrice: 'mockGasPrice',
    gasTotal: 'mockGasTotal',
    navigate: () => undefined,
    network: '3',
    selectedAddress: 'mockSelectedAddress',
    sendToken: mockSendToken,
    showHexData: true,
    tokenBalance: 'mockTokenBalance',
    tokenContract: { method: 'mockTokenMethod' },
    updateAndSetGasLimit: propsMethodSpies.updateAndSetGasLimit,
    updateSendEnsResolution: () => undefined,
    updateSendEnsResolutionError: () => undefined,
    updateSendAmount: propsMethodSpies.updateSendAmount,
    updateSendErrors: propsMethodSpies.updateSendErrors,
    updateSendTo: () => undefined,
    updateSendTokenBalance: propsMethodSpies.updateSendTokenBalance,
    resetSendState: propsMethodSpies.resetSendState,
    updateToNicknameIfNecessary: propsMethodSpies.updateToNicknameIfNecessary,
  };

  // The header, recipient field, recipient list and form are connected to
  // the send form's state. The address book is empty so recipient errors and
  // warnings are not hidden behind matching contacts.
  const store = configureMockStore([thunk])({
    ...mockState,
    ecfWallet: { ...mockState.ecfWallet, addressBook: {} },
    send: sendReducer(undefined, { type: '' }),
    gas: gasReducer(undefined, { type: '' }),
    history: { mostRecentOverviewPage: '/' },
  });

  const Providers = ({ children }) => (
    <Provider store={store}>
      <I18nContext.Provider value={(key) => key}>
        {children}
      </I18nContext.Provider>
    </Provider>
  );

  Providers.propTypes = { children: PropTypes.node };

  const resetHistories = () => {
    Object.values(propsMethodSpies).forEach((spy) => spy.resetHistory());
    utilsMethodStubs.getAmountErrorObject.resetHistory();
    utilsMethodStubs.getGasFeeErrorObject.resetHistory();
    utilsMethodStubs.doesAmountErrorRequireUpdate.resetHistory();
  };

  // Renders the screen, lets the gas estimate that mounting fetches finish,
  // and forgets the calls mounting made. `rerender` keeps the providers.
  const renderMounted = async (props = {}) => {
    const result = render(
      <SendTransactionScreen {...defaultProps} {...props} />,
      { wrapper: Providers },
    );
    await act(async () => undefined);
    resetHistories();
    return {
      ...result,
      rerender: (nextProps = {}) =>
        result.rerender(
          <SendTransactionScreen {...defaultProps} {...nextProps} />,
        ),
    };
  };

  const recipientInput = ({ getByTestId }) => getByTestId('ens-input');
  const recipientDialog = ({ container }) =>
    container.querySelector('.send__error-dialog');

  beforeEach(function () {
    resetHistories();
  });

  after(function () {
    sinon.restore();
  });

  describe('componentDidMount', function () {
    it('should call props.fetchBasicGasEstimates', function () {
      assert.equal(propsMethodSpies.fetchBasicGasEstimates.callCount, 0);
      render(<SendTransactionScreen {...defaultProps} />, {
        wrapper: Providers,
      });
      assert.equal(propsMethodSpies.fetchBasicGasEstimates.callCount, 1);
    });

    it('should call this.updateGas', async function () {
      render(<SendTransactionScreen {...defaultProps} />, {
        wrapper: Providers,
      });
      assert.equal(propsMethodSpies.updateAndSetGasLimit.callCount, 0);
      await act(async () => undefined);
      assert.equal(propsMethodSpies.updateAndSetGasLimit.callCount, 1);
    });
  });

  describe('componentWillUnmount', function () {
    it('should call this.props.resetSendState', async function () {
      const { unmount } = await renderMounted();
      assert.equal(propsMethodSpies.resetSendState.callCount, 0);
      unmount();
      assert.equal(propsMethodSpies.resetSendState.callCount, 1);
    });
  });

  describe('componentDidUpdate', function () {
    it('should call doesAmountErrorRequireUpdate with the expected params', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: '' },
        gasTotal: undefined,
        tokenBalance: undefined,
      });
      rerender();
      assert(utilsMethodStubs.doesAmountErrorRequireUpdate.calledOnce);
      assert.deepEqual(
        utilsMethodStubs.doesAmountErrorRequireUpdate.getCall(0).args[0],
        {
          balance: 'mockBalance',
          gasTotal: 'mockGasTotal',
          prevBalance: '',
          prevGasTotal: undefined,
          prevTokenBalance: undefined,
          sendToken: mockSendToken,
          tokenBalance: 'mockTokenBalance',
        },
      );
    });

    it('should not call getAmountErrorObject if doesAmountErrorRequireUpdate returns false', async function () {
      const { rerender } = await renderMounted();
      rerender();
      assert.equal(utilsMethodStubs.getAmountErrorObject.callCount, 0);
    });

    it('should call getAmountErrorObject if doesAmountErrorRequireUpdate returns true', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: 'balanceChanged' },
      });
      rerender();
      assert.equal(utilsMethodStubs.getAmountErrorObject.callCount, 1);
      assert.deepEqual(
        utilsMethodStubs.getAmountErrorObject.getCall(0).args[0],
        {
          amount: 'mockAmount',
          balance: 'mockBalance',
          gasTotal: 'mockGasTotal',
          sendToken: mockSendToken,
          tokenBalance: 'mockTokenBalance',
        },
      );
    });

    it('should call getGasFeeErrorObject if doesAmountErrorRequireUpdate returns true and sendToken is truthy', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: 'balanceChanged' },
      });
      rerender();
      assert.equal(utilsMethodStubs.getGasFeeErrorObject.callCount, 1);
      assert.deepEqual(
        utilsMethodStubs.getGasFeeErrorObject.getCall(0).args[0],
        {
          balance: 'mockBalance',
          gasTotal: 'mockGasTotal',
          sendToken: mockSendToken,
        },
      );
    });

    describe('when the fee or balance changes', function () {
      const before = {
        amount: '0x90',
        sendToken: null,
        gasTotal: '0x10',
        from: { address: 'mockAddress', balance: '0xa0' },
      };
      const after = {
        ...before,
        gasTotal: '0x20',
        from: { address: 'mockAddress', balance: '0xa1' },
      };

      it('fits the amount to them while Max is on, and checks that amount', async function () {
        const { rerender } = await renderMounted({
          ...before,
          maxModeOn: true,
        });
        rerender({ ...after, maxModeOn: true });
        assert.deepEqual(propsMethodSpies.updateSendAmount.args, [['81']]);
        assert.equal(
          utilsMethodStubs.getAmountErrorObject.firstCall.args[0].amount,
          '81',
        );
      });

      it('leaves a typed amount alone', async function () {
        const { rerender } = await renderMounted(before);
        rerender(after);
        assert.equal(propsMethodSpies.updateSendAmount.callCount, 0);
      });
    });

    it('should not call getGasFeeErrorObject if doesAmountErrorRequireUpdate returns false', async function () {
      const { rerender } = await renderMounted();
      rerender();
      assert.equal(utilsMethodStubs.getGasFeeErrorObject.callCount, 0);
    });

    it('should not call getGasFeeErrorObject if doesAmountErrorRequireUpdate returns true but sendToken is falsy', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: 'balanceChanged' },
        sendToken: null,
      });
      rerender({ sendToken: null });
      assert.equal(utilsMethodStubs.getGasFeeErrorObject.callCount, 0);
    });

    it('should call updateSendErrors with the expected params if sendToken is falsy', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: 'balanceChanged' },
        sendToken: null,
      });
      rerender({ sendToken: null });
      assert.equal(propsMethodSpies.updateSendErrors.callCount, 1);
      assert.deepEqual(propsMethodSpies.updateSendErrors.getCall(0).args[0], {
        amount: 'mockAmountError',
        gasFee: null,
      });
    });

    it('should call updateSendErrors with the expected params if sendToken is truthy', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: 'balanceChanged' },
      });
      rerender();
      assert.equal(propsMethodSpies.updateSendErrors.callCount, 1);
      assert.deepEqual(propsMethodSpies.updateSendErrors.getCall(0).args[0], {
        amount: 'mockAmountError',
        gasFee: 'mockGasFeeError',
      });
    });

    it('should not call updateSendTokenBalance or this.updateGas if network === prevNetwork', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: 'balanceChanged' },
      });
      rerender();
      assert.equal(propsMethodSpies.updateSendTokenBalance.callCount, 0);
      assert.equal(propsMethodSpies.updateAndSetGasLimit.callCount, 0);
    });

    it('should not call updateSendTokenBalance or this.updateGas if network === loading', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: 'balanceChanged' },
      });
      rerender({ network: 'loading' });
      assert.equal(propsMethodSpies.updateSendTokenBalance.callCount, 0);
      assert.equal(propsMethodSpies.updateAndSetGasLimit.callCount, 0);
    });

    it('should call updateSendTokenBalance and this.updateGas with the correct params', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: 'balanceChanged' },
        network: '2',
      });
      rerender();
      assert.equal(propsMethodSpies.updateSendTokenBalance.callCount, 1);
      assert.deepEqual(
        propsMethodSpies.updateSendTokenBalance.getCall(0).args[0],
        {
          sendToken: mockSendToken,
          tokenContract: { method: 'mockTokenMethod' },
          address: 'mockAddress',
        },
      );
      // The gas is estimated again for the current recipient, and the
      // transaction being edited is kept.
      assert.equal(propsMethodSpies.updateAndSetGasLimit.callCount, 1);
      const [gasUpdate] = propsMethodSpies.updateAndSetGasLimit.getCall(0).args;
      assert.equal(gasUpdate.to, '');
      assert.equal(gasUpdate.editingTransactionId, 'mockEditingTransactionId');
    });

    it('should call updateGas when sendToken.address is changed', async function () {
      const { rerender } = await renderMounted({
        from: { address: 'mockAddress', balance: 'balancedChanged' },
        sendToken: { address: 'newSelectedToken' },
      });
      rerender();
      assert.equal(propsMethodSpies.updateToNicknameIfNecessary.callCount, 0); // Network did not change
      assert.equal(propsMethodSpies.updateAndSetGasLimit.callCount, 1);
    });
  });

  describe('updateGas', function () {
    it('estimates for each new ETH recipient, including manual input and editing', async function () {
      const { updateAndSetGasLimit } = propsMethodSpies;
      const first = '0x80F061544cC398520615B5d3e7A3BedD70cd4510';
      // Pasted text is only taken if it is a valid, checksummed address.
      const second = '0x70F061544Cc398520615B5D3E7a3bEdD70CD4510';
      const updateSendTo = sinon.spy();
      const props = { sendToken: null, updateSendTo };
      const screen = await renderMounted(props);

      // Typing a valid address commits it as the recipient.
      fireEvent.change(recipientInput(screen), { target: { value: first } });
      assert.deepEqual(updateSendTo.lastCall.args, [first, '']);
      screen.rerender({ ...props, to: first });
      screen.rerender({ ...props, to: first, toNickname: 'Alice' });

      // So does pasting one.
      fireEvent.paste(recipientInput(screen), {
        clipboardData: {
          items: [{ getAsString: (callback) => callback(second) }],
        },
      });
      assert.deepEqual(updateSendTo.lastCall.args, [second]);
      screen.rerender({ ...props, to: second });

      // Choosing a contact or an ENS name commits its address.
      screen.rerender({ ...props, to: first, toNickname: 'alice.eth' });

      assert.deepEqual(
        updateAndSetGasLimit.args.map(([args]) => args.to),
        [first, second, first].map((address) => address.toLowerCase()),
      );
      assert.equal(
        updateAndSetGasLimit.firstCall.args[0].editingTransactionId,
        undefined,
      );
    });

    it('should call updateAndSetGasLimit with the correct params if no to prop is passed', async function () {
      render(<SendTransactionScreen {...defaultProps} />, {
        wrapper: Providers,
      });
      await act(async () => undefined);
      assert.equal(propsMethodSpies.updateAndSetGasLimit.callCount, 1);
      assert.deepEqual(
        propsMethodSpies.updateAndSetGasLimit.getCall(0).args[0],
        {
          blockGasLimit: 'mockBlockGasLimit',
          editingTransactionId: 'mockEditingTransactionId',
          gasLimit: 'mockGasLimit',
          gasPrice: 'mockGasPrice',
          selectedAddress: 'mockSelectedAddress',
          sendToken: mockSendToken,
          to: '',
          value: 'mockAmount',
          data: undefined,
        },
      );
    });

    it('should call updateAndSetGasLimit with the correct params if a to prop is passed', async function () {
      render(<SendTransactionScreen {...defaultProps} to="someAddress" />, {
        wrapper: Providers,
      });
      await act(async () => undefined);
      assert.equal(
        propsMethodSpies.updateAndSetGasLimit.getCall(0).args[0].to,
        'someaddress',
      );
    });

    it('should call updateAndSetGasLimit with to set to lowercase if passed', async function () {
      const { rerender } = await renderMounted();
      rerender({ to: '0xABC' });
      assert.equal(
        propsMethodSpies.updateAndSetGasLimit.getCall(0).args[0].to,
        '0xabc',
      );
    });
  });

  describe('render', function () {
    it('should render SendHeader and AddRecipient', async function () {
      const { container } = await renderMounted();
      assert.equal(container.querySelectorAll('.send__header').length, 1);
      assert.equal(
        container.querySelectorAll('.send__select-recipient-wrapper').length,
        1,
      );
      assert.equal(container.querySelectorAll('.send-v2__form').length, 0);
    });

    it('should pass the navigate prop to SendHeader and SendFooter', async function () {
      const navigate = sinon.spy();
      const { container } = await renderMounted({
        navigate,
        to: '0x80F061544cC398520615B5d3e7A3BedD70cd4510',
      });
      assert.equal(container.querySelectorAll('.send__header').length, 1);
      assert.equal(container.querySelectorAll('.send-v2__form').length, 1);
      assert.equal(
        container.querySelectorAll('.page-container__footer').length,
        1,
      );
      assert.equal(
        container.querySelectorAll('.send__select-recipient-wrapper').length,
        0,
      );

      fireEvent.click(
        container.querySelector(
          '.send__header .page-container__header-close-text',
        ),
      );
      assert.deepEqual(navigate.args, [['/']]);
      fireEvent.click(
        container.querySelector(
          '.page-container__footer .page-container__footer-button',
        ),
      );
      assert.deepEqual(navigate.args, [['/'], ['/']]);
    });
  });

  describe('validate when input change', function () {
    let clock;

    beforeEach(function () {
      clock = sinon.useFakeTimers();
    });

    afterEach(function () {
      clock.restore();
    });

    const renderSend = (props = {}) =>
      render(<SendTransactionScreen {...defaultProps} {...props} />, {
        wrapper: Providers,
      });
    const typeRecipient = (screen, value) =>
      fireEvent.change(recipientInput(screen), { target: { value } });
    // The recipient list shows a valid typed address as the one to choose.
    const shownAddresses = ({ container }) =>
      [
        ...container.querySelectorAll(
          '.send__select-recipient-wrapper__group-item__title',
        ),
      ].map((title) => title.textContent);

    it('should validate when input changes', function () {
      const screen = renderSend();
      typeRecipient(screen, '0x80F061544cC398520615B5d3e7A3BedD70cd4510');

      assert.deepEqual(shownAddresses(screen), [
        '0x80F061544cC398520615B5d3e7A3BedD70cd4510',
      ]);
      act(() => clock.tick(1001));
      assert.equal(recipientDialog(screen), null);
    });

    it('should validate when input changes and has error', function () {
      const screen = renderSend();
      typeRecipient(screen, '0x80F061544cC398520615B5d3e7a3BedD70cd4510');
      assert.equal(recipientDialog(screen), null);

      act(() => clock.tick(1001));
      assert.equal(
        recipientInput(screen).value,
        '0x80F061544cC398520615B5d3e7a3BedD70cd4510',
      );
      assert.equal(
        recipientDialog(screen).textContent,
        'invalidAddressRecipient',
      );
      assert.ok(recipientDialog(screen).classList.contains('dialog--error'));
    });

    it('should validate when input changes and has error on a bad network', function () {
      const screen = renderSend({ network: 'bad' });
      typeRecipient(screen, '0x80F061544cC398520615B5d3e7a3BedD70cd4510');

      act(() => clock.tick(1001));
      assert.equal(
        recipientDialog(screen).textContent,
        'invalidAddressRecipientNotEthNetwork',
      );
    });

    it('should synchronously validate when input changes to ""', function () {
      const screen = renderSend({ network: 'bad' });
      typeRecipient(screen, '0x80F061544cC398520615B5d3e7a3BedD70cd4510');

      act(() => clock.tick(1001));
      assert.equal(
        recipientDialog(screen).textContent,
        'invalidAddressRecipientNotEthNetwork',
      );

      typeRecipient(screen, '');
      assert.equal(recipientInput(screen).value, '');
      assert.equal(recipientDialog(screen), null);
    });

    it('should warn when send to a known token contract address', function () {
      const screen = renderSend();
      typeRecipient(screen, '0x13cb85823f78Cff38f0B0E90D3e975b8CB3AAd64');

      act(() => clock.tick(1001));
      assert.equal(
        recipientDialog(screen).textContent,
        'knownAddressRecipient',
      );
      assert.ok(recipientDialog(screen).classList.contains('dialog--warning'));
    });
  });
});
