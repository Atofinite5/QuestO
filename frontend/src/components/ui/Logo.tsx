import React from 'react';

export const Logo: React.FC<{ className?: string; size?: number }> = ({
  className = 'w-8 h-8',
  size = 32,
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <rect width="64" height="64" rx="14" fill="#171717" />
      <circle
        cx="30"
        cy="30"
        r="14"
        stroke="#FFFFFF"
        strokeWidth="5"
      />
      <path
        d="M39 39L49 49"
        stroke="#4355DB"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <circle cx="30" cy="30" r="4" fill="#E99A58" />
    </svg>
  );
};
