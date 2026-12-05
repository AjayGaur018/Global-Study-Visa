import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import {
  EMBASSY_PORTAL_FEES_INR,
  PAYMENT_STEPS,
} from '../data/destinations.ts';
import { recordApplicantEvent } from '../firebase.ts';
import type {
  CountryId,
  PaymentOrder,
  PaymentReceipt,
  PaymentStepId,
} from '../types/studyVisa.ts';
import { formatInr } from '../utils/formatters.ts';

interface PaymentGatewaySectionProps {
  activeCountry: CountryId;
  onChangeCountry: (country: CountryId) => void;
  verifiedDocsCount?: number;
  onNotify?: (toast: {
    title: string;
    description: string;
    referenceId?: string;
  }) => void;
}

const COUNTRIES: CountryId[] = ['UK', 'Germany', 'Malaysia', 'Dubai'];

export function PaymentGatewaySection({
  activeCountry,
  onChangeCountry,
  verifiedDocsCount = 0,
  onNotify,
}: PaymentGatewaySectionProps) {
  const [selectedSteps, setSelectedSteps] = useState<PaymentStepId[]>(['pre_audit']);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  const [pendingOrder, setPendingOrder] = useState<PaymentOrder | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'Card' | 'NetBanking'>(
    'UPI'
  );
  const [upiId, setUpiId] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [bankName, setBankName] = useState('HDFC Bank');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);
  const [paidReceipts, setPaidReceipts] = useState<PaymentReceipt[]>([]);

  useEffect(() => {
    fetch('/api/payments/receipts')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.receipts)) {
          setPaidReceipts(data.receipts);
        }
      })
      .catch(() => {});
  }, []);

  // Track which steps have already been paid for the active country
  const paidStepsForCountry = new Map<PaymentStepId, PaymentReceipt>();
  for (const r of paidReceipts) {
    if (r.country === activeCountry) {
      for (const sid of r.stepIds) {
        if (!paidStepsForCountry.has(sid)) {
          paidStepsForCountry.set(sid, r);
        }
      }
    }
  }

  const preAuditPaid = paidStepsForCountry.has('pre_audit');
  const postVerificationUnlocked = verifiedDocsCount > 0 || preAuditPaid;

  function toggleStep(stepId: PaymentStepId) {
    setPendingOrder(null);
    setSelectedSteps((prev) =>
      prev.includes(stepId)
        ? prev.filter((id) => id !== stepId)
        : [...prev, stepId]
    );
  }

  function selectPreAuditOnly() {
    setPendingOrder(null);
    setSelectedSteps(['pre_audit']);
  }

  function selectPostVerificationSteps() {
    setPendingOrder(null);
    const remaining: PaymentStepId[] = (
      ['university_filing', 'visa_filing', 'embassy_remittance'] as PaymentStepId[]
    ).filter((id) => !paidStepsForCountry.has(id));
    setSelectedSteps(remaining.length > 0 ? remaining : ['university_filing']);
  }

  const embassyObj = EMBASSY_PORTAL_FEES_INR[activeCountry];
  const selectedStepObjects = PAYMENT_STEPS.filter((s) =>
    selectedSteps.includes(s.id)
  );

  const advisoryFeeInr = selectedStepObjects
    .filter((s) => s.id !== 'embassy_remittance' && s.id !== 'university_filing')
    .reduce((acc, s) => acc + s.feeInr, 0);
  const gstInr = Math.round(advisoryFeeInr * 0.18);
  const governmentFeeInr = selectedSteps.includes('embassy_remittance')
    ? embassyObj.amountInr
    : 0;
  const totalInr = advisoryFeeInr + gstInr + governmentFeeInr;
  const onlyFreeStepSelected =
    selectedSteps.length > 0 && totalInr === 0;

  async function handleCreateOrder(e: FormEvent) {
    e.preventDefault();
    if (selectedSteps.length === 0) {
      setErrorMsg('Select at least one milestone step to pay.');
      return;
    }
    if (totalInr <= 0) {
      setErrorMsg(
        'Admission & SOP Filing is Free (No fee) year-round. No payment is required for Step 2—select a paid step (Step 1, 3, or 4) to proceed.'
      );
      return;
    }
    setErrorMsg(null);
    setLoading(true);

    try {
      const res = await fetch('/api/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country: activeCountry,
          stepIds: selectedSteps,
          fullName,
          email,
          phone,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not initialize order.');
      setPendingOrder(data.order);
      setReceipt(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Order creation failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyPayment(e: FormEvent) {
    e.preventDefault();
    if (!pendingOrder) return;
    setErrorMsg(null);
    setLoading(true);

    try {
      const res = await fetch('/api/payments/verify-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: pendingOrder.orderId,
          signature: pendingOrder.signature,
          paymentMethod,
          upiId,
          cardNumber,
          cardExpiry,
          bankName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Payment verification failed.');
      const newReceipt = data.receipt as PaymentReceipt;
      setReceipt(newReceipt);
      setPaidReceipts((prev) => [newReceipt, ...prev]);
      setPendingOrder(null);
      setCardNumber('');
      recordApplicantEvent({
        eventType: 'payment_receipt',
        fullName: newReceipt.fullName,
        email: newReceipt.email,
        phone,
        targetCountry: newReceipt.country,
        referenceId: newReceipt.receiptId,
        title: `Milestone Fee Settled (${newReceipt.country})`,
        details: `${newReceipt.stepNames.join(', ')} via ${newReceipt.paymentMethod}`,
        amountInr: newReceipt.totalAmountInr,
      }).catch((syncErr) => {
        console.error('Firestore payment sync notice:', syncErr);
      });
      onNotify?.({
        title: 'Payment Confirmed & Receipt Issued',
        description: `${formatInr(newReceipt.totalAmountInr)} settled for ${newReceipt.country} (${newReceipt.stepNames.join(', ')}).`,
        referenceId: newReceipt.receiptId,
      });

      // Automatically pre-select the next unpaid step for convenience
      const paidSet = new Set<PaymentStepId>([
        ...paidStepsForCountry.keys(),
        ...newReceipt.stepIds,
      ]);
      const nextStep = PAYMENT_STEPS.find((s) => !paidSet.has(s.id));
      setSelectedSteps(nextStep ? [nextStep.id] : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Payment failed.');
    } finally {
      setLoading(false);
    }
  }

  function handleDownloadReceipt(targetReceipt: PaymentReceipt) {
    const text = [
      'GLOBAL STUDY VISA (globalstudyvisa.in)',
      'OFFICIAL MILESTONE FEE RECEIPT',
      '----------------------------------------',
      `Receipt ID: ${targetReceipt.receiptId}`,
      `Order ID:   ${targetReceipt.orderId}`,
      `Paid At:    ${new Date(targetReceipt.paidAt).toLocaleString('en-IN')}`,
      `Applicant:  ${targetReceipt.fullName} (${targetReceipt.email})`,
      `Corridor:   ${targetReceipt.country}`,
      `Steps Paid: ${targetReceipt.stepNames.join(', ')}`,
      `Method:     ${targetReceipt.paymentMethod} (${targetReceipt.maskedInstrument})`,
      '----------------------------------------',
      `Advisory Steps Fee:  ${formatInr(targetReceipt.advisoryFeeInr)}`,
      `GST (18%):           ${formatInr(targetReceipt.gstInr)}`,
      `Embassy/Portal Fee:  ${formatInr(targetReceipt.governmentFeeInr)}`,
      `TOTAL PAID:          ${formatInr(targetReceipt.totalAmountInr)}`,
      '----------------------------------------',
    ].join('\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${targetReceipt.receiptId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section id="payments" className="py-14 sm:py-16 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-[#1E40AF] mb-1.5">
              Pay Per Milestone · Start with Step 1 Document Pre-Audit, Pay Others After Verification
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0D1628]">
              Individual Step & Application Fee Portal
            </h2>
            <p className="mt-2 text-base text-[#42516B] max-w-2xl">
              Pay individually for Document Pre-Audit first, then settle university admission, visa portal filing, and statutory embassy fees step by step after your documents are verified.
            </p>
          </div>

          <div
            role="group"
            aria-label="Select destination for fee calculation"
            className="inline-flex items-center p-1 bg-[#E9EDF4] rounded-lg"
          >
            {COUNTRIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  onChangeCountry(c);
                  setPendingOrder(null);
                }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeCountry === c
                    ? 'bg-white text-[#0D1628] shadow-xs'
                    : 'text-[#42516B] hover:text-[#0D1628]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Quick Presets & Verification Readiness Bar */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#E2E7F0]">
          <div className="text-xs text-[#42516B]">
            Verification status for <strong className="text-[#0D1628]">{activeCountry}</strong>:{' '}
            {postVerificationUnlocked ? (
              <span className="font-semibold text-emerald-700">
                Ready for Post-Verification Steps ({verifiedDocsCount} evaluated doc
                {verifiedDocsCount === 1 ? '' : 's'}
                {preAuditPaid ? ' · Pre-Audit Paid' : ''})
              </span>
            ) : (
              <span className="font-medium text-[#334155]">
                Start with Step 1 Document Pre-Audit (or complete free evaluation above)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={selectPreAuditOnly}
              className="px-3 py-1.5 text-xs font-semibold text-[#0D1628] bg-[#E9EDF4] hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              Pay Step 1 Only (Pre-Audit)
            </button>
            <button
              type="button"
              onClick={selectPostVerificationSteps}
              className="px-3 py-1.5 text-xs font-semibold text-[#1E40AF] bg-[#1E40AF]/10 hover:bg-[#1E40AF]/15 rounded-lg transition-colors cursor-pointer"
            >
              Select Post-Verification Steps (2–4)
            </button>
          </div>
        </div>

        {/* 4 Individual Milestone Step Cards */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
          {PAYMENT_STEPS.map((step) => {
            const isSelected = selectedSteps.includes(step.id);
            const paidReceipt = paidStepsForCountry.get(step.id);
            const stepFeeInr =
              step.id === 'embassy_remittance' ? embassyObj.amountInr : step.feeInr;

            return (
              <button
                key={step.id}
                type="button"
                onClick={() => toggleStep(step.id)}
                className={`text-left p-5 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between ${
                  isSelected
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.03]'
                    : paidReceipt
                    ? 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-300'
                    : 'border-slate-200 bg-[#F8FAFC] hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono text-slate-500">
                      Step 0{step.stepNumber} · {step.stageLabel}
                    </span>
                    <span
                      className={`w-5 h-5 rounded flex items-center justify-center border ${
                        isSelected
                          ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </div>

                  <h3 className="font-display text-base font-bold text-slate-950 mt-2">
                    {step.name}
                  </h3>

                  <p className="font-display text-2xl font-bold text-slate-950 tabular-nums mt-3">
                    {step.id === 'university_filing' ? (
                      <>
                        <span className="text-emerald-700">Free (₹0)</span>
                        <span className="text-xs font-normal text-emerald-700">
                          {' '}
                          · No fee year-round
                        </span>
                      </>
                    ) : (
                      <>
                        {formatInr(stepFeeInr)}
                        <span className="text-xs font-normal text-slate-500">
                          {step.gstApplicable ? ' + 18% GST' : ' (0% GST)'}
                        </span>
                      </>
                    )}
                  </p>

                  <p className="mt-2.5 text-xs text-slate-600 leading-relaxed">
                    {step.id === 'embassy_remittance'
                      ? `${embassyObj.label} (${activeCountry})`
                      : step.description}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200/80 flex items-center justify-between text-xs">
                  {paidReceipt ? (
                    <span className="font-semibold text-emerald-700 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Paid ({paidReceipt.receiptId})
                    </span>
                  ) : step.requiresVerificationRecommended && !postVerificationUnlocked ? (
                    <span className="text-amber-700 font-medium">
                      After Verification
                    </span>
                  ) : (
                    <span className="text-slate-500">{step.turnaround}</span>
                  )}

                  <span className="font-semibold text-[#1D4ED8]">
                    {isSelected ? 'Selected' : 'Select Step'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Summary & Checkout Grid */}
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Selected Steps Breakdown */}
          <div className="lg:col-span-5 bg-[#F8FAFC] rounded-xl border border-slate-200 p-6">
            <h3 className="font-display text-base font-bold text-slate-950">
              Selected Step Breakdown ({activeCountry})
            </h3>

            {selectedStepObjects.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">
                Select one or more milestone steps above to calculate your INR payable total.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5 text-sm">
                {selectedStepObjects.map((step) => {
                  const isFreeStep = step.id === 'university_filing';
                  const amount =
                    step.id === 'embassy_remittance' ? embassyObj.amountInr : step.feeInr;
                  return (
                    <div key={step.id} className="flex justify-between gap-4">
                      <span className="text-slate-700">
                        Step {step.stepNumber}: {step.name}
                      </span>
                      <span
                        className={`font-medium tabular-nums shrink-0 ${
                          isFreeStep ? 'text-emerald-700' : 'text-slate-950'
                        }`}
                      >
                        {isFreeStep ? 'Free (₹0)' : formatInr(amount)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-5 pt-4 border-t border-slate-200 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">Advisory Steps Subtotal</span>
                <span className="font-medium text-slate-950 tabular-nums">
                  {formatInr(advisoryFeeInr)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">GST (18% on Advisory)</span>
                <span className="font-medium text-slate-950 tabular-nums">
                  {formatInr(gstInr)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Statutory Embassy / Portal Fee</span>
                <span className="font-medium text-slate-950 tabular-nums">
                  {formatInr(governmentFeeInr)}
                </span>
              </div>
              <div className="pt-3 border-t border-slate-200 flex justify-between text-base font-bold text-slate-950">
                <span>Total Payable Now</span>
                <span className="tabular-nums">{formatInr(totalInr)}</span>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200 flex items-center gap-2 text-xs text-slate-600">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Step totals are calculated and HMAC-signed on the server before checkout.
              </span>
            </div>
          </div>

          {/* Checkout / Receipt Panel */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6">
            {receipt ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                    <div>
                      <h3 className="font-display text-lg font-bold text-slate-950">
                        Milestone Payment Confirmed
                      </h3>
                      <p className="text-xs font-mono text-slate-500">
                        {receipt.receiptId} · Order {receipt.orderId}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadReceipt(receipt)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Receipt
                  </button>
                </div>

                <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Applicant</dt>
                    <dd className="font-semibold text-slate-950">{receipt.fullName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Corridor</dt>
                    <dd className="font-semibold text-slate-950">{receipt.country}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-slate-500">Steps Settled</dt>
                    <dd className="font-semibold text-slate-950">
                      {receipt.stepNames.join(' · ')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Payment Instrument</dt>
                    <dd className="font-medium text-slate-800">
                      {receipt.paymentMethod} ({receipt.maskedInstrument})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Total Settled</dt>
                    <dd className="font-bold text-slate-950 tabular-nums">
                      {formatInr(receipt.totalAmountInr)}
                    </dd>
                  </div>
                </dl>

                <button
                  type="button"
                  onClick={() => setReceipt(null)}
                  className="mt-6 text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  Pay Next Individual Step
                </button>
              </div>
            ) : !pendingOrder ? (
              <form onSubmit={handleCreateOrder} className="space-y-4">
                <h3 className="font-display text-lg font-bold text-slate-950">
                  Step 1. Applicant Billing Details
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="pay-name"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Applicant Full Name
                    </label>
                    <input
                      id="pay-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Rohan Kulkarni"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pay-phone"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Mobile Number (WhatsApp / SMS)
                    </label>
                    <input
                      id="pay-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98201 12345"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="pay-email"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Receipt & Portal Email
                  </label>
                  <input
                    id="pay-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="rohan.k@example.in"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                  />
                </div>

                {onlyFreeStepSelected && (
                  <div
                    role="status"
                    className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      Admission &amp; SOP Filing is <strong>Free (No fee) year-round</strong>. No payment checkout is needed—select Step 1, 3, or 4 if you wish to pay a fee.
                    </span>
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || selectedSteps.length === 0 || totalInr <= 0}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors min-h-[44px] disabled:opacity-60 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  {loading
                    ? 'Creating Signed Order...'
                    : onlyFreeStepSelected
                    ? 'No Fee Required (Free Year-Round)'
                    : `Proceed to Pay ${formatInr(totalInr)}`}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyPayment} className="space-y-4">
                <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200">
                  <div>
                    <h3 className="font-display text-lg font-bold text-slate-950">
                      Step 2. Authorize Payment
                    </h3>
                    <p className="text-xs font-mono text-slate-500">
                      Order {pendingOrder.orderId} · {formatInr(pendingOrder.totalAmountInr)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingOrder(null)}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-950 cursor-pointer"
                  >
                    Edit Details
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Payment method"
                  className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-lg"
                >
                  {(['UPI', 'Card', 'NetBanking'] as const).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        paymentMethod === method
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>

                {paymentMethod === 'UPI' && (
                  <div>
                    <label
                      htmlFor="pay-upi"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      UPI ID (GPay, PhonePe, BHIM, Paytm)
                    </label>
                    <input
                      id="pay-upi"
                      type="text"
                      required
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="applicant@okicici"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                    />
                  </div>
                )}

                {paymentMethod === 'Card' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="pay-card"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Debit / Credit Card Number
                      </label>
                      <input
                        id="pay-card"
                        type="text"
                        required
                        value={cardNumber}
                        onChange={(e) => setCardNumber(e.target.value)}
                        placeholder="4532 0151 1283 0366"
                        className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="pay-exp"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Expiry (MM/YY)
                      </label>
                      <input
                        id="pay-exp"
                        type="text"
                        required
                        value={cardExpiry}
                        onChange={(e) => setCardExpiry(e.target.value)}
                        placeholder="08/29"
                        className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-lg focus:outline-2 focus:outline-[#1D4ED8]"
                      />
                    </div>
                  </div>
                )}

                {paymentMethod === 'NetBanking' && (
                  <div>
                    <label
                      htmlFor="pay-bank"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Select Indian Bank
                    </label>
                    <select
                      id="pay-bank"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-2 focus:outline-[#1D4ED8]"
                    >
                      <option value="HDFC Bank">HDFC Bank</option>
                      <option value="State Bank of India">State Bank of India (SBI)</option>
                      <option value="ICICI Bank">ICICI Bank</option>
                      <option value="Axis Bank">Axis Bank</option>
                      <option value="Kotak Mahindra Bank">Kotak Mahindra Bank</option>
                    </select>
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors min-h-[44px] disabled:opacity-60 cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  {loading
                    ? 'Verifying Signature...'
                    : `Complete Payment (${formatInr(pendingOrder.totalAmountInr)})`}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Paid Milestones History */}
        {paidReceipts.length > 0 && (
          <div className="mt-8 bg-[#F8FAFC] rounded-xl border border-slate-200 p-5">
            <h4 className="font-display text-sm font-bold text-slate-950 mb-3">
              Paid Milestone Receipts ({paidReceipts.length})
            </h4>
            <div className="divide-y divide-slate-200 text-xs">
              {paidReceipts.slice(0, 6).map((r) => (
                <div
                  key={r.receiptId}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">
                      {r.country} · {r.stepNames.join(', ')}
                    </p>
                    <p className="text-slate-500">
                      {r.receiptId} · {r.paymentMethod} ({r.maskedInstrument})
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <span className="font-bold text-slate-950 tabular-nums">
                      {formatInr(r.totalAmountInr)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDownloadReceipt(r)}
                      className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Receipt
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
