'use strict';
/* ============================================================================
   Physics Lab — script.js
   Practical physics experiments site (second-year physics students)
   ----------------------------------------------------------------------------
   Sections:
     1) Global config (edit the site name and Supabase settings here only)
     2) General helpers
     3) EXPERIMENTS data (source: the attached «تجارب الترم الاول.pdf» manual;
        recorded readings transcribed from the attached scanned sheets «جداول.pdf»)
     4) CHECKERS — result-checking engines (calculations from the file's equations, no eval)
     5) Rendering: search, cards, detail page, results-check form
     6) Routing (shareable hash links)
     7) Authentication (Supabase Auth — sign-in only; account creation removed)
     8) Saving student results (results table with RLS policies)
     9) AI explanation via a secure backend proxy only (AI_PROXY_URL)
    10) Initialization
   ============================================================================ */

/* ============================================================================
   1) Global config — edit values here only
   ============================================================================ */
const CONFIG = {
  // Site name (change here and it applies everywhere automatically)
  SITE_NAME: 'Physics Lab',
  SITE_TAGLINE: 'Your reference for the assigned practical physics experiments: find an experiment, understand its theory and laws, and enter your results for review.',

  // Supabase settings (put YOUR project URL and public anon key — never the service_role key).
  // Supabase anon keys are designed to be public; still, only the anon key belongs here.
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',

  // Backend endpoint for the AI explanation (e.g. a Supabase Edge Function).
  // No AI key is ever placed here or in any browser file.
  // While this is empty, the AI button honestly reports that AI is not configured
  // and shows a clearly-labelled NON-AI fallback summary instead.
  AI_PROXY_URL: '',

  // Error-percentage judgement thresholds (approximate study-revision guideline,
  // not stated in the experiments file)
  ACCEPT_OK_PCT: 5,       // <= 5%  → consistent
  ACCEPT_REVIEW_PCT: 15   // <= 15% → needs review
};

/* Physical constants stated in the file itself */
const MU0 = 4 * Math.PI * 1e-7;   // μ0 = 4π×10⁻⁷ T·m/A (file, p. 38)
const EV = 1.6e-19;               // 1 eV = 1.6×10⁻¹⁹ J   (file, p. 81)

/* ============================================================================
   2) General helpers
   ============================================================================ */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function stripTags(html) { return String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); }

/* Text normalization for search: case-insensitive, plus Arabic-script folding
   so Arabic keywords still match if a user types Arabic. */
function normalizeText(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ').trim();
}

function fmt(x, sig = 4) {
  if (x === null || x === undefined || !isFinite(x)) return '—';
  if (x === 0) return '0';
  const r = Number(x.toPrecision(sig));
  if (Math.abs(r) >= 1e6 || Math.abs(r) < 1e-4) {
    return r.toExponential(2).replace(/e([+-])(\d)$/, 'e$10$2');
  }
  return String(Number(r.toFixed(Math.min(12, sig))));
}
function fmtFixed(x, d = 3) {
  if (x === null || x === undefined || !isFinite(x)) return '—';
  return Number(x).toFixed(d);
}

const deg2rad = (d) => (d * Math.PI) / 180;
const tanD = (d) => Math.tan(deg2rad(d));
const sinD = (d) => Math.sin(deg2rad(d));
const cotD = (d) => Math.cos(deg2rad(d)) / Math.sin(deg2rad(d));

