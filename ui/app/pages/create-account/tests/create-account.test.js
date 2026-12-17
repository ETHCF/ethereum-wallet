import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import CreateAccountPage from '..';
import { renderWithProvider } from '../../../../../test/lib/render-helpers';

describe('Create Account Page', function () {
  let tabs;

  const props = {
    navigate: sinon.spy(),
    location: {
      pathname: '/new-account',
    },
  };

  beforeEach(function () {
    // The new account form is the default tab.
    const store = configureMockStore()({
      ecfWallet: { identities: {} },
      history: { mostRecentOverviewPage: '/' },
    });
    const { container } = renderWithProvider(
      <CreateAccountPage {...props} />,
      store,
      { t: (str) => str, pathname: '/' },
    );
    tabs = container.querySelectorAll('.new-account__tabs__tab');
  });

  afterEach(function () {
    props.navigate.resetHistory();
  });

  it('clicks create account and routes to new-account path', function () {
    fireEvent.click(tabs[0]);
    assert.equal(props.navigate.getCall(0).args[0], '/new-account');
  });

  it('clicks import account and routes to import new account path', function () {
    fireEvent.click(tabs[1]);
    assert.equal(props.navigate.getCall(0).args[0], '/new-account/import');
  });

  it('clicks connect HD Wallet and routes to connect new account path', function () {
    fireEvent.click(tabs[2]);
    assert.equal(props.navigate.getCall(0).args[0], '/new-account/connect');
  });
});
