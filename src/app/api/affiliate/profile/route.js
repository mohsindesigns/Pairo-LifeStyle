import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Affiliate, { isMaskedBankNumber } from "@/models/Affiliate";
import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import crypto from "crypto";

// Validates and saves a single uploaded file, returns the saved filename or throws
async function validateAndSaveFile(file, allowedMimes, maxSize, privateDir) {
  if (!allowedMimes.includes(file.type)) {
    throw new Error(`File type "${file.type}" not allowed. Accepted: ${allowedMimes.join(", ")}`);
  }
  if (file.size > maxSize) {
    throw new Error(`File "${file.name}" exceeds the ${Math.round(maxSize / 1024 / 1024)}MB size limit.`);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const magicHex = buffer.slice(0, 4).toString('hex').toUpperCase();
  let isValidMagic = false;

  if (magicHex.startsWith('89504E47')) isValidMagic = true; // PNG
  else if (magicHex.startsWith('FFD8FF')) isValidMagic = true;  // JPEG/JPG
  else if (magicHex.startsWith('25504446')) isValidMagic = true; // PDF
  else if (magicHex.startsWith('52494646') || magicHex.startsWith('57454250')) isValidMagic = true; // WebP (RIFF/WEBP)

  if (!isValidMagic) {
    throw new Error(`Security rejection: "${file.name}" failed magic-bytes validation.`);
  }

  const uniqueFilename = `${crypto.randomUUID()}-${path.basename(file.name)}`;
  const filePath = path.resolve(privateDir, uniqueFilename);
  await fs.promises.writeFile(filePath, buffer);
  return uniqueFilename;
}

export async function PUT(req) {
  await dbConnect();
  try {
    const session = await getServerSession(authOptions);
    if (!session || !session.user?.isAffiliate) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const affiliateCheck = await Affiliate.findById(session.user.id).select("status").lean();
    if (!affiliateCheck || affiliateCheck.status !== 'Active') {
      return NextResponse.json({ error: "Unauthorized: Account suspended or inactive" }, { status: 403 });
    }

    const contentType = req.headers.get("content-type") || "";
    let body = {};
    let profilePhotoFile = null;
    let bankVerificationDocFile = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      for (const [key, value] of formData.entries()) {
        if (value instanceof File) {
          if (key === "profilePhoto") {
            profilePhotoFile = value;
          } else if (key === "bankVerificationDocument") {
            bankVerificationDocFile = value;
          }
        } else {
          body[key] = value;
        }
      }
    } else {
      body = await req.json().catch(() => ({}));
    }
    
    // Build partial update — only include fields that are explicitly provided
    const setFields = {};

    if (body.name !== undefined) setFields.name = body.name;
    if (body.phone !== undefined) setFields.phone = body.phone;
    if (body.dob !== undefined) setFields.dob = body.dob;

    // Handle files if uploaded
    if ((profilePhotoFile && profilePhotoFile.size > 0) || (bankVerificationDocFile && bankVerificationDocFile.size > 0)) {
      const privateDir = path.resolve(process.cwd(), "private", "kyc");
      if (!fs.existsSync(privateDir)) {
        fs.mkdirSync(privateDir, { recursive: true });
      }

      const PHOTO_ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
      const KYC_ALLOWED_MIME = ['image/jpeg', 'image/png', 'application/pdf'];
      const MAX_DOC_SIZE = 5 * 1024 * 1024;
      const MAX_PHOTO_SIZE = 3 * 1024 * 1024;

      if (profilePhotoFile && profilePhotoFile.size > 0) {
        try {
          const profilePhotoFilename = await validateAndSaveFile(profilePhotoFile, PHOTO_ALLOWED_MIME, MAX_PHOTO_SIZE, privateDir);
          setFields.profilePhoto = profilePhotoFilename;
        } catch (err) {
          return NextResponse.json({ error: `Profile Photo upload error: ${err.message}` }, { status: 400 });
        }
      }

      if (bankVerificationDocFile && bankVerificationDocFile.size > 0) {
        try {
          const bankDocFilename = await validateAndSaveFile(bankVerificationDocFile, KYC_ALLOWED_MIME, MAX_DOC_SIZE, privateDir);
          setFields.bankVerificationDocument = bankDocFilename;
        } catch (err) {
          return NextResponse.json({ error: `Bank Verification upload error: ${err.message}` }, { status: 400 });
        }
      }
    }
    // A photo is only ever set by uploading one: a filename sent as text could name another
    // affiliate's private KYC file, which the document route would then hand over.
    
    if (body.companyName !== undefined || body.website !== undefined || body.socialLinks !== undefined) {
      const existing = await Affiliate.findById(session.user.id).select("businessInfo").lean();
      setFields.businessInfo = {
        companyName: body.companyName !== undefined ? body.companyName : (existing?.businessInfo?.companyName || ""),
        website: body.website !== undefined ? body.website : (existing?.businessInfo?.website || ""),
        socialLinks: body.socialLinks !== undefined
          ? body.socialLinks.split(",").map(link => link.trim()).filter(Boolean)
          : (existing?.businessInfo?.socialLinks || [])
      };
    }
    
    if (body.street !== undefined || body.city !== undefined || body.state !== undefined || body.zipCode !== undefined || body.country !== undefined) {
      // Fetch existing address to merge
      const existing = await Affiliate.findById(session.user.id).select("address").lean();
      setFields.address = {
        street: body.street !== undefined ? body.street : (existing?.address?.street || ""),
        city: body.city !== undefined ? body.city : (existing?.address?.city || ""),
        state: body.state !== undefined ? body.state : (existing?.address?.state || ""),
        zipCode: body.zipCode !== undefined ? body.zipCode : (existing?.address?.zipCode || ""),
        country: body.country !== undefined ? body.country : (existing?.address?.country || "")
      };
    }

    if (body.accountHolder !== undefined || body.bankName !== undefined || body.accountNumber !== undefined || 
        body.iban !== undefined || body.swiftCode !== undefined || body.routingNumber !== undefined || body.paypalEmail !== undefined) {
      const existing = await Affiliate.findById(session.user.id).select("bankingInfo").lean();
      // The dashboard shows account number and IBAN masked; a masked value back means "unchanged".
      for (const key of ["accountNumber", "iban"]) if (isMaskedBankNumber(body[key])) delete body[key];
      setFields.bankingInfo = {
        accountHolder: body.accountHolder !== undefined ? body.accountHolder : (existing?.bankingInfo?.accountHolder || ""),
        bankName: body.bankName !== undefined ? body.bankName : (existing?.bankingInfo?.bankName || ""),
        accountNumber: body.accountNumber !== undefined ? body.accountNumber : (existing?.bankingInfo?.accountNumber || ""),
        iban: body.iban !== undefined ? body.iban : (existing?.bankingInfo?.iban || ""),
        swiftCode: body.swiftCode !== undefined ? body.swiftCode : (existing?.bankingInfo?.swiftCode || ""),
        routingNumber: body.routingNumber !== undefined ? body.routingNumber : (existing?.bankingInfo?.routingNumber || ""),
        paypalEmail: body.paypalEmail !== undefined ? body.paypalEmail : (existing?.bankingInfo?.paypalEmail || "")
      };
    }

    if (Object.keys(setFields).length === 0) {
      return NextResponse.json({ error: "No fields provided to update." }, { status: 400 });
    }

    // Saved through the document (not findByIdAndUpdate) so the model's save hook checks the bank
    // formats and encrypts the account number, IBAN and the rest before they reach the database.
    const affiliate = await Affiliate.findById(session.user.id);
    if (!affiliate) {
      return NextResponse.json({ error: "Affiliate not found." }, { status: 404 });
    }
    for (const [key, value] of Object.entries(setFields)) affiliate.set(key, value);
    try {
      await affiliate.save();
    } catch (err) {
      if (/SWIFT|Routing/i.test(err.message || "")) return NextResponse.json({ error: err.message }, { status: 400 });
      throw err;
    }

    console.log(`[AffiliateAPI] Profile updated for affiliate: ${affiliate.referralCode}`);
    return NextResponse.json({ success: true });

  } catch (error) {
    console.error("[AffiliateProfile PUT Error]", error);
    return NextResponse.json({ error: "Your details could not be saved. Please try again." }, { status: 500 });
  }
}
