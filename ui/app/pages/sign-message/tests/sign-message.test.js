import { fireEvent, waitFor } from '@testing-library/react';
import { strict as assert } from 'assert';
import React from 'react';
import createMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import SignMessage from '..';
import { renderWithProvider } from '../../../../../test/lib/render-helpers';
import { _setBackgroundConnection } from '../../../store/actions';

const address = '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc';
const state = {
  history: { mostRecentOverviewPage: '/' },
  ecfWallet: {
    selectedAddress: address,
    identities: { [address]: { address, name: 'Account 1' } },
  },
};

describe('Sign message page', function () {
  const render = (sign) => {
    _setBackgroundConnection({ signOwnMessage: sign });
    return renderWithProvider(
      <SignMessage />,
      createMockStore([thunk])(state),
      { t: (key) => key, pathname: '/sign-message' },
    );
  };

  it('signs the text as entered, and drops the signature once it changes', async function () {
    const sign = sinon.spy((_from, _text, cb) => cb(null, '0xsigned'));
    const { getByTestId, queryByTestId } = render(sign);
    const input = getByTestId('sign-message-input');
    const submit = getByTestId('sign-message-submit');
    assert.equal(submit.disabled, true);
    fireEvent.change(input, { target: { value: ' 0x1234 ' } });
    fireEvent.click(submit);
    await waitFor(() =>
      assert.equal(
        getByTestId('sign-message-signature').textContent,
        '0xsigned',
      ),
    );
    assert.deepEqual(sign.firstCall.args.slice(0, 2), [address, ' 0x1234 ']);
    fireEvent.change(input, { target: { value: 'other' } });
    assert.equal(queryByTestId('sign-message-signature'), null);
  });

  it('shows why signing failed and allows a retry', async function () {
    const { getByTestId, getByRole } = render((_from, _text, cb) =>
      cb(new Error('Request cancelled')),
    );
    fireEvent.change(getByTestId('sign-message-input'), {
      target: { value: 'hello' },
    });
    fireEvent.click(getByTestId('sign-message-submit'));
    await waitFor(() =>
      assert.equal(getByRole('alert').textContent, 'Request cancelled'),
    );
    assert.equal(getByTestId('sign-message-submit').disabled, false);
  });
});
