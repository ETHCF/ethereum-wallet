const { createCustomCommon, Hardfork, Mainnet } = require('@ethereumjs/common');
const { RLP } = require('@ethereumjs/rlp');
const { createLegacyTx } = require('@ethereumjs/tx');
const { bytesToHex } = require('@ethereumjs/util');
const { hdkey } = require('@ethereumjs/wallet');
const {
  CryptoCoinInfo,
  CryptoHDKey,
  CryptoKeypath,
  PathComponent,
} = require('@keystonehq/bc-ur-registry');
const {
  DataType,
  ETHSignature,
  EthSignRequest,
} = require('@keystonehq/bc-ur-registry-eth');
const {
  personalSign,
  recoverPersonalSignature,
} = require('@metamask/eth-sig-util');
const { UREncoder, URDecoder } = require('@ngraveio/bc-ur');
const { strict: assert } = require('assert');
const jsQR = require('jsqr');
const qrCode = require('qrcode-generator');
const { By, Key } = require('selenium-webdriver');

const { withFixtures } = require('../helpers');

const FINGERPRINT = Buffer.from('12345678', 'hex');
const PIXELS = 4;
const root = hdkey.EthereumHDKey.fromMasterSeed(Buffer.alloc(32, 1));
const firstWallet = root.derivePath("m/44'/60'/0'/0/0").getWallet();

const component = (index, hardened) => new PathComponent({ index, hardened });

function pairingMessage() {
  const node = root.derivePath("m/44'/60'/0'")._hdkey;
  return new CryptoHDKey({
    isMaster: false,
    isPrivateKey: false,
    key: Buffer.from(node.publicKey),
    chainCode: Buffer.from(node.chainCode),
    useInfo: new CryptoCoinInfo(60, 0),
    origin: new CryptoKeypath(
      [44, 60, 0].map((index) => component(index, true)),
      FINGERPRINT,
    ),
    children: new CryptoKeypath([
      component(0, false),
      component(undefined, false),
    ]),
    parentFingerprint: FINGERPRINT,
    name: 'Keystone',
  });
}

// Gives the page a camera whose picture the test draws.
async function installCamera(driver) {
  await driver.driver.executeScript(`
    const canvas = document.createElement('canvas');
    canvas.id = 'test-camera';
    canvas.width = 1280;
    canvas.height = 720;
    document.body.appendChild(canvas);
    canvas.getContext('2d').fillRect(0, 0, 1280, 720);
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream();
  `);
}

// Holds the device's animated QR codes in front of the camera until read.
async function holdUpToCamera(driver, message, isDone) {
  const encoder = new UREncoder(message.toUR(), 100);
  for (let i = 0; i < 100; i++) {
    const code = qrCode(0, 'L');
    code.addData(encoder.nextPart().toUpperCase(), 'Alphanumeric');
    code.make();
    const size = code.getModuleCount();
    const rows = Array.from({ length: size }, (_, row) =>
      Array.from({ length: size }, (__, column) =>
        code.isDark(row, column) ? '1' : '0',
      ).join(''),
    );
    const shown = await driver.driver
      .executeScript(
        `
      const canvas = document.getElementById('test-camera');
      if (!canvas) return false;
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, 1280, 720);
      context.fillStyle = '#000';
      const module = Math.floor(600 / arguments[0].length);
      arguments[0].forEach((row, y) => [...row].forEach((dark, x) => {
        if (dark === '1') context.fillRect(340 + x * module, 60 + y * module, module, module);
      }));
      return true;
    `,
        rows,
      )
      // The tab closes once a signature is read.
      .catch(() => false);
    await driver.delay(200);
    if (!shown || (await isDone())) {
      return;
    }
  }
  throw new Error('The page did not read the QR codes');
}

// Reads the request as the device's camera would.
async function readShownRequest(driver) {
  const decoder = new URDecoder();
  for (let i = 0; i < 100 && !decoder.isComplete(); i++) {
    const modules = await driver.driver.executeScript(`
      const canvas = document.getElementById('keystone-code');
      const { data, width } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      const rows = [];
      for (let y = 2; y < width; y += ${PIXELS}) {
        let row = '';
        for (let x = 2; x < width; x += ${PIXELS}) row += data[(y * width + x) * 4] ? '0' : '1';
        rows.push(row);
      }
      return rows;
    `);
    const size = modules.length * PIXELS;
    const image = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (modules[Math.floor(y / PIXELS)][Math.floor(x / PIXELS)] === '1') {
          image.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
        }
      }
    }
    const code = jsQR(image, size, size);
    assert.ok(code, 'the page must show a readable QR code');
    decoder.receivePart(code.data);
    await driver.delay(50);
  }
  const { type, cbor } = decoder.resultUR();
  assert.equal(type, 'eth-sign-request');
  return EthSignRequest.fromCBOR(cbor);
}

function signMessage(request) {
  const signature = personalSign({
    privateKey: Buffer.from(firstWallet.getPrivateKey()),
    data: request.getSignData(),
  });
  return new ETHSignature(
    Buffer.from(signature.slice(2), 'hex'),
    request.getRequestId(),
  );
}

function signTransaction(request) {
  const chainId = request.getChainId();
  // The legacy signing payload: the fields, then chain ID, 0, 0.
  const [nonce, gasPrice, gasLimit, to, value, data] = RLP.decode(
    request.getSignData(),
  );
  const { r, s, v } = createLegacyTx(
    { nonce, gasPrice, gasLimit, to, value, data },
    {
      common: createCustomCommon({ chainId }, Mainnet, {
        hardfork: Hardfork.Berlin,
      }),
    },
  ).sign(firstWallet.getPrivateKey());
  const hex = (number, length) => number.toString(16).padStart(length, '0');
  return new ETHSignature(
    Buffer.from(hex(r, 64) + hex(s, 64) + hex(v, 4), 'hex'),
    request.getRequestId(),
  );
}

