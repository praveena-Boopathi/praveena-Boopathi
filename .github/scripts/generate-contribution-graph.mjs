#!/usr/bin/env node
/**
 * Generates a pure 3D isometric VOXEL contribution calendar SVG strictly from
 * REAL GitHub GraphQL API contribution data for GITHUB_USERNAME.
 *
 * STRICT DATA ACCURACY:
 *   - Every extruded voxel pillar represents ONE actual calendar day.
 *   - Pillar height and stacked voxel segments correspond directly to the day's
 *     real contributionCount (zero contributions = flat empty recessed slot).
 *   - Zero fabricated values, zero random data, zero placeholder activity.
 *   - Exits non-zero on any API or validation error without overwriting the SVG.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "praveena-Boopathi";
const TOKEN = process.env.GITHUB_TOKEN || "";
const OUTPUT_PATH = process.env.OUTPUT_PATH || "assets/contribution-graph.svg";

const LEVEL_MAP = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

// Neon cyan, electric blue, teal, and subtle purple 3D voxel materials.
// Level 0 (0 contributions) is strictly rendered as a flat empty recessed tile.
const MATERIALS = [
  { top: "#091326", left: "#091326", right: "#091326", edge: "#1C2E4E", seam: "#1C2E4E", glow: false }, // 0: empty
  { top: "#2DD4BF", left: "#0F766E", right: "#0A4852", edge: "#5EEAD4", seam: "#062F38", glow: false }, // Q1: teal
  { top: "#38BDF8", left: "#0284C7", right: "#0C4A82", edge: "#7DD3FC", seam: "#082F58", glow: false }, // Q2: electric blue
  { top: "#67E8F9", left: "#06B6D4", right: "#0E6080", edge: "#CFFAFE", seam: "#083D54", glow: true  }, // Q3: neon cyan
  { top: "#A5B4FC", left: "#6366F1", right: "#4C1D95", edge: "#E0E7FF", seam: "#2E1065", glow: true  }, // Q4: cyan-violet peak
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function fmt(n) {
  return Number(n).toFixed(1);
}

function pt(x, y) {
  return `${fmt(x)},${fmt(y)}`;
}

function assertValidCalendar(calendar, login) {
  if (!calendar?.weeks?.length) {
    throw new Error("Invalid contribution calendar: missing weeks array.");
  }
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  let dayCount = 0;
  let sumCounts = 0;
  for (const w of calendar.weeks) {
    for (const d of w.contributionDays) {
      if (!dateRe.test(d.date)) throw new Error(`Invalid date: ${d.date}`);
      if (!Number.isInteger(d.contributionCount) || d.contributionCount < 0) {
        throw new Error(`Invalid contributionCount on ${d.date}: ${d.contributionCount}`);
      }
      if (!Number.isInteger(d.level) || d.level < 0 || d.level > 4) {
        throw new Error(`Invalid level on ${d.date}: ${d.level}`);
      }
      if (d.contributionCount === 0 && d.level !== 0) {
        throw new Error(`Data inconsistency on ${d.date}: count=0 but level=${d.level}`);
      }
      if (d.contributionCount > 0 && d.level === 0) {
        throw new Error(`Data inconsistency on ${d.date}: count=${d.contributionCount} but level=0`);
      }
      dayCount += 1;
      sumCounts += d.contributionCount;
    }
  }
  if (dayCount < 300) throw new Error(`Too few contribution days (${dayCount}) for ${login}.`);
  return { dayCount, sumCounts };
}

async function fetchCalendarGraphQL(login, token) {
  if (!token) {
    throw new Error("GITHUB_TOKEN is required to query the GitHub GraphQL API.");
  }

  const query = `
    query($login: String!) {
      user(login: $login) {
        login
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                contributionLevel
              }
            }
          }
        }
      }
    }
  `;

  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": `${login}-3d-voxel-calendar`,
    },
    body: JSON.stringify({ query, variables: { login } }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub GraphQL API HTTP ${response.status}: ${body.slice(0, 300)}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`GitHub GraphQL API errors: ${JSON.stringify(payload.errors)}`);
  }

  const user = payload.data?.user;
  if (!user?.contributionsCollection?.contributionCalendar) {
    throw new Error(`Missing contributionCalendar for user "${login}".`);
  }

  const raw = user.contributionsCollection.contributionCalendar;
  const weeks = raw.weeks.map((week) => ({
    contributionDays: week.contributionDays.map((day) => {
      const level = LEVEL_MAP[day.contributionLevel];
      if (level === undefined) {
        throw new Error(`Unknown contributionLevel "${day.contributionLevel}" on ${day.date}`);
      }
      return {
        date: day.date,
        contributionCount: day.contributionCount,
        level,
      };
    }),
  }));

  return {
    login: user.login,
    sourceLabel: "GitHub GraphQL API",
    totalContributions: raw.totalContributions,
    weeks,
  };
}

function renderVoxelCalendarSvg(calendar) {
  const days = calendar.weeks
    .flatMap((w) => w.contributionDays)
    .sort((a, b) => a.date.localeCompare(b.date));

  const startDate = days[0]?.date || "";
  const endDate = days[days.length - 1]?.date || "";
  const maxCount = Math.max(1, ...days.map((d) => d.contributionCount));
  const emptyDays = days.filter((d) => d.contributionCount === 0).length;
  const numWeeks = calendar.weeks.length;

  const width = 1280;
  const height = 640;

  // Large, prominent isometric projection vectors
  const wx = 18.2;
  const wy = -4.5;
  const rx = -20.5;
  const ry = 13.8;
  const ox = 216;
  const oy = 468;

  const ux = 0.42 * wx;
  const uy = 0.42 * wy;
  const vx = 0.42 * rx;
  const vy = 0.42 * ry;

  const iso = (w, d) => [ox + w * wx + d * rx, oy + w * wy + d * ry];

  // Outer 3D floating glass pedestal
  const pad = 0.75;
  const b0 = iso(-pad, -pad);
  const b1 = iso(numWeeks - 1 + pad, -pad);
  const b2 = iso(numWeeks - 1 + pad, 6 + pad);
  const b3 = iso(-pad, 6 + pad);
  const slabDepth = 22;

  // Month labels along front-right edge
  const monthNodes = [];
  let prevMonth = -1;
  let lastLabelX = -999;
  for (let w = 0; w < numWeeks; w += 1) {
    const first = calendar.weeks[w].contributionDays[0];
    if (!first) continue;
    const mNum = Number(first.date.slice(5, 7)) - 1;
    if (mNum !== prevMonth) {
      const [lx, ly] = iso(w, 7.35);
      if (lastLabelX < 0 || lx - lastLabelX >= 52) {
        monthNodes.push(
          `<text x="${fmt(lx)}" y="${fmt(ly + 18)}" class="mono" font-size="11" font-weight="600" fill="#7DD3FC" text-anchor="middle">${MONTHS[mNum]}</text>`
        );
        lastLabelX = lx;
      }
      prevMonth = mNum;
    }
  }

  // Weekday labels along left edge
  const dayLabels = [
    { d: 1, t: "MON" },
    { d: 3, t: "WED" },
    { d: 5, t: "FRI" },
  ].map(({ d, t }) => {
    const [dx, dy] = iso(-1.45, d);
    return `<text x="${fmt(dx)}" y="${fmt(dy + 4)}" class="mono" font-size="9.5" fill="#64748B" text-anchor="end">${t}</text>`;
  });

  // Painter's algorithm back -> front extruded voxel pillars
  const voxelNodes = [];
  for (let w = numWeeks - 1; w >= 0; w -= 1) {
    const week = calendar.weeks[w];
    const delay = (w * 0.030).toFixed(3);
    const byDay = new Map();
    for (const day of week.contributionDays) {
      const wd = new Date(`${day.date}T00:00:00Z`).getUTCDay();
      byDay.set(wd, day);
    }

    for (let d = 0; d <= 6; d += 1) {
      const day = byDay.get(d);
      if (!day) continue;

      const [cx, cy] = iso(w, d);
      const p0x = cx - ux - vx, p0y = cy - uy - vy;
      const p1x = cx + ux - vx, p1y = cy + uy - vy;
      const p2x = cx + ux + vx, p2y = cy + uy + vy;
      const p3x = cx - ux + vx, p3y = cy - uy + vy;
      const m = MATERIALS[day.level];
      const cntTxt =
        day.contributionCount === 0
          ? "No contributions"
          : day.contributionCount === 1
            ? "1 contribution"
            : `${day.contributionCount} contributions`;
      const tip = `${escapeXml(day.date)}: ${escapeXml(cntTxt)}`;

      if (day.contributionCount === 0) {
        // Strict rule: 0 contributions = flat empty recessed socket (height = 0)
        voxelNodes.push(
          `<polygon points="${pt(p0x, p0y)} ${pt(p1x, p1y)} ${pt(p2x, p2y)} ${pt(p3x, p3y)}" fill="${m.top}" stroke="${m.edge}" stroke-width="0.7" opacity="0.92"><title>${tip}</title></polygon>`
        );
      } else {
        // Real voxel extrusion height proportional to actual contributionCount
        const unitH = 122 / maxCount;
        const h = Math.max(10, Math.round(day.contributionCount * unitH));
        const t0y = p0y - h, t1y = p1y - h, t2y = p2y - h, t3y = p3y - h;
        const glowAttr = m.glow ? ' filter="url(#neonGlow)"' : "";
        const peakClass = day.level >= 3 ? " peak" : "";

        // Voxel cube seams along extruded vertical faces (1 seam line per real commit when room permits)
        const maxSeams = Math.min(day.contributionCount - 1, Math.floor(h / 10));
        let seamLines = "";
        for (let s = 1; s <= maxSeams; s += 1) {
          const sy = (s / (maxSeams + 1)) * h;
          seamLines +=
            `<polyline points="${pt(p3x, p3y - sy)} ${pt(p2x, p2y - sy)} ${pt(p1x, p1y - sy)}" fill="none" stroke="${m.seam}" stroke-width="0.75" stroke-opacity="0.72"/>`;
        }

        const specEdge =
          day.level >= 2
            ? `<line x1="${fmt(p3x)}" y1="${fmt(t3y)}" x2="${fmt(p2x)}" y2="${fmt(t2y)}" stroke="#FFFFFF" stroke-width="${day.level >= 3 ? 1.05 : 0.7}" stroke-opacity="${day.level >= 3 ? 0.8 : 0.45}"/>`
            : "";

        voxelNodes.push(
          `<g class="voxel${peakClass}" style="animation-delay:${delay}s">` +
            `<title>${tip}</title>` +
            // Front-left face
            `<polygon points="${pt(p3x, p3y)} ${pt(p2x, p2y)} ${pt(p2x, t2y)} ${pt(p3x, t3y)}" fill="${m.left}" stroke="${m.edge}" stroke-width="0.45" stroke-opacity="0.58"/>` +
            // Front-right face
            `<polygon points="${pt(p2x, p2y)} ${pt(p1x, p1y)} ${pt(p1x, t1y)} ${pt(p2x, t2y)}" fill="${m.right}" stroke="${m.edge}" stroke-width="0.45" stroke-opacity="0.48"/>` +
            // Voxel stacking seams
            seamLines +
            // Luminous top face
            `<polygon points="${pt(p0x, t0y)} ${pt(p1x, t1y)} ${pt(p2x, t2y)} ${pt(p3x, t3y)}" fill="${m.top}" stroke="${m.edge}" stroke-width="0.75"${glowAttr}/>` +
            specEdge +
          `</g>`
        );
      }
    }
  }

  // Compact 3D Voxel Intensity Legend (bottom-right)
  const legendItems = [
    { l: 0, h: 0, t: "0" },
    { l: 1, h: 8, t: "Q1" },
    { l: 2, h: 15, t: "Q2" },
    { l: 3, h: 22, t: "Q3" },
    { l: 4, h: 29, t: "Q4" },
  ]
    .map((it, i) => {
      const lx = 1018 + i * 48;
      const ly = 584;
      const m = MATERIALS[it.l];
      const lp0x = lx, lp0y = ly - 4.5;
      const lp1x = lx + 9, lp1y = ly;
      const lp2x = lx, lp2y = ly + 4.5;
      const lp3x = lx - 9, lp3y = ly;
      if (it.h === 0) {
        return `<g>
          <polygon points="${pt(lp0x, lp0y)} ${pt(lp1x, lp1y)} ${pt(lp2x, lp2y)} ${pt(lp3x, lp3y)}" fill="${m.top}" stroke="${m.edge}" stroke-width="0.8"/>
          <text x="${lx}" y="${ly + 19}" text-anchor="middle" class="mono" font-size="9.5" fill="#64748B">${it.t}</text>
        </g>`;
      }
      return `<g>
        <polygon points="${pt(lp3x, lp3y)} ${pt(lp2x, lp2y)} ${pt(lp2x, lp2y - it.h)} ${pt(lp3x, lp3y - it.h)}" fill="${m.left}"/>
        <polygon points="${pt(lp2x, lp2y)} ${pt(lp1x, lp1y)} ${pt(lp1x, lp1y - it.h)} ${pt(lp2x, lp2y - it.h)}" fill="${m.right}"/>
        <polygon points="${pt(lp0x, lp0y - it.h)} ${pt(lp1x, lp1y - it.h)} ${pt(lp2x, lp2y - it.h)} ${pt(lp3x, lp3y - it.h)}" fill="${m.top}" stroke="${m.edge}" stroke-width="0.55"/>
        <text x="${lx}" y="${ly + 19}" text-anchor="middle" class="mono" font-size="9.5" fill="#94A3B8">${it.t}</text>
      </g>`;
    })
    .join("");

  const updatedUtc = new Date().toISOString().slice(0, 10);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" role="img" aria-label="3D Voxel GitHub Contribution Calendar for ${escapeXml(calendar.login)}: ${calendar.totalContributions} real contributions from ${startDate} to ${endDate}">
  <defs>
    <linearGradient id="bgNavy" x1="0" y1="0" x2="${width}" y2="${height}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#030712"/>
      <stop offset="48%" stop-color="#071128"/>
      <stop offset="100%" stop-color="#0F0B29"/>
    </linearGradient>
    <radialGradient id="glowCyan" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#06B6D4" stop-opacity="0.30"/>
      <stop offset="60%" stop-color="#0EA5E9" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="#030712" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowPurple" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#7C3AED" stop-opacity="0.24"/>
      <stop offset="60%" stop-color="#4F46E5" stop-opacity="0.07"/>
      <stop offset="100%" stop-color="#030712" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="borderNeon" x1="0" y1="0" x2="${width}" y2="${height}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#22D3EE" stop-opacity="0.80"/>
      <stop offset="50%" stop-color="#3B82F6" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#8B5CF6" stop-opacity="0.76"/>
    </linearGradient>
    <linearGradient id="titleGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="50%" stop-color="#67E8F9"/>
      <stop offset="100%" stop-color="#A78BFA"/>
    </linearGradient>
    <linearGradient id="slabTop" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0D1936" stop-opacity="0.96"/>
      <stop offset="100%" stop-color="#081022" stop-opacity="0.98"/>
    </linearGradient>
    <linearGradient id="slabFront" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0891B2" stop-opacity="0.52"/>
      <stop offset="52%" stop-color="#1E3A8A" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#6D28D9" stop-opacity="0.65"/>
    </linearGradient>
    <linearGradient id="slabSide" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#4C1D95" stop-opacity="0.82"/>
      <stop offset="100%" stop-color="#070B1E" stop-opacity="0.96"/>
    </linearGradient>
    <linearGradient id="scanBeam" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#22D3EE" stop-opacity="0"/>
      <stop offset="50%" stop-color="#CFFAFE" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#8B5CF6" stop-opacity="0"/>
    </linearGradient>
    <filter id="neonGlow" x="-45%" y="-45%" width="190%" height="190%">
      <feGaussianBlur stdDeviation="2.2" result="b"/>
      <feMerge><feMergeNode in="b" opacity="0.72"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="floorShadow" x="-12%" y="-12%" width="124%" height="145%">
      <feGaussianBlur stdDeviation="18"/>
    </filter>
    <clipPath id="clipCanvas"><rect width="${width}" height="${height}" rx="22"/></clipPath>
    <style>
      .sans { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; }
      .mono { font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; }
      .voxel { animation: cascadeRise 0.85s cubic-bezier(0.22, 1, 0.36, 1) both; }
      .peak { animation: cascadeRise 0.85s cubic-bezier(0.22, 1, 0.36, 1) both, neonBreath 3.8s ease-in-out 1.5s infinite; }
      .beam { animation: sweepX 7.5s linear infinite; }
      .dot { animation: dotPulse 2.2s ease-in-out infinite; }
      @keyframes cascadeRise {
        0% { opacity: 0.52; transform: translateY(12px); }
        100% { opacity: 1; transform: translateY(0px); }
      }
      @keyframes neonBreath {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.82; }
      }
      @keyframes sweepX {
        0% { transform: translateX(-280px); }
        100% { transform: translateX(${width + 260}px); }
      }
      @keyframes dotPulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.35; }
      }
    </style>
  </defs>

  <g clip-path="url(#clipCanvas)">
    <!-- Subtle Futuristic Dark Navy Background -->
    <rect width="${width}" height="${height}" fill="url(#bgNavy)"/>
    <circle cx="310" cy="310" r="360" fill="url(#glowCyan)"/>
    <circle cx="990" cy="230" r="350" fill="url(#glowPurple)"/>

    <!-- Subtle Perspective Floor Grid -->
    <g stroke="#38BDF8" stroke-opacity="0.065" stroke-width="1">
      <line x1="0" y1="450" x2="1280" y2="450"/>
      <line x1="0" y1="504" x2="1280" y2="504"/>
      <line x1="0" y1="566" x2="1280" y2="566"/>
      <line x1="640" y1="220" x2="-120" y2="640"/>
      <line x1="640" y1="220" x2="240" y2="640"/>
      <line x1="640" y1="220" x2="640" y2="640"/>
      <line x1="640" y1="220" x2="1040" y2="640"/>
      <line x1="640" y1="220" x2="1400" y2="640"/>
    </g>

    <!-- Animated Top Scan Beam -->
    <rect class="beam" x="0" y="0" width="280" height="3" fill="url(#scanBeam)"/>

    <!-- Minimal Title Header (NO dashboard cards / NO area chart!) -->
    <g transform="translate(46, 30)">
      <circle class="dot" cx="6" cy="7" r="4" fill="#22D3EE"/>
      <text x="18" y="11" class="mono" font-size="10.5" font-weight="600" fill="#7DD3FC" letter-spacing="1.4">3D VOXEL CONTRIBUTION CALENDAR</text>
      <text x="0" y="42" class="sans" font-size="28" font-weight="800" fill="url(#titleGrad)">${escapeXml(calendar.login)}</text>
      <text x="0" y="61" class="mono" font-size="10.5" fill="#94A3B8">${startDate} → ${endDate} · ${calendar.totalContributions.toLocaleString("en-US")} real contributions · ${emptyDays} empty days</text>
    </g>

    <!-- Subtle Ground Contact Shadow -->
    <polygon points="${pt(b0[0], b0[1] + slabDepth + 24)} ${pt(b1[0], b1[1] + slabDepth + 24)} ${pt(b2[0], b2[1] + slabDepth + 28)} ${pt(b3[0], b3[1] + slabDepth + 28)}" fill="#020617" opacity="0.78" filter="url(#floorShadow)"/>

    <!-- 3D Floating Platform Slab -->
    <polygon points="${pt(b3[0], b3[1])} ${pt(b2[0], b2[1])} ${pt(b2[0], b2[1] + slabDepth)} ${pt(b3[0], b3[1] + slabDepth)}" fill="url(#slabFront)" stroke="#22D3EE" stroke-opacity="0.50" stroke-width="1"/>
    <polygon points="${pt(b2[0], b2[1])} ${pt(b1[0], b1[1])} ${pt(b1[0], b1[1] + slabDepth)} ${pt(b2[0], b2[1] + slabDepth)}" fill="url(#slabSide)" stroke="#8B5CF6" stroke-opacity="0.44" stroke-width="1"/>
    <polygon points="${pt(b0[0], b0[1])} ${pt(b1[0], b1[1])} ${pt(b2[0], b2[1])} ${pt(b3[0], b3[1])}" fill="url(#slabTop)" stroke="url(#borderNeon)" stroke-width="1.35"/>

    <!-- Neon Pedestal Edge Rails -->
    <line x1="${fmt(b3[0])}" y1="${fmt(b3[1])}" x2="${fmt(b2[0])}" y2="${fmt(b2[1])}" stroke="#22D3EE" stroke-width="1.9" stroke-opacity="0.86"/>
    <line x1="${fmt(b2[0])}" y1="${fmt(b2[1])}" x2="${fmt(b1[0])}" y2="${fmt(b1[1])}" stroke="#A855F7" stroke-width="1.5" stroke-opacity="0.72"/>

    <!-- Isometric Day & Month Labels -->
    ${dayLabels.join("\n    ")}
    ${monthNodes.join("\n    ")}

    <!-- Individual 3D Extruded Voxel Cubes (Painter's Algorithm Back -> Front) -->
    ${voxelNodes.join("\n    ")}

    <!-- Minimal Footer Attribution -->
    <text x="46" y="616" class="mono" font-size="9.5" fill="#64748B">Source: ${escapeXml(calendar.sourceLabel)} · 1 voxel pillar = 1 actual day · Updated ${updatedUtc} UTC</text>

    <!-- Compact 3D Intensity Legend -->
    <text x="984" y="590" class="mono" font-size="9.5" fill="#7DD3FC" text-anchor="end" letter-spacing="0.8">LESS</text>
    ${legendItems}
    <text x="1234" y="590" class="mono" font-size="9.5" fill="#C4B5FD" letter-spacing="0.8">MORE</text>
  </g>

  <rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="21.25" fill="none" stroke="url(#borderNeon)" stroke-width="1.5"/>
</svg>
`;
}

async function main() {
  const calendar = await fetchCalendarGraphQL(USERNAME, TOKEN);
  const { dayCount, sumCounts } = assertValidCalendar(calendar, USERNAME);
  const svg = renderVoxelCalendarSvg(calendar);

  await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, svg, "utf8");

  console.log(
    `Generated ${OUTPUT_PATH} from ${calendar.sourceLabel} for ${calendar.login}: ` +
      `${calendar.totalContributions} total (cell sum ${sumCounts}) across ${dayCount} days.`
  );
}

main().catch((err) => {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
});
