"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import DottedMap from "dotted-map";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { AiBrandMark } from "@/components/ui/ai-brand-mark";
import type { AiBrandId, AiLogoMarker } from "@/data/ai-map-logos";

export type WorldMapPoint = {
  lat: number;
  lng: number;
  label?: string;
};

export type WorldMapConnection = {
  start: WorldMapPoint;
  end: WorldMapPoint;
};

export type WorldMapLogoMarker = {
  id: string;
  brandId: AiBrandId;
  name: string;
  country: string;
  city?: string;
  lat: number;
  lng: number;
};

type WorldMapProps = {
  connections?: WorldMapConnection[];
  logoMarkers?: WorldMapLogoMarker[];
  lineColor?: string;
  dotColor?: string;
  className?: string;
  interactive?: boolean;
  showPulseDots?: boolean;
};

type ProjectedPoint = {
  x: number;
  y: number;
  leftPercent: number;
  topPercent: number;
  label?: string;
};

type SpreadLogo = WorldMapLogoMarker &
  ProjectedPoint & {
    anchorLeftPercent: number;
    anchorTopPercent: number;
    displayLeftPercent: number;
    displayTopPercent: number;
  };

const MAP_HEIGHT = 55;
/** Container aspect ratio (width / height), matches aspect-[2.15/1] */
const MAP_ASPECT_RATIO = 2.15;
/**
 * Minimum center-to-center distance between logos, expressed in "width %".
 * A logo marker is ~34px; on a ~820px wide map that is ~4.2% of width, so 7
 * leaves a clear gap between neighbors.
 */
const MIN_LOGO_DISTANCE_PERCENT = 7;
/** Many passes so dense clusters (Beijing / Bay Area) fully separate. */
const SPREAD_ITERATIONS = 260;
/** Final repulsion-only passes that guarantee non-overlap. */
const FINAL_SEPARATION_ITERATIONS = 160;
/** Weak pull keeps logos in their region without preventing separation. */
const ANCHOR_PULL_STRENGTH = 0.02;
const MAP_EDGE_PADDING_PERCENT = 3.5;

function createArcPath(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): string {
  const midX = (startX + endX) / 2;
  const distance = Math.hypot(endX - startX, endY - startY);
  const midY = Math.min(startY, endY) - Math.max(distance * 0.22, 6);
  return `M ${startX} ${startY} Q ${midX} ${midY} ${endX} ${endY}`;
}

function projectWithMap(
  dottedMap: DottedMap,
  mapWidth: number,
  mapHeight: number,
  point: WorldMapPoint,
): ProjectedPoint {
  const pin = dottedMap.getPin({ lat: point.lat, lng: point.lng });
  if (!pin) {
    return {
      x: mapWidth / 2,
      y: mapHeight / 2,
      leftPercent: 50,
      topPercent: 50,
      label: point.label,
    };
  }
  return {
    x: pin.x,
    y: pin.y,
    leftPercent: (pin.x / mapWidth) * 100,
    topPercent: (pin.y / mapHeight) * 100,
    label: point.label,
  };
}

/**
 * Push overlapping logos apart while keeping them near their geographic anchors.
 * Result is display positions + leader lines back to true map anchors.
 */
