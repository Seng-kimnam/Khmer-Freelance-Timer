export type MonthlyTimesheetEntry = {
  entryId: string;
  projectId: string;
  projectName: string;
  startedAt: string;
  endedAt: string | null;
  source: "timer" | "manual";
  durationSeconds: number;
};

export type MonthlyTimesheetData = {
  version: 1;
  companyId: string;
  freelancerId: string;
  freelancerName: string;
  periodStart: string;
  periodEnd: string;
  hourlyRate: string;
  generatedAt: string;
  entries: MonthlyTimesheetEntry[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isMonthlyTimesheetData(
  value: unknown,
): value is MonthlyTimesheetData {
  if (!isRecord(value) || value.version !== 1) return false;
  if (
    typeof value.companyId !== "string" ||
    typeof value.freelancerId !== "string" ||
    typeof value.freelancerName !== "string" ||
    typeof value.periodStart !== "string" ||
    typeof value.periodEnd !== "string" ||
    typeof value.hourlyRate !== "string" ||
    typeof value.generatedAt !== "string" ||
    !Array.isArray(value.entries)
  ) {
    return false;
  }

  return value.entries.every(
    (entry) =>
      isRecord(entry) &&
      typeof entry.entryId === "string" &&
      typeof entry.projectId === "string" &&
      typeof entry.projectName === "string" &&
      typeof entry.startedAt === "string" &&
      (typeof entry.endedAt === "string" || entry.endedAt === null) &&
      (entry.source === "timer" || entry.source === "manual") &&
      typeof entry.durationSeconds === "number" &&
      Number.isSafeInteger(entry.durationSeconds) &&
      entry.durationSeconds >= 0,
  );
}

export function getMonthlyTimesheetCanonicalData(
  data: MonthlyTimesheetData,
) {
  return JSON.stringify({
    version: data.version,
    companyId: data.companyId,
    freelancerId: data.freelancerId,
    freelancerName: data.freelancerName,
    periodStart: data.periodStart,
    periodEnd: data.periodEnd,
    hourlyRate: data.hourlyRate,
    generatedAt: data.generatedAt,
    entries: data.entries.map((entry) => ({
      entryId: entry.entryId,
      projectId: entry.projectId,
      projectName: entry.projectName,
      startedAt: entry.startedAt,
      endedAt: entry.endedAt,
      source: entry.source,
      durationSeconds: entry.durationSeconds,
    })),
  });
}

export function createMonthlyTimesheetCsv(
  data: MonthlyTimesheetData,
  checksum: string,
) {
  const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
  return [
    ["format", "payload", "sha256"],
    [
      "khmer-freelance-timesheet-v1",
      JSON.stringify(data),
      checksum,
    ],
  ]
    .map((row) => row.map(escape).join(","))
    .join("\r\n");
}

export function parseMonthlyTimesheetCsv(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    if (quoted) {
      if (character === '"' && csv[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && csv[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("The timesheet CSV has an unfinished quoted field.");
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  if (
    rows.length !== 2 ||
    rows[0][0] !== "format" ||
    rows[0][1] !== "payload" ||
    rows[0][2] !== "sha256" ||
    rows[1][0] !== "khmer-freelance-timesheet-v1" ||
    !rows[1][1] ||
    !rows[1][2]
  ) {
    throw new Error("This is not a supported monthly timesheet CSV.");
  }

  let reportData: unknown;
  try {
    reportData = JSON.parse(rows[1][1]);
  } catch {
    throw new Error("The timesheet CSV contains invalid report data.");
  }

  return { reportData, checksum: rows[1][2] };
}
