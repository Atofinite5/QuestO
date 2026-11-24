import React from 'react';

export const Logo: React.FC<{ className?: string; size?: number }> = ({ className = 'w-9 h-9', size = 36 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <defs>
        <linearGradient id="questo-brand-grad" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4F46E5" />
          <stop offset="0.5" stopColor="#7C3AED" />
          <stop offset="1" stopColor="#06B6D4" />
        </linearGradient>
        <linearGradient id="questo-brand-core" x1="20" y1="18" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F5F3FF" />
          <stop offset="1" stopColor="#DDD6FE" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill="#0F172A" />
      <rect x="1.5" y="1.5" width="61" height="61" rx="16.5" stroke="url(#questo-brand-grad)" strokeOpacity="0.8" strokeWidth="2.5" />
      <path
        d="M32 14C22.06 14 14 22.06 14 32s8.06 18 18 18c3.32 0 6.43-.9 9.1-2.47"
        stroke="url(#questo-brand-grad)"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M43 42L53 52"
        stroke="url(#questo-brand-grad)"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <circle cx="32" cy="32" r="7.5" fill="url(#questo-brand-core)" />
      <path
        d="M29 32.5L31.5 35L36.5 29"
        stroke="#312E81"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
