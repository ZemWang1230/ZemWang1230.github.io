import { readFileSync } from "node:fs";
import { join } from "node:path";
import { projects } from "./experience";
import type { Landmarks, OpeningArt, PlanetFraming } from "./opening-camera";

// This is the safe YAML reader already used by the Markdown front matter.
const yaml: { safeLoad(source: string): unknown } = require("js-yaml");

export type MapPoint = [number, number];
export type StationPosition = { wide: MapPoint; portrait: MapPoint };
export type OpeningSettings = {
  desktopTravel: number;
  mobileTravel: number;
  landmarks: Landmarks;
  planet: PlanetFraming;
};

function record(value: unknown, key: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`config.yaml: expected a mapping for ${key}`);
  }
  return value as Record<string, unknown>;
}

function numberIn(value: unknown, min: number, max: number, key: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`config.yaml: ${key} must be a number between ${min} and ${max}`);
  }
  return value;
}

function point(value: unknown, key: string): MapPoint {
  if (!Array.isArray(value) || value.length !== 2) throw new Error(`config.yaml: ${key} needs [x, y]`);
  return [numberIn(value[0], 0, 100, key), numberIn(value[1], 0, 100, key)];
}

const config = record(yaml.safeLoad(readFileSync(join(process.cwd(), "config.yaml"), "utf8")), "root");
const opening = record(config.opening, "opening");
const stations = record(config.stations, "stations");
const marks = record(opening.landmarks, "opening.landmarks");
const landmarks = {} as Landmarks;
const framing = record(opening.planet, "opening.planet");
const planet = {} as PlanetFraming;
for (const name of [
  "window",
  "approach",
  "orbit",
  "phone-window",
  "phone-orbit",
] as const satisfies readonly OpeningArt[]) {
  const mark = marks[name],
    key = "opening.landmarks." + name;
  if (!Array.isArray(mark) || mark.length !== 3)
    throw new Error("config.yaml: " + key + " needs [x, y, window-band width]");
  landmarks[name] = {
    x: numberIn(mark[0], 0, 1, key),
    y: numberIn(mark[1], 0, 1, key),
    band: numberIn(mark[2], 0.01, 2, key),
  };
  const disk = framing[name],
    where = "opening.planet." + name;
  if (!Array.isArray(disk) || disk.length !== 4)
    throw Error("config.yaml: " + where + " needs [center x, center y, radius x, radius y]");
  numberIn(disk[3], 0.01, 3, where); // Retain the original plate measurement in existing four-value configs.
  planet[name] = {
    x: numberIn(disk[0], -2, 3, where),
    y: numberIn(disk[1], -2, 3, where),
    radius: numberIn(disk[2], 0.01, 3, where),
  };
}

if (
  landmarks.window.band <= landmarks.approach.band ||
  landmarks.approach.band <= landmarks.orbit.band ||
  landmarks["phone-window"].band <= landmarks["phone-orbit"].band
) {
  throw new Error("config.yaml: the apparent window-band width must decrease along each opening path");
}

export const openingSettings: OpeningSettings = {
  landmarks,
  planet,
  desktopTravel: numberIn(opening.desktopTravel, 0.25, 4, "opening.desktopTravel"),
  mobileTravel: numberIn(opening.mobileTravel, 0.25, 4, "opening.mobileTravel"),
};

export const stationPositions: Record<string, StationPosition> = Object.fromEntries(
  projects.map(({ id }) => {
    const station = record(stations[id], `stations.${id}`);
    return [
      id,
      {
        wide: point(station.wide, `stations.${id}.wide`),
        portrait: point(station.portrait, `stations.${id}.portrait`),
      },
    ];
  }),
);
