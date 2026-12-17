import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import SecurityTab from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';

describe('Security Tab', function () {
  let props;

  beforeEach(function () {
    props = {
      revealSeedConfirmation: sinon.spy(),
      showClearApprovalModal: sinon.spy(),
      displayWarning: sinon.spy(),
      navigate: sinon.spy(),
      privacyMode: true,
      warning: '',
      setUsePhishDetect: sinon.spy(),
      usePhishDetect: true,
      setUpdatePhishingList: sinon.spy(),
      updatePhishingList: true,
      setUse4ByteResolution: sinon.spy(),
      use4ByteResolution: true,
      setRejectRequestsOnClose: sinon.spy(),
      rejectRequestsOnClose: true,
      setUseNftDetection: sinon.spy(),
      useNftDetection: false,
      setDisplayNftMedia: sinon.spy(),
      displayNftMedia: false,
      changePassword: sinon.spy(),
      setUseHegotaPostQuantum: sinon.spy(),
      useHegotaPostQuantum: false,
      setUsePostQuantumCanary: sinon.spy(),
      usePostQuantumCanary: false,
    };
  });

  const render = (overrides = {}) =>
    renderWithProvider(
      <SecurityTab.WrappedComponent {...props} {...overrides} />,
      undefined,
      { t: (str) => str },
    );

  const toggleIn = (container, testId) =>
    container.querySelector(`[data-testid="${testId}"] [role="switch"]`);

  it('navigates to reveal seed words page', function () {
    const { container } = render();
    fireEvent.click(container.querySelector('.button.btn-danger.btn--large'));
    assert(props.navigate.calledOnce);
    assert.equal(props.navigate.getCall(0).args[0], '/seed');
  });

  it('turns on the experimental Hegota devnet and post-quantum accounts', function () {
    const { container } = render();
    fireEvent.click(toggleIn(container, 'hegota-post-quantum-toggle'));
    assert(props.setUseHegotaPostQuantum.calledOnceWithExactly(true));
  });

  it('shows the canary toggle only with post-quantum accounts on', function () {
    const { container } = render();
    assert.equal(toggleIn(container, 'post-quantum-canary-toggle'), null);

    const { container: enabled } = render({ useHegotaPostQuantum: true });
    fireEvent.click(toggleIn(enabled, 'post-quantum-canary-toggle'));
    assert(props.setUsePostQuantumCanary.calledOnceWithExactly(true));
  });

  it('toggles phishing detection', function () {
    const { getAllByRole } = render();
    fireEvent.click(getAllByRole('switch')[0]);
    assert(props.setUsePhishDetect.calledOnce);
  });

  it('turns off phishing list updates, offering them only with phishing detection', function () {
    const { container } = render();
    fireEvent.click(toggleIn(container, 'phishing-list-updates-toggle'));
    assert(props.setUpdatePhishingList.calledOnceWithExactly(false));

    const { container: detectionOff } = render({ usePhishDetect: false });
    assert.equal(
      detectionOff.querySelector(
        '[data-testid="phishing-list-updates-toggle"]',
      ),
      null,
    );
  });

  it('turns off contract method lookups at 4byte.directory', function () {
    const { getAllByRole } = render();
    fireEvent.click(getAllByRole('switch')[2]);
    assert(props.setUse4ByteResolution.calledOnceWithExactly(false));
  });

  it('stops closing the approval window from refusing its requests', function () {
    const { container } = render();
    fireEvent.click(toggleIn(container, 'reject-on-close-toggle'));
    assert(props.setRejectRequestsOnClose.calledOnceWithExactly(false));
  });

  it('turns on NFT detection, and offers NFT images only once it is on', function () {
    const { container } = render();
    assert.equal(
      container.querySelector('[data-testid="nft-media-toggle"]'),
      null,
    );
    fireEvent.click(toggleIn(container, 'nft-detection-toggle'));
    assert(props.setUseNftDetection.calledOnceWithExactly(true));

    const { container: enabled } = render({ useNftDetection: true });
    fireEvent.click(toggleIn(enabled, 'nft-media-toggle'));
    assert(props.setDisplayNftMedia.calledOnceWithExactly(true));
  });
});
