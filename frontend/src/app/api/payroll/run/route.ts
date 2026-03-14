import { NextRequest, NextResponse } from "next/server";

import {
  PayrollHttpError,
  derivePayrollEntries,
  executeBitGoPayrollBatch,
  parsePayrollRequest,
  publishPayrollRun,
} from "@/server/payroll";

/**
 * POST /api/payroll/run
 *
 * Executes a stealth payroll run on Base Sepolia:
 * 1. Validates the BitGo-backed payroll request
 * 2. Derives one-time stealth addresses for every employee
 * 3. Sends the batch through BitGo sendMany
 * 4. Publishes the ephemeral scan data to StealthKeyRegistry
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { walletPassphrase, employees } = parsePayrollRequest(body);
    const { ephemeralKeys, recipients } = derivePayrollEntries(employees);

    const { txHash } = await executeBitGoPayrollBatch({
      walletPassphrase,
      recipients,
    });

    try {
      const registryResult = await publishPayrollRun(ephemeralKeys);

      return NextResponse.json({
        success: true,
        txHash,
        recipientCount: employees.length,
        ephemeralKeys,
        payrollRunId: registryResult.payrollRunId,
        registryTxHash: registryResult.registryTxHash,
        registryPublishStatus: registryResult.registryPublishStatus,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Registry publication failed";

      return NextResponse.json({
        success: true,
        txHash,
        recipientCount: employees.length,
        ephemeralKeys,
        registryPublishStatus: "failed",
        registryError: message,
        timestamp: new Date().toISOString(),
      });
    }
  } catch (error) {
    console.error("Payroll run failed:", error);

    if (error instanceof PayrollHttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json(
      {
        error: `Payroll execution failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      },
      { status: 500 },
    );
  }
}
