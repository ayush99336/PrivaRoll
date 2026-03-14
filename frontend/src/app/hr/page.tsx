"use client";

import Link from "next/link";
import { useState } from "react";

import {
  type PayrollEphemeralKey,
  type PayrollRunResult,
  type RegistryPublishResult,
} from "@/lib/payroll";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";

interface Employee {
  ensName: string;
  metaPublicKey: string;
  amountETH: string;
}

export default function HRDashboard() {
  const [employees, setEmployees] = useState<Employee[]>([
    { ensName: "", metaPublicKey: "", amountETH: "" },
  ]);
  const [walletPassphrase, setWalletPassphrase] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [isRetryingRegistry, setIsRetryingRegistry] = useState(false);
  const [result, setResult] = useState<PayrollRunResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const addEmployee = () => {
    setEmployees([
      ...employees,
      { ensName: "", metaPublicKey: "", amountETH: "" },
    ]);
  };

  const removeEmployee = (index: number) => {
    setEmployees(employees.filter((_, i) => i !== index));
  };

  const updateEmployee = (
    index: number,
    field: keyof Employee,
    value: string,
  ) => {
    const updated = [...employees];
    updated[index][field] = value;
    setEmployees(updated);
  };

  const runPayroll = async () => {
    setIsRunning(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch(`${API_URL}/api/payroll/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ walletPassphrase, employees }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Payroll run failed");
      }

      setResult(data as PayrollRunResult);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsRunning(false);
    }
  };

  const retryRegistryPublish = async () => {
    if (!result) {
      return;
    }

    setIsRetryingRegistry(true);
    setError(null);

    try {
      const res = await fetch(`${API_URL}/api/payroll/publish-registry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ephemeralKeys: result.ephemeralKeys }),
      });

      const data = (await res.json()) as
        | RegistryPublishResult
        | { error?: string };
      if (!res.ok || !("success" in data)) {
        const errorMessage = "error" in data ? data.error : undefined;
        throw new Error(errorMessage || "Registry publish retry failed");
      }

      setResult({
        ...result,
        payrollRunId: data.payrollRunId,
        registryTxHash: data.registryTxHash,
        registryPublishStatus: data.registryPublishStatus,
        registryError: undefined,
      });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsRetryingRegistry(false);
    }
  };

  const exportEphemeralKeys = (ephemeralKeys: PayrollEphemeralKey[]) => {
    const blob = new Blob([JSON.stringify(ephemeralKeys, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "privaroll-ephemeral-keys.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  const resultTone =
    result?.registryPublishStatus === "failed"
      ? {
          border: "border-yellow-500/50",
          bg: "bg-yellow-900/20",
          title: "text-yellow-300",
          heading: "Payroll Sent, Registry Publish Pending",
        }
      : {
          border: "border-green-500/50",
          bg: "bg-green-900/20",
          title: "text-green-400",
          heading: "Payroll Executed Successfully",
        };

  return (
    <main className="min-h-screen p-8 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-8">
        <div>
          <Link
            href="/"
            className="text-sm text-gray-500 hover:text-gray-300 mb-2 inline-block"
          >
            ← Back to Home
          </Link>
          <h1 className="text-3xl font-bold flex items-center gap-3">
            <span>🏢</span>
            <span className="bg-gradient-to-r from-privaroll-primary to-privaroll-secondary bg-clip-text text-transparent">
              HR Dashboard
            </span>
          </h1>
          <p className="text-gray-400 mt-1">
            Run BitGo-backed stealth payroll on Base Sepolia
          </p>
        </div>
      </div>

      <div className="mb-6 p-4 border border-gray-800 rounded-xl bg-gray-900/50">
        <label className="block text-sm font-medium text-gray-400 mb-2">
          BitGo Wallet Passphrase
        </label>
        <input
          type="password"
          value={walletPassphrase}
          onChange={(e) => setWalletPassphrase(e.target.value)}
          placeholder="Enter the BitGo wallet passphrase..."
          className="w-full px-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-privaroll-primary"
        />
        <p className="text-xs text-gray-500 mt-2">
          Used only to unlock the BitGo wallet for this payroll batch.
        </p>
      </div>

      <div className="mb-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold">Employees</h2>
          <button
            onClick={addEmployee}
            className="px-4 py-2 bg-privaroll-primary/20 border border-privaroll-primary/50 rounded-lg text-privaroll-primary hover:bg-privaroll-primary/30 transition-colors text-sm"
          >
            + Add Employee
          </button>
        </div>

        <div className="space-y-4">
          {employees.map((emp, i) => (
            <div
              key={i}
              className="p-4 border border-gray-800 rounded-xl bg-gray-900/50"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm text-gray-500">Employee #{i + 1}</span>
                {employees.length > 1 && (
                  <button
                    onClick={() => removeEmployee(i)}
                    className="text-red-400 hover:text-red-300 text-sm"
                  >
                    Remove
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={emp.ensName}
                  onChange={(e) => updateEmployee(i, "ensName", e.target.value)}
                  placeholder="ENS name (e.g., alice.eth)"
                  className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-privaroll-primary text-sm"
                />
                <input
                  type="text"
                  value={emp.metaPublicKey}
                  onChange={(e) =>
                    updateEmployee(i, "metaPublicKey", e.target.value)
                  }
                  placeholder="Stealth meta public key (hex)"
                  className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-privaroll-primary text-sm font-mono"
                />
                <input
                  type="text"
                  value={emp.amountETH}
                  onChange={(e) =>
                    updateEmployee(i, "amountETH", e.target.value)
                  }
                  placeholder="ETH amount (in wei)"
                  className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-privaroll-primary text-sm"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <button
        onClick={runPayroll}
        disabled={isRunning || !walletPassphrase || employees.length === 0}
        className="w-full py-3 bg-gradient-to-r from-privaroll-primary to-privaroll-secondary text-white font-semibold rounded-xl hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isRunning ? "⏳ Executing via BitGo..." : "🚀 Run BitGo Stealth Payroll"}
      </button>

      {error && (
        <div className="mt-6 p-4 border border-red-500/50 rounded-xl bg-red-900/20">
          <p className="text-red-400">❌ {error}</p>
        </div>
      )}

      {result && (
        <div
          className={`mt-6 p-6 border rounded-xl ${resultTone.border} ${resultTone.bg}`}
        >
          <h3 className={`text-lg font-semibold mb-3 ${resultTone.title}`}>
            ✅ {resultTone.heading}
          </h3>
          <div className="space-y-2 text-sm">
            <p className="text-gray-300">
              <span className="text-gray-500">BitGo TX Hash:</span>{" "}
              <a
                href={`https://sepolia.basescan.org/tx/${result.txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-privaroll-secondary hover:underline"
              >
                {result.txHash}
              </a>
            </p>
            <p className="text-gray-300">
              <span className="text-gray-500">Recipients:</span>{" "}
              {result.recipientCount}
            </p>
            <p className="text-gray-300">
              <span className="text-gray-500">Registry Status:</span>{" "}
              {result.registryPublishStatus}
            </p>
            {typeof result.payrollRunId === "number" && (
              <p className="text-gray-300">
                <span className="text-gray-500">Payroll Run ID:</span>{" "}
                {result.payrollRunId}
              </p>
            )}
            {result.registryTxHash && (
              <p className="text-gray-300">
                <span className="text-gray-500">Registry TX:</span>{" "}
                <a
                  href={`https://sepolia.basescan.org/tx/${result.registryTxHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-privaroll-secondary hover:underline"
                >
                  {result.registryTxHash}
                </a>
              </p>
            )}
            <p className="text-gray-300">
              <span className="text-gray-500">Timestamp:</span>{" "}
              {result.timestamp}
            </p>
          </div>

          {result.registryError && (
            <div className="mt-4 p-4 border border-yellow-500/40 rounded-xl bg-black/20">
              <p className="text-sm text-yellow-200">
                Registry publish failed after the BitGo transfer. Employees can
                still recover their scan data from the payload below.
              </p>
              <p className="text-xs text-yellow-100/80 mt-2 break-all">
                {result.registryError}
              </p>
              <button
                onClick={retryRegistryPublish}
                disabled={isRetryingRegistry}
                className="mt-3 px-4 py-2 bg-yellow-500/20 border border-yellow-400/50 rounded-lg text-yellow-100 hover:bg-yellow-500/30 transition-colors disabled:opacity-50"
              >
                {isRetryingRegistry
                  ? "⏳ Retrying Registry Publish..."
                  : "Retry Registry Publish"}
              </button>
            </div>
          )}

          <div className="mt-4">
            <div className="flex items-center justify-between gap-3 mb-2">
              <h4 className="text-sm font-medium text-gray-400">
                Ephemeral Keys Payload
              </h4>
              <button
                onClick={() => exportEphemeralKeys(result.ephemeralKeys)}
                className="px-3 py-1.5 text-xs bg-gray-800 border border-gray-700 rounded-lg text-gray-200 hover:border-gray-500 transition-colors"
              >
                Export JSON
              </button>
            </div>
            <p className="text-xs text-gray-500 mb-3">
              Share or archive this payload so employees can scan for stealth
              payments, even if registry publication needs a retry.
            </p>
            <div className="space-y-2">
              {result.ephemeralKeys.map((key, i) => (
                <div
                  key={i}
                  className="p-3 bg-gray-800 rounded-lg text-xs font-mono"
                >
                  {key.ensName && (
                    <p className="text-gray-400">
                      ENS: <span className="text-white">{key.ensName}</span>
                    </p>
                  )}
                  <p className="text-gray-400">
                    Stealth:{" "}
                    <span className="text-white">{key.stealthAddress}</span>
                  </p>
                  <p className="text-gray-400 truncate">
                    Ephemeral:{" "}
                    <span className="text-white">{key.ephemeralPublicKey}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
