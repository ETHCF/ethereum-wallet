import contracts from '@metamask/contract-metadata';
import { ObservableStore } from '@metamask/obs-store';
import assert from 'assert';
import { BigNumber } from 'bignumber.js';
import sinon from 'sinon';

import DetectTokensController from '../../../../app/scripts/controllers/detect-tokens';
import {
  MAINNET,
  SEPOLIA,
} from '../../../../app/scripts/controllers/network/enums';
import NetworkController from '../../../../app/scripts/controllers/network/network';
import PreferencesController from '../../../../app/scripts/controllers/preferences';

describe('DetectTokensController', function () {
  const sandbox = sinon.createSandbox();
  let keyringMemStore, network, preferences;

  const noop = () => undefined;

  const networkControllerProviderConfig = {
    getAccounts: noop,
  };

  beforeEach(async function () {
    keyringMemStore = new ObservableStore({ isUnlocked: false });
    network = new NetworkController();
    preferences = new PreferencesController({ network });
    preferences.setAddresses([
      '0x7e57e2',
      '0xbc86727e770de68b1060c91f6bb6945c73e10388',
    ]);
    await preferences.setSelectedAddress('0x7e57e2');
    network.initializeProvider(networkControllerProviderConfig);
  });

  // Each test installs its own fake timers, so each must remove them.
  afterEach(function () {
    sandbox.restore();
  });

  it('should poll on correct interval', async function () {
    const stub = sinon.stub(global, 'setInterval');
    new DetectTokensController({ interval: 1337 }); // eslint-disable-line no-new
    assert.strictEqual(stub.getCall(0).args[1], 1337);
    stub.restore();
  });

  it('should be called on every polling period', async function () {
    const clock = sandbox.useFakeTimers();
    network.setProviderType(MAINNET);
    const controller = new DetectTokensController({
      preferences,
      network,
      keyringMemStore,
    });
    controller.isOpen = true;
    controller.isUnlocked = true;

    const stub = sandbox.stub(controller, 'detectNewTokens');

    clock.tick(1);
    sandbox.assert.notCalled(stub);
    clock.tick(180000);
    sandbox.assert.called(stub);
    clock.tick(180000);
    sandbox.assert.calledTwice(stub);
    clock.tick(180000);
    sandbox.assert.calledThrice(stub);
  });

  it('should not check tokens while on test network', async function () {
    sandbox.useFakeTimers();
    network.setProviderType(SEPOLIA);
    const controller = new DetectTokensController({
      preferences,
      network,
      keyringMemStore,
    });
    controller.isOpen = true;
    controller.isUnlocked = true;

    const stub = sandbox.stub(controller, '_getTokenBalances');

    await controller.detectNewTokens();
    sandbox.assert.notCalled(stub);
  });

  it('should check and add tokens while on main network', async function () {
    sandbox.useFakeTimers();
    network.setProviderType(MAINNET);
    const controller = new DetectTokensController({
      preferences,
      network,
      keyringMemStore,
    });
    controller.isOpen = true;
    controller.isUnlocked = true;

    const contractAddresses = Object.keys(contracts);
    const erc20ContractAddresses = contractAddresses.filter(
      (contractAddress) => contracts[contractAddress].erc20 === true,
    );

    const existingTokenAddress = erc20ContractAddresses[0];
    const existingToken = contracts[existingTokenAddress];
    await preferences.addToken(
      existingTokenAddress,
      existingToken.symbol,
      existingToken.decimals,
    );

    const tokenAddressToAdd = erc20ContractAddresses[1];
    const tokenToAdd = contracts[tokenAddressToAdd];

    const contractAddresssesToDetect = contractAddresses.filter(
      (address) => address !== existingTokenAddress,
    );
    const indexOfTokenToAdd =
      contractAddresssesToDetect.indexOf(tokenAddressToAdd);

    const balances = new Array(contractAddresssesToDetect.length);
    balances[indexOfTokenToAdd] = new BigNumber(10);

    sandbox
      .stub(controller, '_getTokenBalances')
      .returns(Promise.resolve(balances));

    await controller.detectNewTokens();

    assert.deepEqual(preferences.store.getState().tokens, [
      {
        address: existingTokenAddress.toLowerCase(),
        decimals: existingToken.decimals,
        symbol: existingToken.symbol,
      },
      {
        address: tokenAddressToAdd.toLowerCase(),
        decimals: tokenToAdd.decimals,
        symbol: tokenToAdd.symbol,
      },
    ]);
  });

  it('does not add back a token the user hid, until the user adds it', async function () {
    sandbox.useFakeTimers();
    network.setProviderType(MAINNET);
    const controller = new DetectTokensController({
      preferences,
      network,
      keyringMemStore,
    });
    controller.isOpen = true;
    controller.isUnlocked = true;
    const [hidden, other] = Object.keys(contracts).filter(
      (address) => contracts[address].erc20,
    );
    let duringLookup = () => undefined;
    sandbox
      .stub(controller, '_getTokenBalances')
      .callsFake(async (addresses) => {
        await duringLookup();
        return addresses.map(
          (address) =>
            new BigNumber([hidden, other].includes(address) ? 10 : 0),
        );
      });
    const added = () => preferences.getTokens().map(({ address }) => address);
    const lower = [hidden.toLowerCase(), other.toLowerCase()];

    await controller.detectNewTokens();
    assert.deepEqual(added(), lower);
    await preferences.removeToken(lower[0]);
    await controller.detectNewTokens();
    assert.deepEqual(added(), [lower[1]]);

    // Hidden while the balances are being looked up.
    await preferences.addToken(hidden, 'HID', 18);
    assert.equal(preferences.isTokenHidden(hidden), false);
    await preferences.removeToken(lower[1]);
    preferences._setTokenHidden(other, false);
    duringLookup = () => preferences._setTokenHidden(other, true);
    await controller.detectNewTokens();
    assert.deepEqual(added(), [lower[0]]);
  });

  ['network', 'account'].forEach((changed) => {
    it(`discards discovered tokens after a ${changed} change during the balance lookup`, async function () {
      sandbox.useFakeTimers();
      await network.setProviderType(MAINNET);
      const controller = new DetectTokensController({
        preferences,
        network,
        keyringMemStore,
      });
      controller.isOpen = true;
      controller.isUnlocked = true;
      let finish;
      sandbox.stub(controller, '_getTokenBalances').callsFake(
        (addresses) =>
          new Promise((resolve) => {
            finish = () => resolve(addresses.map(() => new BigNumber(10)));
          }),
      );
      const pending = controller.detectNewTokens();
      // Do not start another detection pass as part of the account switch.
      sandbox.stub(controller, 'restartTokenDetection');
      if (changed === 'network') {
        await network.setProviderType(SEPOLIA);
      } else {
        await preferences.setSelectedAddress(
          '0xbc86727e770de68b1060c91f6bb6945c73e10388',
        );
      }
      finish();
      await pending;
      assert.deepEqual(preferences.getTokens(), []);
      await network.setProviderType(MAINNET);
      await preferences.setSelectedAddress('0x7e57e2');
      assert.deepEqual(preferences.getTokens(), []);
    });
  });

  it('should trigger detect new tokens when change address', async function () {
    sandbox.useFakeTimers();
    const controller = new DetectTokensController({
      preferences,
      network,
      keyringMemStore,
    });
    controller.isOpen = true;
    controller.isUnlocked = true;
    const stub = sandbox.stub(controller, 'detectNewTokens');
    await preferences.setSelectedAddress(
      '0xbc86727e770de68b1060c91f6bb6945c73e10388',
    );
    sandbox.assert.called(stub);
  });

  it('should trigger detect new tokens when submit password', async function () {
    sandbox.useFakeTimers();
    const controller = new DetectTokensController({
      preferences,
      network,
      keyringMemStore,
    });
    controller.isOpen = true;
    controller.selectedAddress = '0x0';
    const stub = sandbox.stub(controller, 'detectNewTokens');
    await keyringMemStore.updateState({ isUnlocked: true });
    sandbox.assert.called(stub);
  });

  it('should not trigger detect new tokens when not unlocked', async function () {
    const clock = sandbox.useFakeTimers();
    network.setProviderType(MAINNET);
    const controller = new DetectTokensController({
      preferences,
      network,
      keyringMemStore,
    });
    controller.isOpen = true;
    controller.isUnlocked = false;
    const stub = sandbox.stub(controller, '_getTokenBalances');
    clock.tick(180000);
    sandbox.assert.notCalled(stub);
  });

  it('should not trigger detect new tokens when not open', async function () {
    const clock = sandbox.useFakeTimers();
    network.setProviderType(MAINNET);
    const controller = new DetectTokensController({
      preferences,
      network,
      keyringMemStore,
    });
    // trigger state update from preferences controller
    await preferences.setSelectedAddress(
      '0xbc86727e770de68b1060c91f6bb6945c73e10388',
    );
    controller.isOpen = false;
    controller.isUnlocked = true;
    const stub = sandbox.stub(controller, '_getTokenBalances');
    clock.tick(180000);
    sandbox.assert.notCalled(stub);
  });
});
