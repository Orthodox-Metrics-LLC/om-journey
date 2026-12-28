// Two olive branches and a hand-drawn cross, shared by the screen and paper.
function Branch() {
  return <g stroke="currentColor" strokeWidth="1.3" fill="none">
    <path d="M81 43Q40 54 7 18"/>
    <g fill="currentColor" stroke="none">
      <path d="M19 29Q9 28 3 11q15 8 16 18M25 35Q17 25 22 14q7 12 3 21M28 36Q13 39 3 30q14-1 25 6M39 41Q32 32 34 22q8 9 5 19M42 42q-11 8-23 2 12-5 23-2M53 45q-9-6-7-16 9 5 7 16M58 46q-9 10-22 7 11-7 22-7M69 46q-8-4-10-13 10 4 10 13M78 44q-8 9-20 12 6-8 20-12"/>
    </g>
  </g>
}

export default function PrayerOrnament() {
  return <svg className="prayer-olive" viewBox="0 0 200 61" aria-hidden="true">
    <Branch/><g transform="translate(200 0) scale(-1 1)"><Branch/></g>
    <g fill="currentColor">
      <path d="M97 3h6l-1.5 18 15-1v5l-15-1 1.5 28h-6l1.5-28-15 1v-5l15 1z"/>
      <path d="M91 10h18v3H91zM90 33l20 8v3l-20-8z"/>
      <path d="M71 19l1.4 3.6L76 24l-3.6 1.4L71 29l-1.4-3.6L66 24l3.6-1.4zM129 19l1.4 3.6L134 24l-3.6 1.4L129 29l-1.4-3.6L124 24l3.6-1.4z"/>
    </g>
  </svg>
}
