import PropTypes from 'prop-types';
import React, { Component } from 'react';
import { connect } from 'react-redux';

import { I18nContext } from '../../../../contexts/i18n';
import * as actions from '../../../../store/actions';
import Button from '../../../ui/button';
import Identicon from '../../../ui/identicon';

function mapStateToProps(state) {
  return {
    token: state.appState.modal.modalState.props.token,
    assetImages: state.ecfWallet.assetImages,
  };
}

function mapDispatchToProps(dispatch) {
  return {
    hideModal: () => dispatch(actions.hideModal()),
    hideToken: (address) => {
      return dispatch(actions.removeToken(address)).then(() => {
        dispatch(actions.hideModal());
        return undefined;
      });
    },
  };
}

class HideTokenConfirmationModal extends Component {
  static contextType = I18nContext;

  static propTypes = {
    hideToken: PropTypes.func.isRequired,
    hideModal: PropTypes.func.isRequired,
    assetImages: PropTypes.object.isRequired,
    token: PropTypes.shape({
      symbol: PropTypes.string,
      address: PropTypes.string,
    }),
  };

  state = {};

  render() {
    const { token, hideToken, hideModal, assetImages } = this.props;
    const { symbol, address } = token;
    const image = assetImages[address];

    return (
      <div className="hide-token-confirmation">
        <div className="hide-token-confirmation__container">
          <div className="hide-token-confirmation__title">
            {this.context('hideTokenPrompt')}
          </div>
          <Identicon
            className="hide-token-confirmation__identicon"
            diameter={45}
            address={address}
            image={image}
          />
          <div className="hide-token-confirmation__symbol">{symbol}</div>
          <div className="hide-token-confirmation__copy">
            {this.context('readdToken')}
          </div>
          <div className="hide-token-confirmation__buttons">
            <Button
              type="default"
              className="hide-token-confirmation__button"
              data-testid="hide-token-confirmation__cancel"
              onClick={() => hideModal()}
            >
              {this.context('cancel')}
            </Button>
            <Button
              type="secondary"
              className="hide-token-confirmation__button"
              data-testid="hide-token-confirmation__hide"
              onClick={() => hideToken(address)}
            >
              {this.context('hide')}
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

export default connect(
  mapStateToProps,
  mapDispatchToProps,
)(HideTokenConfirmationModal);
