"use client";

import { useState, useEffect } from "react";
import { cleanPhoneInput, isValidMobile, isValidName, NAME_ERROR, PHONE_ERROR } from "@/lib/form-validation";
import { useRouter } from "next/navigation";
import { goToBookingSuccess } from "@/lib/go-to-success";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sendInquiryEmail } from "@/lib/inquiry-email";
import { submitBookVisitToCRM } from "@/lib/crm";
import { trackMetaLead } from "@/lib/meta-pixel";
import { Info, Check, Calculator, Zap, IndianRupee, ArrowRight, Phone, CheckCircle2, MessageCircle, AlertCircle, Loader2 } from "lucide-react";
import Link from "next/link";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { 
  validatePincode, 
  isServiceablePincode, 
  getPincodeRegion, 
  OUTSIDE_REGION_ERROR 
} from "@/lib/pincode";
import { usePincodeVerifier } from "@/hooks/use-pincode-verifier";
import AreaPicker from "@/components/AreaPicker";
import { areaProblem, addressWithArea } from "@/lib/pincode";
import { 
  recordSubmission, 
  checkDuplicateSubmission 
} from "@/lib/submission-tracker";

export function SolarConsultationForm() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submittedWhatsappMsg, setSubmittedWhatsappMsg] = useState("");
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    pincode: "",
    monthlyBill: "",
    customerType: "residential",
  });

  const pincodeVerifier = usePincodeVerifier(formData.pincode);
  const [area, setArea] = useState("");

  const billOptions = [
    "Less than ₹1500",
    "₹1500 - ₹2500",
    "₹2500 - ₹4000",
    "₹4000 - ₹8000",
    "More than ₹8000"
  ];

  useEffect(() => {
    const saved = localStorage.getItem("kailash_user_profile");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setFormData(prev => ({
          ...prev,
          name: parsed.name || prev.name,
          phone: parsed.phone || prev.phone,
          pincode: parsed.pincode || "",
        }));
      } catch (e) {}
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem("kailash_user_profile");
    let parsed = {};
    if (saved) {
      try { parsed = JSON.parse(saved); } catch(e) {}
    }
    localStorage.setItem("kailash_user_profile", JSON.stringify({ ...parsed, ...formData }));
  }, [formData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");

    const trimmedName = formData.name.trim();
    const trimmedPin = formData.pincode.trim();

    if (!trimmedName || !isValidName(trimmedName)) {
      setSubmitError(NAME_ERROR);
      return;
    }
    
    if (!isValidMobile(formData.phone)) {
      setSubmitError(PHONE_ERROR);
      return;
    }

    const pinCheck = validatePincode(trimmedPin);
    if (!pinCheck.isValid) {
      setSubmitError(pinCheck.error!);
      return;
    }

    const areaError = areaProblem(trimmedPin, area);
    if (areaError) {
      setSubmitError(areaError);
      return;
    }

    if (!formData.monthlyBill) {
      setSubmitError("Please select your monthly electricity bill.");
      return;
    }

    // Check duplicate submission
    const duplicateCheck = checkDuplicateSubmission({
      phone: formData.phone,
      name: trimmedName,
      monthlyBill: formData.monthlyBill,
    });

    if (duplicateCheck.isDuplicate) {
      const dupUrl = `/booking-success?name=${encodeURIComponent(trimmedName)}&phone=${encodeURIComponent(formData.phone)}&pincode=${encodeURIComponent(trimmedPin)}&region=${encodeURIComponent(pinCheck.region || "")}&bill=${encodeURIComponent(formData.monthlyBill || "")}`;
      goToBookingSuccess(router, dupUrl);
      return;
    }

    setIsSubmitting(true);

    const fullAddress = addressWithArea(trimmedPin, pinCheck.region, area);

    // Sync lead to Zoho CRM + instant WhatsApp alert to the team (never blocks the form)
    const crmResult = await submitBookVisitToCRM({
      name: trimmedName,
      phone: formData.phone,
      city: pinCheck.region || "Meerut",
      address: fullAddress,
      pincode: trimmedPin,
      monthly_bill: formData.monthlyBill || "",
      source: "consultation",
    });

    // Formulate WhatsApp message
    const whatsappMessage = encodeURIComponent(
      `Hi, I want to book a FREE consultation.\n\n` +
      `Name: ${trimmedName}\n` +
      `WhatsApp: ${formData.phone}\n` +
      `PIN Code: ${trimmedPin} [${pinCheck.region}]\n` +
      `Monthly Bill: ${formData.monthlyBill || 'Not specified'}`
    );
    setSubmittedWhatsappMsg(whatsappMessage);
    
    // Lead is saved in Zoho: fire the lead events first; the backup email runs in the background.
    sendInquiryEmail({
      ...formData,
      name: trimmedName,
      address: fullAddress,
    });

    try {
      if (typeof window !== 'undefined') {
        import('posthog-js').then((ph) => {
          ph.default.capture('form_submitted', {
            form_name: 'inline_consultation',
            lead_type: 'book_visit',
            pincode: trimmedPin,
            region: pinCheck.region
          });
        });
        (window as any).dataLayer = (window as any).dataLayer || [];
        (window as any).dataLayer.push({
          'event': 'generate_lead',
          'form_name': 'inline_consultation',
          'lead_type': 'book_visit',
          'pincode': trimmedPin,
          'lead_id': crmResult.lead_id
        });
        trackMetaLead({ formName: 'inline_consultation', phone: formData.phone, pincode: trimmedPin, leadId: crmResult.lead_id, monthlyBill: formData.monthlyBill });
      }

    } catch (error) {
      console.error(error);
    } 

    // Record submission to suppress all popups across the site
    recordSubmission({
      name: trimmedName,
      phone: formData.phone,
      pincode: trimmedPin,
      monthlyBill: formData.monthlyBill,
    });

    if (typeof window !== "undefined") {
      sessionStorage.setItem("kailash_submitted_name", trimmedName);
      sessionStorage.setItem("kailash_submitted_phone", formData.phone);
      sessionStorage.setItem("kailash_submitted_pincode", trimmedPin);
      sessionStorage.setItem("kailash_submitted_bill", formData.monthlyBill || "");
    }

    const redirectUrl = `/booking-success?name=${encodeURIComponent(trimmedName)}&phone=${encodeURIComponent(formData.phone)}&pincode=${encodeURIComponent(trimmedPin)}&region=${encodeURIComponent(pinCheck.region || "")}&bill=${encodeURIComponent(formData.monthlyBill || "")}&msg=${whatsappMessage}`;


    // Immediately run dedicated animated success page
    goToBookingSuccess(router, redirectUrl);
  };

  return (
    <div className="bg-card rounded-t-[32px] rounded-b-none md:rounded-[20px] p-6 pt-5 md:pt-7 sm:p-7 relative z-20 w-full md:max-w-md mx-auto border-t md:border border-border/50">
      
      {/* Mobile drag handle */}
      <div className="w-12 h-1.5 bg-border/60 rounded-full mx-auto mb-6 md:hidden" />

      <div className="mb-6">
        <h2 className="text-[22px] sm:text-[24px] font-bold font-montserrat text-foreground mb-1.5">
          Book a FREE Consultation
        </h2>
        <p className="text-[14px] sm:text-[15px] text-muted-foreground font-medium mb-3">
          Claim your <span className="font-extrabold text-accent">₹1,08,000 subsidy</span> today.
        </p>
        <div className="md:hidden inline-flex items-center gap-1.5 text-accent font-bold text-xs bg-accent/10 px-2.5 py-1 rounded-md">
          <Zap className="w-3.5 h-3.5 fill-accent" /> &quot;Fastest Subsidy Approval in UP&quot;
        </div>
      </div>

      {isSuccess ? (
        <div className="flex-grow flex flex-col items-center justify-center text-center py-10 animate-in fade-in zoom-in duration-500 relative z-10 min-h-[300px]">
          <div className="w-20 h-20 bg-green-50 rounded-full flex items-center justify-center mb-5 relative">
            <div className="absolute inset-0 bg-green-100 rounded-full animate-ping opacity-20"></div>
            <CheckCircle2 className="w-10 h-10 text-green-600 relative z-10" />
          </div>
          <h2 className="text-[24px] font-bold text-slate-900 mb-2 font-montserrat">Request Received!</h2>
          <p className="text-slate-500 mb-6 max-w-[280px] leading-relaxed text-sm">
            Redirecting you to WhatsApp to confirm your details...
          </p>
          <a 
            href={`https://wa.me/918999999654?text=${submittedWhatsappMsg || 'Hi'}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-[48px] px-6 rounded-[12px] bg-[#25D366] hover:bg-[#128C7E] text-white font-bold transition-all active:scale-95 items-center gap-2"
          >
            <MessageCircle className="w-5 h-5" />
            Open WhatsApp Now
          </a>
        </div>
      ) : (
        <>
          {submitError && (
            <div className="mb-4 p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-[12px] text-sm font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <form 
            onSubmit={handleSubmit} 
            className="space-y-3.5 relative z-10"
            onFocusCapture={() => {
              if (typeof window !== 'undefined') {
                // Started using this form: skip the pop-up for this visit only (a real form fill stops it for good)
                sessionStorage.setItem("kailash_modal_auto_opened", "true");
              }
            }}
          >
            <div>
              <Input 
                placeholder="Full Name*" 
                className="h-[52px] px-4 bg-background border-border rounded-[12px] text-[15px] focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-0 focus:border-slate-400 focus-visible:border-slate-400 placeholder:text-muted-foreground/70"
                value={formData.name}
                onChange={(e) => setFormData(prev => ({...prev, name: e.target.value}))}
                required
              />
            </div>

            <div>
              <div className="relative">
                <Input 
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="PIN Code (6 digits)*" 
                  className={`h-[52px] pl-4 pr-11 bg-background border rounded-[12px] text-[15px] placeholder:text-muted-foreground/70 focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-0 transition-all ${
                    pincodeVerifier.isValid
                      ? "border-emerald-500 bg-emerald-50/20" 
                      : pincodeVerifier.isInvalid
                      ? "border-destructive bg-destructive/5" 
                      : "border-border focus:border-slate-400 focus-visible:border-slate-400"
                  }`}
                  value={formData.pincode}
                  onChange={(e) => {
                    setSubmitError("");
                    const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setFormData(prev => ({...prev, pincode: val}));
                  }}
                  required
                />
                <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center">
                  {pincodeVerifier.isChecking && (
                    <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                  )}
                  {pincodeVerifier.isValid && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 animate-in fade-in zoom-in-75 duration-200" />
                  )}
                  {pincodeVerifier.isInvalid && (
                    <AlertCircle className="w-4 h-4 text-destructive animate-in fade-in zoom-in-75 duration-200" />
                  )}
                </div>
              </div>
              {pincodeVerifier.isInvalid && (
                <div className="mt-1.5 px-3 py-2 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs font-medium flex items-start gap-2 animate-in fade-in slide-in-from-top-1">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{OUTSIDE_REGION_ERROR}</span>
                </div>
              )}
            </div>
            <AreaPicker pincode={formData.pincode} value={area} onChange={(v) => { setArea(v); setSubmitError(""); }} />

            <div className="flex items-center h-[52px] bg-background border border-border rounded-[12px] overflow-hidden focus-within:border-slate-400 transition-colors">
              <div className="h-full px-4 flex items-center justify-center text-muted-foreground font-bold bg-muted/40 border-r border-border shrink-0 select-none">
                +91
              </div>
              <Input 
                type="tel" 
                placeholder="WhatsApp Number*" 
                className="h-full border-0 rounded-none bg-transparent px-3.5 text-[15px] focus:ring-0 focus-visible:ring-0 focus-visible:border-transparent focus:border-transparent placeholder:text-muted-foreground/70 w-full shadow-none"
                value={formData.phone}
                onChange={(e) => {
                  const val = cleanPhoneInput(e.target.value);
                  setFormData(prev => ({...prev, phone: val}));
                }}
                required
              />
            </div>

            <div>
              <Select value={formData.monthlyBill} onValueChange={value => setFormData({ ...formData, monthlyBill: value })}>
                <SelectTrigger className="w-full h-[52px] px-4 bg-background border-border rounded-[12px] text-[15px] focus:outline-none focus:ring-0 focus:border-slate-400 text-foreground disabled:cursor-not-allowed">
                  <SelectValue placeholder="Monthly Electricity Bill*" />
                </SelectTrigger>
                <SelectContent className="rounded-[12px]">
                  <SelectItem value="< 1500" className="text-[15px] py-2">Less than ₹1,500</SelectItem>
                  <SelectItem value="1500 - 2500" className="text-[15px] py-2">₹1,500 - ₹2,500</SelectItem>
                  <SelectItem value="2500 - 5000" className="text-[15px] py-2">₹2,500 - ₹5,000</SelectItem>
                  <SelectItem value="> 5000" className="text-[15px] py-2">More than ₹5,000</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="pt-2 flex gap-3">
              <Button 
                type="submit" 
                disabled={isSubmitting || pincodeVerifier.isBlocked || !!areaProblem(formData.pincode, area)}
                className="flex-grow h-[56px] rounded-[14px] text-[16px] font-bold bg-primary hover:bg-primary/90 text-primary-foreground transition-all   active:scale-[0.98]"
              >
                {isSubmitting ? "Redirecting..." : "Book FREE Consultation"}
              </Button>
              <a href="tel:+918999999654" className="flex items-center justify-center w-[56px] h-[56px] shrink-0 bg-blue-600 border border-blue-700 rounded-[14px] text-white hover:bg-blue-700 transition-all  active:scale-[0.98]">
                <Phone className="w-[22px] h-[22px] fill-current" />
              </a>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
