import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import Welcome from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';

describe('Welcome', function () {
  const mockStore = {
    ecfWallet: {},
  };

  const store = configureMockStore()(mockStore);

  it('routes to select action for a new user', function () {
    const props = {
      navigate: sinon.spy(),
    };

    const { container } = renderWithProvider(
      <Welcome.WrappedComponent {...props} />,
      store,
      { t: (str) => str, pathname: '/' },
    );

    fireEvent.click(
      container.querySelector('.btn-primary.first-time-flow__button'),
    );
    assert.equal(
      props.navigate.getCall(0).args[0],
      '/initialize/select-action',
    );
  });
});
