import classnames from 'classnames';
import PropTypes from 'prop-types';
import React, { useCallback } from 'react';

const Dropdown = ({
  className,
  disabled = false,
  onChange,
  options,
  selectedOption = null,
  style,
  title,
}) => {
  const _onChange = useCallback(
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      onChange(event.target.value);
    },
    [onChange],
  );

  return (
    <select
      className={classnames('dropdown', className)}
      disabled={disabled}
      title={title}
      onChange={_onChange}
      style={style}
      value={selectedOption}
    >
      {options.map((option) => {
        return (
          <option key={option.value} value={option.value}>
            {option.name || option.value}
          </option>
        );
      })}
    </select>
  );
};

Dropdown.propTypes = {
  className: PropTypes.string,
  disabled: PropTypes.bool,
  title: PropTypes.string,
  onChange: PropTypes.func.isRequired,
  options: PropTypes.arrayOf(
    PropTypes.exact({
      name: PropTypes.string,
      value: PropTypes.string.isRequired,
    }),
  ).isRequired,
  selectedOption: PropTypes.string,
  style: PropTypes.object,
};

export default Dropdown;
