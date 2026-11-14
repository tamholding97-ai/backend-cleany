// The design's line icons (prototype/website), and the brand marks for the social links and app stores.

const line = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" };

export const Arrow = () => (
  <svg className="arr" {...line} strokeWidth="2" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
export const ArrowLeft = () => (
  <svg {...line} strokeWidth="2" aria-hidden="true">
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </svg>
);
export const ArrowRight = () => (
  <svg {...line} strokeWidth="2" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
export const Spark = ({ size }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" width={size} height={size} aria-hidden="true">
    <path d="M12 1.5c.5 5.6 4.9 10 10.5 10.5-5.6.5-10 4.9-10.5 10.5-.5-5.6-4.9-10-10.5-10.5C7.1 11.5 11.5 7.1 12 1.5z" />
  </svg>
);
export const Check = () => (
  <svg {...line} strokeWidth="2" aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" />
    <path d="M7.8 12.3l2.8 2.8 5.6-5.8" />
  </svg>
);
export const Phone = () => (
  <svg {...line} strokeWidth="1.8" aria-hidden="true">
    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
  </svg>
);
export const Mail = () => (
  <svg {...line} strokeWidth="1.8" aria-hidden="true">
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="M4 7l8 6 8-6" />
  </svg>
);
export const Pin = () => (
  <svg {...line} strokeWidth="1.8" aria-hidden="true">
    <path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" />
    <circle cx="12" cy="9" r="2.5" />
  </svg>
);
export const Clock = () => (
  <svg {...line} strokeWidth="1.8" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);
export const WhatsApp = () => (
  <svg {...line} strokeWidth="1.8" aria-hidden="true">
    <path d="M20.5 11.7a8.5 8.5 0 0 1-12.6 7.4L3.5 20.5l1.4-4.2a8.5 8.5 0 1 1 15.6-4.6z" />
    <path d="M9 8.8c.2 2.8 2.6 5.4 5.6 5.9l1-1.4-1.9-1-1 .8c-.9-.4-1.9-1.4-2.3-2.3l.8-1-.9-1.9z" fill="currentColor" stroke="none" />
  </svg>
);
export const External = () => (
  <svg className="ext" {...line} strokeWidth="2" aria-hidden="true">
    <path d="M7 17L17 7M9 7h8v8" />
  </svg>
);
export const Tag = () => (
  <svg {...line} strokeWidth="1.8" aria-hidden="true">
    <path d="M3.5 11.6V3.5h8.1l9 9-8.1 8.1z" />
    <circle cx="7.8" cy="7.8" r="1.4" />
  </svg>
);
export const Grid = () => (
  <svg {...line} strokeWidth="1.8" aria-hidden="true">
    <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
  </svg>
);
export const Wallet = () => (
  <svg {...line} strokeWidth="1.8" aria-hidden="true">
    <path d="M4 7.5h14.5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2H16" />
    <path d="M16.5 13.5h4" />
  </svg>
);

/** The support services' icons */
export const SupportIcon = ({ name }) => {
  const paths = {
    saw: (
      <>
        <path d="M14.5 3.5l6 6-2.5 2.5-6-6z" />
        <path d="M15.5 8.5L5 19l-1.5-1.5L14 7" />
        <path d="M3.5 20.5h6" />
      </>
    ),
    bell: (
      <>
        <path d="M4.5 17a7.5 7.5 0 0 1 15 0" />
        <path d="M3 17h18" />
        <path d="M12 9.5V7" />
        <path d="M10 7h4" />
        <path d="M5 20h14" />
      </>
    ),
    car: (
      <>
        <path d="M5 15l1.6-4.2A2 2 0 0 1 8.5 9.5h7a2 2 0 0 1 1.9 1.3L19 15" />
        <rect x="3.5" y="15" width="17" height="4" rx="1.2" />
        <path d="M7 21v-2M17 21v-2" />
        <path d="M8 3.5c.7.8.7 1.7 0 2.5M12 3c.7.9.7 1.9 0 3M16 3.5c.7.8.7 1.7 0 2.5" />
      </>
    ),
    ceiling: (
      <>
        <path d="M2.5 4h19" />
        <path d="M4 4v5h16V4" />
        <path d="M9.3 4v5M14.7 4v5" />
        <path d="M12 9v4" />
        <path d="M9.5 16a2.5 2.5 0 0 1 5 0z" />
        <path d="M12 18.5v1M9 19.5l-.7.7M15 19.5l.7.7" />
      </>
    ),
    family: (
      <>
        <circle cx="8.5" cy="6" r="2.5" />
        <path d="M4 20v-4a4.5 4.5 0 0 1 9 0v4" />
        <circle cx="17" cy="10.5" r="1.9" />
        <path d="M14.5 20v-2.2a2.5 2.5 0 0 1 5 0V20" />
      </>
    ),
  };
  return (
    <svg className="ic" {...line} strokeWidth="1.6" aria-hidden="true">
      {paths[name]}
    </svg>
  );
};

/** Brand marks (simple shapes, so no icon font is loaded) */
export const BrandIcon = ({ name }) => {
  const d = {
    instagram: "M12 7.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6zm0 7.9a3.1 3.1 0 1 1 0-6.2 3.1 3.1 0 0 1 0 6.2zM17 5.8a1.1 1.1 0 1 0 0 2.3 1.1 1.1 0 0 0 0-2.3zM12 3.6c2.7 0 3 0 4.1.1 2.7.1 4 1.4 4.1 4.1.1 1.1.1 1.4.1 4.2s0 3-.1 4.1c-.1 2.7-1.4 4-4.1 4.1-1.1.1-1.4.1-4.1.1s-3.1 0-4.2-.1c-2.7-.1-4-1.4-4.1-4.1C3.6 15 3.6 14.7 3.6 12s0-3 .1-4.2C3.8 5.1 5.1 3.8 7.8 3.7c1.1-.1 1.4-.1 4.2-.1zM12 2c-2.7 0-3.1 0-4.2.1C4.2 2.2 2.2 4.2 2.1 7.8 2 8.9 2 9.3 2 12s0 3.1.1 4.2c.1 3.6 2.1 5.6 5.7 5.7 1.1.1 1.5.1 4.2.1s3.1 0 4.2-.1c3.6-.1 5.6-2.1 5.7-5.7.1-1.1.1-1.5.1-4.2s0-3.1-.1-4.2c-.1-3.6-2.1-5.6-5.7-5.7C15.1 2 14.7 2 12 2z",
    facebook: "M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5H16.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H7.9v3h2.6V21h3z",
    snapchat:
      "M12 2.8c2.6 0 4.6 2 4.6 4.6v2.3c.4.2.9.1 1.3-.1.6-.2 1 .5.5.9-.4.3-1.2.6-1.6.8-.3.2-.3.4-.2.7.8 1.8 2.1 3 3.8 3.4.4.1.4.6 0 .8-.6.3-1.4.4-1.9.6-.2.3-.1.9-.5 1-.6.1-1.3-.2-2.1 0-1 .3-1.8 1.6-3.9 1.6s-2.9-1.3-3.9-1.6c-.8-.2-1.5.1-2.1 0-.4-.1-.3-.7-.5-1-.5-.2-1.3-.3-1.9-.6-.4-.2-.4-.7 0-.8 1.7-.4 3-1.6 3.8-3.4.1-.3.1-.5-.2-.7-.4-.2-1.2-.5-1.6-.8-.5-.4-.1-1.1.5-.9.4.2.9.3 1.3.1V7.4c0-2.6 2-4.6 4.6-4.6z",
    tiktok: "M16.6 3c.3 2.2 1.6 3.6 3.9 3.8v2.6c-1.4.1-2.6-.3-3.9-1.1v5.5c0 6.9-7.6 9.1-10.6 4.1-1.9-3.2-.7-8.9 5.6-9.1v2.7c-.5.1-1 .2-1.4.4-1.4.5-2.2 1.4-2 3 .4 3.1 6.1 4 5.6-2V3h2.8z",
    youtube:
      "M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15V9l5.2 3L10 15z",
    apple:
      "M16.4 12.6c0-2.4 2-3.5 2-3.6-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.2-2.8.9-3.5.9-.7 0-1.8-.8-3-.8-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.3.9-1.3 1.3-2.6 1.3-2.6-.1 0-2.5-1-2.5-3.7zM14.1 5.6c.6-.8 1.1-1.9 1-3-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2.1-.5 2.7-1.3z",
    play: "M4.5 3.3c-.3.2-.5.6-.5 1.1v15.2c0 .5.2.9.5 1.1L13.3 12 4.5 3.3zm9.7 9.6l2.4 2.4-10.4 6 8-8.4zm0-1.8l-8-8.4 10.4 6-2.4 2.4zm3.4 3.4L15.1 12l2.5-2.5 2.9 1.7c.8.5.8 1.2 0 1.7l-2.9 1.6z",
  }[name];
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true">
      <path d={d} />
    </svg>
  );
};
