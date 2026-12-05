export function BrandLogo({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect width="40" height="40" rx="10" fill="#0A1324" />
      {/* Globe outline and latitude/longitude lines */}
      <circle
        cx="17.5"
        cy="22"
        r="10.5"
        stroke="#60A5FA"
        strokeWidth="1.4"
      />
      <ellipse
        cx="17.5"
        cy="22"
        rx="4.8"
        ry="10.5"
        stroke="#3B82F6"
        strokeWidth="1.2"
      />
      <path
        d="M7.5 22H27.5"
        stroke="#3B82F6"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M9.5 17H25.5M9.5 27H25.5"
        stroke="#2563EB"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      {/* Flight path arc */}
      <path
        d="M7.5 29.5C13.5 27.5 20.5 22 25.5 15.5"
        stroke="#F59E0B"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray="2.2 2.4"
      />
      {/* Distinct commercial airplane flight symbol */}
      <path
        d="M34.2 6.8C34.6 7.2 34.4 8.3 33.4 9.5L30.2 13.1L32.1 20.6L30.4 22.3L26.8 16.5L23.9 19.6L24.5 22.4L23.2 23.7L21.1 20.4L17.8 18.3L19.1 17L21.9 17.6L25 14.7L19.2 11.1L20.9 9.4L28.4 11.3L31.9 7.8C33.1 6.7 33.8 6.4 34.2 6.8Z"
        fill="#FBBF24"
        stroke="#FEF3C7"
        strokeWidth="0.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
