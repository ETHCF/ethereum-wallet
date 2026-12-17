import { waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import Lock from '..';
import { renderWithProvider } from '../../../../../test/lib/render-helpers';

describe('Lock', function () {
  const render = (props) =>
    renderWithProvider(<Lock.WrappedComponent {...props} />, undefined, {
      t: (str) => str,
      pathname: '/',
    });

  it('navigates to the default route when isUnlocked false', function () {
    const props = {
      isUnlocked: false,
      navigate: sinon.spy(),
    };

    render(props);

    assert.equal(props.navigate.getCall(0).args[0], '/');
  });

  it('locks and navigates to the default route when isUnlocked true', async function () {
    const props = {
      isUnlocked: true,
      lockEcfWallet: sinon.stub().resolves(),
      navigate: sinon.spy(),
    };

    render(props);

    assert(props.lockEcfWallet.calledOnce);
    await waitFor(() => assert.equal(props.navigate.getCall(0).args[0], '/'));
  });
});
