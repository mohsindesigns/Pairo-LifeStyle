import NextAuth from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import dbConnect from "@/lib/db";
import Staff from "@/models/Staff";
import Customer from "@/models/Customer";
import Affiliate from "@/models/Affiliate";
import Role from "@/models/Role";
import bcrypt from "bcryptjs";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { rateLimit, getClientIp, isLoginLocked, noteLoginFailure, clearLoginFailures } from "@/lib/rateLimit";

// Compared against when no account matches, so a wrong email takes as long as a wrong password
// (otherwise the response time tells an attacker which emails have accounts).
const DUMMY_HASH = "$2a$12$C6UzMDM.H6dfI/f/IKcEeO5u2d5.Pq3b0pWQ6rAfMx4G1j6mEhq7u";
const INVALID = "Invalid email or password";
const LOCKED = "Too many failed sign-ins. Please wait 15 minutes or reset your password.";

/** The sign-in time stored in the session; a password changed after it signs the session out. */
const changedSince = (changedAt, authAt) =>
  Boolean(changedAt && authAt && new Date(changedAt).getTime() > authAt + 1000);

// Staff session lifetime: "Remember me" on the admin login keeps staff signed in for 30 days,
// otherwise 12 hours. (Customer/affiliate sessions keep NextAuth's default lifetime.)
const STAFF_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const STAFF_SESSION_MS = 12 * 60 * 60 * 1000;

