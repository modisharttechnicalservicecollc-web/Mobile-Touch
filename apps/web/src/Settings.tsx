import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { supabase } from "./lib/supabase";
import { apiFetch } from "./lib/api";
import { resolveSingleBranchId } from "./lib/branchSelection";
import { formatBusinessLongDate } from "./lib/dateTime";
import { printInvoice } from "./components/billing/invoicePrint";
import {
  PageHeader,
  StatusBadge,
  Tabs,
} from "./components/ui/DesignSystem";
import { useRememberedTab } from "./components/ui/useRememberedTab";
import { CardSkeleton } from "./components/ui/Skeleton";
import "./Modules.css";

type Branch = {
  id: string;
  branch_code: string;
  branch_name: string;
  invoice_shop_name?: string | null;
  address: string | null;
  phone: string | null;
  gst_number: string | null;
  logo_url: string | null;
  social_media: Partial<SocialMedia> | null;
  invoice_settings: Partial<InvoiceSettings> | null;
  monthly_sales_target?: number | null;
  instagram_url?: string | null;
  gst_registration_type?: "regular" | "composition" | "unregistered" | null;
};
type SocialMedia = { whatsapp: string; instagram: string; facebook: string };
type InvoiceSettings = {
  paper_size: "A5" | "A4" | "80mm";
  title: string;
  subtitle: string;
  show_logo: boolean;
  show_gst_number: boolean;
  show_warranty_serial: boolean;
  footer: string;
  theme_color: string;
};
type BranchForm = {
  branch_name: string;
  invoice_shop_name: string;
  address: string;
  phone: string;
  gst_number: string;
  logo_url: string;
  social_media: SocialMedia;
  invoice_settings: InvoiceSettings;
  monthly_sales_target: string;
  instagram_url: string;
  gst_registration_type: "regular" | "composition" | "unregistered";
};
type Profile = {
  full_name: string;
  role: "owner" | "admin";
  branch_id: string | null;
  mobile_number: string | null;
  email: string | null;
};
const DEFAULT_INVOICE_SETTINGS: InvoiceSettings = {
  paper_size: "A5",
  title: "Retail Invoice",
  subtitle: "Mobile Accessories Store",
  show_logo: true,
  show_gst_number: true,
  show_warranty_serial: true,
  footer: "Thank you for shopping with us!",
  theme_color: "#243e70",
};

