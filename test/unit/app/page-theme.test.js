import { strict as assert } from 'assert';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const walletState = (theme) => ({
  PreferencesController: { preferences: { theme } },
});

function loadPageTheme(get) {
  let onChanged;
  const extension = {
    storage: {
      local: { get },
      onChanged: { addListener: (listener) => (onChanged = listener) },
    },
  };
  const { followWalletTheme } = proxyquire(
    '../../../app/scripts/lib/page-theme',
    {
      './extension-api': {
        __esModule: true,
        default: extension,
        '@noCallThru': true,
      },
      './local-store': proxyquire('../../../app/scripts/lib/local-store', {
        './extension-api': {
          __esModule: true,
          default: extension,
          '@noCallThru': true,
        },
      }),
    },
  );
  return {
    followWalletTheme,
    change: (...args) => onChanged(...args),
  };
}

describe('Page theme', function () {
  const appliedTheme = () => document.documentElement.dataset.theme;

  afterEach(function () {
    delete document.documentElement.dataset.theme;
  });

  it('applies the saved theme and follows changes to it', async function () {
    const { followWalletTheme, change } = loadPageTheme(
      sinon.stub().resolves({ data: walletState('dark') }),
    );
    await followWalletTheme();
    assert.equal(appliedTheme(), 'dark');
    change({ data: { newValue: walletState('light') } }, 'local');
    assert.equal(appliedTheme(), 'light');
    change({ other: { newValue: {} } }, 'local');
    change({ data: { newValue: walletState('dark') } }, 'session');
    assert.equal(appliedTheme(), 'light');
  });

  it('uses the system theme when the saved one cannot be read', async function () {
    const { followWalletTheme } = loadPageTheme(
      sinon.stub().rejects(new Error('No storage')),
    );
    await assert.rejects(followWalletTheme(), /No storage/u);
    assert.equal(appliedTheme(), 'light');
  });
});
