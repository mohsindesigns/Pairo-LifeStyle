"use client";

import React, { useState, useRef } from "react";
import { toast } from "react-hot-toast";
import { Upload, X, Check, AlertCircle, ArrowRight, Loader2 } from "lucide-react";
import TurnstileWidget from "@/components/common/TurnstileWidget";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { displayCase } from "./_shared";

const JACKET_TYPES = ["Biker Jacket", "Bomber Jacket", "Racer Jacket", "Aviator / Shearling", "Trench Coat", "Blazer", "Vest / Gilet", "Custom / Other"];
const LEATHER_TYPES = ["Full-Grain Cowhide", "Top-Grain Lambskin", "Genuine Suede", "Shearling", "Nappa Leather", "Distressed Leather", "Vegan Leather", "Custom Specification"];
const SIZES = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL", "Custom (provide measurements)"];
const BUDGET_RANGES = ["Under $300", "$300 – $500", "$500 – $800", "$800 – $1,200", "$1,200 – $2,000", "$2,000+", "Flexible"];
const COUNTRIES = ["United States", "United Kingdom", "Canada", "Australia", "Germany", "France", "UAE", "Saudi Arabia", "Pakistan", "India", "Other"];

const InputField = ({ label, name, required, error, children }) => (
  <div>
    <label htmlFor={name ? `cj-${name}` : undefined} className="mb-2 block font-[family-name:var(--font-ui)] text-[12px] font-medium text-ink">
      {label}
      {required && <span className="ml-0.5 text-brass" aria-hidden="true">*</span>}
    </label>
    {children}
    {error && (
      <p role="alert" className="mt-1.5 flex items-center gap-1.5 font-[family-name:var(--font-ui)] text-[12px] text-saddle">
        <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" /> {error}
      </p>
    )}
  </div>
);

// One numbered step of the brief: number, title, a tick once its key fields are filled.
const FormStep = ({ n, title, optional, done, children }) => (
  <fieldset className="border border-line bg-paper p-6 md:p-8">
    <legend className="sr-only">{title}</legend>
    <div className="mb-6 flex items-baseline gap-4 border-b border-line pb-5">
      <span className="font-[family-name:var(--font-display)] text-[32px] leading-none text-brass">{String(n).padStart(2, "0")}</span>
      <h3 className="font-[family-name:var(--font-display)] text-[26px] leading-tight text-ink">{title}</h3>
      {optional && <span className="font-[family-name:var(--font-ui)] text-[12px] text-stone">{optional}</span>}
      {done && <Check className="ml-auto h-4 w-4 self-center text-ink" strokeWidth={1.5} aria-label="Done" />}
    </div>
    {children}
  </fieldset>
);

const inputClass = "pl-input";
const selectClass = "pl-input cursor-pointer";