function spreadLogosToAvoidOverlap(
  logos: Array<WorldMapLogoMarker & ProjectedPoint>,
): SpreadLogo[] {
  if (logos.length === 0) {
    return [];
  }

  // Work in width-normalized space so vertical/horizontal gaps compare fairly.
  // topPercent is a % of the (short) height; divide by aspect to convert it
  // into the same "% of width" unit used for leftPercent.
  const toNormalizedTop = (topPercent: number) => topPercent / MAP_ASPECT_RATIO;
  const fromNormalizedTop = (normalizedTop: number) =>
    normalizedTop * MAP_ASPECT_RATIO;

  const anchors = logos.map((logo) => ({
    left: logo.leftPercent,
    top: toNormalizedTop(logo.topPercent),
  }));

  const positions = anchors.map((anchor) => ({
    left: anchor.left,
    top: anchor.top,
  }));

  const topMin = MAP_EDGE_PADDING_PERCENT / MAP_ASPECT_RATIO;
  const topMax = (100 - MAP_EDGE_PADDING_PERCENT) / MAP_ASPECT_RATIO;

  const clampPosition = (position: { left: number; top: number }) => {
    position.left = Math.min(
      100 - MAP_EDGE_PADDING_PERCENT,
      Math.max(MAP_EDGE_PADDING_PERCENT, position.left),
    );
    position.top = Math.min(topMax, Math.max(topMin, position.top));
  };

  for (let iteration = 0; iteration < SPREAD_ITERATIONS; iteration += 1) {
    for (let indexA = 0; indexA < positions.length; indexA += 1) {
      for (let indexB = indexA + 1; indexB < positions.length; indexB += 1) {
        const pointA = positions[indexA];
        const pointB = positions[indexB];
        if (!pointA || !pointB) {
          continue;
        }

        let deltaLeft = pointB.left - pointA.left;
        let deltaTop = pointB.top - pointA.top;
        let distance = Math.hypot(deltaLeft, deltaTop);

        // Same stack: deterministic push direction so it fans out
        if (distance < 0.01) {
          const angle = ((indexA + indexB * 7) % 12) * (Math.PI / 6);
          deltaLeft = Math.cos(angle);
          deltaTop = Math.sin(angle);
          distance = 0.01;
        }

        if (distance >= MIN_LOGO_DISTANCE_PERCENT) {
          continue;
        }

        const overlap = (MIN_LOGO_DISTANCE_PERCENT - distance) / 2;
        const unitLeft = deltaLeft / distance;
        const unitTop = deltaTop / distance;
        const pushLeft = unitLeft * overlap;
        const pushTop = unitTop * overlap;

        pointA.left -= pushLeft;
        pointA.top -= pushTop;
        pointB.left += pushLeft;
        pointB.top += pushTop;
      }
    }

    // Gentle pull back toward geographic anchors (weak, so spreading wins)
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index];
      const anchor = anchors[index];
      if (!position || !anchor) {
        continue;
      }
      position.left += (anchor.left - position.left) * ANCHOR_PULL_STRENGTH;
      position.top += (anchor.top - position.top) * ANCHOR_PULL_STRENGTH;
      clampPosition(position);
    }
  }

  // Final hard-separation pass with no anchor pull: pure repulsion always
  // converges to a non-overlapping layout given the map has enough room.
  for (let iteration = 0; iteration < FINAL_SEPARATION_ITERATIONS; iteration += 1) {
    let hadOverlap = false;
    for (let indexA = 0; indexA < positions.length; indexA += 1) {
      for (let indexB = indexA + 1; indexB < positions.length; indexB += 1) {
        const pointA = positions[indexA];
        const pointB = positions[indexB];
        if (!pointA || !pointB) {
          continue;
        }
        let deltaLeft = pointB.left - pointA.left;
        let deltaTop = pointB.top - pointA.top;
        let distance = Math.hypot(deltaLeft, deltaTop);
        if (distance < 0.01) {
          const angle = ((indexA + indexB * 7) % 12) * (Math.PI / 6);
          deltaLeft = Math.cos(angle);
          deltaTop = Math.sin(angle);
          distance = 0.01;
        }
        if (distance >= MIN_LOGO_DISTANCE_PERCENT) {
          continue;
        }
        hadOverlap = true;
        const overlap = (MIN_LOGO_DISTANCE_PERCENT - distance) / 2 + 0.05;
        const unitLeft = deltaLeft / distance;
        const unitTop = deltaTop / distance;
        pointA.left -= unitLeft * overlap;
        pointA.top -= unitTop * overlap;
        pointB.left += unitLeft * overlap;
        pointB.top += unitTop * overlap;
        clampPosition(pointA);
        clampPosition(pointB);
      }
    }
    if (!hadOverlap) {
      break;
    }
  }

  return logos.map((logo, index) => {
    const position = positions[index];
    const displayLeft = position ? position.left : logo.leftPercent;
    const displayTop = position
      ? fromNormalizedTop(position.top)
      : logo.topPercent;
    return {
      ...logo,
      anchorLeftPercent: logo.leftPercent,
      anchorTopPercent: logo.topPercent,
      displayLeftPercent: displayLeft,
      displayTopPercent: displayTop,
      leftPercent: displayLeft,
      topPercent: displayTop,
    };
  });
}

