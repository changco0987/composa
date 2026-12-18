// Passkeys in the browser. The server sends WebAuthn options as JSON (binary fields base64url); the browser API wants
// ArrayBuffers, and its answer goes back as JSON. Done by hand: PublicKeyCredential.parse*FromJSON isn't in every browser yet.

const toBytes = (b64url: string) => Uint8Array.from(atob(b64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64url.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const toB64url = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : null);

/** Server JSON has nulls for unset fields; the browser rejects some of them (e.g. extensions: null). */
function dropNulls<T>(v: T): T {
  if (Array.isArray(v)) return v.map(dropNulls) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).map(([k, x]) => [k, dropNulls(x)])) as T;
  return v;
}

type Json = Record<string, any>; // WebAuthn option shapes are the browser's

export const passkeysSupported = () => typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials;

/** Creates a passkey from the server's creation options; returns the JSON the server verifies. */
export async function createPasskey(options: Json): Promise<Json> {
  const o = dropNulls(options);
  const publicKey: PublicKeyCredentialCreationOptions = {
    ...o, challenge: toBytes(o.challenge), user: { ...o.user, id: toBytes(o.user.id) },
    excludeCredentials: (o.excludeCredentials ?? []).map((c: Json) => ({ ...c, id: toBytes(c.id) })),
  } as unknown as PublicKeyCredentialCreationOptions;
  const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!cred) throw new Error("No passkey was created.");
  const r = cred.response as AuthenticatorAttestationResponse;
  return {
    id: cred.id, rawId: toB64url(cred.rawId), type: cred.type, clientExtensionResults: cred.getClientExtensionResults(),
    response: { attestationObject: toB64url(r.attestationObject), clientDataJSON: toB64url(r.clientDataJSON), transports: r.getTransports?.() ?? [] },
  };
}

/** Asks the browser for one of this site's passkeys; returns the signed answer as JSON. */
export async function getPasskey(options: Json): Promise<Json> {
  const o = dropNulls(options);
  const publicKey: PublicKeyCredentialRequestOptions = {
    ...o, challenge: toBytes(o.challenge), allowCredentials: (o.allowCredentials ?? []).map((c: Json) => ({ ...c, id: toBytes(c.id) })),
  } as unknown as PublicKeyCredentialRequestOptions;
  const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!cred) throw new Error("No passkey was chosen.");
  const r = cred.response as AuthenticatorAssertionResponse;
  return {
    id: cred.id, rawId: toB64url(cred.rawId), type: cred.type, clientExtensionResults: cred.getClientExtensionResults(),
    response: { authenticatorData: toB64url(r.authenticatorData), clientDataJSON: toB64url(r.clientDataJSON), signature: toB64url(r.signature), userHandle: toB64url(r.userHandle) },
  };
}

/** The browser's "cancelled / timed out" error, which isn't worth an error message. */
export const passkeyCancelled = (e: unknown) => e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError");
