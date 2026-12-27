'use client'

import { useId } from 'react'
import { cn } from '@/lib/utils'
import type { Reiseart } from '@/lib/katalog/starter-katalog'

/**
 * Gezeichneter Stellplatz des Einrichtungsassistenten: wächst mit jedem Schritt, der Tag läuft mit.
 * Reines SVG ohne Bilddateien und Fremddienst. Die Farben gehören zur Zeichnung, nicht zu den UI-Tokens –
 * sie sind in Hell und Dunkel gleich.
 */
export const PALETTEN = {
  morgen: {
    txt: '#1f3815',
    h1: '#a9d4dc',
    h2: '#fbecd2',
    sonne: '#fff3cf',
    sy: 404,
    sr: 44,
    b1: '#a8c4c2',
    b2: '#86aa98',
    b3: '#6d9a74',
    s1: '#cfe6e4',
    s2: '#8fc0c4',
    glanz: '#fffaf0',
    t1: '#24461f',
    t2: '#477a4c',
    w1: '#9cbc62',
    w2: '#7fa64b',
    weg: '#e2cf9f',
    koerper: '#fdfaf2',
    tuer: '#ece5d5',
    fenster: '#7fa9ad',
    glas: '#bcd6d8',
    auto: '#3a6f86',
    birne: '#fff2c9',
    gast: '#3a7ca0',
  },
  tag: {
    txt: '#16320f',
    h1: '#79bfd8',
    h2: '#e3f2ec',
    sonne: '#fff6d8',
    sy: 348,
    sr: 38,
    b1: '#9fc0c8',
    b2: '#76a58e',
    b3: '#5f9266',
    s1: '#b5dde2',
    s2: '#63aebb',
    glanz: '#ffffff',
    t1: '#1f421b',
    t2: '#3b7043',
    w1: '#93b956',
    w2: '#76a243',
    weg: '#e2cf9f',
    koerper: '#ffffff',
    tuer: '#ece7da',
    fenster: '#7fa9ad',
    glas: '#bcd6d8',
    auto: '#3a6f86',
    birne: '#fff2c9',
    gast: '#3a7ca0',
  },
  gold: {
    txt: '#2f1c06',
    h1: '#ef9d54',
    h2: '#fde6b6',
    sonne: '#fff1bf',
    sy: 396,
    sr: 54,
    b1: '#d29a72',
    b2: '#a88a5c',
    b3: '#7f8145',
    s1: '#f9d79b',
    s2: '#d49a62',
    glanz: '#fff6d6',
    t1: '#263a16',
    t2: '#5a6b30',
    w1: '#a9a84c',
    w2: '#86903a',
    weg: '#edd29a',
    koerper: '#fff6e4',
    tuer: '#f0dfc2',
    fenster: '#ffd98a',
    glas: '#f2d3a2',
    auto: '#35607a',
    birne: '#fff0b8',
    gast: '#2f6a8c',
  },
  daemmer: {
    txt: '#ffffff',
    h1: '#33406f',
    h2: '#f39a6d',
    sonne: '#ffd9a0',
    sy: 392,
    sr: 48,
    b1: '#7b5a78',
    b2: '#5b4f6a',
    b3: '#3f4f4c',
    s1: '#ef9f78',
    s2: '#5a5a86',
    glanz: '#ffdcb0',
    t1: '#14240f',
    t2: '#2c4034',
    w1: '#5b7040',
    w2: '#46602f',
    weg: '#a98f6c',
    koerper: '#f1dfcf',
    tuer: '#dcc7b4',
    fenster: '#ffd27a',
    glas: '#c99f8f',
    auto: '#2b4b62',
    birne: '#ffe08a',
    gast: '#275a7a',
  },
  nacht: {
    txt: '#ffffff',
    h1: '#0c1a2e',
    h2: '#35566a',
    sonne: '#f6efd8',
    sy: 340,
    sr: 28,
    b1: '#1f3b4e',
    b2: '#172d38',
    b3: '#1a3431',
    s1: '#3b6072',
    s2: '#1a3a4b',
    glanz: '#dbe8e4',
    t1: '#081409',
    t2: '#13291f',
    w1: '#2a4527',
    w2: '#1e371c',
    weg: '#5e5b45',
    koerper: '#d9d6c6',
    tuer: '#bfb9a5',
    fenster: '#ffcf6b',
    glas: '#7f8f8c',
    auto: '#1f3a4c',
    birne: '#ffdf80',
    gast: '#1f5272',
  },
}

