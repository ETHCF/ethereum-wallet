import { bytesToHex } from '@ethereumjs/util';
import { encode } from '@metamask/abi-utils';
import { ObservableStore } from '@metamask/obs-store';
import assert from 'assert';
import sinon from 'sinon';

import { addInternalMethodPrefix } from '../../../../app/scripts/controllers/permissions';
import PreferencesController from '../../../../app/scripts/controllers/preferences';
import { ACCOUNT_TEMPLATE_ADDRESS } from '../../../../app/scripts/lib/pq/contracts';
import { MAX_IMAGE_BYTES } from '../../../../app/scripts/lib/remote-image';

describe('preferences controller', function () {
  let preferencesController;
  let network;

  beforeEach(function () {
    network = { providerStore: new ObservableStore({ type: 'mainnet' }) };
    preferencesController = new PreferencesController({ network });
  });

  it('keeps NFT detection and NFT images off until the user turns them on', function () {
    const { useNftDetection, displayNftMedia } =
      preferencesController.store.getState();
    assert.equal(useNftDetection, false);
    assert.equal(displayNftMedia, false);
    preferencesController.setUseNftDetection(true);
    preferencesController.setDisplayNftMedia(true);
    assert.equal(preferencesController.store.getState().useNftDetection, true);
    assert.equal(preferencesController.store.getState().displayNftMedia, true);
  });

  it('keeps the Hegota devnet and post-quantum accounts off until the user turns them on', function () {
    assert.equal(
      preferencesController.store.getState().useHegotaPostQuantum,
      false,
    );
    preferencesController.setUseHegotaPostQuantum(true);
    assert.equal(
      preferencesController.store.getState().useHegotaPostQuantum,
      true,
    );
    preferencesController.setUseHegotaPostQuantum(0);
    assert.equal(
      preferencesController.store.getState().useHegotaPostQuantum,
      false,
    );
  });

  it('never reduces a key’s usage after removal, reimport or a stale update', function () {
    const keyHash = `0x${'ab'.repeat(32)}`;
    preferencesController.setPostQuantumAccount('0x1', '0xabc', {
      keyHash,
      signatures: 17,
    });
    preferencesController.setPostQuantumAccount('0x1', '0xabc', null);
    preferencesController.setPostQuantumAccount('0x2', '0xdef', {
      keyHash,
      signatures: 2,
    });
    assert.equal(preferencesController.getPostQuantumKeyUsage(keyHash), 17);
    assert.equal(
      preferencesController.getPostQuantumAccount('0x2', '0xdef').signatures,
      17,
    );
  });

  it('records post-quantum accounts per chain, whatever the address case', function () {
    const address = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
    const record = { keyHash: `0x${'11'.repeat(32)}`, signatures: 1 };
    preferencesController.setPostQuantumAccount('0x2a0f1895', address, record);
    assert.deepEqual(
      preferencesController.getPostQuantumAccount(
        '0x2a0f1895',
        address.toLowerCase(),
      ),
      record,
    );
    assert.equal(
      preferencesController.getPostQuantumAccount('0x1', address),
      undefined,
    );
    preferencesController.setPostQuantumAccount('0x2a0f1895', address, null);
    assert.equal(
      preferencesController.getPostQuantumAccount('0x2a0f1895', address),
      undefined,
    );
  });

  describe('setAddresses', function () {
    it('should keep a map of addresses to names and addresses in the store', function () {
      preferencesController.setAddresses(['0xda22be', '0x7e57e2']);

      const { identities } = preferencesController.store.getState();
      assert.deepEqual(identities, {
        '0xda22be': {
          name: 'Account 1',
          address: '0xda22be',
        },
        '0x7e57e2': {
          name: 'Account 2',
          address: '0x7e57e2',
        },
      });
    });

    it('should create account tokens for each account in the store', function () {
      preferencesController.setAddresses(['0xda22be', '0x7e57e2']);

      const { accountTokens } = preferencesController.store.getState();

      assert.deepEqual(accountTokens, {
        '0xda22be': {},
        '0x7e57e2': {},
      });
    });

    it('should replace its list of addresses', function () {
      preferencesController.setAddresses(['0xda22be', '0x7e57e2']);
      preferencesController.setAddresses(['0xda22be77', '0x7e57e277']);

      const { identities } = preferencesController.store.getState();
      assert.deepEqual(identities, {
        '0xda22be77': {
          name: 'Account 1',
          address: '0xda22be77',
        },
        '0x7e57e277': {
          name: 'Account 2',
          address: '0x7e57e277',
        },
      });
    });
  });

  describe('removeAddress', function () {
    it('should remove an address from state', function () {
      preferencesController.setAddresses(['0xda22be', '0x7e57e2']);

      preferencesController.removeAddress('0xda22be');

      assert.equal(
        preferencesController.store.getState().identities['0xda22be'],
        undefined,
      );
    });

    it('should remove an address from state and respective tokens', function () {
      preferencesController.setAddresses(['0xda22be', '0x7e57e2']);

      preferencesController.removeAddress('0xda22be');

      assert.equal(
        preferencesController.store.getState().accountTokens['0xda22be'],
        undefined,
      );
    });

    it('should switch accounts if the selected address is removed', function () {
      preferencesController.setAddresses(['0xda22be', '0x7e57e2']);

      preferencesController.setSelectedAddress('0x7e57e2');
      preferencesController.removeAddress('0x7e57e2');

      assert.equal(preferencesController.getSelectedAddress(), '0xda22be');
    });
  });

  describe('setAccountLabel', function () {
    it('should update a label for the given account', function () {
      preferencesController.setAddresses(['0xda22be', '0x7e57e2']);

      assert.deepEqual(
        preferencesController.store.getState().identities['0xda22be'],
        {
          name: 'Account 1',
          address: '0xda22be',
        },
      );

      preferencesController.setAccountLabel('0xda22be', 'Dazzle');
      assert.deepEqual(
        preferencesController.store.getState().identities['0xda22be'],
        {
          name: 'Dazzle',
          address: '0xda22be',
        },
      );
    });
  });

  describe('getTokens', function () {
    it('should return an empty list initially', async function () {
      preferencesController.setAddresses(['0x7e57e2']);
      await preferencesController.setSelectedAddress('0x7e57e2');

      const tokens = preferencesController.getTokens();
      assert.equal(tokens.length, 0, 'empty list of tokens');
    });
  });

  describe('addToken', function () {
    it('should add that token to its state', async function () {
      const address = '0xabcdef1234567';
      const symbol = 'ABBR';
      const decimals = 5;

      preferencesController.setAddresses(['0x7e57e2']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      await preferencesController.addToken(address, symbol, decimals);

      const tokens = preferencesController.getTokens();
      assert.equal(tokens.length, 1, 'one token added');

      const added = tokens[0];
      assert.equal(added.address, address, 'set address correctly');
      assert.equal(added.symbol, symbol, 'set symbol correctly');
      assert.equal(added.decimals, decimals, 'set decimals correctly');
    });

    it('should allow updating a token value', async function () {
      const address = '0xabcdef1234567';
      const symbol = 'ABBR';
      const decimals = 5;

      preferencesController.setAddresses(['0x7e57e2']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      await preferencesController.addToken(address, symbol, decimals);

      const newDecimals = 6;
      await preferencesController.addToken(address, symbol, newDecimals);

      const tokens = preferencesController.getTokens();
      assert.equal(tokens.length, 1, 'one token added');

      const added = tokens[0];
      assert.equal(added.address, address, 'set address correctly');
      assert.equal(added.symbol, symbol, 'set symbol correctly');
      assert.equal(added.decimals, newDecimals, 'updated decimals correctly');
    });

    it('should allow adding tokens to two separate addresses', async function () {
      const address = '0xabcdef1234567';
      const symbol = 'ABBR';
      const decimals = 5;

      preferencesController.setAddresses(['0x7e57e2', '0xda22be']);

      await preferencesController.setSelectedAddress('0x7e57e2');
      await preferencesController.addToken(address, symbol, decimals);
      assert.equal(
        preferencesController.getTokens().length,
        1,
        'one token added for 1st address',
      );

      await preferencesController.setSelectedAddress('0xda22be');
      await preferencesController.addToken(address, symbol, decimals);
      assert.equal(
        preferencesController.getTokens().length,
        1,
        'one token added for 2nd address',
      );
    });
  });

  describe('removeToken', function () {
    it('should remove the only token from its state', async function () {
      preferencesController.setAddresses(['0x7e57e2']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      await preferencesController.addToken('0xa', 'A', 5);
      await preferencesController.removeToken('0xa');

      const tokens = preferencesController.getTokens();
      assert.equal(tokens.length, 0, 'one token removed');
    });

    it('should remove a token from its state', async function () {
      preferencesController.setAddresses(['0x7e57e2']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      await preferencesController.addToken('0xa', 'A', 4);
      await preferencesController.addToken('0xb', 'B', 5);
      await preferencesController.removeToken('0xa');

      const tokens = preferencesController.getTokens();
      assert.equal(tokens.length, 1, 'one token removed');

      const [token1] = tokens;
      assert.deepEqual(token1, { address: '0xb', symbol: 'B', decimals: 5 });
    });

    it('should remove a token from its state on corresponding address', async function () {
      preferencesController.setAddresses(['0x7e57e2', '0x7e57e3']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      await preferencesController.addToken('0xa', 'A', 4);
      await preferencesController.addToken('0xb', 'B', 5);
      await preferencesController.setSelectedAddress('0x7e57e3');
      await preferencesController.addToken('0xa', 'A', 4);
      await preferencesController.addToken('0xb', 'B', 5);
      const initialTokensSecond = preferencesController.getTokens();
      await preferencesController.setSelectedAddress('0x7e57e2');
      await preferencesController.removeToken('0xa');

      const tokensFirst = preferencesController.getTokens();
      assert.equal(tokensFirst.length, 1, 'one token removed in account');

      const [token1] = tokensFirst;
      assert.deepEqual(token1, { address: '0xb', symbol: 'B', decimals: 5 });

      await preferencesController.setSelectedAddress('0x7e57e3');
      const tokensSecond = preferencesController.getTokens();
      assert.deepEqual(
        tokensSecond,
        initialTokensSecond,
        'token deleted for account',
      );
    });

    it('should remove a token from its state on corresponding network', async function () {
      preferencesController.setAddresses(['0x7e57e2']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      network.providerStore.updateState({ type: 'mainnet' });
      await preferencesController.addToken('0xa', 'A', 4);
      await preferencesController.addToken('0xb', 'B', 5);
      network.providerStore.updateState({ type: 'sepolia' });
      await preferencesController.addToken('0xa', 'A', 4);
      await preferencesController.addToken('0xb', 'B', 5);
      const initialTokensSecond = preferencesController.getTokens();
      network.providerStore.updateState({ type: 'mainnet' });
      await preferencesController.removeToken('0xa');

      const tokensFirst = preferencesController.getTokens();
      assert.equal(tokensFirst.length, 1, 'one token removed in network');

      const [token1] = tokensFirst;
      assert.deepEqual(token1, { address: '0xb', symbol: 'B', decimals: 5 });

      network.providerStore.updateState({ type: 'sepolia' });
      const tokensSecond = preferencesController.getTokens();
      assert.deepEqual(
        tokensSecond,
        initialTokensSecond,
        'token deleted for network',
      );
    });
  });

  describe('hidden tokens', function () {
    it('are kept per account and network, and forgotten with the account', async function () {
      preferencesController.setAddresses(['0x7e57e2', '0x7e57e3']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      network.providerStore.updateState({ type: 'mainnet' });
      await preferencesController.addToken('0xAb', 'A', 4);
      await preferencesController.removeToken('0xab');
      assert.equal(preferencesController.isTokenHidden('0xAb'), true);

      network.providerStore.updateState({ type: 'sepolia' });
      assert.equal(preferencesController.isTokenHidden('0xab'), false);
      network.providerStore.updateState({ type: 'mainnet' });
      await preferencesController.setSelectedAddress('0x7e57e3');
      assert.equal(preferencesController.isTokenHidden('0xab'), false);

      preferencesController.removeAddress('0x7e57e2');
      assert.equal(
        preferencesController.store.getState().hiddenTokens['0x7e57e2'],
        undefined,
      );
    });
  });

  describe('on setSelectedAddress', function () {
    it('should update tokens from its state on corresponding address', async function () {
      preferencesController.setAddresses(['0x7e57e2', '0x7e57e3']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      await preferencesController.addToken('0xa', 'A', 4);
      await preferencesController.addToken('0xb', 'B', 5);
      await preferencesController.setSelectedAddress('0x7e57e3');
      await preferencesController.addToken('0xa', 'C', 4);
      await preferencesController.addToken('0xb', 'D', 5);

      await preferencesController.setSelectedAddress('0x7e57e2');
      const initialTokensFirst = preferencesController.getTokens();
      await preferencesController.setSelectedAddress('0x7e57e3');
      const initialTokensSecond = preferencesController.getTokens();

      assert.notDeepEqual(
        initialTokensFirst,
        initialTokensSecond,
        'tokens not equal for different accounts and tokens',
      );

      await preferencesController.setSelectedAddress('0x7e57e2');
      const tokensFirst = preferencesController.getTokens();
      await preferencesController.setSelectedAddress('0x7e57e3');
      const tokensSecond = preferencesController.getTokens();

      assert.deepEqual(
        tokensFirst,
        initialTokensFirst,
        'tokens equal for same account',
      );
      assert.deepEqual(
        tokensSecond,
        initialTokensSecond,
        'tokens equal for same account',
      );
    });
  });

  describe('on updateStateNetworkType', function () {
    it('should remove a token from its state on corresponding network', async function () {
      preferencesController.setAddresses(['0x7e57e2']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      network.providerStore.updateState({ type: 'mainnet' });
      await preferencesController.addToken('0xa', 'A', 4);
      await preferencesController.addToken('0xb', 'B', 5);
      const initialTokensFirst = preferencesController.getTokens();
      network.providerStore.updateState({ type: 'sepolia' });
      await preferencesController.addToken('0xa', 'C', 4);
      await preferencesController.addToken('0xb', 'D', 5);
      const initialTokensSecond = preferencesController.getTokens();

      assert.notDeepEqual(
        initialTokensFirst,
        initialTokensSecond,
        'tokens not equal for different networks and tokens',
      );

      network.providerStore.updateState({ type: 'mainnet' });
      const tokensFirst = preferencesController.getTokens();
      network.providerStore.updateState({ type: 'sepolia' });
      const tokensSecond = preferencesController.getTokens();
      assert.deepEqual(
        tokensFirst,
        initialTokensFirst,
        'tokens equal for same network',
      );
      assert.deepEqual(
        tokensSecond,
        initialTokensSecond,
        'tokens equal for same network',
      );
    });
  });

  const ORIGIN = 'https://dapp.test';

  /**
   * Starts a token suggestion, and waits until it is pending or refused.
   *
   * @param {object} options - The wallet_watchAsset options.
   * @param {string} [origin] - The suggesting site.
   * @returns {Promise<{ result: Promise, suggestion: object }>} The request's
   * answer, and the pending suggestion.
   */
  async function startSuggestion(options, origin = ORIGIN) {
    const result = preferencesController._handleWatchAssetERC20(
      options,
      origin,
    );
    // The test awaits it when it matters.
    result.catch(() => undefined);
    const pending = () =>
      Object.values(preferencesController.getSuggestedTokens()).find(
        (suggestion) => suggestion.origin === origin,
      );
    const suggestion = await Promise.race([
      result.then(() => undefined),
      new Promise((resolve) => {
        const check = () =>
          pending() ? resolve(pending()) : setImmediate(check);
        check();
      }),
    ]);
    return { result, suggestion };
  }

  describe('chain-scoped token state', function () {
    const account = '0x7e57e2';
    const token = '0x2222222222222222222222222222222222222222';
    const mainnet = {
      type: 'rpc',
      chainId: '0x1',
      rpcTarget: 'https://main.test',
    };
    const testnet = {
      type: 'rpc',
      chainId: '0xaa36a7',
      rpcTarget: 'https://test.test',
    };
    const image = 'data:image/png;base64,AAAA';

    beforeEach(async function () {
      preferencesController.setAddresses([account, '0xda22be']);
      await preferencesController.setSelectedAddress(account);
    });

    it('isolates the same token address and image on two custom chains', async function () {
      network.providerStore.putState(mainnet);
      await preferencesController.addToken(token, 'DEMO', 6, image);
      network.providerStore.putState(testnet);
      assert.deepEqual(preferencesController.getTokens(), []);
      assert.deepEqual(preferencesController.getAssetImages(), {});
      const { result, suggestion } = await startSuggestion({
        address: token,
        symbol: 'DEMO',
        decimals: 18,
      });
      await preferencesController.acceptWatchAsset(suggestion.id);
      assert.equal(await result, true);
      network.providerStore.putState(mainnet);
      assert.deepEqual(preferencesController.getTokens(), [
        { address: token, symbol: 'DEMO', decimals: 6 },
      ]);
      assert.equal(preferencesController.getAssetImages()[token], image);
      await preferencesController.removeToken(token);
      network.providerStore.putState(testnet);
      assert.equal(preferencesController.getTokens()[0].decimals, 18);
    });

    it('uses one canonical chain identity across built-in and custom providers', async function () {
      await preferencesController.addToken(token, 'DEMO', 6, image);
      network.providerStore.putState({ ...mainnet, chainId: '0X0001' });
      assert.equal(preferencesController.getTokens()[0].decimals, 6);
      assert.equal(preferencesController.getAssetImages()[token], image);
      network.providerStore.putState({ ...mainnet, chainId: '1' });
      assert.equal(preferencesController.getTokens()[0].decimals, 6);
      await preferencesController.setSelectedAddress('0xda22be');
      assert.deepEqual(preferencesController.getTokens(), []);
      assert.deepEqual(preferencesController.getAssetImages(), {});
    });

    it('rebuilds active tokens on startup and discards ambiguous legacy rpc entries', function () {
      const builtInToken = { address: token, symbol: 'DEMO', decimals: 6 };
      const ambiguousToken = { ...builtInToken, decimals: 18 };
      const restored = new PreferencesController({
        network,
        initState: {
          selectedAddress: account,
          accountTokens: {
            [account]: { mainnet: [builtInToken], rpc: [ambiguousToken] },
          },
          tokens: [ambiguousToken],
        },
      });
      assert.deepEqual(restored.getTokens(), [builtInToken]);
      assert.deepEqual(restored.store.getState().accountTokens, {
        [account]: { '0x1': [builtInToken] },
      });
      network.providerStore.putState(testnet);
      assert.deepEqual(restored.getTokens(), []);
    });

    it('restores chain-scoped tokens and images without reviving the saved active projection', async function () {
      await preferencesController.addToken(token, 'DEMO', 6, image);
      const initState = JSON.parse(
        JSON.stringify(preferencesController.store.getState()),
      );
      network.providerStore.putState(testnet);
      const restored = new PreferencesController({ network, initState });
      assert.deepEqual(restored.getTokens(), []);
      assert.deepEqual(restored.getAssetImages(), {});
      network.providerStore.putState(mainnet);
      assert.equal(restored.getTokens()[0].decimals, 6);
      assert.equal(restored.getAssetImages()[token], image);
    });

    it('fails closed when a custom network has no usable chain identity', async function () {
      network.providerStore.putState({ type: 'rpc' });
      assert.deepEqual(preferencesController.getTokens(), []);
      await assert.rejects(
        preferencesController.addToken(token, 'DEMO', 18),
        /chain|network/iu,
      );
      assert.deepEqual(preferencesController.getTokens(), []);
    });
  });

  describe('on watchAsset', function () {
    let stubHandleWatchAssetERC20, asy, req, res;
    const sandbox = sinon.createSandbox();

    beforeEach(function () {
      req = { params: {} };
      res = {};
      asy = { next: sandbox.spy(), end: sandbox.spy() };
      stubHandleWatchAssetERC20 = sandbox.stub(
        preferencesController,
        '_handleWatchAssetERC20',
      );
    });

    after(function () {
      sandbox.restore();
    });

    it('shouldn not do anything if method not corresponds', async function () {
      req.method = 'ecf-wallet';
      await preferencesController.requestWatchAsset(
        req,
        res,
        asy.next,
        asy.end,
      );
      sandbox.assert.notCalled(asy.end);
      sandbox.assert.called(asy.next);
    });

    it('should do something if method is supported', async function () {
      req.method = 'ecf_wallet_watchAsset';
      req.params.type = 'someasset';
      await preferencesController.requestWatchAsset(
        req,
        res,
        asy.next,
        asy.end,
      );
      sandbox.assert.called(asy.end);
      sandbox.assert.notCalled(asy.next);
      req.method = addInternalMethodPrefix('watchAsset');
      req.params.type = 'someasset';
      await preferencesController.requestWatchAsset(
        req,
        res,
        asy.next,
        asy.end,
      );
      sandbox.assert.calledTwice(asy.end);
      sandbox.assert.notCalled(asy.next);
    });

    it('should through error if method is supported but asset type is not', async function () {
      req.method = 'ecf_wallet_watchAsset';
      req.params.type = 'someasset';
      await preferencesController.requestWatchAsset(
        req,
        res,
        asy.next,
        asy.end,
      );
      sandbox.assert.called(asy.end);
      sandbox.assert.notCalled(stubHandleWatchAssetERC20);
      sandbox.assert.notCalled(asy.next);
      assert.deepEqual(res, {});
    });

    it('should trigger handle add asset if type supported', async function () {
      req.method = 'ecf_wallet_watchAsset';
      req.origin = ORIGIN;
      req.params.type = 'ERC20';
      req.params.options = { address: '0x1' };
      stubHandleWatchAssetERC20.resolves(true);
      await preferencesController.requestWatchAsset(
        req,
        res,
        asy.next,
        asy.end,
      );
      sandbox.assert.calledWith(
        stubHandleWatchAssetERC20,
        req.params.options,
        ORIGIN,
      );
      assert.equal(res.result, true);
      sandbox.assert.calledOnce(asy.end);
    });

    it('ends a request without params instead of leaving it pending', async function () {
      await preferencesController.requestWatchAsset(
        { method: 'wallet_watchAsset' },
        res,
        asy.next,
        asy.end,
      );
      sandbox.assert.calledOnce(asy.end);
      assert.ok(asy.end.firstCall.args[0] instanceof Error);
    });
  });

  describe('on watchAsset of type ERC20', function () {
    let req;

    const sandbox = sinon.createSandbox();

    beforeEach(async function () {
      req = { params: { type: 'ERC20' } };
      preferencesController.setAddresses(['0x7e57e2', '0xda22be']);
      await preferencesController.setSelectedAddress('0x7e57e2');
    });

    after(function () {
      sandbox.restore();
    });

    it('should add suggested token once the user accepts it', async function () {
      preferencesController.setAddresses(['0x7e57e2']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      const address = '0xd26114cd6ee289accf82350c8d8487fedb8a0c07';
      const symbol = 'ABBR';
      const decimals = 5;
      const image = 'https://cdn.test/abbr.png';
      const cached = 'data:image/png;base64,AAAA';
      req.params.options = { address, symbol, decimals, image };

      const fetchImage = sinon.stub().resolves(cached);
      preferencesController.fetchImage = fetchImage;
      const showWatchAssetRequest = sinon.spy();
      preferencesController.showWatchAssetRequest = showWatchAssetRequest;

      const { result, suggestion } = await startSuggestion(req.params.options);
      assert.equal(showWatchAssetRequest.calledOnce, true);
      assert.deepEqual(
        Object.keys(preferencesController.getSuggestedTokens()),
        [suggestion.id],
      );
      assert.equal(suggestion.origin, ORIGIN, 'records the suggesting site');
      assert.equal(suggestion.address, address, 'set address correctly');
      assert.equal(suggestion.symbol, symbol, 'set symbol correctly');
      assert.equal(suggestion.decimals, decimals, 'set decimals correctly');
      // A remote image is not downloaded, or shown, before the user agrees.
      assert.equal(fetchImage.called, false);
      assert.equal(suggestion.image, undefined);

      await preferencesController.acceptWatchAsset(suggestion.id);
      assert.equal(await result, true);
      assert.deepEqual(fetchImage.firstCall.args, [image]);
      assert.deepEqual(preferencesController.getSuggestedTokens(), {});
      assert.deepEqual(preferencesController.getTokens(), [
        { address, symbol, decimals },
      ]);
      assert.equal(preferencesController.getAssetImages()[address], cached);
    });

    describe('approval context', function () {
      const options = {
        address: '0x2222222222222222222222222222222222222222',
        symbol: 'DEMO',
        decimals: 18,
      };
      const switchNetwork = () =>
        network.providerStore.putState({ type: 'sepolia' });
      const switchAccount = () =>
        preferencesController.setSelectedAddress('0xda22be');

      [
        ['network', switchNetwork],
        ['account', switchAccount],
      ].forEach(([label, change]) => {
        it(`rejects a pending suggestion when the ${label} changes`, async function () {
          const { result, suggestion } = await startSuggestion(options);
          await change();
          await assert.rejects(result, { code: 4001 });
          assert.deepEqual(preferencesController.getSuggestedTokens(), {});
          await assert.rejects(
            preferencesController.acceptWatchAsset(suggestion.id),
          );
          assert.deepEqual(preferencesController.getTokens(), []);
        });

        it(`refuses metadata read across a ${label} change, even after switching back`, async function () {
          let finish;
          const read = new Promise((resolve) => {
            finish = resolve;
          });
          const stub = sinon
            .stub(preferencesController, '_readTokenContract')
            .returns(read);
          const result = preferencesController._handleWatchAssetERC20(
            options,
            ORIGIN,
          );
          result.catch(() => undefined);
          await change();
          network.providerStore.putState({ type: 'mainnet' });
          await preferencesController.setSelectedAddress('0x7e57e2');
          finish(undefined);
          await assert.rejects(result, { code: 4001 });
          assert.deepEqual(preferencesController.getSuggestedTokens(), {});
          assert.deepEqual(preferencesController.getTokens(), []);
          stub.restore();
        });

        it(`rejects an accepted suggestion if the ${label} changes during image download`, async function () {
          // Preserve a real target token; source metadata must never overwrite it.
          await change();
          await preferencesController.addToken(options.address, 'DEMO', 6);
          network.providerStore.putState({ type: 'mainnet' });
          await preferencesController.setSelectedAddress('0x7e57e2');
          let finish;
          preferencesController.fetchImage = () =>
            new Promise((resolve) => {
              finish = resolve;
            });
          const { result, suggestion } = await startSuggestion({
            ...options,
            image: 'https://image.test/token.png',
          });
          const approval = preferencesController.acceptWatchAsset(
            suggestion.id,
          );
          approval.catch(() => undefined);
          assert.equal(typeof finish, 'function');
          await change();
          finish('data:image/png;base64,AAAA');
          await assert.rejects(approval, { code: 4001 });
          await assert.rejects(result, { code: 4001 });
          assert.equal(preferencesController.getTokens()[0].decimals, 6);
          assert.equal(
            preferencesController.getAssetImages()[options.address],
            undefined,
          );
          network.providerStore.putState({ type: 'mainnet' });
          await preferencesController.setSelectedAddress('0x7e57e2');
          assert.deepEqual(preferencesController.getTokens(), []);
        });
      });

      it('rejects in-flight token work if the selected identity is removed and restored', async function () {
        let finish;
        preferencesController.fetchImage = () =>
          new Promise((resolve) => {
            finish = resolve;
          });
        const { result, suggestion } = await startSuggestion({
          ...options,
          image: 'https://image.test/token.png',
        });
        const approval = preferencesController.acceptWatchAsset(suggestion.id);
        approval.catch(() => undefined);
        preferencesController.setAddresses([]);
        preferencesController.setAddresses(['0x7e57e2']);
        await preferencesController.setSelectedAddress('0x7e57e2');
        finish('data:image/png;base64,AAAA');
        await assert.rejects(approval, { code: 4001 });
        await assert.rejects(result, { code: 4001 });
        assert.deepEqual(preferencesController.getTokens(), []);
      });

      it('invalidates an approval when the RPC changes even on the same chain', async function () {
        network.providerStore.putState({
          type: 'rpc',
          chainId: '0x1',
          rpcTarget: 'https://first.test',
        });
        const { result } = await startSuggestion(options);
        network.providerStore.putState({
          type: 'rpc',
          chainId: '0x1',
          rpcTarget: 'https://second.test',
        });
        await assert.rejects(result, { code: 4001 });
        assert.deepEqual(preferencesController.getTokens(), []);
      });
    });

    it('answers a declined suggestion with a user-rejected error', async function () {
      const { result, suggestion } = await startSuggestion({
        address: '0xd26114cd6ee289accf82350c8d8487fedb8a0c07',
        symbol: 'ABC',
        decimals: 8,
      });
      preferencesController.rejectWatchAsset(suggestion.id);
      await assert.rejects(result, { code: 4001 });
      assert.deepEqual(preferencesController.getSuggestedTokens(), {});
      assert.deepEqual(preferencesController.getTokens(), []);
    });

    it('answers the site with the error when adding an accepted token fails', async function () {
      const failure = new Error('network down');
      preferencesController.fetchImage = sinon.stub().rejects(failure);
      const { result, suggestion } = await startSuggestion({
        address: '0xd26114cd6ee289accf82350c8d8487fedb8a0c07',
        symbol: 'ABC',
        decimals: 8,
        image: 'https://cdn.test/abc.png',
      });
      await assert.rejects(
        preferencesController.acceptWatchAsset(suggestion.id),
        failure,
      );
      await assert.rejects(result, failure);
      assert.deepEqual(preferencesController.getSuggestedTokens(), {});
    });

    it('refuses every pending suggestion when asked to', async function () {
      const options = {
        address: '0xd26114cd6ee289accf82350c8d8487fedb8a0c07',
        symbol: 'ABC',
        decimals: 8,
      };
      const first = await startSuggestion(options);
      const second = await startSuggestion(options, 'https://other.test');
      preferencesController.rejectPendingWatchAssets();
      await assert.rejects(first.result, { code: 4001 });
      await assert.rejects(second.result, { code: 4001 });
      assert.deepEqual(preferencesController.getSuggestedTokens(), {});
    });

    it('allows one pending suggestion per site', async function () {
      const options = {
        address: '0xd26114cd6ee289accf82350c8d8487fedb8a0c07',
        symbol: 'ABC',
        decimals: 8,
      };
      await startSuggestion(options);
      await assert.rejects(
        preferencesController._handleWatchAssetERC20(options, ORIGIN),
        { code: -32002 },
      );
      const other = await startSuggestion(options, 'https://other.test');
      assert.equal(other.suggestion.origin, 'https://other.test');
      assert.equal(
        Object.keys(preferencesController.getSuggestedTokens()).length,
        2,
      );
    });

    it('shows a suggested image only if it is a data URL', async function () {
      const address = '0xd26114cd6ee289accf82350c8d8487fedb8a0c07';
      preferencesController.fetchImage = sinon.stub().resolves(undefined);
      const suggest = async (image) => {
        const { suggestion } = await startSuggestion({
          address,
          symbol: 'ABC',
          decimals: 8,
          image,
        });
        preferencesController.rejectWatchAsset(suggestion.id);
        return suggestion.image;
      };

      assert.equal(
        await suggest('data:image/png;base64,AAAA'),
        'data:image/png;base64,AAAA',
      );
      assert.equal(await suggest('https://cdn.test/missing.png'), undefined);
      assert.equal(await suggest('ipfs://bafy'), undefined);
      // One too large to be saved is not shown either.
      assert.equal(
        await suggest(
          `data:image/png;base64,${'A'.repeat(MAX_IMAGE_BYTES * 2)}`,
        ),
        undefined,
      );
      assert.equal(preferencesController.fetchImage.called, false);
    });

    it('stores a token image only as a data URL', async function () {
      preferencesController.setAddresses(['0x7e57e2']);
      await preferencesController.setSelectedAddress('0x7e57e2');
      await preferencesController.addToken(
        '0xd26114cd6ee289accf82350c8d8487fedb8a0c07',
        'ABC',
        8,
        'https://cdn.test/abc.png',
      );
      assert.equal(
        preferencesController.getAssetImages()[
          '0xd26114cd6ee289accf82350c8d8487fedb8a0c07'
        ],
        undefined,
      );
    });

    it('discards legacy images whose chain is unknown without fetching them', function () {
      const fetchImage = sinon.stub();
      const restored = new PreferencesController({
        network,
        fetchImage,
        initState: {
          assetImages: {
            '0xa': 'https://cdn.test/a.png',
            '0xb': 'data:image/png;base64,BBBB',
          },
        },
      });
      assert.deepEqual(restored.getAssetImages(), {});
      assert.equal(fetchImage.called, false);
    });

    it('should validate ERC20 asset correctly', async function () {
      const validate = preferencesController._validateERC20AssetParams;

      assert.doesNotThrow(() =>
        validate({
          rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
          symbol: 'ABC',
          decimals: 0,
        }),
      );
      assert.throws(
        () => validate({ symbol: 'ABC', decimals: 0 }),
        'missing address should fail',
      );
      assert.throws(
        () =>
          validate({
            rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
            decimals: 0,
          }),
        'missing symbol should fail',
      );
      assert.throws(
        () =>
          validate({
            rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
            symbol: 'ABC',
          }),
        'missing decimals should fail',
      );
      assert.throws(
        () =>
          validate({
            rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
            symbol: 'ABCDEFGHI',
            decimals: 0,
          }),
        'invalid symbol should fail',
      );
      for (const symbol of ['\u202eCDSU', 'US\u200bDC', 'USD\u0000']) {
        assert.throws(
          () =>
            validate({
              rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
              symbol,
              decimals: 6,
            }),
          /control or formatting characters/u,
          `symbol ${JSON.stringify(symbol)} should fail`,
        );
      }
      assert.throws(
        () =>
          validate({
            rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
            symbol: 'ABC',
            decimals: -1,
          }),
        'decimals < 0 should fail',
      );
      assert.throws(
        () =>
          validate({
            rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
            symbol: 'ABC',
            decimals: 38,
          }),
        'decimals > 36 should fail',
      );
      assert.throws(
        () => validate({ rawAddress: '0x123', symbol: 'ABC', decimals: 0 }),
        'invalid address should fail',
      );
      assert.throws(
        () =>
          validate({
            rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
            symbol: { length: 1 },
            decimals: 0,
          }),
        /not a string/u,
        'a symbol that is not a string should fail',
      );
      assert.throws(
        () =>
          validate({
            rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
            symbol: ['A', 'B'],
            decimals: 0,
          }),
        /not a string/u,
        'an array symbol should fail',
      );
      assert.throws(
        () =>
          validate({
            rawAddress: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
            symbol: 'ABC',
            decimals: 0,
            image: { src: 'x' },
          }),
        /not a string/u,
        'an image that is not a string should fail',
      );
    });

    it('does not save a suggestion that is not a string', async function () {
      await assert.rejects(
        preferencesController._handleWatchAssetERC20(
          {
            address: '0xd26114cd6EE289AccF82350c8d8487fedB8A0C07',
            symbol: { length: 1 },
            decimals: 18,
          },
          ORIGIN,
        ),
        { code: -32602 },
      );
      assert.deepEqual(preferencesController.getSuggestedTokens(), {});
    });

    it('does not reload a saved suggestion', function () {
      const restored = new PreferencesController({
        network,
        initState: {
          suggestedTokens: {
            '0xd26114cd6ee289accf82350c8d8487fedb8a0c07': {
              address: '0xd26114cd6ee289accf82350c8d8487fedb8a0c07',
              symbol: { length: 1 },
              decimals: 18,
            },
          },
        },
      });
      assert.deepEqual(restored.getSuggestedTokens(), {});
      assert.equal(restored.store.getState().suggestedTokens, undefined);
    });

    describe('checked against the token contract', function () {
      const address = '0xd26114cd6ee289accf82350c8d8487fedb8a0c07';

      function useContract({ symbol, decimals }) {
        const results = {
          // symbol() and decimals() selectors
          '0x95d89b41':
            symbol === undefined
              ? '0x'
              : bytesToHex(encode(['string'], [symbol])),
          '0x313ce567':
            decimals === undefined
              ? '0x'
              : bytesToHex(encode(['uint256'], [BigInt(decimals)])),
        };
        preferencesController.getProvider = () => ({
          sendAsync: (request, callback) =>
            callback(null, {
              id: request.id,
              jsonrpc: '2.0',
              result: results[request.params[0].data],
            }),
        });
      }

      it("refuses a request that disagrees with the contract's decimals", async function () {
        useContract({ symbol: 'USDC', decimals: 6 });
        await assert.rejects(
          preferencesController._handleWatchAssetERC20(
            { address, symbol: 'USDC', decimals: 18 },
            ORIGIN,
          ),
          /do not match the decimals/u,
        );
        assert.deepEqual(preferencesController.getSuggestedTokens(), {});
      });

      it("refuses a request that disagrees with the contract's symbol", async function () {
        useContract({ symbol: 'USDC', decimals: 6 });
        await assert.rejects(
          preferencesController._handleWatchAssetERC20(
            { address, symbol: 'USDT', decimals: 6 },
            ORIGIN,
          ),
          /does not match the symbol/u,
        );
      });

      it("uses the contract's values and saves decimals as a number", async function () {
        useContract({ symbol: 'USDC', decimals: 6 });
        const { suggestion: suggested } = await startSuggestion({
          address,
          symbol: 'usdc',
          decimals: '6',
        });
        assert.equal(suggested.symbol, 'USDC');
        assert.strictEqual(suggested.decimals, 6);
      });

      it('falls back to the request when the contract returns nothing', async function () {
        useContract({});
        const { suggestion: suggested } = await startSuggestion({
          address,
          symbol: 'ABC',
          decimals: 8,
        });
        assert.equal(suggested.symbol, 'ABC');
        assert.strictEqual(suggested.decimals, 8);
      });
    });
  });

  describe('the choice of networks', function () {
    const state = () => {
      const { useBuiltInNetworks, updatePhishingList, use4ByteResolution } =
        preferencesController.store.getState();
      return { useBuiltInNetworks, updatePhishingList, use4ByteResolution };
    };

    it('is open in a new wallet and made in one that was set up before', function () {
      assert.equal(state().useBuiltInNetworks, null);
      const { store } = new PreferencesController({
        initState: { completedOnboarding: true },
        network,
        provider: {},
      });
      assert.equal(store.getState().useBuiltInNetworks, true);
    });

    it('sets the services too, in one update', function () {
      const updates = [];
      preferencesController.store.subscribe(() => updates.push(state()));
      preferencesController.chooseNetworks(false);
      preferencesController.chooseNetworks(true);
      assert.deepEqual(
        updates,
        [false, true].map((value) => ({
          useBuiltInNetworks: value,
          updatePhishingList: value,
          use4ByteResolution: value,
        })),
      );
    });
  });

  describe('quantum settings of custom networks', function () {
    const URL_A = 'http://192.168.1.5:8545';
    const quantum = { proofGas: '30000' };
    const list = () => preferencesController.getFrequentRpcListDetail();
    const add = (url, chainId = '0x539', postQuantum = quantum) =>
      preferencesController.addToFrequentRpcList(
        url,
        chainId,
        'ETH',
        'Mine',
        {},
        postQuantum,
      );
    const migrate = () =>
      preferencesController.setPostQuantumAccount('0x539', '0xabc', {
        keyHash: `0x${'ab'.repeat(32)}`,
        signatures: 1,
        template: ACCOUNT_TEMPLATE_ADDRESS,
        migratedAt: 1,
      });

    it('are validated and saved with the network', function () {
      add(URL_A);
      assert.equal(list()[0].postQuantum.proofGas, 30000);
      assert.throws(() => add(URL_A, '0x1'), /public network/u);
      assert.throws(
        () => add(URL_A, '0x539', { proofGas: 'x' }),
        /Invalid quantum settings/u,
      );
      assert.equal(list().length, 1);
    });

    it('are kept by an edit that does not mention them, and can be removed', async function () {
      add(URL_A);
      await preferencesController.updateRpc({
        rpcUrl: URL_A,
        chainId: '0x539',
        nickname: 'Renamed',
      });
      assert.equal(list()[0].nickname, 'Renamed');
      assert.equal(list()[0].postQuantum.proofGas, 30000);
      await preferencesController.updateRpc({
        rpcUrl: URL_A,
        chainId: '0x539',
        postQuantum: null,
      });
      assert.equal(Object.hasOwn(list()[0], 'postQuantum'), false);
    });

    it('are kept when a site adds the same network again', function () {
      add(URL_A);
      preferencesController.addToFrequentRpcList(URL_A, '1337', 'ETH', 'Site');
      assert.equal(list().length, 1);
      assert.equal(list()[0].nickname, 'Site');
      assert.equal(list()[0].postQuantum.proofGas, 30000);
      preferencesController.addToFrequentRpcList(URL_A, '0x1', 'ETH', 'Site');
      assert.equal(Object.hasOwn(list()[0], 'postQuantum'), false);
    });

    it('cannot change once an account has migrated with them', function () {
      add(URL_A);
      migrate();
      const locked = /An account has migrated/u;
      const update = (details) => () =>
        preferencesController.updateRpc({
          rpcUrl: URL_A,
          chainId: '0x539',
          ...details,
        });
      assert.throws(
        () => preferencesController.removeFromFrequentRpcList(URL_A),
        locked,
      );
      assert.throws(update({ postQuantum: null }), locked);
      assert.throws(update({ postQuantum: { proofGas: 40000 } }), locked);
      assert.throws(update({ chainId: '0x53a' }), locked);
      assert.equal(list().length, 1);
      assert.equal(list()[0].postQuantum.proofGas, 30000);
      assert.equal(list()[0].chainId, '0x539');

      // The node may move to another URL.
      add('http://192.168.1.6:8545');
      preferencesController.removeFromFrequentRpcList(URL_A);
      assert.equal(list().length, 1);
    });
  });

  describe('#updateRpc', function () {
    it('should update the rpcDetails properly', function () {
      preferencesController.store.updateState({
        frequentRpcListDetail: [{}, { rpcUrl: 'test' }, {}],
      });
      preferencesController.updateRpc({ rpcUrl: 'test', chainId: '1' });
      preferencesController.updateRpc({ rpcUrl: 'test/1', chainId: '1' });
      preferencesController.updateRpc({ rpcUrl: 'test/2', chainId: '1' });
      preferencesController.updateRpc({ rpcUrl: 'test/3', chainId: '1' });
      const list = preferencesController.getFrequentRpcListDetail();
      assert.deepEqual(list[1], { rpcUrl: 'test', chainId: '1' });
    });
  });

  describe('on updateFrequentRpcList', function () {
    it('should add custom RPC url to state', function () {
      preferencesController.addToFrequentRpcList('rpc_url', '1');
      assert.deepEqual(
        preferencesController.store.getState().frequentRpcListDetail,
        [
          {
            rpcUrl: 'rpc_url',
            chainId: '1',
            ticker: 'ETH',
            nickname: '',
            rpcPrefs: {},
          },
        ],
      );
      preferencesController.addToFrequentRpcList('rpc_url', '1');
      assert.deepEqual(
        preferencesController.store.getState().frequentRpcListDetail,
        [
          {
            rpcUrl: 'rpc_url',
            chainId: '1',
            ticker: 'ETH',
            nickname: '',
            rpcPrefs: {},
          },
        ],
      );
    });

    it('saves http://localhost:8545 like any other custom network', function () {
      preferencesController.addToFrequentRpcList(
        'http://localhost:8545',
        '0x539',
        'ETH',
        'Local node',
      );
      assert.deepEqual(
        preferencesController.store.getState().frequentRpcListDetail,
        [
          {
            rpcUrl: 'http://localhost:8545',
            chainId: '0x539',
            ticker: 'ETH',
            nickname: 'Local node',
            rpcPrefs: {},
          },
        ],
      );
      assert.throws(
        () =>
          preferencesController.addToFrequentRpcList('http://localhost:8545'),
        /needs a valid chain ID/u,
      );
    });

    it('refuses a custom RPC without a valid chain ID', function () {
      const controller = preferencesController;
      controller.addToFrequentRpcList('rpc_url', '0x89');
      for (const chainId of [undefined, '', '1abc', '0']) {
        assert.throws(
          () => controller.addToFrequentRpcList('rpc_url', chainId),
          /needs a valid chain ID/u,
        );
        assert.throws(
          () => controller.updateRpc({ rpcUrl: 'rpc_url', chainId }),
          /needs a valid chain ID/u,
        );
      }
      // The saved entry is left as it was.
      assert.deepEqual(
        preferencesController.store
          .getState()
          .frequentRpcListDetail.map(({ rpcUrl, chainId }) => ({
            rpcUrl,
            chainId,
          })),
        [{ rpcUrl: 'rpc_url', chainId: '0x89' }],
      );
    });

    it('should remove custom RPC url from state', function () {
      preferencesController.addToFrequentRpcList('rpc_url', '1');
      assert.deepEqual(
        preferencesController.store.getState().frequentRpcListDetail,
        [
          {
            rpcUrl: 'rpc_url',
            chainId: '1',
            ticker: 'ETH',
            nickname: '',
            rpcPrefs: {},
          },
        ],
      );
      preferencesController.removeFromFrequentRpcList('other_rpc_url');
      preferencesController.removeFromFrequentRpcList('rpc_url');
      assert.deepEqual(
        preferencesController.store.getState().frequentRpcListDetail,
        [],
      );
    });
  });

  describe('setUpdatePhishingList', function () {
    it('downloads phishing list updates unless turned off', function () {
      assert.equal(
        preferencesController.store.getState().updatePhishingList,
        true,
      );
      preferencesController.setUpdatePhishingList(false);
      assert.equal(
        preferencesController.store.getState().updatePhishingList,
        false,
      );
    });
  });

  describe('setUsePhishDetect', function () {
    it('should set the usePhishDetect property in state', function () {
      assert.equal(preferencesController.store.getState().usePhishDetect, true);
      preferencesController.setUsePhishDetect(false);
      assert.equal(
        preferencesController.store.getState().usePhishDetect,
        false,
      );
    });
  });
});
