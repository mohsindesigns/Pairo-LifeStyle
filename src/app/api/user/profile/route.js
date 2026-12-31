import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "../../auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Customer from "@/models/Customer";
import Order from "@/models/Order";
import Product from "@/models/Product";
import { CUSTOMER_PRIVATE_FIELDS } from "@/lib/customerFields";
import { newEmailToken } from "@/lib/authTokens";
import { cancelOrderByCustomer } from "@/lib/customerCancel";

// Responses never carry the account document itself: it holds the password hash and one-time
// tokens (an email-change token sent back here would let someone confirm an address they don't own).

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    await dbConnect();

    // Fetch Customer
    let customer = await Customer.findById(session.user.id).select(CUSTOMER_PRIVATE_FIELDS).lean();
    if (!customer) {
      if (session.user.isStaff) {
        const Staff = (await import("@/models/Staff")).default;
        const staff = await Staff.findById(session.user.id).select("-password").lean();
        if (staff) {
          const profileData = {
            _id: staff._id.toString(),
            name: staff.name,
            email: staff.email,
            role: staff.role?.slug?.toUpperCase() || "STAFF",
            createdAt: staff.createdAt,
            addresses: [],
            orderHistory: []
          };
          const orders = await Order.find({
            "customer.email": staff.email,
            isDeleted: { $ne: true }
          }).sort({ createdAt: -1 }).lean();
          if (orders.length > 0) {
            const productIds = orders.flatMap(o => (o.items || []).map(item => item.productId)).filter(Boolean);
            const dbProducts = await Product.find({ _id: { $in: productIds } }).select("images image").lean();
            const productImageMap = {};
            dbProducts.forEach(p => {
              productImageMap[p._id.toString()] = p.images?.[0] || p.image || "";
            });
            profileData.orderHistory = orders.map(o => ({
              id: o._id.toString(),
              orderNumber: o.orderNumber,
              trackingId: o.idempotencyKey ? o.idempotencyKey.replace('pai_', '').toUpperCase() : o._id.toString().slice(-12).toUpperCase(),
              total: o.financials.total,
              currency: o.financials?.currency || "USD",
              date: o.createdAt,
              status: o.status,
              items: (o.items || []).map(item => ({
                ...item,
                image: item.image || (item.productId ? productImageMap[item.productId.toString()] : "") || ""
              })),
              shippingAddress: o.shippingAddress
            }));
          }
          return NextResponse.json(profileData);
        }
      }
      return NextResponse.json({ message: "Customer not found" }, { status: 404 });
    }

    // Fetch Orders from Order collection (Live data)
    const orders = await Order.find({
      "customer.userId": session.user.id,
      isDeleted: { $ne: true }
    }).sort({ createdAt: -1 }).lean();

    // Fetch product images for any orders with missing image URLs
    const productIds = orders.flatMap(o => (o.items || []).map(item => item.productId)).filter(Boolean);
    const dbProducts = await Product.find({ _id: { $in: productIds } }).select("images image").lean();
    const productImageMap = {};
    dbProducts.forEach(p => {
      productImageMap[p._id.toString()] = p.images?.[0] || p.image || "";
    });

    // Merge for compatibility with frontend
    const profileData = {
      ...customer,
      orderHistory: orders.map(o => ({
        id: o._id.toString(),
        orderNumber: o.orderNumber,
        trackingId: o.idempotencyKey ? o.idempotencyKey.replace('pai_', '').toUpperCase() : o._id.toString().slice(-12).toUpperCase(),
        total: o.financials.total,
        currency: o.financials?.currency || "USD",
        date: o.createdAt,
        status: o.status,
        items: (o.items || []).map(item => ({
          ...item,
          image: item.image || (item.productId ? productImageMap[item.productId.toString()] : "") || ""
        })),
        shippingAddress: o.shippingAddress
      }))
    };

    return NextResponse.json(profileData);
  } catch (error) {
    console.error("[Profile GET]", error);
    return NextResponse.json({ message: "Your account could not be loaded. Please try again." }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    const body = await req.json();
    const { action, data } = body;
    await dbConnect();
    let customer = await Customer.findById(session.user.id);
    if (!customer) {
      if (session.user.isStaff) {
        const Staff = (await import("@/models/Staff")).default;
        const staff = await Staff.findById(session.user.id);
        if (staff) {
          if (action === "updateInfo") {
            // A staff email is the admin sign-in and decides which orders show on this page, so it is
            // changed under Users in the dashboard (by someone allowed to), not here.
            const newEmail = typeof data?.email === "string" ? data.email.trim().toLowerCase() : "";
            if (newEmail && newEmail !== staff.email) {
              return NextResponse.json({ message: "Staff email addresses are changed in the dashboard under Users." }, { status: 400 });
            }
            if (typeof data?.name === "string" && data.name.trim()) staff.name = data.name.trim().slice(0, 120);
            await staff.save();
            return NextResponse.json({ message: "Profile updated successfully." });
          }
        }
      }
      return NextResponse.json({ message: "Customer not found" }, { status: 404 });
    }
    switch (action) {
      case "updateInfo": {
        if (typeof data?.name === "string" && data.name.trim()) customer.name = data.name.trim().slice(0, 120);

        const newEmail = typeof data?.email === "string" ? data.email.trim().toLowerCase() : "";
        if (newEmail && newEmail !== customer.email) {
          // Check if the new email is already in use by another customer
          const emailExists = await Customer.findOne({ email: newEmail, _id: { $ne: customer._id } });
          if (emailExists) {
            return NextResponse.json({ message: "Email is already in use by another account." }, { status: 400 });
          }

          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
            return NextResponse.json({ message: "Please enter a valid email address." }, { status: 400 });
          }
          // The new address only takes over once its owner clicks the link sent to it.
          const { token, hash } = newEmailToken();
          const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

          customer.pendingEmail = newEmail;
          customer.pendingEmailToken = hash;
          customer.pendingEmailTokenExpiry = expiry;

          const siteUrl = process.env.NEXTAUTH_URL || "https://pairolifestyle.com";
          const verificationUrl = `${siteUrl}/verify-email?token=${token}&type=change`;
          
          const { sendEmailVerification } = await import("@/lib/email");
          try {
            await sendEmailVerification(newEmail, customer.name, verificationUrl);
            await customer.save();
            return NextResponse.json({
              message: "Profile updated. A verification link has been sent to your new email.",
              emailVerificationPending: true,
            });
          } catch (emailError) {
            console.error("[ProfileUpdate] ⚠️ Failed to send verification email for email change:", emailError);
            // Without the email there is no proof the address is theirs, so the email stays as it was.
            return NextResponse.json({
              message: "We couldn't send the confirmation email to your new address, so your email was not changed. Please try again later.",
            }, { status: 503 });
          }
        }
        break;
      }
      case "addAddress":
        if (data.isDefault) customer.addresses.forEach(a => a.isDefault = false);
        customer.addresses.push(data);
        break;
      case "deleteAddress":
        customer.addresses = customer.addresses.filter(a => a._id.toString() !== data.id);
        break;
      case "addPayment":
        if (data.isDefault) customer.paymentMethods.forEach(p => p.isDefault = false);
        customer.paymentMethods.push(data);
        break;
      case "deletePayment":
        customer.paymentMethods = customer.paymentMethods.filter(p => p._id.toString() !== data.id);
        break;
      case "deleteAccount":
        return NextResponse.json({ message: "Account deletion is disabled for this store." }, { status: 403 });
      case "cancelOrder": {
        const result = await cancelOrderByCustomer(data?.orderId, session.user.id);
        if (!result.ok) return NextResponse.json({ message: result.error }, { status: result.code });
        return NextResponse.json({ message: "Order cancelled successfully" });
      }
      default:
        return NextResponse.json({ message: "Invalid action" }, { status: 400 });
    }
    await customer.save();
    return NextResponse.json({ message: "Profile updated successfully" });
  } catch (error) {
    console.error("[Profile POST]", error);
    return NextResponse.json({ message: "Your account could not be updated. Please try again." }, { status: 500 });
  }
}