/* Least-squares linear fit; returns null when not enough distinct x values */
function linearFit(pts) {
  const n = pts.length;
  if (n < 2) return null;
  const sx = pts.reduce((a, p) => a + p.x, 0);
  const sy = pts.reduce((a, p) => a + p.y, 0);
  const sxx = pts.reduce((a, p) => a + p.x * p.x, 0);
  const sxy = pts.reduce((a, p) => a + p.x * p.y, 0);
  const denom = n * sxx - sx * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const slope = (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  return { n, slope, intercept };
}

const DIFF_REASONS = [
  'Reading inaccuracy: angle, current or position readings taken too coarsely or misaligned (parallax).',
  'Zero error of the instrument was not accounted for (teslameter, vernier, stopwatch, micrometer).',
  'The measured quantity drifted while reading (temperature, contact resistance, battery voltage).',
  'The plotted points do not actually lie on a straight line — check the graph before taking the slope.',
  'Rounding intermediate steps too early amplifies the final error.'
];

function verdictFromError(errorPct, refLabel) {
  if (errorPct <= CONFIG.ACCEPT_OK_PCT) return { cls: 'ok', text: 'Consistent with the reference value — your result matches the file’s reference value.' };
  if (errorPct <= CONFIG.ACCEPT_REVIEW_PCT) return { cls: 'warn', text: 'Within the review threshold — the difference from the reference value is noticeable; review your readings and calculations.' };
  return { cls: 'bad', text: 'Large difference from the reference value — re-check your readings, units and calculations.' };
}

/* ============================================================================
   3) EXPERIMENTS data
   ----------------------------------------------------------------------------
   Manual source: «تجارب الترم الاول.pdf» (first-term experiments manual).
   The printed page numbers in the manual are cited per experiment.
   Recorded readings: transcribed from the attached scanned sheets «جداول.pdf».
   Cells that could not be read reliably are marked as unclear — NO value has
   been invented, estimated or corrected. Column meanings and units follow the
   handwritten sheets; "(calculated)" marks values computed on the sheet from
   the measured ones.
   ============================================================================ */
const EXPERIMENTS = [

/* -------------------------------------------------------------- EM1 */
{
  id: 'em1',
  code: 'EM1',
  category: 'em',
  title: 'Magnetic field of a Helmholtz coil',
  titleAr: 'المجال المغناطيسي لملف هلمهولتز',
  keywords: ['helmholtz', 'coil', 'magnetic field', 'flux', 'hall probe', 'teslameter', 'tesla', 'gauss', 'biot', 'savart', 'هلمهولتز', 'ملف', 'مجال مغناطيسي', 'فلوكس', 'مسبار هول', 'تسلا', 'بيوت', 'سافار'],
  summary: 'Measure the magnetic flux density B along the axis of a Helmholtz coil pair with a Hall probe, then compare the maximum experimental value with the theoretical value calculated from the Biot–Savart law.',
  sourcePages: 'pp. 5–8',
  sourceDetail: ['Aim, tools, theory and steps: pp. 5–7', 'Results tables: pp. 7–8'],
  pdfExtract: { file: 'assets/experiment-em1.pdf', label: 'Open this experiment’s PDF (manual pages 5–8)' },
  aim: [
    'To investigate the magnetic flux density along the axis of a Helmholtz coil.',
    'To compare the experimental value of the maximum magnetic field B with the theoretical value.'
  ],
  tools: [
    'Helmholtz arrangement coils.',
    'Power supply.',
    'Hall probe / Teslameter.',
    'Ammeter.'
  ],
  theory: [
    'The Biot–Savart law states that the magnetic field B of a steady line current I is given by the integral B = (μ<sub>0</sub>/4π) ∫ (I d<b>l</b> × r̂)/r², where μ<sub>0</sub> is the permeability of free space, d<b>l</b> is a length element of the wire carrying the current, and r̂ is a unit vector from d<b>l</b> to the calculation point P (p. 5, eq. 1).',
    'For a circular coil of radius R with N turns, the flux density on its axis at distance h from the centre is B = μ<sub>0</sub>R²IN / [2(R² + h²)<sup>3/2</sup>] (p. 5, eq. 2).',
    'A Helmholtz coil consists of two identical current loops (each of N turns and radius R) on a common axis, separated by a distance equal to the radius R, carrying equal steady currents in the same direction (p. 6). Substituting h = R/2 into the single-loop equation and multiplying by 2 (two identical loops) gives the field at the centre of the arrangement (p. 6, eq. 3).',
    'The spatial distribution of the flux density between the coils is measured along their axis (z), and the maximum experimental value is compared with the theoretical value from eq. (3) (p. 6).'
  ],
  equations: [
    { html: 'B⃗ = (μ<sub>0</sub>/4π) ∫ (I d<b>l</b>⃗ × r̂)/r²', label: '(1)', note: 'Biot–Savart law — p. 5' },
    { html: 'B⃗ = μ<sub>0</sub>R²IN / [2(R² + h²)<sup>3/2</sup>] · ẑ', label: '(2)', note: 'Circular coil on its axis at z = h — p. 5' },
    { html: 'B<sub>coil</sub> = 8μ<sub>0</sub>IN / (R√125)', label: '(3)', note: 'Centre of a Helmholtz arrangement (h = R/2, two loops) — p. 6. Unit: tesla (T)' },
    { html: 'μ<sub>0</sub> = 4π × 10<sup>-7</sup> T·m/A , 1 Tesla = 10<sup>4</sup> Gauss', label: '', note: 'Constants and units stated in the file (p. 38)' }
  ],
  steps: [
    'Measure the radius of the Helmholtz coil and record the number of turns N.',
    'Connect the two coils in series with the same direction; the current must not exceed 3.5 A.',
    'Operate the power supply as a constant-current source.',
    'Measure the flux density with the axial Hall probe (it measures the component along the probe stem).',
    'With the Hall probe, measure the field at the centre of the arrangement (z = 0) to find the maximum field B(z = 0).',
    'Move the probe to measure different B(z) values at different z positions, on one side of the centre (right of z = 0) and on the other side (left of z = 0), and record your data in a table.',
    'Plot the position z on the horizontal axis (X) and the flux density B(z) on the vertical axis (Y).',
    'Compare the experimental maximum flux B<sub>max</sub><sup>Exp</sup> with the theoretical value B<sub>max</sub><sup>Th</sup> from eq. (3).'
  ],
  resultsTables: [
    { caption: 'Results table in the file (pp. 7–8)', headers: ['Z (cm)', 'B (Gauss)'] }
  ],
  resultsNotes: [
    'B<sub>max</sub><sup>Th</sup> = 8μ<sub>0</sub>IN / (R√125) = …………… Gauss (p. 8)',
    'B<sub>max</sub><sup>Exp</sup> = …………… Gauss (p. 8)'
  ],
  reference: null, /* no ready numeric reference value in the file; comparison is with the theoretical value from eq. (3) */
  images: [
    { src: 'assets/em1.jpg', caption: 'Fig. 2: Schematic diagram of the Helmholtz coils (p. 6)' }
  ],
  warnings: [],
  recorded: {
    pdfPage: 4,
    sheetTitle: 'Helmholtz Coil',
    tables: [
      {
        caption: 'Readings recorded on the scanned sheet — B along the axis at positions x (Gauss)',
        headers: [
          { label: 'x (position)', calc: false },
          { label: 'B — reading 1 (Gauss)', calc: false },
          { label: 'B — reading 2 (Gauss)', calc: false },
          { label: 'B (Gauss) — third column, headed “B_calc”', calc: true }
        ],
        rows: [
          [45, 0.61, 0.62, null],
          [40, 0.74, 0.75, null],
          [35, 0.84, 0.93, null],
          [30, 1.04, 1.20, 1.125],
          [25, null, 1.70, 1.60],
          [20, null, 2.66, 2.45],
          [15, 4.22, 4.32, 4.52],
          [10, null, null, null],
          [5, 14.25, null, 15.15],
          [0, 16, 16.02, 16.15],
          [-5, 15.7, 15.93, null],
          [-10, 11.41, 10.30, 10.55],
          [-15, null, 5.27, 5.5],
          [-20, 3.11, 2.78, 2.9],
          [-25, 2, 1.70, 1.85],
          [-30, 1.31, 1.15, null],
          [-35, 1, 0.90, 0.95],
          [-40, null, 0.81, 0.85]
        ]
      }
    ],
    notes: [
      'Top of the sheet: a theoretical-field calculation is written (Helmholtz formula with I = 1 A); the written N, R and result digits are only partially legible in the scan, so they are not reproduced here as numbers.',
      'A curve is hand-drawn through the readings on the sheet.',
      'The sheet is “جداول.pdf”, page 4. The sheet title matches this experiment (Helmholtz coil).'
    ]
  }
},

/* -------------------------------------------------------------- EM2 */
{
  id: 'em2',
  code: 'EM2',
  category: 'em',
  title: 'Determination of the Earth’s magnetic field',
  titleAr: 'تعيين المجال المغناطيسي للأرض',
  keywords: ['earth', 'magnetic field', 'compass', 'dip angle', 'helmholtz', 'horizontal component', 'vertical component', 'tesla', 'calibration', 'مجال الارض', 'المجال المغناطيسي للأرض', 'البوصلة', 'زاوية الميل', 'ميل', 'هلمهولتز', 'المكوّن الافقي', 'المكوّن الراسي', 'المكوّن العمودي', 'تسلا'],
  summary: 'Determine the calibration factor K of a Helmholtz arrangement from the current–field relation, then determine the horizontal component of the Earth’s magnetic field by superposition, and measure the dip angle to compute the vertical component and the total field.',
  sourcePages: 'pp. 9–15',
  sourceDetail: ['Aim, tools, theory: pp. 9–12', 'Methodology (Parts 1–3): pp. 13–14', 'Results: pp. 14–15'],
  pdfExtract: { file: 'assets/experiment-em2.pdf', label: 'Open this experiment’s PDF (manual pages 9–15)' },
  aim: [
    'To determine the magnetic flux of a pair of Helmholtz coils and plot it graphically against the coil current, and to calculate the Helmholtz system calibration factor K from the slope of the straight line.',
    'To determine the horizontal component of the Earth’s magnetic field through superimposition of the Helmholtz field.',
    'To determine the angle of inclination (dip angle) to calculate the vertical component of the Earth’s magnetic field.'
  ],
  tools: [
    'Helmholtz coils, one pair.',
    'Power supply.',
    'Rheostat.',
    'Digital teslameter.',
    'Digital multimeter.',
    'Magnetometer.',
    'Barrel base.',
    'Stand tube.',
    'Magnetic sensor.'
  ],
  theory: [
    'What causes Earth’s magnetism: it is generated by convection currents of molten iron and nickel in the Earth’s core; these currents carry streams of charged particles and generate magnetic fields. Earth is a giant bar magnet whose field lines radiate from the south to the north magnetic pole, forming a magnetosphere that deflects ionizing charged particles coming from the Sun (the solar wind) and prevents them from entering the atmosphere (p. 10).',
    'Measuring the field: the simplest technique still used today is the compass — a permanently magnetized needle balanced to pivot in the horizontal plane (pp. 10–11).',
    'The field at the centre of the Helmholtz coils is proportional to the current: B<sub>coils</sub> = 8Nμ<sub>0</sub>I/(R√125) tesla, i.e. B<sub>coils</sub> = K·I where K is called the calibration factor (p. 11, eqs. 1 and 2).',
    'The Earth’s magnetic field resolves into a horizontal and a vertical component: B⃗<sub>E</sub> = B⃗<sub>H</sub> + B⃗<sub>V</sub> (p. 11, eq. 3); the direction of the total field makes an angle known as the dip angle θ with the horizontal axis: tanθ = B<sub>V</sub>/B<sub>H</sub>, sinθ = B<sub>V</sub>/B<sub>E</sub>, cosθ = B<sub>H</sub>/B<sub>E</sub> (p. 11, eq. 4), from which sin²θ + cos²θ = (B<sub>V</sub>/B<sub>E</sub>)² + (B<sub>H</sub>/B<sub>E</sub>)² = 1 (p. 11, eq. 5).',
    'Horizontal component: if a current is passed through the coils with their axis perpendicular to the horizontal component of the Earth’s field B<sub>H</sub>, then B<sub>coil</sub> is perpendicular to B<sub>H</sub>, and the compass points along the total field resulting from adding the two perpendicular fields (pp. 11–12): tanθ = B<sub>coil</sub>/B<sub>H</sub> (eq. 7) and hence B<sub>coil</sub> = B<sub>H</sub> tanθ (eq. 8).',
    'Vertical component: a dip needle is used to measure the dip angle α (p. 12); the total field vector relates to the components and the dip angle through cosα = B<sub>H</sub>/B<sub>earth</sub> (eq. 9) and tanα = B<sub>V</sub>/B<sub>H</sub> (eq. 10), from which B<sub>V</sub> = B<sub>H</sub> tanα and then B<sub>E</sub> = √(B<sub>V</sub>² + B<sub>H</sub>²) as in the results section (p. 15).'
  ],
  equations: [
    { html: 'B<sub>coils</sub> = 8Nμ<sub>0</sub>I / (R√125) = K · I', label: '(1,2)', note: 'K: calibration factor — p. 11. Unit: tesla (T)' },
    { html: 'B⃗<sub>E</sub> = B⃗<sub>H</sub> + B⃗<sub>V</sub>', label: '(3)', note: 'Resolution of the Earth’s field — p. 11' },
    { html: 'tanθ = B<sub>V</sub>/B<sub>H</sub> , sinθ = B<sub>V</sub>/B<sub>E</sub> , cosθ = B<sub>H</sub>/B<sub>E</sub>', label: '(4)', note: 'Dip angle θ — p. 11' },
    { html: 'tanθ = B<sub>coil</sub>/B<sub>H</sub> ⟹ B<sub>coil</sub> = B<sub>H</sub> tanθ', label: '(7,8)', note: 'Finding B_H by superposition of the coil field — pp. 11–12' },
    { html: 'cosα = B<sub>H</sub>/B<sub>earth</sub> , tanα = B<sub>V</sub>/B<sub>H</sub>', label: '(9,10)', note: 'Dip needle and angle α — p. 12' },
    { html: 'B<sub>V</sub> = B<sub>H</sub> tanα , B<sub>E</sub> = √(B<sub>V</sub>² + B<sub>H</sub>²)', label: '', note: 'From the results section of the file — pp. 14–15. Unit in the tables: mT' }
  ],
  steps: [
    'Part 1 — Calibrating the arrangement (p. 13):',
    'Connect the circuit as shown in Fig. 6 (file, p. 13).',
    'Turn on the current from the power supply and slowly reduce the resistance of the resistance box to increase the current, recording the teslameter reading B<sub>coil</sub> and the ammeter reading I.',
    'Repeat the previous step several times and record the I and B<sub>coil</sub> readings in a table.',
    'Plot the relation between I and B<sub>coil</sub>.',
    'Calculate the slope of the straight line (per the results section, p. 15: K = slope, in mT/A).',
    'Part 2 — Horizontal component B_H (pp. 13–14):',
    'Place the magnetic compass on the post at the centre of the Helmholtz coils and align the coils so their axis is perpendicular to the compass-needle direction (a ruler on top of the compass helps as a sighting aid); this ensures the coil field B<sub>coil</sub> is perpendicular to the horizontal component of the Earth’s field B<sub>H</sub>.',
    'Turn on the current by closing the switch and slowly reduce the resistance-box resistance until the compass deflects to an angle α of 45°; record B<sub>coil</sub> in a table similar to the file’s table.',
    'Reverse the current direction by flipping the switch and record the deflection angle and B<sub>coil</sub> in the table.',
    'Repeat the previous two steps several times.',
    'Plot B<sub>coil</sub> on the vertical axis against tanθ on the horizontal axis.',
    'Calculate the slope of the straight line; from the equations the slope equals B<sub>H</sub> (B<sub>coil</sub> = B<sub>H</sub> tanθ).',
    'Part 3 — Vertical component and total field (p. 14):',
    'Use a dip needle to measure the dip angle of the Earth’s magnetic field and record it as α.',
    'Substitute the value of α and the B<sub>H</sub> obtained in the previous two parts into B<sub>V</sub> = B<sub>H</sub> tanα to compute B<sub>V</sub>.',
    'Substitute into B<sub>E</sub>² = B<sub>V</sub>² + B<sub>H</sub>² to compute the Earth’s magnetic field B<sub>E</sub>.'
  ],
  resultsTables: [
    { caption: 'Part 1 (p. 14): calibrating the arrangement', headers: ['I (A)', 'B<sub>coil</sub> (mT)'] },
    { caption: 'Part 2 (p. 15): deflection angle', headers: ['θ⁺', 'θ⁻', 'θ<sub>avg</sub>', 'tan θ<sub>avg</sub>', 'B<sub>coil</sub>'] }
  ],
  resultsNotes: [
    'Part 1: K = slope = ……… (mT/A) (p. 15)',
    'Part 2: B<sub>H</sub> = slope = ……… (mT) (p. 15)',
    'Part 3: B<sub>V</sub> = B<sub>H</sub> tanα = ……… (mT), B<sub>E</sub> = √(B<sub>V</sub>² + B<sub>H</sub>²) = ……… (mT) (p. 15)'
  ],
  reference: {
    html: 'B<sub>H</sub> ≈ 30 μT = 0.030 mT (and H<sub>0</sub> = 0.30 Oe)',
    source: 'Value of the horizontal component of the Earth’s field in our region, stated in the file in the background of the tangent galvanometer (TG) experiment (p. 38)'
  },
  images: [
    { src: 'assets/em2.jpg', caption: 'Fig. 5: Experimental set-up for determining the Earth’s magnetic field (p. 13)' },
    { src: 'assets/em2b.jpg', caption: 'Fig. 1: Magnetic field lines generated by the Earth’s internal field and the field orientation (p. 10)' }
  ],
  warnings: [],
  recorded: {
    pdfPage: 2,
    sheetTitle: 'Finding the Magnetic Field',
    tables: [
      {
        caption: 'Readings recorded on the scanned sheet — compass deflection with coil field',
        headers: [
          { label: 'B<sub>coil</sub>', calc: false },
          { label: 'θ₁ (°)', calc: false },
          { label: 'θ₂ (°)', calc: false },
          { label: 'θ̄ (°) — mean', calc: true },
          { label: 'tan θ̄', calc: true }
        ],
        rows: [
          [0.83, 52, 52, 52, 1.27],
          [0.96, 62, 62, 61, 1.80],
          [1, 71, 71, 71, 2.90],
          [null, 73, 73, 73, 3.27],
          [1.56, null, 78, null, 5.33],
          [null, null, 85, 85, 11.43],
          [2.37, 85, 85, 86.5, 16.35],
          [2.95, 86, 87, 87.5, null],
          [3.17, 87, 88, 87.5, null],
          [3.62, 89, 89, 89, 57.28],
          [null, 89, 90, 89.5, null],
          [4.58, 90, 90, 90, ''],
          [5.24, null, 91, null, ''],
          [null, 91, 92, '', ''],
          [6.43, '', '', '', '']
        ]
      }
    ],
    notes: [
      'Constants written at the top of the sheet: N = 157 turns, R = 20 cm, and a calibration-constant calculation ending in ≈ 6.9 (unit as written: Gauss/A) — the K line is partially smudged.',
      'The sheet’s own working below the table computes a slope from B and tanθ differences and a final field value (circled); the digits of the circled result are not reliably legible in the scan.',
      'The B<sub>coil</sub> unit is not clearly written in the sheet header; the file’s table for this experiment uses mT.',
      'The sheet is “جداول.pdf”, page 2. The sheet title (“Finding the Magnetic Field”) and its content match this experiment (superposition of the Helmholtz field on the Earth’s field).'
    ]
  }
},

/* -------------------------------------------------------------- EM6 */
{
  id: 'em6',
  code: 'EM6',
  category: 'em',
  title: 'The tangent galvanometer (TG)',
  titleAr: 'الجلفانومتر الظلي (TG)',
  keywords: ['galvanometer', 'tangent', 'ohm', 'resistance', 'reduction factor', 'compass', 'oersted', 'جلفانومتر', 'ظلي', 'اوم', 'مقاومة', 'معامل الاختزال', 'بوصلة', 'اورستد', 'مغناطيسوميتر'],
  summary: 'An early instrument for measuring small electric currents, working by the tangent law of magnetism; used here to verify Ohm’s law and to determine the reduction factor k and the internal resistance R_g of the galvanometer.',
  sourcePages: 'pp. 37–40',
  sourceDetail: ['Aim, tools, theory: pp. 37–39', 'Methodology: pp. 39–40', 'Results table: p. 40'],
  pdfExtract: { file: 'assets/experiment-em6.pdf', label: 'Open this experiment’s PDF (manual pages 37–40)' },
  aim: [
    'To verify Ohm’s law.',
    'To determine the reduction factor (k) of the given tangent galvanometer.',
    'To determine the internal resistance (R<sub>g</sub>) of the tangent galvanometer.'
  ],
  tools: [
    'Tangent galvanometer (TG).',
    'Resistance box.',
    'Power supply.'
  ],
  theory: [
    'The tangent galvanometer is an early instrument for measuring small electric currents; it consists of a coil of insulated copper wire wound on a non-magnetic circular frame, and it works on the tangent principle of magnetism: when a current passes through the circular coil, a magnetic field H is produced at the centre of the coil, perpendicular to the plane of the coil. The instrument is adjusted so that the horizontal component of the Earth’s field intensity H<sub>0</sub> lies in the plane of the coil; the magnetic needle is then under two perpendicular fields, and if θ is the needle deflection, the tangent law gives H = H<sub>0</sub> tanθ (p. 37, eq. 1).',
    'The horizontal component of the Earth’s field intensity varies around the Earth from 0.25 to 0.65 oersted (Oe); in our region its value is H<sub>0</sub> = 0.30 Oe, and the horizontal component of the Earth’s flux density is B<sub>0</sub> = 30 μT, where 1 Oe = 1000/4π (A/m) ≈ 79.6 A/m, μ<sub>0</sub> = 4π×10<sup>-7</sup> T·m/A and 1 Tesla = 10<sup>4</sup> Gauss (p. 38).',
    'If I is the current in the galvanometer coil of radius r with N turns, the magnetic field intensity produced by the circular coil is H = NI/2r (p. 39, eq. 2). From eqs. (1) and (2): I = 2rH<sub>0</sub>tanθ/N = k tanθ (p. 39, eq. 3), where the reduction factor of the tangent galvanometer is defined as k = 2rH<sub>0</sub>/N (p. 39, eq. 4).',
    'From Ohm’s law: I = E/(R + R<sub>g</sub>) (p. 39, eq. 5), where E is the electromotive force, R<sub>g</sub> the internal resistance of the galvanometer, and R the resistance-box resistance. Combining eqs. (3) and (5), the file reaches relation (6) printed as: cot(θ) = (K/E)R − (K/E)R<sub>g</sub> (pp. 39–40).',
    'Derivation note (for the calculation check): deriving directly from the file’s eqs. (3) and (5): k·tanθ = E/(R + R<sub>g</sub>), hence cotθ = (k/E)·(R + R<sub>g</sub>); i.e. slope = k/E and intercept = (k/E)·R<sub>g</sub>. Eq. (6) is printed in the file with a minus sign before the last term, while the plotting step (pp. 39–40) asks to plot cotθ against R to extract K and R<sub>g</sub> from the graph.',
    'By the right-hand rule for the field inside a current-carrying coil: if you hold the coil with your right hand with your fingers pointing along the current I, the thumb points along the field inside the coil (p. 38).'
  ],
  equations: [
    { html: 'H = H<sub>0</sub> tanθ', label: '(1)', note: 'Tangent law — p. 37' },
    { html: 'H = NI / 2r', label: '(2)', note: 'Field intensity of the circular coil — p. 39' },
    { html: 'I = 2rH<sub>0</sub>tanθ / N = k tanθ', label: '(3)', note: 'Current in terms of the deflection angle — p. 39' },
    { html: 'k = 2rH<sub>0</sub> / N', label: '(4)', note: 'Reduction factor — p. 39. Unit: ampere (A)' },
    { html: 'I = E / (R + R<sub>g</sub>)', label: '(5)', note: 'Ohm’s law for the galvanometer circuit — p. 39' },
    { html: 'cot(θ) = (K/E)R − (K/E)R<sub>g</sub>', label: '(6)', note: 'As printed in the file — pp. 39–40 (see the derivation note above)' },
    { html: 'H<sub>0</sub> = 0.30 Oe , B<sub>0</sub> = 30 μT , 1 Oe = 1000/4π A/m ≈ 79.6 A/m', label: '', note: 'Values and units from the file — p. 38' }
  ],
  steps: [
    'Connect the circuit as shown in Fig. 3A (file, pp. 39–40).',
    'Record the electromotive force E of the battery using the voltmeter.',
    'Adjust the tangent galvanometer so that the coil plane is parallel to the magnetic meridian with the pointer perpendicular to it and the scale reading 0-0 (Fig. 3B).',
    'Choose a suitable resistance from the resistance box and record the two deflection readings θ<sub>1</sub> and θ<sub>2</sub>.',
    'Reverse the switch and record the two readings θ<sub>3</sub> and θ<sub>4</sub>.',
    'Repeat steps 3 and 4 for different resistances.',
    'Plot the resistance R on the horizontal axis against cotθ on the vertical axis.',
    'From the graph, extract the reduction factor and the internal resistance of the tangent galvanometer.'
  ],
  resultsTables: [
    { caption: 'Results table in the file (p. 40)', headers: ['R (Ω)', 'θ<sub>1</sub>', 'θ<sub>2</sub>', 'θ<sub>3</sub>', 'θ<sub>4</sub>', 'θ̄ (degrees)', 'cot θ'] }
  ],
  resultsNotes: [
    'From the graph (cotθ vs R): the slope = K/E gives K, and the intercept gives R<sub>g</sub> (file, pp. 39–40).'
  ],
  reference: {
    html: 'H<sub>0</sub> = 0.30 Oe (≈ 23.87 A/m) and B<sub>0</sub> = 30 μT for our region',
    source: 'Stated in the file, p. 38 — used to compute the theoretical reduction factor k = 2rH<sub>0</sub>/N'
  },
  images: [
    { src: 'assets/em6b.jpg', caption: 'Fig. 3(A): Practical set-up of the tangent galvanometer (TG) circuit (p. 40)' },
    { src: 'assets/em6.jpg', caption: 'Fig. 3(B): The magnetometer (compass) actually used in the experiment (p. 40)' }
  ],
  warnings: [],
  recorded: {
    pdfPage: 5,
    sheetTitle: 'Tangent Galvanometer',
    tables: [
      {
        caption: 'Readings recorded on the scanned sheet — deflection angles for resistance-box values',
        headers: [
          { label: 'R (Ω)', calc: false },
          { label: 'θ₁ (°)', calc: false },
          { label: 'θ₂ (°)', calc: false },
          { label: 'θ₃ (°)', calc: false },
          { label: 'θ₄ (°)', calc: false },
          { label: 'θ̄ (°) — mean', calc: true },
          { label: 'cot θ̄', calc: true }
        ],
        rows: [
          [50, 58, 66, 64, 61, 62.25, 0.53],
          [70, 53, 60, 54, 52, 54.75, 0.71],
          [100, 41, 47, 49, 47, 46.25, 0.96],
          [120, 38, 42, 44, 44, 42, 1.11],
          [150, 33, 35, 39, 37, 36, 1.38],
          [160, 29, 32, 32, 34, 31, 1.67],
          [200, 24, 26, 29, 29, 25.5, 2.1]
        ]
      }
    ],
    notes: [
      'Constants written on the sheet: E = 5.5 V and N = 50 turns. The R value in row 6 is written unclearly (reads like 140 or 160); 160 matches the sheet’s ascending order.',
      'Working on the sheet below the table: a slope ≈ 0.009 from two points of the cotθ–R plot, and an internal-resistance calculation whose written form is partially illegible (an expression equivalent to R<sub>g</sub> = 2KH<sub>0</sub>-type working appears with the numbers 2 × 7 × 0.03 ÷ 50 ≈ 0.84 as written).',
      'The sheet is “جداول.pdf”, page 5. The sheet title matches this experiment (Tangent Galvanometer).'
    ]
  }
},

/* -------------------------------------------------------------- WA1 */
{
  id: 'wa1',
  code: 'WA1',
  category: 'mech',
  title: 'The physical (compound) pendulum',
  titleAr: 'البندول المركب (البندول الفيزيائي)',
  keywords: ['pendulum', 'compound', 'physical', 'gravity', 'acceleration', 'time period', 'oscillation', 'harmonic', 'radius of gyration', 'بندول', 'مركب', 'مادي', 'فيزيائي', 'الجذب', 'عجلة الجذب', 'زمن', 'ذبذبة', 'توافقية', 'نصف قطر الدوران'],
  summary: 'From a study of the oscillation period of a compound pendulum at different suspension points: determine the acceleration due to gravity g, the radius of gyration K₀, and the equivalent simple-pendulum length L.',
  sourcePages: 'pp. 42–51',
  sourceDetail: ['Aim, tools, theory: pp. 42–49', 'Methodology: p. 50', 'Results table: p. 51'],
  pdfExtract: { file: 'assets/experiment-wa1.pdf', label: 'Open this experiment’s PDF (manual pages 42–51)' },
  aim: [
    'To determine the acceleration due to gravity (g).',
    'To determine the radius of gyration (K<sub>0</sub>).',
    'To determine the equivalent simple-pendulum length (L).'
  ],
  tools: [
    'Physical (compound) pendulum.',
    'Stopwatch.'
  ],
  theory: [
    'Periodic motion is any motion that repeats itself in equal time intervals; simple harmonic motion (S.H.M) is periodic motion satisfying two conditions: the acceleration is directly proportional to the displacement, and the force and displacement are in opposite directions (p. 42).',
    'The simple pendulum is used in clocks; it consists of a bob suspended by a string swinging under the Earth’s pull. To find its period we assume: the swing is in an ideal plane, g is constant, air resistance on the system is constant, and the pendulum arm neither bends nor compresses and is massless. The simple-pendulum period = total time ÷ number of oscillations, or from the relation T = 2π√(L/g) (pp. 42–43, eq. 1), where L is the pendulum length and g the acceleration due to gravity (g = 9.8 m/s² in the file, p. 42).',
    'In a simple pendulum the dimensions of the swinging mass are much smaller than the distance between the suspension axis and the centre of gravity; in a compound (physical) pendulum the distance between the centre of gravity of the swinging body and the suspension axis is comparable to the body’s own dimensions (p. 43).',
    'For the compound-pendulum equations we follow its rotational motion: linear velocity v = x/t = 2πr/T = 2πfr = ωr (p. 44, eqs. 2 and 3), where ω is the angular frequency (rad/s), the acceleration a = dv/dt = rα with α the angular acceleration (rad/s²), and the arc–angle relation is x = rθ. The angular momentum of a body of mass m moving in a circular path of radius r: L = m·r·v·sinθ = mr²ω = Iω (p. 45, eqs. 4–6); the moment of inertia I = mr² for a cylindrical shell or a mass hung on a string of length r (eq. 5), and for an extended rigid body I = lim ΣΔm<sub>i</sub>r<sub>i</sub>² = ∫ρr²dV (pp. 45–46, eq. 7).',
    'The parallel-axis theorem simplifies inertia calculations: if I<sub>CM</sub> is the moment of inertia about an axis through the centre of mass, the moment about any parallel axis a distance h away is I = I<sub>CM</sub> + Mh² (p. 46, eq. 8). The radius of gyration K<sub>0</sub> is defined as the radius of a ring whose mass equals the body’s mass about the centre of mass with the same moment of inertia, so: I = mK<sub>0</sub>² + mh² (pp. 46–47, eq. 9).',
    'Rotational motion has a centripetal force F<sub>c</sub> = mv²/r, circumference 2πr = vT, hence v = 2πr/T and a<sub>c</sub> = 4π²r/T = 4π²f² and f = (1/2π)√(a<sub>c</sub>/r); if a<sub>c</sub> = g (the natural acceleration due to gravity), f = (1/2π)√(g/r) (pp. 47–48, eqs. 10–15).',
    'For a body rotating about an axis, torque = force × perpendicular distance from the centre of mass to the rotation axis: torque = ma·r = mr²α = Iα. In the compound pendulum (Fig. 6): the tangential force F<sub>t</sub> = mg sinθ ≈ mgθ (p. 48, eqs. 16 and 17), and the torque about a suspension axis a distance h away: mh²α = mghθ (eq. 18), i.e. Iα = mghθ (eq. 19) and α = (mgh/I)θ (eq. 20). Comparing with the simple-harmonic equation of motion: ω² = mgh/I = (2πf)² (eq. 21), hence T = 2π√(I/mgh) (pp. 48–49, eq. 22).',
    'Substituting the radius-of-gyration equation (9) into (22): T = 2π√((K<sub>0</sub>² + h²)/(gh)) (p. 49, eq. 23). Comparing with the simple-pendulum equation T = 2π√(l/g), the equivalent simple-pendulum length is l = (K<sub>0</sub>² + h²)/h; the simple pendulum whose period equals that of the compound pendulum is called the equivalent simple pendulum (p. 49).',
    'The compound pendulum has two suspension points at distances h<sub>1</sub> and h<sub>2</sub> from the centre of mass with the same period T (p. 49, eq. 24); solving gives the radius of gyration K<sub>0</sub> = √(h<sub>1</sub>h<sub>2</sub>), and substituting: T = 2π√(l/g) with the equivalent length l = h<sub>1</sub> + h<sub>2</sub> (pp. 49–50, eq. 25). The T–h relation is plotted as in Fig. 7 (p. 50).'
  ],
  equations: [
    { html: 'T = 2π √(L/g)', label: '(1)', note: 'Simple-pendulum period — pp. 42–43 (g = 9.8 m/s² as in the file, p. 42)' },
    { html: 'I = I<sub>CM</sub> + Mh²', label: '(8)', note: 'Parallel-axis theorem — p. 46' },
    { html: 'I = mK<sub>0</sub>² + mh²', label: '(9)', note: 'Radius of gyration — pp. 46–47' },
    { html: 'T = 2π √(I/mgh)', label: '(22)', note: 'Period of the compound pendulum — pp. 48–49' },
    { html: 'T = 2π √((K<sub>0</sub>² + h²)/(gh))', label: '(23)', note: 'Substituting (9) into (22) — p. 49' },
    { html: 'l = (K<sub>0</sub>² + h²)/h', label: '', note: 'Equivalent simple-pendulum length — p. 49' },
    { html: 'T = 2π√((K<sub>0</sub>²+h<sub>1</sub>²)/(gh<sub>1</sub>)) = 2π√((K<sub>0</sub>²+h<sub>2</sub>²)/(gh<sub>2</sub>))', label: '(24)', note: 'Two suspension points with equal periods — p. 49' },
    { html: 'K<sub>0</sub> = √(h<sub>1</sub>h<sub>2</sub>) , l = h<sub>1</sub> + h<sub>2</sub>', label: '(25)', note: 'pp. 49–50. Units: cm in the file’s tables' },
    { html: 'g = 4π²l / T²', label: '', note: 'Rearranged from the file’s T = 2π√(l/g) — used in the calculation' }
  ],
  steps: [
    'Adjust the physical pendulum vertically so it is fixed by the screw at its centre of mass.',
    'Start with the first part of the pendulum: insert the screw in the first notch from the centre of mass and record it as h (each h equals 5 cm), then let it oscillate through a small angle.',
    'Measure the time for ten complete oscillations T<sub>10</sub> and divide it by 10 to obtain the period T.',
    'Repeat the previous two steps for the following notches and record your measurements in a table.',
    'Reverse the physical pendulum and repeat all the previous steps for the second part.',
    'Plot the relation between h on the horizontal axis and T on the vertical axis (as in the file’s figure).',
    'Calculate the required quantities from the graph.'
  ],
  resultsTables: [
    { caption: 'Part 1 (p. 51)', headers: ['h (cm)', 'T<sub>10</sub> (s)', 'T (s)'] },
    { caption: 'Part 2 (p. 51)', headers: ['h (cm)', 'T<sub>10</sub> (s)', 'T (s)'] }
  ],
  resultsNotes: [
    'L = ……… cm, K = ……… cm, g = ……… cm/s² (p. 51)'
  ],
  reference: {
    html: 'g = 9.8 m/s² = 980 cm/s²',
    source: 'Stated in the file within the experiment’s theory (p. 42)'
  },
  images: [
    { src: 'assets/wa1.jpg', caption: 'Fig. 2: Schematic illustration of the compound pendulum (p. 44)' },
    { src: 'assets/wa1b.jpg', caption: 'Fig. 7: Relation between the time T and the distance h between the oscillation point and the centre of mass (p. 50)' }
  ],
  warnings: [],
  recorded: {
    pdfPage: 7,
    sheetTitle: 'The Physical Pendulum',
    tables: [
      {
        caption: 'Readings recorded on the scanned sheet — Part 1',
        headers: [
          { label: 'h (cm)', calc: false },
          { label: 'T₁₀ (s)', calc: false },
          { label: 'T = T₁₀/10 (s)', calc: true }
        ],
        rows: [
          [5, 32.99, 3.299],
          [10, 21.76, 2.176],
          [15, 18.31, 1.831],
          [20, null, null],
          [25, 15.97, 1.597],
          [30, null, null],
          [35, null, null],
          [40, 15.79, 1.579],
          [45, 15.34, 1.534],
          [50, 16.32, 1.632],
          [55, null, null]
        ]
      },
      {
        caption: 'Readings recorded on the scanned sheet — Part 2',
        headers: [
          { label: 'h (cm)', calc: false },
          { label: 'T₁₀ (s)', calc: false },
          { label: 'T = T₁₀/10 (s)', calc: true }
        ],
        rows: [
          [5, 31.26, 3.126],
          [10, 22.29, 2.229],
          [15, null, null],
          [20, 16.84, 1.684],
          [25, 15.99, 1.599],
          [30, 15.77, 1.577],
          [35, 15.55, 1.55],
          [40, 15.75, 1.575],
          [45, 15.87, 1.587],
          [50, 16.25, 1.625],
          [55, null, 1.66]
        ]
      }
    ],
    notes: [
      'Working on the sheet below the tables (as written): h₁ = (25 + 25)/2 = 25 cm and h₂ = (45 + 45)/2 = 45 cm — the two equal-period suspension points taken from the two parts; l = h₁ + h₂ = 70 cm; then g = 4π²l/T² with T = 1.6 s, giving the circled result read as 1079 (in cm/s²; one earlier reading pass suggested 979 — the last digits are uncertain in the scan).',
      'The sheet is “جداول.pdf”, page 7. The sheet title matches this experiment (The Physical Pendulum).'
    ]
  }
},

/* -------------------------------------------------------------- WA3 */
{
  id: 'wa3',
  code: 'WA3',
  category: 'optics',
  title: 'Diffraction of light at a single slit',
  titleAr: 'انعراج الضوء عند شق مفرد',
  keywords: ['diffraction', 'slit', 'laser', 'huygens', 'fraunhofer', 'intensity', 'fringe', 'he-ne', 'detector', 'انعراج', 'شق', 'ليزر', 'هويجنز', 'فراونهوفر', 'شدة', 'هدب', 'كاشف'],
  summary: 'Measure the width of a single slit from the intensity distribution of its diffraction pattern, using a He-Ne laser and a photodetector with amplifier, and plot the intensity–position relation.',
  sourcePages: 'pp. 69–76',
  sourceDetail: ['Aim, tools, theory: pp. 69–74', 'Methodology: p. 74', 'Results: pp. 75–76'],
  pdfExtract: { file: 'assets/experiment-wa3.pdf', label: 'Open this experiment’s PDF (manual pages 69–76)' },
  aim: [
    'To measure the width of a given slit.',
    'To measure the intensity distribution of the slit diffraction pattern and of the edge pattern.'
  ],
  tools: [
    'Adjustable slit.',
    'Control unit for Si-photodetector.',
    'Digital multimeter.',
    'He-Ne laser, 1.0 mW at 220 V AC.',
    'Lens holder.',
    'Si-photodetector with amplifier.',
    'Metal screen 300 × 300 mm.',
    'Fixed lens of focal length f = −50 mm.'
  ],
  theory: [
    'Diffraction is the bending of light around a sharp obstacle edge; when light passes through a slit whose width is comparable to its wavelength, alternating dark and bright fringes appear on a screen in front of the slit — this is single-slit diffraction (p. 69).',
    'By Huygens’ principle: when light reaches the slit, secondary wavelets arise from every point in it, all starting in phase and propagating in all directions; each wavelet travels a different distance to reach any point on the screen, so the wavelets arrive with phase differences and interfere constructively (reinforcement) or destructively (cancellation) (pp. 69–70).',
    'A simple geometrical explanation for the parallel fringes behind the slit: divide the wavefront inside the slit into two equal halves; at a certain angle each wavelet in the second half has a partner in the first half with an optical path difference of exactly half a wavelength, so all wavelets cancel at the observation point because their phase difference is 180°; wavelet (1) in the upper half interferes destructively with wavelet (1) from the slit centre, (2) with (2), (3) with (3), and so on (pp. 69–70, Fig. 1).',
    'The same happens at any angle where the slit can be divided into an even number of strips such that each strip has a half-wavelength path difference with its neighbour; this yields the condition for dark fringes θ<sub>min</sub> (pp. 70–71): W sinθ<sub>min</sub> = mλ (eq. 1) or β = mπ (eq. 2), where m = ±1, ±2, …, W is the path difference between the two wavelets, β the phase difference, λ the wavelength of the incident light and m the fringe order. From these the file writes β = W sinθ<sub>min</sub>/λ (eq. 3).',
    'If instead the number of 180°-phase-shifted strips is odd, one strip remains uncancelled and an intensity maximum appears at angles θ<sub>max</sub> (p. 71): W sinθ<sub>max</sub> = (m + 1/2)λ (eq. 4) or β = mπ (eq. 5) as printed in the file, hence β = W sinθ<sub>max</sub>/λ (eq. 6), and the general form as in the file: β = W sinθ/λ (p. 71, eq. 7).',
    'Mathematically, the electric field at an observation point is the sum of all wavelets from the wavefront inside the slit; the sum turns into an integral of closely spaced sources, and squaring it gives the intensity at point P by the Fraunhofer equation: I = I<sub>0</sub>(sin(β)/β)², where I<sub>0</sub> is the maximum intensity at θ = 0 (pp. 72–73, eq. 7). The intensity indeed vanishes when eq. (1) holds, and a maximum is expected (to good approximation) whenever the argument of the sine is an odd multiple of π/2, consistent with eq. (4) (pp. 72–73).',
    'The intensity distribution as a function of position on a line parallel to the slit plane is shown in Fig. 4 (pp. 73–74), and the slit width follows from the file’s equation: w = (m + 1/2)λ / sinθ (eq. 8), where sinθ = x<sub>m</sub>/√(x<sub>m</sub>² + D²) (eq. 9), x<sub>m</sub> being the distance between the central maximum and fringe number m, and D the distance from slit to screen.'
  ],
  equations: [
    { html: 'W sinθ<sub>min</sub> = mλ', label: '(1)', note: 'Condition for dark fringes — pp. 70–71. m = ±1, ±2, …' },
    { html: 'W sinθ<sub>max</sub> = (m + 1/2)λ', label: '(4)', note: 'Condition for bright fringes — p. 71' },
    { html: 'β = W sinθ / λ', label: '(7)', note: 'General phase difference as printed in the file — p. 71' },
    { html: 'I = I<sub>0</sub> ( sin(β) / β )²', label: '(7)', note: 'Fraunhofer intensity distribution — pp. 72–73' },
    { html: 'w = (m + 1/2)λ / sinθ', label: '(8)', note: 'Slit width calculation — p. 73. Unit: m or mm' },
    { html: 'sinθ = x<sub>m</sub> / √(x<sub>m</sub>² + D²)', label: '(9)', note: 'From the path geometry — pp. 73–74' }
  ],
  steps: [
    'Connect the circuit as shown in Fig. 5 (file, p. 75).',
    'Turn on the laser source and let the laser beam cross the photodetector.',
    'Record the ammeter reading I<sub>0</sub> (as an indication of the light intensity without the slit).',
    'Record the ammeter reading I (indicating the light intensity) and the distance d, noting that step (3) appears twice in the file and is merged here.',
    'Repeat the previous step several times and record your results.',
    'Plot the relation between (I/I<sub>0</sub>) and (d) so that it resembles Fig. 6 in the file (p. 76).',
    'Calculate the single-slit width using eqs. (8) and (9).'
  ],
  resultsTables: [
    { caption: 'Results table in the file (p. 76)', headers: ['I (mA)', 'X (mm)'] }
  ],
  resultsNotes: [
    'I<sub>0</sub> = …………… mA (p. 76)',
    'sinθ = x<sub>m</sub>/√(x<sub>m</sub>² + D²) = ……… (p. 76)',
    'w = (m + 1/2)λ / sinθ = ……… (p. 76)'
  ],
  reference: null, /* no numeric reference for the width in the file, and the laser wavelength is not stated there */
  images: [
    { src: 'assets/wa3.jpg', caption: 'Fig. 5: Experimental set-up for diffraction of light at a single slit (p. 75)' }
  ],
  warnings: [],
  recorded: {
    pdfPage: 6,
    sheetTitle: 'Diffraction of light at a single slit',
    tables: [
      {
        caption: 'Readings recorded on the scanned sheet — intensity readings at fringe orders m',
        headers: [
          { label: 'm', calc: false },
          { label: 'x<sub>m</sub> (mm)', calc: false },
          { label: 'I (mA)', calc: false }
        ],
        rows: [
          [0, 0, null],
          [1, 1, 18],
          [2, 2, 1.9],
          [3, 3, null]
        ]
      }
    ],
    notes: [
      'Constants and working written on the sheet (as written): λ = 632.5 nm; D = 54.5 cm; sinθ computed from x<sub>m</sub> = 1 mm and D; and the slit width w = (m + ½)λ/sinθ = 5.27×10⁻⁴ m = 0.527 mm. The order m = 1 is circled on the sheet (it is the one used in the calculation).',
      'The first and last I values are written unclearly in the scan (the first reads as 114.8 or 111.8 mA; the last as 0.2 or 0.92 mA) — they are left as unclear rather than guessed.',
      'The sheet is “جداول.pdf”, page 6. The sheet title matches this experiment.'
    ]
  }
},

/* -------------------------------------------------------------- WA4 */
{
  id: 'wa4',
  code: 'WA4',
  category: 'optics',
  title: 'Diffraction grating',
  titleAr: 'محزوز الانعراج',
  keywords: ['grating', 'diffraction', 'spectrometer', 'wavelength', 'mercury', 'order', 'spectrum', 'telescope', 'collimator', 'محزوز', 'انعراج', 'مقياس الطيف', 'طول الموجه', 'طول الموجة', 'زئبق', 'رتبة', 'طيف'],
  summary: 'Determine the wavelength of monochromatic light with a diffraction grating and a spectrometer, and compute the light’s frequency, period, and energy in joules and electron-volts.',
  sourcePages: 'pp. 77–83',
  sourceDetail: ['Aim, tools, theory: pp. 77–80', 'Methodology: p. 81', 'Results: pp. 82–83'],
  pdfExtract: { file: 'assets/experiment-wa4.pdf', label: 'Open this experiment’s PDF (manual pages 77–83)' },
  aim: [
    'Determination of the wavelength of monochromatic light.',
    'Determination of the energy of the light in joules and in electron-volts.'
  ],
  tools: [
    'Diffraction grating.',
    'Spectrometer.',
    'Telescope.',
    'Collimator.',
    'Eyepiece.',
    'Mercury arc lamp.'
  ],
  theory: [
    'A diffraction grating is a very large number of parallel slits (lines), all of the same width (d) and equally spaced; gratings are made by using a diamond tip to scratch a large number of equally spaced apertures (lines) on a glass or metal surface, and they are used to produce optical spectra by diffracting reflected or transmitted light (p. 77). Fig. 1 in the file is a real photograph of a grating containing 600 lines/mm.',
    'When light from a bright, small source passes through a diffraction grating, a large number of sources are generated; the narrow gap between each pair of adjacent lines becomes an independent source, and these are coherent sources emitting waves in phase with the same wavelength, each sending waves in all directions; on a screen a distance D away, points whose path differences from these sources are whole multiples of λ show bright fringes (p. 78, Fig. 2).',
    'The difference between grating diffraction (many slits) and the double-slit experiment: the grating produces a number of principal maxima with weaker maxima between them, on both sides of the central maximum, governed by a law similar to the two-slit interference law (pp. 78–79).',
    'The principal maxima (from constructive interference) appear on both sides of the central maximum; from Fig. 3 in the file: path difference ΔL = nλ (eq. 1) and nλ = d sinθ (eq. 2), where n is the diffraction order = 0, 1, 2, 3…, θ the diffraction angle, and d the distance between each pair of adjacent lines (p. 79).',
    'If N is the number of lines per mm of the grating, the distance d between each pair of adjacent lines is d = 1/N mm (p. 79, eq. 3).',
    'Description of the apparatus: the spectrometer has wide applications from analysing the components of stars to studying atomic structure; a precise student version consists of three basic components: collimator, diffraction grating and telescope. Light enters through a narrow slit placed at the principal focus of the collimating lens and exits as a thin parallel beam, ensuring all light from the slit falls on the grating at a single angle of incidence; gratings with different d separate light at different diffraction angles, and the telescope is set to infinity to collect the diffracted parallel beam and can be rotated to measure angles with high precision, with two vernier readings on opposite sides that can be treated as two different scales (p. 80).'
  ],
  equations: [
    { html: 'ΔL = nλ', label: '(1)', note: 'Path difference at the maxima — p. 79' },
    { html: 'nλ = d sinθ', label: '(2)', note: 'Condition for principal maxima — p. 79. n = 0,1,2,3… and θ the diffraction angle' },
    { html: 'd = 1/N mm', label: '(3)', note: 'Grating constant when N is in lines/mm — p. 79' },
    { html: 'θ = (θ<sub>L</sub> + θ<sub>R</sub>) / 2', label: '', note: 'Average of the left and right angles — p. 81' },
    { html: 'λ = d sinθ / n', label: '', note: 'Wavelength calculation — p. 81' },
    { html: 'F = C / λ  (Hertz)', label: '', note: 'Frequency — p. 81 (C is the speed of light; its numeric value is not stated in the file)' },
    { html: 'T = 1 / F  (sec)', label: '', note: 'Period — p. 81' },
    { html: 'E = h·F , 1 eV = 1.6 × 10<sup>-19</sup> J', label: '', note: 'Light energy — p. 81 (h is Planck’s constant; the 1 eV value is in the file, h’s numeric value is not)' }
  ],
  steps: [
    'Adjust the collimator and telescope for parallel rays in the usual way, and observe the direct image of the slit (as in Fig. 5 of the file).',
    'Place the grating with its face perpendicular to the incoming light from the source.',
    'Observe the first diffraction image (keeping the slit as narrow as possible).',
    'Set the cross-hairs on a particular line of the spectrum on the right side and measure its angle θ<sub>R</sub>, then on the same line on the left side and measure its angle θ<sub>L</sub> (the diffraction angle, Fig. 6).',
    'θ = (θ<sub>L</sub> + θ<sub>R</sub>)/2.',
    'Calculate the wavelength from λ = d sinθ/n, where d is the grating constant.',
    'Calculate the frequency from F = C/λ hertz.',
    'Calculate the period T from T = 1/F seconds.',
    'Calculate the light energy E from E = hF, where h is Planck’s constant and 1 eV = 1.6×10<sup>-19</sup> J.'
  ],
  resultsTables: [
    { caption: 'Results table in the file (p. 82)', headers: ['d (m)', '1/d (cm<sup>-1</sup>)', 'θ<sub>R</sub>', 'θ<sub>L</sub>', 'θ', 'sinθ'] }
  ],
  resultsNotes: [
    'λ = slope / n = ……… (p. 83)'
  ],
  reference: null, /* no numeric reference wavelength in the file */
  images: [
    { src: 'assets/wa4.jpg', caption: 'Fig. 4: The spectrometer and its components (p. 80)' },
    { src: 'assets/wa4b.jpg', caption: 'Fig. 1: Real photograph of a diffraction grating containing 600 lines/mm (p. 77)' }
  ],
  warnings: [],
  recorded: {
    pdfPage: 1,
    sheetTitle: 'Diffraction Grating',
    tables: [
      {
        caption: 'Readings recorded on the scanned sheet — left/right diffraction angles',
        headers: [
          { label: 'N (as written)', calc: false },
          { label: 'd', calc: true },
          { label: 'λ', calc: true },
          { label: 'θ<sub>L</sub>', calc: false },
          { label: 'θ<sub>R</sub>', calc: false },
          { label: 'θ = (θ<sub>L</sub>+θ<sub>R</sub>)/2', calc: true },
          { label: 'sinθ', calc: true }
        ],
        rows: [
          [null, null, null, 20, 20, 20, 0.34],
          [null, '', '', 17.5, 17, 17.25, 0.29],
          [null, '', '', null, null, 32.5, 0.54],
          [null, '', '', 9, 8.5, 8.75, 0.15]
        ]
      }
    ],
    notes: [
      'Formulas written on the sheet: d sinθ = mλ, and E = hc/λ with h = 6.6×10⁻³⁴ J·s and c = 3×10⁸ m/s; a note “inch = 2.54 cm” is written beside the grating-constant working. The N and d columns of the table are heavily overwritten in the scan and could not be read reliably (fragments read like 1500 / 5000 / 1000 and 6.6×10⁻⁴ with the last row annotated “green”); they are left as unclear rather than guessed.',
      'A graph is drawn on the sheet with the vertical axis labelled eV and the horizontal axis 1/λ; the final energy result written beside it reads ≈ 1.92 eV (equivalently ~3.1×10⁻¹⁹ J) — the exponent digits are partly smudged.',
      'The sheet is “جداول.pdf”, page 1. The sheet title matches this experiment (Diffraction Grating).'
    ]
  }
},

/* -------------------------------------------------------------- WA6 */
{
  id: 'wa6',
  code: 'WA6',
  category: 'optics',
  title: 'Newton’s rings',
  titleAr: 'حلقات نيوتن',
  keywords: ['newton', 'rings', 'interference', 'lens', 'sodium', 'radius of curvature', 'microscope', 'film', 'air', 'نيوتن', 'حلقات', 'تداخل', 'عدسة', 'صوديوم', 'نصف قطر التكور', 'ميكروسكوب', 'غشاء', 'هوائي'],
  summary: 'Study the formation of Newton’s rings in the air film between a plano-convex lens and a flat glass plate, and compute the radius of curvature of the lens from the diameters of the dark rings.',
  sourcePages: 'pp. 90–95',
  sourceDetail: ['Aim, tools, apparatus description, theory: pp. 90–94', 'Methodology and result: pp. 94–95'],
  pdfExtract: { file: 'assets/experiment-wa6.pdf', label: 'Open this experiment’s PDF (manual pages 90–95)' },
  aim: [
    'To study the formation of Newton’s rings in the air film.',
    'To calculate the radius of curvature of a plano-convex lens.'
  ],
  tools: [
    'Monochromatic light source (sodium lamp).',
    'Plano-convex lens.',
    'Thin glass plate.',
    'Convex lens.',
    'A travelling microscope.'
  ],
  theory: [
    'Apparatus description: light from the monochromatic source (the sodium lamp) is allowed to fall on a convex lens through a wide opening that makes it a nearly parallel beam; it falls on a glass plate inclined at 45° to the vertical and is reflected from its lower surface; with a variable-thickness air film formed between the glass plate and a large-radius convex lens, interference fringes are seen directly through a travelling microscope — the fringes are concentric circles (p. 90, Fig. 1).',
    'Theory: the convex lens is placed with its curved surface on the flat glass plate so that a thin, variable-thickness air film is trapped between them. The monochromatic light (sodium lamp) is converted into a parallel beam by a short-focus convex lens L<sub>1</sub>, falls on a flat glass plate inclined at 45° to the vertical, and is reflected onto lens L<sub>2</sub>; interference occurs between the rays reflected from the upper and lower surfaces of the wedge-shaped air film, producing circular fringes (alternately dark and bright) called Newton’s rings (p. 91).',
    'The centre is dark because at the centre the lens touches the glass plate and the air-film thickness there is zero; by Stoke’s rule a phase change (path difference) occurs on reflection at the lower surface of the film because the ray goes from a less dense to a denser medium. Moving outward from the centre the film thickness increases gradually, and the thickness is the same along each circle centred on the contact point; the fringes are therefore concentric circles centred in the air film, viewed with a low-magnification travelling microscope (pp. 91–92).',
    'For normal incidence of monochromatic light, the path difference between the reflected rays is approximately 2μt, where μ is the refractive index of the air film and t its thickness (p. 93). For a bright fringe: 2μt = (n + 1/2)λ (eq. 1), and for a dark fringe: 2μt = nλ (eq. 2), where n = 0, 1, 2, 3… (p. 93).',
    'For fringe number n (bright or dark), geometry relates the ring diameter D<sub>n</sub>, the film thickness t and the radius of curvature R: D<sub>n</sub>²/4 + (R − t)² = R² (eq. 3), and neglecting t² this becomes D<sub>n</sub>² = 8tR (eq. 4) (p. 93).',
    'Substituting the fringe equations into (4): D<sub>n</sub>² = 4(n + 1/2)λR/μ for the bright fringe number n (eq. 5), and D<sub>n+m</sub>² = (n + m + 1/2)λR/μ for the bright fringe number (n+m) (eq. 6); likewise from the dark-fringe equations: D<sub>n</sub>² = 4nλR/μ (eq. 7) and D<sub>n+m</sub>² = 4(n + m)λR/μ (eq. 8) (pp. 93–94).',
    'Thus for bright and dark fringes alike: R = μ(D<sub>n+m</sub>² − D<sub>n</sub>²)/(4mλ) (eq. 9); and since μ = 1 for the air film: D<sub>n</sub>² = 4λRn where n = 0, 1, 2, 3… (eq. 10) (p. 94).'
  ],
  equations: [
    { html: '2μt = (n + 1/2)λ', label: '(1)', note: 'Condition for bright fringes — p. 93' },
    { html: '2μt = nλ', label: '(2)', note: 'Condition for dark fringes — p. 93' },
    { html: 'D<sub>n</sub>²/4 + (R − t)² = R² ⟹ D<sub>n</sub>² = 8tR', label: '(3,4)', note: 'Air-film geometry (neglecting t²) — p. 93' },
    { html: 'D<sub>n</sub>² = 4nλR/μ', label: '(7)', note: 'Dark fringe number n — pp. 93–94' },
    { html: 'R = μ (D<sub>n+m</sub>² − D<sub>n</sub>²) / (4mλ)', label: '(9)', note: 'p. 94. m: order difference between the two rings' },
    { html: 'D<sub>n</sub>² = 4λRn', label: '(10)', note: 'For air μ = 1; the slope of the D²–n line equals 4λR — p. 94' },
    { html: 'λ = 589.3 nm', label: '', note: 'Wavelength of the sodium source as stated in the file — p. 94' }
  ],
  steps: [
    'Adjust the travelling microscope to a vertical axis and arrange the apparatus as in Fig. 1a, focusing the microscope on the air film until Newton’s rings are clearly seen.',
    'Adjust the glass plate G<sub>1</sub> for maximum clarity of the contact point of lens L with the glass plate G (and hence maximum clarity of the rings); in this position G<sub>1</sub> is at 45° to the incident beam.',
    'Move the microscope vernier to the right of the first dark fringe n = 1 and record the vernier reading D<sub>1R</sub>, then move the vernier to the left of the first dark fringe and record reading D<sub>1L</sub>; then compute D<sub>1</sub> = D<sub>1R</sub> − D<sub>1L</sub>.',
    'Repeat step (3) for the higher-order dark fringes and record the results in a table.',
    'Plot the relation between D<sub>n</sub>² and n; the straight line has slope 4λR, from which the radius of curvature R is computed (with λ = 589.3 nm).'
  ],
  resultsTables: [
    { caption: 'Results section in the file (pp. 94–95): readings table not shown/blank in the file', headers: ['n', 'D<sub>R</sub>', 'D<sub>L</sub>', 'D<sub>n</sub> = D<sub>R</sub> − D<sub>L</sub>', 'D<sub>n</sub>²'] }
  ],
  resultsNotes: [
    'Result method in the file: plot D<sub>n</sub>² against n; slope = 4λR, from which R is computed (p. 94).'
  ],
  reference: {
    html: 'λ = 589.3 nm for the sodium source',
    source: 'Stated in the file (p. 94) — used in the calculation'
  },
  images: [
    { src: 'assets/wa6.jpg', caption: 'Fig. 1: (a) Experimental set-up for observing Newton’s rings (b) Newton’s rings (p. 91)' }
  ],
  warnings: [],
  recorded: {
    pdfPage: 8,
    sheetTitle: '(no title written on the sheet — identified by its content: dark-ring diameters and the Newton’s rings working)',
    tables: [
      {
        caption: 'Readings recorded on the scanned sheet — dark-ring diameters (no title on the sheet)',
        headers: [
          { label: 'n', calc: false },
          { label: 'D<sub>R</sub> (mm)', calc: false },
          { label: 'D<sub>L</sub> (mm)', calc: false },
          { label: 'D = D<sub>R</sub> − D<sub>L</sub> (mm)', calc: true },
          { label: 'D²', calc: true }
        ],
        rows: [
          [1, 46.58, 47.61, 1.03, 1.06],
          [2, null, 48.84, 2.41, 5.81],
          [3, 46.04, 48.69, 2.65, 7.02],
          [4, null, 48.61, 3.65, 13.32],
          [5, null, 49.38, 4.08, 16.65]
        ]
      }
    ],
    notes: [
      'This sheet carries no handwritten title; it is matched to Newton’s rings by its content (columns n, D<sub>R</sub>, D<sub>L</sub>, D, D² and the slope/radius working below the table, which matches this experiment’s result method). The D and D² columns on the sheet are self-consistent; the D<sub>R</sub> digits for rings 2, 4 and 5 are overwritten in the scan and left as unclear (the legible fragments do not let a single reliable reading be chosen).',
      'Working on the sheet (as written): slope = (D₂² − D₁²)/(n₂ − n₁) = 2.38×10⁻⁶ (unit as written); then R = slope/(4λ) with λ taken as 6000×10⁻¹⁰ m on the sheet, giving a final value read as 1.466 (unit as written: m) — last digits uncertain.',
      'The sheet is “جداول.pdf”, page 8.'
    ]
  }
},

/* -------------------------------------------------------------- WA7 */
{
  id: 'wa7',
  code: 'WA7',
  category: 'optics',
  title: 'Michelson interferometer',
  titleAr: 'مقياس تداخل ميكلسون',
  keywords: ['michelson', 'interferometer', 'laser', 'fringe', 'mirrors', 'beam splitter', 'wavelength', 'he-ne', 'phywe', 'ميكلسون', 'تداخل', 'ليزر', 'هدب', 'مرايا', 'مرآة', 'فاصل الحزم', 'الطول الموجي'],
  summary: 'Study the circular interference pattern produced by a Michelson interferometer with a widened laser beam, and measure the wavelength of a He-Ne laser by counting fringes passing while one mirror moves a known distance.',
  sourcePages: 'pp. 96–101',
  sourceDetail: ['Aim, tools, theory: pp. 96–99', 'Methodology (preparation and measurement): p. 100', 'Results and warnings: p. 101'],
  pdfExtract: { file: 'assets/experiment-wa7.pdf', label: 'Open this experiment’s PDF (manual pages 96–101)' },
  aim: [
    'To study and observe the interference pattern produced by a Michelson interferometer.',
    'To measure the wavelength of a He-Ne laser.'
  ],
  tools: [
    'The PHYWE Michelson interferometer.'
  ],
  theory: [
    'The interferometer splits a light beam into two parts and then recombines them to form an interference pattern; the instrument can measure wavelengths or other lengths with great precision, because a large, precisely measurable displacement of one mirror corresponds to an exactly countable number of light wavelengths (p. 96).',
    'In the simplified diagram (Fig. 1): monochromatic light passes through the beam splitter, producing two perpendicular beams of equal intensity, which reflect off two separate mirrors placed — deliberately — at different distances from the beam splitter; the mirrors are adjusted so the beam reflects back along its own path. When the two beams return and recombine at the beam splitter they interfere; whether the interference is constructive or destructive depends on their relative phase, set by the path difference 2d (pp. 96–97).',
    'In constructive interference the amplitudes of the two waves add to give a beam of maximum intensity on the screen, with the condition for maximum constructive interference: 2d = mλ (eq. 1), where m is an integer and λ the wavelength of the incident light; when the path difference is a whole multiple of the wavelength the recombined beams are in phase (both come from the same source) and the resulting amplitude is the sum of the two. In destructive interference the beams cancel; the condition for maximum destruction: 2d = (m + 1/2)λ (eq. 2); when the path difference is an odd half multiple of the wavelength the beams are exactly out of phase, and since their amplitudes are equal the resulting amplitude is zero (p. 97).',
    'Moving one mirror changes the path difference and relative phase; moving mirror 2 slowly toward the light source, the laser spot on the screen appears, reaches maximum brightness, dims, and disappears with each increase of the path difference by one wavelength (p. 98).',
    'In practice it is better to use a widened beam instead of a thin laser beam: in the laboratory a convex lens spreads the laser light, and the interferometer then produces an interference pattern on the screen instead of a single point; the path difference here depends on the beam angle θ and becomes 2d·cosθ; with constructive and destructive angles present, circular fringes appear, and the condition for constructive interference becomes: 2d cosθ = mλ (eq. 3) (pp. 98–99).'
  ],
  equations: [
    { html: '2d = mλ', label: '(1)', note: 'Condition for maximum constructive interference — p. 97' },
    { html: '2d = (m + 1/2)λ', label: '(2)', note: 'Condition for maximum destructive interference — p. 97' },
    { html: '2d cosθ = mλ', label: '(3)', note: 'Constructive condition for the widened beam in terms of the beam angle θ — pp. 98–99' },
    { html: 'slope = d/m = λ/2 ⟹ λ = 2 × slope', label: '', note: 'From the results section of the file — p. 101' }
  ],
  steps: [
    'Preparation (p. 100):',
    'Fix the interferometer about 30 cm from the laser source, using the longer rod inside the interferometer.',
    'The laser beam must meet the semi-silvered mirror at 45°.',
    'Two patches of light will be seen on a screen perpendicular to the incident light; use the adjusting screws to superimpose the two patches exactly.',
    'Place a lens (f = 20 mm) midway between the laser and the interferometer to widen the laser beam.',
    'Fine-adjust with the adjusting screws until the interference pattern takes the required centred circular form.',
    'Measurement steps (wavelength of the laser source) (p. 100):',
    'Turn the micrometer roughly one full turn (clockwise or counter-clockwise).',
    'Then turn it in the same direction enough to see m fringes pass a fixed point on the screen (m should be at least 20).',
    'Count the number of micrometer divisions corresponding to the m fringes.',
    'Record the distance d moved by the mirror and the number of fringes m passing the fixed marked point on the screen.',
    'Repeat the measurement 8 times for different d values.',
    'Plot d against the fringe count m.'
  ],
  resultsTables: [
    { caption: 'Results table in the file (pp. 100–101)', headers: ['d (m)', 'm (number of counted fringes)'] }
  ],
  resultsNotes: [
    'slope = d/m = λ/2 ⟹ λ = 2 × slope (p. 101)'
  ],
  reference: null, /* no numeric reference for the laser wavelength in the file */
  images: [
    { src: 'assets/wa7.jpg', caption: 'Fig. 1: Schematic diagram of the Michelson interferometer (p. 97)' }
  ],
  warnings: [
    'Caution (p. 101): handle the optical components with great care — never touch the mirrors, lenses, beam splitters or any optical surface with your bare hands; fingerprints degrade the performance of these optical elements and spoil your data.',
    'Warning (p. 101): take care when operating the laser; the eye cannot tolerate laser light — take all necessary precautions so no stray rays leave the experiment area and reach your retina, a colleague’s, or anyone else’s.'
  ],
  recorded: {
    pdfPage: 3,
    sheetTitle: 'Michelson Interferometer',
    tables: [
      {
        caption: 'Readings recorded on the scanned sheet — fringe counts and mirror displacement',
        headers: [
          { label: 'N (fringe count)', calc: false },
          { label: 'd (mm)', calc: false }
        ],
        rows: [
          [20, null],
          [25, null],
          [30, null],
          [35, null],
          [40, null],
          [45, null]
        ]
      }
    ],
    notes: [
      'The fringe-count column on the sheet reads 20, 25, 30, 35, 40, 45 (the first entries appear crossed out and may include 50). The paired d values are written faintly and were read differently on different passes of the scan, so they are left as unclear rather than guessed; a starting-reading note (d₀, read as 3.295 or 3.95 mm) is also only partially legible.',
      'Working on the sheet (as written): slope = (d₂ − d₁)/(N₂ − N₁); λ = 2 × slope = 0.0004 mm; then λ = 0.0004 × 10⁶ → 400 (nm, written as “N m” on the sheet).',
      'The sheet is “جداول.pdf”, page 3. The sheet title matches this experiment (Michelson Interferometer).'
    ]
  }
}
];

/* Category labels */
const CATEGORY_LABELS = { em: 'Electromagnetism', optics: 'Optics & Waves', mech: 'Mechanics' };

/* ============================================================================
   4) CHECKERS — result-checking engines
   Each engine uses only the equations in the experiments file and returns:
   calculation steps + outputs with units + comparison with the reference value
   (when the file provides one). No eval is ever used; every calculation is an
   explicit function.
   ============================================================================ */
const CHECKERS = {

/* ---------------- EM1: experimental B vs theoretical ---------------- */
em1: {
  desc: 'Enter the experiment data to compute the theoretical value from the file’s eq. (3) and compare it with your experimental value, including the error percentage (aim 2 — p. 5).',
  fields: [
    { id: 'I', label: 'Current in the coils I', unit: 'A', hint: '' },
    { id: 'N', label: 'Number of turns N', unit: 'turns', hint: '' },
    { id: 'R', label: 'Coil radius R', unit: 'cm', hint: 'converted internally to metres' },
    { id: 'Bexp', label: 'Maximum experimental flux B<sub>max</sub><sup>Exp</sup>', unit: 'Gauss', hint: 'Hall-probe reading at z = 0' }
  ],
  rows: null,
  compute(v) {
    const Rm = v.R / 100;
    const BthT = (8 * MU0 * v.I * v.N) / (Rm * Math.sqrt(125));
    const BthG = BthT * 1e4;
    const err = Math.abs(v.Bexp - BthG) / BthG * 100;
    const vd = verdictFromError(err, 'the theoretical value computed from the file’s eq. (3)');
    return {
      verdict: vd,
      comparison: { errorPct: err, refText: 'Theoretical value: B = 8μ₀IN/(R√125) — eq. (3) in the file, p. 6' },
      outputs: [
        { label: 'B<sub>th</sub> (theoretical)', value: fmt(BthG), unit: 'Gauss' },
        { label: 'B<sub>th</sub> (theoretical)', value: fmt(BthT), unit: 'Tesla' },
        { label: 'B<sub>exp</sub> (yours)', value: fmt(v.Bexp), unit: 'Gauss' },
        { label: 'Error percentage', value: fmt(err, 3), unit: '%' }
      ],
      steps: [
        { title: 'Convert the radius to metres', formula: 'R (m) = R (cm) ÷ 100', sub: '= ' + fmt(v.R) + ' ÷ 100', result: 'R = ' + fmt(Rm) + ' m' },
        { title: 'Theoretical value — eq. (3) in the file (p. 6)', formula: 'B<sub>th</sub> = 8μ<sub>0</sub>IN / (R√125)', sub: '= (8 × 1.2566×10<sup>-6</sup> × ' + fmt(v.I) + ' × ' + fmt(v.N) + ') ÷ (' + fmt(Rm) + ' × √125)', result: 'B<sub>th</sub> = ' + fmt(BthT) + ' T' },
        { title: 'Convert to gauss (1 Tesla = 10⁴ Gauss — file p. 38)', formula: 'B<sub>th</sub>(Gauss) = B<sub>th</sub>(Tesla) × 10⁴', sub: '= ' + fmt(BthT) + ' × 10⁴', result: 'B<sub>th</sub> = ' + fmt(BthG) + ' Gauss' },
        { title: 'Error percentage', formula: 'Error % = |B<sub>exp</sub> − B<sub>th</sub>| ÷ B<sub>th</sub> × 100', sub: '= |' + fmt(v.Bexp) + ' − ' + fmt(BthG) + '| ÷ ' + fmt(BthG) + ' × 100', result: '= ' + fmt(err, 3) + ' %' }
      ]
    };
  }
},

/* ---------------- EM2: B_H from the slope of B_coil vs tanθ ---------------- */
em2: {
  desc: 'Enter (B_coil, θ) reading pairs from Part 2 of the experiment; the slope equals B_H per the file (p. 14), then enter the dip angle α to compute B_V and B_E (pp. 14–15).',
  fields: [
    { id: 'alpha', label: 'Dip angle α (from the dip needle — Part 3)', unit: 'degrees', hint: 'optional: leave empty to compute B_H only', optional: true }
  ],
  rows: {
    caption: 'Part 2 readings: for each measurement enter the teslameter reading B<sub>coil</sub> and the compass deflection angle θ',
    minRows: 2,
    columns: [
      { id: 'B', label: 'B<sub>coil</sub>', unit: 'mT' },
      { id: 'th', label: 'θ', unit: '°' }
    ]
  },
  compute(v, rows) {
    const pts = rows.map(r => ({ x: tanD(r.th), y: r.B }));
    const fit = linearFit(pts);
    if (!fit) return { verdict: { cls: 'info', text: 'A straight line could not be fitted to the readings; check the values.' }, outputs: [], steps: [], comparison: null };
    const BH = fit.slope; /* mT */
    const steps = [
      { title: 'Compute tanθ for every reading', formula: 'tanθ', sub: rows.map(r => 'θ=' + fmt(r.th) + '° → tanθ=' + fmt(tanD(r.th), 4)).join(' , '), result: '' },
      { title: 'Least-squares linear regression', formula: 'B<sub>coil</sub> = slope · tanθ + intercept', sub: 'number of points n = ' + fit.n, result: 'slope = ' + fmt(fit.slope) + ' mT, intercept = ' + fmt(fit.intercept) + ' mT' },
      { title: 'The slope equals B_H — Part 2 steps in the file (p. 14)', formula: 'B<sub>coil</sub> = B<sub>H</sub> tanθ ⟹ B<sub>H</sub> = slope', sub: '', result: 'B<sub>H</sub> = ' + fmt(BH) + ' mT' }
    ];
    const outputs = [
      { label: 'B<sub>H</sub> (horizontal component)', value: fmt(BH), unit: 'mT' },
      { label: 'B<sub>H</sub>', value: fmt(BH * 1000), unit: 'μT' }
    ];
    if (v.alpha != null) {
      const BV = BH * tanD(v.alpha);
      const BE = Math.sqrt(BV * BV + BH * BH);
      steps.push({ title: 'Vertical component — Part 3 in the file (pp. 14–15)', formula: 'B<sub>V</sub> = B<sub>H</sub> tanα', sub: '= ' + fmt(BH) + ' × tan(' + fmt(v.alpha) + '°)', result: 'B<sub>V</sub> = ' + fmt(BV) + ' mT' });
      steps.push({ title: 'Total Earth field — results section (p. 15)', formula: 'B<sub>E</sub> = √(B<sub>V</sub>² + B<sub>H</sub>²)', sub: '= √((' + fmt(BV) + ')² + (' + fmt(BH) + ')²)', result: 'B<sub>E</sub> = ' + fmt(BE) + ' mT' });
      outputs.push({ label: 'B<sub>V</sub> (vertical component)', value: fmt(BV), unit: 'mT' });
      outputs.push({ label: 'B<sub>E</sub> (total field)', value: fmt(BE), unit: 'mT' });
    }
    const ref = 0.030; /* mT = 30 μT — file p. 38 */
    const err = Math.abs(BH - ref) / ref * 100;
    steps.push({ title: 'Comparison with the reference value stated in the file (p. 38)', formula: 'Error % = |B<sub>H</sub> − 0.030| ÷ 0.030 × 100', sub: '= |' + fmt(BH) + ' − 0.030| ÷ 0.030 × 100', result: '= ' + fmt(err, 3) + ' %' });
    outputs.push({ label: 'Error percentage (vs 30 μT)', value: fmt(err, 3), unit: '%' });
    return {
      verdict: verdictFromError(err, 'the reference value B_H = 30 μT stated in the file (p. 38)'),
      comparison: { errorPct: err, refText: 'Reference value: B₀ = 30 μT for the horizontal component in our region — stated in the file in the background of the TG experiment (p. 38)' },
      outputs, steps
    };
  }
},

/* ---------------- EM6: reduction factor and internal resistance ---------------- */
em6: {
  desc: 'Enter the electromotive force E and (R, θ) pairs to plot cotθ against R and extract K and R_g as in the file (pp. 39–40). Entering r and N is optional, for comparing K with the theoretical k = 2rH₀/N.',
  fields: [
    { id: 'E', label: 'Electromotive force E', unit: 'V', hint: '' },
    { id: 'r', label: 'Radius of the TG coil (r)', unit: 'cm', hint: 'optional, for the theoretical comparison', optional: true },
    { id: 'N', label: 'Number of turns of the TG coil (N)', unit: 'turns', hint: 'optional, for the theoretical comparison', optional: true }
  ],
  rows: {
    caption: 'Experiment readings: for each resistance-box value R enter the deflection angle θ',
    minRows: 2,
    columns: [
      { id: 'R', label: 'R', unit: 'Ω' },
      { id: 'th', label: 'θ', unit: '°' }
    ]
  },
  compute(v, rows) {
    const pts = rows.map(r => ({ x: r.R, y: cotD(r.th) }));
    const fit = linearFit(pts);
    if (!fit) return { verdict: { cls: 'info', text: 'A straight line could not be fitted to the readings; check the values.' }, outputs: [], steps: [], comparison: null };
    const a = fit.slope, b = fit.intercept;
    if (Math.abs(a) < 1e-12) return { verdict: { cls: 'info', text: 'The line’s slope is almost zero; check the readings.' }, outputs: [], steps: [], comparison: null };
    const K = a * v.E;      /* A */
    const Rg = b / a;       /* Ω */
    const steps = [
      { title: 'Compute cotθ for every reading', formula: 'cotθ', sub: rows.map(r => 'θ=' + fmt(r.th) + '° → cotθ=' + fmt(cotD(r.th), 4)).join(' , '), result: '' },
      { title: 'Linear regression (plot cotθ against R — steps 7 and 8 in the file, p. 40)', formula: 'cotθ = a · R + b', sub: 'number of points n = ' + fit.n, result: 'a (slope) = ' + fmt(a, 4) + ', b (intercept) = ' + fmt(b, 4) },
      { title: 'Reduction factor K — from the file’s eqs. (3) and (5): cotθ = (K/E)(R + R_g)', formula: 'slope a = K/E ⟹ K = a × E', sub: '= ' + fmt(a, 4) + ' × ' + fmt(v.E), result: 'K = ' + fmt(K) + ' A' },
      { title: 'Internal resistance R_g', formula: 'intercept b = (K/E)·R<sub>g</sub> ⟹ R<sub>g</sub> = b / a', sub: '= ' + fmt(b, 4) + ' ÷ ' + fmt(a, 4), result: 'R<sub>g</sub> = ' + fmt(Rg) + ' Ω' },
      { title: 'Note on the file’s eq. (6)', formula: 'Eq. (6) is printed in the file (pp. 39–40) as cotθ = (K/E)R − (K/E)R_g', sub: 'direct derivation from eqs. (3) and (5) gives the positive sign before the R_g term, as used here', result: '' },
      { title: 'Ohm’s-law check (aim 1 — p. 37): I = E/(R + R_g)', formula: 'I = E ÷ (R + R<sub>g</sub>)', sub: rows.map(r => 'R=' + fmt(r.R) + 'Ω ⟹ I=' + fmt(v.E / (r.R + Rg), 3) + ' A').join(' , '), result: '' }
    ];
    const outputs = [
      { label: 'K (experimental reduction factor)', value: fmt(K), unit: 'A' },
      { label: 'R<sub>g</sub> (internal resistance)', value: fmt(Rg), unit: 'Ω' }
    ];
    let comparison = null, verdict = { cls: 'info', text: 'Computed successfully from the file’s steps.' };
    if (v.r != null && v.N != null && v.r > 0 && v.N > 0) {
      const H0 = 0.30 * (1000 / (4 * Math.PI)); /* A/m — from p. 38 */
      const kth = (2 * (v.r / 100) * H0) / v.N; /* A */
      const err = Math.abs(K - kth) / kth * 100;
      steps.push({ title: 'Theoretical reduction factor — eq. (4) in the file (p. 39) and the regional H₀ value (p. 38)', formula: 'k = 2rH<sub>0</sub>/N , H<sub>0</sub> = 0.30 Oe = 23.87 A/m', sub: '= 2 × ' + fmt(v.r / 100) + ' × 23.87 ÷ ' + fmt(v.N), result: 'k = ' + fmt(kth) + ' A' });
      steps.push({ title: 'Error percentage', formula: 'Error % = |K − k| ÷ k × 100', sub: '= |' + fmt(K) + ' − ' + fmt(kth) + '| ÷ ' + fmt(kth) + ' × 100', result: '= ' + fmt(err, 3) + ' %' });
      outputs.push({ label: 'k (theoretical)', value: fmt(kth), unit: 'A' });
      outputs.push({ label: 'Error percentage', value: fmt(err, 3), unit: '%' });
      verdict = verdictFromError(err, 'the theoretical value k = 2rH₀/N from the file’s equations');
      comparison = { errorPct: err, refText: 'Theoretical value: k = 2rH₀/N — eq. (4) p. 39, with H₀ = 0.30 Oe (p. 38)' };
    }
    return { verdict, comparison, outputs, steps };
  }
},

/* ---------------- WA1: g, K0 and L from the two points ---------------- */
wa1: {
  desc: 'Enter the two distances h₁ and h₂ (the suspension points with equal period) and the period T; K₀, L and g are computed from the file’s equations (pp. 49–50, 42).',
  fields: [
    { id: 'h1', label: 'Distance of the first suspension point from the centre of mass h₁', unit: 'cm', hint: '' },
    { id: 'h2', label: 'Distance of the second suspension point from the centre of mass h₂', unit: 'cm', hint: '' },
    { id: 'T', label: 'Common period T', unit: 's', hint: 'T₁₀ ÷ 10 as in step 3 (p. 50)' }
  ],
  rows: null,
  compute(v) {
    const k0 = Math.sqrt(v.h1 * v.h2);
    const L = v.h1 + v.h2;
    const gcm = (4 * Math.PI * Math.PI * L) / (v.T * v.T);
    const gm = gcm / 100;
    const err = Math.abs(gm - 9.8) / 9.8 * 100;
    return {
      verdict: verdictFromError(err, 'the reference value g = 9.8 m/s² stated in the file (p. 42)'),
      comparison: { errorPct: err, refText: 'Reference value: g = 9.8 m/s² — stated in the file within the experiment’s theory (p. 42)' },
      outputs: [
        { label: 'K<sub>0</sub> (radius of gyration)', value: fmt(k0), unit: 'cm' },
        { label: 'L (equivalent length)', value: fmt(L), unit: 'cm' },
        { label: 'g (acceleration due to gravity)', value: fmt(gm), unit: 'm/s²' },
        { label: 'g', value: fmt(gcm), unit: 'cm/s²' },
        { label: 'Error percentage', value: fmt(err, 3), unit: '%' }
      ],
      steps: [
        { title: 'Radius of gyration — eq. (25) in the file (pp. 49–50)', formula: 'K<sub>0</sub> = √(h₁·h₂)', sub: '= √(' + fmt(v.h1) + ' × ' + fmt(v.h2) + ')', result: 'K<sub>0</sub> = ' + fmt(k0) + ' cm' },
        { title: 'Equivalent simple-pendulum length — eq. (25) in the file', formula: 'L = h₁ + h₂', sub: '= ' + fmt(v.h1) + ' + ' + fmt(v.h2), result: 'L = ' + fmt(L) + ' cm' },
        { title: 'Acceleration due to gravity — rearranged from the file’s T = 2π√(l/g) (pp. 42 and 49)', formula: 'g = 4π²L / T²', sub: '= 4π² × ' + fmt(L) + ' ÷ (' + fmt(v.T) + ')²', result: 'g = ' + fmt(gcm) + ' cm/s²' },
        { title: 'Convert to m/s²', formula: 'g (m/s²) = g (cm/s²) ÷ 100', sub: '= ' + fmt(gcm) + ' ÷ 100', result: 'g = ' + fmt(gm) + ' m/s²' },
        { title: 'Error percentage', formula: 'Error % = |g − 9.8| ÷ 9.8 × 100', sub: '= |' + fmt(gm) + ' − 9.8| ÷ 9.8 × 100', result: '= ' + fmt(err, 3) + ' %' }
      ]
    };
  }
},

/* ---------------- WA3: slit width ---------------- */
wa3: {
  desc: 'Enter the distance x_m, the distance D, the fringe order m and the laser wavelength λ; sinθ is computed from eq. (9) and the slit width w from eq. (8) in the file (p. 73).',
  fields: [
    { id: 'xm', label: 'Distance between the central maximum and fringe m, x<sub>m</sub>', unit: 'mm', hint: '' },
    { id: 'D', label: 'Distance between slit and screen D', unit: 'mm', hint: '' },
    { id: 'm', label: 'Fringe order m', unit: 'integer', hint: 'm = 1, 2, 3…' },
    { id: 'lam', label: 'Laser wavelength λ', unit: 'nm', hint: 'not stated in the file — enter the value given to you in the lab' }
  ],
  rows: null,
  compute(v) {
    const sinT = v.xm / Math.hypot(v.xm, v.D);
    const lamM = v.lam * 1e-9;
    const wM = ((v.m + 0.5) * lamM) / sinT;
    const wMM = wM * 1e3;
    return {
      verdict: { cls: 'info', text: 'Computed successfully from the file’s equations — no numeric reference value for the width exists in the file for comparison.' },
      comparison: null,
      outputs: [
        { label: 'sinθ', value: fmt(sinT), unit: '' },
        { label: 'w (slit width)', value: fmt(wMM), unit: 'mm' },
        { label: 'w', value: fmt(wM * 1e6), unit: 'μm' },
        { label: 'w', value: fmt(wM), unit: 'm' }
      ],
      steps: [
        { title: 'sinθ — eq. (9) in the file (p. 73)', formula: 'sinθ = x<sub>m</sub> / √(x<sub>m</sub>² + D²)', sub: '= ' + fmt(v.xm) + ' ÷ √((' + fmt(v.xm) + ')² + (' + fmt(v.D) + ')²)', result: 'sinθ = ' + fmt(sinT) },
        { title: 'Convert the wavelength to metres', formula: 'λ (m) = λ (nm) × 10⁻⁹', sub: '= ' + fmt(v.lam) + ' × 10⁻⁹', result: 'λ = ' + fmt(lamM) + ' m' },
        { title: 'Slit width — eq. (8) in the file (p. 73)', formula: 'w = (m + 1/2)λ / sinθ', sub: '= (' + fmt(v.m) + ' + 0.5) × ' + fmt(lamM) + ' ÷ ' + fmt(sinT), result: 'w = ' + fmt(wM) + ' m' },
        { title: 'Convert to millimetres and micrometres', formula: 'w (mm) = w (m) × 1000', sub: '= ' + fmt(wM) + ' × 1000', result: 'w = ' + fmt(wMM) + ' mm = ' + fmt(wM * 1e6) + ' μm' }
      ]
    };
  }
},

/* ---------------- WA4: wavelength and energy ---------------- */
wa4: {
  desc: 'Enter the grating line count N, the diffraction angle θ and the order n; d, λ, F, T and E are computed from the file’s equations (pp. 79–81).',
  fields: [
    { id: 'N', label: 'Grating line count N', unit: 'lines/mm', hint: 'e.g. 600 lines/mm as in Fig. 1 (p. 77)' },
    { id: 'th', label: 'Diffraction angle θ = (θ_L + θ_R)/2', unit: 'degrees', hint: '' },
    { id: 'n', label: 'Diffraction order n', unit: 'integer', hint: 'n = 1, 2, 3…' },
    { id: 'h', label: 'Planck constant h', unit: 'J·s', def: 6.626e-34, hint: 'its numeric value is not stated in the file; the default is the standard physical value and is editable' },
    { id: 'C', label: 'Speed of light C', unit: 'm/s', def: 2.998e8, hint: 'its numeric value is not stated in the file; the default is the standard physical value and is editable' }
  ],
  rows: null,
  compute(v) {
    const dMM = 1 / v.N;
    const lamMM = (dMM * sinD(v.th)) / v.n;
    const lamNM = lamMM * 1e6;
    const lamM = lamMM / 1000;
    const F = v.C / lamM;
    const T = 1 / F;
    const EJ = v.h * F;
    const EeV = EJ / EV;
    return {
      verdict: { cls: 'info', text: 'Computed successfully from the file’s equations — no numeric reference wavelength exists in the file for comparison.' },
      comparison: null,
      outputs: [
        { label: 'd (grating constant)', value: fmt(dMM), unit: 'mm' },
        { label: 'λ (wavelength)', value: fmt(lamNM), unit: 'nm' },
        { label: 'F (frequency)', value: fmt(F), unit: 'Hz' },
        { label: 'T (period)', value: fmt(T), unit: 's' },
        { label: 'E (energy)', value: fmt(EJ), unit: 'J' },
        { label: 'E', value: fmt(EeV), unit: 'eV' }
      ],
      steps: [
        { title: 'Grating constant — eq. (3) in the file (p. 79)', formula: 'd = 1/N', sub: '= 1 ÷ ' + fmt(v.N), result: 'd = ' + fmt(dMM) + ' mm' },
        { title: 'Wavelength — from eq. (2) in the file: nλ = d sinθ (p. 81)', formula: 'λ = d sinθ / n', sub: '= ' + fmt(dMM) + ' × sin(' + fmt(v.th) + '°) ÷ ' + fmt(v.n), result: 'λ = ' + fmt(lamMM) + ' mm = ' + fmt(lamNM) + ' nm' },
        { title: 'Frequency — step 7 in the file (p. 81)', formula: 'F = C / λ', sub: '= ' + fmt(v.C) + ' ÷ ' + fmt(lamM), result: 'F = ' + fmt(F) + ' Hz' },
        { title: 'Period — step 8 in the file (p. 81)', formula: 'T = 1 / F', sub: '= 1 ÷ ' + fmt(F), result: 'T = ' + fmt(T) + ' s' },
        { title: 'Light energy — step 9 in the file (p. 81): E = hF', formula: 'E = h × F', sub: '= ' + fmt(v.h) + ' × ' + fmt(F), result: 'E = ' + fmt(EJ) + ' J' },
        { title: 'Convert to electron-volts — from the file (p. 81)', formula: 'E (eV) = E (J) ÷ (1.6×10⁻¹⁹)', sub: '= ' + fmt(EJ) + ' ÷ 1.6×10⁻¹⁹', result: 'E = ' + fmt(EeV) + ' eV' }
      ]
    };
  }
},

/* ---------------- WA6: radius of curvature from the D²–n slope ---------------- */
wa6: {
  desc: 'Enter (n, D_n) pairs of dark-ring diameters; the slope = 4λR per the file (p. 94), from which R is computed.',
  fields: [
    { id: 'lam', label: 'Sodium source wavelength λ', unit: 'nm', def: 589.3, hint: 'the default 589.3 nm is stated in the file (p. 94)' }
  ],
  rows: {
    caption: 'Ring readings: for each dark ring enter its order n and its diameter D_n (in millimetres)',
    minRows: 2,
    columns: [
      { id: 'n', label: 'n', unit: 'order' },
      { id: 'D', label: 'D<sub>n</sub>', unit: 'mm' }
    ]
  },
  compute(v, rows) {
    const lamMM = v.lam * 1e-6;
    const pts = rows.map(r => ({ x: r.n, y: r.D * r.D }));
    const fit = linearFit(pts);
    if (!fit) return { verdict: { cls: 'info', text: 'A straight line could not be fitted to the readings; check the values.' }, outputs: [], steps: [], comparison: null };
    const Rmm = fit.slope / (4 * lamMM);
    return {
      verdict: { cls: 'info', text: 'Computed successfully from the file’s equation — no numeric reference value for the radius of curvature exists in the file for comparison.' },
      comparison: null,
      outputs: [
        { label: 'slope', value: fmt(fit.slope), unit: 'mm²' },
        { label: 'R (radius of curvature)', value: fmt(Rmm), unit: 'mm' },
        { label: 'R', value: fmt(Rmm / 10), unit: 'cm' },
        { label: 'R', value: fmt(Rmm / 1000), unit: 'm' }
      ],
      steps: [
        { title: 'Compute D² for every ring', formula: 'D<sub>n</sub>²', sub: rows.map(r => 'n=' + fmt(r.n) + ' → D²=' + fmt(r.D * r.D)).join(' , '), result: '' },
        { title: 'Linear regression — step 5 in the file (p. 94)', formula: 'D<sub>n</sub>² = slope · n + intercept', sub: 'number of points n = ' + fit.n, result: 'slope = ' + fmt(fit.slope) + ' mm², intercept = ' + fmt(fit.intercept) + ' mm²' },
        { title: 'From eq. (10) in the file: D<sub>n</sub>² = 4λRn ⟹ slope = 4λR', formula: 'R = slope ÷ (4λ)', sub: '= ' + fmt(fit.slope) + ' ÷ (4 × ' + fmt(lamMM) + ')', result: 'R = ' + fmt(Rmm) + ' mm' },
        { title: 'Conversions', formula: 'R (cm) = R (mm) ÷ 10 , R (m) = R (mm) ÷ 1000', sub: '', result: 'R = ' + fmt(Rmm / 10) + ' cm = ' + fmt(Rmm / 1000) + ' m' }
      ]
    };
  }
},

/* ---------------- WA7: wavelength from the d–m slope ---------------- */
wa7: {
  desc: 'Enter (d, m) pairs: the distance the mirror moved and the number of fringes that passed; per the file (p. 101): slope = d/m = λ/2, hence λ = 2 × slope.',
  fields: [],
  rows: {
    caption: 'Experiment readings: for each measurement enter the distance d (in millimetres) and the number of fringes m that passed',
    minRows: 2,
    columns: [
      { id: 'd', label: 'd', unit: 'mm' },
      { id: 'm', label: 'm', unit: 'fringes' }
    ]
  },
  compute(v, rows) {
    const pts = rows.map(r => ({ x: r.m, y: r.d }));
    const fit = linearFit(pts);
    if (!fit) return { verdict: { cls: 'info', text: 'A straight line could not be fitted to the readings; check the values.' }, outputs: [], steps: [], comparison: null };
    const lamMM = 2 * fit.slope;
    const lamNM = lamMM * 1e6;
    return {
      verdict: { cls: 'info', text: 'Computed successfully from the file’s equation — no numeric reference value for the laser wavelength exists in the file for comparison.' },
      comparison: null,
      outputs: [
        { label: 'slope', value: fmt(fit.slope), unit: 'mm/fringe' },
        { label: 'λ (wavelength)', value: fmt(lamNM), unit: 'nm' },
        { label: 'λ', value: fmt(lamMM), unit: 'mm' },
        { label: 'λ', value: fmt(lamMM / 1000), unit: 'm' }
      ],
      steps: [
        { title: 'Linear regression — step 6 in the file (p. 100): plot d against m', formula: 'd = slope · m + intercept', sub: 'number of points n = ' + fit.n, result: 'slope = ' + fmt(fit.slope) + ' mm, intercept = ' + fmt(fit.intercept) + ' mm' },
        { title: 'From the results section of the file (p. 101)', formula: 'slope = d/m = λ/2 ⟹ λ = 2 × slope', sub: '= 2 × ' + fmt(fit.slope), result: 'λ = ' + fmt(lamMM) + ' mm' },
        { title: 'Convert to nanometres', formula: 'λ (nm) = λ (mm) × 10⁶', sub: '= ' + fmt(lamMM) + ' × 10⁶', result: 'λ = ' + fmt(lamNM) + ' nm' }
      ]
    };
  }
}
};

/* ============================================================================
   5) Rendering: search, cards, detail page, results-check form
   ============================================================================ */
let currentQuery = '';
let currentCat = 'all';
let currentExpId = null;
let lastCalc = null; /* last computed check: {exp, v, rows, res} */

/* ---------- Toasts ---------- */
function showToast(msg, type) {
  const c = $('#toast-container');
  const el = document.createElement('div');
  el.className = 'toast ' + (type || 'info');
  el.textContent = msg;
  c.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

/* ---------- Search ---------- */
function searchExperiments(q, cat) {
  const nq = normalizeText(q);
  let list = EXPERIMENTS.filter(e => cat === 'all' || e.category === cat);
  if (nq) {
    list = list.map(e => {
      const title = normalizeText(e.title);
      const code = (e.code || '').toLowerCase();
      const kws = (e.keywords || []).map(k => normalizeText(k));
      const sum = normalizeText(e.summary);
      const titleAr = normalizeText(e.titleAr || '');
      let score = 0;
      if (title.startsWith(nq)) score = 5;
      else if (title.includes(nq)) score = 4;
      else if (titleAr.includes(nq)) score = 4;
      else if (code.includes(nq)) score = 3;
      else if (kws.some(k => k.includes(nq))) score = 2;
      else if (sum.includes(nq)) score = 1;
      return { e, score };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).map(x => x.e);
  }
  return list;
}

/* ---------- Experiment cards ---------- */
function cardHtml(e) {
  const img = e.images && e.images.length
    ? `<img src="${e.images[0].src}" alt="${escapeHtml(e.title)}" loading="lazy">`
    : '';
  return `<article class="exp-card" data-id="${e.id}">
    <div class="exp-card-thumb">${img || '<div class="thumb-placeholder"><span class="ph-mark"></span>No image for this experiment in the file</div>'}</div>
    <div class="exp-card-body">
      <div class="exp-badges">
        <span class="badge">${e.code}</span>
        <span class="badge cat-${e.category}">${CATEGORY_LABELS[e.category]}</span>
      </div>
      <h3>${e.title}</h3>
      <p class="summary">${e.summary}</p>
      <div class="meta">
        <span class="src-chip">Source: ${e.sourcePages}</span>
        <a class="open-link" href="#/experiment/${e.id}">View details</a>
      </div>
    </div>
  </article>`;
}

function wireCardImages(scope) {
  scope.querySelectorAll('.exp-card-thumb img').forEach(img => {
    img.addEventListener('error', () => {
      const box = img.parentElement;
      box.innerHTML = '<div class="thumb-placeholder"><span class="ph-mark"></span>Image unavailable — see the attached file</div>';
    }, { once: true });
  });
}

function renderCardsInto(target) {
  const grid = $(target === 'home' ? '#home-cards' : '#exp-cards');
  const status = $(target === 'home' ? '#home-status' : '#exp-status');
  if (!grid) return;
  status.innerHTML = '';
  if (!Array.isArray(EXPERIMENTS) || EXPERIMENTS.length === 0) {
    grid.innerHTML = '';
    status.innerHTML = '<div class="state-box error"><span class="title">Failed to load the experiment data</span><p>Check that script.js is loaded correctly and that the EXPERIMENTS array contains the experiments.</p></div>';
    return;
  }
  const list = searchExperiments(currentQuery, currentCat);
  if (list.length === 0) {
    grid.innerHTML = '';
    const names = EXPERIMENTS.slice(0, 4).map(e => '“' + e.title + '”').join(', ');
    status.innerHTML = `<div class="state-box"><span class="big">?</span><span class="title">No results match your search${currentQuery ? ' “' + escapeHtml(currentQuery) + '”' : ''}</span><p>Try part of a name or a code (e.g. ${names}), or clear the filter.</p></div>`;
    return;
  }
  grid.innerHTML = list.map(cardHtml).join('');
  wireCardImages(grid);
}

function showSkeletons(target, n) {
  const grid = $(target === 'home' ? '#home-cards' : '#exp-cards');
  const status = $(target === 'home' ? '#home-status' : '#exp-status');
  if (!grid) return;
  grid.innerHTML = Array(n).fill('<div class="skeleton"></div>').join('');
  status.innerHTML = '<p class="loading-inline">Loading experiment data</p>';
}

/* ---------- Detail page ---------- */
function sectionHtml(title, srcNote, inner) {
  return `<section class="detail-section"><h2>${title}${srcNote ? ' <span class="section-src">(source: ' + srcNote + ')</span>' : ''}</h2>${inner}</section>`;
}

function resultsTableHtml(t) {
  const head = t.headers.map(h => `<th>${h}</th>`).join('');
  const fill = t.headers.map(() => '<td class="fill">………</td>').join('');
  return `<div class="file-table-wrap"><table class="file-table"><caption>${t.caption}</caption><thead><tr>${head}</tr></thead><tbody><tr>${fill}</tr></tbody></table></div>`;
}

/* Digital table for the readings recorded on the scanned sheets (جداول.pdf).
   null → unclear in the scan; '' → left blank on the sheet; otherwise the value. */
function recordedCellHtml(cell) {
  if (cell === null) return '<td class="unclear-cell" title="Unclear in the scanned source (جداول.pdf)">unclear</td>';
  if (cell === '') return '<td class="blank-cell" title="Left blank on the scanned sheet">—</td>';
  return `<td>${escapeHtml(String(cell))}</td>`;
}

function recordedTableHtml(t) {
  const head = t.headers.map(h =>
    `<th${h.calc ? ' class="calc-col"' : ''}>${h.label}${h.calc ? ' <span class="calc-head">(calculated)</span>' : ''}</th>`
  ).join('');
  const body = t.rows.map(r => `<tr>${r.map(recordedCellHtml).join('')}</tr>`).join('');
  return `<div class="file-table-wrap"><table class="recorded-table"><caption>${t.caption}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function recordedSectionHtml(exp) {
  const rec = exp.recorded;
  if (!rec) return '';
  const tables = rec.tables.map(recordedTableHtml).join('');
  const notes = rec.notes.map(n => `<li>${n}</li>`).join('');
  return `<div class="recorded-src">
      <span>Transcribed from the scanned handwritten sheet «جداول.pdf», page ${rec.pdfPage} — sheet title: “${escapeHtml(rec.sheetTitle)}”. Cells shown as <em>unclear</em> could not be read reliably in the scan; no value has been invented or corrected.</span>
      <a href="assets/lab-recorded-readings.pdf#page=${rec.pdfPage}" target="_blank" rel="noopener">View the scanned sheet (PDF)</a>
    </div>
    ${tables}
    <ul class="plain recorded-notes">${notes}</ul>`;
}

function isStepHeader(s) {
  return /^(Part|Preparation|Measurement steps)/.test(s) && /:$/.test(s.trim());
}

function renderExperimentView(id) {
  const box = $('#experiment-container');
  const exp = EXPERIMENTS.find(x => x.id === id);
  if (!exp) {
    box.innerHTML = `<div class="state-box"><span class="title">Experiment not found</span><p>You may have followed an old or incorrect link. <a href="#/experiments">Browse all experiments</a>.</p></div>`;
    return;
  }
  currentExpId = id;
  document.title = exp.title + ' | ' + CONFIG.SITE_NAME;

  const aimHtml = exp.aim.map(a => `<li>${a}</li>`).join('');
  const theoryHtml = (exp.theory && exp.theory.length)
    ? exp.theory.map(p => `<p class="theory-p">${p}</p>`).join('')
    : '<p class="missing-note">Not stated in the file.</p>';
  const toolsHtml = (exp.tools && exp.tools.length)
    ? exp.tools.map(t => `<li>${t}</li>`).join('')
    : '<p class="missing-note">Not stated in the file.</p>';
  let stepCounter = 0;
  const stepsHtml = (exp.steps && exp.steps.length)
    ? exp.steps.map(s => {
        if (isStepHeader(s)) return `<div class="steps-part">${s}</div>`;
        stepCounter++;
        return `<li value="${stepCounter}">${s}</li>`;
      }).join('')
    : '<p class="missing-note">Not stated in the file.</p>';
  const eqHtml = (exp.equations && exp.equations.length)
    ? exp.equations.map(q => `<div class="equation-block">${q.label ? '<span class="eq-label">' + q.label + '</span>' : ''}${q.html}${q.note ? '<span class="eq-note">' + q.note + '</span>' : ''}</div>`).join('')
    : '<p class="missing-note">Not stated in the file.</p>';
  const resTables = (exp.resultsTables && exp.resultsTables.length) ? exp.resultsTables.map(resultsTableHtml).join('') : '';
  const resNotes = (exp.resultsNotes && exp.resultsNotes.length)
    ? '<ul class="plain">' + exp.resultsNotes.map(n => `<li>${n}</li>`).join('') + '</ul>' : '';
  const refHtml = exp.reference
    ? `<div class="notice"><strong>Reference value stated in the file:</strong> ${exp.reference.html} — (${exp.reference.source})</div>`
    : '<p class="missing-note">No numeric reference value for this experiment in the file (“not stated in the file”); the check form shows the result computed from the equations only, without comparison.</p>';
  const figsHtml = (exp.images && exp.images.length)
    ? '<div class="figures-grid">' + exp.images.map(im => `<figure class="figure-card"><div class="fig-img-box" data-caption="${escapeHtml(im.caption)}"><img src="${im.src}" alt="${escapeHtml(im.caption)}"></div><figcaption>${im.caption}</figcaption></figure>`).join('') + '</div>'
    : '<p class="missing-note">No images or figures attached to this experiment in the extracted file.</p>';
  const warnHtml = (exp.warnings && exp.warnings.length)
    ? exp.warnings.map(w => `<div class="warning-box"><strong>Warning from the file:</strong> ${w}</div>`).join('') : '';
  const srcHtml = `<ul class="plain">` + exp.sourceDetail.map(s => `<li>${s}</li>`).join('') + `<li>Manual file: «تجارب الترم الاول.pdf» (attached — the primary data source), provided here as <a href="assets/lab-manual-first-term.pdf" target="_blank" rel="noopener">lab-manual-first-term.pdf</a>.</li><li>Recorded readings: «جداول.pdf» (attached scanned sheets — not the manual).</li></ul>`;
  const pdfBtns = `<div class="pdf-actions">
      <a class="pdf-btn pdf-btn-exp" href="${exp.pdfExtract.file}" target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm-1 7V3.5L18.5 9zM6 18h12v2H6zm0-3h12v2H6z"/></svg>
        Open this experiment’s PDF (manual ${exp.sourcePages})
      </a>
      <a class="pdf-btn pdf-btn-manual" href="assets/lab-manual-first-term.pdf" target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm-1 7V3.5L18.5 9zM6 18h12v2H6zm0-3h12v2H6z"/></svg>
        Open the full lab manual (PDF)
      </a>
    </div>`;

  box.innerHTML = `<div class="exp-detail">
    <a href="#/experiments" class="back-link">← Back to all experiments</a>
    <div class="detail-top">
      <div>
        <div class="exp-badges">
          <span class="badge">${exp.code}</span>
          <span class="badge cat-${exp.category}">${CATEGORY_LABELS[exp.category]}</span>
          <span class="badge">Source: ${exp.sourcePages}</span>
        </div>
        <h1>${exp.title}</h1>
        <div class="detail-en" lang="ar" dir="rtl">Original title in the manual: ${exp.titleAr || '—'}</div>
      </div>
      <button type="button" class="copy-link-btn" id="btn-copy-link">Copy experiment link</button>
    </div>
    <div class="detail-summary"><strong>Summary:</strong> ${exp.summary}</div>
    ${pdfBtns}
    ${sectionHtml('Aim of the experiment', 'p. ' + firstPageOf(exp.sourcePages), '<ol class="steps">' + aimHtml + '</ol>')}
    ${sectionHtml('Theory and scientific background', exp.sourcePages, theoryHtml)}
    ${sectionHtml('Tools and apparatus', exp.sourcePages, '<ul class="plain">' + toolsHtml + '</ul>')}
    ${sectionHtml('Experimental procedure', exp.sourcePages, '<ol class="steps">' + stepsHtml + '</ol>')}
    ${sectionHtml('Laws, equations and units', exp.sourcePages, '<div class="equations-list">' + eqHtml + '</div>')}
    ${sectionHtml('Recorded lab readings (transcribed from the scanned sheets)', 'جداول.pdf, p. ' + (exp.recorded ? exp.recorded.pdfPage : '—'), recordedSectionHtml(exp) || '<p class="missing-note">No recorded readings sheet was matched to this experiment in «جداول.pdf».</p>')}
    ${sectionHtml('Result table from the manual and reference value', exp.sourcePages, resTables + resNotes + refHtml)}
    ${sectionHtml('Figures from the file', exp.sourcePages, figsHtml)}
    ${warnHtml}
    ${sectionHtml('Source of the information', exp.sourcePages, srcHtml)}
    <section class="detail-section"><h2>Check my results</h2><div id="checker-mount"></div></section>
    <section class="detail-section"><h2>My saved results for this experiment</h2><div id="exp-saved"><p class="missing-note">Your saved results for this experiment will appear here after you sign in (requires Supabase setup).</p></div></section>
    <div class="notice">Reminder: this site is a study aid, not a replacement for your instructor or for carrying out the experiment in the laboratory; all calculations use only the equations in the attached experiments file.</div>
  </div>`;

  wireFigureImages(box);
  $('#btn-copy-link').addEventListener('click', copyCurrentLink);
  buildCheckerForm(exp);
  if (Auth.user && Auth.configured) loadSavedForExperiment(exp.id);
}

function firstPageOf(pages) {
  const m = String(pages).match(/\d+/);
  return m ? m[0] : String(pages);
}

function wireFigureImages(scope) {
  scope.querySelectorAll('.fig-img-box img').forEach(img => {
    img.addEventListener('error', () => {
      const boxEl = img.parentElement;
      const cap = boxEl.dataset.caption || '';
      boxEl.innerHTML = `<div class="fig-placeholder"><span class="ph-title">Image placeholder</span><p>The image is currently unavailable${cap ? ' — ' + escapeHtml(cap) : ''}.</p><p>You can view it in the attached experiments file.</p></div>`;
    }, { once: true });
  });
}

async function copyCurrentLink() {
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    showToast('Experiment link copied — you can share it now.', 'success');
  } catch (e) {
    try {
      const tmp = document.createElement('textarea');
      tmp.value = url;
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand('copy');
      tmp.remove();
      showToast('Experiment link copied — you can share it now.', 'success');
    } catch (e2) {
      showToast('Could not copy automatically; copy the link from the browser address bar.', 'warn');
    }
  }
}

/* ---------- Results-check form ---------- */
function buildCheckerForm(exp) {
  const checker = CHECKERS[exp.id];
  const mount = $('#checker-mount');
  if (!checker) {
    mount.innerHTML = '<p class="missing-note">The check form is not available for this experiment.</p>';
    return;
  }
  lastCalc = null;
  const fieldsHtml = checker.fields.map(f => `
    <div class="field">
      <label for="chk-${f.id}">${f.label} <span class="unit-hint">(${f.unit})${f.optional ? ' — optional' : ''}</span></label>
      <input type="number" step="any" inputmode="decimal" id="chk-${f.id}" ${f.def != null ? 'value="' + f.def + '"' : ''} placeholder="${f.optional ? 'optional' : 'enter the value'}">
      <span class="hint">${f.hint || ''}</span>
      <span class="err" id="err-${f.id}"></span>
    </div>`).join('');

  let rowsHtml = '';
  if (checker.rows) {
    const ths = checker.rows.columns.map(c => `<th>${c.label} <span class="unit-hint">(${c.unit})</span></th>`).join('');
    rowsHtml = `<div class="field"><label>${checker.rows.caption}</label>
      <div class="file-table-wrap"><table class="rows-table"><thead><tr>${ths}<th></th></tr></thead><tbody id="rows-tbody"></tbody></table></div>
      <button type="button" class="btn-secondary" id="btn-add-row">Add reading row</button>
      <span class="hint">Enter at least ${checker.rows.minRows} complete rows.</span>
    </div>`;
  }

  mount.innerHTML = `<div class="checker-card">
    <h3>Input your results</h3>
    <p class="checker-desc">${checker.desc}</p>
    <div class="checker-fields">${fieldsHtml}</div>
    ${rowsHtml}
    <div class="notes-area">
      <label for="chk-notes">Your notes (optional — saved with the result in your log)</label>
      <textarea id="chk-notes" placeholder="e.g. ambient conditions, notes on the apparatus…"></textarea>
    </div>
    <div class="checker-actions">
      <button type="button" class="btn-primary" id="btn-run-check">Calculate and review</button>
      <button type="button" class="btn-secondary" id="btn-save-result" disabled>Save to my log</button>
      <button type="button" class="btn-secondary" id="btn-ai-check" disabled>Explain this review with AI</button>
    </div>
    <div id="check-result"></div>
    <div class="ai-panel hidden" id="ai-panel" aria-live="polite">
      <h4>AI explanation of the review</h4>
      <div class="ai-text" id="ai-text"></div>
      <span class="ai-label">The request is sent through a secure backend endpoint (AI_PROXY_URL) only; no personal data (email or phone) is ever sent.</span>
    </div>
    <p class="form-hint">Calculations are performed programmatically from the attached file’s equations only (no missing value is guessed), and the error percentage is computed only when the file provides a reference value.</p>
  </div>`;

  const tbody = $('#rows-tbody');
  if (tbody) {
    for (let i = 0; i < Math.max(2, checker.rows.minRows); i++) addRow(checker);
    $('#btn-add-row').addEventListener('click', () => addRow(checker));
    tbody.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.del-row');
      if (!btn) return;
      if (tbody.querySelectorAll('tr').length <= 1) return;
      btn.closest('tr').remove();
    });
  }

  $('#btn-run-check').addEventListener('click', () => runCheck(exp));
  $('#btn-save-result').addEventListener('click', () => saveCurrentResult(exp));
  $('#btn-ai-check').addEventListener('click', () => runAiExplanation(exp));
}

function addRow(checker) {
  const tbody = $('#rows-tbody');
  const tds = checker.rows.columns.map(c => `<td><input type="number" step="any" inputmode="decimal" data-col="${c.id}" placeholder="—"></td>`).join('');
  const tr = document.createElement('tr');
  tr.innerHTML = tds + '<td><button type="button" class="del-row" title="Delete row">Delete</button></td>';
  tbody.appendChild(tr);
}

function collectCheckerInput(exp) {
  const checker = CHECKERS[exp.id];
  const v = {};
  let valid = true;
  for (const f of checker.fields) {
    const el = $('#chk-' + f.id);
    const errEl = $('#err-' + f.id);
    if (errEl) errEl.textContent = '';
    if (el) el.classList.remove('invalid');
    const raw = el ? el.value.trim() : '';
    if (raw === '') {
      if (f.optional) { v[f.id] = null; continue; }
      if (errEl) errEl.textContent = 'This value is required.';
      if (el) el.classList.add('invalid');
      valid = false;
      continue;
    }
    const num = Number(raw);
    if (!isFinite(num)) { if (errEl) errEl.textContent = 'Enter a valid number.'; valid = false; continue; }
    if (num <= 0 && f.id !== 'h' && f.id !== 'C') { if (errEl) errEl.textContent = 'Enter a value greater than zero.'; if (el) el.classList.add('invalid'); valid = false; continue; }
    if (f.id === 'alpha' && (num <= 0 || num >= 90)) { if (errEl) errEl.textContent = 'Enter an angle between 0 and 90 degrees (exclusive).'; valid = false; continue; }
    if (f.id === 'th' && (num <= 0 || num >= 90)) { if (errEl) errEl.textContent = 'Enter an angle between 0 and 90 degrees (exclusive).'; valid = false; continue; }
    if ((f.id === 'm' || f.id === 'n' || f.id === 'N' || f.id === 'rowsN') && (!Number.isInteger(num) || num < 1)) {
      if (errEl) errEl.textContent = 'Enter an integer ≥ 1.';
      valid = false; continue;
    }
    v[f.id] = num;
  }
  const rows = [];
  if (checker.rows) {
    $$('#rows-tbody tr').forEach(tr => {
      const inputs = Array.from(tr.querySelectorAll('input'));
      const vals = inputs.map(i => i.value.trim());
      const anyFilled = vals.some(x => x !== '');
      if (!anyFilled) return;
      const row = {};
      let rowOk = true;
      inputs.forEach((inp) => {
        const colId = inp.dataset.col;
        const num = Number(inp.value.trim());
        inp.classList.remove('invalid');
        if (inp.value.trim() === '' || !isFinite(num) || num <= 0) { inp.classList.add('invalid'); rowOk = false; return; }
        if (colId === 'th' && (num <= 0 || num >= (exp.id === 'em6' ? 180 : 90))) { inp.classList.add('invalid'); rowOk = false; return; }
        if (exp.id === 'em6' && colId === 'th' && Math.abs(num - 90) < 1e-9) { inp.classList.add('invalid'); rowOk = false; return; }
        if ((colId === 'n' || colId === 'm') && (!Number.isInteger(num) || num < 1)) { inp.classList.add('invalid'); rowOk = false; return; }
        row[colId] = num;
      });
      if (!rowOk) { valid = false; return; }
      rows.push(row);
    });
    if (rows.length < checker.rows.minRows) {
      showToast('Enter at least ' + checker.rows.minRows + ' complete reading rows.', 'warn');
      valid = false;
    }
  }
  return valid ? { v, rows } : null;
}

function runCheck(exp) {
  const collected = collectCheckerInput(exp);
  const box = $('#check-result');
  if (!collected) {
    box.innerHTML = '<div class="verdict warn" >Not enough data to judge — complete the required fields above and calculate again.<span class="v-note">No missing value is guessed; enter your actual readings.</span></div>';
    $('#btn-save-result').disabled = true;
    $('#btn-ai-check').disabled = true;
    lastCalc = null;
    return;
  }
  let res;
  try {
    res = CHECKERS[exp.id].compute(collected.v, collected.rows);
  } catch (e) {
    box.innerHTML = '<div class="verdict bad">An error occurred during the calculation: ' + escapeHtml(String(e && e.message || e)) + '</div>';
    return;
  }
  lastCalc = { exp, v: collected.v, rows: collected.rows, res };
  renderCheckResult(exp, res);
  $('#btn-save-result').disabled = false;
  $('#btn-ai-check').disabled = false;
}

function renderCheckResult(exp, res) {
  const box = $('#check-result');
  const note = res.comparison
    ? 'Judgement guideline: an error ≤ ' + CONFIG.ACCEPT_OK_PCT + '% is consistent, and ≤ ' + CONFIG.ACCEPT_REVIEW_PCT + '% needs review (an approximate study-revision guideline, not stated in the experiments file).'
    : 'The calculation is based exclusively on the attached file’s equations; no reference value exists in the file for comparison.';
  const outs = (res.outputs || []).map(o => `<div class="output-tile"><span class="o-label">${o.label}</span><span class="o-value">${o.value}</span> <span class="o-unit">${o.unit}</span></div>`).join('');
  const steps = (res.steps || []).map(s => `<div class="calc-step"><span class="cs-title">${s.title}</span>${s.formula ? '<span class="cs-formula">' + s.formula + '</span>' : ''}${s.sub ? '<span class="cs-result">' + s.sub + '</span>' : ''}${s.result ? '<span class="cs-result">' + s.result + '</span>' : ''}</div>`).join('');
  const showReasons = res.comparison && res.comparison.errorPct > CONFIG.ACCEPT_OK_PCT;
  const reasons = showReasons
    ? `<div class="diff-reasons"><strong>Possible sources of the difference</strong> (general study guidance — not stated in the experiments file):<ul>${DIFF_REASONS.map(r => '<li>' + r + '</li>').join('')}</ul><p>Review the calculation steps above and your entered readings, and compare them with the experiment’s steps on this page.</p></div>` : '';
  box.innerHTML = `<div class="check-result">
    <div class="verdict ${res.verdict.cls}">${res.verdict.text}<span class="v-note">${note}</span></div>
    ${outs ? '<div class="outputs-grid">' + outs + '</div>' : ''}
    ${steps ? '<div class="calc-steps"><h4>Calculation steps and units</h4>' + steps + '</div>' : ''}
    ${res.comparison ? '<div class="notice">' + res.comparison.refText + '</div>' : ''}
    ${reasons}
  </div>`;
}

/* ============================================================================
   6) Routing — shareable hash links
   ============================================================================ */
function showView(name) {
  $$('.view').forEach(v => v.classList.add('hidden'));
  const target = $('#view-' + name);
  if (target) target.classList.remove('hidden');
  $$('.main-nav a').forEach(a => a.classList.toggle('active', a.dataset.nav === name));
  $('#main-nav').classList.remove('open');
  $('#nav-toggle').setAttribute('aria-expanded', 'false');
}

function route() {
  const hash = location.hash || '#/';
  const clean = hash.replace(/^#\/?/, '');
  const [pathPart, queryPart] = clean.split('?');
  const seg = pathPart.split('/').filter(Boolean);
  const params = new URLSearchParams(queryPart || '');
  let view = 'home';
  if (seg[0] === 'experiments') view = 'experiments';
  else if (seg[0] === 'experiment') { view = 'experiment'; currentExpId = seg[1] || null; }
  else if (seg[0] === 'auth') view = 'auth';
  else if (seg[0] === 'account') view = 'account';
  showView(view);
  if (view === 'home') document.title = CONFIG.SITE_NAME + ' | Practical physics experiments';
  if (view === 'experiments') {
    document.title = 'Experiments | ' + CONFIG.SITE_NAME;
    $('#exp-search-input').value = currentQuery; /* keep the search box in sync with the filter state */
    renderCardsInto('exp');
  }
  if (view === 'experiment') renderExperimentView(currentExpId);
  if (view === 'account') renderAccountView();
  if (view === 'auth') {
    document.title = 'Sign in | ' + CONFIG.SITE_NAME;
    const m = params.get('mode');
    if (m && m !== 'newpass') switchAuthTab(m);
  }
  window.scrollTo(0, 0);
}

/* ============================================================================
   7) Authentication — Supabase Auth (sign-in for existing accounts only)
   ----------------------------------------------------------------------------
   Account creation (sign-up) has been REMOVED from this site:
   there is no sign-up form, no sign-up action and no sign-up route in the
   browser code. Only existing accounts can sign in (email + password), and
   existing users can reset their password.
   NOTE: removing the front-end form does not by itself block server-side
   account creation. To fully disable public sign-up, the Supabase project
   owner must also turn OFF "Allow new users to sign up" (Authentication →
   Sign In / Up) and disable or allow-list OAuth/phone providers — otherwise
   those flows can still create accounts at the backend level.
   ============================================================================ */
const Auth = {
  client: null,
  user: null,
  configured: false,
  init() {
    const note = $('#auth-setup-note');
    if (!CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY) {
      note.classList.remove('hidden');
      note.textContent = 'Note: to enable signing in and saving results, add your Supabase project URL (SUPABASE_URL) and public anon key (SUPABASE_ANON_KEY) in the settings section at the top of script.js — see the setup notes. Until then you can browse, search and check results without an account.';
      return;
    }
    if (typeof window.supabase === 'undefined') {
      note.classList.remove('hidden');
      note.textContent = 'The Supabase library could not be loaded from the CDN — check your internet connection and reload the page.';
      return;
    }
    try {
      this.client = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
    } catch (e) {
      note.classList.remove('hidden');
      note.textContent = 'Supabase initialization failed: ' + (e && e.message ? e.message : String(e));
      return;
    }
    this.configured = true;
    this.client.auth.getSession().then(({ data }) => {
      this.setUser(data && data.session ? data.session.user : null);
    }).catch(() => {});
    this.client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        location.hash = '#/auth?mode=newpass';
        showNewPassForm();
      }
      this.setUser(session ? session.user : null);
    });
  },
  setUser(u) {
    this.user = u || null;
    updateNavForUser();
  }
};

function updateNavForUser() {
  const logged = !!Auth.user;
  $('#nav-account').classList.toggle('hidden', !logged);
  $('#nav-auth').classList.toggle('hidden', logged);
  $('#nav-logout').classList.toggle('visible', logged);
}

function authMessage(text, cls) {
  const m = $('#auth-message');
  m.className = 'form-message ' + (cls || 'info');
  m.textContent = text;
  m.classList.remove('hidden');
}

function authErr(e) {
  const m = (e && (e.error_description || e.msg || e.message)) || String(e);
  if (/invalid login credentials/i.test(m)) return 'The email or password is incorrect.';
  if (/email not confirmed/i.test(m)) return 'The email has not been confirmed yet; check your inbox.';
  if (/password should be at least/i.test(m)) return 'The password is too short (at least 6 characters).';
  if (/rate limit|too many|over_request/i.test(m)) return 'Too many attempts in a row; wait a moment and try again.';
  if (/phone provider|sms|otp/i.test(m)) return 'Phone sign-in is not enabled or no SMS provider is configured in the Supabase project.';
  if (/provider/i.test(m)) return 'The sign-in provider (e.g. Google) is not enabled in the Supabase project — see the setup notes.';
  if (/signup disabled|signups not allowed/i.test(m)) return 'Account creation is disabled on this site.';
  return 'The operation could not be completed: ' + m;
}

async function withAuthBtn(btn, fn) {
  if (!Auth.configured) { authMessage('Supabase is not configured yet — add SUPABASE_URL and SUPABASE_ANON_KEY in script.js (see the setup notes).', 'err'); return; }
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Working…';
  try { await fn(); }
  catch (e) { authMessage(authErr(e), 'err'); }
  finally { btn.disabled = false; btn.textContent = old; }
}

function switchAuthTab(name) {
  const map = { login: 'form-login', reset: 'form-reset' };
  $$('#auth-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  Object.values(map).forEach(id => $('#' + id).classList.add('hidden'));
  const target = map[name];
  if (target) $('#' + target).classList.remove('hidden');
  authMessage('', 'info');
  $('#auth-message').classList.add('hidden');
}

function showNewPassForm() {
  $$('#auth-tabs .tab').forEach(t => t.classList.remove('active'));
  ['form-login', 'form-reset'].forEach(id => $('#' + id).classList.add('hidden'));
  $('#form-newpass').classList.remove('hidden');
  authMessage('A new-password page was opened through the recovery link.', 'info');
}

function wireAuthUi() {
  $$('#auth-tabs .tab').forEach(t => t.addEventListener('click', () => switchAuthTab(t.dataset.tab)));

  $('#form-login').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('#login-email').value.trim();
    const password = $('#login-password').value;
    if (!email || !password) return authMessage('Enter your email and password.', 'err');
    withAuthBtn(e.target.querySelector('.btn-primary'), async () => {
      const { error } = await Auth.client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      authMessage('Signed in successfully. Taking you to your results log…', 'ok');
      showToast('Signed in successfully.', 'success');
      setTimeout(() => { location.hash = '#/account'; }, 600);
    });
  });

  $('#form-reset').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('#reset-email').value.trim();
    if (!email) return authMessage('Enter the registered email.', 'err');
    withAuthBtn(e.target.querySelector('.btn-primary'), async () => {
      const { error } = await Auth.client.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname
      });
      if (error) throw error;
      authMessage('If that email is registered with us, you will receive a message containing a password reset link.', 'ok');
    });
  });

  $('#form-newpass').addEventListener('submit', (e) => {
    e.preventDefault();
    const p = $('#newpass').value;
    if (p.length < 6) return authMessage('The password must be at least 6 characters.', 'err');
    withAuthBtn(e.target.querySelector('.btn-primary'), async () => {
      const { error } = await Auth.client.auth.updateUser({ password: p });
      if (error) throw error;
      authMessage('The new password has been set successfully.', 'ok');
      setTimeout(() => { location.hash = '#/'; }, 700);
    });
  });

  $('#nav-logout').addEventListener('click', async () => {
    if (!Auth.configured) return;
    try { await Auth.client.auth.signOut(); showToast('Signed out.', 'info'); location.hash = '#/'; }
    catch (e) { showToast('Could not sign out: ' + (e.message || e), 'error'); }
  });
}

/* ============================================================================
   8) Saving student results — results table in Supabase (with RLS)
   ============================================================================ */
function resultsErrorMessage(e) {
  const m = (e && e.message) || String(e);
  if (/relation .*results.* does not exist|schema cache|Could not find the table/i.test(m))
    return 'The results table has not been created in the Supabase database yet — run the SQL statements in the setup notes (database and RLS policies section).';
  if (/permission|policy|row-level/i.test(m))
    return 'Permission error: make sure the RLS policies in the setup notes have been applied and that you are signed in with the account that owns the results.';
  return 'The database operation could not be completed: ' + m;
}

async function fetchResults(expId) {
  let q = Auth.client.from('results').select('*').order('created_at', { ascending: false });
  if (expId) q = q.eq('experiment_id', expId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

async function saveCurrentResult(exp) {
  if (!lastCalc) return;
  if (!Auth.user || !Auth.configured) {
    showToast('Saving a results log requires signing in (and Supabase setup).', 'warn');
    location.hash = '#/auth';
    return;
  }
  const btn = $('#btn-save-result');
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const notes = $('#chk-notes') ? $('#chk-notes').value.trim() : '';
    const payload = {
      experiment_id: exp.id,
      experiment_name: exp.title,
      inputs: JSON.stringify({ fields: lastCalc.v, rows: lastCalc.rows }),
      computed: JSON.stringify({
        outputs: (lastCalc.res.outputs || []).map(o => stripTags(o.label) + ' = ' + stripTags(String(o.value)) + ' ' + o.unit),
        verdict: lastCalc.res.verdict.text
      }),
      verdict: lastCalc.res.verdict.cls + ' — ' + lastCalc.res.verdict.text,
      error_pct: lastCalc.res.comparison ? Number(lastCalc.res.comparison.errorPct.toFixed(3)) : null,
      notes: notes || null
    };
    const { error } = await Auth.client.from('results').insert(payload);
    if (error) throw error;
    showToast('Result saved to your log.', 'success');
    loadSavedForExperiment(exp.id);
  } catch (e) {
    showToast(resultsErrorMessage(e), 'error');
  } finally {
    btn.disabled = false; btn.textContent = old;
  }
}

function fmtDate(iso) {
  try { return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }); }
  catch (e) { return String(iso); }
}

function savedItemHtml(r) {
  let outs = [];
  try { const c = JSON.parse(r.computed || '{}'); outs = c.outputs || []; } catch (e) {}
  const vcls = (r.verdict || '').startsWith('ok') ? 'ok' : ((r.verdict || '').startsWith('warn') ? 'warn' : ((r.verdict || '').startsWith('bad') ? 'bad' : 'info'));
  return `<div class="saved-item" data-id="${r.id}">
    <div class="s-main">
      <span class="s-title">${escapeHtml(r.experiment_name || '')}</span>
      <span class="s-date">${fmtDate(r.created_at)}</span>
      <div class="s-verdict"><span class="verdict ${vcls}" >${escapeHtml(r.verdict || '')}</span></div>
      ${outs.length ? '<div class="s-outputs">' + outs.map(o => '<span>' + escapeHtml(String(o)) + '</span>').join('<br>') + '</div>' : ''}
      ${r.notes ? '<div class="s-notes">' + escapeHtml(r.notes) + '</div>' : ''}
      ${r.error_pct != null ? '<span class="src-chip">Error percentage: ' + escapeHtml(String(r.error_pct)) + ' %</span>' : ''}
    </div>
    <div><button type="button" class="btn-danger" data-del-id="${r.id}">Delete</button></div>
  </div>`;
}

async function loadSavedForExperiment(expId) {
  const box = $('#exp-saved');
  if (!box) return;
  if (!Auth.user || !Auth.configured) {
    box.innerHTML = '<p class="missing-note">Sign in (requires Supabase setup) to see your saved results for this experiment.</p>';
    return;
  }
  box.innerHTML = '<p class="loading-inline">Loading your saved results</p>';
  try {
    const data = await fetchResults(expId);
    if (!data.length) { box.innerHTML = '<p class="missing-note">No saved results yet for this experiment.</p>'; return; }
    box.innerHTML = '<div class="saved-list">' + data.map(savedItemHtml).join('') + '</div>';
    wireDeleteButtons(box);
  } catch (e) {
    box.innerHTML = '<div class="state-box error"><span class="title">Could not load the results</span><p>' + escapeHtml(resultsErrorMessage(e)) + '</p></div>';
  }
}

function wireDeleteButtons(scope) {
  scope.querySelectorAll('[data-del-id]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delId);
      if (!confirm('Delete this result from your log?')) return;
      btn.disabled = true;
      try {
        const { error } = await Auth.client.from('results').delete().eq('id', id);
        if (error) throw error;
        const item = btn.closest('.saved-item');
        if (item) item.remove();
        showToast('Result deleted.', 'success');
      } catch (e) {
        btn.disabled = false;
        showToast(resultsErrorMessage(e), 'error');
      }
    });
  });
}

async function renderAccountView() {
  const info = $('#account-info');
  const resBox = $('#account-results');
  if (!Auth.user) {
    info.innerHTML = '<div class="state-box"><span class="title">You are not signed in</span><p>Saving and viewing your results log requires signing in. <a href="#/auth">Sign in</a> (account creation is not offered on this site).</p></div>';
    resBox.innerHTML = '';
    return;
  }
  const u = Auth.user;
  const idLabel = u.email ? u.email : (u.phone || 'user');
  const providers = (u.app_metadata && u.app_metadata.providers) ? u.app_metadata.providers.join(', ') : 'email';
  info.innerHTML = `<div class="account-box">
    <h2>Account details</h2>
    <p><strong>Account:</strong> <span>${escapeHtml(idLabel)}</span></p>
    <p><strong>Sign-in method:</strong> ${escapeHtml(providers)}</p>
    <p class="form-hint">Your results are tied to your account alone; no other user can view or edit them (RLS policies).</p>
    <div class="account-actions">
      <button type="button" class="btn-primary" id="btn-account-logout">Sign out</button>
      <button type="button" class="btn-danger" id="btn-delete-all">Delete my whole results log</button>
    </div>
  </div>`;
  $('#btn-account-logout').addEventListener('click', async () => {
    try { await Auth.client.auth.signOut(); showToast('Signed out.', 'info'); location.hash = '#/'; }
    catch (e) { showToast('Could not sign out.', 'error'); }
  });
  $('#btn-delete-all').addEventListener('click', async () => {
    if (!confirm('All your saved results will be permanently deleted. Are you sure?')) return;
    try {
      const { error } = await Auth.client.from('results').delete().eq('user_id', u.id);
      if (error) throw error;
      showToast('Your results log was deleted.', 'success');
      renderAccountView();
    } catch (e) { showToast(resultsErrorMessage(e), 'error'); }
  });

  resBox.innerHTML = '<p class="loading-inline">Loading your results log</p>';
  try {
    const data = await fetchResults();
    if (!data.length) {
      resBox.innerHTML = '<div class="state-box"><span class="title">No saved results yet</span><p>Open any experiment, enter your results in the “Check my results” form and save them to see them here.</p></div>';
      return;
    }
    resBox.innerHTML = '<div class="saved-list">' + data.map(savedItemHtml).join('') + '</div>';
    wireDeleteButtons(resBox);
  } catch (e) {
    resBox.innerHTML = '<div class="state-box error"><span class="title">Could not load the log</span><p>' + escapeHtml(resultsErrorMessage(e)) + '</p></div>';
  }
}

/* ============================================================================
   9) AI explanation — through a secure backend endpoint only
   ----------------------------------------------------------------------------
   - The AI button works on the CURRENT experiment and the user's entered
     results; it is enabled only after a successful calculation.
   - Requests go only to AI_PROXY_URL (a backend the project owner configures).
     No AI key ever lives in the browser, and no personal data (email, phone)
     is sent.
   - If AI is not configured or the call fails, the site says so honestly —
     it never fabricates an AI reply — and shows a clearly-labelled NON-AI
     fallback summary generated from the site's own calculator.
   - When the explanation is ready, the page smoothly scrolls to the AI panel
     placed directly below the results/calculation area.
   ============================================================================ */
async function runAiExplanation(exp) {
  const panel = $('#ai-panel');
  const textEl = $('#ai-text');
  panel.classList.remove('hidden');

  /* 1) Guard: data must exist before asking for an explanation */
  if (!lastCalc || !lastCalc.res) {
    textEl.innerHTML = '<p class="form-message err">No results to explain yet. Enter your readings in the form above and click “Calculate and review” first — the AI explanation is based on your entered data.</p>';
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  /* 2) Honest no-AI state + clearly-labelled non-AI fallback */
  if (!CONFIG.AI_PROXY_URL) {
    textEl.innerHTML =
      '<p class="form-message err">AI explanation is not configured on this site: no backend endpoint URL (AI_PROXY_URL) has been set in script.js.</p>' +
      '<p class="form-hint">No AI request was made and <strong>no AI reply is shown</strong> — nothing below is AI-generated. When the project owner configures a secure backend endpoint (see the setup notes), a detailed explanation of this review will be available here. The review above remains fully valid: it was computed programmatically from the manual’s equations.</p>' +
      aiFallbackHtml(exp);
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  /* 3) Real request through the backend proxy */
  textEl.innerHTML = '<p class="ai-loading">Requesting the explanation from the backend endpoint</p>';
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const payload = {
    experiment: { id: exp.id, code: exp.code, title: exp.title },
    laws: (exp.equations || []).map(q => stripTags(q.html) + (q.note ? ' (' + q.note + ')' : '')),
    inputs: { fields: lastCalc.v, rows: lastCalc.rows },
    computed_outputs: (lastCalc.res.outputs || []).map(o => stripTags(o.label) + ' = ' + stripTags(String(o.value)) + ' ' + o.unit),
    verdict: lastCalc.res.verdict.text,
    error_pct: lastCalc.res.comparison ? lastCalc.res.comparison.errorPct : null
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const resp = await fetch(CONFIG.AI_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    const text = data && (data.text || data.explanation || data.message);
    if (!text) throw new Error('The endpoint returned no explanation.');
    textEl.innerHTML = '<p>' + escapeHtml(String(text)).replace(/\n/g, '<br>') + '</p>';
  } catch (e) {
    const msg = e.name === 'AbortError' ? 'The connection timed out (45 seconds).' : (e.message || String(e));
    textEl.innerHTML =
      '<p class="form-message err">Could not reach the AI backend endpoint: ' + escapeHtml(msg) + '</p>' +
      '<p class="form-hint">No AI reply is shown, because none was received. The programmatic calculations above remain correct and independent of this service.</p>' +
      aiFallbackHtml(exp);
  } finally {
    clearTimeout(timer);
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

/* Clearly-labelled NON-AI fallback: deterministic summary built by the site's
   own calculator from the manual's equations. Not an AI reply. */
function aiFallbackHtml(exp) {
  if (!lastCalc || !lastCalc.res) return '';
  const res = lastCalc.res;
  const outs = (res.outputs || []).map(o => '<li>' + o.label + ' = ' + o.value + ' ' + o.unit + '</li>').join('');
  const errLine = res.comparison
    ? 'Error percentage vs the reference value: ' + fmt(res.comparison.errorPct, 3) + '% — ' + escapeHtml(res.verdict.text)
    : 'No reference value exists in the manual for this experiment, so no error percentage was computed.';
  const reasonList = (res.comparison && res.comparison.errorPct > CONFIG.ACCEPT_OK_PCT)
    ? '<p>Common sources of error to check (general study guidance, not from the manual): ' + DIFF_REASONS.slice(0, 3).join(' ') + '</p>'
    : '<p>Uncertainty sources worth noting whenever data supports them: reading resolution, zero offsets and drift of the apparatus between readings.</p>';
  return `<div class="ai-fallback">
    <h5>Fallback review summary <span class="fb-tag">NOT AI — site calculator</span></h5>
    <p>This summary was generated deterministically by this site’s calculator from the manual’s equations — it is not an AI response, and it invents no readings.</p>
    <ul>${outs}</ul>
    <p>${errLine}</p>
    ${reasonList}
    <p>Full step-by-step calculations are listed above in “Calculation steps and units”.</p>
  </div>`;
}

/* ============================================================================
   10) Initialization
   ============================================================================ */
function init() {
  /* Site name from the settings */
  $('#brand-name').textContent = CONFIG.SITE_NAME;
  $('#hero-title').textContent = CONFIG.SITE_NAME;
  $('#hero-sub').textContent = CONFIG.SITE_TAGLINE;
  $('#footer-name').textContent = CONFIG.SITE_NAME;

  /* Mobile menu */
  $('#nav-toggle').addEventListener('click', () => {
    const nav = $('#main-nav');
    const open = nav.classList.toggle('open');
    $('#nav-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  /* Home search: instant filtering + going to the experiments page */
  $('#home-search-input').addEventListener('input', (e) => {
    currentQuery = e.target.value;
    renderCardsInto('home');
  });
  $('#home-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    currentQuery = $('#home-search-input').value;
    $('#exp-search-input').value = currentQuery;
    location.hash = '#/experiments';
  });

  /* Experiments-page search */
  $('#exp-search-input').addEventListener('input', (e) => {
    currentQuery = e.target.value;
    renderCardsInto('exp');
  });
  $('#exp-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    currentQuery = $('#exp-search-input').value;
    renderCardsInto('exp');
  });

  /* Category filter chips */
  $$('#exp-filters .chip').forEach(chip => chip.addEventListener('click', () => {
    $$('#exp-filters .chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    currentCat = chip.dataset.cat;
    renderCardsInto('exp');
  }));

  /* Open a card on click */
  ['#home-cards', '#exp-cards'].forEach(sel => {
    const grid = $(sel);
    if (grid) grid.addEventListener('click', (e) => {
      const card = e.target.closest('.exp-card');
      if (card) location.hash = '#/experiment/' + card.dataset.id;
    });
  });

  /* Authentication */
  wireAuthUi();
  Auth.init();

  /* Initial loading state, then render the cards */
  showSkeletons('home', 8);
  setTimeout(() => renderCardsInto('home'), 420);

  /* Routing */
  window.addEventListener('hashchange', route);
  route();
}

document.addEventListener('DOMContentLoaded', init);
