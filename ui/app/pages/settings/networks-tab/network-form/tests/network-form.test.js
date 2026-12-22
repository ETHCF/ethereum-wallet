import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { DEFAULT_POST_QUANTUM_SETTINGS } from '../../../../../../../app/scripts/lib/pq/network-settings';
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

  describe('quantum settings', function () {
    const box = ({ getByTestId }) => getByTestId('post-quantum-network');
    const saved = {
      networksTabIsInAddMode: false,
      rpcUrl: 'https://rpc.example',
      chainId: '0x539',
      networkName: 'Mine',
      postQuantum: { ...DEFAULT_POST_QUANTUM_SETTINGS, proofGas: 30000 },
    };

    it('are saved with a new network only if chosen', function () {
      const form = renderForm();
      type(form, 'rpc-url', 'https://rpc.example');
      type(form, 'chainId', '0x539');
      fireEvent.click(saveButton(form));
      assert.equal(form.setRpcTarget.firstCall.args[5], null);

      fireEvent.click(box(form));
      type(form, 'post-quantum-proofGas', '30000');
      fireEvent.click(saveButton(form));
      assert.equal(form.setRpcTarget.secondCall.args[5].proofGas, '30000');
    });

    it('cannot be saved while invalid or on a public chain', function () {
      const form = renderForm();
      type(form, 'rpc-url', 'https://rpc.example');
      type(form, 'chainId', '0x539');
      fireEvent.click(box(form));
      type(form, 'post-quantum-deployer', '0x12');
      assert.equal(saveButton(form).disabled, true);
      fireEvent.click(form.getByText('quantumResetDefaults'));
      assert.equal(saveButton(form).disabled, false);
      type(form, 'chainId', '0x1');
      assert.equal(saveButton(form).disabled, true);
    });

    it('can be changed on a saved network', function () {
      const form = renderForm(saved);
      assert.equal(saveButton(form).disabled, true);
      type(form, 'post-quantum-proofGas', '40000');
      assert.equal(saveButton(form).disabled, false);
      type(form, 'post-quantum-proofGas', '30000');
      assert.equal(saveButton(form).disabled, true);
    });

    it('are locked, with the network, once an account has migrated', function () {
      const form = renderForm({ ...saved, postQuantumLocked: true });
      assert.equal(box(form).disabled, true);
      for (const id of ['post-quantum-verifier', 'chainId']) {
        assert.equal(
          form.container.querySelector(`input#${id}`).disabled,
          true,
        );
      }
      assert.equal(form.queryByRole('button', { name: 'delete' }), null);
      type(form, 'rpc-url', 'https://rpc2.example');
      assert.equal(saveButton(form).disabled, false);
    });
  });
});
