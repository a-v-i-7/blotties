// Would friends on other networks be able to connect straight to someone who hosts here?
// Two address servers each say which outside address and port they see for one and the same connection. If they agree, the
// network keeps that door open for everyone, and friends can be told where to knock. If they disagree, it opens a new door for
// every destination, so the one a friend is told about is the wrong one.

export const STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];

/** `steady`: good for hosting. `changing`: a new door for everyone. `blocked`: no direct connections at all. `unknown`: only one server answered. */
export type Nat = 'steady' | 'changing' | 'blocked' | 'unknown';

/** The outside addresses these servers report for one connection. */
async function outside(urls: string[], ms: number): Promise<Set<string>> {
  if (typeof RTCPeerConnection === 'undefined') return new Set(); // an iPhone in Lockdown Mode, for one
  const seen = new Set<string>(), pc = new RTCPeerConnection({ iceServers: [{ urls }] });
  try {
    pc.createDataChannel('check');
    const done = new Promise<void>((r) => {
      pc.onicecandidate = ({ candidate: c }) => {
        if (!c) return r();
        if (c.type === 'srflx' && c.address && !c.address.includes(':')) seen.add(`${c.address} ${c.port}`);
      };
    });
    await pc.setLocalDescription(await pc.createOffer());
    await Promise.race([done, new Promise((r) => { setTimeout(r, ms); })]);
  } catch { /* no WebRTC here */ } finally { pc.close(); }
  return seen;
}

export async function checkNat(ms = 10000): Promise<Nat> {
  // Browsers report an address only once, so "both agree" and "one never answered" look the same unless each is also asked alone.
  const [a, b, both] = await Promise.all([outside([STUN[0]], ms), outside([STUN[1]], ms), outside(STUN, ms)]);
  if (!a.size && !b.size && !both.size) return 'blocked';
  // With two networks at once, such as Wi-Fi and a VPN, a single server already reports two addresses.
  if (both.size > Math.max(a.size, b.size, 1)) return 'changing';
  return a.size && b.size ? 'steady' : 'unknown';
}
