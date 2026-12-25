import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { getViewer } from "@/lib/auth";
import { getStravaStatus } from "@/lib/strava/status";

/** GET /api/strava/status — estado de conexión sin tokens. */
export async function GET() {
  const viewer = await getViewer();
  if (!viewer) return jsonError("No autenticado.", 401);
  const status = await getStravaStatus(viewer);
  return NextResponse.json(status, { headers: { "Cache-Control": "private, no-store" } });
}
