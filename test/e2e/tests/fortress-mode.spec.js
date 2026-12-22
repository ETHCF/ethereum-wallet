const { strict: assert } = require('assert');
const { By, Key } = require('selenium-webdriver');

const enLocaleMessages = require('../../../app/_locales/en/messages.json');
const Anvil = require('../../anvil');
const { regularDelayMs } = require('../helpers');
const { buildWebDriver } = require('../webdriver');

const PASSWORD = 'correct horse battery staple';
const NODE_URL = 'http://127.0.0.1:8545';

const byTestId = (id) => By.css(`[data-testid="${id}"]`);
const byText = (tag, text) => By.xpath(`//${tag}[contains(text(), "${text}")]`);

describe('Fortress mode', function () {
  const chainServer = new Anvil();
  let driver;

  this.timeout(0);
  this.bail(true);

  before(async function () {
    await chainServer.start();
    ({ driver } = await buildWebDriver());
  });

  afterEach(async function () {
    if (this.currentTest.state === 'failed') {
      await driver.verboseReportOnFailure(this.currentTest.title);
    }
  });

  after(async function () {
    await chainServer.quit();
    await driver.quit();
  });

  async function enterUrl(url) {
    const input = await driver.findElement(By.id('network-setup-rpc-url'));
    await input.sendKeys(Key.chord(Key.CONTROL, 'a'), url);
    await driver.clickElement(By.css('.network-setup__connect-button'));
  }

  async function networkNames() {
    await driver.clickElement(By.css('.network-component'));
    await driver.findElement(By.css('.network-dropdown-title'));
    const items = await driver.findElements(By.css('.network-name-item'));
    const names = await Promise.all(items.map((item) => item.getText()));
    await driver.clickElement(By.css('.network-component'));
    await driver.delay(regularDelayMs);
    return names;
  }

  it('recommends the built-in networks', async function () {
    await driver.clickElement(
      byText('button', enLocaleMessages.getStarted.message),
    );
    await driver.findElement(byText('span', '(recommended)'));
    await driver.clickElement(byTestId('network-setup-fortress'));
    const button = await driver.findElement(byTestId('network-setup-continue'));
    assert.equal(await button.isEnabled(), false);
  });

  it('reports a node it cannot reach', async function () {
    await enterUrl('http://127.0.0.1:1');
    const error = await driver.findElement(byTestId('network-setup-error'));
    assert.equal(
      await error.getText(),
      enLocaleMessages.rpcProbeUnreachable.message,
    );
  });

  it('shows what the node serves', async function () {
    await enterUrl(NODE_URL);
    const node = await driver.findElement(byTestId('network-setup-node'));
    const text = await node.getText();
    assert.match(text, /1337 \(0x539\)/u);
    assert.match(text, /anvil/iu);
  });

  it('takes quantum settings and completes setup', async function () {
    await driver.clickElement(byTestId('post-quantum-network'));
    const gas = await driver.findElement(By.id('post-quantum-proofGas'));
    assert.equal(await gas.getAttribute('value'), '21300');
    await gas.sendKeys(Key.chord(Key.CONTROL, 'a'), '30000');
    await driver.clickElement(byTestId('network-setup-continue'));

    await driver.clickElement(byText('button', 'Create a Wallet'));
    await (
      await driver.findElement(By.id('create-password'))
    ).sendKeys(PASSWORD);
    await (
      await driver.findElement(By.id('confirm-password'))
    ).sendKeys(PASSWORD);
    await driver.clickElement(By.css('.first-time-flow__checkbox'));
    await driver.clickElement(By.css('.first-time-flow__form button'));
    await driver.clickElement(
      byText('button', enLocaleMessages.remindMeLater.message),
    );
    await driver.findElement(By.css('.selected-account__name'));
  });

  it('lists only the user’s network', async function () {
    assert.deepEqual(await networkNames(), ['Local network', 'Custom RPC']);
  });

  it('keeps the quantum settings, and turns the built-in networks back on', async function () {
    await driver.navigate('home');
    await driver.driver.get(
      `${driver.extensionUrl}/home.html#settings/networks`,
    );
    const gas = await driver.findElement(By.id('post-quantum-proofGas'));
    assert.equal(await gas.getAttribute('value'), '30000');

    await driver.clickElement(
      By.css('[data-testid="built-in-networks-toggle"] [role="switch"]'),
    );
    await driver.findElement(byText('div', 'Ethereum Mainnet'));
    const names = await networkNames();
    assert.ok(names.includes('Ethereum Mainnet'));
    assert.ok(names.includes('Local network'));
  });
});