export const authOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "text" },
        password: { label: "Password", type: "password" },
        loginType: { label: "Type", type: "text" }, // 'staff', 'customer', or 'affiliate'
        turnstileToken: { label: "Turnstile Token", type: "text" },
        rememberMe: { label: "Remember Me", type: "text" } // staff login only: "true" | "false"
      },
      async authorize(credentials, req) {
        await dbConnect();

        const cleanEmail = typeof credentials?.email === "string" ? credentials.email.toLowerCase().trim() : "";
        const password = credentials?.password || "";
        const turnstileToken = credentials?.turnstileToken;

        const ip = getClientIp(req);

        // 1. Rate limits: 8 tries a minute per email, and 30 per 10 minutes per IP (so one address
        // can't try a common password against many accounts).
        const rateLimitResult = await rateLimit(`LOGIN:${cleanEmail || 'UNKNOWN'}`, 8, 60);
        const ipLimit = await rateLimit(`LOGIN_IP:${ip}`, 30, 600);
        if (!rateLimitResult.success || !ipLimit.success) {
          throw new Error("Too many login attempts. Please wait a minute before trying again.");
        }
        // 1b. An account with 10 wrong passwords in 15 minutes is locked for the rest of that window.
        if (cleanEmail && await isLoginLocked(cleanEmail)) throw new Error(LOCKED);
        const fail = async () => {
          if (cleanEmail) await noteLoginFailure(cleanEmail);
          throw new Error(INVALID);
        };

        // 2. Cloudflare Turnstile Verification
        const turnstileCheck = await verifyTurnstileToken(turnstileToken);
        if (!turnstileCheck.success) {
          throw new Error(turnstileCheck.error || "Captcha verification failed. Please try again.");
        }

        // 3. Try Staff
        if (!credentials.loginType || credentials.loginType === 'staff') {
            const staff = await Staff.findOne({ email: cleanEmail }).populate('roleId').lean();
            if (staff) {
                // The password is checked first: the account's state is only told to someone who
                // knows it, so "suspended" can't be used to find out which emails are staff.
                const isMatch = await bcrypt.compare(password, staff.password || DUMMY_HASH);
                // A staff member in the Trash can't sign in (trashing also suspends them).
                if (!isMatch || staff.isDeleted) return fail();
                if (staff.status !== 'Active') {
                    throw new Error(staff.status === 'Suspended' ? "Account suspended" : "Account locked");
                }
                if (isMatch) {
                    await clearLoginFailures(cleanEmail);
                    await Staff.updateOne(
                        { _id: staff._id },
                        { 
                            $set: { 
                                'security.lastLogin': new Date(),
                                'security.lastLoginIp': ip
                            } 
                        }
                    );

                    return { 
                        id: staff._id.toString(), 
                        name: staff.name, 
                        email: staff.email, 
                        role: staff.roleId, 
                        isStaff: true,
                        isAffiliate: false,
                        rememberMe: credentials?.rememberMe === "true"
                    };
                }
            }
        }

        // 4. Try Affiliate
        if (!credentials.loginType || credentials.loginType === 'affiliate') {
            const affiliate = await Affiliate.findOne({ email: cleanEmail }).lean();
            if (affiliate) {
                const isMatch = await bcrypt.compare(password, affiliate.password || DUMMY_HASH);
                if (!isMatch) return fail();
                if (affiliate.isDeleted || affiliate.status !== 'Active') {
                    throw new Error("Affiliate account is suspended or inactive");
                }
                {
                    await clearLoginFailures(cleanEmail);
                    return {
                        id: affiliate._id.toString(),
                        name: affiliate.name,
                        email: affiliate.email,
                        isStaff: false,
                        isAffiliate: true
                    };
                }
            }
        }

        // 5. Try Customer
        if (!credentials.loginType || credentials.loginType === 'customer') {
            const customer = await Customer.findOne({ email: cleanEmail }).lean();
            if (customer) {
                const isMatch = await bcrypt.compare(password, customer.password || DUMMY_HASH);
                // A customer an admin moved to the Trash can't sign in.
                if (!isMatch || customer.isDeleted) return fail();
                {
                    await clearLoginFailures(cleanEmail);
                    // Block unverified customers
                    if (!customer.emailVerified) {
                        throw new Error("EMAIL_NOT_VERIFIED");
                    }
                    return {
                        id: customer._id.toString(),
                        name: customer.name,
                        email: customer.email,
                        isStaff: false,
                        isAffiliate: false
                    };
                }
            }
        }

        await bcrypt.compare(password, DUMMY_HASH);
        return fail();
      }
    })
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.isStaff = user.isStaff;
        token.isAffiliate = user.isAffiliate || false;
        token.authAt = Date.now();
        if (user.isStaff) {
            token.role = user.role;
            token.staffExpiresAt = Date.now() + (user.rememberMe ? STAFF_REMEMBER_MS : STAFF_SESSION_MS);
        }
      }

      // Staff sessions end at their own expiry (see STAFF_*_MS). Clearing the token signs the
      // user out, same as the suspended-account check below. Tokens issued before this field
      // existed have no expiry and are left alone.
      if (token?.isStaff && token.staffExpiresAt && Date.now() > token.staffExpiresAt) {
          return {};
      }

      // Security: Re-verify staff status AND role/permissions from DB on every request, so
      // suspending a user OR changing their role/permissions takes effect on live sessions
      // immediately — not just at next login. (Previously only status was re-checked, so a
      // demoted admin kept their old elevated permissions until they logged out.)
      if (token?.isStaff && token.id) {
          try {
              await dbConnect();
              // .lean() is essential here, not just a performance nicety: Role.permissions is a
              // Mongoose Map field, and without .lean() this stays a live Map instance all the
              // way into the session object. rbac.js's can() does plain `permissions[module]`
              // property access, which silently returns undefined on a real Map (it needs
              // .get()) — every fine-grained permission check was returning false for every
              // non-super-admin role, every request, with no error anywhere to reveal it.
              const staff = await Staff.findById(token.id).select('status roleId isDeleted security.passwordChangedAt').populate('roleId').lean();
              if (!staff || staff.isDeleted || staff.status !== 'Active' || changedSince(staff.security?.passwordChangedAt, token.authAt)) {
                  return {};
              }
              token.role = staff.roleId || token.role;
          } catch (e) {
              console.error("JWT Status Check Error:", e.message);
          }
      }

      // Security: Re-verify affiliate status from DB to prevent suspended affiliates from staying logged in
      if (token?.isAffiliate && token.id) {
          try {
              await dbConnect();
              const affiliate = await Affiliate.findById(token.id).select('status isDeleted passwordChangedAt').lean();
              if (!affiliate || affiliate.isDeleted || affiliate.status !== 'Active' || changedSince(affiliate.passwordChangedAt, token.authAt)) {
                  return {};
              }
          } catch (e) {
              console.error("JWT Affiliate Check Error:", e.message);
          }
      }

      // A customer an admin moved to the Trash (or deleted) is signed out on their next request.
      if (token?.id && !token.isStaff && !token.isAffiliate) {
          try {
              await dbConnect();
              const customer = await Customer.findById(token.id).select('isDeleted passwordChangedAt').lean();
              if (!customer || customer.isDeleted || changedSince(customer.passwordChangedAt, token.authAt)) return {};
          } catch (e) {
              console.error("JWT Customer Check Error:", e.message);
          }
      }

      return token;
    },
    async session({ session, token }) {
      // The jwt callback above signs someone out (expired staff session, suspended / trashed / deleted account) by
      // returning {} - but next-auth still builds { user: { name, email } } from the raw cookie and hands it to this
      // callback, so without this line getServerSession() would return a "signed in" user that has no id. Routes that
      // only check `if (!session)` then run queries with `session.user.id === undefined`, which Mongoose sends as null
      // and which matches every guest order. An empty object is what next-auth treats as "no session" everywhere
      // (getServerSession returns null, useSession reports unauthenticated).
      if (!token?.id) return {};

      session.user.id = token.id;
      session.user.isStaff = token.isStaff;
      session.user.isAffiliate = token.isAffiliate || false;
      if (token.isStaff) {
          session.user.role = token.role;
      }
      return session;
    }
  },
  pages: {
    signIn: "/login",
  },
  secret: process.env.NEXTAUTH_SECRET,
};

const handler = NextAuth(authOptions);
export { handler as GET, handler as POST };
