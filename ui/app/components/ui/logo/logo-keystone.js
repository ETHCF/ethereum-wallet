import PropTypes from 'prop-types';
import React from 'react';

const LogoKeystone = ({
  width = '100%',
  color = 'var(--color-text-default)',
  className,
  ariaLabel,
}) => {
  return (
    <svg
      width={width}
      fill={color}
      className={className}
      aria-label={ariaLabel}
      viewBox="0 0 700 130"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M0 10h60L20 95H-10z" transform="translate(10)" />
      <path
        d="M100 120H40L80 35h30z"
        transform="translate(10)"
        fill="#1f5aff"
      />
      <text x="150" y="103" fontSize="116" fontWeight="600" textLength="540">
        Keystone
      </text>
    </svg>
  );
};

LogoKeystone.propTypes = {
  /**
   * The width of the logo. Defaults to 100%
   */
  width: PropTypes.string,

  /**
   * The color of the wordmark. Defaults to the text color
   */
  color: PropTypes.string,

  /**
   * Additional class names for the svg element
   */
  className: PropTypes.string,

  /**
   * The accessible name of the logo
   */
  ariaLabel: PropTypes.string,
};

export default LogoKeystone;
