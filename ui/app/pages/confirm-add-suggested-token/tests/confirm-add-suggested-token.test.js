import { act, fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../test/lib/render-helpers';
import ConfirmAddSuggestedToken from '../confirm-add-suggested-token.component';

describe('ConfirmAddSuggestedToken', function () {
  const suggestion = {
    id: 'request-1',
    origin: 'https://dapp.test',
    chainId: '0xaa36a7',
    networkName: 'Sepolia',
    address: '0xd26114cd6ee289accf82350c8d8487fedb8a0c07',
    symbol: 'ABC',
    decimals: 8,
  };

  const render = (props = {}) => {
    const acceptWatchAsset = sinon.spy();
    const rejectWatchAsset = sinon.spy();
    const result = renderWithProvider(
      <ConfirmAddSuggestedToken
        acceptWatchAsset={acceptWatchAsset}
        rejectWatchAsset={rejectWatchAsset}
        navigate={sinon.spy()}
        mostRecentOverviewPage="/"
        suggestion={suggestion}
        tokens={[]}
        {...props}
      />,
      configureMockStore([thunk])({
        ecfWallet: { network: '11155111', provider: { type: 'sepolia' } },
      }),
      { t: (key, args = []) => [key, ...args].join(' ') },
    );
    return { ...result, acceptWatchAsset, rejectWatchAsset };
  };

  it('names the site that suggested the token', function () {
    const { getByTestId } = render();
    assert.equal(
      getByTestId('suggested-token-origin').textContent,
      'siteSuggestsToken https://dapp.test',
    );
  });

  it('shows the network captured by the approval', function () {
    const { getByTestId } = render();
    assert.equal(
      getByTestId('suggested-token-network').textContent,
      'network: Sepolia (11155111)',
    );
  });

  it('declines or adds that one suggestion', function () {
    const declined = render();
    fireEvent.click(declined.getByTestId('suggested-token-cancel'));
    assert.deepEqual(declined.rejectWatchAsset.firstCall.args, ['request-1']);
    declined.unmount();

    const added = render();
    fireEvent.click(added.getByTestId('suggested-token-add'));
    assert.deepEqual(added.acceptWatchAsset.firstCall.args, ['request-1']);
  });

  it('answers only once while the answer is in flight', async function () {
    let finish;
    const acceptWatchAsset = sinon.spy(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { getByTestId, rejectWatchAsset } = render({ acceptWatchAsset });
    const add = () => getByTestId('suggested-token-add');
    const cancel = () => getByTestId('suggested-token-cancel');

    // Clicks that land before React re-renders with the buttons disabled.
    act(() => {
      add().click();
      add().click();
      cancel().click();
    });
    assert.equal(acceptWatchAsset.callCount, 1);
    assert.equal(rejectWatchAsset.called, false);
    assert.equal(add().disabled, true);
    assert.equal(cancel().disabled, true);

    // If the suggestion is still pending afterwards, it can be answered again.
    finish();
    await waitFor(() => assert.equal(add().disabled, false));
  });

  it('warns when the symbol belongs to another added token', function () {
    const { container } = render({
      tokens: [{ address: '0xother', symbol: 'ABC', decimals: 18 }],
    });
    assert.equal(
      container.querySelector('.warning').textContent,
      'reusedTokenNameWarning',
    );
  });

  it('warns when the symbol differs from an added token only in case or form', function () {
    for (const symbol of ['abc', 'AbC', '\uff21\uff22\uff23']) {
      const { container, unmount } = render({
        tokens: [{ address: '0xother', symbol, decimals: 18 }],
      });
      assert.equal(
        container.querySelector('.warning').textContent,
        'reusedTokenNameWarning',
        symbol,
      );
      unmount();
    }
  });
});
