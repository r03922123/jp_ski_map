/** Drawn here in code, from no picture: a star of four long points and four short. */
export function CompassRose() {
  const star = (r: number, turn: number, waist: number) =>
    [0, 90, 180, 270].map((a) => (
      <g key={a} transform={`rotate(${a + turn})`}>
        <path d={`M0 ${-r}L${waist} ${-waist}L0 0Z`} fill="#4a3421" />
        <path d={`M0 ${-r}L${-waist} ${-waist}L0 0Z`} fill="#eddcb4" />
      </g>
    ));
  return (
    <svg
      aria-hidden="true"
      viewBox="-56 -76 112 130"
      className="pm-compass"
      fill="none"
      stroke="#4a3421"
      strokeWidth={1.4}
      strokeLinejoin="round"
    >
      <circle r={47} fill="#f2e3c0d9" />
      <circle r={42} strokeDasharray="2 4.6" />
      {star(32, 45, 6)}
      {star(50, 0, 8)}
      <circle r={3.5} fill="#eddcb4" />
      <text
        y={-54}
        textAnchor="middle"
        fontSize={24}
        fill="#3b2a18"
        stroke="none"
        style={{ fontFamily: "var(--font-parchment-display)" }}
      >
        N
      </text>
    </svg>
  );
}
