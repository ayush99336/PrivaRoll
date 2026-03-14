import { NextRequest, NextResponse } from "next/server";

import {
  PayrollHttpError,
  parseEphemeralKeysForPublish,
  publishPayrollRun,
} from "@/server/payroll";

/**
 * POST /api/payroll/publish-registry
 *
 * Retries StealthKeyRegistry publication after a BitGo payroll batch succeeds.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ephemeralKeys = parseEphemeralKeysForPublish(body);
    const result = await publishPayrollRun(ephemeralKeys);

    return NextResponse.json({
      success: true,
      payrollRunId: result.payrollRunId,
      registryTxHash: result.registryTxHash,
      registryPublishStatus: result.registryPublishStatus,
    });
  } catch (error) {
    console.error("Registry publish retry failed:", error);

    if (error instanceof PayrollHttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json(
      {
        error: `Registry publish failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      },
      { status: 500 },
    );
  }
}