export default function CustomJacketForm({
  formTitle = "Start your custom jacket",
  formSubtitle = "Complete the form below and our expert team will contact you within 24 hours to discuss your vision.",
  headingLevel = "h2"
}) {
  const Heading = headingLevel;
  const fileInputRef = useRef(null);

  const initialForm = {
    firstName: "", lastName: "", email: "", phone: "",
    country: "", city: "", jacketType: "", gender: "",
    preferredLeather: "", preferredColor: "", size: "",
    additionalNotes: ""
  };

  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState({});
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef(null);

  const validate = () => {
    const newErrors = {};
    if (!form.firstName.trim()) newErrors.firstName = "First name is required";
    if (!form.lastName.trim()) newErrors.lastName = "Last name is required";
    if (!form.email.trim()) newErrors.email = "Email is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) newErrors.email = "Invalid email address";
    if (!form.phone.trim()) newErrors.phone = "Phone number is required";
    else if (!/^[\+\d\s\-\(\)]{7,20}$/.test(form.phone)) newErrors.phone = "Invalid phone number";
    if (!form.jacketType) newErrors.jacketType = "Please select a jacket type";
    if (!form.preferredLeather) newErrors.preferredLeather = "Please select a leather type";
    if (form.additionalNotes && form.additionalNotes.length > 2000)
      newErrors.additionalNotes = "Notes must be under 2000 characters";
    return newErrors;
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: undefined }));
  };

  const handleFileSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    // Validate files
    const maxSize = 8 * 1024 * 1024; // 8MB
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const invalid = files.find(f => !allowed.includes(f.type));
    if (invalid) return toast.error("Only JPG, PNG, WebP, and GIF images are allowed");
    const tooLarge = files.find(f => f.size > maxSize);
    if (tooLarge) return toast.error("Each file must be under 8MB");
    if (uploadedFiles.length + files.length > 5) return toast.error("Maximum 5 reference images allowed");

    setUploading(true);
    try {
      const uploaded = [];
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch("/api/uploads/artwork", { method: "POST", body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Upload failed");
        uploaded.push({ name: file.name, url: data.url, size: file.size });
      }
      setUploadedFiles(prev => [...prev, ...uploaded]);
      toast.success(`${uploaded.length} image${uploaded.length > 1 ? "s" : ""} uploaded`);
    } catch (err) {
      toast.error(err.message || "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeFile = (index) => {
    setUploadedFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      toast.error("Please fix the errors before submitting");
      return;
    }

    if (!turnstileToken) {
      toast.error("Please complete the security check.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...form,
        referenceImages: uploadedFiles.map(f => f.url),
        turnstileToken
      };

      const res = await fetch("/api/custom-jacket/inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        turnstileRef.current?.reset();
        setTurnstileToken("");
        throw new Error(data.error || "Submission failed");
      }

      setSubmitted(true);
      toast.success("Inquiry submitted! We'll contact you within 24 hours.");
    } catch (err) {
      turnstileRef.current?.reset();
      setTurnstileToken("");
      toast.error(err.message || "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <section id="inquiry-form" className="pl-section bg-bone">
        <div className="pl-container">
          <div className="mx-auto max-w-[640px] border border-line bg-paper px-6 py-14 text-center md:px-14 md:py-20">
            <span className="mx-auto mb-8 flex h-14 w-14 items-center justify-center border border-ink text-ink">
              <Check className="h-6 w-6" strokeWidth={1.5} />
            </span>
            <h3 className="pl-display-m text-ink">Thank you, we have your brief</h3>
            <p className="mx-auto mt-6 max-w-[48ch] font-[family-name:var(--font-ui)] text-[16px] leading-relaxed text-ink-soft">
              Our team will review your specifications and contact you within <strong className="font-medium text-ink">24 hours</strong> to start on your jacket.
            </p>
            <p className="pl-eyebrow mt-8">A confirmation is on its way to your inbox</p>
          </div>
        </div>
      </section>
    );
  }

  const summary = [
    ["Jacket", form.jacketType],
    ["For", form.gender],
    ["Leather", form.preferredLeather],
    ["Colour", form.preferredColor],
    ["Size", form.size],
    ["References", uploadedFiles.length ? `${uploadedFiles.length} image${uploadedFiles.length > 1 ? "s" : ""}` : ""],
  ];
  const stepsDone = [
    form.firstName && form.lastName && form.email && form.phone,
    form.jacketType && form.preferredLeather,
    uploadedFiles.length > 0,
    form.additionalNotes.trim(),
  ];

  return (
    <section id="inquiry-form" className="pl-section scroll-mt-20 bg-bone">
      <div className="pl-container">
        {/* Header */}
        <div className="mb-12 max-w-[720px] md:mb-16">
          <p className="pl-eyebrow mb-4">Your brief</p>
          <Heading className="pl-display-l text-ink">{displayCase(formTitle)}</Heading>
          {formSubtitle && <p className="mt-6 max-w-[60ch] font-[family-name:var(--font-ui)] text-[16px] leading-relaxed text-ink-soft">{formSubtitle}</p>}
        </div>

        <form onSubmit={handleSubmit} noValidate className="grid items-start gap-10 lg:grid-cols-12 lg:gap-14">
          <div className="space-y-6 lg:col-span-8">
            <FormStep n={1} title="About you" done={stepsDone[0]}>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <InputField label="First name" name="firstName" required error={errors.firstName}>
                  <input id="cj-firstName" type="text" name="firstName" autoComplete="given-name" value={form.firstName} onChange={handleChange} placeholder="John" className={inputClass} aria-invalid={!!errors.firstName} />
                </InputField>
                <InputField label="Last name" name="lastName" required error={errors.lastName}>
                  <input id="cj-lastName" type="text" name="lastName" autoComplete="family-name" value={form.lastName} onChange={handleChange} placeholder="Doe" className={inputClass} aria-invalid={!!errors.lastName} />
                </InputField>
                <InputField label="Email" name="email" required error={errors.email}>
                  <input id="cj-email" type="email" name="email" autoComplete="email" value={form.email} onChange={handleChange} placeholder="you@example.com" className={inputClass} aria-invalid={!!errors.email} />
                </InputField>
                <InputField label="Phone" name="phone" required error={errors.phone}>
                  <input id="cj-phone" type="tel" name="phone" autoComplete="tel" value={form.phone} onChange={handleChange} placeholder="+1 (555) 000-0000" className={inputClass} aria-invalid={!!errors.phone} />
                </InputField>
                <InputField label="Country" error={errors.country}>
                  <ThemedSelect name="country" value={form.country} onChange={handleChange} className={selectClass}>
                    <option value="">Select country</option>
                    {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </ThemedSelect>
                </InputField>
                <InputField label="City" name="city" error={errors.city}>
                  <input id="cj-city" type="text" name="city" autoComplete="address-level2" value={form.city} onChange={handleChange} placeholder="New York" className={inputClass} />
                </InputField>
              </div>
            </FormStep>

            <FormStep n={2} title="Your jacket" done={stepsDone[1]}>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <InputField label="Jacket type" required error={errors.jacketType}>
                  <ThemedSelect name="jacketType" value={form.jacketType} onChange={handleChange} className={selectClass}>
                    <option value="">Select jacket type</option>
                    {JACKET_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </ThemedSelect>
                </InputField>
                <InputField label="Made for" error={errors.gender}>
                  <ThemedSelect name="gender" value={form.gender} onChange={handleChange} className={selectClass}>
                    <option value="">Select</option>
                    <option value="Men">Men</option>
                    <option value="Women">Women</option>
                    <option value="Unisex">Unisex</option>
                  </ThemedSelect>
                </InputField>
                <InputField label="Leather" required error={errors.preferredLeather}>
                  <ThemedSelect name="preferredLeather" value={form.preferredLeather} onChange={handleChange} className={selectClass}>
                    <option value="">Select leather</option>
                    {LEATHER_TYPES.map(l => <option key={l} value={l}>{l}</option>)}
                  </ThemedSelect>
                </InputField>
                <InputField label="Colour" name="preferredColor" error={errors.preferredColor}>
                  <input id="cj-preferredColor" type="text" name="preferredColor" value={form.preferredColor} onChange={handleChange} placeholder="e.g. Cognac brown, jet black" className={inputClass} />
                </InputField>
                <div className="sm:col-span-2">
                  <InputField label="Size" error={errors.size}>
                    <ThemedSelect name="size" value={form.size} onChange={handleChange} className={selectClass}>
                      <option value="">Select size</option>
                      {SIZES.map(s => <option key={s} value={s}>{s}</option>)}
                    </ThemedSelect>
                  </InputField>
                </div>
              </div>
            </FormStep>

            <FormStep n={3} title="References" optional="Optional, up to 5" done={stepsDone[2]}>
              <p className="-mt-1 mb-5 font-[family-name:var(--font-ui)] text-[14px] leading-relaxed text-stone">
                Photos of a design, a film costume, a colour or a detail you love. A phone photo of a sketch is fine.
              </p>
              <button
                type="button"
                onClick={() => !uploading && fileInputRef.current?.click()}
                disabled={uploading || uploadedFiles.length >= 5}
                className={`flex w-full flex-col items-center gap-3 border border-dashed p-8 text-center transition-colors duration-200 ${uploading ? "cursor-wait border-ink bg-bone" : "border-sand hover:border-ink hover:bg-bone/60"} disabled:cursor-not-allowed`}
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-6 w-6 animate-spin text-ink" strokeWidth={1.5} />
                    <span className="font-[family-name:var(--font-ui)] text-[14px] text-ink">Uploading…</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-6 w-6 text-ink" strokeWidth={1.5} />
                    <span className="font-[family-name:var(--font-ui)] text-[14px] font-medium text-ink">Add reference images</span>
                    <span className="font-[family-name:var(--font-ui)] text-[12px] text-stone">JPG, PNG, WebP or GIF, up to 8 MB each</span>
                  </>
                )}
              </button>
              <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handleFileSelect} className="hidden" />

              {uploadedFiles.length > 0 && (
                <ul className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5">
                  {uploadedFiles.map((file, i) => (
                    <li key={i} className="relative aspect-square overflow-hidden border border-line bg-bone">
                      <img src={file.url} alt={file.name} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeFile(i)}
                        aria-label={`Remove ${file.name}`}
                        className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center bg-ink/80 text-paper transition-colors hover:bg-ink"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </FormStep>

            <FormStep n={4} title="Details" optional="Optional" done={stepsDone[3]}>
              <InputField label="Anything else we should know?" name="additionalNotes" error={errors.additionalNotes}>
                <textarea
                  id="cj-additionalNotes"
                  name="additionalNotes"
                  value={form.additionalNotes}
                  onChange={handleChange}
                  rows={5}
                  placeholder="Embroidery, hardware, lining, fit, a deadline, measurements…"
                  className={`${inputClass} !h-auto min-h-[150px] resize-y py-3.5`}
                />
              </InputField>
              <p className="mt-1.5 text-right font-[family-name:var(--font-ui)] text-[12px] tabular-nums text-stone">
                {form.additionalNotes.length}/2000
              </p>
            </FormStep>
          </div>

          {/* Summary + submit */}
          <aside className="lg:sticky lg:top-28 lg:col-span-4">
            <div className="border border-line bg-paper p-6 md:p-8">
              <p className="pl-eyebrow">Summary</p>
              <dl className="mt-5 divide-y divide-line border-y border-line">
                {summary.map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between gap-4 py-3 font-[family-name:var(--font-ui)] text-[14px]">
                    <dt className="text-stone">{k}</dt>
                    <dd className={`text-right ${v ? "text-ink" : "text-stone/60"}`}>{v || "—"}</dd>
                  </div>
                ))}
              </dl>

              <ol className="mt-6 space-y-2 font-[family-name:var(--font-ui)] text-[13px] text-ink-soft">
                <li className="flex gap-3"><span className="tabular-nums text-brass">1</span>We reply within 24 hours with questions and a quote.</li>
                <li className="flex gap-3"><span className="tabular-nums text-brass">2</span>You approve the design, leather and measurements.</li>
                <li className="flex gap-3"><span className="tabular-nums text-brass">3</span>We make your jacket by hand and ship it to you.</li>
              </ol>

              <div className="mt-6">
                <TurnstileWidget
                  ref={turnstileRef}
                  onVerify={(token) => setTurnstileToken(token)}
                  onExpire={() => setTurnstileToken("")}
                />
              </div>

              <button type="submit" disabled={submitting} className="pl-btn pl-btn-primary pl-btn-block group mt-4 disabled:cursor-not-allowed disabled:opacity-60">
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                    Sending…
                  </>
                ) : (
                  <>
                    Send my brief
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" strokeWidth={1.5} />
                  </>
                )}
              </button>
              <p className="mt-4 font-[family-name:var(--font-ui)] text-[12px] leading-relaxed text-stone">
                No payment now. By sending, you agree that we may contact you about your inquiry.
              </p>
            </div>
          </aside>
        </form>
      </div>
    </section>
  );
}
