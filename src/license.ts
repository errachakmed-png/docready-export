// Pro license verification against Gumroad's license API.
// Network use disclosure: this is the ONLY network call the plugin makes,
// and only when the user presses "Verify license" in settings.
// The free version never touches the network.

export interface LicenseState {
  key: string;
  verifiedAt: number; // epoch ms of last successful verification
  email?: string;
}

// Filled in once the Gumroad product exists (see listing/GUMROAD.md).
// Until then verification is disabled and Pro stays locked honestly.
export const GUMROAD_PRODUCT_ID = "";
export const GUMROAD_URL = ""; // e.g. https://YOURNAME.gumroad.com/l/docready-export-pro

export function isProActive(state: LicenseState | null): boolean {
  if (!state?.key || !state.verifiedAt) return false;
  // Works offline for 30 days after a successful verification.
  return Date.now() - state.verifiedAt < 30 * 24 * 3600 * 1000;
}

export async function verifyLicense(
  key: string,
  request: (url: string, body: string) => Promise<{ status: number; json: unknown }>,
): Promise<{ ok: boolean; message: string; email?: string }> {
  if (!GUMROAD_PRODUCT_ID) {
    return { ok: false, message: "Pro is not on sale yet. The free version stays fully usable." };
  }
  const body = new URLSearchParams({
    product_id: GUMROAD_PRODUCT_ID,
    license_key: key.trim(),
    increment_uses_count: "false",
  }).toString();
  try {
    const res = await request("https://api.gumroad.com/v2/licenses/verify", body);
    const json = res.json as {
      success?: boolean;
      purchase?: { email?: string; refunded?: boolean; chargebacked?: boolean };
      message?: string;
    };
    if (res.status === 200 && json.success) {
      if (json.purchase?.refunded || json.purchase?.chargebacked) {
        return { ok: false, message: "This license was refunded, so Pro is off. The free version still works." };
      }
      return { ok: true, message: "Pro is active. Thank you!", email: json.purchase?.email };
    }
    return { ok: false, message: "That key was not recognised. Check it and try again." };
  } catch {
    return { ok: false, message: "Could not reach Gumroad to verify. Check your connection and retry." };
  }
}
