import s from './Lumi.module.css'

// Overlapping tilted orbits give the core depth without a WebGL context.
export default function LumiCore() {
  return <svg className={s.orb} viewBox="0 0 360 180" aria-hidden="true">
    <defs>
      <radialGradient id="lumiGlow">
        <stop stopColor="#efffff" />
        <stop offset=".13" stopColor="#88faff" />
        <stop offset=".36" stopColor="#3476ff" stopOpacity=".65" />
        <stop offset=".76" stopColor="#5b42e3" stopOpacity=".15" />
        <stop offset="1" stopColor="#159cff" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="lumiEdge">
        <stop stopColor="#b49aff" />
        <stop offset=".45" stopColor="#4075ff" stopOpacity=".26" />
        <stop offset="1" stopColor="#7cfbff" />
      </linearGradient>
    </defs>
    <circle cx="180" cy="90" r="86" fill="url(#lumiGlow)" />
    <path d="M12 90h86m164 0h86" stroke="#9adfff" strokeDasharray="1 5" />
    <g fill="none" stroke="url(#lumiEdge)">
      {Array.from({ length: 36 }, (_, i) => (
        <ellipse key={i} cx="180" cy="90" rx="58" ry={15 + i} transform={`rotate(${i * 5} 180 90)`} strokeWidth=".75" />
      ))}
      <circle cx="180" cy="90" r="72" strokeDasharray="1 5.28" strokeWidth="4" />
      <circle cx="180" cy="90" r="81" strokeDasharray="56 20 8 43" />
    </g>
    <g fill="none" stroke="#91f5ff">
      <ellipse cx="180" cy="90" rx="86" ry="44" transform="rotate(25 180 90)" opacity=".5" />
      <circle cx="258" cy="126" r="3" fill="white" />
      <circle cx="180" cy="90" r="64" strokeDasharray="68 133" strokeWidth="2" />
    </g>
    <path fill="white" d="M180 73Q181 89 197 90Q181 91 180 107Q179 91 163 90Q179 89 180 73" />
  </svg>
}