export type Tageszeit = keyof typeof PALETTEN
type Palette = (typeof PALETTEN)[Tageszeit]

export interface SzeneStand {
  tageszeit: Tageszeit
  /** Gefährt auf dem Platz, ab Schritt 1 */
  reiseart: Reiseart | null
  /** Stühle am Tisch, höchstens vier */
  personen: number
  auto: boolean
  /** Markise, Lichterkette und Tisch */
  lager: boolean
  /** Wegweiser: Heimatadresse gespeichert */
  schild?: boolean
  /** Zelt der Mitpacker */
  gast?: boolean
  feuer?: boolean
}

function Auto({ c }: { c: Palette }) {
  return (
    <>
      <ellipse cx="206" cy="646" rx="104" ry="8" fill="#000" opacity=".16" />
      <path
        d="M108 632V594Q108 580 124 577L148 573L172 540Q178 532 190 532H258Q270 532 276 542L296 578Q304 582 304 594V632Z"
        fill={c.auto}
      />
      <path d="M160 574L180 546Q183 542 189 542H213V574ZM222 542H256Q264 542 268 549L281 574H222Z" fill={c.glas} />
      <path d="M108 600h15q5 0 5 5t-5 5h-15Z" fill="#ffe6ae" />
      <path d="M300 634H352" stroke="#2a3326" strokeWidth="5" strokeLinecap="round" />
      <circle cx="152" cy="634" r="19" fill="#20261d" />
      <circle cx="152" cy="634" r="8" fill="#c9cfc4" />
      <circle cx="262" cy="634" r="19" fill="#20261d" />
      <circle cx="262" cy="634" r="8" fill="#c9cfc4" />
    </>
  )
}

function Wohnwagen({ c }: { c: Palette }) {
  return (
    <>
      <ellipse cx="478" cy="650" rx="140" ry="9" fill="#000" opacity=".16" />
      <path d="M342 632H372" stroke="#2a3326" strokeWidth="6" strokeLinecap="round" />
      <path d="M352 632v12" stroke="#2a3326" strokeWidth="5" strokeLinecap="round" />
      <path d="M364 630V528Q364 482 410 482H566Q606 482 606 522V618Q606 630 594 630Z" fill={c.koerper} />
      <path d="M364 586H606V604H364Z" fill="#e67e22" />
      <path d="M364 608H606V618Q606 630 594 630H364Z" fill="#2d4f1e" />
      <rect x="384" y="512" width="66" height="46" rx="9" fill={c.fenster} />
      <path d="M417 512v46" stroke={c.koerper} strokeWidth="4" />
      <rect x="474" y="506" width="46" height="120" rx="7" fill={c.tuer} />
      <rect x="482" y="514" width="30" height="40" rx="5" fill={c.fenster} />
      <circle cx="512" cy="576" r="3" fill="#20261d" />
      <rect x="540" y="512" width="44" height="46" rx="9" fill={c.fenster} />
      <path d="M428 632a24 24 0 0 1 48 0Z" fill="#20261d" />
      <circle cx="452" cy="634" r="18" fill="#20261d" />
      <circle cx="452" cy="634" r="8" fill="#c9cfc4" />
      <rect x="470" y="474" width="44" height="10" rx="4" fill="#c9cfc4" />
    </>
  )
}

