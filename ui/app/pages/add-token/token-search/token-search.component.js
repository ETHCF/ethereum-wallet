import contractMap from '@metamask/contract-metadata';
import Fuse from 'fuse.js';
import PropTypes from 'prop-types';
import React, { Component } from 'react';

import TextField from '../../../components/ui/text-field';
import { I18nContext } from '../../../contexts/i18n';

const contractList = Object.entries(contractMap)
  .map(([address, tokenData]) => ({ ...tokenData, address }))
  .filter((tokenData) => Boolean(tokenData.erc20));

const fuse = new Fuse(contractList, {
  shouldSort: true,
  threshold: 0.45,
  location: 0,
  distance: 100,
  minMatchCharLength: 1,
  keys: [
    { name: 'name', weight: 0.5 },
    { name: 'symbol', weight: 0.5 },
  ],
});

export default class TokenSearch extends Component {
  static contextType = I18nContext;

  static defaultProps = {
    error: null,
  };

  static propTypes = {
    onSearch: PropTypes.func,
    error: PropTypes.string,
  };

  state = {
    searchQuery: '',
  };

  handleSearch(searchQuery) {
    this.setState({ searchQuery });
    const fuseSearchResult = fuse.search(searchQuery).map(({ item }) => item);
    const addressSearchResult = contractList.filter((token) => {
      return token.address.toLowerCase() === searchQuery.toLowerCase();
    });
    const results = [...addressSearchResult, ...fuseSearchResult];
    this.props.onSearch({ searchQuery, results });
  }

  renderAdornment() {
    return <img src="images/search.svg" style={{ marginRight: '12px' }} />;
  }

  render() {
    const { error } = this.props;
    const { searchQuery } = this.state;

    return (
      <TextField
        id="search-tokens"
        placeholder={this.context('searchTokens')}
        type="text"
        value={searchQuery}
        onChange={(e) => this.handleSearch(e.target.value)}
        error={error}
        fullWidth
        startAdornment={this.renderAdornment()}
      />
    );
  }
}