export function buildConnectionsFromLogoIds(
  markers: AiLogoMarker[],
  connectionPairs: Array<{ startId: string; endId: string }>,
): WorldMapConnection[] {
  const markersById = new Map(markers.map((marker) => [marker.id, marker]));
  const connections: WorldMapConnection[] = [];

  for (const pair of connectionPairs) {
    const startMarker = markersById.get(pair.startId);
    const endMarker = markersById.get(pair.endId);
    if (!startMarker || !endMarker) {
      continue;
    }
    connections.push({
      start: {
        lat: startMarker.lat,
        lng: startMarker.lng,
        label: startMarker.name,
      },
      end: {
        lat: endMarker.lat,
        lng: endMarker.lng,
        label: endMarker.name,
      },
    });
  }

  return connections;
}

export function WorldMap({
  connections = [],
  logoMarkers = [],
  lineColor = "#0ea5e9",
  dotColor = "#94a3b8",
  className,
  interactive = true,
  showPulseDots = false,
}: WorldMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pointerOffset, setPointerOffset] = useState({ x: 0, y: 0 });
  const [activeLogoId, setActiveLogoId] = useState<string | null>(null);

  const mapProjection = useMemo(() => {
    const dottedMap = new DottedMap({ height: MAP_HEIGHT, grid: "diagonal" });
    const svgMarkup = dottedMap.getSVG({
      radius: 0.22,
      color: dotColor,
      shape: "circle",
    });
    const viewBoxMatch = svgMarkup.match(/viewBox="([^"]+)"/);
    const viewBox = viewBoxMatch?.[1] ?? `0 0 109 ${MAP_HEIGHT}`;
    const viewBoxParts = viewBox.split(/\s+/).map(Number);
    const mapWidth = viewBoxParts[2] || 109;
    const mapHeight = viewBoxParts[3] || MAP_HEIGHT;
    const svgDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svgMarkup)}`;

    const projectedConnections = connections.map((connection) => {
      const start = projectWithMap(
        dottedMap,
        mapWidth,
        mapHeight,
        connection.start,
      );
      const end = projectWithMap(dottedMap, mapWidth, mapHeight, connection.end);
      return {
        start,
        end,
        path: createArcPath(start.x, start.y, end.x, end.y),
      };
    });

    const rawProjectedLogos = logoMarkers.map((marker) => {
      const projected = projectWithMap(dottedMap, mapWidth, mapHeight, {
        lat: marker.lat,
        lng: marker.lng,
        label: marker.name,
      });
      return {
        ...marker,
        ...projected,
      };
    });

    const projectedLogos = spreadLogosToAvoidOverlap(rawProjectedLogos);

    const uniquePulsePoints = new Map<string, ProjectedPoint>();
    if (showPulseDots || logoMarkers.length === 0) {
      for (const connection of projectedConnections) {
        const startKey = `${connection.start.x.toFixed(2)}-${connection.start.y.toFixed(2)}`;
        const endKey = `${connection.end.x.toFixed(2)}-${connection.end.y.toFixed(2)}`;
        uniquePulsePoints.set(startKey, connection.start);
        uniquePulsePoints.set(endKey, connection.end);
      }
    }

    return {
      svgDataUrl,
      viewBox,
      projectedConnections,
      projectedLogos,
      pulsePoints: [...uniquePulsePoints.values()],
    };
  }, [connections, dotColor, logoMarkers, showPulseDots]);

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!interactive || !containerRef.current) {
      return;
    }
    const bounds = containerRef.current.getBoundingClientRect();
    const normalizedX = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
    const normalizedY = ((event.clientY - bounds.top) / bounds.height) * 2 - 1;
    setPointerOffset({
      x: normalizedX * 6,
      y: normalizedY * 4,
    });
  }

  function handlePointerLeave() {
    setPointerOffset({ x: 0, y: 0 });
  }

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn(
        "world-map relative w-full select-none aspect-[2.15/1]",
        className,
      )}
    >
      <div
        className="absolute inset-0 will-change-transform transition-transform duration-200 ease-out"
        style={{
          transform: `translate3d(${pointerOffset.x}px, ${pointerOffset.y}px, 0)`,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={mapProjection.svgDataUrl}
          alt=""
          draggable={false}
          className="pointer-events-none h-full w-full object-contain opacity-90 [mask-image:linear-gradient(to_bottom,transparent,black_10%,black_90%,transparent)]"
        />

        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
          preserveAspectRatio="none"
          aria-hidden
        >
          {/* Leader lines: geographic anchor → spread logo */}
          {mapProjection.projectedLogos.map((logo) => {
            const hasOffset =
              Math.hypot(
                logo.displayLeftPercent - logo.anchorLeftPercent,
                logo.displayTopPercent - logo.anchorTopPercent,
              ) > 1.2;
            if (!hasOffset) {
              return null;
            }
            return (
              <g key={`leader-${logo.id}`}>
                <circle
                  cx={logo.anchorLeftPercent}
                  cy={logo.anchorTopPercent}
                  r="0.45"
                  fill={lineColor}
                  opacity="0.55"
                />
                <line
                  x1={logo.anchorLeftPercent}
                  y1={logo.anchorTopPercent}
                  x2={logo.displayLeftPercent}
                  y2={logo.displayTopPercent}
                  stroke={lineColor}
                  strokeOpacity="0.35"
                  strokeWidth="0.28"
                  strokeDasharray="0.8 0.6"
                />
              </g>
            );
          })}
        </svg>

        <svg
          viewBox={mapProjection.viewBox}
          className="pointer-events-none absolute inset-0 h-full w-full"
          preserveAspectRatio="xMidYMid meet"
          aria-hidden
        >
          {mapProjection.projectedConnections.map((connection, index) => (
            <g key={`connection-${index}`}>
              <path
                d={connection.path}
                fill="none"
                stroke={lineColor}
                strokeOpacity="0.12"
                strokeWidth="0.28"
              />
              <motion.path
                d={connection.path}
                fill="none"
                stroke="url(#world-map-path-gradient)"
                strokeWidth="0.34"
                strokeLinecap="round"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: [0, 0.85, 0.85, 0] }}
                transition={{
                  duration: 2.6,
                  delay: 0.16 * index,
                  ease: "easeInOut",
                  repeat: Infinity,
                  repeatDelay: 1,
                }}
              />
            </g>
          ))}

          <defs>
            <linearGradient
              id="world-map-path-gradient"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" stopColor="white" stopOpacity="0" />
              <stop offset="10%" stopColor={lineColor} stopOpacity="1" />
              <stop offset="90%" stopColor={lineColor} stopOpacity="1" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </linearGradient>
          </defs>
        </svg>

        {mapProjection.pulsePoints.map((point, index) => (
          <div
            key={`pulse-${index}`}
            className="pointer-events-none absolute"
            style={{
              left: `${point.leftPercent}%`,
              top: `${point.topPercent}%`,
              transform: "translate(-50%, -50%)",
            }}
          >
            <div
              className="relative size-2 rounded-full"
              style={{ backgroundColor: lineColor }}
            >
              <div
                className="absolute inset-0 animate-ping rounded-full opacity-30"
                style={{ backgroundColor: lineColor }}
              />
            </div>
          </div>
        ))}

        {mapProjection.projectedLogos.map((logo, index) => {
          const isActive = activeLogoId === logo.id;
          return (
            <button
              key={logo.id}
              type="button"
              className={cn(
                "group absolute z-10 -translate-x-1/2 -translate-y-1/2 outline-none transition-transform duration-200",
                isActive && "z-30",
              )}
              style={{
                left: `${logo.displayLeftPercent}%`,
                top: `${logo.displayTopPercent}%`,
                animationDelay: `${index * 40}ms`,
              }}
              onMouseEnter={() => setActiveLogoId(logo.id)}
              onMouseLeave={() => setActiveLogoId(null)}
              onFocus={() => setActiveLogoId(logo.id)}
              onBlur={() => setActiveLogoId(null)}
              aria-label={`${logo.name} · ${logo.country}${logo.city ? ` · ${logo.city}` : ""}`}
            >
              <span className="relative flex flex-col items-center">
                <span
                  className={cn(
                    "relative size-8 rounded-full bg-white shadow-[0_2px_10px_rgba(15,23,42,0.12)] ring-2 ring-white transition duration-200 sm:size-9",
                    isActive && "scale-125 ring-sky-200",
                  )}
                >
                  <AiBrandMark brandId={logo.brandId} className="size-full" />
                </span>

                <span
                  className={cn(
                    "pointer-events-none absolute top-[calc(100%+8px)] z-20 max-w-[9.5rem] rounded-md border border-neutral-200 bg-white/95 px-2 py-1 text-left shadow-md backdrop-blur transition",
                    isActive
                      ? "translate-y-0 opacity-100"
                      : "pointer-events-none translate-y-1 opacity-0",
                  )}
                >
                  <span className="block truncate text-[11px] font-semibold text-neutral-900">
                    {logo.name}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-neutral-500">
                    {logo.country}
                    {logo.city ? ` · ${logo.city}` : ""}
                  </span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
