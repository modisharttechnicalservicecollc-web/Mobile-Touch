
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Ban, Boxes, Hash, IndianRupee } from "lucide-react";
import { apiFetch } from "./lib/api";
import { getCached, setCached, invalidateCache } from "./lib/clientCache";
import { isAssignedBranchForbidden, resolveSingleBranchId } from "./lib/branchSelection";
import { formatBusinessDateTime } from "./lib/dateTime";
import { CardSkeleton, TableSkeleton } from "./components/ui/Skeleton";
import {
  EmptyState,
  PageHeader,
  StatCard,
  StatusBadge,
  Tabs,
} from "./components/ui/DesignSystem";
import { useRememberedTab } from "./components/ui/useRememberedTab";
import "./Modules.css";
import {
  downloadAllBranchesStockExcel,
  downloadStockTemplate,
  parseStockUpload,
  type StockUploadRow,
} from "./stockExcel";
import { BulkStockSection } from "./components/inventory/BulkStockSection";
import { StockAdjustmentModal } from "./components/inventory/StockAdjustmentModal";
import { StockTransferModal } from "./components/inventory/StockTransferModal";
import { StockTransferHistory } from "./components/inventory/StockTransferHistory";
import type {
  Branch,
  BulkStockPreviewRow,
  InventoryItem,
  InventoryResponse,
  StockAdjustmentAudit,
  StockTransfer,
} from "./components/inventory/types";

type InventoryTab = "stock" | "low_stock" | "transfers" | "history" | "bulk";

