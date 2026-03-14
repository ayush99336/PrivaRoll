import "server-only";

import { ethers } from "ethers";
import * as secp from "@noble/secp256k1";

import {
  type PayrollEmployeeInput,
  type PayrollEphemeralKey,
} from "@/lib/payroll";
import { generateStealthPayment } from "@/lib/stealth";

const STEALTH_REGISTRY_ABI = [
  "function publishPayrollRun(bytes[] calldata ephemeralPublicKeys, address[] calldata stealthAddresses) external returns (uint256)",
  "event PayrollRunCreated(uint256 indexed payrollRunId, address indexed issuer, uint256 timestamp, uint256 recipientCount)",
] as const;

export class PayrollHttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "PayrollHttpError";
    this.status = status;
  }
}

interface BitGoConfig {
  accessToken: string;
  walletId: string;
  env: string;
  coin: string;
}

interface RegistryConfig {
  registryAddress: string;
  publisherPrivateKey: string;
  rpcUrl: string;
}

interface BitGoExecutionResult {
  txHash: string;
}

interface RegistryPublicationResult {
  payrollRunId: number;
  registryTxHash: string;
  registryPublishStatus: "published";
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new PayrollHttpError(
      500,
      `Server misconfiguration: ${name} must be set.`,
    );
  }
  return value;
}

export function parsePayrollRequest(body: unknown): {
  walletPassphrase: string;
  employees: PayrollEmployeeInput[];
} {
  if (!body || typeof body !== "object") {
    throw new PayrollHttpError(400, "Request body must be a JSON object.");
  }

  const { walletPassphrase, employees } = body as {
    walletPassphrase?: unknown;
    employees?: unknown;
  };

  if (typeof walletPassphrase !== "string" || walletPassphrase.trim().length === 0) {
    throw new PayrollHttpError(400, "Missing required field: walletPassphrase");
  }

  if (!Array.isArray(employees) || employees.length === 0) {
    throw new PayrollHttpError(400, "Missing required field: employees[]");
  }

  const parsedEmployees = employees.map((employee, index) =>
    parseEmployee(employee, index),
  );

  return {
    walletPassphrase: walletPassphrase.trim(),
    employees: parsedEmployees,
  };
}

function parseEmployee(employee: unknown, index: number): PayrollEmployeeInput {
  if (!employee || typeof employee !== "object") {
    throw new PayrollHttpError(
      400,
      `Employee #${index + 1} must be a JSON object.`,
    );
  }

  const { ensName, metaPublicKey, amountETH } = employee as {
    ensName?: unknown;
    metaPublicKey?: unknown;
    amountETH?: unknown;
  };

  if (typeof metaPublicKey !== "string" || metaPublicKey.trim().length === 0) {
    throw new PayrollHttpError(
      400,
      `Employee #${index + 1} is missing a stealth meta public key.`,
    );
  }

  if (typeof amountETH !== "string" || !/^\d+$/.test(amountETH)) {
    throw new PayrollHttpError(
      400,
      `Employee #${index + 1} must provide amountETH as a wei-denominated integer string.`,
    );
  }

  if (BigInt(amountETH) <= BigInt(0)) {
    throw new PayrollHttpError(
      400,
      `Employee #${index + 1} amountETH must be greater than zero.`,
    );
  }

  return {
    ensName: typeof ensName === "string" && ensName.trim().length > 0
      ? ensName.trim()
      : undefined,
    metaPublicKey: normalizeCompressedPublicKey(metaPublicKey),
    amountETH,
  };
}

