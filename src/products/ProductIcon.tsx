export default function ProductIcon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    'om-journey': 'M12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9Z',
    'om-records': 'M12 6Q8 3 2 5V19Q8 17 12 20Q16 17 22 19V5Q16 3 12 6V20M5 9H9M15 9H19M5 13H9M15 13H19',
    'om-cemetery': 'M2 20Q7 15 13 18Q19 21 22 19M8 17V4M5 7H11M6 11H10M17 18V12M17 3Q9 16 17 15Q25 16 17 3Z',
    'om-book-importer': 'M6 3H19V21H6Q2 19 6 17H19M4 19V5Q4 3 6 3M8 8H15',
    'om-importer': 'M4 15V21H20V15M7 10L12 15L17 10M12 15V3',
  };
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.65" width="24" height="24">
      <path d={paths[name]} />
    </svg>
  );
}