describe('Keystone', function () {
  it('pairs, imports an account, sends a transaction and signs a message with QR codes', async function () {
    if (process.env.SELENIUM_BROWSER !== 'chrome') {
      this.skip();
    }
    const chainOptions = {
      accounts: [
        {
          secretKey: bytesToHex(firstWallet.getPrivateKey()),
          balance: 25000000000000000000,
        },
      ],
    };
    await withFixtures(
      { fixtures: 'imported-account', chainOptions, title: this.test.title },
      async ({ driver }) => {
        const password = await driver.findElement(By.id('password'));
        await password.sendKeys('correct horse battery staple', Key.ENTER);
        await driver.findElement(By.css('.selected-account__name'));
        const walletWindow = await driver.driver.getWindowHandle();
        const hardwareWindow = async () => {
          let found;
          await driver.wait(async () => {
            const handles = await driver.getAllWindowHandles();
            found = handles.find((handle) => handle !== walletWindow);
            return Boolean(found);
          });
          await driver.switchToWindow(found);
          await driver.findVisibleElement(By.id('keystone-request'));
        };
        const requestClosed = async () =>
          !(await driver.driver.executeScript(
            `return !document.getElementById('keystone-request').hidden`,
          ));

        // Pair
        await driver.driver.get(
          `${driver.extensionUrl}/home.html#new-account/connect`,
        );
        await driver.clickElement(
          By.xpath(`//button[*[@aria-label='Keystone']]`),
        );
        await driver.clickElement(By.css('.hw-connect__connect-btn'));
        await hardwareWindow();
        assert.equal(
          await driver.driver.executeScript('return document.visibilityState'),
          'visible',
        );
        await installCamera(driver);
        await driver.clickElement(By.id('keystone-scan'));
        await holdUpToCamera(driver, pairingMessage(), requestClosed);

        // Import the first account
        await driver.switchToWindow(walletWindow);
        const address = await driver.findElement(
          By.css('.hw-account-list__item__address'),
        );
        assert.equal(
          (await address.getText()).toLowerCase(),
          firstWallet.getAddressString(),
        );
        await driver.clickElement(By.css('label[for="address-0"]'));
        await driver.clickElement(
          By.css('.new-external-account-form__button.unlock'),
        );
        await driver.wait(
          async () => (await driver.getAllWindowHandles()).length === 1,
        );

        // Send
        await driver.clickElement(By.css('[data-testid="eth-overview-send"]'));
        const recipient = await driver.findElement(
          By.css('[data-testid="ens-input"]'),
        );
        await recipient.sendKeys('0x985c30949c92df7a0bd42e0f3e3d539ece98db24');
        const amount = await driver.findElement(By.css('.unit-input__input'));
        await amount.sendKeys('1');
        await driver.clickElement(
          By.css('[data-testid="page-container-footer-next"]'),
        );
        await driver.findElement(
          By.css('.confirm-page-container-content__details'),
        );
        await driver.clickElement(
          By.css('[data-testid="page-container-footer-next"]'),
        );
        await hardwareWindow();
        await installCamera(driver);
        const request = await readShownRequest(driver);
        assert.equal(request.getDataType(), DataType.transaction);
        assert.equal(request.getDerivationPath(), "44'/60'/0'/0/0");
        assert.equal(request.getChainId(), 1337);
        const signature = signTransaction(request);
        await driver.clickElement(By.id('keystone-scan'));
        await holdUpToCamera(
          driver,
          signature,
          async () => (await driver.getAllWindowHandles()).length === 1,
        );

        // The chain accepts it
        await driver.switchToWindow(walletWindow);
        await driver.clickElement(By.css('[data-testid="home__activity-tab"]'));
        await driver.findElement(
          By.css(
            '.transaction-list__completed-transactions .transaction-list-item',
          ),
        );
        await driver.assertElementNotPresent(
          By.css('.transaction-status--failed'),
        );

        // Sign a message written in the wallet
        await driver.clickElement(
          By.css('[data-testid="account-options-menu-button"]'),
        );
        await driver.clickElement(
          By.css('[data-testid="account-options-menu__sign-message"]'),
        );
        const message = 'I control this account ✓';
        const input = await driver.findElement(
          By.css('[data-testid="sign-message-input"]'),
        );
        await input.sendKeys(message);
        await driver.clickElement(
          By.css('[data-testid="sign-message-submit"]'),
        );
        await hardwareWindow();
        await installCamera(driver);
        // The request can be shown again after starting the camera too early
        await driver.clickElement(By.id('keystone-scan'));
        await driver.clickElement(By.id('keystone-show-code'));
        await driver.findVisibleElement(By.id('keystone-code'));
        const messageRequest = await readShownRequest(driver);
        assert.equal(messageRequest.getDataType(), DataType.personalMessage);
        assert.equal(messageRequest.getSignData().toString('utf8'), message);
        await driver.clickElement(By.id('keystone-scan'));
        await holdUpToCamera(
          driver,
          signMessage(messageRequest),
          async () => (await driver.getAllWindowHandles()).length === 1,
        );
        await driver.switchToWindow(walletWindow);
        const shownSignature = await driver.findElement(
          By.css('[data-testid="sign-message-signature"]'),
        );
        assert.equal(
          recoverPersonalSignature({
            data: `0x${Buffer.from(message, 'utf8').toString('hex')}`,
            signature: await shownSignature.getText(),
          }),
          firstWallet.getAddressString(),
        );
      },
    );
  });
});