function Inventory({
  selectedBranchId,
  onSelectBranchId,
}: {
  selectedBranchId?: string;
  onSelectBranchId?: (branchId: string) => void;
}) {
  const [data, setData] = useState<InventoryResponse | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [activeTab, setActiveTab] = useRememberedTab<InventoryTab>(
    "mt_tab_inventory",
    "stock",
    ["stock", "low_stock", "transfers", "history", "bulk"]
  );

  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [adjustmentBranchId, setAdjustmentBranchId] = useState("");
  const [adjustmentType, setAdjustmentType] = useState<"add" | "remove">("add");
  const [adjustmentQuantity, setAdjustmentQuantity] = useState("1");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const [adjustmentSaving, setAdjustmentSaving] = useState(false);
  const [adjustmentMessage, setAdjustmentMessage] = useState("");
  const [branchPrompt, setBranchPrompt] = useState<
    | null
    | { kind: "transfer" }
    | { kind: "bulk" }
    | { kind: "adjust"; item: InventoryItem }
  >(null);
  const [branchPromptValue, setBranchPromptValue] = useState("");
  const [bulkRows, setBulkRows] = useState<StockUploadRow[]>([]);
  const [bulkPreview, setBulkPreview] = useState<BulkStockPreviewRow[]>([]);
  const [bulkFileName, setBulkFileName] = useState("");
  const [bulkMessage, setBulkMessage] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  // Stock Transfer state
  const [destinationBranches, setDestinationBranches] = useState<Branch[]>([]);
  const [showTransferForm, setShowTransferForm] = useState(false);
  const [transferProductId, setTransferProductId] = useState("");
  const [transferDestination, setTransferDestination] = useState("");
  const [transferQuantity, setTransferQuantity] = useState("1");
  const [transferNotes, setTransferNotes] = useState("");
  const [transferSaving, setTransferSaving] = useState(false);
  const [transferMessage, setTransferMessage] = useState("");
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferActionId, setTransferActionId] = useState("");

  // Stock adjustment history (read-only)
  const [adjustmentHistory, setAdjustmentHistory] = useState<StockAdjustmentAudit[]>([]);
  const [adjustmentHistoryLoading, setAdjustmentHistoryLoading] = useState(false);
  const [adjustmentHistoryError, setAdjustmentHistoryError] = useState("");
  const [adjustmentHistorySearch, setAdjustmentHistorySearch] = useState("");
  const [adjustmentHistoryType, setAdjustmentHistoryType] = useState("all");

  const loadInventory = useCallback(async (branchId: string) => {
    try {
      await Promise.resolve();
      const cacheKey = `inventory:branch:${branchId}`;
      const cached = getCached<InventoryResponse>(cacheKey);
      if (cached) {
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError("");

      const query = new URLSearchParams({ branch_id: branchId });
      let result: InventoryResponse;
      try {
        result = await apiFetch<InventoryResponse>(`/api/inventory?${query.toString()}`);
      } catch (err) {
        if (isAssignedBranchForbidden(err)) {
          result = await apiFetch<InventoryResponse>("/api/inventory");
          if (result.branch?.id) {
            setSelectedBranch(result.branch.id);
            setCached(`inventory:branch:${result.branch.id}`, result);
            setData(result);
            return;
          }
        }
        throw err;
      }
      setCached(cacheKey, result);
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load inventory");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTransferBranches = useCallback(async () => {
    const result = await apiFetch<{ branches?: Branch[] }>("/api/inventory/transfer/branches");
    setDestinationBranches(result.branches || []);
  }, []);

  const loadTransfers = useCallback(async () => {
    try {
      await Promise.resolve();
      setTransferLoading(true);
      const result = await apiFetch<{ transfers?: StockTransfer[] }>("/api/inventory/transfers");
      setTransfers(result.transfers || []);
    } catch (err) {
      setTransferMessage(
        err instanceof Error ? err.message : "Unable to load stock transfers"
      );
    } finally {
      setTransferLoading(false);
    }
  }, []);

  const loadAdjustmentHistory = useCallback(async (branchId: string) => {
    if (!branchId) {
      setAdjustmentHistory([]);
      return;
    }

    try {
      await Promise.resolve();
      setAdjustmentHistoryLoading(true);
      setAdjustmentHistoryError("");

      const query = new URLSearchParams();
      if (branchId !== "all") {
        query.set("branch_id", branchId);
      }
      const qs = query.toString();
      const result = await apiFetch<{ adjustments?: StockAdjustmentAudit[] }>(
        `/api/inventory/adjustments${qs ? `?${qs}` : ""}`
      );
      setAdjustmentHistory(result.adjustments || []);
    } catch (err) {
      setAdjustmentHistoryError(
        err instanceof Error
          ? err.message
          : "Unable to load stock adjustment history"
      );
    } finally {
      setAdjustmentHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    async function initializeInventory() {
      try {
        await Promise.resolve();
        const isOwner = selectedBranchId !== undefined;
        const cachedBranches = getCached<Branch[]>("inventory:branches");
        if (cachedBranches && cachedBranches.length > 0) {
          setBranches(cachedBranches);
          const initialCachedId =
            isOwner && selectedBranchId === ""
              ? "all"
              : selectedBranchId || cachedBranches[0].id;
          setSelectedBranch(initialCachedId);
          const cachedInv = getCached<InventoryResponse>(`inventory:branch:${initialCachedId}`);
          if (cachedInv) {
            setData(cachedInv);
            setLoading(false);
          } else {
            setLoading(true);
          }
        } else {
          setLoading(true);
        }
        setError("");

        const result = await apiFetch<{ branches?: Branch[] }>("/api/inventory/availability");
        const availableBranches: Branch[] = result.branches || [];
        setBranches(availableBranches);
        setCached("inventory:branches", availableBranches);

        if (availableBranches.length === 0) {
          setData(null);
          throw new Error("No active or permitted branch available");
        }

        const initialBranchId =
          isOwner && selectedBranchId === ""
            ? "all"
            : resolveSingleBranchId(availableBranches, selectedBranchId);
        setSelectedBranch(initialBranchId);

        await loadInventory(initialBranchId);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Unable to initialize inventory"
        );
        setLoading(false);
      }
    }

    void initializeInventory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadInventory]);

  useEffect(() => {
    if (selectedBranchId === undefined || branches.length === 0) return;
    const targetBranch = selectedBranchId === "" ? "all" : selectedBranchId;
    if (
      (targetBranch === "all" || branches.some((b) => b.id === targetBranch)) &&
      targetBranch !== selectedBranch
    ) {
      const timer = window.setTimeout(() => {
        setSelectedBranch(targetBranch);
        setSelectedItem(null);
        setShowTransferForm(false);
        void loadInventory(targetBranch);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [selectedBranchId, branches, selectedBranch, loadInventory]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (activeTab === "transfers") {
        void Promise.all([loadTransferBranches(), loadTransfers()]);
      } else if (activeTab === "history" && selectedBranch) {
        void loadAdjustmentHistory(selectedBranch);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeTab, selectedBranch, loadTransferBranches, loadTransfers, loadAdjustmentHistory]);

  function handleBranchChange(branchId: string) {
    setSelectedBranch(branchId);
    onSelectBranchId?.(branchId === "all" ? "" : branchId);
    setSelectedItem(null);
    setShowTransferForm(false);
    setBulkRows([]);
    setBulkPreview([]);
    setBulkFileName("");
    setBulkMessage("");
    if (branchId) loadInventory(branchId);
  }

  function downloadTemplate() {
    if (!data) return;
    if (data.all_branches) {
      downloadAllBranchesStockExcel(data.branches || branches, filteredItems);
      return;
    }
    if (!data.branch) return;
    downloadStockTemplate(data.branch.branch_code, data.inventory.map((item) => ({
      product_code: item.product_code,
      barcode: item.barcode,
      product_name: item.product_name,
      quantity: item.quantity,
    })));
  }

  async function previewStockFile(file: File | undefined) {
    setBulkRows([]);
    setBulkPreview([]);
    setBulkFileName(file?.name || "");
    setBulkMessage("");
    if (!file) return;
    if (!selectedBranch) {
      setBulkMessage("Select a branch before uploading a stock sheet.");
      return;
    }
    try {
      setBulkBusy(true);
      const parsedRows = await parseStockUpload(file);
      if (parsedRows.length === 0) throw new Error("Enter a quantity in at least one stock row.");
      if (parsedRows.length > 500) throw new Error("A single upload can include up to 500 products.");
      const result = await apiFetch<{ rows?: BulkStockPreviewRow[] }>(
        "/api/inventory/bulk-adjust/preview",
        {
          method: "POST",
          body: JSON.stringify({ branch_id: selectedBranch, rows: parsedRows }),
        }
      );
      setBulkRows(parsedRows);
      setBulkPreview(result.rows || []);
      setBulkMessage(`Preview ready: ${result.rows?.length || 0} products checked. No stock has changed.`);
    } catch (err) {
      setBulkMessage(err instanceof Error ? err.message : "Unable to read this stock sheet.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function confirmBulkStockUpdate() {
    if (!selectedBranch || bulkRows.length === 0 || bulkBusy) return;
    const totalUnits = bulkPreview.reduce((total, row) => total + row.quantity_to_add, 0);
    const branchName = data?.branch?.branch_name || "selected branch";
    const confirmed = window.confirm(
      `Add stock for ${bulkRows.length} products at ${branchName}?\n\nTotal units to add: ${totalUnits}\n\nExisting stock will be kept and increased. Each product will receive an audit record.`
    );
    if (!confirmed) return;
    try {
      setBulkBusy(true);
      setBulkMessage("");
      const result = await apiFetch<{ updated_count?: number }>(
        "/api/inventory/bulk-adjust",
        {
          method: "POST",
          body: JSON.stringify({ branch_id: selectedBranch, rows: bulkRows }),
        }
      );
      setBulkRows([]);
      setBulkPreview([]);
      setBulkFileName("");
      setBulkMessage(`Stock updated for ${result.updated_count} products. Audit history has been recorded.`);
      invalidateCache("products");
      invalidateCache("inventory");
      invalidateCache("dashboard");
      await Promise.all([loadInventory(selectedBranch), loadAdjustmentHistory(selectedBranch)]);
    } catch (err) {
      setBulkMessage(err instanceof Error ? err.message : "Bulk stock update failed.");
    } finally {
      setBulkBusy(false);
    }
  }

  function openAdjustment(item: InventoryItem, branchIdOverride?: string) {
    if (selectedBranch === "all" && !branchIdOverride && !item.branch_id) {
      setBranchPromptValue(branches[0]?.id || "");
      setBranchPrompt({ kind: "adjust", item });
      return;
    }
    const targetBranchId = branchIdOverride || item.branch_id || selectedBranch;
    setAdjustmentBranchId(targetBranchId);
    setSelectedItem(item);
    setAdjustmentType("add");
    setAdjustmentQuantity("1");
    setAdjustmentReason("");
    setAdjustmentMessage("");
  }

  function closeAdjustment() {
    if (adjustmentSaving) return;
    setSelectedItem(null);
    setAdjustmentBranchId("");
    setAdjustmentMessage("");
  }

  async function submitAdjustment() {
    const effectiveBranchId = adjustmentBranchId || (selectedBranch !== "all" ? selectedBranch : "");
    if (!selectedItem || !effectiveBranchId) {
      setAdjustmentMessage("Please select a product and branch.");
      return;
    }

    const quantity = Number(adjustmentQuantity);
    const reason = adjustmentReason.trim();

    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      setAdjustmentMessage("Quantity must be a positive whole number.");
      return;
    }

    if (adjustmentType === "remove" && quantity > selectedItem.quantity) {
      setAdjustmentMessage(
        `Available stock is only ${selectedItem.quantity}. You cannot remove more than available stock.`
      );
      return;
    }

    if (!reason) {
      setAdjustmentMessage("Please enter a reason for this adjustment.");
      return;
    }

    if (reason.length > 500) {
      setAdjustmentMessage("Reason cannot exceed 500 characters.");
      return;
    }

    const confirmed = window.confirm(
      `Confirm stock adjustment?\n\nProduct: ${selectedItem.product_name}\nType: ${adjustmentType.toUpperCase()}\nQuantity: ${quantity}\nCurrent stock: ${selectedItem.quantity}\nReason: ${reason}\n\nThis will update stock and create an audit record.`
    );

    if (!confirmed) return;

    try {
      setAdjustmentSaving(true);
      setAdjustmentMessage("");

      await apiFetch("/api/inventory/adjust", {
        method: "POST",
        body: JSON.stringify({
          branch_id: effectiveBranchId,
          product_id: selectedItem.id,
          adjustment_type: adjustmentType,
          quantity,
          reason,
        }),
      });

      setAdjustmentMessage("Stock adjusted successfully.");
      invalidateCache("products");
      invalidateCache("inventory");
      invalidateCache("dashboard");
      await Promise.all([
        loadInventory(selectedBranch),
        loadAdjustmentHistory(selectedBranch),
      ]);
      setSelectedItem(null);
      setAdjustmentBranchId("");
    } catch (err) {
      setAdjustmentMessage(
        err instanceof Error ? err.message : "Stock adjustment failed."
      );
    } finally {
      setAdjustmentSaving(false);
    }
  }

  // Open Stock Transfer form
  function openTransferForm() {
    if (selectedBranch === "all") {
      setBranchPromptValue(branches[0]?.id || "");
      setBranchPrompt({ kind: "transfer" });
      return;
    }
    setSelectedItem(null);
    setTransferProductId("");
    setTransferDestination("");
    setTransferQuantity("1");
    setTransferNotes("");
    setTransferMessage("");
    setShowTransferForm(true);
  }

  function closeTransferForm() {
    if (transferSaving) return;
    setShowTransferForm(false);
    setTransferMessage("");
  }

  // Initiate Stock Transfer
  async function submitTransfer() {
    if (!selectedBranch) {
      setTransferMessage("Please select a source branch.");
      return;
    }

    if (!transferDestination) {
      setTransferMessage("Please select a destination branch.");
      return;
    }

    if (transferDestination === selectedBranch) {
      setTransferMessage("Source and destination branches cannot be same.");
      return;
    }

    const product = (data?.inventory || []).find(
      (item) => item.id === transferProductId
    );

    if (!product) {
      setTransferMessage("Please select a product.");
      return;
    }

    const quantity = Number(transferQuantity);
    const notes = transferNotes.trim();

    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      setTransferMessage("Quantity must be a positive whole number.");
      return;
    }

    if (quantity > product.quantity) {
      setTransferMessage(
        `Available stock is only ${product.quantity}. You cannot transfer more than available stock.`
      );
      return;
    }

    if (notes.length > 500) {
      setTransferMessage("Notes cannot exceed 500 characters.");
      return;
    }

    const destination = destinationBranches.find(
      (branch) => branch.id === transferDestination
    );

    const confirmed = window.confirm(
      `Confirm stock transfer?\n\nProduct: ${product.product_name}\nProduct Code: ${product.product_code}\nFrom: ${data?.branch?.branch_name || selectedBranch}\nTo: ${destination?.branch_name || transferDestination}\nQuantity: ${quantity}\n\nThis will deduct stock from the source branch and create a pending transfer.`
    );

    if (!confirmed) return;

    try {
      setTransferSaving(true);
      setTransferMessage("");

      await apiFetch("/api/inventory/transfer/initiate", {
        method: "POST",
        body: JSON.stringify({
          from_branch_id: selectedBranch,
          to_branch_id: transferDestination,
          product_id: transferProductId,
          quantity,
          notes: notes || null,
        }),
      });

      setTransferMessage("Stock transfer initiated successfully.");
      setShowTransferForm(false);
      invalidateCache("products");
      invalidateCache("inventory");
      invalidateCache("dashboard");

      await Promise.all([
        loadInventory(selectedBranch),
        loadTransfers(),
      ]);
    } catch (err) {
      setTransferMessage(
        err instanceof Error ? err.message : "Unable to initiate stock transfer."
      );
    } finally {
      setTransferSaving(false);
    }
  }

  // Receive a pending transfer
  async function receiveTransfer(transfer: StockTransfer) {
    const confirmed = window.confirm(
      `Confirm receiving this stock transfer?\n\nTransfer: ${transfer.transfer_number}\nFrom: ${transfer.from_branch?.branch_name || "-"}\nTo: ${transfer.to_branch?.branch_name || "-"}\n\nThis will add the transferred quantity to the destination branch stock.`
    );

    if (!confirmed) return;

    try {
      setTransferActionId(transfer.id);
      setTransferMessage("");

      await apiFetch(`/api/inventory/transfer/${transfer.id}/receive`, {
        method: "POST",
      });

      setTransferMessage("Transfer received successfully.");
      invalidateCache("products");
      invalidateCache("inventory");
      invalidateCache("dashboard");

      await Promise.all([
        loadTransfers(),
        selectedBranch ? loadInventory(selectedBranch) : Promise.resolve(),
      ]);
    } catch (err) {
      setTransferMessage(
        err instanceof Error ? err.message : "Unable to receive transfer."
      );
    } finally {
      setTransferActionId("");
    }
  }

  // Cancel a pending transfer
  async function cancelTransfer(transfer: StockTransfer) {
    const reason = window.prompt(
      `Enter cancellation reason for ${transfer.transfer_number}:`
    );

    if (reason === null) return;

    const trimmedReason = reason.trim();

    if (!trimmedReason) {
      setTransferMessage("Cancellation reason is required.");
      return;
    }

    if (trimmedReason.length > 500) {
      setTransferMessage("Cancellation reason cannot exceed 500 characters.");
      return;
    }

    const confirmed = window.confirm(
      `Cancel transfer ${transfer.transfer_number}?\n\nThe pending quantity will be returned to the source branch stock.`
    );

    if (!confirmed) return;

    try {
      setTransferActionId(transfer.id);
      setTransferMessage("");

      await apiFetch(`/api/inventory/transfer/${transfer.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: trimmedReason }),
      });

      setTransferMessage("Transfer cancelled successfully.");
      invalidateCache("products");
      invalidateCache("inventory");
      invalidateCache("dashboard");

      await Promise.all([
        loadTransfers(),
        selectedBranch ? loadInventory(selectedBranch) : Promise.resolve(),
      ]);
    } catch (err) {
      setTransferMessage(
        err instanceof Error ? err.message : "Unable to cancel transfer."
      );
    } finally {
      setTransferActionId("");
    }
  }

  async function approveTransferRequest(transfer: StockTransfer) {
    const productSummary = transfer.items
      .map((item) => `${item.product?.product_name || "Product"} × ${item.quantity}`)
      .join(", ");
    const confirmed = window.confirm(
      `Approve stock request ${transfer.transfer_number}?\n\nFrom: ${transfer.from_branch?.branch_name}\nTo: ${transfer.to_branch?.branch_name}\nItems: ${productSummary}\n\nStock will be moved immediately.`
    );
    if (!confirmed) return;

    try {
      setTransferActionId(transfer.id);
      setTransferMessage("");
      await apiFetch(`/api/inventory/transfer/${transfer.id}/approve`, { method: "POST" });
      setTransferMessage("Stock transfer request approved and stock moved.");
      invalidateCache("products");
      invalidateCache("inventory");
      invalidateCache("dashboard");
      await Promise.all([
        loadTransfers(),
        selectedBranch ? loadInventory(selectedBranch) : Promise.resolve(),
      ]);
    } catch (err) {
      setTransferMessage(err instanceof Error ? err.message : "Unable to approve request.");
    } finally {
      setTransferActionId("");
    }
  }

  async function rejectTransferRequest(transfer: StockTransfer) {
    const reason = window.prompt(
      `Optional reason for rejecting ${transfer.transfer_number}:`,
      ""
    );
    if (reason === null) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length > 500) {
      setTransferMessage("Rejection reason cannot exceed 500 characters.");
      return;
    }

    try {
      setTransferActionId(transfer.id);
      setTransferMessage("");
      await apiFetch(`/api/inventory/transfer/${transfer.id}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: trimmedReason || undefined }),
      });
      setTransferMessage("Stock transfer request rejected.");
      await loadTransfers();
    } catch (err) {
      setTransferMessage(err instanceof Error ? err.message : "Unable to reject request.");
    } finally {
      setTransferActionId("");
    }
  }

  const baseInventorySource =
    data?.all_branches && activeTab === "low_stock"
      ? data.low_stock_rows || []
      : data?.inventory || [];

  const filteredItems = baseInventorySource.filter((item) => {
    const forceLowStock = activeTab === "low_stock" || lowStockOnly;
    if (
      forceLowStock &&
      item.stock_status !== "Low stock" &&
      item.stock_status !== "Out of stock"
    ) {
      return false;
    }

    const term = search.toLowerCase();

    return (
      item.product_name.toLowerCase().includes(term) ||
      item.product_code.toLowerCase().includes(term) ||
      (item.barcode || "").toLowerCase().includes(term) ||
      (item.brand || "").toLowerCase().includes(term) ||
      (item.model || "").toLowerCase().includes(term) ||
      (item.branch_name || "").toLowerCase().includes(term) ||
      (item.branch_code || "").toLowerCase().includes(term)
    );
  });

  const filteredAdjustmentHistory = adjustmentHistory.filter((item) => {
    const details = item.details || {};
    const term = adjustmentHistorySearch.trim().toLowerCase();
    const type = String(details.adjustment_type || "").toLowerCase();

    const matchesType =
      adjustmentHistoryType === "all" ||
      type === adjustmentHistoryType;

    const searchableText = [
      item.product?.product_name,
      item.product?.product_code,
      item.branch?.branch_name,
      item.branch?.branch_code,
      details.reason,
      details.adjustment_type,
      item.user_name,
      item.user_id,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return matchesType && (!term || searchableText.includes(term));
  });

  const money = (amount: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(amount);

  const dateTime = (value: string | null) =>
    value ? formatBusinessDateTime(value) : "-";

  const statusStyle = (status: string) => {
    const normalized = status.toLowerCase();

    if (normalized === "received") {
      return { background: "#dcfce7", color: "#166534" };
    }

    if (normalized === "cancelled") {
      return { background: "#fee2e2", color: "#991b1b" };
    }

    return { background: "#fef3c7", color: "#92400e" };
  };

  return (
    <div style={{ padding: "20px", width: "100%" }}>
      <PageHeader
        icon={<Boxes size={20} strokeWidth={2} />}
        title="Inventory & Stock"
        subtitle={
          data
            ? data.all_branches
              ? `All Branches (${(data.branches || branches).length} active)`
              : data.branch
                ? `${data.branch.branch_name} (${data.branch.branch_code})`
                : "Branch-wise stock overview"
            : "Branch-wise stock overview"
        }
        secondaryActions={
          <>
            <select
              className="module-select"
              value={selectedBranch}
              onChange={(event) => handleBranchChange(event.target.value)}
              disabled={loading || branches.length === 0}
              style={{ minWidth: "180px" }}
            >
              {branches.length === 0 && (
                <option value="">No branches available</option>
              )}
              {selectedBranchId !== undefined && branches.length > 0 && (
                <option value="all">All Branches</option>
              )}
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.branch_name} ({branch.branch_code})
                </option>
              ))}
            </select>

            {data?.all_branches && (
              <button
                type="button"
                className="module-secondary"
                onClick={downloadTemplate}
                disabled={loading || filteredItems.length === 0}
              >
                Export Excel
              </button>
            )}

            <button
              type="button"
              className="module-secondary"
              onClick={() => {
                if (selectedBranch) loadInventory(selectedBranch);
              }}
              disabled={loading || !selectedBranch}
            >
              {loading ? "Loading..." : "Refresh"}
            </button>
          </>
        }
        primaryAction={
          <button
            type="button"
            className="module-primary"
            onClick={openTransferForm}
            disabled={loading || !selectedBranch || transferSaving}
          >
            Transfer Stock
          </button>
        }
      />

      {error && (
        <div
          style={{
            padding: "12px",
            marginBottom: "16px",
            borderRadius: "8px",
            background: "#fee2e2",
            color: "#991b1b",
          }}
        >
          {error}
        </div>
      )}

      {adjustmentMessage && !selectedItem && (
        <div
          role="status"
          style={{
            padding: "12px",
            marginBottom: "16px",
            borderRadius: "8px",
            background: "#dcfce7",
            color: "#166534",
          }}
        >
          {adjustmentMessage}
        </div>
      )}

      {transferMessage && !showTransferForm && (
        <div
          role="status"
          style={{
            padding: "12px",
            marginBottom: "16px",
            borderRadius: "8px",
            background: "#eff6ff",
            color: "#1e40af",
          }}
        >
          {transferMessage}
        </div>
      )}

      {loading && !data ? (
        <div style={{ display: "grid", gap: "16px" }}>
          <CardSkeleton />
          <TableSkeleton rows={6} />
        </div>
      ) : data ? (
        <>
          {/* Inventory Summary */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: "12px",
              marginBottom: "18px",
            }}
          >
            <StatCard
              icon={<Boxes size={18} strokeWidth={2} />}
              tone="blue"
              label="Total Products"
              value={data.summary.total_products}
            />
            <StatCard
              icon={<Hash size={18} strokeWidth={2} />}
              tone="blue"
              label="Total Stock Units"
              value={data.summary.total_units}
            />
            <StatCard
              icon={<IndianRupee size={18} strokeWidth={2} />}
              tone="green"
              label="Stock Value"
              value={money(data.summary.total_stock_value ?? 0)}
              note="Based on latest purchase cost"
            />
            <StatCard
              icon={<AlertTriangle size={18} strokeWidth={2} />}
              tone="orange"
              label="Low Stock"
              value={data.summary.low_stock_products}
            />
            <StatCard
              icon={<Ban size={18} strokeWidth={2} />}
              tone="purple"
              label="Out of Stock"
              value={data.summary.out_of_stock_products}
            />
          </div>

          <Tabs<InventoryTab>
            ariaLabel="Inventory sections"
            activeKey={activeTab}
            onChange={setActiveTab}
            items={[
              { key: "stock", label: "Stock", count: data.summary.total_products },
              {
                key: "low_stock",
                label: "Low stock",
                count:
                  data.summary.low_stock_products +
                  data.summary.out_of_stock_products,
              },
              {
                key: "transfers",
                label: "Transfers",
                count: transfers.filter(
                  (t) =>
                    t.status === "requested" ||
                    t.status === "in_transit" ||
                    t.status === "pending"
                ).length,
              },
              {
                key: "history",
                label: "History",
                count:
                  adjustmentHistory.length > 0
                    ? adjustmentHistory.length
                    : (data.summary.adjustment_history_count ?? 0),
              },
              { key: "bulk", label: "Bulk update" },
            ]}
          />

          {/* Stock Transfer Form */}
          <StockTransferModal
            show={showTransferForm}
            sourceBranch={data.branch || branches.find((b) => b.id === selectedBranch) || branches[0]}
            selectedBranch={selectedBranch}
            destinationBranches={destinationBranches}
            inventory={data.inventory || []}
            transferDestination={transferDestination}
            transferProductId={transferProductId}
            transferQuantity={transferQuantity}
            transferNotes={transferNotes}
            transferMessage={transferMessage}
            transferSaving={transferSaving}
            transferLoading={transferLoading}
            onDestinationChange={setTransferDestination}
            onProductChange={setTransferProductId}
            onQuantityChange={setTransferQuantity}
            onNotesChange={setTransferNotes}
            onSubmit={submitTransfer}
            onClose={closeTransferForm}
          />

          {activeTab === "bulk" &&
            (selectedBranch === "all" ? (
              <div
                style={{
                  marginTop: "16px",
                  padding: "20px",
                  borderRadius: "10px",
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-surface)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "12px",
                }}
              >
                <div>
                  <strong>Which branch?</strong>
                  <p style={{ margin: "4px 0 0", color: "var(--text-secondary)", fontSize: "13px" }}>
                    Select a single branch to download its Excel stock template or upload a bulk update.
                  </p>
                </div>
                <button
                  type="button"
                  className="module-primary"
                  onClick={() => {
                    setBranchPromptValue(branches[0]?.id || "");
                    setBranchPrompt({ kind: "bulk" });
                  }}
                >
                  Choose Branch
                </button>
              </div>
            ) : (
              <BulkStockSection
                hasInventoryData={Boolean(data)}
                selectedBranch={selectedBranch}
                bulkBusy={bulkBusy}
                bulkFileName={bulkFileName}
                bulkMessage={bulkMessage}
                bulkPreview={bulkPreview}
                onDownloadTemplate={downloadTemplate}
                onSelectFile={(file) => void previewStockFile(file)}
                onClearPreview={() => {
                  setBulkRows([]);
                  setBulkPreview([]);
                  setBulkFileName("");
                  setBulkMessage("Upload cancelled. No stock has changed.");
                }}
                onConfirmUpdate={() => void confirmBulkStockUpdate()}
              />
            ))}

          <StockAdjustmentModal
            selectedItem={selectedItem}
            adjustmentType={adjustmentType}
            adjustmentQuantity={adjustmentQuantity}
            adjustmentReason={adjustmentReason}
            adjustmentSaving={adjustmentSaving}
            adjustmentMessage={adjustmentMessage}
            onTypeChange={setAdjustmentType}
            onQuantityChange={setAdjustmentQuantity}
            onReasonChange={setAdjustmentReason}
            onSubmit={submitAdjustment}
            onClose={closeAdjustment}
          />

          {(activeTab === "stock" || activeTab === "low_stock") && (
            <>
              {(data.summary.low_stock_products > 0 || data.summary.out_of_stock_products > 0) && activeTab === "stock" && (
                <div
                  role="status"
                  style={{
                    padding: "12px 14px",
                    marginBottom: "16px",
                    border: "1px solid #f59e0b",
                    borderRadius: "8px",
                    background: "#fffbeb",
                    color: "#92400e",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "10px",
                  }}
                >
                  <span>
                    <strong>Low Stock Alert:</strong>{" "}
                    {data.summary.out_of_stock_products} out of stock and{" "}
                    {data.summary.low_stock_products} low stock in{" "}
                    {data.all_branches
                      ? "all branches"
                      : data.branch?.branch_name || "selected branch"}.
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab("low_stock")}
                    style={{
                      padding: "7px 12px",
                      border: "1px solid #d97706",
                      borderRadius: "6px",
                      background: "#ffffff",
                      color: "#92400e",
                      cursor: "pointer",
                      fontWeight: 600,
                    }}
                  >
                    View Low/Out of Stock
                  </button>
                </div>
              )}

              {/* Inventory Search */}
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "16px" }}>
                <input
                  type="text"
                  placeholder="Search product, code, barcode, brand..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  style={{
                    flex: "1 1 260px",
                    boxSizing: "border-box",
                    padding: "12px",
                    border: "1px solid var(--border-color)",
                    borderRadius: "8px",
                    background: "var(--bg-surface)",
                    color: "var(--text-primary)",
                  }}
                />
                {activeTab === "stock" && (
                  <button
                    type="button"
                    onClick={() => setLowStockOnly((prev) => !prev)}
                    style={{
                      padding: "10px 14px",
                      border: "1px solid var(--border-color)",
                      borderRadius: "8px",
                      background: lowStockOnly ? "#fef3c7" : "var(--bg-surface)",
                      color: lowStockOnly ? "#92400e" : "var(--text-primary)",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {lowStockOnly ? "Show All Stock" : "Low Stock Only"}
                  </button>
                )}
              </div>

              {/* Inventory Table */}
              {filteredItems.length === 0 ? (
                <EmptyState
                  icon={<Boxes size={28} strokeWidth={1.8} />}
                  message={
                    activeTab === "low_stock"
                      ? "No low stock or out-of-stock products in this branch."
                      : "No inventory products match your search."
                  }
                  action={
                    search ? (
                      <button
                        type="button"
                        onClick={() => setSearch("")}
                        style={{
                          padding: "8px 14px",
                          borderRadius: "8px",
                          border: "1px solid var(--border-color)",
                          background: "var(--bg-surface)",
                          color: "var(--text-primary)",
                          cursor: "pointer",
                          fontWeight: 600,
                        }}
                      >
                        Clear Search
                      </button>
                    ) : undefined
                  }
                />
              ) : (
                <div
                  style={{
                    overflowX: "auto",
                    border: "1px solid var(--border-color)",
                    borderRadius: "10px",
                    background: "var(--bg-surface)",
                  }}
                >
                  <table
                    className="mobile-stack-table"
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      minWidth: "950px",
                    }}
                  >
                    <thead>
                      {data.all_branches && activeTab === "stock" ? (
                        <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                          <th style={{ padding: "12px", whiteSpace: "nowrap" }}>Product</th>
                          <th style={{ padding: "12px", whiteSpace: "nowrap" }}>Code</th>
                          {(data.branches || branches).map((b) => (
                            <th key={b.id} style={{ padding: "12px", whiteSpace: "nowrap" }}>
                              {b.branch_code}
                            </th>
                          ))}
                          <th style={{ padding: "12px", whiteSpace: "nowrap" }}>Total</th>
                          <th style={{ padding: "12px", whiteSpace: "nowrap" }}>Status</th>
                          <th style={{ padding: "12px", whiteSpace: "nowrap" }}>Action</th>
                        </tr>
                      ) : data.all_branches && activeTab === "low_stock" ? (
                        <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                          {[
                            "Branch",
                            "Product",
                            "Code",
                            "Quantity",
                            "Low Stock At",
                            "Status",
                            "Action",
                          ].map((heading) => (
                            <th
                              key={heading}
                              style={{ padding: "12px", whiteSpace: "nowrap" }}
                            >
                              {heading}
                            </th>
                          ))}
                        </tr>
                      ) : (
                        <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                          {[
                            "Product",
                            "Product Code",
                            "Barcode",
                            "Brand / Model",
                            "Selling Price",
                            "Quantity",
                            "Low Stock At",
                            "Status",
                            "Action",
                          ].map((heading) => (
                            <th
                              key={heading}
                              style={{ padding: "12px", whiteSpace: "nowrap" }}
                            >
                              {heading}
                            </th>
                          ))}
                        </tr>
                      )}
                    </thead>

                    <tbody>
                      {data.all_branches && activeTab === "stock"
                        ? filteredItems.map((item) => {
                            const branchCols = data.branches || branches;
                            const cellMap = new Map(
                              (item.branches || []).map((c) => [c.branch_id, c])
                            );
                            return (
                              <tr key={item.id} style={{ borderTop: "1px solid var(--border-color)" }}>
                                <td data-label="Product" style={{ padding: "12px" }}>
                                  <strong>{item.product_name}</strong>
                                </td>
                                <td data-label="Code" style={{ padding: "12px" }}>
                                  {item.product_code}
                                </td>
                                {branchCols.map((b) => {
                                  const cell = cellMap.get(b.id);
                                  const qty = cell?.quantity ?? 0;
                                  const statusKey = cell?.stock_status_key || "not_stocked";
                                  const highlightBg =
                                    statusKey === "out_of_stock"
                                      ? "rgba(220, 38, 38, 0.12)"
                                      : statusKey === "low_stock"
                                        ? "rgba(217, 119, 6, 0.14)"
                                        : "transparent";
                                  const highlightColor =
                                    statusKey === "out_of_stock"
                                      ? "#dc2626"
                                      : statusKey === "low_stock"
                                        ? "#b45309"
                                        : "inherit";
                                  return (
                                    <td
                                      key={b.id}
                                      data-label={b.branch_code}
                                      style={{
                                        padding: "12px",
                                        background: highlightBg,
                                        color: highlightColor,
                                        fontWeight: statusKey === "out_of_stock" || statusKey === "low_stock" ? 700 : 500,
                                      }}
                                    >
                                      {cell?.has_branch_stock ? qty : "—"}
                                    </td>
                                  );
                                })}
                                <td data-label="Total" style={{ padding: "12px" }}>
                                  <strong>{item.total_quantity ?? item.quantity}</strong>
                                </td>
                                <td data-label="Status" style={{ padding: "12px" }}>
                                  <StatusBadge
                                    variant={
                                      item.stock_status === "In stock"
                                        ? "success"
                                        : item.stock_status === "Low stock"
                                          ? "warning"
                                          : item.stock_status === "Out of stock"
                                            ? "danger"
                                            : "neutral"
                                    }
                                  >
                                    {item.stock_status}
                                  </StatusBadge>
                                </td>
                                <td data-label="Action" style={{ padding: "12px" }}>
                                  <button
                                    type="button"
                                    onClick={() => openAdjustment(item)}
                                    disabled={adjustmentSaving || transferSaving}
                                    style={{
                                      padding: "8px 11px",
                                      border: "1px solid var(--border-color)",
                                      borderRadius: "7px",
                                      background: "var(--bg-surface)",
                                      color: "var(--text-primary)",
                                      cursor: "pointer",
                                      whiteSpace: "nowrap",
                                      fontWeight: 600,
                                    }}
                                  >
                                    Adjust Stock
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        : data.all_branches && activeTab === "low_stock"
                          ? filteredItems.map((item) => (
                              <tr
                                key={`${item.branch_id || "b"}:${item.id}`}
                                style={{ borderTop: "1px solid var(--border-color)" }}
                              >
                                <td data-label="Branch" style={{ padding: "12px" }}>
                                  <strong>{item.branch_name}</strong> ({item.branch_code})
                                </td>
                                <td data-label="Product" style={{ padding: "12px" }}>
                                  <strong>{item.product_name}</strong>
                                </td>
                                <td data-label="Code" style={{ padding: "12px" }}>
                                  {item.product_code}
                                </td>
                                <td data-label="Quantity" style={{ padding: "12px" }}>
                                  <strong>{item.quantity}</strong>
                                </td>
                                <td data-label="Low Stock At" style={{ padding: "12px" }}>
                                  {item.low_stock_level}
                                </td>
                                <td data-label="Status" style={{ padding: "12px" }}>
                                  <StatusBadge
                                    variant={
                                      item.stock_status === "Out of stock" ? "danger" : "warning"
                                    }
                                  >
                                    {item.stock_status}
                                  </StatusBadge>
                                </td>
                                <td data-label="Action" style={{ padding: "12px" }}>
                                  <button
                                    type="button"
                                    onClick={() => openAdjustment(item, item.branch_id)}
                                    disabled={adjustmentSaving || transferSaving}
                                    style={{
                                      padding: "8px 11px",
                                      border: "1px solid var(--border-color)",
                                      borderRadius: "7px",
                                      background: "var(--bg-surface)",
                                      color: "var(--text-primary)",
                                      cursor: "pointer",
                                      whiteSpace: "nowrap",
                                      fontWeight: 600,
                                    }}
                                  >
                                    Adjust Stock
                                  </button>
                                </td>
                              </tr>
                            ))
                          : filteredItems.map((item) => (
                              <tr key={item.id} style={{ borderTop: "1px solid var(--border-color)" }}>
                                <td data-label="Product" style={{ padding: "12px" }}>
                                  <strong>{item.product_name}</strong>
                                </td>
                                <td data-label="Code" style={{ padding: "12px" }}>
                                  {item.product_code}
                                </td>
                                <td data-label="Barcode" style={{ padding: "12px" }}>
                                  {item.barcode || "-"}
                                </td>
                                <td data-label="Brand / Model" style={{ padding: "12px" }}>
                                  {[item.brand, item.model].filter(Boolean).join(" / ") || "-"}
                                </td>
                                <td data-label="Selling Price" style={{ padding: "12px" }}>
                                  {money(item.selling_price)}
                                </td>
                                <td data-label="Quantity" style={{ padding: "12px" }}>
                                  <strong>{item.quantity}</strong>
                                </td>
                                <td data-label="Low Stock At" style={{ padding: "12px" }}>
                                  {item.low_stock_level}
                                </td>
                                <td data-label="Status" style={{ padding: "12px" }}>
                                  <StatusBadge
                                    variant={
                                      item.stock_status === "In stock"
                                        ? "success"
                                        : item.stock_status === "Low stock"
                                          ? "warning"
                                          : item.stock_status === "Out of stock"
                                            ? "danger"
                                            : "neutral"
                                    }
                                  >
                                    {item.stock_status}
                                  </StatusBadge>
                                </td>
                                <td data-label="Action" style={{ padding: "12px" }}>
                                  <button
                                    type="button"
                                    onClick={() => openAdjustment(item)}
                                    disabled={adjustmentSaving || transferSaving}
                                    style={{
                                      padding: "8px 11px",
                                      border: "1px solid var(--border-color)",
                                      borderRadius: "7px",
                                      background: "var(--bg-surface)",
                                      color: "var(--text-primary)",
                                      cursor: "pointer",
                                      whiteSpace: "nowrap",
                                      fontWeight: 600,
                                    }}
                                  >
                                    Adjust Stock
                                  </button>
                                </td>
                              </tr>
                            ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {activeTab === "transfers" && (
            <StockTransferHistory
              transfers={transfers}
              branches={branches}
              transferLoading={transferLoading}
              transferActionId={transferActionId}
              dateTime={dateTime}
              statusStyle={statusStyle}
              onRefresh={() => void loadTransfers()}
              onReceive={receiveTransfer}
              onCancel={cancelTransfer}
              onApproveRequest={(transfer) => void approveTransferRequest(transfer)}
              onRejectRequest={(transfer) => void rejectTransferRequest(transfer)}
            />
          )}

          {/* Stock Adjustment History */}
          {activeTab === "history" && (
          <div style={{ marginTop: "8px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "10px",
                marginBottom: "14px",
              }}
            >
              <div>
                <h2 style={{ margin: 0 }}>Stock Adjustment History</h2>
                <p
                  style={{
                    margin: "6px 0 0",
                    color: "#64748b",
                    fontSize: "13px",
                  }}
                >
                  View stock additions and removals, including the reason and
                  previous and updated quantities.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (selectedBranch) loadAdjustmentHistory(selectedBranch);
                }}
                disabled={adjustmentHistoryLoading || !selectedBranch}
                style={{
                  padding: "9px 14px",
                  border: "1px solid #cbd5e1",
                  borderRadius: "7px",
                  background: "#ffffff",
                  cursor: adjustmentHistoryLoading ? "not-allowed" : "pointer",
                }}
              >
                {adjustmentHistoryLoading ? "Loading..." : "Refresh History"}
              </button>
            </div>

            <div
              style={{
                display: "flex",
                gap: "10px",
                flexWrap: "wrap",
                marginBottom: "12px",
              }}
            >
              <input
                type="text"
                value={adjustmentHistorySearch}
                onChange={(event) =>
                  setAdjustmentHistorySearch(event.target.value)
                }
                placeholder="Search product, code, reason, branch or user name/ID..."
                style={{
                  flex: "1 1 260px",
                  minWidth: "220px",
                  padding: "10px 12px",
                  border: "1px solid #cbd5e1",
                  borderRadius: "7px",
                  boxSizing: "border-box",
                }}
              />

              <select
                value={adjustmentHistoryType}
                onChange={(event) =>
                  setAdjustmentHistoryType(event.target.value)
                }
                style={{
                  minWidth: "150px",
                  padding: "10px 12px",
                  border: "1px solid #cbd5e1",
                  borderRadius: "7px",
                  background: "#ffffff",
                }}
              >
                <option value="all">All Adjustments</option>
                <option value="add">Add Stock</option>
                <option value="remove">Remove Stock</option>
              </select>
            </div>

            {adjustmentHistoryError && (
              <div
                role="alert"
                style={{
                  padding: "12px",
                  marginBottom: "12px",
                  borderRadius: "8px",
                  background: "#fee2e2",
                  color: "#991b1b",
                }}
              >
                {adjustmentHistoryError}
              </div>
            )}

            <div
              style={{
                display: "flex",
                gap: "12px",
                flexWrap: "wrap",
                marginBottom: "12px",
                color: "#475569",
                fontSize: "13px",
              }}
            >
              <span>
                Total records: <strong>{adjustmentHistory.length}</strong>
              </span>
              <span>
                Showing: <strong>{filteredAdjustmentHistory.length}</strong>
              </span>
              <span>Latest 200 records</span>
            </div>

            {adjustmentHistoryLoading && adjustmentHistory.length === 0 ? (
              <TableSkeleton rows={5} />
            ) : (
              <div
                style={{
                  overflowX: "auto",
                  border: "1px solid var(--border-color, #e2e8f0)",
                  borderRadius: "10px",
                  background: "var(--bg-surface, #ffffff)",
                }}
              >
                <table
                  className="mobile-stack-table"
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    minWidth: "1150px",
                  }}
                >
                  <thead>
                    <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                      {[
                        "Date & Time",
                        "Branch",
                        "Product",
                        "Product Code",
                        "Type",
                        "Changed",
                        "Old Stock",
                        "New Stock",
                        "Reason",
                        "Adjusted By",
                      ].map((heading) => (
                        <th
                          key={heading}
                          style={{
                            padding: "12px",
                            whiteSpace: "nowrap",
                            fontSize: "13px",
                          }}
                        >
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody>
                    {filteredAdjustmentHistory.map((item) => {
                      const details = item.details || {};
                      const type = String(
                        details.adjustment_type || ""
                      ).toLowerCase();

                      const isAdd = type === "add";

                      return (
                        <tr
                          key={item.id}
                          style={{ borderTop: "1px solid #e2e8f0" }}
                        >
                          <td
                            data-label="Date & Time"
                            style={{
                              padding: "12px",
                              whiteSpace: "nowrap",
                              fontSize: "13px",
                            }}
                          >
                            {dateTime(item.created_at)}
                          </td>

                          <td data-label="Branch" style={{ padding: "12px" }}>
                            {item.branch
                              ? `${item.branch.branch_name} (${item.branch.branch_code})`
                              : "-"}
                          </td>

                          <td data-label="Product" style={{ padding: "12px" }}>
                            <div>
                              <strong>
                                {item.product?.product_name ||
                                  "Product unavailable"}
                              </strong>
                              {(item.product?.brand || item.product?.model) && (
                                <div
                                  style={{
                                    color: "#64748b",
                                    fontSize: "12px",
                                  }}
                                >
                                  {[item.product.brand, item.product.model]
                                    .filter(Boolean)
                                    .join(" / ")}
                                </div>
                              )}
                            </div>
                          </td>

                          <td data-label="Product Code" style={{ padding: "12px" }}>
                            {item.product?.product_code || "-"}
                          </td>

                          <td data-label="Type" style={{ padding: "12px" }}>
                            <span
                              style={{
                                display: "inline-block",
                                padding: "5px 9px",
                                borderRadius: "20px",
                                fontSize: "12px",
                                fontWeight: 600,
                                background: isAdd ? "#dcfce7" : "#fee2e2",
                                color: isAdd ? "#166534" : "#991b1b",
                              }}
                            >
                              {type ? type.toUpperCase() : "-"}
                            </span>
                          </td>

                          <td data-label="Changed" style={{ padding: "12px", fontWeight: 600 }}>
                            {details.quantity_changed ?? "-"}
                          </td>

                          <td data-label="Old Stock" style={{ padding: "12px" }}>
                            {details.old_quantity ?? "-"}
                          </td>

                          <td data-label="New Stock" style={{ padding: "12px" }}>
                            {details.new_quantity ?? "-"}
                          </td>

                          <td
                            data-label="Reason"
                            style={{
                              padding: "12px",
                              minWidth: "180px",
                              whiteSpace: "normal",
                            }}
                          >
                            {details.reason || "-"}
                          </td>

                          <td
                            data-label="Adjusted By"
                            style={{
                              padding: "12px",
                              fontSize: "13px",
                              color: "var(--text-primary)",
                            }}
                          >
                            <strong>{item.user_name || "Unknown user"}</strong>
                          </td>
                        </tr>
                      );
                    })}

                    {!adjustmentHistoryLoading &&
                      !adjustmentHistoryError &&
                      filteredAdjustmentHistory.length === 0 && (
                        <tr>
                          <td
                            colSpan={10}
                            style={{
                              padding: "24px",
                              textAlign: "center",
                              color: "#64748b",
                            }}
                          >
                            {adjustmentHistory.length === 0
                              ? "No stock adjustment history found for this branch."
                              : "No records match your search or filter."}
                          </td>
                        </tr>
                      )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          )}
        </>
      ) : null}

      {branchPrompt && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Select branch">
          <div className="modal-card" style={{ maxWidth: "420px" }}>
            <h3 style={{ marginTop: 0 }}>Which branch?</h3>
            <p style={{ color: "var(--text-secondary)", fontSize: "13px" }}>
              Choose a branch before continuing with this stock action.
            </p>
            <select
              className="module-select"
              value={branchPromptValue}
              onChange={(e) => setBranchPromptValue(e.target.value)}
              style={{ width: "100%", marginBottom: "16px" }}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.branch_name} ({b.branch_code})
                </option>
              ))}
            </select>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="module-secondary"
                onClick={() => setBranchPrompt(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="module-primary"
                disabled={!branchPromptValue}
                onClick={() => {
                  const chosen = branchPromptValue;
                  const promptAction = branchPrompt;
                  setBranchPrompt(null);
                  if (promptAction.kind === "adjust") {
                    const cell = (promptAction.item.branches || []).find(
                      (c) => c.branch_id === chosen
                    );
                    openAdjustment(
                      {
                        ...promptAction.item,
                        quantity: cell?.quantity ?? 0,
                      },
                      chosen
                    );
                  } else if (promptAction.kind === "transfer") {
                    handleBranchChange(chosen);
                    setShowTransferForm(true);
                  } else if (promptAction.kind === "bulk") {
                    handleBranchChange(chosen);
                  }
                }}
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Inventory;
