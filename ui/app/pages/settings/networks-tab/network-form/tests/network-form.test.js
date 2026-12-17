import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import NetworkForm from '../network-form.component';

describe('NetworkForm', function () {
  const renderForm = (props = {}) => {
    const setRpcTarget = sinon.spy();
    const result = renderWithProvider(
      <NetworkForm
        editRpc={sinon.spy()}
        showConfirmDeleteNetworkModal={sinon.spy()}
        onClear={sinon.spy()}
        setRpcTarget={setRpcTarget}
        rpcUrls={[]}
        networksTabIsInAddMode
        {...props}
      />,
      undefined,
      { t: (key) => key },
    );
    return { ...result, setRpcTarget };
  };

  const type = ({ container }, id, value) =>
    fireEvent.change(container.querySelector(`input#${id}`), {
      target: { value },
    });
  const saveButton = ({ getByRole }) => getByRole('button', { name: 'save' });
  const confirmBox = ({ queryByTestId }) =>
    queryByTestId('network-form-local-confirm');

  it('adds http://localhost:8545 only once the user confirms it', function () {
    const form = renderForm();
    type(form, 'rpc-url', 'http://localhost:8545');
    type(form, 'chainId', '0x539');

    assert.ok(confirmBox(form));
    assert.equal(saveButton(form).disabled, true);
    fireEvent.click(saveButton(form));
    assert.equal(form.setRpcTarget.called, false);

    fireEvent.click(confirmBox(form));
    assert.equal(confirmBox(form).checked, true);
    assert.equal(saveButton(form).disabled, false);
    fireEvent.click(saveButton(form));
    assert.equal(form.setRpcTarget.firstCall.args[0], 'http://localhost:8545');
  });

  it('asks again after the RPC URL changes', function () {
    const form = renderForm();
    type(form, 'rpc-url', 'http://localhost:8545');
    type(form, 'chainId', '0x539');
    fireEvent.click(confirmBox(form));
    assert.equal(confirmBox(form).checked, true);
    type(form, 'rpc-url', 'http://127.0.0.1:8545');
    assert.equal(confirmBox(form).checked, false);
    assert.equal(saveButton(form).disabled, true);
  });

  it('does not ask about remote networks', function () {
    const form = renderForm();
    type(form, 'rpc-url', 'https://rpc.example');
    type(form, 'chainId', '0x89');
    assert.equal(confirmBox(form), null);
    assert.equal(saveButton(form).disabled, false);
  });

  it('does not ask again when editing a saved local network', function () {
    const form = renderForm({
      networksTabIsInAddMode: false,
      rpcUrl: 'http://localhost:8545',
      chainId: '0x539',
      networkName: 'Local',
    });
    type(form, 'network-name', 'Local node');
    assert.equal(confirmBox(form), null);
    assert.equal(saveButton(form).disabled, false);
  });
});
