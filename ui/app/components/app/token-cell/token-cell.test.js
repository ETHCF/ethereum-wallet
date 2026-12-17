import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import TokenCell from '.';
import { renderWithProvider } from '../../../../../test/lib/render-helpers';

describe('Token Cell', function () {
  let container;

  const state = {
    ecfWallet: {
      currentCurrency: 'usd',
      selectedAddress: '0xAddress',
      conversionRate: 7.0,
      preferences: {},
      provider: {
        chainId: '1',
        ticker: 'ETH',
        type: 'mainnet',
      },
    },
    appState: {
      sidebar: {
        isOpen: true,
      },
    },
  };

  const middlewares = [thunk];
  const mockStore = configureMockStore(middlewares);
  const store = mockStore(state);

  let onClick;

  beforeEach(function () {
    onClick = sinon.stub();
    ({ container } = renderWithProvider(
      <TokenCell
        address="0xAnotherToken"
        symbol="TEST"
        string="5.000"
        currentCurrency="usd"
        image="./test-image"
        onClick={onClick}
      />,
      store,
      { pathname: '/' },
    ));
  });

  afterEach(function () {
    sinon.restore();
  });

  it('renders the token image as its icon', function () {
    const icon = container.querySelector('img.identicon.token-cell__icon');
    assert.equal(icon.getAttribute('src'), './test-image');
  });

  it('renders token balance and symbol', function () {
    assert.equal(
      container.querySelector('.list-item__heading').textContent,
      '5.000 TEST',
    );
  });

  it('calls onClick with the token address when clicked', function () {
    assert.ok(!onClick.called);
    fireEvent.click(container.querySelector('.token-cell'));
    assert.ok(onClick.calledOnce);
    assert.equal(onClick.firstCall.args[0], '0xAnotherToken');
  });
});
