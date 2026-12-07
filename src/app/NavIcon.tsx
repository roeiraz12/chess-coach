/** Simple line icons drawn for this app (no third-party icon set). */
export type NavIconName = 'home' | 'library' | 'analysis' | 'profile' | 'more';

const paths: Record<NavIconName, string> = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
  library: 'M5 4h4v16H5zM10 4h4v16h-4zM15.5 5.2l3.8-1 3.2 15.5-3.8 1z',
  analysis: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4.4 3.6-7 8-7s8 2.6 8 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};

export function NavIcon({ name }: { name: NavIconName }) {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3.5 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
