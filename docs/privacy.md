# Telemetry

This build does not collect MetaMetrics usage events or send Sentry crash reports.
The event collectors, tracking RPC method, reporting SDKs, analytics consent UI,
reporting configuration, and Sentry release uploads have been removed.

Fresh wallets do not create telemetry identifiers, event counters, or consent
preferences. Historical wallet upgrade migrations have been removed.
Errors remain available locally in the browser console and error screen.

Price feeds have been removed. The wallet makes no call to CryptoCompare or
CoinGecko, and shows no fiat conversion. The Etherscan lookup that fetched
incoming transactions for an account has been removed as well; the transaction
list is built from what the wallet itself has seen. Mobile sync and its PubNub
transport are gone.

Wallet functionality still uses network services. The in-app privacy policy
(`ui/app/helpers/constants/privacy-policy.js`) is the full list; in short:

- the selected network's RPC endpoint, described below;
- jsDelivr, for the eth-phishing-detect list. The list is saved in
  `storage.local` and checked for changes about once an hour with an ETag, and
  only downloaded again when it has changed. Nothing is downloaded while
  phishing detection or Settings > Security & Privacy > Update Phishing List is
  off. The sites you visit are checked on the device and are never sent;
- 4byte.directory, for the names of contract functions the wallet does not
  recognize (can be turned off in Settings > Security & Privacy);
- MetaMask's NFT API (`nft.api.cx.metamask.io`), only if NFT detection is
  turned on, and the hosts of NFT images only if Show NFT Images is on;
- the dweb.link IPFS gateway and app.ens.domains, for ENS websites;
- Trezor Connect (`connect.trezor.io`) for Trezor devices. Ledger devices are
  reached directly over WebHID, and Keystone devices with QR codes or over
  WebUSB. Camera images are decoded in the wallet and never stored or sent.

A new wallet contacts none of these until the user chooses, during setup,
between the built-in networks and **fortress mode**. Fortress mode starts on an
RPC endpoint the user enters, and turns off the built-in networks, phishing list
updates and 4byte.directory lookups. Each can be turned back on: the networks in
Settings > Networks, the others in Settings > Security & Privacy. ENS websites
and Trezor devices still contact their services when the user starts them.

ENS websites open only when you type `eth`, then a .eth name, in the address
bar; the wallet does not watch page loads and does not request the
`webRequest` permission.
Resolving an offchain ENS name you type as a send recipient (ENSIP-10
wildcard names that use EIP-3668 CCIP-read, such as `cb.id` subnames) contacts
the gateway the name's resolver contract specifies. Only https gateways are
used, without cookies or a referrer, with a timeout and a size limit, and at
most three per lookup; the gateway sees your IP address and the name. Names
shown next to addresses (reverse resolution) never contact a gateway.
The built-in Ethereum mainnet connection uses
[PublicNode](https://ethereum.publicnode.com/), and falls back to dRPC, 1RPC and
Blast when it cannot be reached, so an outage at one host does not take the
wallet offline. Any of these sees the requests the wallet makes. You can select
your own RPC endpoint in Settings > Networks.

The Firefox manifest declares `financialAndPaymentInfo` for wallet addresses,
balance queries, transaction simulations, and broadcasts sent to RPC endpoints
and hardware-wallet integrations. It also declares `browsingActivity` for ENS
website lookups and site-provided icon requests, which can disclose domains or
page-specific URLs to their hosts. These are required disclosures for wallet
functionality, not analytics. Firefox 140 or newer (142 on Android) presents the
consent at installation using its [built-in data consent system](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/).
The Firefox build also requests the `dns` permission. Before the wallet fetches
a site icon, an NFT image or an offchain ENS gateway, it resolves the host with
the system resolver and refuses one that points at this computer or the local
network. Chrome has no such API, so there only the hostname itself is checked.

Before you confirm a transaction, the wallet asks the selected RPC endpoint to
simulate it with the standard `eth_simulateV1` method, and reads the symbol and
decimals of the tokens it moves with `eth_call`, to show an estimate of your
balance changes. The endpoint therefore sees a transaction you are about to
confirm even if you reject it. No third-party simulation service is used; if
the endpoint does not support `eth_simulateV1`, no preview is shown. The preview
is display-only and never changes what is signed.

To verify the removal and wallet flows:

```sh
yarn test:unit
yarn lint
yarn build:test
yarn test:e2e:mv3:chrome
```

Browser tests cover settings, direct create/import onboarding, signing,
transactions, and service-worker recovery.
