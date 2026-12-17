import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import UnlockPage from '..';
import { renderWithProvider } from '../../../../../test/lib/render-helpers';

describe('Unlock Page', function () {
  let props;
  let container;
  let getByText;

  beforeEach(function () {
    props = {
      navigate: sinon.spy(),
      isUnlocked: false,
      onImport: sinon.spy(),
      onRestore: sinon.spy(),
      onSubmit: sinon.spy(),
      forceUpdateEcfWalletState: sinon.spy(),
      showOptInModal: sinon.spy(),
    };
    ({ container, getByText } = renderWithProvider(
      <UnlockPage.WrappedComponent {...props} />,
      undefined,
      { t: (str) => str },
    ));
  });

  afterEach(function () {
    sinon.restore();
  });

  it('changes password and submits', function () {
    const passwordField = container.querySelector(
      'input[type="password"]#password',
    );
    const loginButton = container.querySelector('button[type="submit"]');

    assert.equal(passwordField.value, '');
    assert.equal(loginButton.disabled, true);
    fireEvent.change(passwordField, { target: { value: 'password' } });
    assert.equal(passwordField.value, 'password');
    assert.equal(loginButton.disabled, false);

    fireEvent.click(loginButton);
    assert(props.onSubmit.calledOnceWithExactly('password'));
  });

  it('clicks imports seed button', function () {
    fireEvent.click(getByText('importUsingSeed'));
    assert(props.onImport.calledOnce);
  });

  it('clicks restore', function () {
    fireEvent.click(getByText('restoreFromSeed'));
    assert(props.onRestore.calledOnce);
  });
});
