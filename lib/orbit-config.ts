import { readFileSync } from "node:fs";
import { join } from "node:path";
import { projects } from "./experience";

// This is the safe YAML reader already used by the Markdown front matter.
const yaml: { safeLoad(source: string): unknown } = require("js-yaml");

export type MapPoint = [number, number];
export type StationPosition = { wide: MapPoint; portrait: MapPoint };
export type OpeningSettings = { desktopTravel: number; mobileTravel: number };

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

export const openingSettings: OpeningSettings = {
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
