import oppsRaw from "../../data/opponents-default-2over1.json";
import teachingRaw from "../../data/auction-teaching.json";
import ssRaw from "../../data/system-stelios-sotos.json";
import { parseSystemFile } from "../engine/load.ts";
import { applyTeaching } from "../engine/teaching.ts";
import type { Teaching } from "../engine/teaching.ts";
import { SEATS } from "../engine/types.ts";
import type { Seat, SystemFile } from "../engine/types.ts";

const TEACHING = teachingRaw as unknown as Teaching;

export const PARTNERSHIP_SYSTEM: SystemFile = applyTeaching(parseSystemFile(ssRaw), "partnership", TEACHING);
export const OPPONENT_SYSTEM: SystemFile = applyTeaching(parseSystemFile(oppsRaw), "opponents", TEACHING);

/** The leader's side plays the partnership system, the other side the default 2/1. */
export function profilesFor(leader: Seat, own: SystemFile = PARTNERSHIP_SYSTEM, opps: SystemFile = OPPONENT_SYSTEM): Record<Seat, SystemFile> {
  const mine = SEATS.indexOf(leader) % 2;
  return Object.fromEntries(SEATS.map((s) => [s, SEATS.indexOf(s) % 2 === mine ? own : opps])) as Record<Seat, SystemFile>;
}
