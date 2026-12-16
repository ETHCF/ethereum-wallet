import assert from 'assert';
import { mount } from 'enzyme';
import React from 'react';
import sinon from 'sinon';

import SecurityTab from '..';

describe('Security Tab', function () {
  let wrapper;

  const props = {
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

  beforeEach(function () {
    wrapper = mount(<SecurityTab.WrappedComponent {...props} />, {
      context: {
        t: (str) => str,
      },
    });
  });

  it('navigates to reveal seed words page', function () {
    const seedWords = wrapper.find('.button.btn-danger.btn--large');

    seedWords.simulate('click');
    assert(props.navigate.calledOnce);
    assert.equal(props.navigate.getCall(0).args[0], '/seed');
  });

  it('turns on the experimental Hegota devnet and post-quantum accounts', function () {
    wrapper
      .find('[data-testid="hegota-post-quantum-toggle"] [role="switch"]')
      .simulate('click');
    assert(props.setUseHegotaPostQuantum.calledOnceWithExactly(true));
  });

  it('shows the canary toggle only with post-quantum accounts on', function () {
    const toggle = '[data-testid="post-quantum-canary-toggle"] [role="switch"]';
    assert.equal(wrapper.find(toggle).length, 0);
    wrapper.setProps({ useHegotaPostQuantum: true });
    wrapper.find(toggle).simulate('click');
    assert(props.setUsePostQuantumCanary.calledOnceWithExactly(true));
  });

  it('toggles phishing detection', function () {
    const phishDetect = wrapper.find('[role="switch"]').at(0);
    phishDetect.simulate('click');
    assert(props.setUsePhishDetect.calledOnce);
  });

  it('turns off phishing list updates, offering them only with phishing detection', function () {
    wrapper
      .find('[data-testid="phishing-list-updates-toggle"] [role="switch"]')
      .simulate('click');
    assert(props.setUpdatePhishingList.calledOnceWithExactly(false));

    const detectionOff = mount(
      <SecurityTab.WrappedComponent {...props} usePhishDetect={false} />,
      { context: { t: (str) => str } },
    );
    assert.equal(
      detectionOff.find('[data-testid="phishing-list-updates-toggle"]').length,
      0,
    );
  });

  it('turns off contract method lookups at 4byte.directory', function () {
    wrapper.find('[role="switch"]').at(2).simulate('click');
    assert(props.setUse4ByteResolution.calledOnceWithExactly(false));
  });

  it('stops closing the approval window from refusing its requests', function () {
    wrapper
      .find('[data-testid="reject-on-close-toggle"] [role="switch"]')
      .simulate('click');
    assert(props.setRejectRequestsOnClose.calledOnceWithExactly(false));
  });

  it('turns on NFT detection, and offers NFT images only once it is on', function () {
    assert.equal(wrapper.find('[data-testid="nft-media-toggle"]').length, 0);
    wrapper
      .find('[data-testid="nft-detection-toggle"] [role="switch"]')
      .simulate('click');
    assert(props.setUseNftDetection.calledOnceWithExactly(true));

    const enabled = mount(
      <SecurityTab.WrappedComponent {...props} useNftDetection />,
      { context: { t: (str) => str } },
    );
    enabled
      .find('[data-testid="nft-media-toggle"] [role="switch"]')
      .simulate('click');
    assert(props.setDisplayNftMedia.calledOnceWithExactly(true));
  });
});
