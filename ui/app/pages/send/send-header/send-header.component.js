import PropTypes from 'prop-types';
import React, { Component } from 'react';

import PageContainerHeader from '../../../components/ui/page-container/page-container-header';
import { I18nContext } from '../../../contexts/i18n';

export default class SendHeader extends Component {
  static propTypes = {
    clearSend: PropTypes.func,
    navigate: PropTypes.func,
    mostRecentOverviewPage: PropTypes.string,
    titleKey: PropTypes.string,
  };

  static contextType = I18nContext;

  onClose() {
    const { clearSend, navigate, mostRecentOverviewPage } = this.props;
    clearSend();
    navigate(mostRecentOverviewPage);
  }

  render() {
    return (
      <PageContainerHeader
        className="send__header"
        onClose={() => this.onClose()}
        title={this.context(this.props.titleKey)}
        headerCloseText={this.context('cancel')}
      />
    );
  }
}
