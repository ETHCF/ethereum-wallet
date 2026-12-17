import { act, fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import { Route, Routes } from 'react-router-dom';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import ConfirmRequestLayout, {
  RequestOrigin,
  mapConfirmRequestStateToProps,
} from '..';
import * as util from '../../../../../../app/scripts/lib/util';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import { clearConfirmTransaction } from '../../../../ducks/confirm-transaction/confirm-transaction.duck';

const ADDRESS = '0xd8f6a2ffb0fc5952d16c9768b71cfd35b6399aa5';

const state = {
  ecfWallet: {
    network: '1',
    provider: { type: 'mainnet', ticker: 'ETH' },
    selectedAddress: ADDRESS,
    identities: { [ADDRESS]: { address: ADDRESS, name: 'Account 1' } },
    accounts: { [ADDRESS]: { address: ADDRESS, balance: '0xde0b6b3a7640000' } },
    cachedBalances: {},
    domainMetadata: { 'https://example.com': { name: 'Example' } },
  },
  confirmTransaction: { txData: { id: 1 } },
  history: { mostRecentOverviewPage: '/overview' },
};

const flush = () => act(() => new Promise((resolve) => setImmediate(resolve)));

describe('confirm-request-layout', function () {
  describe('ConfirmRequestLayout', function () {
    let store;
    let props;

    const renderLayout = (extraProps = {}) =>
      renderWithProvider(
        <Routes>
          <Route
            path="/"
            element={
              <ConfirmRequestLayout {...props} {...extraProps}>
                <div className="test-body">body</div>
              </ConfirmRequestLayout>
            }
          />
          <Route path="/overview" element={<div className="test-overview" />} />
        </Routes>,
        store,
        { t: (str) => str, pathname: '/' },
      );

    beforeEach(function () {
      store = configureMockStore()(state);
      props = {
        title: 'Request title',
        fromAddress: ADDRESS,
        onCancel: sinon.stub().resolves(),
        onConfirm: sinon.stub().resolves(),
        confirmText: 'Confirm',
      };
    });

    afterEach(function () {
      sinon.restore();
    });

    it('shows the title, account, balance and body', function () {
      const { container } = renderLayout();
      assert.equal(
        container.querySelector('.confirm-request-layout__header__text')
          .textContent,
        'Request title',
      );
      assert.equal(
        container.querySelector('.account-list-item__account-name').textContent,
        'Account 1',
      );
      assert.equal(
        container.querySelector('.confirm-request-layout__balance-value')
          .textContent,
        '1 ETH',
      );
      assert.equal(container.querySelectorAll('.test-body').length, 1);
    });

    it('confirms, clears the request and returns to the overview', async function () {
      const { container } = renderLayout();
      fireEvent.click(
        container.querySelector(
          'button.confirm-request-layout__footer__confirm-button',
        ),
      );
      await flush();

      assert(props.onConfirm.calledOnce);
      assert(props.onCancel.notCalled);
      assert.deepEqual(store.getActions(), [clearConfirmTransaction()]);
      assert.equal(container.querySelectorAll('.test-overview').length, 1);
    });

    it('cancels, clears the request and returns to the overview', async function () {
      const { container } = renderLayout({
        cancelButtonClassName: 'page__cancel',
      });
      fireEvent.click(container.querySelector('button.page__cancel'));
      await flush();

      assert(props.onCancel.calledOnce);
      assert(props.onConfirm.notCalled);
      assert.deepEqual(store.getActions(), [clearConfirmTransaction()]);
      assert.equal(container.querySelectorAll('.test-overview').length, 1);
    });

    it('disables the confirm button and sets its test id', function () {
      const { getByTestId } = renderLayout({
        confirmDisabled: true,
        confirmButtonTestId: 'page__confirm',
      });
      const button = getByTestId('page__confirm');
      assert.equal(button.tagName, 'BUTTON');
      assert.equal(button.disabled, true);
    });

    describe('in the notification popup', function () {
      beforeEach(function () {
        sinon.stub(util, 'getEnvironmentType').returns('notification');
      });

      it('cancels the request when the popup closes', async function () {
        const { unmount } = renderLayout();
        window.dispatchEvent(new window.Event('beforeunload'));
        await flush();

        assert(props.onCancel.calledOnce);
        assert.deepEqual(store.getActions(), [clearConfirmTransaction()]);
        unmount();
      });

      it('stops listening for the close once a button is pressed', async function () {
        const { container, unmount } = renderLayout();
        fireEvent.click(
          container.querySelector(
            'button.confirm-request-layout__footer__confirm-button',
          ),
        );
        await flush();
        window.dispatchEvent(new window.Event('beforeunload'));
        await flush();

        assert(props.onCancel.notCalled);
        unmount();
      });

      it('stops listening for the close when unmounted', async function () {
        const { unmount } = renderLayout();
        unmount();
        window.dispatchEvent(new window.Event('beforeunload'));
        await flush();

        assert(props.onCancel.notCalled);
      });
    });
  });

  describe('RequestOrigin', function () {
    it("shows the site's icon", function () {
      const { container } = render(
        <RequestOrigin origin={{ name: 'Example', icon: 'icon.png' }}>
          notice
        </RequestOrigin>,
      );
      assert.equal(
        container
          .querySelector('img.confirm-request-layout__origin-icon')
          .getAttribute('src'),
        'icon.png',
      );
      assert(container.textContent.includes('notice'));
    });

    it("shows the site's initial when it has no icon", function () {
      const { container } = render(
        <RequestOrigin origin={{ name: 'example' }}>notice</RequestOrigin>,
      );
      assert.equal(
        container.querySelector('.confirm-request-layout__origin-icon--default')
          .textContent,
        'E',
      );
    });
  });

  describe('mapConfirmRequestStateToProps', function () {
    it('maps the pending request and the sites metadata', function () {
      assert.deepEqual(mapConfirmRequestStateToProps(state), {
        txData: state.confirmTransaction.txData,
        domainMetadata: state.ecfWallet.domainMetadata,
      });
    });
  });
});
