import { act, fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import AddToken from '..';
import { renderWithProvider } from '../../../../../test/lib/render-helpers';

describe('Add Token', function () {
  const state = {
    ecfWallet: {
      tokens: [],
    },
  };

  const store = configureMockStore()(state);

  let props;

  describe('Add Token', function () {
    let originalEthQuery;

    before(function () {
      // Token details are not on the chain here; autofill falls back to its defaults.
      originalEthQuery = global.ethQuery;
      global.ethQuery = {
        call: (_, callback) => callback(new Error('no chain')),
      };
    });

    beforeEach(function () {
      props = {
        navigate: sinon.stub().callsFake(() => undefined),
        setPendingTokens: sinon.spy(),
        clearPendingTokens: sinon.spy(),
        tokens: [],
        identities: {},
        mostRecentOverviewPage: '/',
      };
    });

    after(function () {
      global.ethQuery = originalEthQuery;
    });

    const render = () => {
      const result = renderWithProvider(
        <AddToken.WrappedComponent {...props} />,
        store,
        { t: (str) => str, pathname: '/' },
      );
      fireEvent.click(result.getByText('customToken'));
      return result;
    };

    const input = (container, id) => container.querySelector(`input#${id}`);
    const change = (container, id, value) =>
      fireEvent.change(input(container, id), { target: { value } });

    it('next button is disabled when no fields are populated', function () {
      const { container } = render();
      const nextButton = container.querySelector(
        '.button.btn-secondary.page-container__footer-button',
      );

      assert.equal(nextButton.disabled, true);
    });

    it('edits token address', function () {
      const { container } = render();
      const tokenAddress = '0x617b3f8050a0BD94b6b1da02B4384eE5B4DF13F4';
      change(container, 'custom-address', tokenAddress);

      assert.equal(input(container, 'custom-address').value, tokenAddress);
    });

    it('edits token symbol', function () {
      const { container } = render();
      change(container, 'custom-symbol', 'META');

      assert.equal(input(container, 'custom-symbol').value, 'META');
    });

    it('edits token decimal precision', function () {
      const { container } = render();
      change(container, 'custom-decimals', '2');

      assert.equal(input(container, 'custom-decimals').value, '2');
    });

    it('next', async function () {
      const { container, getByText } = render();
      change(
        container,
        'custom-address',
        '0x617b3f8050a0BD94b6b1da02B4384eE5B4DF13F4',
      );
      // Autofill finds no symbol and asks for one.
      await waitFor(() => getByText('symbolBetweenZeroTwelve'));
      change(container, 'custom-symbol', 'META');
      change(container, 'custom-decimals', '2');

      fireEvent.click(
        container.querySelector(
          '.button.btn-secondary.page-container__footer-button',
        ),
      );

      assert(props.setPendingTokens.calledOnce);
      assert(props.navigate.calledOnce);
      assert.equal(props.navigate.getCall(0).args[0], '/confirm-add-token');
    });

    describe('while token details load', function () {
      const FIRST = '0x617b3f8050a0BD94b6b1da02B4384eE5B4DF13F4';
      const SECOND = '0x6B175474E89094C44Da98b954EedeAC495271d0F';
      const DETAILS = {
        [FIRST]: { symbol: 'ONE', decimals: '6' },
        [SECOND]: { symbol: 'TWO', decimals: '18' },
      };
      let answers;

      const renderWithLookups = () => {
        answers = {};
        const ref = React.createRef();
        const result = renderWithProvider(
          <AddToken.WrappedComponent {...props} ref={ref} />,
          store,
          { t: (str) => str, pathname: '/' },
        );
        ref.current.tokenInfoGetter = (address) =>
          new Promise((resolve) => {
            answers[address] = () => resolve(DETAILS[address]);
          });
        fireEvent.click(result.getByText('customToken'));
        return result.container;
      };
      const nextButton = (container) =>
        container.querySelector(
          '.button.btn-secondary.page-container__footer-button',
        );

      it('ignores an answer for an address that was replaced', async function () {
        const container = renderWithLookups();
        change(container, 'custom-address', FIRST);
        change(container, 'custom-address', SECOND);
        await act(async () => answers[SECOND]());
        await act(async () => answers[FIRST]());

        assert.equal(input(container, 'custom-symbol').value, 'TWO');
        assert.equal(input(container, 'custom-decimals').value, '18');
      });

      it('does not offer Next with the previous token’s details', async function () {
        const container = renderWithLookups();
        change(container, 'custom-address', FIRST);
        assert.equal(nextButton(container).disabled, true);
        await act(async () => answers[FIRST]());
        assert.equal(nextButton(container).disabled, false);

        change(container, 'custom-address', SECOND);
        assert.equal(nextButton(container).disabled, true);
        assert.equal(input(container, 'custom-symbol').value, '');
        await act(async () => answers[SECOND]());
        assert.equal(nextButton(container).disabled, false);
        assert.equal(input(container, 'custom-decimals').value, '18');
      });
    });

    it('cancels', function () {
      const { container } = render();
      fireEvent.click(
        container.querySelector(
          'button.btn-default.page-container__footer-button',
        ),
      );

      assert(props.clearPendingTokens.calledOnce);
      assert.equal(props.navigate.getCall(0).args[0], '/');
    });
  });
});
