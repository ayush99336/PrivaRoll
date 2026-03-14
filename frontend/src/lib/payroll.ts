export interface PayrollEmployeeInput {
  ensName?: string;
  metaPublicKey: string;
  amountETH: string;
}

export interface PayrollEphemeralKey {
  ensName?: string;
  ephemeralPublicKey: string;
  stealthAddress: string;
}

export type RegistryPublishStatus = "published" | "failed";

export interface PayrollRunResult {
  success: boolean;
  txHash: string;
  recipientCount: number;
  ephemeralKeys: PayrollEphemeralKey[];
  payrollRunId?: number;
  registryTxHash?: string;
  registryPublishStatus: RegistryPublishStatus;
  registryError?: string;
  timestamp: string;
}

export interface RegistryPublishResult {
  success: true;
  payrollRunId: number;
  registryTxHash: string;
  registryPublishStatus: "published";
}