function Wohnmobil({ c }: { c: Palette }) {
  return (
    <>
      <ellipse cx="462" cy="650" rx="164" ry="9" fill="#000" opacity=".16" />
      <path
        d="M306 632V588Q306 578 318 574L340 568L356 528Q340 526 340 508Q340 476 376 476H594Q614 476 614 496V620Q614 632 602 632Z"
        fill={c.koerper}
      />
      <path d="M306 596H614V612H306Z" fill="#e67e22" />
      <path d="M306 616H614V620Q614 632 602 632H306Z" fill="#2d4f1e" />
      <path d="M352 568L366 536H398V568Z" fill={c.fenster} />
      <rect x="368" y="492" width="54" height="24" rx="8" fill={c.fenster} />
      <rect x="424" y="512" width="50" height="42" rx="9" fill={c.fenster} />
      <rect x="488" y="504" width="44" height="120" rx="7" fill={c.tuer} />
      <rect x="495" y="512" width="30" height="38" rx="5" fill={c.fenster} />
      <rect x="548" y="512" width="46" height="42" rx="9" fill={c.fenster} />
      <circle cx="362" cy="634" r="20" fill="#20261d" />
      <circle cx="362" cy="634" r="8" fill="#c9cfc4" />
      <circle cx="560" cy="634" r="20" fill="#20261d" />
      <circle cx="560" cy="634" r="8" fill="#c9cfc4" />
    </>
  )
}

function Zelt({ c }: { c: Palette }) {
  return (
    <>
      <ellipse cx="478" cy="650" rx="156" ry="9" fill="#000" opacity=".16" />
      <path d="M330 648Q352 500 478 488Q604 500 626 648Z" fill="#e67e22" />
      <path d="M478 488Q604 500 626 648H540Q532 548 478 488Z" fill="#c4661a" />
      <path d="M478 488Q414 560 408 648H540Q534 552 478 488Z" fill={c.koerper} />
      <path d="M478 520Q440 576 436 648H512Q512 570 478 520Z" fill={c.fenster} />
      <path d="M330 648L306 660M626 648L652 660" stroke="#f6ead2" strokeWidth="3" strokeLinecap="round" />
    </>
  )
}

const AUSSCHNITT: Record<Reiseart, string> = {
  wohnwagen: '340 468 290 200',
  wohnmobil: '290 462 340 206',
  zelt: '300 474 360 196',
}

/** Kleines Bild des Gefährts für die Auswahlkarten */
export function GefaehrtBild({ reiseart, className }: { reiseart: Reiseart; className?: string }) {
  const Bild = { wohnwagen: Wohnwagen, wohnmobil: Wohnmobil, zelt: Zelt }[reiseart]
  return (
    <svg viewBox={AUSSCHNITT[reiseart]} aria-hidden className={className}>
      <Bild c={PALETTEN.tag} />
    </svg>
  )
}