function normalizeCompressedPublicKey(publicKey: string): string {
  const normalized = publicKey.startsWith("0x") ? publicKey.slice(2) : publicKey;

  if (!/^(02|03)[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new PayrollHttpError(
      400,
      "Invalid stealth meta public key. Expected a compressed secp256k1 public key.",
    );
  }

  try {
    secp.ProjectivePoint.fromHex(normalized);
  } catch {
    throw new PayrollHttpError(400, "Invalid stealth meta public key.");
  }

  return normalized;
}

export function derivePayrollEntries(
  employees: PayrollEmployeeInput[],
): {
  ephemeralKeys: PayrollEphemeralKey[];
  recipients: Array<{ address: string; amount: string }>;
} {
  const ephemeralKeys: PayrollEphemeralKey[] = [];
  const recipients: Array<{ address: string; amount: string }> = [];

  for (const employee of employees) {
    try {
      const derived = generateStealthPayment(employee.metaPublicKey);
      ephemeralKeys.push({
        ensName: employee.ensName,
        ephemeralPublicKey: derived.ephemeralPublicKey,
        stealthAddress: derived.stealthAddress,
      });
      recipients.push({
        address: derived.stealthAddress,
        amount: employee.amountETH,
      });
    } catch (error) {
      throw new PayrollHttpError(
        400,
        `Failed to derive stealth address for ${employee.ensName || "employee"}.`,
      );
    }
  }

  return {
    ephemeralKeys,
    recipients,
  };
}

function getBitGoConfig(): BitGoConfig {
  return {
    accessToken: requireEnv("BITGO_ACCESS_TOKEN"),
    walletId: requireEnv("BITGO_WALLET_ID"),
    env: process.env.BITGO_ENV || "test",
    coin: process.env.BITGO_COIN || "tbaseeth",
  };
}

export async function executeBitGoPayrollBatch(params: {
  walletPassphrase: string;
  recipients: Array<{ address: string; amount: string }>;
}): Promise<BitGoExecutionResult> {
  const config = getBitGoConfig();
  const { BitGo } = await import("bitgo");

  const bitgo = new BitGo({ env: config.env as any });
  bitgo.authenticateWithAccessToken({ accessToken: config.accessToken });

  const wallet = await (bitgo as any)
    .coin(config.coin)
    .wallets()
    .get({ id: config.walletId });
  const transaction = await wallet.sendMany({
    recipients: params.recipients.map((recipient) => ({
      address: recipient.address,
      amount: recipient.amount,
    })),
    walletPassphrase: params.walletPassphrase,
    message: `PrivaRoll Batch Run - ${new Date().toISOString()}`,
  });

  const txHash =
    typeof transaction?.txid === "string" && transaction.txid.length > 0
      ? transaction.txid
      : typeof transaction?.hash === "string" && transaction.hash.length > 0
        ? transaction.hash
        : null;

  if (!txHash) {
    throw new PayrollHttpError(
      502,
      "BitGo sendMany did not return a transaction hash.",
    );
  }

  return { txHash };
}

function getRegistryConfig(): RegistryConfig {
  const registryAddress = requireEnv("STEALTH_REGISTRY_ADDRESS");
  if (!ethers.isAddress(registryAddress)) {
    throw new PayrollHttpError(
      500,
      "Server misconfiguration: STEALTH_REGISTRY_ADDRESS must be a valid address.",
    );
  }

  return {
    registryAddress,
    publisherPrivateKey: requireEnv("REGISTRY_PUBLISHER_PRIVATE_KEY"),
    rpcUrl: process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
  };
}

export function parseEphemeralKeysForPublish(body: unknown): PayrollEphemeralKey[] {
  if (!body || typeof body !== "object") {
    throw new PayrollHttpError(400, "Request body must be a JSON object.");
  }

  const { ephemeralKeys } = body as { ephemeralKeys?: unknown };
  if (!Array.isArray(ephemeralKeys) || ephemeralKeys.length === 0) {
    throw new PayrollHttpError(400, "Missing required field: ephemeralKeys[]");
  }

  return ephemeralKeys.map((entry, index) => parseEphemeralKey(entry, index));
}

function parseEphemeralKey(entry: unknown, index: number): PayrollEphemeralKey {
  if (!entry || typeof entry !== "object") {
    throw new PayrollHttpError(
      400,
      `ephemeralKeys[${index}] must be a JSON object.`,
    );
  }

  const { ensName, ephemeralPublicKey, stealthAddress } = entry as {
    ensName?: unknown;
    ephemeralPublicKey?: unknown;
    stealthAddress?: unknown;
  };

  if (
    typeof ephemeralPublicKey !== "string" ||
    ephemeralPublicKey.trim().length === 0
  ) {
    throw new PayrollHttpError(
      400,
      `ephemeralKeys[${index}] is missing ephemeralPublicKey.`,
    );
  }

  if (typeof stealthAddress !== "string" || !ethers.isAddress(stealthAddress)) {
    throw new PayrollHttpError(
      400,
      `ephemeralKeys[${index}] has an invalid stealthAddress.`,
    );
  }

  const normalizedKey = normalizeCompressedPublicKey(ephemeralPublicKey);

  return {
    ensName: typeof ensName === "string" && ensName.trim().length > 0
      ? ensName.trim()
      : undefined,
    ephemeralPublicKey: normalizedKey,
    stealthAddress: ethers.getAddress(stealthAddress),
  };
}

export async function publishPayrollRun(
  ephemeralKeys: PayrollEphemeralKey[],
): Promise<RegistryPublicationResult> {
  const config = getRegistryConfig();
  const provider = new ethers.JsonRpcProvider(config.rpcUrl);
  const publisher = new ethers.Wallet(
    withHexPrefix(config.publisherPrivateKey),
    provider,
  );
  const registry = new ethers.Contract(
    config.registryAddress,
    STEALTH_REGISTRY_ABI,
    publisher,
  );

  const tx = await registry.publishPayrollRun(
    ephemeralKeys.map((entry) => withHexPrefix(entry.ephemeralPublicKey)),
    ephemeralKeys.map((entry) => entry.stealthAddress),
  );
  const receipt = await tx.wait();

  const iface = new ethers.Interface(STEALTH_REGISTRY_ABI);
  let payrollRunId: number | null = null;

  for (const log of receipt?.logs || []) {
    try {
      const parsed = iface.parseLog(log);
      if (parsed?.name === "PayrollRunCreated") {
        payrollRunId = Number(parsed.args.payrollRunId);
        break;
      }
    } catch {
      continue;
    }
  }

  if (payrollRunId === null) {
    throw new PayrollHttpError(
      502,
      "Registry publish succeeded but no PayrollRunCreated event was found.",
    );
  }

  return {
    payrollRunId,
    registryTxHash: tx.hash,
    registryPublishStatus: "published",
  };
}

function withHexPrefix(value: string): string {
  return value.startsWith("0x") ? value : `0x${value}`;
}