function legacyHandleToInstagramUrl(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\/(www\.)?instagram\.com\//i.test(trimmed)) {
    return trimmed.replace(/^http:\/\//i, "https://");
  }
  const handle = trimmed.replace(/^@+/, "").replace(/^\/+/, "").split(/[/?#]/)[0]?.trim();
  return handle ? `https://www.instagram.com/${handle}` : "";
}

function formFromBranch(branch: Branch): BranchForm {
  return {
    branch_name: branch.branch_name || "",
    invoice_shop_name: branch.invoice_shop_name || "",
    address: branch.address || "",
    phone: branch.phone || "",
    gst_number: branch.gst_number || "",
    logo_url: branch.logo_url || "",
    social_media: {
      whatsapp: branch.social_media?.whatsapp || "",
      instagram: branch.social_media?.instagram || "",
      facebook: branch.social_media?.facebook || "",
    },
    invoice_settings: { ...DEFAULT_INVOICE_SETTINGS, ...(branch.invoice_settings || {}) },
    monthly_sales_target:
      branch.monthly_sales_target !== null && branch.monthly_sales_target !== undefined
        ? String(branch.monthly_sales_target)
        : "",
    instagram_url: branch.instagram_url || legacyHandleToInstagramUrl(branch.social_media?.instagram),
    gst_registration_type: branch.gst_registration_type || "regular",
  };
}

type SettingsTab = "shop" | "branches" | "invoice" | "staff" | "data";

export default function Settings({
  selectedBranchId,
  onSelectBranchId,
  onBrandingUpdated,
  onNavigate,
}: {
  selectedBranchId?: string;
  onSelectBranchId?: (branchId: string) => void;
  onBrandingUpdated?: () => void;
  onNavigate?: (page: string) => void;
}) {
  const [activeTab, setActiveTab] = useRememberedTab<SettingsTab>(
    "mt_tab_settings",
    "shop",
    ["shop", "branches", "invoice", "staff", "data"]
  );
  const [profile, setProfile] = useState<Profile | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [branchForm, setBranchForm] = useState<BranchForm>({
    branch_name: "", invoice_shop_name: "", address: "", phone: "", gst_number: "", logo_url: "",
    social_media: { whatsapp: "", instagram: "", facebook: "" },
    invoice_settings: DEFAULT_INVOICE_SETTINGS,
    monthly_sales_target: "",
    instagram_url: "",
    gst_registration_type: "regular",
  });
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingBranch, setSavingBranch] = useState(false);
  const [sendingSummaryTest, setSendingSummaryTest] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [resetConfirmation, setResetConfirmation] = useState("");
  const [resettingBusinessData, setResettingBusinessData] = useState(false);
  const [resetResult, setResetResult] = useState<Record<string, number> | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      await Promise.resolve();
      setLoading(true);
      setError("");
      const result = await apiFetch<{
        profile: Profile;
        branches: Branch[];
      }>("/api/settings");
      setProfile(result.profile);
      setBranches(result.branches || []);
      setFullName(result.profile.full_name || "");
      const targetId = resolveSingleBranchId(
        result.branches || [],
        selectedBranchId,
        result.profile.branch_id || undefined
      );
      const branch = result.branches?.find((item: Branch) => item.id === targetId) || result.branches?.[0];
      if (branch) {
        setSelectedBranch(branch.id);
        setBranchForm(formFromBranch(branch));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load settings.");
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSettings();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSettings]);

  function handleBranchSelect(id: string) {
    setSelectedBranch(id);
    onSelectBranchId?.(id);
    const branch = branches.find((item) => item.id === id);
    if (branch) setBranchForm(formFromBranch(branch));
  }

  async function chooseInvoiceLogo(file: File | undefined) {
    setError("");
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Choose a PNG, JPG or WebP logo image.");
      return;
    }
    if (file.size > 750 * 1024) {
      setError("Logo image must be 750 KB or smaller.");
      return;
    }
    try {
      const logoUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Unable to read logo image."));
        reader.onerror = () => reject(new Error("Unable to read logo image."));
        reader.readAsDataURL(file);
      });
      setBranchForm((current) => ({ ...current, logo_url: logoUrl }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to read logo image.");
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setMessage("");
    try {
      setSavingProfile(true);
      await apiFetch("/api/settings/profile", {
        method: "PATCH",
        body: JSON.stringify({ full_name: fullName }),
      });
      setMessage("Account name updated successfully.");
      await loadSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update account name.");
    } finally { setSavingProfile(false); }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setMessage("");
    if (password.length < 8) { setError("Password must be at least 8 characters."); return; }
    if (password !== confirmPassword) { setError("The passwords do not match."); return; }
    try {
      setSavingPassword(true);
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword(""); setConfirmPassword("");
      setMessage("Password updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update password.");
    } finally { setSavingPassword(false); }
  }

  async function saveBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setMessage("");
    const igUrl = branchForm.instagram_url.trim();
    if (igUrl && !/^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9._/?=&%-]+$/i.test(igUrl)) {
      setError("Instagram page link must start with https://instagram.com/ or https://www.instagram.com/");
      return;
    }
    try {
      setSavingBranch(true);
      await apiFetch("/api/settings/branch", {
        method: "PATCH",
        body: JSON.stringify({
          branch_id: selectedBranch,
          ...branchForm,
          invoice_shop_name: branchForm.invoice_shop_name.trim() || null,
          social_media: {
            ...branchForm.social_media,
            instagram: "",
          },
          monthly_sales_target:
            branchForm.monthly_sales_target.trim() === ""
              ? null
              : Number(branchForm.monthly_sales_target),
          instagram_url: igUrl || null,
        }),
      });
      setMessage("Branch details updated successfully.");
      await loadSettings();
      onBrandingUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update branch details.");
    } finally { setSavingBranch(false); }
  }

  function printTestReceipt() {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setError("Please allow pop-ups to preview the test receipt.");
      return;
    }

    const currentBranch = branches.find((b) => b.id === selectedBranch);
    printInvoice({
      printWindow,
      savedInvoiceNumber: "MT-TEST-0001",
      invoiceBranch: {
        branch_code: currentBranch?.branch_code || "BR1",
        branch_name: branchForm.branch_name || currentBranch?.branch_name || "Mobile Touch",
        invoice_shop_name: branchForm.invoice_shop_name.trim() || null,
        address: branchForm.address || null,
        phone: branchForm.phone || null,
        gst_number: branchForm.gst_number || null,
        logo_url: branchForm.logo_url || null,
        instagram_url: branchForm.instagram_url.trim() || null,
        social_media: branchForm.social_media,
        invoice_settings: branchForm.invoice_settings,
      },
      customerName: "Sample Customer",
      customerMobile: "9876543210",
      address: "Sample Street, City",
      cashierName: profile?.full_name || "Cashier",
      billDate: formatBusinessLongDate(new Date()),
      paymentMethod: "upi",
      cart: [
        {
          product: {
            id: "test-1",
            code: "CASE-001",
            barcode: "8901234567890",
            name: "MagSafe Silicone Case",
            brand: "Apple",
            model: "iPhone 15",
            category: "Cases",
            price: 1000,
            stock: 10,
          },
          quantity: 1,
          warranty: true,
          serialNumber: "SN-TEST-001",
          serialNumbers: ["SN-TEST-001"],
          lineTotal: 1000,
        },
      ],
      gstEnabled: true,
      gstRate: "18",
      fallbackTotals: {
        subtotal: 1000,
        discountAmount: 0,
        gstAmount: 180,
        finalTotal: 1180,
      },
      serverTotals: {
        subtotal: 1000,
        discount_amount: 0,
        gst_amount: 180,
        grand_total: 1180,
      },
    });
  }

  async function resetBusinessData() {
    setError(""); setMessage(""); setResetResult(null);
    if (resetConfirmation !== "RESET ALL BUSINESS DATA") {
      setError("Enter RESET ALL BUSINESS DATA exactly to continue.");
      return;
    }
    try {
      setResettingBusinessData(true);
      const result = await apiFetch<{ deleted?: Record<string, number> }>("/api/reset/business-data", {
        method: "POST",
        body: JSON.stringify({ confirmation: resetConfirmation }),
      });
      setResetResult(result.deleted || {});
      setMessage("Business data reset completed. Branches, user accounts, settings, and audit events were retained.");
      setShowResetDialog(false);
      setResetConfirmation("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reset business data.");
    } finally { setResettingBusinessData(false); }
  }

  async function sendTestSummary() {
    setError("");
    setMessage("");
    try {
      setSendingSummaryTest(true);
      const res = await apiFetch<{ date?: string }>("/api/reports/daily-summary/test", {
        method: "POST",
      });
      setMessage(`Test daily summary email sent for ${res.date || "yesterday"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send test summary email.");
    } finally {
      setSendingSummaryTest(false);
    }
  }

  if (loading) {
    return (
      <div className="module-page settings-page" style={{ display: "grid", gap: "16px" }}>
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }
  if (!profile) return <div className="module-card module-alert module-error">{error || "Unable to load settings."}</div>;

  return (
    <div className="module-page settings-page">
      <PageHeader
        icon={<SettingsIcon size={20} strokeWidth={2} />}
        title="Settings"
        subtitle="Manage your account, branch details, invoice branding and system data."
        secondaryActions={
          <StatusBadge variant="info">{profile.role.toUpperCase()}</StatusBadge>
        }
      />

      <Tabs<SettingsTab>
        ariaLabel="Settings sections"
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          { key: "shop", label: "Shop" },
          { key: "branches", label: "Branches" },
          { key: "invoice", label: "Invoice" },
          { key: "staff", label: "Staff" },
          { key: "data", label: "Data" },
        ]}
      />

      {error && <div className="module-alert module-error">{error}</div>}
      {message && <div className="module-alert module-success">{message}</div>}

      {activeTab === "shop" && (
        <>
          <section className="module-card">
            <div className="module-heading"><div><h2>Account Settings</h2><p>Manage your name and sign-in password.</p></div></div>
            <div className="settings-account-summary"><span><small>Role</small><strong>{profile.role.toUpperCase()}</strong></span><span><small>Login ID</small><strong>{profile.email || profile.mobile_number || "—"}</strong></span></div>
            <form className="module-form settings-form" onSubmit={saveProfile}>
              <label>Full name<input required minLength={2} maxLength={100} value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
              <div className="module-actions"><button className="module-primary" disabled={savingProfile}>{savingProfile ? "Saving…" : "Save Name"}</button></div>
            </form>
            <form className="module-form settings-form settings-password" onSubmit={savePassword}>
              <label>New password<input required type="password" minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" /></label>
              <label>Confirm new password<input required type="password" minLength={8} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} /></label>
              <div className="module-actions"><button className="module-secondary" disabled={savingPassword}>{savingPassword ? "Updating…" : "Update Password"}</button></div>
            </form>
          </section>

          {profile.role === "owner" && (
            <section className="module-card">
              <div className="module-heading">
                <div>
                  <h2>Owner Daily Summary Email</h2>
                  <p>Send a test email of yesterday&apos;s per-branch summary to OWNER_REPORT_EMAIL.</p>
                </div>
              </div>
              <div className="module-actions">
                <button
                  type="button"
                  className="module-secondary"
                  disabled={sendingSummaryTest}
                  onClick={() => void sendTestSummary()}
                >
                  {sendingSummaryTest ? "Sending…" : "Send test summary"}
                </button>
              </div>
            </section>
          )}
        </>
      )}

      {activeTab === "branches" && (
        <section className="module-card">
          <div className="module-heading"><div><h2>Branch Details</h2><p>Update the branch information shown on invoices and shop documents.</p></div></div>
          {profile.role === "owner" && <label className="settings-branch-select">Branch<select value={selectedBranch} onChange={(e) => handleBranchSelect(e.target.value)}>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.branch_name} ({branch.branch_code})</option>)}</select></label>}
          {profile.role === "admin" && branches[0] && <p className="settings-branch-readonly">{branches[0].branch_name} ({branches[0].branch_code})</p>}
          <form className="module-form settings-form" onSubmit={saveBranch}>
            <label>Branch name<input required minLength={2} maxLength={100} value={branchForm.branch_name} onChange={(e) => setBranchForm({ ...branchForm, branch_name: e.target.value })} /></label>
            <label>Phone<input type="tel" maxLength={20} value={branchForm.phone} onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })} /></label>
            <label>GST number<input maxLength={15} value={branchForm.gst_number} onChange={(e) => setBranchForm({ ...branchForm, gst_number: e.target.value.toUpperCase() })} placeholder="15 characters" /></label>
            {profile.role === "owner" && (
              <label>
                Monthly sales target (₹)
                <input
                  type="number"
                  min="0"
                  step="100"
                  placeholder="Optional monthly goal"
                  value={branchForm.monthly_sales_target}
                  onChange={(e) => setBranchForm({ ...branchForm, monthly_sales_target: e.target.value })}
                />
              </label>
            )}
            {profile.role === "owner" && (
              <label>
                GST Registration Type
                <select
                  value={branchForm.gst_registration_type}
                  onChange={(e) =>
                    setBranchForm({
                      ...branchForm,
                      gst_registration_type: e.target.value as "regular" | "composition" | "unregistered",
                    })
                  }
                >
                  <option value="regular">Regular GST (Tax Invoice)</option>
                  <option value="composition">Composition (Bill of Supply)</option>
                  <option value="unregistered">Not registered (Bill of Supply)</option>
                </select>
              </label>
            )}
            <label className="module-wide">Address<textarea rows={3} maxLength={500} value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} /></label>
            <div className="module-wide module-actions">
              <button className="module-primary" disabled={savingBranch || !selectedBranch}>
                {savingBranch ? "Saving…" : "Save Branch Details"}
              </button>
            </div>
          </form>
        </section>
      )}

      {activeTab === "invoice" && (
        <section className="module-card">
          <div className="module-heading"><div><h2>Invoice &amp; Branding</h2><p>Choose what appears on this branch&apos;s printed invoices and receipts.</p></div></div>
          {profile.role === "owner" && <label className="settings-branch-select">Branch<select value={selectedBranch} onChange={(e) => handleBranchSelect(e.target.value)}>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.branch_name} ({branch.branch_code})</option>)}</select></label>}
          <form className="module-form settings-form" onSubmit={saveBranch}>
            <fieldset className="module-wide invoice-settings-box">
              <legend>Invoice Settings</legend>
              <p className="invoice-settings-description">Choose what appears on this branch&apos;s printed invoices. A5 is the default paper size.</p>
              <div className="invoice-settings-grid">
                <div className="invoice-logo-control">
                  <strong>Shop logo</strong>
                  {branchForm.logo_url && <img src={branchForm.logo_url} alt="Invoice logo preview" className="invoice-logo-preview" />}
                  <div className="invoice-logo-actions">
                    <label className="invoice-logo-button">
                      {branchForm.logo_url ? "Change Logo" : "Upload Logo"}
                      <input type="file" accept="image/png,image/jpeg,image/webp" disabled={savingBranch} onChange={(event) => { void chooseInvoiceLogo(event.target.files?.[0]); event.target.value = ""; }} />
                    </label>
                    {branchForm.logo_url && <button type="button" className="module-secondary" disabled={savingBranch} onClick={() => setBranchForm({ ...branchForm, logo_url: "" })}>Remove Logo</button>}
                  </div>
                  <small>PNG, JPG or WebP; maximum 750 KB.</small>
                </div>
                <label>Paper size<select value={branchForm.invoice_settings.paper_size} onChange={(event) => setBranchForm({ ...branchForm, invoice_settings: { ...branchForm.invoice_settings, paper_size: event.target.value as "A5" | "A4" | "80mm" } })}><option value="A5">A5 portrait</option><option value="A4">A4 portrait</option><option value="80mm">80mm thermal</option></select></label>
                <label>
                  Shop name on invoice
                  <input
                    maxLength={120}
                    value={branchForm.invoice_shop_name}
                    onChange={(event) => setBranchForm({ ...branchForm, invoice_shop_name: event.target.value })}
                    placeholder={branchForm.branch_name || "Business display name (e.g. Mobile Touch)"}
                  />
                </label>
                <label>Invoice heading<input maxLength={50} required value={branchForm.invoice_settings.title} onChange={(event) => setBranchForm({ ...branchForm, invoice_settings: { ...branchForm.invoice_settings, title: event.target.value } })} /></label>
                <label>Shop subtitle<input maxLength={100} value={branchForm.invoice_settings.subtitle} onChange={(event) => setBranchForm({ ...branchForm, invoice_settings: { ...branchForm.invoice_settings, subtitle: event.target.value } })} /></label>
                {profile.role === "owner" && (
                  <label>
                    Brand theme colour
                    <input
                      type="color"
                      value={branchForm.invoice_settings.theme_color || "#243e70"}
                      onChange={(event) =>
                        setBranchForm({
                          ...branchForm,
                          invoice_settings: {
                            ...branchForm.invoice_settings,
                            theme_color: event.target.value,
                          },
                        })
                      }
                      style={{ height: "40px", padding: "3px" }}
                    />
                  </label>
                )}
                <label>WhatsApp<input maxLength={100} value={branchForm.social_media.whatsapp} onChange={(event) => setBranchForm({ ...branchForm, social_media: { ...branchForm.social_media, whatsapp: event.target.value } })} placeholder="Phone number or WhatsApp link" /></label>
                {profile.role === "owner" && (
                  <label>
                    Instagram page link
                    <input
                      type="url"
                      maxLength={200}
                      value={branchForm.instagram_url}
                      onChange={(event) => setBranchForm({ ...branchForm, instagram_url: event.target.value })}
                      placeholder="https://www.instagram.com/yourshop"
                    />
                  </label>
                )}
                <label>Facebook<input maxLength={100} value={branchForm.social_media.facebook} onChange={(event) => setBranchForm({ ...branchForm, social_media: { ...branchForm.social_media, facebook: event.target.value } })} placeholder="Facebook page or profile" /></label>
                <label className="module-wide">Footer message<textarea rows={2} maxLength={300} value={branchForm.invoice_settings.footer} onChange={(event) => setBranchForm({ ...branchForm, invoice_settings: { ...branchForm.invoice_settings, footer: event.target.value } })} placeholder="Optional note printed at the bottom of the invoice" /></label>
                <label className="invoice-setting-toggle"><input type="checkbox" checked={branchForm.invoice_settings.show_logo} onChange={(event) => setBranchForm({ ...branchForm, invoice_settings: { ...branchForm.invoice_settings, show_logo: event.target.checked } })} />Show logo on invoice</label>
                <label className="invoice-setting-toggle"><input type="checkbox" checked={branchForm.invoice_settings.show_gst_number} onChange={(event) => setBranchForm({ ...branchForm, invoice_settings: { ...branchForm.invoice_settings, show_gst_number: event.target.checked } })} />Show branch GST number</label>
                <label className="invoice-setting-toggle"><input type="checkbox" checked={branchForm.invoice_settings.show_warranty_serial} onChange={(event) => setBranchForm({ ...branchForm, invoice_settings: { ...branchForm.invoice_settings, show_warranty_serial: event.target.checked } })} />Show warranty and serial details</label>
              </div>
            </fieldset>
            <div className="module-wide module-actions">
              <button className="module-primary" disabled={savingBranch || !selectedBranch}>
                {savingBranch ? "Saving…" : "Save Invoice Settings"}
              </button>
              <button
                type="button"
                className="module-secondary"
                disabled={!selectedBranch}
                onClick={printTestReceipt}
              >
                Print test receipt
              </button>
            </div>
          </form>
        </section>
      )}

      {activeTab === "staff" && (
        <section className="module-card">
          <div className="module-heading">
            <div>
              <h2>Staff &amp; Access</h2>
              <p>Manage user accounts, branch assignments, roles and password resets.</p>
            </div>
          </div>
          {profile.role === "owner" ? (
            <div className="module-actions">
              <button
                type="button"
                className="module-primary"
                onClick={() => onNavigate?.("Staff & Users")}
              >
                Open Staff &amp; Users
              </button>
            </div>
          ) : (
            <p style={{ color: "var(--text-secondary)", margin: 0 }}>
              Staff account creation and role changes are restricted to the Owner account.
            </p>
          )}
        </section>
      )}

      {activeTab === "data" && (
        profile.role === "owner" ? (
          <section className="module-card settings-danger-zone">
            <div className="module-heading"><div><h2>Danger Zone</h2><p>Use this only when permanently clearing business transaction data.</p></div></div>
            <div className="settings-danger-warning">
              <strong>This action permanently deletes business data across all branches.</strong>
              <p>Invoices and sale items, customers, products and stock, purchases, expenses, and stock transfers will be deleted. Customer details in audit events will be redacted. Branches, user accounts, account and invoice settings, and audit event history will be retained. This cannot be undone.</p>
            </div>
            <button type="button" className="settings-danger-button" onClick={() => { setResetConfirmation(""); setShowResetDialog(true); }}>Reset All Business Data</button>
            {resetResult && <div className="settings-reset-result"><strong>Reset summary</strong><span>{Object.entries(resetResult).map(([key, value]) => `${key.replaceAll("_", " ")}: ${value}`).join(" · ")}</span></div>}
          </section>
        ) : (
          <section className="module-card">
            <div className="module-heading"><div><h2>Business Data</h2><p>Database reset and backup actions are restricted to the Owner account.</p></div></div>
          </section>
        )
      )}

      {showResetDialog && <div className="settings-reset-backdrop" role="presentation">
        <section className="settings-reset-dialog" role="dialog" aria-modal="true" aria-labelledby="reset-dialog-title">
          <h2 id="reset-dialog-title">Confirm business data reset</h2>
          <p>This permanently deletes the listed business records from every branch. Make sure you have a verified backup before continuing.</p>
          <label>Type <strong>RESET ALL BUSINESS DATA</strong> to confirm
            <input autoComplete="off" value={resetConfirmation} onChange={(event) => setResetConfirmation(event.target.value)} />
          </label>
          <div className="module-actions">
            <button type="button" className="module-secondary" disabled={resettingBusinessData} onClick={() => { setShowResetDialog(false); setResetConfirmation(""); }}>Cancel</button>
            <button type="button" className="settings-danger-button" disabled={resettingBusinessData || resetConfirmation !== "RESET ALL BUSINESS DATA"} onClick={() => void resetBusinessData()}>{resettingBusinessData ? "Resetting…" : "Permanently Reset Data"}</button>
          </div>
        </section>
      </div>}
    </div>
  );
}