export function StellplatzSzene({ stand, className }: { stand: SzeneStand; className?: string }) {
  const id = useId()
  const c = PALETTEN[stand.tageszeit]
  const { reiseart, personen } = stand
  const sichtbar = {
    nacht: stand.tageszeit === 'nacht',
    wolken: stand.tageszeit === 'morgen' || stand.tageszeit === 'tag',
    schein: stand.tageszeit === 'daemmer' || stand.tageszeit === 'nacht',
    schild: !!stand.schild,
    gast: !!stand.gast,
    feuer: !!stand.feuer,
    auto: stand.auto,
    wohnwagen: reiseart === 'wohnwagen',
    wohnmobil: reiseart === 'wohnmobil',
    zelt: reiseart === 'zelt',
    lager: stand.lager,
    p1: personen > 0,
    p2: personen > 1,
    p3: personen > 2,
    p4: personen > 3,
  }
  const ebene = (name: keyof typeof sichtbar) => ({
    className: cn('motion-safe:transition-opacity motion-safe:duration-700', !sichtbar[name] && 'opacity-0'),
  })
  return (
    <svg viewBox="0 0 800 800" preserveAspectRatio="xMidYMax slice" aria-hidden className={className}>
      <defs>
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c.h1} />
          <stop offset=".68" stopColor={c.h2} />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c.s1} />
          <stop offset="1" stopColor={c.s2} />
        </linearGradient>
        <radialGradient id={`${id}g`}>
          <stop offset="0" stopColor="#ffd37a" stopOpacity=".5" />
          <stop offset="1" stopColor="#ffb14a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="800" height="800" fill={`url(#${id}h)`} />

      <g {...ebene('nacht')} fill="#fff">
        <circle cx="150" cy="352" r="2" />
        <circle cx="214" cy="338" r="1.6" />
        <circle cx="296" cy="346" r="2.2" />
        <circle cx="356" cy="328" r="1.5" />
        <circle cx="420" cy="352" r="2" />
        <circle cx="486" cy="338" r="1.7" />
        <circle cx="668" cy="348" r="2" />
        <circle cx="724" cy="322" r="1.8" />
        <circle cx="250" cy="372" r="1.5" />
        <circle cx="660" cy="150" r="2" />
        <circle cx="620" cy="70" r="1.6" />
        <circle cx="690" cy="230" r="2" />
        <circle cx="646" cy="280" r="1.6" />
        <circle cx="70" cy="340" r="2" />
        <circle cx="716" cy="90" r="2.2" />
      </g>
      <circle cx="590" cy={c.sy} r={c.sr} fill={c.sonne} />
      <g {...ebene('wolken')} fill="#fff">
        <path transform="translate(20 56)" d="M150 300q4-24 30-22q12-24 40-14q28-10 36 14q24 0 26 22Z" opacity=".75" />
        <path transform="translate(-30 92)" d="M420 246q4-18 24-16q10-18 32-10q22-6 28 12q18 0 20 14Z" opacity=".6" />
      </g>
      <path
        d="M0 452L70 404L128 430L214 344L276 398L330 366L420 428L494 372L560 412L650 336L726 400L800 366V560H0Z"
        fill={c.b1}
      />
      <path d="M0 486Q90 440 178 466T372 462T560 470T800 440V580H0Z" fill={c.b2} />
      <rect y="508" width="800" height="110" fill={`url(#${id}s)`} />
      <g fill={c.glanz} opacity=".55">
        <rect x="520" y="524" width="140" height="3" rx="1.5" />
        <rect x="552" y="536" width="92" height="3" rx="1.5" />
        <rect x="566" y="549" width="50" height="3" rx="1.5" />
        <rect x="180" y="530" width="66" height="2.5" rx="1.2" />
        <rect x="96" y="545" width="90" height="2.5" rx="1.2" />
      </g>
      <path d="M0 520Q60 500 150 516Q196 524 214 540L0 566Z" fill={c.b3} />
      <path d="M800 512Q730 500 668 520Q640 530 634 546L800 566Z" fill={c.b3} />
      <g>
        <path
          d="M21 548h6v-16.8h-6ZM9.9 480.8L24 428L38.1 480.8Q24 486.8 9.9 480.8ZM3.8 508.4L24 454.4L44.2 508.4Q24 514.4 3.8 508.4ZM-1.2 536L24 480.8L49.2 536Q24 542 -1.2 536Z"
          fill={c.t2}
        />
        <path
          d="M58.1 556h7.9v-22.1h-7.9ZM43.4 467.5L62 398L80.6 467.5Q62 475.4 43.4 467.5ZM35.5 503.9L62 432.8L88.5 503.9Q62 511.8 35.5 503.9ZM28.8 540.2L62 467.5L95.2 540.2Q62 548.1 28.8 540.2Z"
          fill={c.t2}
        />
        <path
          d="M101.2 550h5.6v-15.7h-5.6ZM90.8 487.3L104 438L117.2 487.3Q104 492.9 90.8 487.3ZM85.2 513L104 462.6L122.8 513Q104 518.6 85.2 513ZM80.5 538.8L104 487.3L127.5 538.8Q104 544.4 80.5 538.8Z"
          fill={c.t2}
        />
        <path
          d="M138 548h4.1v-11.5h-4.1ZM130.4 502.1L140 466L149.6 502.1Q140 506.2 130.4 502.1ZM126.2 520.9L140 484L153.8 520.9Q140 525 126.2 520.9ZM122.8 539.8L140 502.1L157.2 539.8Q140 543.9 122.8 539.8Z"
          fill={c.t2}
        />
        <path
          d="M776.8 552h6.5v-18.2h-6.5ZM764.7 479.2L780 422L795.3 479.2Q780 485.7 764.7 479.2ZM758.2 509.1L780 450.6L801.8 509.1Q780 515.6 758.2 509.1ZM752.7 539L780 479.2L807.3 539Q780 545.5 752.7 539Z"
          fill={c.t2}
        />
        <path
          d="M733.7 558h8.6v-24.1h-8.6ZM717.8 461.7L738 386L758.2 461.7Q738 470.3 717.8 461.7ZM709.1 501.2L738 423.8L766.9 501.2Q738 509.8 709.1 501.2ZM701.9 540.8L738 461.7L774.1 540.8Q738 549.4 701.9 540.8Z"
          fill={c.t2}
        />
        <path
          d="M691.1 552h5.9v-16.5h-5.9ZM680.1 485.9L694 434L707.9 485.9Q694 491.8 680.1 485.9ZM674.2 513.1L694 460L713.8 513.1Q694 519 674.2 513.1ZM669.2 540.2L694 485.9L718.8 540.2Q694 546.1 669.2 540.2Z"
          fill={c.t2}
        />
        <path
          d="M660.1 548h3.9v-10.9h-3.9ZM652.8 504.3L662 470L671.2 504.3Q662 508.2 652.8 504.3ZM648.9 522.3L662 487.2L675.1 522.3Q662 526.2 648.9 522.3ZM645.6 540.2L662 504.3L678.4 540.2Q662 544.1 645.6 540.2Z"
          fill={c.t2}
        />
      </g>
      <path d="M0 578Q200 540 420 556T800 566V800H0Z" fill={c.w1} />
      <path d="M800 588Q640 600 660 640T560 716T430 800H640Q690 740 742 700T724 628T800 606Z" fill={c.weg} />
      <path d="M0 664Q190 634 400 650T800 676V800H0Z" fill={c.w2} opacity=".55" />
      <g {...ebene('auto')}>
        <Auto c={c} />
      </g>
      <g {...ebene('wohnwagen')}>
        <Wohnwagen c={c} />
      </g>
      <g {...ebene('wohnmobil')}>
        <Wohnmobil c={c} />
      </g>
      <g {...ebene('zelt')}>
        <Zelt c={c} />
      </g>

      <g {...ebene('schein')}>
        <ellipse cx="470" cy="640" rx="290" ry="150" fill={`url(#${id}g)`} />
      </g>
      <g {...ebene('gast')} transform="translate(106 112) scale(.8)">
        <ellipse cx="690" cy="664" rx="66" ry="6" fill="#000" opacity=".16" />
        <path d="M628 662L690 582L752 662Z" fill={c.gast} />
        <path d="M690 582L752 662H708Z" fill="#000" opacity=".16" />
        <path d="M674 662L690 612L706 662Z" fill={c.fenster} />
      </g>
      <g {...ebene('lager')}>
        <path d="M336 520L320 702M598 520L616 702" stroke="#f3ead6" strokeWidth="5" strokeLinecap="round" />
        <path d="M374 490H584L606 522H330Z" fill="#f7efdc" />
        <path
          d="M398 490H426L396 522H362ZM452 490H480L464 522H428ZM506 490H532L536 522H500ZM558 490H584L606 522H572Z"
          fill="#e67e22"
        />
        <path d="M330 520Q468 572 606 520" fill="none" stroke="#3a3a2c" strokeWidth="2" />
        <circle cx="338" cy="525" r="5.5" fill={c.birne} />
        <circle cx="374" cy="538" r="5.5" fill={c.birne} />
        <circle cx="410" cy="546" r="5.5" fill={c.birne} />
        <circle cx="448" cy="550" r="5.5" fill={c.birne} />
        <circle cx="486" cy="550" r="5.5" fill={c.birne} />
        <circle cx="524" cy="546" r="5.5" fill={c.birne} />
        <circle cx="560" cy="538" r="5.5" fill={c.birne} />
        <circle cx="596" cy="525" r="5.5" fill={c.birne} />
        <path d="M428 712L436 676M516 712L508 676" stroke="#6b4a2b" strokeWidth="5" strokeLinecap="round" />
        <rect x="414" y="668" width="116" height="9" rx="4" fill="#8a6239" />
        <path d="M446 668v-15h20v15Z" fill="#fff" />
        <path d="M466 657q9 0 9 5t-9 5" fill="none" stroke="#fff" strokeWidth="3" />
        <rect x="488" y="642" width="18" height="26" rx="4" fill={c.birne} />
        <path d="M489 642q8-13 16 0" fill="none" stroke="#3a3a2c" strokeWidth="3" />
      </g>
      <g {...ebene('p1')} transform="translate(352 722) scale(0.92)">
        <path d="M-20 0L16 -40M20 0L-16 -40" stroke="#22301c" strokeWidth="4" strokeLinecap="round" />
        <path d="M-24 -40H22L27 -88Q28 -95 21 -95H8Q2 -95 0 -89L-6 -52H-20Q-26 -52 -26 -46Z" fill="#2d6e8e" />
        <path d="M-28 -56H4" stroke="#22301c" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g transform="translate(1184 0) scale(-1 1)">
        <g {...ebene('p2')} transform="translate(592 722) scale(0.92)">
          <path d="M-20 0L16 -40M20 0L-16 -40" stroke="#22301c" strokeWidth="4" strokeLinecap="round" />
          <path d="M-24 -40H22L27 -88Q28 -95 21 -95H8Q2 -95 0 -89L-6 -52H-20Q-26 -52 -26 -46Z" fill="#b8462f" />
          <path d="M-28 -56H4" stroke="#22301c" strokeWidth="5" strokeLinecap="round" />
        </g>
      </g>
      <g {...ebene('p3')} transform="translate(286 732) scale(0.68)">
        <path d="M-20 0L16 -40M20 0L-16 -40" stroke="#22301c" strokeWidth="4" strokeLinecap="round" />
        <path d="M-24 -40H22L27 -88Q28 -95 21 -95H8Q2 -95 0 -89L-6 -52H-20Q-26 -52 -26 -46Z" fill="#e0a526" />
        <path d="M-28 -56H4" stroke="#22301c" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g transform="translate(1320 0) scale(-1 1)">
        <g {...ebene('p4')} transform="translate(660 732) scale(0.68)">
          <path d="M-20 0L16 -40M20 0L-16 -40" stroke="#22301c" strokeWidth="4" strokeLinecap="round" />
          <path d="M-24 -40H22L27 -88Q28 -95 21 -95H8Q2 -95 0 -89L-6 -52H-20Q-26 -52 -26 -46Z" fill="#6d9a3c" />
          <path d="M-28 -56H4" stroke="#22301c" strokeWidth="5" strokeLinecap="round" />
        </g>
      </g>

      <g {...ebene('schild')} transform="translate(-28 30)">
        <path d="M196 742V640" stroke="#6b4a2b" strokeWidth="8" strokeLinecap="round" />
        <path d="M150 646H240L258 662L240 678H150Q144 678 144 672V652Q144 646 150 646Z" fill="#f7efdc" />
        <path d="M182 664L198 651L214 664V673H203V666H193V673H182Z" fill="#2d4f1e" />
      </g>
      <g {...ebene('feuer')}>
        <circle cx="466" cy="752" r="84" fill={`url(#${id}g)`} />
        <path d="M436 768L498 756M436 756L498 768" stroke="#6b4a2b" strokeWidth="9" strokeLinecap="round" />
        <path
          d="M467 700Q492 728 486 746Q482 760 467 760Q450 760 447 744Q445 730 456 722Q458 732 463 732Q470 720 467 700Z"
          fill="#f08a24"
        />
        <path
          d="M468 726Q479 740 476 749Q473 757 467 757Q458 757 457 748Q458 740 463 738Q466 734 468 726Z"
          fill="#ffd879"
        />
      </g>
      <g>
        <path
          d="M22.8 850h14.5v-40.6h-14.5ZM-4.1 687.6L30 560L64.1 687.6Q30 702.1 -4.1 687.6ZM-18.7 754.3L30 623.8L78.7 754.3Q30 768.8 -18.7 754.3ZM-30.9 821L30 687.6L90.9 821Q30 835.5 -30.9 821Z"
          fill={c.t1}
        />
        <path
          d="M-15.5 850h11v-30.8h-11ZM-35.9 726.8L-10 630L15.9 726.8Q-10 737.8 -35.9 726.8ZM-47 777.4L-10 678.4L27 777.4Q-10 788.4 -47 777.4ZM-56.2 828L-10 726.8L36.2 828Q-10 839 -56.2 828Z"
          fill={c.t1}
        />
        <path
          d="M770.5 850h15v-42h-15ZM742.7 682L778 550L813.3 682Q778 697 742.7 682ZM727.6 751L778 616L828.4 751Q778 766 727.6 751ZM715 820L778 682L841 820Q778 835 715 820Z"
          fill={c.t1}
        />
      </g>
    </svg>
  )
}
