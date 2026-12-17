import PropTypes from 'prop-types';
import React, { Component, createRef } from 'react';
import { CSSTransition, TransitionGroup } from 'react-transition-group';

import CustomizeGas from '../gas-customization/gas-modal-page-container';

export default class Sidebar extends Component {
  static propTypes = {
    sidebarOpen: PropTypes.bool,
    hideSidebar: PropTypes.func,
    transitionName: PropTypes.string,
    type: PropTypes.string,
    sidebarProps: PropTypes.object,
  };

  contentRef = createRef();

  renderOverlay() {
    return (
      <div
        className="sidebar-overlay"
        onClick={() => this.props.hideSidebar()}
      />
    );
  }

  renderSidebarContent() {
    const { type, sidebarProps = {} } = this.props;
    const { transaction = {} } = sidebarProps;
    switch (type) {
      case 'customize-gas':
        return <CustomizeGas transaction={transaction} />;
      default:
        return null;
    }
  }

  render() {
    const { transitionName, sidebarOpen } = this.props;
    const content = sidebarOpen ? this.renderSidebarContent() : null;

    return (
      <div>
        <TransitionGroup>
          {content && (
            <CSSTransition
              key="sidebar"
              nodeRef={this.contentRef}
              classNames={transitionName}
              timeout={{ enter: 300, exit: 200 }}
            >
              <div ref={this.contentRef} className="sidebar-left">
                {content}
              </div>
            </CSSTransition>
          )}
        </TransitionGroup>
        {sidebarOpen ? this.renderOverlay() : null}
      </div>
    );
  }
}
